import type { Timestamp } from 'firebase/firestore';

export type DevicePlatform = 'macOS' | 'iOS' | 'Android' | 'Windows';
export type PolicyPlatform = 'All' | DevicePlatform | 'Linux';
export type DeviceOwnership = 'Corporate' | 'BYOD';
export type ComplianceStatus = 'Compliant' | 'Outdated OS' | 'Non-Compliant' | 'Locked' | 'Wiped';
export type LockState = 'Unlocked' | 'Locked' | 'Lost Mode';

export type PolicyCategory =
  | 'Encryption'
  | 'OS Baseline'
  | 'Passcode'
  | 'Network & VPN'
  | 'Restrictions';
export type PolicyEnforcement = 'Flag Non-Compliant' | 'Notify User' | 'Auto-Quarantine';

export type AppAssignment = 'Required' | 'Available' | 'Blocked';

export type EnrollmentType =
  | 'Zero-Touch ADE'
  | 'Android Enterprise'
  | 'Windows Autopilot'
  | 'User-Approved BYOD';
export type TokenStatus = 'Active' | 'Revoked' | 'Expired';

export type AuditAction =
  | 'Enroll'
  | 'Sync'
  | 'Lock'
  | 'Unlock'
  | 'Lost Mode'
  | 'Clear Lost Mode'
  | 'OS Update'
  | 'Remote Wipe'
  | 'Retire'
  | 'Policy Update'
  | 'App Push'
  | 'Token Issued';

export type AuditStatus = 'Completed' | 'Dispatched' | 'Failed';

export const MDM_LIMITS = {
  idRegex: /^[a-zA-Z0-9_-]+$/,
  serialRegex: /^[A-Za-z0-9-]+$/,
  tokenCodeRegex: /^[A-Z0-9-]+$/,
  deviceNameMax: 80,
  modelMax: 80,
  osVersionMax: 32,
  osBuildMax: 32,
  serialMin: 4,
  serialMax: 32,
  assigneeNameMax: 80,
  emailMin: 3,
  emailMax: 120,
  departmentMax: 60,
  ipMax: 45,
  policyNameMin: 2,
  policyNameMax: 80,
  policyDescMax: 240,
  ruleKeyMax: 48,
  ruleValueMax: 64,
  appNameMax: 80,
  bundleIdMin: 2,
  bundleIdMax: 100,
  appVersionMax: 32,
  tokenLabelMin: 2,
  tokenLabelMax: 80,
  tokenCodeMin: 8,
  tokenCodeMax: 32,
  notesMax: 240,
} as const;

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  role: 'fleet_admin';
  seededSampleFleet: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface ManagedDevice {
  id: string;
  ownerId: string;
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
  complianceStatus: ComplianceStatus;
  lockState: LockState;
  diskEncrypted: boolean;
  passcodeCompliant: boolean;
  activationLockEnabled: boolean;
  storageUsedPct: number;
  batteryPct: number;
  ipAddress: string;
  lastCheckIn?: Timestamp;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface CompliancePolicy {
  id: string;
  ownerId: string;
  name: string;
  category: PolicyCategory;
  platform: PolicyPlatform;
  enforcement: PolicyEnforcement;
  description: string;
  ruleKey: string;
  ruleValue: string;
  enabled: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface ManagedApp {
  id: string;
  ownerId: string;
  name: string;
  bundleId: string;
  version: string;
  platform: DevicePlatform;
  assignment: AppAssignment;
  totalLicenses: number;
  installedCount: number;
  autoUpdate: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface EnrollmentToken {
  id: string;
  ownerId: string;
  label: string;
  platform: DevicePlatform;
  department: string;
  enrollmentType: EnrollmentType;
  code: string;
  status: TokenStatus;
  usedCount: number;
  maxUses: number;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface AuditCommand {
  id: string;
  ownerId: string;
  deviceId: string;
  deviceName: string;
  action: AuditAction;
  targetLabel: string;
  actorEmail: string;
  status: AuditStatus;
  notes: string;
  createdAt?: Timestamp;
}

export interface ChromeBrowserRecentUser {
  email?: string;
  type?: string;
}

export interface ChromeBrowserInstanceProfile {
  id?: string;
  name?: string;
  lastPolicyFetchTime?: string;
  lastStatusReportTime?: string;
}

export interface ChromeBrowserInstance {
  browserVersion?: string;
  channel?: string;
  executablePath?: string;
  lastStatusReportTime?: string;
  profiles?: ChromeBrowserInstanceProfile[];
}

export interface ChromeBrowserDevice {
  deviceId: string;
  virtualDeviceId?: string;
  machineName?: string;
  osPlatform?: string;
  osVersion?: string;
  browserVersions?: string[];
  browsers?: ChromeBrowserInstance[];
  orgUnitPath?: string;
  lastActivityTime?: string;
  lastRegistrationTime?: string;
  policyCount?: number;
  extensionCount?: number;
  recentUsers?: ChromeBrowserRecentUser[];
}

export interface ChromeProfileReportingData {
  browserVersion?: string;
  osVersion?: string;
  osName?: string;
  browserExecutablePath?: string;
  extensionCount?: number;
  installedExtensions?: unknown[];
  profileExtensions?: unknown[];
  browserChannel?: string;
  [key: string]: unknown;
}

export interface ChromeManagedProfile {
  name: string;
  profilePermanentId?: string;
  profileId?: string;
  displayName?: string;
  userEmail?: string;
  chromeSignedInUserEmail?: string;
  profileType?: string;
  identityProvider?: string;
  affiliated?: boolean;
  affiliationState?: string;
  policyCount?: number | string;
  osPlatformType?: string;
  lastSyncTime?: string;
  lastActivityTime?: string;
  lastPolicySyncTime?: string;
  lastStatusReportTime?: string;
  osInfo?: {
    osName?: string;
    osVersion?: string;
    deviceModel?: string;
  };
  browserInfo?: {
    browserVersion?: string;
    channel?: string;
    executablePath?: string;
  };
  reportingData?: ChromeProfileReportingData | ChromeProfileReportingData[];
}

export interface ChromeBrowserRecord {
  id: string;
  ownerId: string;
  deviceId: string;
  machineName: string;
  osPlatform: string;
  osVersion: string;
  chromeVersion: string;
  orgUnitPath: string;
  signedInUsers: string;
  policyCount: number;
  extensionCount: number;
  lastActivityText: string;
  source: 'Google Admin CSV' | 'Manual Entry' | 'Chrome Extension';
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}


