import {
  collection,
  deleteDoc,
  doc,
  limit,
  query,
  serverTimestamp,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  addDoc,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  MDM_LIMITS,
  type AppAssignment,
  type AuditAction,
  type CompliancePolicy,
  type ComplianceStatus,
  type DeviceOwnership,
  type DevicePlatform,
  type EnrollmentToken,
  type EnrollmentType,
  type LockState,
  type ManagedApp,
  type ManagedDevice,
  type PolicyCategory,
  type PolicyEnforcement,
  type PolicyPlatform,
} from '../types/mdm';

function sanitizeText(value: string, maxLen: number): string {
  return value.trim().slice(0, maxLen);
}

export function buildOwnerQuery(collectionName: string, ownerId: string, maxItems = 100) {
  return query(
    collection(db, collectionName),
    where('ownerId', '==', ownerId),
    limit(maxItems)
  );
}

export function formatTimestamp(ts?: Timestamp | null): string {
  if (!ts) return 'Just now';
  try {
    const d = ts.toDate();
    return new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(d);
  } catch {
    return '—';
  }
}

export interface EnrollDeviceInput {
  name: string;
  model: string;
  platform: DevicePlatform;
  osVersion: string;
  osBuild: string;
  serialNumber: string;
  assigneeName: string;
  assigneeEmail: string;
  department: string;
  ownership: DeviceOwnership;
  diskEncrypted: boolean;
  passcodeCompliant: boolean;
  activationLockEnabled: boolean;
}

export async function enrollDevice(
  ownerId: string,
  actorEmail: string,
  input: EnrollDeviceInput
): Promise<string> {
  const cleanSerial = input.serialNumber.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, MDM_LIMITS.serialMax);
  if (cleanSerial.length < MDM_LIMITS.serialMin || !MDM_LIMITS.serialRegex.test(cleanSerial)) {
    throw new Error('Serial number must be 4–32 alphanumeric or hyphen characters.');
  }

  const name = sanitizeText(input.name, MDM_LIMITS.deviceNameMax);
  const model = sanitizeText(input.model, MDM_LIMITS.modelMax);
  const osVersion = sanitizeText(input.osVersion, MDM_LIMITS.osVersionMax);
  const osBuild = sanitizeText(input.osBuild || '24A335', MDM_LIMITS.osBuildMax);
  const assigneeName = sanitizeText(input.assigneeName, MDM_LIMITS.assigneeNameMax);
  const assigneeEmail = sanitizeText(input.assigneeEmail, MDM_LIMITS.emailMax);
  const department = sanitizeText(input.department, MDM_LIMITS.departmentMax);

  if (!name || !model || !osVersion || !assigneeName || assigneeEmail.length < MDM_LIMITS.emailMin || !department) {
    throw new Error('Please complete all required device and assignee fields.');
  }

  const complianceStatus: ComplianceStatus =
    input.diskEncrypted && input.passcodeCompliant ? 'Compliant' : 'Non-Compliant';

  const batch = writeBatch(db);
  const deviceRef = doc(collection(db, 'devices'));
  const auditRef = doc(collection(db, 'auditCommands'));

  batch.set(deviceRef, {
    ownerId,
    name,
    model,
    platform: input.platform,
    osVersion,
    osBuild,
    serialNumber: cleanSerial,
    assigneeName,
    assigneeEmail,
    department,
    ownership: input.ownership,
    complianceStatus,
    lockState: 'Unlocked',
    diskEncrypted: input.diskEncrypted,
    passcodeCompliant: input.passcodeCompliant,
    activationLockEnabled: input.activationLockEnabled,
    storageUsedPct: 34,
    batteryPct: 92,
    ipAddress: '10.24.18.42',
    lastCheckIn: serverTimestamp(),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(auditRef, {
    ownerId,
    deviceId: deviceRef.id,
    deviceName: name,
    action: 'Enroll' satisfies AuditAction,
    targetLabel: `${name} (${cleanSerial})`,
    actorEmail: sanitizeText(actorEmail, MDM_LIMITS.emailMax),
    status: 'Completed',
    notes: sanitizeText(`Enrolled ${input.platform} ${osVersion} for ${assigneeName}`, MDM_LIMITS.notesMax),
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    return deviceRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, 'devices');
  }
}

export async function runDeviceCommand(
  ownerId: string,
  actorEmail: string,
  device: ManagedDevice,
  action: 'Sync' | 'Lock' | 'Unlock' | 'Lost Mode' | 'Clear Lost Mode' | 'OS Update' | 'Remote Wipe'
): Promise<void> {
  const deviceRef = doc(db, 'devices', device.id);
  const auditRef = doc(collection(db, 'auditCommands'));
  const batch = writeBatch(db);

  let devicePatch: Record<string, unknown> = { updatedAt: serverTimestamp() };
  let notes = '';

  switch (action) {
    case 'Sync': {
      devicePatch = {
        lastCheckIn: serverTimestamp(),
        batteryPct: Math.max(15, Math.min(100, device.batteryPct > 20 ? device.batteryPct - 2 : 84)),
        storageUsedPct: device.storageUsedPct,
        ipAddress: device.ipAddress,
        updatedAt: serverTimestamp(),
      };
      notes = 'Requested immediate MDM inventory & telemetry check-in.';
      break;
    }
    case 'Lock': {
      const nextLock: LockState = 'Locked';
      const nextComp: ComplianceStatus = 'Locked';
      devicePatch = {
        lockState: nextLock,
        complianceStatus: nextComp,
        updatedAt: serverTimestamp(),
      };
      notes = 'Remote screen lock command dispatched to endpoint.';
      break;
    }
    case 'Unlock': {
      const restoredComp: ComplianceStatus =
        device.diskEncrypted && device.passcodeCompliant ? 'Compliant' : 'Non-Compliant';
      devicePatch = {
        lockState: 'Unlocked',
        complianceStatus: restoredComp,
        updatedAt: serverTimestamp(),
      };
      notes = 'Cleared remote lock state and restored compliance evaluation.';
      break;
    }
    case 'Lost Mode': {
      devicePatch = {
        lockState: 'Lost Mode',
        complianceStatus: 'Locked',
        updatedAt: serverTimestamp(),
      };
      notes = 'Enabled Managed Lost Mode with lock screen contact notice.';
      break;
    }
    case 'Clear Lost Mode': {
      const restoredComp: ComplianceStatus =
        device.diskEncrypted && device.passcodeCompliant ? 'Compliant' : 'Non-Compliant';
      devicePatch = {
        lockState: 'Unlocked',
        complianceStatus: restoredComp,
        updatedAt: serverTimestamp(),
      };
      notes = 'Disabled Managed Lost Mode and unlocked endpoint.';
      break;
    }
    case 'OS Update': {
      const targetVersions: Record<DevicePlatform, { version: string; build: string }> = {
        macOS: { version: '15.4.1', build: '24E263' },
        iOS: { version: '18.4.1', build: '22E252' },
        Android: { version: '15.0', build: 'AP4A.250205' },
        Windows: { version: '11 24H2', build: '26100.3476' },
      };
      const target = targetVersions[device.platform];
      const nextComp: ComplianceStatus =
        device.lockState !== 'Unlocked'
          ? 'Locked'
          : device.diskEncrypted && device.passcodeCompliant
          ? 'Compliant'
          : 'Non-Compliant';
      devicePatch = {
        osVersion: target.version,
        osBuild: target.build,
        complianceStatus: nextComp,
        lastCheckIn: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      notes = `Pushed OS baseline ${device.platform} ${target.version} (${target.build}).`;
      break;
    }
    case 'Remote Wipe': {
      devicePatch = {
        lockState: 'Locked',
        complianceStatus: 'Wiped',
        updatedAt: serverTimestamp(),
      };
      notes = 'Issued cryptographic erase and factory wipe command.';
      break;
    }
  }

  batch.update(deviceRef, devicePatch);
  batch.set(auditRef, {
    ownerId,
    deviceId: device.id,
    deviceName: sanitizeText(device.name, MDM_LIMITS.deviceNameMax),
    action,
    targetLabel: sanitizeText(`${device.name} (${device.serialNumber})`, 120),
    actorEmail: sanitizeText(actorEmail, MDM_LIMITS.emailMax),
    status: 'Completed',
    notes: sanitizeText(notes, MDM_LIMITS.notesMax),
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `devices/${device.id}`);
  }
}

export async function updateDeviceMetadata(
  ownerId: string,
  actorEmail: string,
  device: ManagedDevice,
  updates: {
    name: string;
    assigneeName: string;
    assigneeEmail: string;
    department: string;
    ownership: DeviceOwnership;
    diskEncrypted: boolean;
    passcodeCompliant: boolean;
    activationLockEnabled: boolean;
  }
): Promise<void> {
  const complianceStatus: ComplianceStatus =
    device.lockState !== 'Unlocked'
      ? 'Locked'
      : updates.diskEncrypted && updates.passcodeCompliant
      ? 'Compliant'
      : 'Non-Compliant';

  const batch = writeBatch(db);
  const deviceRef = doc(db, 'devices', device.id);
  const auditRef = doc(collection(db, 'auditCommands'));

  batch.update(deviceRef, {
    name: sanitizeText(updates.name, MDM_LIMITS.deviceNameMax),
    assigneeName: sanitizeText(updates.assigneeName, MDM_LIMITS.assigneeNameMax),
    assigneeEmail: sanitizeText(updates.assigneeEmail, MDM_LIMITS.emailMax),
    department: sanitizeText(updates.department, MDM_LIMITS.departmentMax),
    ownership: updates.ownership,
    diskEncrypted: updates.diskEncrypted,
    passcodeCompliant: updates.passcodeCompliant,
    activationLockEnabled: updates.activationLockEnabled,
    complianceStatus,
    updatedAt: serverTimestamp(),
  });

  batch.set(auditRef, {
    ownerId,
    deviceId: device.id,
    deviceName: sanitizeText(updates.name, MDM_LIMITS.deviceNameMax),
    action: 'Policy Update' satisfies AuditAction,
    targetLabel: sanitizeText(`${updates.name} (${device.serialNumber})`, 120),
    actorEmail: sanitizeText(actorEmail, MDM_LIMITS.emailMax),
    status: 'Completed',
    notes: sanitizeText(`Updated assignment to ${updates.assigneeName} (${updates.department})`, MDM_LIMITS.notesMax),
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `devices/${device.id}`);
  }
}

export async function retireDevice(
  ownerId: string,
  actorEmail: string,
  device: ManagedDevice
): Promise<void> {
  const batch = writeBatch(db);
  const deviceRef = doc(db, 'devices', device.id);
  const auditRef = doc(collection(db, 'auditCommands'));

  batch.delete(deviceRef);
  batch.set(auditRef, {
    ownerId,
    deviceId: device.id,
    deviceName: sanitizeText(device.name, MDM_LIMITS.deviceNameMax),
    action: 'Retire' satisfies AuditAction,
    targetLabel: sanitizeText(`${device.name} (${device.serialNumber})`, 120),
    actorEmail: sanitizeText(actorEmail, MDM_LIMITS.emailMax),
    status: 'Completed',
    notes: 'Device unenrolled and retired from fleet inventory.',
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `devices/${device.id}`);
  }
}

export interface CreatePolicyInput {
  name: string;
  category: PolicyCategory;
  platform: PolicyPlatform;
  enforcement: PolicyEnforcement;
  description: string;
  ruleKey: string;
  ruleValue: string;
}

export async function createPolicy(
  ownerId: string,
  actorEmail: string,
  input: CreatePolicyInput
): Promise<void> {
  const name = sanitizeText(input.name, MDM_LIMITS.policyNameMax);
  const description = sanitizeText(input.description, MDM_LIMITS.policyDescMax);
  const ruleKey = sanitizeText(input.ruleKey, MDM_LIMITS.ruleKeyMax);
  const ruleValue = sanitizeText(input.ruleValue, MDM_LIMITS.ruleValueMax);

  if (name.length < MDM_LIMITS.policyNameMin || !description || !ruleKey || !ruleValue) {
    throw new Error('Policy name, rule key, value, and description are required.');
  }

  const batch = writeBatch(db);
  const policyRef = doc(collection(db, 'policies'));
  const auditRef = doc(collection(db, 'auditCommands'));

  batch.set(policyRef, {
    ownerId,
    name,
    category: input.category,
    platform: input.platform,
    enforcement: input.enforcement,
    description,
    ruleKey,
    ruleValue,
    enabled: true,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(auditRef, {
    ownerId,
    deviceId: '',
    deviceName: 'Fleet Policy',
    action: 'Policy Update' satisfies AuditAction,
    targetLabel: name,
    actorEmail: sanitizeText(actorEmail, MDM_LIMITS.emailMax),
    status: 'Completed',
    notes: sanitizeText(`Created ${input.platform} ${input.category} policy (${input.enforcement}).`, MDM_LIMITS.notesMax),
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, 'policies');
  }
}

export async function togglePolicyEnabled(
  ownerId: string,
  actorEmail: string,
  policy: CompliancePolicy
): Promise<void> {
  const batch = writeBatch(db);
  const policyRef = doc(db, 'policies', policy.id);
  const auditRef = doc(collection(db, 'auditCommands'));
  const nextEnabled = !policy.enabled;

  batch.update(policyRef, {
    enabled: nextEnabled,
    updatedAt: serverTimestamp(),
  });

  batch.set(auditRef, {
    ownerId,
    deviceId: '',
    deviceName: 'Fleet Policy',
    action: 'Policy Update' satisfies AuditAction,
    targetLabel: sanitizeText(policy.name, 120),
    actorEmail: sanitizeText(actorEmail, MDM_LIMITS.emailMax),
    status: 'Completed',
    notes: nextEnabled ? 'Policy activated for fleet enforcement.' : 'Policy paused.',
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `policies/${policy.id}`);
  }
}

export async function deletePolicy(policyId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'policies', policyId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `policies/${policyId}`);
  }
}

export interface CreateAppInput {
  name: string;
  bundleId: string;
  version: string;
  platform: DevicePlatform;
  assignment: AppAssignment;
  totalLicenses: number;
  autoUpdate: boolean;
}

export async function createManagedApp(
  ownerId: string,
  actorEmail: string,
  input: CreateAppInput
): Promise<void> {
  const name = sanitizeText(input.name, MDM_LIMITS.appNameMax);
  const bundleId = sanitizeText(input.bundleId, MDM_LIMITS.bundleIdMax);
  const version = sanitizeText(input.version, MDM_LIMITS.appVersionMax);
  const totalLicenses = Math.max(1, Math.min(100000, Math.round(input.totalLicenses)));

  if (!name || bundleId.length < MDM_LIMITS.bundleIdMin || !version) {
    throw new Error('Application name, bundle ID, and version are required.');
  }

  const batch = writeBatch(db);
  const appRef = doc(collection(db, 'managedApps'));
  const auditRef = doc(collection(db, 'auditCommands'));

  batch.set(appRef, {
    ownerId,
    name,
    bundleId,
    version,
    platform: input.platform,
    assignment: input.assignment,
    totalLicenses,
    installedCount: 0,
    autoUpdate: input.autoUpdate,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(auditRef, {
    ownerId,
    deviceId: '',
    deviceName: 'App Catalog',
    action: 'App Push' satisfies AuditAction,
    targetLabel: `${name} v${version}`,
    actorEmail: sanitizeText(actorEmail, MDM_LIMITS.emailMax),
    status: 'Completed',
    notes: sanitizeText(`Added ${input.platform} app (${input.assignment}, ${totalLicenses} licenses).`, MDM_LIMITS.notesMax),
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, 'managedApps');
  }
}

export async function pushManagedAppToFleet(
  ownerId: string,
  actorEmail: string,
  app: ManagedApp,
  matchingDeviceCount: number
): Promise<void> {
  const targetInstalled = Math.min(app.totalLicenses, Math.max(app.installedCount, matchingDeviceCount));
  const batch = writeBatch(db);
  const appRef = doc(db, 'managedApps', app.id);
  const auditRef = doc(collection(db, 'auditCommands'));

  batch.update(appRef, {
    installedCount: targetInstalled,
    assignment: app.assignment === 'Available' ? 'Required' : app.assignment,
    updatedAt: serverTimestamp(),
  });

  batch.set(auditRef, {
    ownerId,
    deviceId: '',
    deviceName: `${app.platform} Fleet`,
    action: 'App Push' satisfies AuditAction,
    targetLabel: sanitizeText(`${app.name} v${app.version}`, 120),
    actorEmail: sanitizeText(actorEmail, MDM_LIMITS.emailMax),
    status: 'Completed',
    notes: sanitizeText(`Deployed package to ${targetInstalled} ${app.platform} endpoints.`, MDM_LIMITS.notesMax),
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `managedApps/${app.id}`);
  }
}

export async function deleteManagedApp(appId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'managedApps', appId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `managedApps/${appId}`);
  }
}

export interface CreateTokenInput {
  label: string;
  platform: DevicePlatform;
  department: string;
  enrollmentType: EnrollmentType;
  maxUses: number;
}

export async function createEnrollmentToken(
  ownerId: string,
  actorEmail: string,
  input: CreateTokenInput
): Promise<void> {
  const label = sanitizeText(input.label, MDM_LIMITS.tokenLabelMax);
  const department = sanitizeText(input.department, MDM_LIMITS.departmentMax);
  const maxUses = Math.max(1, Math.min(10000, Math.round(input.maxUses)));

  if (label.length < MDM_LIMITS.tokenLabelMin || !department) {
    throw new Error('Token label and department are required.');
  }

  const prefix = input.platform.slice(0, 3).toUpperCase();
  const rand = Math.random().toString(36).substring(2, 8).toUpperCase();
  const code = `FV-${prefix}-${rand}`;

  const batch = writeBatch(db);
  const tokenRef = doc(collection(db, 'enrollmentTokens'));
  const auditRef = doc(collection(db, 'auditCommands'));

  batch.set(tokenRef, {
    ownerId,
    label,
    platform: input.platform,
    department,
    enrollmentType: input.enrollmentType,
    code,
    status: 'Active',
    usedCount: 0,
    maxUses,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(auditRef, {
    ownerId,
    deviceId: '',
    deviceName: 'Enrollment',
    action: 'Token Issued' satisfies AuditAction,
    targetLabel: `${label} (${code})`,
    actorEmail: sanitizeText(actorEmail, MDM_LIMITS.emailMax),
    status: 'Completed',
    notes: sanitizeText(`Issued ${input.enrollmentType} token for ${department}.`, MDM_LIMITS.notesMax),
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, 'enrollmentTokens');
  }
}

export async function revokeEnrollmentToken(token: EnrollmentToken): Promise<void> {
  try {
    await updateDoc(doc(db, 'enrollmentTokens', token.id), {
      status: 'Revoked',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `enrollmentTokens/${token.id}`);
  }
}

export async function seedSampleFleet(ownerId: string, actorEmail: string): Promise<void> {
  const batch = writeBatch(db);

  // Guarded to <= 10 created/updated docs per quota efficiency guidelines
  const sampleDevices = [
    {
      name: 'ENG-MBP-014',
      model: 'MacBook Pro 16" (M4 Pro)',
      platform: 'macOS',
      osVersion: '15.4.1',
      osBuild: '24E263',
      serialNumber: 'C02YM4P8MD6R',
      assigneeName: 'Elena Rostova',
      assigneeEmail: 'elena.rostova@acme.io',
      department: 'Platform Engineering',
      ownership: 'Corporate',
      complianceStatus: 'Compliant',
      lockState: 'Unlocked',
      diskEncrypted: true,
      passcodeCompliant: true,
      activationLockEnabled: true,
      storageUsedPct: 48,
      batteryPct: 87,
      ipAddress: '10.24.12.104',
    },
    {
      name: 'EXEC-IPH-002',
      model: 'iPhone 16 Pro',
      platform: 'iOS',
      osVersion: '18.3.1',
      osBuild: '22D72',
      serialNumber: 'F2LN89Q1P90K',
      assigneeName: 'Marcus Vance',
      assigneeEmail: 'marcus.vance@acme.io',
      department: 'Executive',
      ownership: 'Corporate',
      complianceStatus: 'Outdated OS',
      lockState: 'Unlocked',
      diskEncrypted: true,
      passcodeCompliant: true,
      activationLockEnabled: true,
      storageUsedPct: 62,
      batteryPct: 71,
      ipAddress: '172.16.88.19',
    },
    {
      name: 'OPS-PIX-029',
      model: 'Pixel 9 Pro',
      platform: 'Android',
      osVersion: '15.0',
      osBuild: 'AP4A.250205',
      serialNumber: '4829PX9PRO11',
      assigneeName: 'Priya Nair',
      assigneeEmail: 'priya.nair@acme.io',
      department: 'Field Operations',
      ownership: 'Corporate',
      complianceStatus: 'Compliant',
      lockState: 'Unlocked',
      diskEncrypted: true,
      passcodeCompliant: true,
      activationLockEnabled: false,
      storageUsedPct: 31,
      batteryPct: 94,
      ipAddress: '10.24.45.211',
    },
    {
      name: 'FIN-TPD-008',
      model: 'ThinkPad X1 Carbon Gen 12',
      platform: 'Windows',
      osVersion: '11 24H2',
      osBuild: '26100.3476',
      serialNumber: 'PF4X1C128890',
      assigneeName: 'David Chen',
      assigneeEmail: 'david.chen@acme.io',
      department: 'Finance',
      ownership: 'Corporate',
      complianceStatus: 'Non-Compliant',
      lockState: 'Unlocked',
      diskEncrypted: false,
      passcodeCompliant: true,
      activationLockEnabled: false,
      storageUsedPct: 74,
      batteryPct: 63,
      ipAddress: '10.24.19.77',
    },
    {
      name: 'DES-MBA-041',
      model: 'MacBook Air 15" (M3)',
      platform: 'macOS',
      osVersion: '15.4.1',
      osBuild: '24E263',
      serialNumber: 'C02ZM3A15772',
      assigneeName: 'Hannah Brooks',
      assigneeEmail: 'hannah.brooks@acme.io',
      department: 'Product Design',
      ownership: 'BYOD',
      complianceStatus: 'Compliant',
      lockState: 'Unlocked',
      diskEncrypted: true,
      passcodeCompliant: true,
      activationLockEnabled: true,
      storageUsedPct: 55,
      batteryPct: 79,
      ipAddress: '192.168.4.52',
    },
  ];

  for (const item of sampleDevices) {
    const ref = doc(collection(db, 'devices'));
    batch.set(ref, {
      ...item,
      ownerId,
      lastCheckIn: serverTimestamp(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  const samplePolicies = [
    {
      name: 'Full-Disk Hardware Encryption',
      category: 'Encryption',
      platform: 'All',
      enforcement: 'Auto-Quarantine',
      description: 'Require FileVault, BitLocker, or AES-256 hardware encryption across all managed endpoints.',
      ruleKey: 'disk_encryption_required',
      ruleValue: 'true',
      enabled: true,
    },
    {
      name: 'Alphanumeric Passcode & 5m Lock',
      category: 'Passcode',
      platform: 'All',
      enforcement: 'Flag Non-Compliant',
      description: 'Enforce minimum 8-character passcode complexity with 5-minute idle screen lock.',
      ruleKey: 'min_passcode_length',
      ruleValue: '8_chars_5m_timeout',
      enabled: true,
    },
    {
      name: 'macOS & iOS Minimum Patch Level',
      category: 'OS Baseline',
      platform: 'iOS',
      enforcement: 'Notify User',
      description: 'Endpoints must run iOS 18.4+ within 14 days of security release.',
      ruleKey: 'min_os_version',
      ruleValue: '18.4.0',
      enabled: true,
    },
  ];

  for (const pol of samplePolicies) {
    const ref = doc(collection(db, 'policies'));
    batch.set(ref, {
      ...pol,
      ownerId,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  const sampleApps = [
    {
      name: 'CrowdStrike Falcon Sensor',
      bundleId: 'com.crowdstrike.falcon.App',
      version: '7.18.0',
      platform: 'macOS',
      assignment: 'Required',
      totalLicenses: 50,
      installedCount: 2,
      autoUpdate: true,
    },
    {
      name: 'Okta Verify Enterprise',
      bundleId: 'com.okta.mobile',
      version: '9.32.0',
      platform: 'iOS',
      assignment: 'Required',
      totalLicenses: 100,
      installedCount: 1,
      autoUpdate: true,
    },
  ];

  for (const app of sampleApps) {
    const ref = doc(collection(db, 'managedApps'));
    batch.set(ref, {
      ...app,
      ownerId,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
    // Record audit entry and mark profile seeded
    await addDoc(collection(db, 'auditCommands'), {
      ownerId,
      deviceId: '',
      deviceName: 'Fleet Onboarding',
      action: 'Enroll' satisfies AuditAction,
      targetLabel: 'Sample Corporate Fleet (5 devices)',
      actorEmail: sanitizeText(actorEmail, MDM_LIMITS.emailMax),
      status: 'Completed',
      notes: 'Loaded baseline endpoints, security policies, and managed apps.',
      createdAt: serverTimestamp(),
    });
    await updateDoc(doc(db, 'users', ownerId), {
      seededSampleFleet: true,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'devices');
  }
}
