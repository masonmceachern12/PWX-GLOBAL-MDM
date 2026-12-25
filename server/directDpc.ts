import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createZipBuffer } from './chromeExtension.ts';

export type DirectDpcCommandType =
  | 'LOCK'
  | 'REBOOT'
  | 'WIPE'
  | 'REFRESH_POLICY'
  | 'SET_WALLPAPER'
  | 'INSTALL_APKS'
  | 'INSTALL_PLAY_APPS'
  | 'HIDE_PLAY_STORE'
  | 'SHOW_PLAY_STORE'
  | 'ENABLE_SYSTEM_APP'
  | 'CLEAR_APP_DATA'
  | 'BUGREPORT'
  | 'RUN_SCRIPT'
  | 'UPDATE_AGENT'
  | 'UPDATE_ALL_PLAY_APPS'
  | 'REQUEST_REMOTE_SUPPORT'
  | 'START_REMOTE_CONTROL'
  | 'STOP_REMOTE_SUPPORT'
  | 'SCAN_ANTIVIRUS';

export interface DirectDpcPolicy {
  ownerId: string;
  updatedAtIso: string;
  // Passcode & Lock Screen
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
  // Core Hardware & System Restrictions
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
  // Extended UserManager Restrictions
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
  // Enterprise Security, Logging, Time & Radio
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
  // Updates & Power
  systemUpdateType:
    | 'SYSTEM_UPDATE_TYPE_UNSPECIFIED'
    | 'AUTOMATIC'
    | 'WINDOWED'
    | 'POSTPONE';
  systemUpdateWindowStartMin: number;
  systemUpdateWindowEndMin: number;
  stayOnPluggedIn: boolean;
  // Google Play Store (UI hidden, GMS/Workspace active) & Aurora gplayapi
  hideGooglePlayStore: boolean;
  auroraDispenserUrl: string;
  playStoreAppPackages: string[];
  // Wallpaper, Kiosk, Apps & Managed Configs
  wallpaperUrl: string;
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
  // Organization Branding & Lock Messages
  organizationName: string;
  organizationColor: string;
  lockScreenMessage: string;
  shortSupportMessage: string;
  longSupportMessage: string;
  // Silent OTA Agent Self-Update
  agentUpdateUrl: string;
  agentUpdateVersionCode: number;
  // Remote Control Mode: 'request' (user approval prompt) or 'enforced' (admin-managed unattended via Accessibility API 30+)
  remoteControlMode: 'request' | 'enforced';
  // Silent Background Antivirus Scanning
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

export interface HostedDpcApkMeta {
  ownerId: string;
  publicId: string;
  sizeBytes: number;
  packageChecksum: string;
  signatureChecksum: string;
  versionCode: number;
  originalName: string;
  uploadedAtIso: string;
}

export const ALLOWED_DIRECT_DPC_COMMANDS = new Set<DirectDpcCommandType>([
  'LOCK',
  'REBOOT',
  'WIPE',
  'REFRESH_POLICY',
  'SET_WALLPAPER',
  'INSTALL_APKS',
  'INSTALL_PLAY_APPS',
  'HIDE_PLAY_STORE',
  'SHOW_PLAY_STORE',
  'ENABLE_SYSTEM_APP',
  'CLEAR_APP_DATA',
  'BUGREPORT',
  'RUN_SCRIPT',
  'UPDATE_AGENT',
  'UPDATE_ALL_PLAY_APPS',
  'REQUEST_REMOTE_SUPPORT',
  'START_REMOTE_CONTROL',
  'STOP_REMOTE_SUPPORT',
  'SCAN_ANTIVIRUS',
]);

export const ALLOWED_DPM_SCRIPT_ACTIONS = new Set<string>([
  'setUserRestriction',
  'clearUserRestriction',
  'setApplicationHidden',
  'hidePlayStore',
  'setPackagesSuspended',
  'setUserControlDisabledPackages',
  'setKeepUninstalledPackages',
  'setUninstallBlocked',
  'setApplicationRestrictions',
  'setGlobalSetting',
  'setSecureSetting',
  'setSystemSetting',
  'setPermissionPolicy',
  'setPermissionGrantState',
  'setCameraDisabled',
  'setScreenCaptureDisabled',
  'setStatusBarDisabled',
  'setMasterVolumeMuted',
  'setKeyguardDisabled',
  'setKeyguardDisabledFeatures',
  'setMaximumTimeToLock',
  'setMaximumFailedPasswordsForWipe',
  'setPasswordMinimumLength',
  'setRequiredPasswordComplexity',
  'setLockTaskPackages',
  'setLockTaskFeatures',
  'setAlwaysOnVpnPackage',
  'setAccountManagementDisabled',
  'setAutoTimeEnabled',
  'setAutoTimeZoneEnabled',
  'setTimeZone',
  'setLocationEnabled',
  'setUsbDataSignalingEnabled',
  'setNetworkLoggingEnabled',
  'setSecurityLoggingEnabled',
  'setBackupServiceEnabled',
  'setCommonCriteriaModeEnabled',
  'setOrganizationName',
  'setOrganizationColor',
  'setDeviceOwnerLockScreenInfo',
  'setShortSupportMessage',
  'setLongSupportMessage',
  'setSystemUpdatePolicy',
  'setWifiMinimumSecurityLevel',
  'setMtePolicy',
  'setWallpaper',
  'installApk',
  'installPlayApp',
  'enableSystemApp',
  'clearApplicationUserData',
  'lockNow',
  'reboot',
  'requestBugreport',
  'wipeData',
]);

const DATA_DIR = path.resolve(process.cwd(), '.data');
const POLICIES_PATH = path.join(DATA_DIR, 'direct-dpc-policies.json');
const COMMANDS_PATH = path.join(DATA_DIR, 'direct-dpc-commands.json');
const SCRIPTS_PATH = path.join(DATA_DIR, 'direct-dpc-scripts.json');
const SCRIPT_LOGS_PATH = path.join(DATA_DIR, 'direct-dpc-script-logs.json');
const HOSTED_APK_DIR = path.join(DATA_DIR, 'hosted-dpc');
const HOSTED_APK_META_PATH = path.join(DATA_DIR, 'hosted-dpc-meta.json');
const DPC_UPLOAD_SECRET_PATH = path.join(DATA_DIR, 'dpc-upload-secret.key');

let loadedPolicies = false;
let loadedCommands = false;
let loadedScripts = false;
let loadedScriptLogs = false;
let loadedApks = false;
let cachedUploadSecret: Buffer | null = null;
const policyStore = new Map<string, DirectDpcPolicy>();
const commandStore: DirectDpcCommand[] = [];
const scriptStore: DirectDpcScript[] = [];
const scriptLogStore: DirectDpcScriptLog[] = [];
const apkMetaByOwner = new Map<string, HostedDpcApkMeta>();
const apkOwnerByPublicId = new Map<string, string>();

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function loadPoliciesOnce(): void {
  if (loadedPolicies) return;
  loadedPolicies = true;
  try {
    if (fs.existsSync(POLICIES_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(POLICIES_PATH, 'utf8')) as Record<
        string,
        DirectDpcPolicy
      >;
      for (const [k, v] of Object.entries(parsed)) {
        if (v && typeof v.ownerId === 'string') {
          policyStore.set(k, v);
        }
      }
    }
  } catch {
    // Ignore corrupt cache file
  }
}

function persistPolicies(): void {
  try {
    ensureDataDir();
    const obj: Record<string, DirectDpcPolicy> = {};
    for (const [k, v] of policyStore.entries()) obj[k] = v;
    fs.writeFileSync(POLICIES_PATH, JSON.stringify(obj, null, 2), 'utf8');
  } catch {
    // Best-effort persistence
  }
}

function loadCommandsOnce(): void {
  if (loadedCommands) return;
  loadedCommands = true;
  try {
    if (fs.existsSync(COMMANDS_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(COMMANDS_PATH, 'utf8')) as DirectDpcCommand[];
      if (Array.isArray(parsed)) {
        for (const item of parsed.slice(-300)) {
          if (item && typeof item.id === 'string' && typeof item.ownerId === 'string') {
            commandStore.push(item);
          }
        }
      }
    }
  } catch {
    // Ignore corrupt cache file
  }
}

function persistCommands(): void {
  try {
    ensureDataDir();
    fs.writeFileSync(COMMANDS_PATH, JSON.stringify(commandStore.slice(-300), null, 2), 'utf8');
  } catch {
    // Best-effort persistence
  }
}

function loadScriptsOnce(): void {
  if (loadedScripts) return;
  loadedScripts = true;
  try {
    if (fs.existsSync(SCRIPTS_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(SCRIPTS_PATH, 'utf8')) as DirectDpcScript[];
      if (Array.isArray(parsed)) {
        for (const item of parsed.slice(-200)) {
          if (item && typeof item.id === 'string' && typeof item.ownerId === 'string') {
            scriptStore.push(item);
          }
        }
      }
    }
  } catch {
    // Ignore corrupt cache file
  }
}

function persistScripts(): void {
  try {
    ensureDataDir();
    fs.writeFileSync(SCRIPTS_PATH, JSON.stringify(scriptStore.slice(-200), null, 2), 'utf8');
  } catch {
    // Best-effort persistence
  }
}

function loadScriptLogsOnce(): void {
  if (loadedScriptLogs) return;
  loadedScriptLogs = true;
  try {
    if (fs.existsSync(SCRIPT_LOGS_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(SCRIPT_LOGS_PATH, 'utf8')) as DirectDpcScriptLog[];
      if (Array.isArray(parsed)) {
        for (const item of parsed.slice(-300)) {
          if (item && typeof item.id === 'string' && typeof item.ownerId === 'string') {
            scriptLogStore.push(item);
          }
        }
      }
    }
  } catch {
    // Ignore corrupt cache file
  }
}

function persistScriptLogs(): void {
  try {
    ensureDataDir();
    fs.writeFileSync(SCRIPT_LOGS_PATH, JSON.stringify(scriptLogStore.slice(-300), null, 2), 'utf8');
  } catch {
    // Best-effort persistence
  }
}

function sanitizeHttpsUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return '';
    return parsed.toString().slice(0, 500);
  } catch {
    return '';
  }
}

function sanitizePackageName(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  return /^[a-zA-Z0-9][a-zA-Z0-9._-]{1,148}$/.test(trimmed) ? trimmed : '';
}

function sanitizePackageList(raw: unknown, max = 100): string[] {
  if (!Array.isArray(raw)) return [];
  return Array.from(new Set(raw.map((p) => sanitizePackageName(p)).filter(Boolean))).slice(0, max);
}

function sanitizeText(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, maxLen);
}

function sanitizeHexColor(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const t = raw.trim();
  return /^#[0-9a-fA-F]{6}$/.test(t) ? t.toLowerCase() : '';
}

function sanitizeManagedConfigs(raw: unknown): Record<string, Record<string, unknown>> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, Record<string, unknown>> = {};
  let count = 0;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (count >= 30) break;
    const pkg = sanitizePackageName(k);
    if (!pkg || !v || typeof v !== 'object' || Array.isArray(v)) continue;
    const serialized = JSON.stringify(v);
    if (serialized.length > 8192) continue;
    out[pkg] = JSON.parse(serialized) as Record<string, unknown>;
    count += 1;
  }
  return out;
}

const VALID_PASSWORD_QUALITIES = new Set<DirectDpcPolicy['passwordQuality']>([
  'PASSWORD_QUALITY_UNSPECIFIED',
  'NUMERIC',
  'NUMERIC_COMPLEX',
  'ALPHABETIC',
  'ALPHANUMERIC',
  'COMPLEX',
]);

const VALID_LOCATION_MODES = new Set<DirectDpcPolicy['locationMode']>([
  'LOCATION_MODE_UNSPECIFIED',
  'LOCATION_ENFORCED',
  'LOCATION_DISABLED',
  'LOCATION_USER_CHOICE',
]);

const VALID_PERMISSION_POLICIES = new Set<DirectDpcPolicy['permissionPolicy']>([
  'PERMISSION_POLICY_PROMPT',
  'PERMISSION_POLICY_AUTO_GRANT',
  'PERMISSION_POLICY_AUTO_DENY',
]);

const VALID_UPDATE_TYPES = new Set<DirectDpcPolicy['systemUpdateType']>([
  'SYSTEM_UPDATE_TYPE_UNSPECIFIED',
  'AUTOMATIC',
  'WINDOWED',
  'POSTPONE',
]);

export function defaultDirectDpcPolicy(ownerId: string): DirectDpcPolicy {
  return {
    ownerId,
    updatedAtIso: new Date().toISOString(),
    passwordQuality: 'NUMERIC_COMPLEX',
    minPasswordLength: 6,
    maximumFailedPasswordsForWipe: 0,
    maximumTimeToLockSeconds: 0,
    passwordExpirationTimeoutDays: 0,
    passwordHistoryLength: 0,
    blockUnknownSources: true,
    alwaysOnVpnPackage: '',
    alwaysOnVpnLockdown: false,
    keyguardDisabled: false,
    keyguardDisableSecureCamera: false,
    keyguardDisableSecureNotifications: false,
    keyguardDisableUnredactedNotifications: false,
    keyguardDisableTrustAgents: false,
    keyguardDisableFingerprint: false,
    keyguardDisableFace: false,
    keyguardDisableIris: false,
    keyguardDisableBiometrics: false,
    keyguardDisableRemoteInput: false,
    keyguardDisableWidgets: false,
    keyguardDisableShortcuts: false,
    cameraDisabled: false,
    usbFileTransferDisabled: false,
    usbDataSignalingDisabled: false,
    debuggingFeaturesAllowed: false,
    screenCaptureDisabled: false,
    setWallpaperDisabled: false,
    factoryResetDisabled: false,
    installAppsDisabled: false,
    uninstallAppsDisabled: false,
    bluetoothDisabled: false,
    bluetoothContactSharingDisabled: false,
    wifiConfigDisabled: false,
    tetheringConfigDisabled: false,
    mountPhysicalMediaDisabled: false,
    safeBootDisabled: false,
    outgoingBeamDisabled: false,
    smsDisabled: false,
    outgoingCallsDisabled: false,
    adjustVolumeDisabled: false,
    masterVolumeMuted: false,
    addUserDisabled: false,
    removeUserDisabled: false,
    modifyAccountsDisabled: false,
    statusBarDisabled: false,
    disallowConfigCredentials: false,
    disallowConfigDateTime: false,
    disallowConfigLocale: false,
    disallowConfigMobileNetworks: false,
    disallowConfigVpn: false,
    disallowDataRoaming: false,
    disallowAirplaneMode: false,
    disallowCellular2g: false,
    disallowUltraWidebandRadio: false,
    disallowShareLocation: false,
    disallowCameraToggle: false,
    disallowMicrophoneToggle: false,
    disallowPrinting: false,
    disallowNetworkReset: false,
    disallowCrossProfileCopyPaste: false,
    disallowFun: false,
    disallowAutofill: false,
    disallowContentCapture: false,
    disallowContentSuggestions: false,
    disallowAmbientDisplay: false,
    disallowUnifiedPassword: false,
    disallowSystemErrorDialogs: false,
    disallowCreateWindows: false,
    networkLoggingEnabled: false,
    securityLoggingEnabled: false,
    backupServiceEnabled: true,
    commonCriteriaModeEnabled: false,
    crossProfileCallerIdDisabled: false,
    autoTimeEnabled: true,
    autoTimeZoneEnabled: true,
    preferredTimeZone: '',
    wifiMinimumSecurityLevel: 0,
    mtePolicy: 0,
    locationMode: 'LOCATION_MODE_UNSPECIFIED',
    permissionPolicy: 'PERMISSION_POLICY_PROMPT',
    systemUpdateType: 'SYSTEM_UPDATE_TYPE_UNSPECIFIED',
    systemUpdateWindowStartMin: 120,
    systemUpdateWindowEndMin: 300,
    stayOnPluggedIn: false,
    hideGooglePlayStore: false,
    auroraDispenserUrl: '',
    playStoreAppPackages: [],
    wallpaperUrl: '',
    kioskPackageName: '',
    kioskDisablePowerMenu: false,
    kioskDisableStatusBar: false,
    kioskEnableHome: false,
    kioskEnableOverview: false,
    kioskEnableNotifications: false,
    kioskEnableKeyguard: false,
    blockedPackages: [],
    suspendedPackages: [],
    userControlDisabledPackages: [],
    keepUninstalledPackages: [],
    silentInstallApkUrls: [],
    managedAppConfigs: {},
    organizationName: '',
    organizationColor: '',
    lockScreenMessage: '',
    shortSupportMessage: '',
    longSupportMessage: '',
    agentUpdateUrl: '',
    agentUpdateVersionCode: 0,
    remoteControlMode: 'request',
    avScanEnabled: true,
    avAutoSuspendMalicious: false,
    avScanIntervalHours: 6,
  };
}

export function getDirectDpcPolicy(ownerId: string): DirectDpcPolicy {
  loadPoliciesOnce();
  const stored = policyStore.get(ownerId);
  if (!stored) return defaultDirectDpcPolicy(ownerId);
  return {
    ...defaultDirectDpcPolicy(ownerId),
    ...stored,
    ownerId,
  };
}

function clampInt(raw: unknown, min: number, max: number, fallback: number): number {
  const n = Number(raw);
  return Number.isFinite(n) ? Math.max(min, Math.min(max, Math.round(n))) : fallback;
}

export function saveDirectDpcPolicy(
  ownerId: string,
  input: Record<string, unknown>
): DirectDpcPolicy {
  loadPoliciesOnce();
  const rawQuality = String(input.passwordQuality || 'NUMERIC_COMPLEX') as DirectDpcPolicy['passwordQuality'];
  const rawLoc = String(input.locationMode || 'LOCATION_MODE_UNSPECIFIED') as DirectDpcPolicy['locationMode'];
  const rawPerm = String(input.permissionPolicy || 'PERMISSION_POLICY_PROMPT') as DirectDpcPolicy['permissionPolicy'];
  const rawUpdate = String(input.systemUpdateType || 'SYSTEM_UPDATE_TYPE_UNSPECIFIED') as DirectDpcPolicy['systemUpdateType'];

  const apkUrlsRaw = Array.isArray(input.silentInstallApkUrls) ? input.silentInstallApkUrls : [];
  const silentInstallApkUrls = apkUrlsRaw
    .map((u) => sanitizeHttpsUrl(u))
    .filter(Boolean)
    .slice(0, 30);

  const policy: DirectDpcPolicy = {
    ownerId,
    updatedAtIso: new Date().toISOString(),
    passwordQuality: VALID_PASSWORD_QUALITIES.has(rawQuality) ? rawQuality : 'NUMERIC_COMPLEX',
    minPasswordLength: clampInt(input.minPasswordLength, 4, 16, 6),
    maximumFailedPasswordsForWipe: clampInt(input.maximumFailedPasswordsForWipe, 0, 100, 0),
    maximumTimeToLockSeconds: clampInt(input.maximumTimeToLockSeconds, 0, 86400, 0),
    passwordExpirationTimeoutDays: clampInt(input.passwordExpirationTimeoutDays, 0, 3650, 0),
    passwordHistoryLength: clampInt(input.passwordHistoryLength, 0, 100, 0),
    blockUnknownSources: input.blockUnknownSources !== false,
    alwaysOnVpnPackage: sanitizePackageName(input.alwaysOnVpnPackage),
    alwaysOnVpnLockdown: Boolean(input.alwaysOnVpnLockdown),
    keyguardDisabled: Boolean(input.keyguardDisabled),
    keyguardDisableSecureCamera: Boolean(input.keyguardDisableSecureCamera),
    keyguardDisableSecureNotifications: Boolean(input.keyguardDisableSecureNotifications),
    keyguardDisableUnredactedNotifications: Boolean(input.keyguardDisableUnredactedNotifications),
    keyguardDisableTrustAgents: Boolean(input.keyguardDisableTrustAgents),
    keyguardDisableFingerprint: Boolean(input.keyguardDisableFingerprint),
    keyguardDisableFace: Boolean(input.keyguardDisableFace),
    keyguardDisableIris: Boolean(input.keyguardDisableIris),
    keyguardDisableBiometrics: Boolean(input.keyguardDisableBiometrics),
    keyguardDisableRemoteInput: Boolean(input.keyguardDisableRemoteInput),
    keyguardDisableWidgets: Boolean(input.keyguardDisableWidgets),
    keyguardDisableShortcuts: Boolean(input.keyguardDisableShortcuts),
    cameraDisabled: Boolean(input.cameraDisabled),
    usbFileTransferDisabled: Boolean(input.usbFileTransferDisabled),
    usbDataSignalingDisabled: Boolean(input.usbDataSignalingDisabled),
    debuggingFeaturesAllowed: Boolean(input.debuggingFeaturesAllowed),
    screenCaptureDisabled: Boolean(input.screenCaptureDisabled),
    setWallpaperDisabled: Boolean(input.setWallpaperDisabled),
    factoryResetDisabled: Boolean(input.factoryResetDisabled),
    installAppsDisabled: Boolean(input.installAppsDisabled),
    uninstallAppsDisabled: Boolean(input.uninstallAppsDisabled),
    bluetoothDisabled: Boolean(input.bluetoothDisabled),
    bluetoothContactSharingDisabled: Boolean(input.bluetoothContactSharingDisabled),
    wifiConfigDisabled: Boolean(input.wifiConfigDisabled),
    tetheringConfigDisabled: Boolean(input.tetheringConfigDisabled ?? input.tetheringDisabled),
    mountPhysicalMediaDisabled: Boolean(input.mountPhysicalMediaDisabled),
    safeBootDisabled: Boolean(input.safeBootDisabled),
    outgoingBeamDisabled: Boolean(input.outgoingBeamDisabled),
    smsDisabled: Boolean(input.smsDisabled),
    outgoingCallsDisabled: Boolean(input.outgoingCallsDisabled),
    adjustVolumeDisabled: Boolean(input.adjustVolumeDisabled),
    masterVolumeMuted: Boolean(input.masterVolumeMuted),
    addUserDisabled: Boolean(input.addUserDisabled),
    removeUserDisabled: Boolean(input.removeUserDisabled),
    modifyAccountsDisabled: Boolean(input.modifyAccountsDisabled),
    statusBarDisabled: Boolean(input.statusBarDisabled),
    disallowConfigCredentials: Boolean(input.disallowConfigCredentials),
    disallowConfigDateTime: Boolean(input.disallowConfigDateTime),
    disallowConfigLocale: Boolean(input.disallowConfigLocale),
    disallowConfigMobileNetworks: Boolean(input.disallowConfigMobileNetworks),
    disallowConfigVpn: Boolean(input.disallowConfigVpn),
    disallowDataRoaming: Boolean(input.disallowDataRoaming),
    disallowAirplaneMode: Boolean(input.disallowAirplaneMode),
    disallowCellular2g: Boolean(input.disallowCellular2g),
    disallowUltraWidebandRadio: Boolean(input.disallowUltraWidebandRadio),
    disallowShareLocation: Boolean(input.disallowShareLocation),
    disallowCameraToggle: Boolean(input.disallowCameraToggle),
    disallowMicrophoneToggle: Boolean(input.disallowMicrophoneToggle),
    disallowPrinting: Boolean(input.disallowPrinting),
    disallowNetworkReset: Boolean(input.disallowNetworkReset),
    disallowCrossProfileCopyPaste: Boolean(input.disallowCrossProfileCopyPaste),
    disallowFun: Boolean(input.disallowFun),
    disallowAutofill: Boolean(input.disallowAutofill),
    disallowContentCapture: Boolean(input.disallowContentCapture),
    disallowContentSuggestions: Boolean(input.disallowContentSuggestions),
    disallowAmbientDisplay: Boolean(input.disallowAmbientDisplay),
    disallowUnifiedPassword: Boolean(input.disallowUnifiedPassword),
    disallowSystemErrorDialogs: Boolean(input.disallowSystemErrorDialogs),
    disallowCreateWindows: Boolean(input.disallowCreateWindows),
    networkLoggingEnabled: Boolean(input.networkLoggingEnabled),
    securityLoggingEnabled: Boolean(input.securityLoggingEnabled),
    backupServiceEnabled: input.backupServiceEnabled !== false,
    commonCriteriaModeEnabled: Boolean(input.commonCriteriaModeEnabled),
    crossProfileCallerIdDisabled: Boolean(input.crossProfileCallerIdDisabled),
    autoTimeEnabled: input.autoTimeEnabled !== false,
    autoTimeZoneEnabled: input.autoTimeZoneEnabled !== false,
    preferredTimeZone: sanitizeText(input.preferredTimeZone, 64),
    wifiMinimumSecurityLevel: clampInt(input.wifiMinimumSecurityLevel, 0, 3, 0),
    mtePolicy: clampInt(input.mtePolicy, 0, 2, 0),
    locationMode: VALID_LOCATION_MODES.has(rawLoc) ? rawLoc : 'LOCATION_MODE_UNSPECIFIED',
    permissionPolicy: VALID_PERMISSION_POLICIES.has(rawPerm) ? rawPerm : 'PERMISSION_POLICY_PROMPT',
    systemUpdateType: VALID_UPDATE_TYPES.has(rawUpdate) ? rawUpdate : 'SYSTEM_UPDATE_TYPE_UNSPECIFIED',
    systemUpdateWindowStartMin: clampInt(input.systemUpdateWindowStartMin, 0, 1439, 120),
    systemUpdateWindowEndMin: clampInt(input.systemUpdateWindowEndMin, 0, 1439, 300),
    stayOnPluggedIn: Boolean(input.stayOnPluggedIn),
    hideGooglePlayStore: Boolean(input.hideGooglePlayStore),
    auroraDispenserUrl: sanitizeHttpsUrl(input.auroraDispenserUrl),
    playStoreAppPackages: sanitizePackageList(input.playStoreAppPackages, 100),
    wallpaperUrl: sanitizeHttpsUrl(input.wallpaperUrl),
    kioskPackageName: sanitizePackageName(input.kioskPackageName),
    kioskDisablePowerMenu: Boolean(input.kioskDisablePowerMenu),
    kioskDisableStatusBar: Boolean(input.kioskDisableStatusBar),
    kioskEnableHome: Boolean(input.kioskEnableHome),
    kioskEnableOverview: Boolean(input.kioskEnableOverview),
    kioskEnableNotifications: Boolean(input.kioskEnableNotifications),
    kioskEnableKeyguard: Boolean(input.kioskEnableKeyguard),
    blockedPackages: sanitizePackageList(input.blockedPackages, 150),
    suspendedPackages: sanitizePackageList(input.suspendedPackages, 100),
    userControlDisabledPackages: sanitizePackageList(input.userControlDisabledPackages, 100),
    keepUninstalledPackages: sanitizePackageList(input.keepUninstalledPackages, 100),
    silentInstallApkUrls,
    managedAppConfigs: sanitizeManagedConfigs(input.managedAppConfigs),
    organizationName: sanitizeText(input.organizationName, 80),
    organizationColor: sanitizeHexColor(input.organizationColor),
    lockScreenMessage: sanitizeText(input.lockScreenMessage, 240),
    shortSupportMessage: sanitizeText(input.shortSupportMessage, 200),
    longSupportMessage: sanitizeText(input.longSupportMessage, 1000),
    agentUpdateUrl: sanitizeHttpsUrl(input.agentUpdateUrl),
    agentUpdateVersionCode: clampInt(input.agentUpdateVersionCode, 0, 2000000000, 0),
    remoteControlMode: input.remoteControlMode === 'enforced' ? 'enforced' : 'request',
    avScanEnabled: input.avScanEnabled !== false,
    avAutoSuspendMalicious: Boolean(input.avAutoSuspendMalicious),
    avScanIntervalHours: clampInt(input.avScanIntervalHours, 1, 168, 6),
  };

  policyStore.set(ownerId, policy);
  persistPolicies();
  return policy;
}

// ============================================================================
// Custom DevicePolicyManager Script Engine (Strict Allowlist DSL)
// ============================================================================

export function validateScriptActions(raw: unknown): DirectDpcScriptAction[] {
  if (!Array.isArray(raw)) {
    throw new Error('Script actions must be a JSON array.');
  }
  if (raw.length === 0 || raw.length > 50) {
    throw new Error('Script must contain between 1 and 50 actions.');
  }
  const validated: DirectDpcScriptAction[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const item = raw[i];
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw new Error(`Action #${i + 1} must be an object.`);
    }
    const obj = item as Record<string, unknown>;
    const action = typeof obj.action === 'string' ? obj.action.trim() : '';
    if (!ALLOWED_DPM_SCRIPT_ACTIONS.has(action)) {
      throw new Error(`Action #${i + 1} ("${action || 'empty'}") is not an allowlisted DevicePolicyManager API.`);
    }
    const rawParams = obj.params;
    let params: Record<string, unknown> = {};
    if (rawParams !== undefined) {
      if (!rawParams || typeof rawParams !== 'object' || Array.isArray(rawParams)) {
        throw new Error(`Action #${i + 1} params must be an object.`);
      }
      const serialized = JSON.stringify(rawParams);
      if (serialized.length > 8192) {
        throw new Error(`Action #${i + 1} params exceed 8 KB limit.`);
      }
      params = JSON.parse(serialized) as Record<string, unknown>;
      // Sanity-check URL params when present
      if (typeof params.url === 'string' && params.url.trim() && !sanitizeHttpsUrl(params.url)) {
        throw new Error(`Action #${i + 1} url must start with https://.`);
      }
      if (typeof params.dispenserUrl === 'string' && params.dispenserUrl.trim() && !sanitizeHttpsUrl(params.dispenserUrl)) {
        throw new Error(`Action #${i + 1} dispenserUrl must start with https://.`);
      }
    }
    validated.push({ action, params });
  }
  return validated;
}

export function listDirectDpcScripts(ownerId: string): DirectDpcScript[] {
  loadScriptsOnce();
  return scriptStore.filter((s) => s.ownerId === ownerId).slice().reverse();
}

export function saveDirectDpcScript(
  ownerId: string,
  input: Record<string, unknown>
): DirectDpcScript {
  loadScriptsOnce();
  const name = sanitizeText(input.name, 80);
  if (!name) throw new Error('Script name is required.');
  const description = sanitizeText(input.description, 240);
  const actions = validateScriptActions(input.actions);
  const targetScope = input.targetScope === 'device' ? 'device' : 'all';
  const targetDeviceId =
    targetScope === 'device'
      ? sanitizeText(input.targetDeviceId, 96).replace(/[^a-zA-Z0-9._:-]/g, '')
      : '';
  if (targetScope === 'device' && targetDeviceId.length < 3) {
    throw new Error('Select a target deviceId when targetScope is "device".');
  }
  const now = new Date().toISOString();
  const existingId = typeof input.id === 'string' ? input.id.trim() : '';
  const existingIdx = existingId
    ? scriptStore.findIndex((s) => s.id === existingId && s.ownerId === ownerId)
    : -1;

  const script: DirectDpcScript = {
    id: existingIdx >= 0 ? scriptStore[existingIdx].id : crypto.randomUUID(),
    ownerId,
    name,
    description,
    enabled: input.enabled !== false,
    targetScope,
    targetDeviceId,
    actions,
    createdAtIso: existingIdx >= 0 ? scriptStore[existingIdx].createdAtIso : now,
    updatedAtIso: now,
  };

  if (existingIdx >= 0) {
    scriptStore[existingIdx] = script;
  } else {
    scriptStore.push(script);
    if (scriptStore.length > 200) {
      scriptStore.splice(0, scriptStore.length - 200);
    }
  }
  persistScripts();
  return script;
}

export function deleteDirectDpcScript(ownerId: string, scriptId: string): boolean {
  loadScriptsOnce();
  const idx = scriptStore.findIndex((s) => s.id === scriptId && s.ownerId === ownerId);
  if (idx < 0) return false;
  scriptStore.splice(idx, 1);
  persistScripts();
  return true;
}

export function recordDirectDpcScriptLogs(
  ownerId: string,
  deviceId: string,
  rawLogs: unknown
): number {
  loadScriptLogsOnce();
  const cleanDevice = deviceId.trim().replace(/[^a-zA-Z0-9._:-]/g, '').slice(0, 96);
  if (!cleanDevice || !Array.isArray(rawLogs)) return 0;
  const now = new Date().toISOString();
  let added = 0;
  for (const item of rawLogs.slice(0, 25)) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const rawSteps = Array.isArray(obj.steps) ? obj.steps : [];
    const steps: DirectDpcScriptLogStep[] = rawSteps.slice(0, 50).map((s, idx) => {
      const so = (s && typeof s === 'object' ? s : {}) as Record<string, unknown>;
      return {
        index: Number.isFinite(Number(so.index)) ? Number(so.index) : idx,
        action: sanitizeText(so.action, 64),
        status: so.status === 'ok' ? 'ok' : 'error',
        message: sanitizeText(so.message, 300),
      };
    });
    scriptLogStore.push({
      id: crypto.randomUUID(),
      ownerId,
      deviceId: cleanDevice,
      scriptId: sanitizeText(obj.scriptId, 80),
      scriptName: sanitizeText(obj.scriptName, 80) || 'DPM Script',
      ok: Boolean(obj.ok),
      steps,
      reportedAtIso: now,
    });
    added += 1;
  }
  if (scriptLogStore.length > 300) {
    scriptLogStore.splice(0, scriptLogStore.length - 300);
  }
  if (added > 0) persistScriptLogs();
  return added;
}

export function listDirectDpcScriptLogs(ownerId: string): DirectDpcScriptLog[] {
  loadScriptLogsOnce();
  return scriptLogStore
    .filter((l) => l.ownerId === ownerId)
    .slice(-60)
    .reverse();
}

export function enqueueDirectDpcCommand(
  ownerId: string,
  deviceId: string,
  type: DirectDpcCommandType,
  payload?: Record<string, unknown>
): DirectDpcCommand {
  loadCommandsOnce();
  const cleanDevice = deviceId.trim().replace(/[^a-zA-Z0-9._:-]/g, '').slice(0, 96);
  if (!cleanDevice || cleanDevice.length < 3) {
    throw new Error('Valid deviceId is required.');
  }
  if (!ALLOWED_DIRECT_DPC_COMMANDS.has(type)) {
    throw new Error('Unsupported DPC command type.');
  }
  let cleanPayload: Record<string, unknown> | undefined;
  if (payload && typeof payload === 'object' && !Array.isArray(payload)) {
    const tmp: Record<string, unknown> = {};
    if (typeof payload.scriptId === 'string') tmp.scriptId = sanitizeText(payload.scriptId, 80);
    if (typeof payload.packageName === 'string') {
      const pkg = sanitizePackageName(payload.packageName);
      if (pkg) tmp.packageName = pkg;
    }
    if (Object.keys(tmp).length > 0) cleanPayload = tmp;
  }
  const cmd: DirectDpcCommand = {
    id: crypto.randomUUID(),
    ownerId,
    deviceId: cleanDevice,
    type,
    ...(cleanPayload ? { payload: cleanPayload } : {}),
    status: 'queued',
    createdAtIso: new Date().toISOString(),
  };
  commandStore.push(cmd);
  if (commandStore.length > 300) {
    commandStore.splice(0, commandStore.length - 300);
  }
  persistCommands();
  return cmd;
}

export function listDirectDpcCommands(ownerId: string): DirectDpcCommand[] {
  loadCommandsOnce();
  return commandStore
    .filter((c) => c.ownerId === ownerId)
    .slice(-60)
    .reverse();
}

export function popDirectDpcCommands(ownerId: string, deviceId: string): DirectDpcCommand[] {
  loadCommandsOnce();
  const now = new Date().toISOString();
  const delivered: DirectDpcCommand[] = [];
  for (const cmd of commandStore) {
    if (cmd.ownerId === ownerId && cmd.deviceId === deviceId && cmd.status === 'queued') {
      cmd.status = 'delivered';
      cmd.deliveredAtIso = now;
      delivered.push({ ...cmd });
    }
  }
  if (delivered.length > 0) {
    persistCommands();
  }
  return delivered;
}

// ============================================================================
// Hosted APK & Upload Token Helpers
// ============================================================================

function getUploadSecret(): Buffer {
  if (cachedUploadSecret) return cachedUploadSecret;
  const fromEnv = process.env.DPC_UPLOAD_SECRET?.trim();
  if (fromEnv && fromEnv.length >= 16) {
    cachedUploadSecret = crypto.createHash('sha256').update(fromEnv).digest();
    return cachedUploadSecret;
  }
  try {
    ensureDataDir();
    if (fs.existsSync(DPC_UPLOAD_SECRET_PATH)) {
      const hex = fs.readFileSync(DPC_UPLOAD_SECRET_PATH, 'utf8').trim();
      if (/^[0-9a-f]{64}$/i.test(hex)) {
        cachedUploadSecret = Buffer.from(hex, 'hex');
        return cachedUploadSecret;
      }
    }
    const generated = crypto.randomBytes(32);
    fs.writeFileSync(DPC_UPLOAD_SECRET_PATH, generated.toString('hex'), { mode: 0o600 });
    cachedUploadSecret = generated;
    return generated;
  } catch {
    cachedUploadSecret = crypto.randomBytes(32);
    return cachedUploadSecret;
  }
}

export function mintDpcApkUploadToken(ownerId: string): string {
  const payload = Buffer.from(`dpc-apk-upload:${ownerId}`, 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', getUploadSecret()).update(payload).digest('base64url');
  return `pwxup_${payload}.${sig}`;
}

export function verifyDpcApkUploadToken(token: string): string | null {
  const trimmed = token.trim();
  if (!trimmed.startsWith('pwxup_')) return null;
  const body = trimmed.slice('pwxup_'.length);
  const dot = body.indexOf('.');
  if (dot <= 0) return null;
  const payload = body.slice(0, dot);
  const sig = body.slice(dot + 1);
  if (!payload || !sig) return null;
  const expected = crypto.createHmac('sha256', getUploadSecret()).update(payload).digest('base64url');
  const a = Buffer.from(sig, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const decoded = Buffer.from(payload, 'base64url').toString('utf8');
    if (!decoded.startsWith('dpc-apk-upload:')) return null;
    const ownerId = decoded.slice('dpc-apk-upload:'.length).trim();
    return ownerId.length >= 3 ? ownerId : null;
  } catch {
    return null;
  }
}

function loadApksOnce(): void {
  if (loadedApks) return;
  loadedApks = true;
  try {
    if (fs.existsSync(HOSTED_APK_META_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(HOSTED_APK_META_PATH, 'utf8')) as Record<
        string,
        HostedDpcApkMeta
      >;
      for (const [k, v] of Object.entries(parsed)) {
        if (v && typeof v.ownerId === 'string' && /^[a-f0-9]{24}$/.test(v.publicId)) {
          apkMetaByOwner.set(k, v);
          apkOwnerByPublicId.set(v.publicId, k);
        }
      }
    }
  } catch {
    // Ignore corrupt cache file
  }
}

function persistApkMeta(): void {
  try {
    ensureDataDir();
    const obj: Record<string, HostedDpcApkMeta> = {};
    for (const [k, v] of apkMetaByOwner.entries()) obj[k] = v;
    fs.writeFileSync(HOSTED_APK_META_PATH, JSON.stringify(obj, null, 2), 'utf8');
  } catch {
    // Best-effort persistence
  }
}

function apkDiskPath(publicId: string): string {
  if (!/^[a-f0-9]{24}$/.test(publicId)) {
    throw new Error('Invalid APK identifier.');
  }
  return path.join(HOSTED_APK_DIR, `${publicId}.apk`);
}

export function getHostedDpcApkMeta(ownerId: string): HostedDpcApkMeta | null {
  loadApksOnce();
  const meta = apkMetaByOwner.get(ownerId);
  if (!meta) return null;
  if (!fs.existsSync(apkDiskPath(meta.publicId))) {
    apkMetaByOwner.delete(ownerId);
    apkOwnerByPublicId.delete(meta.publicId);
    persistApkMeta();
    return null;
  }
  return { ...meta };
}

export function saveHostedDpcApk(
  ownerId: string,
  apkBuffer: Buffer,
  options?: { originalName?: string; versionCode?: number; signatureChecksum?: string }
): HostedDpcApkMeta {
  loadApksOnce();
  if (!Buffer.isBuffer(apkBuffer) || apkBuffer.length < 1024) {
    throw new Error('Uploaded file is empty or too small to be a valid Android .apk.');
  }
  if (apkBuffer.length > 80 * 1024 * 1024) {
    throw new Error('APK file exceeds the 80 MB hosting limit.');
  }
  if (
    apkBuffer[0] !== 0x50 ||
    apkBuffer[1] !== 0x4b ||
    apkBuffer[2] !== 0x03 ||
    apkBuffer[3] !== 0x04
  ) {
    throw new Error('File must be a valid Android .apk package (ZIP archive).');
  }

  ensureDataDir();
  if (!fs.existsSync(HOSTED_APK_DIR)) {
    fs.mkdirSync(HOSTED_APK_DIR, { recursive: true });
  }

  const prev = apkMetaByOwner.get(ownerId);
  const publicId =
    prev && /^[a-f0-9]{24}$/.test(prev.publicId)
      ? prev.publicId
      : crypto.randomBytes(12).toString('hex');

  const packageChecksum = crypto.createHash('sha256').update(apkBuffer).digest('base64url');
  const rawSig = typeof options?.signatureChecksum === 'string' ? options.signatureChecksum.trim() : '';
  const cleanSig = rawSig.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const signatureChecksum = /^[A-Za-z0-9_-]{32,128}$/.test(cleanSig) ? cleanSig : '';
  const ver = Number(options?.versionCode);
  const versionCode = Number.isFinite(ver) && ver > 0 ? Math.min(2000000000, Math.round(ver)) : 0;
  const originalName =
    sanitizeText(options?.originalName || 'pwx-global-mdm-agent.apk', 120) ||
    'pwx-global-mdm-agent.apk';

  fs.writeFileSync(apkDiskPath(publicId), apkBuffer);

  const meta: HostedDpcApkMeta = {
    ownerId,
    publicId,
    sizeBytes: apkBuffer.length,
    packageChecksum,
    signatureChecksum,
    versionCode,
    originalName,
    uploadedAtIso: new Date().toISOString(),
  };
  apkMetaByOwner.set(ownerId, meta);
  apkOwnerByPublicId.set(publicId, ownerId);
  persistApkMeta();
  return { ...meta };
}

export function resolveHostedDpcApkFile(
  publicId: string
): { filePath: string; meta: HostedDpcApkMeta } | null {
  loadApksOnce();
  if (!/^[a-f0-9]{24}$/.test(publicId)) return null;
  const ownerId = apkOwnerByPublicId.get(publicId);
  if (!ownerId) return null;
  const meta = apkMetaByOwner.get(ownerId);
  if (!meta) return null;
  const filePath = apkDiskPath(publicId);
  if (!fs.existsSync(filePath)) return null;
  return { filePath, meta: { ...meta } };
}

export function deleteHostedDpcApk(ownerId: string): boolean {
  loadApksOnce();
  const meta = apkMetaByOwner.get(ownerId);
  if (!meta) return false;
  try {
    const filePath = apkDiskPath(meta.publicId);
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  } catch {
    // Ignore unlink failure
  }
  apkMetaByOwner.delete(ownerId);
  apkOwnerByPublicId.delete(meta.publicId);
  persistApkMeta();
  return true;
}

// ============================================================================
// Downloadable Android DPC Zip (Reads directly from /android-dpc/ single source)
// ============================================================================

function escapeKotlinString(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\$/g, '\\$')
    .replace(/\r?\n/g, ' ');
}

function collectFilesRecursively(baseDir: string, currentDir: string, out: Record<string, string>): void {
  const entries = fs.readdirSync(currentDir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name === 'build' || entry.name === '.gradle' || entry.name === '.idea') continue;
    const fullPath = path.resolve(currentDir, entry.name);
    if (!fullPath.startsWith(baseDir + path.sep)) continue;
    if (entry.isDirectory()) {
      collectFilesRecursively(baseDir, fullPath, out);
    } else if (entry.isFile()) {
      const rel = path.relative(baseDir, fullPath).replace(/\\/g, '/');
      out[rel] = fs.readFileSync(fullPath, 'utf8');
    }
  }
}

export function buildDirectDpcAgentZip(serverOrigin: string, checkinToken: string): Buffer {
  const cleanOrigin = serverOrigin.trim().replace(/\/+$/, '');
  if (!/^https?:\/\/[a-zA-Z0-9._:-]+$/i.test(cleanOrigin)) {
    throw new Error('Invalid server origin URL.');
  }
  const ktOrigin = escapeKotlinString(cleanOrigin);
  const ktToken = escapeKotlinString(checkinToken.trim());

  const dpcRoot = path.resolve(process.cwd(), 'android-dpc');
  const files: Record<string, string> = {};
  if (fs.existsSync(dpcRoot)) {
    collectFilesRecursively(dpcRoot, dpcRoot, files);
  }

  // Inject the user's server origin and check-in token only into the downloaded zip copy
  const configKey = 'app/src/main/java/com/pwxglobal/mdmagent/PwxConfig.kt';
  if (files[configKey]) {
    files[configKey] = files[configKey]
      .replace('const val DEFAULT_SERVER_URL = ""', `const val DEFAULT_SERVER_URL = "${ktOrigin}"`)
      .replace('const val DEFAULT_CHECKIN_TOKEN = ""', `const val DEFAULT_CHECKIN_TOKEN = "${ktToken}"`);
  }

  // Include GitHub Actions workflow inside the zip
  const wfPath = path.resolve(process.cwd(), '.github', 'workflows', 'build-android-dpc.yml');
  if (fs.existsSync(wfPath)) {
    files['.github/workflows/build-android-dpc.yml'] = fs.readFileSync(wfPath, 'utf8');
  }

  const zipEntries: Record<string, Buffer> = {};
  for (const [entryName, content] of Object.entries(files)) {
    zipEntries[entryName] = Buffer.from(content, 'utf8');
  }
  return createZipBuffer(zipEntries);
}

// ============================================================================
// Remote Support / Enforced Remote Control Relay (In-Memory Ephemeral Store)
// ============================================================================

export interface RemoteFrameRecord {
  imageBase64: string;
  width: number;
  height: number;
  accessibilityEnabled: boolean;
  captureSource?: 'media_projection' | 'enforced_accessibility';
  updatedAtMs: number;
  updatedAtIso: string;
}

export interface RemoteActionRecord {
  type: 'tap' | 'swipe' | 'back' | 'home' | 'recents' | 'stop';
  x?: number;
  y?: number;
  x2?: number;
  y2?: number;
  ts: number;
}

const remoteFrames = new Map<string, RemoteFrameRecord>();
const remoteActions = new Map<string, RemoteActionRecord[]>();
const REMOTE_ALLOWED_ACTIONS = new Set<RemoteActionRecord['type']>([
  'tap',
  'swipe',
  'back',
  'home',
  'recents',
  'stop',
]);

function remoteKey(ownerId: string, deviceId: string): string {
  return `${ownerId}::${deviceId}`;
}

export function sanitizeDeviceId(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().replace(/[^a-zA-Z0-9._:-]/g, '').slice(0, 96);
}

export function storeRemoteFrameAndPopActions(
  ownerId: string,
  body: Record<string, unknown>
): RemoteActionRecord[] {
  const deviceId = sanitizeDeviceId(body.deviceId);
  const imageBase64 = typeof body.imageBase64 === 'string' ? body.imageBase64.trim() : '';
  if (!deviceId || !imageBase64 || imageBase64.length > 400_000 || !/^[A-Za-z0-9+/=]+$/.test(imageBase64)) {
    throw new Error('Invalid remote frame payload.');
  }
  const key = remoteKey(ownerId, deviceId);
  const captureSource =
    body.captureSource === 'enforced_accessibility'
      ? 'enforced_accessibility'
      : 'media_projection';
  remoteFrames.set(key, {
    imageBase64,
    width: clampInt(body.width, 100, 1920, 540),
    height: clampInt(body.height, 100, 2400, 960),
    accessibilityEnabled: Boolean(body.accessibilityEnabled),
    captureSource,
    updatedAtMs: Date.now(),
    updatedAtIso: new Date().toISOString(),
  });
  const pending = remoteActions.get(key) || [];
  if (pending.length > 0) {
    remoteActions.delete(key);
  }
  return pending.slice(0, 20);
}

export function getActiveRemoteFrame(ownerId: string, deviceId: string): RemoteFrameRecord | null {
  const cleanId = sanitizeDeviceId(deviceId);
  if (!cleanId) return null;
  const frame = remoteFrames.get(remoteKey(ownerId, cleanId));
  if (!frame || Date.now() - frame.updatedAtMs > 15_000) {
    return null;
  }
  return frame;
}

export function enqueueRemoteAction(
  ownerId: string,
  deviceId: string,
  body: Record<string, unknown>
): number {
  const cleanId = sanitizeDeviceId(deviceId);
  const type = String(body.type || '').trim() as RemoteActionRecord['type'];
  if (!cleanId || !REMOTE_ALLOWED_ACTIONS.has(type)) {
    throw new Error('Unsupported remote action type.');
  }
  const norm = (v: unknown) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 0;
  };
  const action: RemoteActionRecord = { type, ts: Date.now() };
  if (type === 'tap') {
    action.x = norm(body.x);
    action.y = norm(body.y);
  } else if (type === 'swipe') {
    action.x = norm(body.x);
    action.y = norm(body.y);
    action.x2 = norm(body.x2);
    action.y2 = norm(body.y2);
  }
  const key = remoteKey(ownerId, cleanId);
  const existing = remoteActions.get(key) || [];
  existing.push(action);
  remoteActions.set(key, existing.slice(-20));
  if (type === 'stop') {
    remoteFrames.delete(key);
  }
  return existing.length;
}

// ============================================================================
// Silent Background Antivirus API (VirusTotal v3 / MalwareBazaar / Heuristic)
// ============================================================================

export type AvVerdict = 'clean' | 'suspicious' | 'malicious' | 'unknown';
export type AvProviderSource = 'koodous' | 'virustotal' | 'malwarebazaar' | 'local_heuristic';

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

const AV_REPORTS_PATH = path.join(DATA_DIR, 'direct-dpc-av-reports.json');
const avReportStore = new Map<string, AvDeviceReport>();
const avHashCache = new Map<string, { expiresAtMs: number; result: Omit<AvAppFinding, 'packageName' | 'appName' | 'versionName' | 'versionCode' | 'sha256' | 'installerPackage' | 'sizeBytes' | 'riskyPermissions' | 'scannedAtIso'> }>();
let avReportsLoaded = false;

function loadAvReportsOnce(): void {
  if (avReportsLoaded) return;
  avReportsLoaded = true;
  try {
    if (fs.existsSync(AV_REPORTS_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(AV_REPORTS_PATH, 'utf8')) as Record<string, AvDeviceReport>;
      for (const [k, v] of Object.entries(parsed)) {
        if (v && typeof v.ownerId === 'string' && typeof v.deviceId === 'string') {
          avReportStore.set(k, v);
        }
      }
    }
  } catch {
    // Ignore corrupt cache file
  }
}

function persistAvReports(): void {
  try {
    ensureDataDir();
    const obj: Record<string, AvDeviceReport> = {};
    for (const [k, v] of avReportStore.entries()) {
      obj[k] = v;
    }
    fs.writeFileSync(AV_REPORTS_PATH, JSON.stringify(obj, null, 2), 'utf8');
  } catch {
    // Best-effort persistence
  }
}

export function getAvProviderStatus(): {
  koodousConfigured: boolean;
  virusTotalConfigured: boolean;
  malwareBazaarConfigured: boolean;
  activeProvider: AvProviderSource;
} {
  const koodous = Boolean(process.env.KOODOUS_API_TOKEN?.trim());
  const vt = Boolean(process.env.VIRUSTOTAL_API_KEY?.trim());
  const mb = Boolean(process.env.ABUSECH_AUTH_KEY?.trim());
  return {
    koodousConfigured: koodous,
    virusTotalConfigured: vt,
    malwareBazaarConfigured: mb,
    activeProvider: koodous ? 'koodous' : vt ? 'virustotal' : mb ? 'malwarebazaar' : 'local_heuristic',
  };
}

const TRUSTED_INSTALLERS = new Set([
  'com.android.vending',
  'com.google.android.feedback',
  'com.samsung.android.app.spage',
  'com.sec.android.app.samsungapps',
  'com.amazon.venezia',
  'com.pwxglobal.mdmagent',
]);

async function lookupHashIntel(
  sha256: string,
  installerPackage: string,
  riskyPermissions: string[]
): Promise<{
  verdict: AvVerdict;
  source: AvProviderSource;
  maliciousCount: number;
  suspiciousCount: number;
  totalEngines: number;
  detail: string;
  reportUrl: string;
}> {
  const cached = avHashCache.get(sha256);
  if (cached && cached.expiresAtMs > Date.now()) {
    return cached.result;
  }

  const koodousToken = process.env.KOODOUS_API_TOKEN?.trim();
  if (koodousToken) {
    try {
      const kRes = await fetch(`https://developer.koodous.com/apks/${sha256}/`, {
        headers: {
          Authorization: `Token ${koodousToken}`,
          Accept: 'application/json',
        },
      });
      if (kRes.ok) {
        const kJson = (await kRes.json()) as {
          is_detected?: boolean;
          is_trusted?: boolean;
          is_corrupted?: boolean;
          rating?: number;
          tags?: unknown[];
        };
        const detected = Boolean(kJson.is_detected);
        const trusted = Boolean(kJson.is_trusted);
        const rating = Number.isFinite(Number(kJson.rating)) ? Number(kJson.rating) : 0;
        const tags = Array.isArray(kJson.tags)
          ? kJson.tags.map((t) => sanitizeText(t, 32)).filter(Boolean).slice(0, 6)
          : [];
        const tagNote = tags.length > 0 ? ` Tags: ${tags.join(', ')}.` : '';
        const verdict: AvVerdict =
          detected || rating <= -2
            ? 'malicious'
            : rating < 0
              ? 'suspicious'
              : 'clean';
        const result = {
          verdict,
          source: 'koodous' as const,
          maliciousCount: verdict === 'malicious' ? 1 : 0,
          suspiciousCount: verdict === 'suspicious' ? 1 : 0,
          totalEngines: 1,
          detail: trusted
            ? `Koodous: trusted APK (rating ${rating}).${tagNote}`
            : detected
              ? `Koodous: detected as malicious (rating ${rating}).${tagNote}`
              : rating < 0
                ? `Koodous: negative community rating (${rating}).${tagNote}`
                : `Koodous: clean (rating ${rating}).${tagNote}`,
          reportUrl: `https://koodous.com/apks/${sha256}`,
        };
        avHashCache.set(sha256, { expiresAtMs: Date.now() + 24 * 60 * 60 * 1000, result });
        return result;
      }
      if (kRes.status === 404) {
        const fallback = evaluateHeuristic(
          installerPackage,
          riskyPermissions,
          'koodous',
          'APK hash not yet indexed on Koodous.'
        );
        avHashCache.set(sha256, { expiresAtMs: Date.now() + 6 * 60 * 60 * 1000, result: fallback });
        return fallback;
      }
    } catch {
      // Fall through to VirusTotal / MalwareBazaar / heuristic
    }
  }

  const vtKey = process.env.VIRUSTOTAL_API_KEY?.trim();
  if (vtKey) {
    try {
      const vtRes = await fetch(`https://www.virustotal.com/api/v3/files/${sha256}`, {
        headers: { 'x-apikey': vtKey, Accept: 'application/json' },
      });
      if (vtRes.ok) {
        const vtJson = (await vtRes.json()) as {
          data?: {
            attributes?: {
              last_analysis_stats?: {
                malicious?: number;
                suspicious?: number;
                harmless?: number;
                undetected?: number;
              };
            };
          };
        };
        const stats = vtJson.data?.attributes?.last_analysis_stats || {};
        const mal = Number(stats.malicious || 0);
        const sus = Number(stats.suspicious || 0);
        const harm = Number(stats.harmless || 0);
        const undet = Number(stats.undetected || 0);
        const total = mal + sus + harm + undet;
        const verdict: AvVerdict =
          mal >= 2 ? 'malicious' : mal >= 1 || sus >= 2 ? 'suspicious' : 'clean';
        const result = {
          verdict,
          source: 'virustotal' as const,
          maliciousCount: mal,
          suspiciousCount: sus,
          totalEngines: total,
          detail:
            total > 0
              ? `VirusTotal: ${mal}/${total} malicious, ${sus} suspicious.`
              : 'VirusTotal: hash record found with no engine detections.',
          reportUrl: `https://www.virustotal.com/gui/file/${sha256}`,
        };
        avHashCache.set(sha256, { expiresAtMs: Date.now() + 24 * 60 * 60 * 1000, result });
        return result;
      }
      if (vtRes.status === 404) {
        const fallback = evaluateHeuristic(installerPackage, riskyPermissions, 'virustotal', 'Hash not yet indexed on VirusTotal.');
        return {
          ...fallback,
          reportUrl: `https://www.virustotal.com/gui/file/${sha256}`,
        };
      }
    } catch {
      // Fall through to MalwareBazaar or local heuristic
    }
  }

  const mbKey = process.env.ABUSECH_AUTH_KEY?.trim();
  if (mbKey) {
    try {
      const form = new URLSearchParams({ query: 'get_info', hash: sha256 });
      const mbRes = await fetch('https://mb-api.abuse.ch/api/v1/', {
        method: 'POST',
        headers: {
          'Auth-Key': mbKey,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: form.toString(),
      });
      if (mbRes.ok) {
        const mbJson = (await mbRes.json()) as {
          query_status?: string;
          data?: Array<{ signature?: string | null }>;
        };
        if (mbJson.query_status === 'ok' && Array.isArray(mbJson.data) && mbJson.data.length > 0) {
          const sig = sanitizeText(mbJson.data[0]?.signature || 'Known Malware', 80);
          const result = {
            verdict: 'malicious' as const,
            source: 'malwarebazaar' as const,
            maliciousCount: 1,
            suspiciousCount: 0,
            totalEngines: 1,
            detail: `MalwareBazaar match: ${sig}`,
            reportUrl: `https://bazaar.abuse.ch/sample/${sha256}/`,
          };
          avHashCache.set(sha256, { expiresAtMs: Date.now() + 24 * 60 * 60 * 1000, result });
          return result;
        }
        if (mbJson.query_status === 'hash_not_found') {
          const cleanRes = evaluateHeuristic(installerPackage, riskyPermissions, 'malwarebazaar', 'Not listed in MalwareBazaar.');
          avHashCache.set(sha256, { expiresAtMs: Date.now() + 6 * 60 * 60 * 1000, result: cleanRes });
          return cleanRes;
        }
      }
    } catch {
      // Fall through to local heuristic
    }
  }

  return evaluateHeuristic(
    installerPackage,
    riskyPermissions,
    'local_heuristic',
    'Heuristic check (configure VIRUSTOTAL_API_KEY on server for full engine lookup).'
  );
}

function evaluateHeuristic(
  installerPackage: string,
  riskyPermissions: string[],
  source: AvProviderSource,
  baseNote: string
): {
  verdict: AvVerdict;
  source: AvProviderSource;
  maliciousCount: number;
  suspiciousCount: number;
  totalEngines: number;
  detail: string;
  reportUrl: string;
} {
  const isSideloaded = !installerPackage || !TRUSTED_INSTALLERS.has(installerPackage);
  const permSet = new Set(riskyPermissions);
  const hasAccessibility = permSet.has('BIND_ACCESSIBILITY_SERVICE');
  const hasSms = permSet.has('READ_SMS') || permSet.has('RECEIVE_SMS') || permSet.has('SEND_SMS');
  const hasDropper = permSet.has('REQUEST_INSTALL_PACKAGES');
  const hasOverlay = permSet.has('SYSTEM_ALERT_WINDOW');

  if (isSideloaded && hasAccessibility && (hasSms || hasDropper || hasOverlay)) {
    return {
      verdict: 'suspicious',
      source,
      maliciousCount: 0,
      suspiciousCount: 1,
      totalEngines: 1,
      detail: `Sideloaded app combines Accessibility with ${riskyPermissions.join(', ')}. ${baseNote}`,
      reportUrl: '',
    };
  }
  if (isSideloaded && riskyPermissions.length >= 4) {
    return {
      verdict: 'suspicious',
      source,
      maliciousCount: 0,
      suspiciousCount: 1,
      totalEngines: 1,
      detail: `Sideloaded app requests ${riskyPermissions.length} high-risk permissions. ${baseNote}`,
      reportUrl: '',
    };
  }
  return {
    verdict: 'clean',
    source,
    maliciousCount: 0,
    suspiciousCount: 0,
    totalEngines: 1,
    detail: baseNote,
    reportUrl: '',
  };
}

export async function processAvScanSubmission(
  ownerId: string,
  body: Record<string, unknown>
): Promise<{
  report: AvDeviceReport;
  maliciousPackages: string[];
  provider: AvProviderSource;
}> {
  loadAvReportsOnce();
  const deviceId = sanitizeDeviceId(body.deviceId);
  if (!deviceId || deviceId.length < 3) {
    throw new Error('Valid deviceId is required.');
  }
  const deviceName = sanitizeText(body.deviceName, 80) || deviceId;
  const fullScan = Boolean(body.fullScan);
  const appsRaw = Array.isArray(body.apps) ? body.apps.slice(0, 80) : [];
  const now = new Date().toISOString();
  const status = getAvProviderStatus();

  const existing = avReportStore.get(remoteKey(ownerId, deviceId));
  const findingsMap = new Map<string, AvAppFinding>();
  if (!fullScan && existing) {
    for (const f of existing.findings) {
      findingsMap.set(f.packageName, f);
    }
  }

  let externalLookups = 0;
  for (const item of appsRaw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const packageName = sanitizePackageName(obj.packageName);
    const sha256 = typeof obj.sha256 === 'string' ? obj.sha256.trim().toLowerCase() : '';
    if (!packageName || !/^[a-f0-9]{64}$/.test(sha256)) continue;

    const appName = sanitizeText(obj.appName, 80) || packageName;
    const versionName = sanitizeText(obj.versionName, 40);
    const versionCode = clampInt(obj.versionCode, 0, 2000000000, 0);
    const installerPackage = sanitizePackageName(obj.installerPackage);
    const sizeBytes = clampInt(obj.sizeBytes, 0, 200 * 1024 * 1024, 0);
    const riskyPermissions = Array.isArray(obj.riskyPermissions)
      ? obj.riskyPermissions
          .map((p) => sanitizeText(p, 64))
          .filter(Boolean)
          .slice(0, 20)
      : [];

    // Cap live external lookups per request to stay responsive and respect API rate limits
    const hasExternalProvider =
      status.koodousConfigured || status.virusTotalConfigured || status.malwareBazaarConfigured;
    const batchCap = status.koodousConfigured ? 40 : 12;
    const allowExternal =
      hasExternalProvider && (avHashCache.has(sha256) || externalLookups < batchCap);
    if (allowExternal && !avHashCache.has(sha256)) {
      externalLookups += 1;
    }

    const intel = allowExternal
      ? await lookupHashIntel(sha256, installerPackage, riskyPermissions)
      : evaluateHeuristic(
          installerPackage,
          riskyPermissions,
          'local_heuristic',
          hasExternalProvider
            ? 'Queued for external hash check on next cycle.'
            : 'Heuristic check (configure KOODOUS_API_TOKEN or VIRUSTOTAL_API_KEY on server for threat lookup).'
        );

    findingsMap.set(packageName, {
      packageName,
      appName,
      versionName,
      versionCode,
      sha256,
      installerPackage,
      sizeBytes,
      riskyPermissions,
      ...intel,
      scannedAtIso: now,
    });
  }

  const findings = Array.from(findingsMap.values()).sort((a, b) => {
    const rank = (v: AvVerdict) => (v === 'malicious' ? 0 : v === 'suspicious' ? 1 : v === 'unknown' ? 2 : 3);
    return rank(a.verdict) - rank(b.verdict) || a.appName.localeCompare(b.appName);
  });

  const maliciousPackages = findings.filter((f) => f.verdict === 'malicious').map((f) => f.packageName);
  const report: AvDeviceReport = {
    ownerId,
    deviceId,
    deviceName,
    lastScanAtIso: now,
    provider: status.activeProvider,
    scannedCount: findings.length,
    maliciousCount: maliciousPackages.length,
    suspiciousCount: findings.filter((f) => f.verdict === 'suspicious').length,
    cleanCount: findings.filter((f) => f.verdict === 'clean').length,
    findings: findings.slice(0, 120),
  };

  avReportStore.set(remoteKey(ownerId, deviceId), report);
  persistAvReports();
  return { report, maliciousPackages, provider: status.activeProvider };
}

export function listAvReports(ownerId: string): AvDeviceReport[] {
  loadAvReportsOnce();
  const rows: AvDeviceReport[] = [];
  for (const r of avReportStore.values()) {
    if (r.ownerId === ownerId) rows.push(r);
  }
  return rows.sort((a, b) => b.lastScanAtIso.localeCompare(a.lastScanAtIso));
}

export function deleteAvReport(ownerId: string, deviceId: string): boolean {
  loadAvReportsOnce();
  const cleanId = sanitizeDeviceId(deviceId);
  if (!cleanId) return false;
  const deleted = avReportStore.delete(remoteKey(ownerId, cleanId));
  if (deleted) persistAvReports();
  return deleted;
}

