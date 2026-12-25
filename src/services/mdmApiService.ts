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
  // Passcode & Security
  passwordQuality:
    | 'PASSWORD_QUALITY_UNSPECIFIED'
    | 'NUMERIC'
    | 'NUMERIC_COMPLEX'
    | 'ALPHABETIC'
    | 'ALPHANUMERIC'
    | 'COMPLEX';
  minPasswordLength: number;
  maximumFailedPasswordsForWipe: number;
  maximumTimeToLockSeconds: number;
  encryptionPolicy:
    | 'ENCRYPTION_POLICY_UNSPECIFIED'
    | 'ENABLED_WITHOUT_PASSWORD'
    | 'ENABLED_WITH_PASSWORD';
  blockUnknownSources: boolean;
  alwaysOnVpnPackage: string;
  alwaysOnVpnLockdown: boolean;
  minimumApiLevel: number;
  // Hardware & System Restrictions
  cameraDisabled: boolean;
  usbFileTransferDisabled: boolean;
  debuggingFeaturesAllowed: boolean;
  screenCaptureDisabled: boolean;
  setWallpaperDisabled: boolean;
  factoryResetDisabled: boolean;
  installAppsDisabled: boolean;
  uninstallAppsDisabled: boolean;
  bluetoothDisabled: boolean;
  wifiConfigDisabled: boolean;
  tetheringConfigDisabled: boolean;
  mountPhysicalMediaDisabled: boolean;
  safeBootDisabled: boolean;
  outgoingBeamDisabled: boolean;
  smsDisabled: boolean;
  outgoingCallsDisabled: boolean;
  adjustVolumeDisabled: boolean;
  addUserDisabled: boolean;
  removeUserDisabled: boolean;
  modifyAccountsDisabled: boolean;
  statusBarDisabled: boolean;
  locationMode:
    | 'LOCATION_MODE_UNSPECIFIED'
    | 'LOCATION_ENFORCED'
    | 'LOCATION_DISABLED'
    | 'LOCATION_USER_CHOICE';
  // System Updates & Power
  systemUpdateType:
    | 'SYSTEM_UPDATE_TYPE_UNSPECIFIED'
    | 'AUTOMATIC'
    | 'WINDOWED'
    | 'POSTPONE';
  stayOnPluggedIn: boolean;
  playStoreMode: 'PLAY_STORE_MODE_UNSPECIFIED' | 'WHITELIST' | 'BLACKLIST';
  // Kiosk, Apps, Wallpaper, OEMConfig & Support Messaging
  kioskPackageName: string;
  kioskDisablePowerMenu: boolean;
  kioskDisableStatusBar: boolean;
  universalWallpaperEnabled: boolean;
  universalWallpaperUrl: string;
  lenovoOemConfigEnabled: boolean;
  lenovoOemConfigTemplateId: string;
  appManagedConfigTemplates: Record<string, string>;
  appManagedConfigurations: Record<string, Record<string, unknown>>;
  forceInstallPackages: string[];
  blockedPackages: string[];
  availablePackages: string[];
  lockScreenMessage: string;
  shortSupportMessage: string;
}

export interface AndroidPolicyRecord {
  name: string;
  version?: string;
  cameraDisabled?: boolean;
  usbFileTransferDisabled?: boolean;
  debuggingFeaturesAllowed?: boolean;
  screenCaptureDisabled?: boolean;
  setWallpaperDisabled?: boolean;
  factoryResetDisabled?: boolean;
  installAppsDisabled?: boolean;
  uninstallAppsDisabled?: boolean;
  bluetoothDisabled?: boolean;
  wifiConfigDisabled?: boolean;
  tetheringConfigDisabled?: boolean;
  mountPhysicalMediaDisabled?: boolean;
  safeBootDisabled?: boolean;
  outgoingBeamDisabled?: boolean;
  smsDisabled?: boolean;
  outgoingCallsDisabled?: boolean;
  adjustVolumeDisabled?: boolean;
  addUserDisabled?: boolean;
  removeUserDisabled?: boolean;
  modifyAccountsDisabled?: boolean;
  statusBarDisabled?: boolean;
  locationMode?: string;
  encryptionPolicy?: string;
  minimumApiLevel?: number;
  maximumTimeToLock?: string;
  playStoreMode?: string;
  stayOnPluggedModes?: string[];
  systemUpdate?: { type?: string };
  alwaysOnVpnPackage?: { packageName?: string; lockdownEnabled?: boolean };
  advancedSecurityOverrides?: { untrustedAppsPolicy?: string };
  deviceOwnerLockScreenInfo?: { defaultMessage?: string };
  shortSupportMessage?: { defaultMessage?: string };
  kioskCustomization?: {
    powerButtonActions?: string;
    statusBar?: string;
  };
  passwordRequirements?: {
    passwordQuality?: string;
    passwordMinimumLength?: number;
    maximumFailedPasswordsForWipe?: number;
  };
  applications?: Array<{
    packageName?: string;
    installType?: string;
    managedConfiguration?: Record<string, unknown>;
    managedConfigurationTemplate?: { templateId?: string };
  }>;
  [key: string]: unknown;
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

export const LENOVO_OEMCONFIG_PACKAGE = 'com.lenovo.oemconfig.rel';
export const MICROSOFT_LAUNCHER_PACKAGE = 'com.microsoft.launcher';

const MS_LAUNCHER_WALLPAPER_URL_KEY = 'com.microsoft.launcher.Wallpaper.URL';
const MS_LAUNCHER_WALLPAPER_CHANGE_KEY = 'com.microsoft.launcher.Wallpaper.URL.UserChangeAllowed';

export function defaultAndroidPolicyConfig(id = 'default'): AndroidPolicyConfig {
  return {
    id,
    passwordQuality: 'NUMERIC_COMPLEX',
    minPasswordLength: 6,
    maximumFailedPasswordsForWipe: 0,
    maximumTimeToLockSeconds: 0,
    encryptionPolicy: 'ENCRYPTION_POLICY_UNSPECIFIED',
    blockUnknownSources: true,
    alwaysOnVpnPackage: '',
    alwaysOnVpnLockdown: false,
    minimumApiLevel: 0,
    cameraDisabled: false,
    usbFileTransferDisabled: false,
    debuggingFeaturesAllowed: false,
    screenCaptureDisabled: false,
    setWallpaperDisabled: false,
    factoryResetDisabled: true,
    installAppsDisabled: false,
    uninstallAppsDisabled: false,
    bluetoothDisabled: false,
    wifiConfigDisabled: false,
    tetheringConfigDisabled: false,
    mountPhysicalMediaDisabled: false,
    safeBootDisabled: true,
    outgoingBeamDisabled: false,
    smsDisabled: false,
    outgoingCallsDisabled: false,
    adjustVolumeDisabled: false,
    addUserDisabled: false,
    removeUserDisabled: false,
    modifyAccountsDisabled: false,
    statusBarDisabled: false,
    locationMode: 'LOCATION_MODE_UNSPECIFIED',
    systemUpdateType: 'SYSTEM_UPDATE_TYPE_UNSPECIFIED',
    stayOnPluggedIn: false,
    playStoreMode: 'PLAY_STORE_MODE_UNSPECIFIED',
    kioskPackageName: '',
    kioskDisablePowerMenu: false,
    kioskDisableStatusBar: false,
    universalWallpaperEnabled: false,
    universalWallpaperUrl: '',
    lenovoOemConfigEnabled: false,
    lenovoOemConfigTemplateId: '',
    appManagedConfigTemplates: {},
    appManagedConfigurations: {},
    forceInstallPackages: [],
    blockedPackages: [],
    availablePackages: [],
    lockScreenMessage: '',
    shortSupportMessage: '',
  };
}

export function androidPolicyRecordToConfig(record: AndroidPolicyRecord): AndroidPolicyConfig {
  const id = record.name.split('/').pop() || 'default';
  const apps = Array.isArray(record.applications) ? record.applications : [];
  const kioskPkg = apps.find((a) => a.installType === 'KIOSK')?.packageName || '';
  const lenovoEntry = apps.find((a) => a.packageName === LENOVO_OEMCONFIG_PACKAGE);
  const msLauncherEntry = apps.find((a) => a.packageName === MICROSOFT_LAUNCHER_PACKAGE);
  const appManagedConfigTemplates: Record<string, string> = {};
  const appManagedConfigurations: Record<string, Record<string, unknown>> = {};
  for (const app of apps) {
    if (app.packageName && app.managedConfigurationTemplate?.templateId) {
      appManagedConfigTemplates[app.packageName] = app.managedConfigurationTemplate.templateId;
    }
    if (
      app.packageName &&
      app.managedConfiguration &&
      typeof app.managedConfiguration === 'object'
    ) {
      appManagedConfigurations[app.packageName] = app.managedConfiguration;
    }
  }
  const msWallpaperUrl =
    typeof msLauncherEntry?.managedConfiguration?.[MS_LAUNCHER_WALLPAPER_URL_KEY] === 'string'
      ? (msLauncherEntry.managedConfiguration[MS_LAUNCHER_WALLPAPER_URL_KEY] as string)
      : '';
  const forceInstallPackages = apps
    .filter(
      (a) =>
        a.installType === 'FORCE_INSTALLED' &&
        a.packageName &&
        a.packageName !== LENOVO_OEMCONFIG_PACKAGE &&
        a.packageName !== MICROSOFT_LAUNCHER_PACKAGE
    )
    .map((a) => a.packageName as string);
  const blockedPackages = apps
    .filter((a) => a.installType === 'BLOCKED' && a.packageName)
    .map((a) => a.packageName as string);
  const availablePackages = apps
    .filter((a) => a.installType === 'AVAILABLE' && a.packageName)
    .map((a) => a.packageName as string);

  const maxLockSec =
    typeof record.maximumTimeToLock === 'string' && record.maximumTimeToLock.endsWith('s')
      ? Math.max(0, Number.parseInt(record.maximumTimeToLock.slice(0, -1), 10) || 0)
      : 0;

  return {
    ...defaultAndroidPolicyConfig(id),
    passwordQuality: (record.passwordRequirements?.passwordQuality ||
      'PASSWORD_QUALITY_UNSPECIFIED') as AndroidPolicyConfig['passwordQuality'],
    minPasswordLength: record.passwordRequirements?.passwordMinimumLength || 6,
    maximumFailedPasswordsForWipe: record.passwordRequirements?.maximumFailedPasswordsForWipe || 0,
    maximumTimeToLockSeconds: maxLockSec,
    encryptionPolicy: (record.encryptionPolicy ||
      'ENCRYPTION_POLICY_UNSPECIFIED') as AndroidPolicyConfig['encryptionPolicy'],
    blockUnknownSources:
      record.advancedSecurityOverrides?.untrustedAppsPolicy !== 'ALLOW_INSTALL_DEVICE_WIDE',
    alwaysOnVpnPackage: record.alwaysOnVpnPackage?.packageName || '',
    alwaysOnVpnLockdown: Boolean(record.alwaysOnVpnPackage?.lockdownEnabled),
    minimumApiLevel: typeof record.minimumApiLevel === 'number' ? record.minimumApiLevel : 0,
    cameraDisabled: Boolean(record.cameraDisabled),
    usbFileTransferDisabled: Boolean(record.usbFileTransferDisabled),
    debuggingFeaturesAllowed: Boolean(record.debuggingFeaturesAllowed),
    screenCaptureDisabled: Boolean(record.screenCaptureDisabled),
    setWallpaperDisabled: Boolean(record.setWallpaperDisabled),
    factoryResetDisabled: Boolean(record.factoryResetDisabled),
    installAppsDisabled: Boolean(record.installAppsDisabled),
    uninstallAppsDisabled: Boolean(record.uninstallAppsDisabled),
    bluetoothDisabled: Boolean(record.bluetoothDisabled),
    wifiConfigDisabled: Boolean(record.wifiConfigDisabled),
    tetheringConfigDisabled: Boolean(record.tetheringConfigDisabled),
    mountPhysicalMediaDisabled: Boolean(record.mountPhysicalMediaDisabled),
    safeBootDisabled: Boolean(record.safeBootDisabled),
    outgoingBeamDisabled: Boolean(record.outgoingBeamDisabled),
    smsDisabled: Boolean(record.smsDisabled),
    outgoingCallsDisabled: Boolean(record.outgoingCallsDisabled),
    adjustVolumeDisabled: Boolean(record.adjustVolumeDisabled),
    addUserDisabled: Boolean(record.addUserDisabled),
    removeUserDisabled: Boolean(record.removeUserDisabled),
    modifyAccountsDisabled: Boolean(record.modifyAccountsDisabled),
    statusBarDisabled: Boolean(record.statusBarDisabled),
    locationMode: (record.locationMode ||
      'LOCATION_MODE_UNSPECIFIED') as AndroidPolicyConfig['locationMode'],
    systemUpdateType: (record.systemUpdate?.type ||
      'SYSTEM_UPDATE_TYPE_UNSPECIFIED') as AndroidPolicyConfig['systemUpdateType'],
    stayOnPluggedIn: Array.isArray(record.stayOnPluggedModes) && record.stayOnPluggedModes.length > 0,
    playStoreMode: (record.playStoreMode ||
      'PLAY_STORE_MODE_UNSPECIFIED') as AndroidPolicyConfig['playStoreMode'],
    kioskPackageName: kioskPkg,
    kioskDisablePowerMenu: record.kioskCustomization?.powerButtonActions === 'POWER_BUTTON_BLOCKED',
    kioskDisableStatusBar: record.kioskCustomization?.statusBar === 'SYSTEM_INFO_ONLY',
    universalWallpaperEnabled: Boolean(msLauncherEntry && msWallpaperUrl),
    universalWallpaperUrl: msWallpaperUrl,
    lenovoOemConfigEnabled: Boolean(lenovoEntry),
    lenovoOemConfigTemplateId: lenovoEntry?.managedConfigurationTemplate?.templateId || '',
    appManagedConfigTemplates,
    appManagedConfigurations,
    forceInstallPackages,
    blockedPackages,
    availablePackages,
    lockScreenMessage: record.deviceOwnerLockScreenInfo?.defaultMessage || '',
    shortSupportMessage: record.shortSupportMessage?.defaultMessage || '',
  };
}

function buildAndroidPolicyPayload(config: AndroidPolicyConfig): Record<string, unknown> {
  const apps: Array<{
    packageName: string;
    installType: string;
    defaultPermissionPolicy?: string;
    managedConfiguration?: Record<string, unknown>;
    managedConfigurationTemplate?: { templateId: string };
  }> = [];
  const seen = new Set<string>();
  const addApp = (
    pkg: string,
    installType: string,
    templateId?: string,
    managedConfig?: Record<string, unknown>,
    defaultPermissionPolicy?: string
  ) => {
    const clean = pkg.trim();
    if (!clean || seen.has(clean)) return;
    const resolvedConfig = managedConfig || config.appManagedConfigurations[clean];
    const resolvedTemplateId = resolvedConfig
      ? ''
      : (templateId || config.appManagedConfigTemplates[clean] || '').trim();
    apps.push({
      packageName: clean,
      installType,
      ...(defaultPermissionPolicy ? { defaultPermissionPolicy } : {}),
      ...(resolvedConfig ? { managedConfiguration: resolvedConfig } : {}),
      ...(resolvedTemplateId
        ? { managedConfigurationTemplate: { templateId: resolvedTemplateId } }
        : {}),
    });
    seen.add(clean);
  };

  if (config.kioskPackageName.trim()) {
    addApp(config.kioskPackageName, 'KIOSK');
  }

  const trimmedWallpaperUrl = config.universalWallpaperUrl.trim();
  let isHttpsWallpaper = false;
  if (trimmedWallpaperUrl) {
    try {
      isHttpsWallpaper = new URL(trimmedWallpaperUrl).protocol === 'https:';
    } catch {
      isHttpsWallpaper = false;
    }
  }
  if (config.universalWallpaperEnabled && isHttpsWallpaper) {
    const existingMsConfig = config.appManagedConfigurations[MICROSOFT_LAUNCHER_PACKAGE] || {};
    addApp(
      MICROSOFT_LAUNCHER_PACKAGE,
      'FORCE_INSTALLED',
      undefined,
      {
        ...existingMsConfig,
        [MS_LAUNCHER_WALLPAPER_URL_KEY]: trimmedWallpaperUrl,
        [MS_LAUNCHER_WALLPAPER_CHANGE_KEY]: !config.setWallpaperDisabled,
      },
      'GRANT'
    );
  }

  if (config.lenovoOemConfigEnabled || config.lenovoOemConfigTemplateId.trim()) {
    addApp(
      LENOVO_OEMCONFIG_PACKAGE,
      'FORCE_INSTALLED',
      config.lenovoOemConfigTemplateId.trim() || undefined
    );
  }
  for (const pkg of config.forceInstallPackages) addApp(pkg, 'FORCE_INSTALLED');
  for (const pkg of config.blockedPackages) addApp(pkg, 'BLOCKED');
  for (const pkg of config.availablePackages) addApp(pkg, 'AVAILABLE');

  const passwordRequirements: Record<string, unknown> = {
    passwordQuality: config.passwordQuality,
    passwordMinimumLength: Math.max(4, Math.min(16, Math.round(config.minPasswordLength || 6))),
  };
  if (config.maximumFailedPasswordsForWipe > 0) {
    passwordRequirements.maximumFailedPasswordsForWipe = Math.max(
      1,
      Math.min(100, Math.round(config.maximumFailedPasswordsForWipe))
    );
  }

  const payload: Record<string, unknown> = {
    cameraDisabled: config.cameraDisabled,
    usbFileTransferDisabled: config.usbFileTransferDisabled,
    debuggingFeaturesAllowed: config.debuggingFeaturesAllowed,
    screenCaptureDisabled: config.screenCaptureDisabled,
    setWallpaperDisabled: config.setWallpaperDisabled,
    factoryResetDisabled: config.factoryResetDisabled,
    installAppsDisabled: config.installAppsDisabled,
    uninstallAppsDisabled: config.uninstallAppsDisabled,
    bluetoothDisabled: config.bluetoothDisabled,
    wifiConfigDisabled: config.wifiConfigDisabled,
    tetheringConfigDisabled: config.tetheringConfigDisabled,
    mountPhysicalMediaDisabled: config.mountPhysicalMediaDisabled,
    safeBootDisabled: config.safeBootDisabled,
    outgoingBeamDisabled: config.outgoingBeamDisabled,
    smsDisabled: config.smsDisabled,
    outgoingCallsDisabled: config.outgoingCallsDisabled,
    adjustVolumeDisabled: config.adjustVolumeDisabled,
    addUserDisabled: config.addUserDisabled,
    removeUserDisabled: config.removeUserDisabled,
    modifyAccountsDisabled: config.modifyAccountsDisabled,
    statusBarDisabled: config.statusBarDisabled,
    passwordRequirements,
    advancedSecurityOverrides: {
      untrustedAppsPolicy: config.blockUnknownSources
        ? 'DISALLOW_INSTALL'
        : 'ALLOW_INSTALL_DEVICE_WIDE',
    },
  };

  if (config.encryptionPolicy !== 'ENCRYPTION_POLICY_UNSPECIFIED') {
    payload.encryptionPolicy = config.encryptionPolicy;
  }
  if (config.maximumTimeToLockSeconds > 0) {
    payload.maximumTimeToLock = `${Math.max(30, Math.round(config.maximumTimeToLockSeconds))}s`;
  }
  if (config.minimumApiLevel > 0) {
    payload.minimumApiLevel = Math.round(config.minimumApiLevel);
  }
  if (config.locationMode !== 'LOCATION_MODE_UNSPECIFIED') {
    payload.locationMode = config.locationMode;
  }
  if (config.systemUpdateType !== 'SYSTEM_UPDATE_TYPE_UNSPECIFIED') {
    payload.systemUpdate = { type: config.systemUpdateType };
  }
  if (config.stayOnPluggedIn) {
    payload.stayOnPluggedModes = ['AC', 'USB', 'WIRELESS'];
  }
  if (config.playStoreMode !== 'PLAY_STORE_MODE_UNSPECIFIED') {
    payload.playStoreMode = config.playStoreMode;
  }
  if (config.alwaysOnVpnPackage.trim()) {
    payload.alwaysOnVpnPackage = {
      packageName: config.alwaysOnVpnPackage.trim(),
      lockdownEnabled: config.alwaysOnVpnLockdown,
    };
  }
  if (config.kioskPackageName.trim() && (config.kioskDisablePowerMenu || config.kioskDisableStatusBar)) {
    payload.kioskCustomization = {
      ...(config.kioskDisablePowerMenu ? { powerButtonActions: 'POWER_BUTTON_BLOCKED' } : {}),
      ...(config.kioskDisableStatusBar ? { statusBar: 'SYSTEM_INFO_ONLY' } : {}),
    };
  }
  if (config.lockScreenMessage.trim()) {
    payload.deviceOwnerLockScreenInfo = {
      defaultMessage: config.lockScreenMessage.trim().slice(0, 240),
    };
  }
  if (config.shortSupportMessage.trim()) {
    payload.shortSupportMessage = {
      defaultMessage: config.shortSupportMessage.trim().slice(0, 200),
    };
  }
  if (apps.length > 0) {
    payload.applications = apps;
  }

  return payload;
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

export interface AndroidWebTokenResult {
  name?: string;
  value: string;
  parentFrameUrl?: string;
}

export async function createAndroidWebToken(
  accessToken: string,
  enterpriseName: string,
  parentFrameUrl: string
): Promise<AndroidWebTokenResult> {
  return callJsonApi<AndroidWebTokenResult>(
    '/api/android-mdm/web-token',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ enterpriseName, parentFrameUrl }),
    },
    async () => {
      const res = await fetch(`${ANDROID_API_BASE}/${enterpriseName}/webTokens`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ parentFrameUrl }),
      });
      const body = (await res.json().catch(() => ({}))) as AndroidWebTokenResult & {
        error?: { message?: string };
      };
      if (!res.ok || !body.value) {
        throw new Error(
          body.error?.message || `Unable to create Managed Google Play web token (HTTP ${res.status}).`
        );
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
  agentVersionCode?: number | null;
  lastUpdateStatus?: string;
  accessibilityEnabled?: boolean;
  remoteSessionActive?: boolean;
}

const DPC_API_BASE_URL_STORAGE_KEY = 'pwx_dpc_api_base_url';

export class StaticHostError extends Error {
  readonly isStaticHost = true;
  constructor(message: string) {
    super(message);
    this.name = 'StaticHostError';
  }
}

export function isStaticHostError(err: unknown): boolean {
  if (err instanceof StaticHostError) return true;
  if (err && typeof err === 'object' && 'isStaticHost' in err) {
    return Boolean((err as { isStaticHost?: unknown }).isStaticHost);
  }
  return false;
}

export function validateDpcApiBaseUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Enter a valid backend URL starting with https:// (or http://localhost).');
  }
  const host = parsed.hostname.toLowerCase();
  const isLocalHttp =
    parsed.protocol === 'http:' && (host === 'localhost' || host === '127.0.0.1' || host === '::1');
  if (parsed.protocol !== 'https:' && !isLocalHttp) {
    throw new Error('Backend API URL must use HTTPS (http:// is only allowed for localhost).');
  }
  if (parsed.username || parsed.password) {
    throw new Error('Backend API URL cannot contain embedded credentials.');
  }
  if (parsed.search || parsed.hash) {
    throw new Error('Backend API URL cannot include query parameters or fragments.');
  }
  const cleanPath = parsed.pathname.replace(/\/+$/, '');
  return `${parsed.origin}${cleanPath}`;
}

export function getDpcApiBaseUrl(): string {
  if (typeof window === 'undefined') return '';
  try {
    const saved = window.localStorage.getItem(DPC_API_BASE_URL_STORAGE_KEY) || '';
    return validateDpcApiBaseUrl(saved);
  } catch {
    return '';
  }
}

export function setDpcApiBaseUrl(raw: string): string {
  const clean = validateDpcApiBaseUrl(raw);
  if (typeof window !== 'undefined') {
    if (clean) {
      window.localStorage.setItem(DPC_API_BASE_URL_STORAGE_KEY, clean);
    } else {
      window.localStorage.removeItem(DPC_API_BASE_URL_STORAGE_KEY);
    }
  }
  return clean;
}

export function dpcApiUrl(path: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const base = getDpcApiBaseUrl();
  return base ? `${base}${normalizedPath}` : normalizedPath;
}

async function parseApiJson<T>(res: Response, fallbackMsg: string): Promise<T> {
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  if (!contentType.includes('application/json')) {
    throw new StaticHostError(
      `Static host detected: API returned ${contentType || 'non-JSON'} (HTTP ${res.status}) instead of JSON. Connect your Express backend URL or open the app from its Node/Express host.`
    );
  }
  const body = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(body.error || `${fallbackMsg} (HTTP ${res.status}).`);
  }
  return body;
}

async function fetchDpcApi(path: string, init?: RequestInit): Promise<Response> {
  return fetch(dpcApiUrl(path), init);
}

export async function fetchMdmCheckinToken(
  firebaseIdToken: string
): Promise<{ token: string; checkinUrl: string }> {
  const res = await fetchDpcApi('/api/mdm/checkin/token', {
    headers: { Authorization: `Bearer ${firebaseIdToken}` },
  });
  const body = await parseApiJson<{ token?: string; checkinUrl?: string }>(
    res,
    'Unable to fetch check-in token'
  );
  if (!body.token) {
    throw new Error(`Unable to fetch check-in token (HTTP ${res.status}).`);
  }
  const fallbackOrigin = getDpcApiBaseUrl() || window.location.origin;
  return {
    token: body.token,
    checkinUrl: body.checkinUrl || `${fallbackOrigin}/api/mdm/checkin`,
  };
}

export async function fetchMdmCheckinDevices(
  firebaseIdToken: string
): Promise<MdmCheckinRecord[]> {
  try {
    const res = await fetchDpcApi('/api/mdm/checkin/devices', {
      headers: { Authorization: `Bearer ${firebaseIdToken}` },
    });
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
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
  const res = await fetchDpcApi('/api/windows-mdm/script', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${firebaseIdToken}`,
    },
    body: JSON.stringify(options),
  });
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  if (contentType.includes('text/html')) {
    throw new StaticHostError(
      'Static host detected: Windows script endpoint returned HTML instead of PowerShell. Connect your Express backend URL or open the app from its Node/Express host.'
    );
  }
  if (!res.ok) {
    const errBody = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(errBody.error || `Windows script generation failed (HTTP ${res.status}).`);
  }
  return res.text();
}

// ============================================================================
// Direct Android Device Owner MDM (Zero Google Cloud Quota)
// ============================================================================

export type DirectDpcCommandType =
  | 'LOCK'
  | 'REBOOT'
  | 'WIPE'
  | 'REFRESH_POLICY'
  | 'SET_WALLPAPER'
  | 'INSTALL_APKS'
  | 'INSTALL_PLAY_APPS'
  | 'UPDATE_ALL_PLAY_APPS'
  | 'HIDE_PLAY_STORE'
  | 'SHOW_PLAY_STORE'
  | 'ENABLE_SYSTEM_APP'
  | 'CLEAR_APP_DATA'
  | 'BUGREPORT'
  | 'RUN_SCRIPT'
  | 'UPDATE_AGENT'
  | 'REQUEST_REMOTE_SUPPORT'
  | 'START_REMOTE_CONTROL'
  | 'STOP_REMOTE_SUPPORT'
  | 'SCAN_ANTIVIRUS';

export interface DirectDpcPolicy {
  ownerId: string;
  updatedAtIso: string;
  passwordQuality:
    | 'PASSWORD_QUALITY_UNSPECIFIED'
    | 'NUMERIC'
    | 'NUMERIC_COMPLEX'
    | 'ALPHABETIC'
    | 'ALPHANUMERIC'
    | 'COMPLEX';
  minPasswordLength: number;
  maximumFailedPasswordsForWipe: number;
  maximumTimeToLockSeconds: number;
  passwordExpirationTimeoutDays: number;
  passwordHistoryLength: number;
  blockUnknownSources: boolean;
  alwaysOnVpnPackage: string;
  alwaysOnVpnLockdown: boolean;
  keyguardDisabled: boolean;
  keyguardDisableSecureCamera: boolean;
  keyguardDisableSecureNotifications: boolean;
  keyguardDisableUnredactedNotifications: boolean;
  keyguardDisableTrustAgents: boolean;
  keyguardDisableFingerprint: boolean;
  keyguardDisableFace: boolean;
  keyguardDisableIris: boolean;
  keyguardDisableBiometrics: boolean;
  keyguardDisableRemoteInput: boolean;
  keyguardDisableWidgets: boolean;
  keyguardDisableShortcuts: boolean;
  cameraDisabled: boolean;
  usbFileTransferDisabled: boolean;
  usbDataSignalingDisabled: boolean;
  debuggingFeaturesAllowed: boolean;
  screenCaptureDisabled: boolean;
  setWallpaperDisabled: boolean;
  factoryResetDisabled: boolean;
  installAppsDisabled: boolean;
  uninstallAppsDisabled: boolean;
  bluetoothDisabled: boolean;
  bluetoothContactSharingDisabled: boolean;
  wifiConfigDisabled: boolean;
  tetheringConfigDisabled: boolean;
  mountPhysicalMediaDisabled: boolean;
  safeBootDisabled: boolean;
  outgoingBeamDisabled: boolean;
  smsDisabled: boolean;
  outgoingCallsDisabled: boolean;
  adjustVolumeDisabled: boolean;
  masterVolumeMuted: boolean;
  addUserDisabled: boolean;
  removeUserDisabled: boolean;
  modifyAccountsDisabled: boolean;
  statusBarDisabled: boolean;
  disallowConfigCredentials: boolean;
  disallowConfigDateTime: boolean;
  disallowConfigLocale: boolean;
  disallowConfigMobileNetworks: boolean;
  disallowConfigVpn: boolean;
  disallowDataRoaming: boolean;
  disallowAirplaneMode: boolean;
  disallowCellular2g: boolean;
  disallowUltraWidebandRadio: boolean;
  disallowShareLocation: boolean;
  disallowCameraToggle: boolean;
  disallowMicrophoneToggle: boolean;
  disallowPrinting: boolean;
  disallowNetworkReset: boolean;
  disallowCrossProfileCopyPaste: boolean;
  disallowFun: boolean;
  disallowAutofill: boolean;
  disallowContentCapture: boolean;
  disallowContentSuggestions: boolean;
  disallowAmbientDisplay: boolean;
  disallowUnifiedPassword: boolean;
  disallowSystemErrorDialogs: boolean;
  disallowCreateWindows: boolean;
  networkLoggingEnabled: boolean;
  securityLoggingEnabled: boolean;
  backupServiceEnabled: boolean;
  commonCriteriaModeEnabled: boolean;
  crossProfileCallerIdDisabled: boolean;
  autoTimeEnabled: boolean;
  autoTimeZoneEnabled: boolean;
  preferredTimeZone: string;
  wifiMinimumSecurityLevel: number;
  mtePolicy: number;
  locationMode:
    | 'LOCATION_MODE_UNSPECIFIED'
    | 'LOCATION_ENFORCED'
    | 'LOCATION_DISABLED'
    | 'LOCATION_USER_CHOICE';
  permissionPolicy:
    | 'PERMISSION_POLICY_PROMPT'
    | 'PERMISSION_POLICY_AUTO_GRANT'
    | 'PERMISSION_POLICY_AUTO_DENY';
  systemUpdateType:
    | 'SYSTEM_UPDATE_TYPE_UNSPECIFIED'
    | 'AUTOMATIC'
    | 'WINDOWED'
    | 'POSTPONE';
  systemUpdateWindowStartMin: number;
  systemUpdateWindowEndMin: number;
  stayOnPluggedIn: boolean;
  hideGooglePlayStore: boolean;
  auroraDispenserUrl: string;
  playStoreAppPackages: string[];
  wallpaperUrl: string;
  agentLogoUrl?: string;
  kioskPackageName: string;
  kioskDisablePowerMenu: boolean;
  kioskDisableStatusBar: boolean;
  kioskEnableHome: boolean;
  kioskEnableOverview: boolean;
  kioskEnableNotifications: boolean;
  kioskEnableKeyguard: boolean;
  blockedPackages: string[];
  suspendedPackages: string[];
  userControlDisabledPackages: string[];
  keepUninstalledPackages: string[];
  silentInstallApkUrls: string[];
  managedAppConfigs: Record<string, Record<string, unknown>>;
  organizationName: string;
  organizationColor: string;
  lockScreenMessage: string;
  shortSupportMessage: string;
  longSupportMessage: string;
  agentUpdateUrl: string;
  agentUpdateVersionCode: number;
  remoteControlMode: 'request' | 'enforced';
  avScanEnabled: boolean;
  avAutoSuspendMalicious: boolean;
  avScanIntervalHours: number;
}

export interface DirectDpcScriptAction {
  action: string;
  params?: Record<string, unknown>;
}

export interface DirectDpcScript {
  id: string;
  ownerId: string;
  name: string;
  description: string;
  enabled: boolean;
  targetScope: 'all' | 'device';
  targetDeviceId: string;
  actions: DirectDpcScriptAction[];
  createdAtIso: string;
  updatedAtIso: string;
}

export interface DirectDpcScriptLogStep {
  index: number;
  action: string;
  status: 'ok' | 'error';
  message: string;
}

export interface DirectDpcScriptLog {
  id: string;
  ownerId: string;
  deviceId: string;
  scriptId: string;
  scriptName: string;
  ok: boolean;
  steps: DirectDpcScriptLogStep[];
  reportedAtIso: string;
}

export interface DirectDpcCommand {
  id: string;
  ownerId: string;
  deviceId: string;
  type: DirectDpcCommandType;
  payload?: Record<string, unknown>;
  status: 'queued' | 'delivered';
  createdAtIso: string;
  deliveredAtIso?: string;
}

export async function fetchDirectDpcPolicy(firebaseIdToken: string): Promise<DirectDpcPolicy> {
  const res = await fetchDpcApi('/api/mdm/dpc/policy', {
    headers: { Authorization: `Bearer ${firebaseIdToken}` },
  });
  const body = await parseApiJson<{ policy?: DirectDpcPolicy }>(
    res,
    'Unable to load Direct DPC policy'
  );
  if (!body.policy) {
    throw new Error(`Unable to load Direct DPC policy (HTTP ${res.status}).`);
  }
  return body.policy;
}

export async function saveDirectDpcPolicy(
  firebaseIdToken: string,
  policy: Omit<DirectDpcPolicy, 'ownerId' | 'updatedAtIso'>
): Promise<DirectDpcPolicy> {
  const res = await fetchDpcApi('/api/mdm/dpc/policy', {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${firebaseIdToken}`,
    },
    body: JSON.stringify(policy),
  });
  const body = await parseApiJson<{ policy?: DirectDpcPolicy }>(
    res,
    'Unable to save Direct DPC policy'
  );
  if (!body.policy) {
    throw new Error(`Unable to save Direct DPC policy (HTTP ${res.status}).`);
  }
  return body.policy;
}

export async function fetchDirectDpcCommands(firebaseIdToken: string): Promise<DirectDpcCommand[]> {
  const res = await fetchDpcApi('/api/mdm/dpc/commands', {
    headers: { Authorization: `Bearer ${firebaseIdToken}` },
  });
  const body = await parseApiJson<{ commands?: DirectDpcCommand[] }>(
    res,
    'Unable to load DPC commands'
  );
  return Array.isArray(body.commands) ? body.commands : [];
}

export async function enqueueDirectDpcCommand(
  firebaseIdToken: string,
  deviceId: string,
  type: DirectDpcCommandType,
  payload?: Record<string, unknown>
): Promise<DirectDpcCommand> {
  const res = await fetchDpcApi('/api/mdm/dpc/command', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${firebaseIdToken}`,
    },
    body: JSON.stringify({ deviceId, type, ...(payload ? { payload } : {}) }),
  });
  const body = await parseApiJson<{ command?: DirectDpcCommand }>(res, 'Unable to queue command');
  if (!body.command) {
    throw new Error(`Unable to queue command (HTTP ${res.status}).`);
  }
  return body.command;
}

export async function fetchDirectDpcScripts(firebaseIdToken: string): Promise<{
  scripts: DirectDpcScript[];
  logs: DirectDpcScriptLog[];
  allowedActions: string[];
}> {
  const res = await fetchDpcApi('/api/mdm/dpc/scripts', {
    headers: { Authorization: `Bearer ${firebaseIdToken}` },
  });
  const body = await parseApiJson<{
    scripts?: DirectDpcScript[];
    logs?: DirectDpcScriptLog[];
    allowedActions?: string[];
  }>(res, 'Unable to load DPM scripts');
  return {
    scripts: Array.isArray(body.scripts) ? body.scripts : [],
    logs: Array.isArray(body.logs) ? body.logs : [],
    allowedActions: Array.isArray(body.allowedActions) ? body.allowedActions : [],
  };
}

export async function saveDirectDpcScript(
  firebaseIdToken: string,
  input: {
    id?: string;
    name: string;
    description: string;
    enabled: boolean;
    targetScope: 'all' | 'device';
    targetDeviceId?: string;
    actions: DirectDpcScriptAction[];
  }
): Promise<DirectDpcScript> {
  const res = await fetchDpcApi('/api/mdm/dpc/scripts', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${firebaseIdToken}`,
    },
    body: JSON.stringify(input),
  });
  const body = await parseApiJson<{ script?: DirectDpcScript }>(res, 'Unable to save DPM script');
  if (!body.script) {
    throw new Error(`Unable to save DPM script (HTTP ${res.status}).`);
  }
  return body.script;
}

export async function deleteDirectDpcScript(
  firebaseIdToken: string,
  scriptId: string
): Promise<void> {
  const res = await fetchDpcApi(`/api/mdm/dpc/scripts/${encodeURIComponent(scriptId)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${firebaseIdToken}` },
  });
  await parseApiJson<Record<string, unknown>>(res, 'Unable to delete DPM script');
}

export async function runDirectDpcScript(
  firebaseIdToken: string,
  scriptId: string,
  deviceId?: string
): Promise<{ queuedCount: number }> {
  const res = await fetchDpcApi(`/api/mdm/dpc/scripts/${encodeURIComponent(scriptId)}/run`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${firebaseIdToken}`,
    },
    body: JSON.stringify(deviceId ? { deviceId } : {}),
  });
  const body = await parseApiJson<{ queuedCount?: number }>(res, 'Unable to run DPM script');
  return { queuedCount: body.queuedCount ?? 0 };
}

export async function downloadDirectDpcAgentZip(
  firebaseIdToken: string,
  serverOrigin: string
): Promise<Blob> {
  const res = await fetchDpcApi('/api/mdm/dpc/agent-project.zip', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${firebaseIdToken}`,
    },
    body: JSON.stringify({ serverOrigin }),
  });
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  if (contentType.includes('text/html')) {
    throw new StaticHostError(
      'Static host detected: Agent zip endpoint returned HTML instead of a zip file. Connect your Express backend URL or open the app from its Node/Express host.'
    );
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error || `Unable to build Android DPC project (HTTP ${res.status}).`);
  }
  return res.blob();
}

export interface HostedDpcApkInfo {
  ownerId: string;
  publicId: string;
  sizeBytes: number;
  packageChecksum: string;
  signatureChecksum: string;
  versionCode: number;
  originalName: string;
  uploadedAtIso: string;
  downloadUrl: string;
}

export async function fetchHostedDpcApk(
  firebaseIdToken: string,
  origin?: string
): Promise<HostedDpcApkInfo | null> {
  const qs = origin ? `?origin=${encodeURIComponent(origin)}` : '';
  const res = await fetchDpcApi(`/api/mdm/dpc/apk/meta${qs}`, {
    headers: { Authorization: `Bearer ${firebaseIdToken}` },
  });
  const body = await parseApiJson<{ apk?: HostedDpcApkInfo | null }>(
    res,
    'Unable to load hosted APK'
  );
  return body.apk ?? null;
}

export async function uploadHostedDpcApk(
  firebaseIdToken: string,
  file: File,
  options?: { versionCode?: number; signatureChecksum?: string; origin?: string }
): Promise<HostedDpcApkInfo> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${firebaseIdToken}`,
    'Content-Type': 'application/vnd.android.package-archive',
    'X-File-Name': encodeURIComponent(file.name || 'pwx-global-mdm-agent.apk'),
  };
  if (options?.versionCode && options.versionCode > 0) {
    headers['X-Agent-Version-Code'] = String(Math.round(options.versionCode));
  }
  if (options?.signatureChecksum?.trim()) {
    headers['X-Signature-Checksum'] = options.signatureChecksum.trim();
  }
  if (options?.origin) {
    headers['X-Server-Origin'] = options.origin;
  }
  const res = await fetchDpcApi('/api/mdm/dpc/apk', {
    method: 'POST',
    headers,
    body: file,
  });
  const body = await parseApiJson<{ apk?: HostedDpcApkInfo }>(res, 'Unable to upload APK');
  if (!body.apk) {
    throw new Error(`Unable to upload APK (HTTP ${res.status}).`);
  }
  return body.apk;
}

export async function deleteHostedDpcApk(firebaseIdToken: string): Promise<void> {
  const res = await fetchDpcApi('/api/mdm/dpc/apk', {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${firebaseIdToken}` },
  });
  await parseApiJson<Record<string, unknown>>(res, 'Unable to delete hosted APK');
}

export async function fetchDpcApkUploadToken(
  firebaseIdToken: string,
  origin?: string
): Promise<{ token: string; serverUrl: string }> {
  const qs = origin ? `?origin=${encodeURIComponent(origin)}` : '';
  const res = await fetchDpcApi(`/api/mdm/dpc/apk/upload-token${qs}`, {
    headers: { Authorization: `Bearer ${firebaseIdToken}` },
  });
  const body = await parseApiJson<{ token?: string; serverUrl?: string }>(
    res,
    'Unable to fetch APK upload token'
  );
  if (!body.token || !body.serverUrl) {
    throw new Error(`Unable to fetch APK upload token (HTTP ${res.status}).`);
  }
  return { token: body.token, serverUrl: body.serverUrl };
}

export async function syncHostedDpcApkFromGithub(
  firebaseIdToken: string,
  repo: string,
  options?: { githubToken?: string; origin?: string }
): Promise<{ apk: HostedDpcApkInfo; repo: string; releaseName: string; hostedLocally: boolean }> {
  const cleanRepo = repo
    .trim()
    .replace(/^https?:\/\/github\.com\//i, '')
    .replace(/\.git$/i, '')
    .replace(/\/+$/, '');
  if (!/^[A-Za-z0-9_.-]{1,64}\/[A-Za-z0-9_.-]{1,100}$/.test(cleanRepo)) {
    throw new Error('Enter a valid GitHub repo in owner/repo format.');
  }

  let res: Response | null = null;
  let shouldFallbackToGithub = false;
  try {
    res = await fetchDpcApi('/api/mdm/dpc/github-sync', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${firebaseIdToken}`,
      },
      body: JSON.stringify({
        repo: cleanRepo,
        githubToken: options?.githubToken || undefined,
        origin: options?.origin || undefined,
      }),
    });
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    shouldFallbackToGithub =
      res.status === 404 || res.status === 405 || !contentType.includes('application/json');
  } catch {
    shouldFallbackToGithub = true;
  }

  if (shouldFallbackToGithub || !res) {
    // Static host (e.g. Cloudflare Workers / preview) doesn't run Express POST /api routes.
    // Fall back directly to GitHub's public CORS-enabled Releases API.
    const ghHeaders: Record<string, string> = {
      Accept: 'application/vnd.github+json',
    };
    if (options?.githubToken?.trim()) {
      ghHeaders.Authorization = `Bearer ${options.githubToken.trim()}`;
    }
    const relRes = await fetch(`https://api.github.com/repos/${cleanRepo}/releases/latest`, {
      headers: ghHeaders,
    });
    if (!relRes.ok) {
      if (relRes.status === 404) {
        throw new Error(
          `No GitHub Release found yet for ${cleanRepo}. Push this repo to GitHub and wait for the Android APK workflow to finish.`
        );
      }
      throw new Error(`GitHub Releases API returned HTTP ${relRes.status}.`);
    }
    const relJson = (await relRes.json()) as {
      name?: string;
      body?: string;
      tag_name?: string;
      assets?: Array<{
        name?: string;
        browser_download_url?: string;
        size?: number;
      }>;
    };
    const assets = Array.isArray(relJson.assets) ? relJson.assets : [];
    const relBody = String(relJson.body || '');
    const urlFileMatch = relBody.match(/Direct APK URL:\s*\S+\/([^/\s]+\.apk)\b/i);
    const preferredName = urlFileMatch ? urlFileMatch[1].toLowerCase() : '';
    const apkAssets = assets.filter(
      (a) => typeof a.name === 'string' && a.name.toLowerCase().endsWith('.apk')
    );
    const apkAsset =
      (preferredName && apkAssets.find((a) => a.name!.toLowerCase() === preferredName)) ||
      apkAssets.find((a) => a.name!.toLowerCase() === 'app-release.apk') ||
      apkAssets.find((a) => a.name!.toLowerCase().includes('release')) ||
      apkAssets[0];
    if (!apkAsset || !apkAsset.browser_download_url) {
      throw new Error('Latest GitHub Release does not contain an .apk file yet.');
    }
    const verMatch =
      relBody.match(/VERSION_CODE:\s*(\d+)/i) ||
      String(relJson.name || '').match(/\(v(\d+)\)/i) ||
      String(relJson.tag_name || '').match(/v(\d+)/i);
    const sigMatch = relBody.match(/SIG_CHECKSUM:\s*([A-Za-z0-9_+/=-]{32,128})/i);
    const pkgMatch = relBody.match(/PKG_CHECKSUM:\s*([A-Za-z0-9_+/=-]{32,128})/i);
    return {
      repo: cleanRepo,
      releaseName: relJson.name || relJson.tag_name || 'latest',
      hostedLocally: false,
      apk: {
        ownerId: '',
        publicId: '',
        sizeBytes: apkAsset.size || 0,
        packageChecksum: pkgMatch ? pkgMatch[1] : '',
        signatureChecksum: sigMatch ? sigMatch[1] : '',
        versionCode: verMatch ? Number(verMatch[1]) : 0,
        originalName: apkAsset.name || 'pwx-global-mdm-agent.apk',
        uploadedAtIso: new Date().toISOString(),
        downloadUrl: apkAsset.browser_download_url,
      },
    };
  }

  const body = await parseApiJson<{
    apk?: HostedDpcApkInfo;
    repo?: string;
    releaseName?: string;
  }>(res, 'Unable to sync APK from GitHub');
  if (!body.apk) {
    throw new Error(`Unable to sync APK from GitHub (HTTP ${res.status}).`);
  }
  return {
    apk: body.apk,
    repo: body.repo || cleanRepo,
    releaseName: body.releaseName || 'latest',
    hostedLocally: true,
  };
}

export interface GithubDpcBuildRun {
  id: number;
  status: string;
  conclusion: string | null;
  runNumber: number;
  htmlUrl: string;
  displayTitle: string;
  createdAt: string;
  updatedAt: string;
}

export interface GithubDpcReleaseInfo {
  releaseName: string;
  versionCode: number;
  downloadUrl: string;
  packageChecksum: string;
  signatureChecksum: string;
  sizeBytes: number;
  publishedAt: string;
  fileName: string;
}

export interface GithubDpcBuildStatus {
  repo: string;
  canTrigger: boolean;
  latestRun: GithubDpcBuildRun | null;
  latestRelease: GithubDpcReleaseInfo | null;
}

function normalizeGithubRepo(raw: string): string {
  const cleanRepo = raw
    .trim()
    .replace(/^https?:\/\/github\.com\//i, '')
    .replace(/\.git$/i, '')
    .replace(/\/+$/, '');
  if (!/^[A-Za-z0-9_.-]{1,64}\/[A-Za-z0-9_.-]{1,100}$/.test(cleanRepo)) {
    throw new Error('Enter a valid GitHub repo in owner/repo format.');
  }
  return cleanRepo;
}

export async function fetchGithubDpcBuildStatus(
  firebaseIdToken: string,
  repo: string,
  githubToken?: string
): Promise<GithubDpcBuildStatus> {
  const cleanRepo = normalizeGithubRepo(repo);
  try {
    const res = await fetchDpcApi('/api/mdm/dpc/github-status', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${firebaseIdToken}`,
      },
      body: JSON.stringify({
        repo: cleanRepo,
        githubToken: githubToken?.trim() || undefined,
      }),
    });
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (res.ok && contentType.includes('application/json')) {
      const body = (await res.json()) as {
        repo?: string;
        canTrigger?: boolean;
        latestRun?: GithubDpcBuildRun | null;
        latestRelease?: GithubDpcReleaseInfo | null;
      };
      return {
        repo: body.repo || cleanRepo,
        canTrigger: Boolean(body.canTrigger),
        latestRun: body.latestRun ?? null,
        latestRelease: body.latestRelease ?? null,
      };
    }
  } catch {
    // Fall back to direct GitHub public API below
  }

  const ghHeaders: Record<string, string> = { Accept: 'application/vnd.github+json' };
  if (githubToken?.trim()) ghHeaders.Authorization = `Bearer ${githubToken.trim()}`;
  const [runsRes, relRes] = await Promise.all([
    fetch(`https://api.github.com/repos/${cleanRepo}/actions/runs?per_page=10`, { headers: ghHeaders }),
    fetch(`https://api.github.com/repos/${cleanRepo}/releases/latest`, { headers: ghHeaders }),
  ]);

  let latestRun: GithubDpcBuildRun | null = null;
  if (runsRes.ok) {
    const runsJson = (await runsRes.json()) as {
      workflow_runs?: Array<{
        id: number;
        name?: string;
        status?: string;
        conclusion?: string | null;
        run_number?: number;
        html_url?: string;
        display_title?: string;
        created_at?: string;
        updated_at?: string;
        path?: string;
      }>;
    };
    const runs = Array.isArray(runsJson.workflow_runs) ? runsJson.workflow_runs : [];
    const match =
      runs.find((r) => (r.path || '').includes('build-android-dpc')) ||
      runs.find((r) => (r.name || '').toLowerCase().includes('android')) ||
      runs[0] ||
      null;
    if (match) {
      latestRun = {
        id: match.id,
        status: match.status || 'unknown',
        conclusion: match.conclusion || null,
        runNumber: match.run_number || 0,
        htmlUrl: match.html_url || '',
        displayTitle: match.display_title || match.name || 'Android APK Build',
        createdAt: match.created_at || '',
        updatedAt: match.updated_at || '',
      };
    }
  }

  let latestRelease: GithubDpcReleaseInfo | null = null;
  if (relRes.ok) {
    const relJson = (await relRes.json()) as {
      name?: string;
      body?: string;
      tag_name?: string;
      published_at?: string;
      assets?: Array<{ name?: string; browser_download_url?: string; size?: number }>;
    };
    const assets = Array.isArray(relJson.assets) ? relJson.assets : [];
    const relBody = String(relJson.body || '');
    const urlFileMatch = relBody.match(/Direct APK URL:\s*\S+\/([^/\s]+\.apk)\b/i);
    const preferredName = urlFileMatch ? urlFileMatch[1].toLowerCase() : '';
    const apkAssets = assets.filter(
      (a) => typeof a.name === 'string' && a.name.toLowerCase().endsWith('.apk')
    );
    const apkAsset =
      (preferredName && apkAssets.find((a) => a.name!.toLowerCase() === preferredName)) ||
      apkAssets.find((a) => a.name!.toLowerCase() === 'app-release.apk') ||
      apkAssets.find((a) => a.name!.toLowerCase().includes('release')) ||
      apkAssets[0];
    if (apkAsset && apkAsset.browser_download_url) {
      const verMatch =
        relBody.match(/VERSION_CODE:\s*(\d+)/i) ||
        String(relJson.name || '').match(/\(v(\d+)\)/i) ||
        String(relJson.tag_name || '').match(/v(\d+)/i);
      const sigMatch = relBody.match(/SIG_CHECKSUM:\s*([A-Za-z0-9_+/=-]{32,128})/i);
      const pkgMatch = relBody.match(/PKG_CHECKSUM:\s*([A-Za-z0-9_+/=-]{32,128})/i);
      latestRelease = {
        releaseName: relJson.name || relJson.tag_name || 'latest',
        versionCode: verMatch ? Number(verMatch[1]) : 0,
        downloadUrl: apkAsset.browser_download_url,
        packageChecksum: pkgMatch ? pkgMatch[1] : '',
        signatureChecksum: sigMatch ? sigMatch[1] : '',
        sizeBytes: apkAsset.size || 0,
        publishedAt: relJson.published_at || '',
        fileName: apkAsset.name || 'app-debug.apk',
      };
    }
  }

  return {
    repo: cleanRepo,
    canTrigger: Boolean(githubToken?.trim()),
    latestRun,
    latestRelease,
  };
}

export async function triggerGithubDpcBuild(
  firebaseIdToken: string,
  repo: string,
  githubToken?: string
): Promise<{ ok: boolean; actionsUrl: string; needsToken?: boolean; error?: string }> {
  const cleanRepo = normalizeGithubRepo(repo);
  const actionsUrl = `https://github.com/${cleanRepo}/actions/workflows/build-android-dpc.yml`;
  const res = await fetchDpcApi('/api/mdm/dpc/github-trigger', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${firebaseIdToken}`,
    },
    body: JSON.stringify({
      repo: cleanRepo,
      githubToken: githubToken?.trim() || undefined,
      ref: 'main',
    }),
  });
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  if (!contentType.includes('application/json')) {
    return {
      ok: false,
      needsToken: true,
      actionsUrl,
      error: 'Trigger requires a GitHub token with Actions write access, or open GitHub Actions directly.',
    };
  }
  const body = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    needsToken?: boolean;
    actionsUrl?: string;
    error?: string;
  };
  if (!res.ok) {
    return {
      ok: false,
      needsToken: Boolean(body.needsToken),
      actionsUrl: body.actionsUrl || actionsUrl,
      error: body.error || `Unable to trigger GitHub build (HTTP ${res.status}).`,
    };
  }
  return { ok: true, actionsUrl: body.actionsUrl || actionsUrl };
}

export interface AuroraDispenserStatus {
  configured: boolean;
  source: 'kv' | 'env' | 'none';
  email: string;
  updatedAtIso: string;
  dispenserUrl: string;
  exchanged?: boolean;
}

export async function fetchAuroraDispenserStatus(
  firebaseIdToken: string
): Promise<AuroraDispenserStatus> {
  const res = await fetchDpcApi('/api/mdm/dpc/aurora-config', {
    headers: { Authorization: `Bearer ${firebaseIdToken}` },
  });
  return parseApiJson<AuroraDispenserStatus>(res, 'Unable to load Aurora dispenser status');
}

export async function saveAuroraDispenserConfig(
  firebaseIdToken: string,
  email: string,
  aasToken: string
): Promise<AuroraDispenserStatus> {
  const res = await fetchDpcApi('/api/mdm/dpc/aurora-config', {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${firebaseIdToken}`,
    },
    body: JSON.stringify({ email: email.trim(), aasToken: aasToken.trim() }),
  });
  return parseApiJson<AuroraDispenserStatus>(res, 'Unable to save Aurora dispenser credentials');
}

export async function clearAuroraDispenserConfig(
  firebaseIdToken: string
): Promise<AuroraDispenserStatus> {
  const res = await fetchDpcApi('/api/mdm/dpc/aurora-config', {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${firebaseIdToken}` },
  });
  return parseApiJson<AuroraDispenserStatus>(res, 'Unable to clear Aurora dispenser credentials');
}

export interface UploadedWallpaperInfo {
  ok: boolean;
  publicId: string;
  wallpaperUrl: string;
  mimeType: string;
  sizeBytes: number;
  uploadedAtIso: string;
}

export async function uploadDpcWallpaper(
  firebaseIdToken: string,
  file: File
): Promise<UploadedWallpaperInfo> {
  const res = await fetchDpcApi('/api/mdm/dpc/wallpaper', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${firebaseIdToken}`,
      'Content-Type': file.type || 'application/octet-stream',
    },
    body: file,
  });
  return parseApiJson<UploadedWallpaperInfo>(res, 'Unable to upload wallpaper image');
}

export async function deleteDpcWallpaper(firebaseIdToken: string): Promise<void> {
  const res = await fetchDpcApi('/api/mdm/dpc/wallpaper', {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${firebaseIdToken}` },
  });
  await parseApiJson<Record<string, unknown>>(res, 'Unable to remove wallpaper image');
}

export interface UploadedAppLogoInfo {
  ok: boolean;
  publicId: string;
  agentLogoUrl: string;
  mimeType: string;
  sizeBytes: number;
  uploadedAtIso: string;
}

export async function uploadDpcAppLogo(
  firebaseIdToken: string,
  file: File
): Promise<UploadedAppLogoInfo> {
  const res = await fetchDpcApi('/api/mdm/dpc/app-logo', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${firebaseIdToken}`,
      'Content-Type': file.type || 'application/octet-stream',
    },
    body: file,
  });
  return parseApiJson<UploadedAppLogoInfo>(res, 'Unable to upload MDM app image');
}

export async function deleteDpcAppLogo(firebaseIdToken: string): Promise<void> {
  const res = await fetchDpcApi('/api/mdm/dpc/app-logo', {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${firebaseIdToken}` },
  });
  await parseApiJson<Record<string, unknown>>(res, 'Unable to remove MDM app image');
}

export interface DpcRemoteFrame {
  imageBase64: string;
  width: number;
  height: number;
  accessibilityEnabled: boolean;
  captureSource?: 'media_projection' | 'enforced_accessibility';
  updatedAtMs: number;
  updatedAtIso: string;
}

export async function fetchDpcRemoteFrame(
  firebaseIdToken: string,
  deviceId: string
): Promise<{ active: boolean; frame: DpcRemoteFrame | null }> {
  const res = await fetchDpcApi(`/api/mdm/dpc/remote/frame/${encodeURIComponent(deviceId)}`, {
    headers: { Authorization: `Bearer ${firebaseIdToken}` },
  });
  return parseApiJson<{ active: boolean; frame: DpcRemoteFrame | null }>(
    res,
    'Unable to load remote screen frame'
  );
}

export type DpcRemoteActionType = 'tap' | 'swipe' | 'back' | 'home' | 'recents' | 'stop';

export async function sendDpcRemoteInput(
  firebaseIdToken: string,
  deviceId: string,
  action: { type: DpcRemoteActionType; x?: number; y?: number; x2?: number; y2?: number }
): Promise<void> {
  const res = await fetchDpcApi(`/api/mdm/dpc/remote/input/${encodeURIComponent(deviceId)}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${firebaseIdToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(action),
  });
  await parseApiJson<Record<string, unknown>>(res, 'Unable to send remote input action');
}

export type AvVerdict = 'clean' | 'suspicious' | 'malicious' | 'unknown';
export type AvProviderSource = 'koodous' | 'virustotal' | 'malwarebazaar' | 'local_heuristic';

export interface AvProviderStatus {
  koodousConfigured: boolean;
  virusTotalConfigured: boolean;
  malwareBazaarConfigured: boolean;
  activeProvider: AvProviderSource;
}

export interface AvAppFinding {
  packageName: string;
  appName: string;
  versionName: string;
  versionCode: number;
  sha256: string;
  installerPackage: string;
  sizeBytes: number;
  riskyPermissions: string[];
  verdict: AvVerdict;
  source: AvProviderSource;
  maliciousCount: number;
  suspiciousCount: number;
  totalEngines: number;
  detail: string;
  reportUrl: string;
  scannedAtIso: string;
}

export interface AvDeviceReport {
  ownerId: string;
  deviceId: string;
  deviceName: string;
  lastScanAtIso: string;
  provider: AvProviderSource;
  scannedCount: number;
  maliciousCount: number;
  suspiciousCount: number;
  cleanCount: number;
  findings: AvAppFinding[];
}

export async function fetchDpcAvReports(firebaseIdToken: string): Promise<{
  reports: AvDeviceReport[];
  providerStatus: AvProviderStatus;
}> {
  const res = await fetchDpcApi('/api/mdm/dpc/av/reports', {
    headers: { Authorization: `Bearer ${firebaseIdToken}` },
  });
  return parseApiJson<{
    reports: AvDeviceReport[];
    providerStatus: AvProviderStatus;
  }>(res, 'Unable to load antivirus scan reports');
}

export async function deleteDpcAvReport(
  firebaseIdToken: string,
  deviceId: string
): Promise<void> {
  const res = await fetchDpcApi(`/api/mdm/dpc/av/reports/${encodeURIComponent(deviceId)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${firebaseIdToken}` },
  });
  await parseApiJson<Record<string, unknown>>(res, 'Unable to clear antivirus report');
}

// ============================================================================
// Linux, KDE Plasma 6 & Bazzite MDM API Client
// ============================================================================

export type {
  LinuxCommand,
  LinuxCommandType,
  LinuxDeviceRecord,
  LinuxMdmPolicy,
  LinuxRemoteActionType,
  LinuxRemoteFrame,
  LinuxWebRtcSignal,
} from '../../shared/linuxMdmShared';

import type {
  LinuxCommand,
  LinuxCommandType,
  LinuxDeviceRecord,
  LinuxMdmPolicy,
  LinuxRemoteActionType,
  LinuxRemoteFrame,
  LinuxWebRtcSignal,
} from '../../shared/linuxMdmShared';

export async function fetchLinuxMdmPolicy(firebaseIdToken: string): Promise<LinuxMdmPolicy> {
  const res = await fetchDpcApi('/api/linux-mdm/policy', {
    headers: { Authorization: `Bearer ${firebaseIdToken}` },
  });
  const body = await parseApiJson<{ policy: LinuxMdmPolicy }>(res, 'Unable to load Linux policy');
  return body.policy;
}

export async function saveLinuxMdmPolicy(
  firebaseIdToken: string,
  policy: Partial<LinuxMdmPolicy>
): Promise<LinuxMdmPolicy> {
  const res = await fetchDpcApi('/api/linux-mdm/policy', {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${firebaseIdToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(policy),
  });
  const body = await parseApiJson<{ policy: LinuxMdmPolicy }>(res, 'Unable to save Linux policy');
  return body.policy;
}

export async function fetchLinuxDevices(firebaseIdToken: string): Promise<LinuxDeviceRecord[]> {
  const res = await fetchDpcApi('/api/linux-mdm/devices', {
    headers: { Authorization: `Bearer ${firebaseIdToken}` },
  });
  const body = await parseApiJson<{ devices?: LinuxDeviceRecord[] }>(
    res,
    'Unable to load Linux devices'
  );
  return Array.isArray(body.devices) ? body.devices : [];
}

export async function deleteLinuxDevice(
  firebaseIdToken: string,
  deviceId: string
): Promise<void> {
  const res = await fetchDpcApi(`/api/linux-mdm/devices/${encodeURIComponent(deviceId)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${firebaseIdToken}` },
  });
  await parseApiJson<{ ok: boolean }>(res, 'Unable to remove Linux device');
}

export async function fetchLinuxCommands(firebaseIdToken: string): Promise<LinuxCommand[]> {
  const res = await fetchDpcApi('/api/linux-mdm/commands', {
    headers: { Authorization: `Bearer ${firebaseIdToken}` },
  });
  const body = await parseApiJson<{ commands?: LinuxCommand[] }>(
    res,
    'Unable to load Linux commands'
  );
  return Array.isArray(body.commands) ? body.commands : [];
}

export async function enqueueLinuxCommand(
  firebaseIdToken: string,
  deviceId: string,
  type: LinuxCommandType,
  payload?: Record<string, unknown>
): Promise<LinuxCommand> {
  const res = await fetchDpcApi('/api/linux-mdm/command', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${firebaseIdToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ deviceId, type, payload }),
  });
  const body = await parseApiJson<{ command: LinuxCommand }>(res, 'Unable to queue Linux command');
  return body.command;
}

export async function downloadLinuxBinInstaller(
  firebaseIdToken: string,
  serverOrigin: string
): Promise<Blob> {
  const res = await fetchDpcApi('/api/linux-mdm/installer', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${firebaseIdToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ serverOrigin }),
  });
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  if (contentType.includes('text/html')) {
    throw new StaticHostError(
      'Static host detected: Linux installer endpoint returned HTML instead of a .bin package.'
    );
  }
  if (!res.ok) {
    const errBody = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(errBody.error || `Linux installer build failed (HTTP ${res.status}).`);
  }
  return res.blob();
}

export async function fetchLinuxRemoteFrame(
  firebaseIdToken: string,
  deviceId: string
): Promise<{ active: boolean; frame: LinuxRemoteFrame | null }> {
  const res = await fetchDpcApi(`/api/linux-mdm/remote/frame/${encodeURIComponent(deviceId)}`, {
    headers: { Authorization: `Bearer ${firebaseIdToken}` },
  });
  return parseApiJson<{ active: boolean; frame: LinuxRemoteFrame | null }>(
    res,
    'Unable to read Linux remote frame'
  );
}

export async function sendLinuxRemoteInput(
  firebaseIdToken: string,
  deviceId: string,
  action: {
    type: LinuxRemoteActionType;
    x?: number;
    y?: number;
    x2?: number;
    y2?: number;
    key?: string;
    text?: string;
  }
): Promise<void> {
  const res = await fetchDpcApi(`/api/linux-mdm/remote/input/${encodeURIComponent(deviceId)}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${firebaseIdToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(action),
  });
  await parseApiJson<Record<string, unknown>>(res, 'Unable to send Linux remote input');
}

export async function sendLinuxWebRtcSignal(
  firebaseIdToken: string,
  payload: {
    deviceId: string;
    kind: 'offer' | 'answer' | 'ice' | 'bye';
    sdp?: string;
    candidate?: string;
    sdpMLineIndex?: number;
  }
): Promise<void> {
  const res = await fetchDpcApi('/api/linux-mdm/webrtc/signal', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${firebaseIdToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });
  await parseApiJson<Record<string, unknown>>(res, 'Unable to send WebRTC signal');
}

export async function sendLinuxWebRtcSignalsBatch(
  firebaseIdToken: string,
  deviceId: string,
  signals: Array<{
    kind: 'offer' | 'answer' | 'ice' | 'bye';
    sdp?: string;
    candidate?: string;
    sdpMLineIndex?: number;
  }>
): Promise<void> {
  if (signals.length === 0) return;
  const res = await fetchDpcApi('/api/linux-mdm/webrtc/signal', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${firebaseIdToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ deviceId, signals }),
  });
  await parseApiJson<Record<string, unknown>>(res, 'Unable to send WebRTC signals');
}

export async function pollLinuxWebRtcSignals(
  firebaseIdToken: string,
  deviceId: string
): Promise<LinuxWebRtcSignal[]> {
  const res = await fetchDpcApi(`/api/linux-mdm/webrtc/signal/${encodeURIComponent(deviceId)}`, {
    headers: { Authorization: `Bearer ${firebaseIdToken}` },
  });
  const body = await parseApiJson<{ signals?: LinuxWebRtcSignal[] }>(
    res,
    'Unable to poll WebRTC signals'
  );
  return Array.isArray(body.signals) ? body.signals : [];
}


