import { GoogleAuthProvider, signInWithPopup } from 'firebase/auth';
import { auth } from '../lib/firebase';
import { requestChromeAdminTokenWithClientId } from '../lib/gsi';
import firebaseConfig from '../../firebase-applet-config.json';

export const ANDROID_MDM_SCOPE = 'https://www.googleapis.com/auth/androidmanagement';
const ANDROID_API_BASE = 'https://androidmanagement.googleapis.com/v1';

// In-memory only Android Management OAuth token (never stored in localStorage/sessionStorage)
let cachedAndroidToken: string | null = null;

export function getCachedAndroidMdmToken(): string | null {
  return cachedAndroidToken;
}

export function clearCachedAndroidMdmToken(): void {
  cachedAndroidToken = null;
}

export async function authorizeAndroidMdm(customClientId?: string): Promise<string> {
  if (customClientId?.trim()) {
    const token = await requestChromeAdminTokenWithClientId(customClientId.trim(), [
      ANDROID_MDM_SCOPE,
    ]);
    cachedAndroidToken = token;
    return token;
  }

  // Use Firebase Auth popup so it routes through firebaseapp.com/__/auth/handler
  // and works on every Firebase Authorized Domain without extra JS origins.
  const provider = new GoogleAuthProvider();
  provider.addScope(ANDROID_MDM_SCOPE);
  provider.setCustomParameters({ prompt: 'select_account' });

  const result = await signInWithPopup(auth, provider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  if (!credential?.accessToken) {
    throw new Error('Google did not return an Android Management access token.');
  }
  cachedAndroidToken = credential.accessToken;
  return credential.accessToken;
}

export interface AndroidEnterprise {
  name: string;
  enterpriseDisplayName?: string;
}

export interface AndroidDevice {
  name: string;
  enrollmentTime?: string;
  lastStatusReportTime?: string;
  lastPolicySyncTime?: string;
  state?: string;
  appliedState?: string;
  policyName?: string;
  managementMode?: string;
  hardwareInfo?: {
    brand?: string;
    model?: string;
    manufacturer?: string;
    serialNumber?: string;
  };
  softwareInfo?: {
    androidVersion?: string;
    securityPatchLevel?: string;
    androidBuildNumber?: string;
  };
  memoryInfo?: {
    totalRam?: string;
  };
}

export interface AndroidPolicyConfig {
  id: string;
  passwordQuality:
    | 'PASSWORD_QUALITY_UNSPECIFIED'
    | 'NUMERIC'
    | 'NUMERIC_COMPLEX'
    | 'ALPHABETIC'
    | 'ALPHANUMERIC'
    | 'COMPLEX';
  minPasswordLength: number;
  cameraDisabled: boolean;
  usbFileTransferDisabled: boolean;
  debuggingFeaturesAllowed: boolean;
  screenCaptureDisabled: boolean;
  factoryResetDisabled: boolean;
  installAppsDisabled: boolean;
  kioskPackageName: string;
  forceInstallPackages: string[];
}

export interface AndroidPolicyRecord {
  name: string;
  version?: string;
  cameraDisabled?: boolean;
  usbFileTransferDisabled?: boolean;
  debuggingFeaturesAllowed?: boolean;
  screenCaptureDisabled?: boolean;
  factoryResetDisabled?: boolean;
  installAppsDisabled?: boolean;
  passwordRequirements?: {
    passwordQuality?: string;
    passwordMinimumLength?: number;
  };
  applications?: Array<{
    packageName?: string;
    installType?: string;
  }>;
}

export interface AndroidEnrollmentTokenResult {
  name: string;
  value: string;
  expirationTimestamp?: string;
  qrCode?: string;
}

export type AndroidCommandType =
  | 'LOCK'
  | 'REBOOT'
  | 'RESET_PASSWORD'
  | 'START_LOST_MODE'
  | 'STOP_LOST_MODE'
  | 'RELINQUISH_OWNERSHIP';

async function callJsonApi<T>(
  url: string,
  options: RequestInit,
  fallbackFn?: () => Promise<T>
): Promise<T> {
  try {
    const res = await fetch(url, options);
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json') || (res.status === 404 && fallbackFn)) {
      if (fallbackFn) return fallbackFn();
    }
    const payload = (await res.json().catch(() => ({}))) as {
      error?: string | { message?: string };
    } & T;
    if (!res.ok) {
      const msg =
        typeof payload.error === 'string'
          ? payload.error
          : payload.error?.message || `Request failed (HTTP ${res.status}).`;
      throw new Error(msg);
    }
    return payload;
  } catch (err) {
    if (fallbackFn && err instanceof TypeError) {
      return fallbackFn();
    }
    throw err;
  }
}

export async function listAndroidEnterprises(
  accessToken: string,
  projectId: string = firebaseConfig.projectId
): Promise<AndroidEnterprise[]> {
  const qs = `projectId=${encodeURIComponent(projectId)}`;
  const data = await callJsonApi<{ enterprises?: AndroidEnterprise[] }>(
    `/api/android-mdm/enterprises?${qs}`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
    async () => {
      const res = await fetch(`${ANDROID_API_BASE}/enterprises?${qs}`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      const body = (await res.json().catch(() => ({}))) as {
        enterprises?: AndroidEnterprise[];
        error?: { message?: string };
      };
      if (!res.ok) throw new Error(body.error?.message || `Android API HTTP ${res.status}`);
      return body;
    }
  );
  return Array.isArray(data.enterprises) ? data.enterprises : [];
}

export async function createAndroidSignupUrl(
  accessToken: string,
  callbackUrl: string,
  projectId: string = firebaseConfig.projectId
): Promise<{ name: string; url: string }> {
  return callJsonApi<{ name: string; url: string }>(
    '/api/android-mdm/signup-url',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ projectId, callbackUrl }),
    },
    async () => {
      const qs = new URLSearchParams({ projectId, callbackUrl }).toString();
      const res = await fetch(`${ANDROID_API_BASE}/signupUrls?${qs}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      const body = (await res.json().catch(() => ({}))) as {
        name?: string;
        url?: string;
        error?: { message?: string };
      };
      if (!res.ok || !body.name || !body.url) {
        throw new Error(body.error?.message || `Unable to create signup URL (HTTP ${res.status}).`);
      }
      return { name: body.name, url: body.url };
    }
  );
}

export async function bindAndroidEnterprise(
  accessToken: string,
  input: {
    signupUrlName: string;
    enterpriseToken: string;
    projectId?: string;
    displayName?: string;
  }
): Promise<AndroidEnterprise> {
  const projectId = input.projectId || firebaseConfig.projectId;
  return callJsonApi<AndroidEnterprise>(
    '/api/android-mdm/enterprises',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({
        projectId,
        signupUrlName: input.signupUrlName,
        enterpriseToken: input.enterpriseToken,
        enterpriseDisplayName: input.displayName || 'PWX Global Android MDM',
      }),
    },
    async () => {
      const qs = new URLSearchParams({
        projectId,
        signupUrlName: input.signupUrlName,
        enterpriseToken: input.enterpriseToken,
      }).toString();
      const res = await fetch(`${ANDROID_API_BASE}/enterprises?${qs}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          enterpriseDisplayName: input.displayName || 'PWX Global Android MDM',
        }),
      });
      const body = (await res.json().catch(() => ({}))) as AndroidEnterprise & {
        error?: { message?: string };
      };
      if (!res.ok || !body.name) {
        throw new Error(body.error?.message || `Unable to bind enterprise (HTTP ${res.status}).`);
      }
      return body;
    }
  );
}

export async function listAndroidDevices(
  accessToken: string,
  enterpriseName: string
): Promise<AndroidDevice[]> {
  const qs = `enterpriseName=${encodeURIComponent(enterpriseName)}`;
  const data = await callJsonApi<{ devices?: AndroidDevice[] }>(
    `/api/android-mdm/devices?${qs}`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
    async () => {
      const res = await fetch(`${ANDROID_API_BASE}/${enterpriseName}/devices?pageSize=100`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      const body = (await res.json().catch(() => ({}))) as {
        devices?: AndroidDevice[];
        error?: { message?: string };
      };
      if (!res.ok) throw new Error(body.error?.message || `Android API HTTP ${res.status}`);
      return body;
    }
  );
  return Array.isArray(data.devices) ? data.devices : [];
}

export async function issueAndroidDeviceCommand(
  accessToken: string,
  deviceName: string,
  type: AndroidCommandType,
  extra?: { newPassword?: string; lostModeMessage?: string }
): Promise<unknown> {
  const commandBody: Record<string, unknown> = { type };
  if (type === 'RESET_PASSWORD' && extra?.newPassword) {
    commandBody.newPassword = extra.newPassword;
  }
  if (type === 'START_LOST_MODE' && extra?.lostModeMessage) {
    commandBody.startLostModeParams = {
      lostMessage: { defaultMessage: extra.lostModeMessage },
    };
  }
  if (type === 'STOP_LOST_MODE') {
    commandBody.stopLostModeParams = {};
  }

  return callJsonApi(
    '/api/android-mdm/devices/command',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ deviceName, command: commandBody }),
    },
    async () => {
      const res = await fetch(`${ANDROID_API_BASE}/${deviceName}:issueCommand`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify(commandBody),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
      if (!res.ok) throw new Error(body.error?.message || `Command failed (HTTP ${res.status}).`);
      return body;
    }
  );
}

export async function wipeAndroidDevice(
  accessToken: string,
  deviceName: string,
  preserveResetProtection = false
): Promise<void> {
  await callJsonApi(
    '/api/android-mdm/devices/wipe',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ deviceName, preserveResetProtection }),
    },
    async () => {
      const qs = preserveResetProtection
        ? '?wipeDataFlags=PRESERVE_RESET_PROTECTION_DATA'
        : '';
      const res = await fetch(`${ANDROID_API_BASE}/${deviceName}${qs}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
        throw new Error(body.error?.message || `Wipe failed (HTTP ${res.status}).`);
      }
      return {};
    }
  );
}

export async function listAndroidPolicies(
  accessToken: string,
  enterpriseName: string
): Promise<AndroidPolicyRecord[]> {
  const qs = `enterpriseName=${encodeURIComponent(enterpriseName)}`;
  const data = await callJsonApi<{ policies?: AndroidPolicyRecord[] }>(
    `/api/android-mdm/policies?${qs}`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
    async () => {
      const res = await fetch(`${ANDROID_API_BASE}/${enterpriseName}/policies`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      const body = (await res.json().catch(() => ({}))) as {
        policies?: AndroidPolicyRecord[];
        error?: { message?: string };
      };
      if (!res.ok) throw new Error(body.error?.message || `Android API HTTP ${res.status}`);
      return body;
    }
  );
  return Array.isArray(data.policies) ? data.policies : [];
}

function buildAndroidPolicyPayload(config: AndroidPolicyConfig): Record<string, unknown> {
  const apps: Array<{ packageName: string; installType: string }> = [];
  const seen = new Set<string>();
  const kiosk = config.kioskPackageName.trim();
  if (kiosk) {
    apps.push({ packageName: kiosk, installType: 'KIOSK' });
    seen.add(kiosk);
  }
  for (const raw of config.forceInstallPackages) {
    const pkg = raw.trim();
    if (!pkg || seen.has(pkg)) continue;
    apps.push({ packageName: pkg, installType: 'FORCE_INSTALLED' });
    seen.add(pkg);
  }

  return {
    cameraDisabled: config.cameraDisabled,
    usbFileTransferDisabled: config.usbFileTransferDisabled,
    debuggingFeaturesAllowed: config.debuggingFeaturesAllowed,
    screenCaptureDisabled: config.screenCaptureDisabled,
    factoryResetDisabled: config.factoryResetDisabled,
    installAppsDisabled: config.installAppsDisabled,
    passwordRequirements: {
      passwordQuality: config.passwordQuality,
      passwordMinimumLength: Math.max(4, Math.min(16, Math.round(config.minPasswordLength || 6))),
    },
    ...(apps.length > 0 ? { applications: apps } : {}),
  };
}

export async function upsertAndroidPolicy(
  accessToken: string,
  enterpriseName: string,
  config: AndroidPolicyConfig
): Promise<AndroidPolicyRecord> {
  const policyBody = buildAndroidPolicyPayload(config);
  return callJsonApi<AndroidPolicyRecord>(
    '/api/android-mdm/policies',
    {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({
        enterpriseName,
        policyId: config.id || 'default',
        policy: policyBody,
      }),
    },
    async () => {
      const policyName = `${enterpriseName}/policies/${encodeURIComponent(config.id || 'default')}`;
      const res = await fetch(`${ANDROID_API_BASE}/${policyName}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify(policyBody),
      });
      const body = (await res.json().catch(() => ({}))) as AndroidPolicyRecord & {
        error?: { message?: string };
      };
      if (!res.ok) throw new Error(body.error?.message || `Policy save failed (HTTP ${res.status}).`);
      return body;
    }
  );
}

export async function createAndroidEnrollmentToken(
  accessToken: string,
  enterpriseName: string,
  policyName: string,
  durationSeconds = 3600 * 24 * 7
): Promise<AndroidEnrollmentTokenResult> {
  return callJsonApi<AndroidEnrollmentTokenResult>(
    '/api/android-mdm/enrollment-tokens',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ enterpriseName, policyName, durationSeconds }),
    },
    async () => {
      const res = await fetch(`${ANDROID_API_BASE}/${enterpriseName}/enrollmentTokens`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          policyName,
          duration: `${Math.max(300, Math.min(2592000, Math.round(durationSeconds)))}s`,
        }),
      });
      const body = (await res.json().catch(() => ({}))) as AndroidEnrollmentTokenResult & {
        error?: { message?: string };
      };
      if (!res.ok || !body.value) {
        throw new Error(body.error?.message || `Token creation failed (HTTP ${res.status}).`);
      }
      return body;
    }
  );
}

// ============================================================================
// Apple Configuration Profile (.mobileconfig) & Windows Script Downloads
// ============================================================================

export async function generateAppleMobileConfig(
  firebaseIdToken: string,
  config: {
    organization: string;
    displayName: string;
    identifierPrefix: string;
    requirePasscode: boolean;
    minPasscodeLength: number;
    maxInactivityMinutes: number;
    disableCamera: boolean;
    disableAppInstall: boolean;
    requireEncryptedBackup: boolean;
    wifiSsid?: string;
    wifiPassword?: string;
    mdmServerUrl?: string;
    apnsTopic?: string;
  }
): Promise<string> {
  const res = await fetch('/api/apple-mdm/profile', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${firebaseIdToken}`,
    },
    body: JSON.stringify(config),
  });
  if (!res.ok) {
    const errBody = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(errBody.error || `Apple profile generation failed (HTTP ${res.status}).`);
  }
  return res.text();
}

export interface MdmCheckinRecord {
  deviceId: string;
  ownerId: string;
  deviceName: string;
  platform: 'Android' | 'iOS' | 'macOS' | 'Windows' | 'Linux';
  osVersion: string;
  serialNumber: string;
  model: string;
  diskEncrypted: boolean;
  passcodeCompliant: boolean;
  batteryPct: number | null;
  ipAddress: string;
  lastCheckInIso: string;
}

export async function fetchMdmCheckinToken(
  firebaseIdToken: string
): Promise<{ token: string; checkinUrl: string }> {
  const res = await fetch('/api/mdm/checkin/token', {
    headers: { Authorization: `Bearer ${firebaseIdToken}` },
  });
  const body = (await res.json().catch(() => ({}))) as {
    token?: string;
    checkinUrl?: string;
    error?: string;
  };
  if (!res.ok || !body.token) {
    throw new Error(body.error || `Unable to fetch check-in token (HTTP ${res.status}).`);
  }
  return {
    token: body.token,
    checkinUrl: body.checkinUrl || `${window.location.origin}/api/mdm/checkin`,
  };
}

export async function fetchMdmCheckinDevices(
  firebaseIdToken: string
): Promise<MdmCheckinRecord[]> {
  try {
    const res = await fetch('/api/mdm/checkin/devices', {
      headers: { Authorization: `Bearer ${firebaseIdToken}` },
    });
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json') || !res.ok) return [];
    const body = (await res.json().catch(() => ({}))) as { devices?: MdmCheckinRecord[] };
    return Array.isArray(body.devices) ? body.devices : [];
  } catch {
    return [];
  }
}

export async function generateWindowsEnrollmentScript(
  firebaseIdToken: string,
  options: {
    serverOrigin: string;
    enforceScreenLock: boolean;
    screenLockMinutes: number;
  }
): Promise<string> {
  const res = await fetch('/api/windows-mdm/script', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${firebaseIdToken}`,
    },
    body: JSON.stringify(options),
  });
  if (!res.ok) {
    const errBody = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(errBody.error || `Windows script generation failed (HTTP ${res.status}).`);
  }
  return res.text();
}
