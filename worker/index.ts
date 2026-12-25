/**
 * PWX Global MDM — 100% Self-Hosted Cloudflare Worker Backend
 *
 * Serves both the built React SPA (via `env.ASSETS`) and all `/api/mdm/*`,
 * `/api/windows-mdm/*`, and `/api/apple-mdm/*` routes directly inside the
 * owner's own Cloudflare Workers account — no external Express server required.
 *
 * Required Cloudflare Binding:
 *   - KV Namespace named `MDM_KV` (Workers & Pages -> Settings -> Bindings)
 *
 * Optional Environment Variable / Secret:
 *   - `FIREBASE_PROJECT_ID` (defaults to firebase-applet-config.json projectId)
 *   - `MDM_CHECKIN_SECRET` (optional >=16 char HMAC secret; auto-generated & saved in KV if omitted)
 */

import {
  ALLOWED_LINUX_COMMANDS,
  buildLinuxAgentBundle,
  buildLinuxBinInstaller,
  defaultLinuxMdmPolicy,
  LINUX_AGENT_VERSION,
  LINUX_AGENT_VERSION_CODE,
  sanitizeLinuxCommandPayload,
  sanitizeLinuxDeviceId,
  sanitizeLinuxDeviceRecord,
  sanitizeLinuxMdmPolicy,
  sanitizeLinuxRemoteAction,
  sanitizeLinuxRemoteFrame,
  sanitizeLinuxText,
  sanitizeLinuxWebRtcSignalBatch,
  type LinuxCommand,
  type LinuxCommandType,
  type LinuxDeviceRecord,
  type LinuxMdmPolicy,
  type LinuxRemoteAction,
  type LinuxRemoteFrame,
  type LinuxWebRtcSignal,
} from '../shared/linuxMdmShared';

interface KVNamespaceLike {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
  delete(key: string): Promise<void>;
}

interface AssetsBindingLike {
  fetch(request: Request): Promise<Response>;
}

export interface Env {
  ASSETS: AssetsBindingLike;
  MDM_KV?: KVNamespaceLike;
  FIREBASE_PROJECT_ID?: string;
  MDM_CHECKIN_SECRET?: string;
  GITHUB_TOKEN?: string;
  AURORA_EMAIL?: string;
  AURORA_AAS_TOKEN?: string;
  KOODOUS_API_TOKEN?: string;
  VIRUSTOTAL_API_KEY?: string;
  ABUSECH_AUTH_KEY?: string;
}

type DirectDpcCommandType =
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

interface DirectDpcPolicy {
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
  agentLogoUrl: string;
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

interface DirectDpcScriptAction {
  action: string;
  params?: Record<string, unknown>;
}

interface DirectDpcScript {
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

interface DirectDpcScriptLogStep {
  index: number;
  action: string;
  status: 'ok' | 'error';
  message: string;
}

interface DirectDpcScriptLog {
  id: string;
  ownerId: string;
  deviceId: string;
  scriptId: string;
  scriptName: string;
  ok: boolean;
  steps: DirectDpcScriptLogStep[];
  reportedAtIso: string;
}

interface DirectDpcCommand {
  id: string;
  ownerId: string;
  deviceId: string;
  type: DirectDpcCommandType;
  payload?: Record<string, unknown>;
  status: 'queued' | 'delivered';
  createdAtIso: string;
  deliveredAtIso?: string;
}

interface MdmCheckinRecord {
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

interface StoredApkInfo {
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

const DEFAULT_FIREBASE_PROJECT_ID = 'gen-lang-client-0736138001';
const FIREBASE_JWKS_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

const ALLOWED_DIRECT_DPC_COMMANDS = new Set<DirectDpcCommandType>([
  'LOCK',
  'REBOOT',
  'WIPE',
  'REFRESH_POLICY',
  'SET_WALLPAPER',
  'INSTALL_APKS',
  'INSTALL_PLAY_APPS',
  'UPDATE_ALL_PLAY_APPS',
  'HIDE_PLAY_STORE',
  'SHOW_PLAY_STORE',
  'ENABLE_SYSTEM_APP',
  'CLEAR_APP_DATA',
  'BUGREPORT',
  'RUN_SCRIPT',
  'UPDATE_AGENT',
  'REQUEST_REMOTE_SUPPORT',
  'START_REMOTE_CONTROL',
  'STOP_REMOTE_SUPPORT',
  'SCAN_ANTIVIRUS',
]);

const ALLOWED_DPM_SCRIPT_ACTIONS = new Set<string>([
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

const VALID_PLATFORMS = new Set<MdmCheckinRecord['platform']>([
  'Android',
  'iOS',
  'macOS',
  'Windows',
  'Linux',
]);

let jwksCache: { keys: JsonWebKey[]; expiresAtMs: number } | null = null;

// ============================================================================
// Encoding & Crypto Helpers (Pure Web Standards — Cloudflare Workers Native)
// ============================================================================

function bytesToBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(input: string): Uint8Array {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  const bin = atob(padded + '='.repeat(padLen));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

function textToBytes(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

function bytesToText(bytes: Uint8Array): string {
  return new TextDecoder().decode(bytes);
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

async function fetchFirebaseJwks(): Promise<JsonWebKey[]> {
  if (jwksCache && jwksCache.expiresAtMs > Date.now()) {
    return jwksCache.keys;
  }
  const res = await fetch(FIREBASE_JWKS_URL);
  if (!res.ok) {
    throw new Error('Unable to fetch Firebase public signing keys.');
  }
  const body = (await res.json()) as { keys?: JsonWebKey[] };
  if (!Array.isArray(body.keys) || body.keys.length === 0) {
    throw new Error('Firebase JWKS response did not contain signing keys.');
  }
  const cacheControl = res.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const ttlMs = maxAgeMatch ? Math.max(60, Math.min(3600, Number(maxAgeMatch[1]))) * 1000 : 1800_000;
  jwksCache = { keys: body.keys, expiresAtMs: Date.now() + ttlMs };
  return body.keys;
}

async function verifyFirebaseIdToken(
  idToken: string,
  expectedProjectId: string
): Promise<{ uid: string; email?: string }> {
  const parts = idToken.trim().split('.');
  if (parts.length !== 3) throw new Error('Malformed Firebase ID token.');
  const [headerB64, payloadB64, sigB64] = parts;
  const header = JSON.parse(bytesToText(base64UrlToBytes(headerB64))) as {
    alg?: string;
    kid?: string;
  };
  const payload = JSON.parse(bytesToText(base64UrlToBytes(payloadB64))) as {
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    email?: string;
  };
  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Unsupported Firebase token signing algorithm.');
  }
  const nowSec = Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    throw new Error('Firebase session expired. Refresh or sign in again.');
  }
  if (payload.aud !== expectedProjectId) {
    throw new Error('Firebase token audience mismatch.');
  }
  if (payload.iss !== `https://securetoken.google.com/${expectedProjectId}`) {
    throw new Error('Firebase token issuer mismatch.');
  }
  if (!payload.sub || !/^[a-zA-Z0-9_-]{1,128}$/.test(payload.sub)) {
    throw new Error('Invalid Firebase subject.');
  }

  const keys = await fetchFirebaseJwks();
  const jwk = keys.find((k) => (k as { kid?: string }).kid === header.kid);
  if (!jwk) {
    throw new Error('Unknown Firebase signing key.');
  }
  const cryptoKey = await crypto.subtle.importKey(
    'jwk',
    jwk,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify']
  );
  const valid = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    cryptoKey,
    toArrayBuffer(base64UrlToBytes(sigB64)),
    toArrayBuffer(textToBytes(`${headerB64}.${payloadB64}`))
  );
  if (!valid) {
    throw new Error('Invalid Firebase ID token signature.');
  }
  return { uid: payload.sub, email: payload.email };
}

async function getCheckinHmacKey(env: Env): Promise<CryptoKey> {
  const fromEnv = env.MDM_CHECKIN_SECRET?.trim();
  let rawKeyBytes: Uint8Array;
  if (fromEnv && fromEnv.length >= 16) {
    const digest = await crypto.subtle.digest('SHA-256', toArrayBuffer(textToBytes(fromEnv)));
    rawKeyBytes = new Uint8Array(digest);
  } else {
    const kv = requireKv(env);
    const saved = await kv.get('__sys:checkin_secret');
    if (saved && /^[A-Za-z0-9_-]{40,64}$/.test(saved)) {
      rawKeyBytes = base64UrlToBytes(saved);
    } else {
      const generated = new Uint8Array(new ArrayBuffer(32));
      crypto.getRandomValues(generated);
      rawKeyBytes = generated;
      await kv.put('__sys:checkin_secret', bytesToBase64Url(rawKeyBytes));
    }
  }
  return crypto.subtle.importKey(
    'raw',
    toArrayBuffer(rawKeyBytes),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  );
}

async function mintMdmCheckinToken(env: Env, ownerId: string): Promise<string> {
  const cleanOwner = ownerId.trim();
  if (!cleanOwner || cleanOwner.length > 128) {
    throw new Error('Invalid ownerId for check-in token.');
  }
  const encodedOwner = bytesToBase64Url(textToBytes(cleanOwner));
  const key = await getCheckinHmacKey(env);
  const sigBuf = await crypto.subtle.sign(
    'HMAC',
    key,
    toArrayBuffer(textToBytes(`mdm-checkin:${encodedOwner}`))
  );
  return `${encodedOwner}.${bytesToBase64Url(new Uint8Array(sigBuf))}`;
}

async function verifyMdmCheckinToken(env: Env, token: string): Promise<string | null> {
  const parts = token.trim().split('.');
  if (parts.length !== 2) return null;
  const [encodedOwner, providedSig] = parts;
  if (!encodedOwner || !providedSig) return null;
  try {
    const key = await getCheckinHmacKey(env);
    const ok = await crypto.subtle.verify(
      'HMAC',
      key,
      toArrayBuffer(base64UrlToBytes(providedSig)),
      toArrayBuffer(textToBytes(`mdm-checkin:${encodedOwner}`))
    );
    if (!ok) return null;
    const ownerId = bytesToText(base64UrlToBytes(encodedOwner)).trim();
    return ownerId || null;
  } catch {
    return null;
  }
}

// ============================================================================
// HTTP & KV Helpers
// ============================================================================

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

function extractBearer(req: Request): string {
  const auth = req.headers.get('authorization') || '';
  if (!auth.startsWith('Bearer ')) return '';
  return auth.slice('Bearer '.length).trim();
}

function requireKv(env: Env): KVNamespaceLike {
  if (!env.MDM_KV) {
    throw new Error(
      'KV_NOT_BOUND: Bind a free Cloudflare KV namespace named MDM_KV in Workers & Pages → Settings → Bindings, then redeploy.'
    );
  }
  return env.MDM_KV;
}

async function readJsonBody<T = Record<string, unknown>>(req: Request): Promise<T> {
  try {
    return (await req.json()) as T;
  } catch {
    return {} as T;
  }
}

async function kvReadJson<T>(kv: KVNamespaceLike, key: string, fallback: T): Promise<T> {
  const raw = await kv.get(key);
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

async function requireFirebaseUser(req: Request, env: Env): Promise<{ uid: string; email?: string }> {
  const token = extractBearer(req);
  if (!token) throw new Error('AUTH: Missing Firebase authentication token.');
  const projectId = (env.FIREBASE_PROJECT_ID || DEFAULT_FIREBASE_PROJECT_ID).trim();
  try {
    return await verifyFirebaseIdToken(token, projectId);
  } catch (err) {
    throw new Error(`AUTH: ${err instanceof Error ? err.message : 'Invalid Firebase session.'}`);
  }
}

function errorResponse(err: unknown, defaultStatus = 400): Response {
  const msg = err instanceof Error ? err.message : 'Request failed.';
  if (msg.startsWith('KV_NOT_BOUND:')) {
    return jsonResponse({ error: msg.replace('KV_NOT_BOUND: ', '') }, 503);
  }
  if (msg.startsWith('AUTH:')) {
    return jsonResponse({ error: msg.replace('AUTH: ', '') }, 401);
  }
  return jsonResponse({ error: msg }, defaultStatus);
}

// ============================================================================
// Validation & Defaults (Parity with server/directDpc.ts & server/mdmApi.ts)
// ============================================================================

function safeText(input: unknown, fallback: string, maxLen: number): string {
  if (typeof input !== 'string') return fallback;
  const cleaned = input.replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
  return (cleaned || fallback).slice(0, maxLen);
}

function sanitizeText(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, maxLen);
}

function sanitizeHttpsUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' ? parsed.toString().slice(0, 500) : '';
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

function clampInt(raw: unknown, min: number, max: number, fallback: number): number {
  const n = Number(raw);
  return Number.isFinite(n) ? Math.max(min, Math.min(max, Math.round(n))) : fallback;
}

function defaultDirectDpcPolicy(ownerId: string): DirectDpcPolicy {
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
    agentLogoUrl: '',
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

function sanitizePolicy(ownerId: string, input: Record<string, unknown>): DirectDpcPolicy {
  const rawQuality = String(input.passwordQuality || 'NUMERIC_COMPLEX') as DirectDpcPolicy['passwordQuality'];
  const rawLoc = String(input.locationMode || 'LOCATION_MODE_UNSPECIFIED') as DirectDpcPolicy['locationMode'];
  const rawPerm = String(input.permissionPolicy || 'PERMISSION_POLICY_PROMPT') as DirectDpcPolicy['permissionPolicy'];
  const rawUpdate = String(input.systemUpdateType || 'SYSTEM_UPDATE_TYPE_UNSPECIFIED') as DirectDpcPolicy['systemUpdateType'];
  const apkUrlsRaw = Array.isArray(input.silentInstallApkUrls) ? input.silentInstallApkUrls : [];

  return {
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
    agentLogoUrl: sanitizeHttpsUrl(input.agentLogoUrl),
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
    silentInstallApkUrls: apkUrlsRaw.map((u) => sanitizeHttpsUrl(u)).filter(Boolean).slice(0, 30),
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
}

function validateScriptActions(raw: unknown): DirectDpcScriptAction[] {
  if (!Array.isArray(raw)) throw new Error('Script actions must be a JSON array.');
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
    let params: Record<string, unknown> = {};
    if (obj.params !== undefined) {
      if (!obj.params || typeof obj.params !== 'object' || Array.isArray(obj.params)) {
        throw new Error(`Action #${i + 1} params must be an object.`);
      }
      const serialized = JSON.stringify(obj.params);
      if (serialized.length > 8192) throw new Error(`Action #${i + 1} params exceed 8 KB limit.`);
      params = JSON.parse(serialized) as Record<string, unknown>;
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

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function buildAppleMobileConfigXml(opts: Record<string, unknown>): string {
  const org = safeText(opts.organization, 'PWX Global', 80);
  const displayName = safeText(opts.displayName, 'PWX Global MDM Baseline', 80);
  const rawPrefix = safeText(opts.identifierPrefix, 'com.pwxglobal.mdm', 64)
    .toLowerCase()
    .replace(/[^a-z0-9.-]/g, '');
  const prefix = rawPrefix || 'com.pwxglobal.mdm';
  const payloads: string[] = [];

  if (opts.requirePasscode !== false) {
    const minLen = Math.max(4, Math.min(16, Math.round(Number(opts.minPasscodeLength || 6))));
    const maxIdle = Math.max(1, Math.min(60, Math.round(Number(opts.maxInactivityMinutes || 5))));
    payloads.push(`    <dict>
      <key>PayloadType</key><string>com.apple.mobiledevice.passwordpolicy</string>
      <key>PayloadVersion</key><integer>1</integer>
      <key>PayloadIdentifier</key><string>${escapeXml(prefix)}.passcode</string>
      <key>PayloadUUID</key><string>${crypto.randomUUID().toUpperCase()}</string>
      <key>PayloadDisplayName</key><string>Passcode Policy</string>
      <key>forcePIN</key><true/>
      <key>allowSimple</key><false/>
      <key>minLength</key><integer>${minLen}</integer>
      <key>maxInactivity</key><integer>${maxIdle}</integer>
      <key>maxFailedAttempts</key><integer>10</integer>
    </dict>`);
  }

  payloads.push(`    <dict>
      <key>PayloadType</key><string>com.apple.applicationaccess</string>
      <key>PayloadVersion</key><integer>1</integer>
      <key>PayloadIdentifier</key><string>${escapeXml(prefix)}.restrictions</string>
      <key>PayloadUUID</key><string>${crypto.randomUUID().toUpperCase()}</string>
      <key>PayloadDisplayName</key><string>Device Restrictions</string>
      <key>allowCamera</key>${opts.disableCamera ? '<false/>' : '<true/>'}
      <key>allowAppInstallation</key>${opts.disableAppInstall ? '<false/>' : '<true/>'}
      <key>forceEncryptedBackup</key>${opts.requireEncryptedBackup !== false ? '<true/>' : '<false/>'}
      <key>allowUntrustedTLSPrompt</key><false/>
    </dict>`);

  const ssid = safeText(opts.wifiSsid, '', 64);
  if (ssid) {
    const wifiPass = safeText(opts.wifiPassword, '', 64);
    payloads.push(`    <dict>
      <key>PayloadType</key><string>com.apple.wifi.managed</string>
      <key>PayloadVersion</key><integer>1</integer>
      <key>PayloadIdentifier</key><string>${escapeXml(prefix)}.wifi</string>
      <key>PayloadUUID</key><string>${crypto.randomUUID().toUpperCase()}</string>
      <key>PayloadDisplayName</key><string>Managed Wi-Fi (${escapeXml(ssid)})</string>
      <key>SSID_STR</key><string>${escapeXml(ssid)}</string>
      <key>AutoJoin</key><true/>
      <key>EncryptionType</key><string>${wifiPass ? 'WPA2' : 'None'}</string>${
        wifiPass ? `\n      <key>Password</key><string>${escapeXml(wifiPass)}</string>` : ''
      }
    </dict>`);
  }

  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>PayloadContent</key><array>
${payloads.join('\n')}
  </array>
  <key>PayloadDisplayName</key><string>${escapeXml(displayName)}</string>
  <key>PayloadIdentifier</key><string>${escapeXml(prefix)}.root</string>
  <key>PayloadOrganization</key><string>${escapeXml(org)}</string>
  <key>PayloadRemovalDisallowed</key><false/>
  <key>PayloadType</key><string>Configuration</string>
  <key>PayloadUUID</key><string>${crypto.randomUUID().toUpperCase()}</string>
  <key>PayloadVersion</key><integer>1</integer>
</dict>
</plist>
`;
}

function buildWindowsScript(opts: {
  serverOrigin: string;
  checkinToken: string;
  enforceScreenLock: boolean;
  screenLockMinutes: number;
}): string {
  const origin = opts.serverOrigin.trim().replace(/\/+$/, '');
  const checkinUrl = `${origin}/api/mdm/checkin`;
  const lockSeconds = Math.max(60, Math.min(3600, Math.round((opts.screenLockMinutes || 10) * 60)));
  const esc = (v: string) => v.replace(/'/g, "''");
  return `# PWX Global MDM — Windows Enrollment & Check-In Script (Self-Hosted Cloudflare Workers)
$ErrorActionPreference = 'Stop'
$CheckinUrl = '${esc(checkinUrl)}'
$CheckinToken = '${esc(opts.checkinToken)}'
${opts.enforceScreenLock ? `Set-ItemProperty -Path 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Policies\\System' -Name 'InactivityTimeoutSecs' -Value ${lockSeconds} -Type DWord -Force` : ''}
$os = Get-CimInstance Win32_OperatingSystem
$cs = Get-CimInstance Win32_ComputerSystem
$bios = Get-CimInstance Win32_BIOS
$bitlockerEncrypted = $false
try { $vol = Get-BitLockerVolume -MountPoint 'C:' -ErrorAction Stop; $bitlockerEncrypted = ($vol.ProtectionStatus -eq 'On') } catch {}
$batteryPct = $null
try { $bat = Get-CimInstance Win32_Battery -ErrorAction Stop | Select-Object -First 1; if ($bat) { $batteryPct = [int]$bat.EstimatedChargeRemaining } } catch {}
$payload = @{
  deviceId = $bios.SerialNumber
  deviceName = $env:COMPUTERNAME
  platform = 'Windows'
  osVersion = "$($os.Caption) ($($os.Version))"
  serialNumber = $bios.SerialNumber
  model = "$($cs.Manufacturer) $($cs.Model)".Trim()
  diskEncrypted = $bitlockerEncrypted
  passcodeCompliant = $true
  batteryPct = $batteryPct
} | ConvertTo-Json -Depth 3
$headers = @{ 'Authorization' = "Bearer $CheckinToken"; 'Content-Type' = 'application/json' }
$response = Invoke-RestMethod -Uri $CheckinUrl -Method Post -Headers $headers -Body $payload
Write-Host "PWX Global check-in succeeded for $($response.record.deviceName)" -ForegroundColor Green
`;
}

// ============================================================================
// KV Keys & Data Operations
// ============================================================================

const kPolicy = (ownerId: string) => `dpc:policy:${ownerId}`;
const kCommands = (ownerId: string) => `dpc:commands:${ownerId}`;
const kScripts = (ownerId: string) => `dpc:scripts:${ownerId}`;
const kScriptLogs = (ownerId: string) => `dpc:script-logs:${ownerId}`;
const kAuroraConfig = (ownerId: string) => `dpc:aurora:${ownerId}`;
const kDevices = (ownerId: string) => `mdm:devices:${ownerId}`;
const kApkMeta = (ownerId: string) => `dpc:apk:${ownerId}`;
const kWallpaperOwner = (ownerId: string) => `dpc:wallpaper:owner:${ownerId}`;
const kWallpaperFile = (publicId: string) => `dpc:wallpaper:file:${publicId}`;
const kAppLogoOwner = (ownerId: string) => `dpc:applogo:owner:${ownerId}`;
const kAppLogoFile = (publicId: string) => `dpc:applogo:file:${publicId}`;
const kRemoteFrame = (ownerId: string, deviceId: string) => `dpc:remote:frame:${ownerId}:${deviceId}`;
const kRemoteActions = (ownerId: string, deviceId: string) => `dpc:remote:actions:${ownerId}:${deviceId}`;
const kAvReports = (ownerId: string) => `dpc:av:reports:${ownerId}`;
const kAvHashCache = (sha256: string) => `dpc:av:hash:${sha256}`;
const kLinuxPolicy = (ownerId: string) => `linux:policy:${ownerId}`;
const kLinuxDevices = (ownerId: string) => `linux:devices:${ownerId}`;
const kLinuxCommands = (ownerId: string) => `linux:commands:${ownerId}`;
const kLinuxRemoteFrame = (ownerId: string, deviceId: string) => `linux:remote:frame:${ownerId}:${deviceId}`;
const kLinuxRemoteActions = (ownerId: string, deviceId: string) => `linux:remote:actions:${ownerId}:${deviceId}`;
const kLinuxWebRtcSignals = (ownerId: string, deviceId: string, role: 'admin' | 'agent') =>
  `linux:webrtc:${ownerId}:${deviceId}:${role}`;

function detectImageMimeType(bytes: Uint8Array): 'image/png' | 'image/jpeg' | 'image/webp' | null {
  if (bytes.length < 12) return null;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'image/png';
  }
  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  // WebP: RIFF....WEBP
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }
  return null;
}

async function getPolicy(kv: KVNamespaceLike, ownerId: string): Promise<DirectDpcPolicy> {
  const stored = await kvReadJson<Partial<DirectDpcPolicy> | null>(kv, kPolicy(ownerId), null);
  if (!stored) return defaultDirectDpcPolicy(ownerId);
  return { ...defaultDirectDpcPolicy(ownerId), ...stored, ownerId };
}

async function recordCheckin(
  kv: KVNamespaceLike,
  ownerId: string,
  body: Record<string, unknown>,
  requestIp: string
): Promise<MdmCheckinRecord> {
  const rawDeviceId = safeText(body.deviceId || body.serialNumber, '', 96);
  const deviceId = rawDeviceId.replace(/[^a-zA-Z0-9._:-]/g, '');
  if (!deviceId || deviceId.length < 3) {
    throw new Error('deviceId (or serialNumber) must be at least 3 alphanumeric characters.');
  }
  const rawPlatform = safeText(body.platform, 'Windows', 24) as MdmCheckinRecord['platform'];
  const platform = VALID_PLATFORMS.has(rawPlatform) ? rawPlatform : 'Windows';
  const rawBattery = body.batteryPct;
  const batteryPct =
    typeof rawBattery === 'number' && Number.isFinite(rawBattery)
      ? Math.max(0, Math.min(100, Math.round(rawBattery)))
      : null;
  const rawAgentVer = Number(body.agentVersionCode);
  const agentVersionCode =
    Number.isFinite(rawAgentVer) && rawAgentVer > 0
      ? Math.min(2000000000, Math.round(rawAgentVer))
      : null;
  const lastUpdateStatus = safeText(body.lastUpdateStatus, '', 220);

  const record: MdmCheckinRecord = {
    deviceId,
    ownerId,
    deviceName: safeText(body.deviceName, deviceId, 80),
    platform,
    osVersion: safeText(body.osVersion, 'Unknown', 48),
    serialNumber: safeText(body.serialNumber, deviceId, 48),
    model: safeText(body.model, platform, 80),
    diskEncrypted: Boolean(body.diskEncrypted),
    passcodeCompliant: body.passcodeCompliant !== false,
    batteryPct,
    ipAddress: safeText(body.ipAddress || requestIp, '—', 45),
    lastCheckInIso: new Date().toISOString(),
    ...(agentVersionCode !== null ? { agentVersionCode } : {}),
    ...(lastUpdateStatus ? { lastUpdateStatus } : {}),
    ...(typeof body.accessibilityEnabled === 'boolean' ? { accessibilityEnabled: body.accessibilityEnabled } : {}),
    ...(typeof body.remoteSessionActive === 'boolean' ? { remoteSessionActive: body.remoteSessionActive } : {}),
  };

  const map = await kvReadJson<Record<string, MdmCheckinRecord>>(kv, kDevices(ownerId), {});
  map[deviceId] = record;
  await kv.put(kDevices(ownerId), JSON.stringify(map));
  return record;
}

async function listDevices(kv: KVNamespaceLike, ownerId: string): Promise<MdmCheckinRecord[]> {
  const map = await kvReadJson<Record<string, MdmCheckinRecord>>(kv, kDevices(ownerId), {});
  return Object.values(map).sort((a, b) => b.lastCheckInIso.localeCompare(a.lastCheckInIso));
}

async function enqueueCommand(
  kv: KVNamespaceLike,
  ownerId: string,
  deviceIdRaw: string,
  type: DirectDpcCommandType,
  payload?: Record<string, unknown>
): Promise<DirectDpcCommand> {
  const deviceId = deviceIdRaw.trim().replace(/[^a-zA-Z0-9._:-]/g, '').slice(0, 96);
  if (!deviceId || deviceId.length < 3) throw new Error('Valid deviceId is required.');
  if (!ALLOWED_DIRECT_DPC_COMMANDS.has(type)) throw new Error('Unsupported DPC command type.');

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

  const command: DirectDpcCommand = {
    id: crypto.randomUUID(),
    ownerId,
    deviceId,
    type,
    ...(cleanPayload ? { payload: cleanPayload } : {}),
    status: 'queued',
    createdAtIso: new Date().toISOString(),
  };

  const list = await kvReadJson<DirectDpcCommand[]>(kv, kCommands(ownerId), []);
  list.push(command);
  await kv.put(kCommands(ownerId), JSON.stringify(list.slice(-300)));
  return command;
}

async function popCommands(
  kv: KVNamespaceLike,
  ownerId: string,
  deviceId: string
): Promise<DirectDpcCommand[]> {
  const list = await kvReadJson<DirectDpcCommand[]>(kv, kCommands(ownerId), []);
  const now = new Date().toISOString();
  const popped: DirectDpcCommand[] = [];
  let changed = false;
  for (const cmd of list) {
    if (cmd.ownerId === ownerId && cmd.deviceId === deviceId && cmd.status === 'queued') {
      cmd.status = 'delivered';
      cmd.deliveredAtIso = now;
      popped.push({ ...cmd });
      changed = true;
    }
  }
  if (changed) {
    await kv.put(kCommands(ownerId), JSON.stringify(list.slice(-300)));
  }
  return popped;
}

// ============================================================================
// Worker Router
// ============================================================================

async function handleApi(request: Request, env: Env, url: URL): Promise<Response> {
  const path = url.pathname.replace(/\/+$/, '');
  const method = request.method.toUpperCase();
  const origin = url.origin;
  const reqIp = request.headers.get('cf-connecting-ip') || '—';

  try {
    // Health / status check
    if (path === '/api/mdm/health' && method === 'GET') {
      return jsonResponse({ ok: true, runtime: 'cloudflare-worker', kvBound: Boolean(env.MDM_KV) });
    }

    // ---- Universal Check-In ----
    if (path === '/api/mdm/checkin/token' && method === 'GET') {
      const { uid } = await requireFirebaseUser(request, env);
      const token = await mintMdmCheckinToken(env, uid);
      return jsonResponse({ token, checkinUrl: `${origin}/api/mdm/checkin` });
    }

    if (path === '/api/mdm/checkin/devices' && method === 'GET') {
      const { uid } = await requireFirebaseUser(request, env);
      const kv = requireKv(env);
      return jsonResponse({ devices: await listDevices(kv, uid) });
    }

    if (path === '/api/mdm/checkin' && method === 'POST') {
      const token = extractBearer(request);
      if (!token) return jsonResponse({ error: 'Missing check-in Bearer token.' }, 401);
      const ownerId = await verifyMdmCheckinToken(env, token);
      if (!ownerId) return jsonResponse({ error: 'Invalid check-in token.' }, 403);
      const kv = requireKv(env);
      const body = await readJsonBody<Record<string, unknown>>(request);
      const record = await recordCheckin(kv, ownerId, body, reqIp);
      return jsonResponse({ ok: true, record });
    }

    // ---- Windows PowerShell Script ----
    if (path === '/api/windows-mdm/script' && method === 'POST') {
      const { uid } = await requireFirebaseUser(request, env);
      const body = await readJsonBody<{
        enforceScreenLock?: unknown;
        screenLockMinutes?: unknown;
      }>(request);
      const checkinToken = await mintMdmCheckinToken(env, uid);
      const script = buildWindowsScript({
        serverOrigin: origin,
        checkinToken,
        enforceScreenLock: body.enforceScreenLock !== false,
        screenLockMinutes: Number(body.screenLockMinutes || 10),
      });
      return new Response(script, {
        status: 200,
        headers: {
          'Content-Type': 'text/plain; charset=utf-8',
          'Content-Disposition': 'attachment; filename="pwx-global-enroll.ps1"',
          'Cache-Control': 'no-store',
        },
      });
    }

    // ---- Apple .mobileconfig Profile ----
    if (path === '/api/apple-mdm/profile' && method === 'POST') {
      await requireFirebaseUser(request, env);
      const body = await readJsonBody<Record<string, unknown>>(request);
      const xml = buildAppleMobileConfigXml(body);
      return new Response(xml, {
        status: 200,
        headers: {
          'Content-Type': 'application/x-apple-aspen-config; charset=utf-8',
          'Content-Disposition': 'attachment; filename="pwx-global-mdm.mobileconfig"',
          'Cache-Control': 'no-store',
        },
      });
    }

    // ---- Linux, KDE Plasma 6 & Bazzite MDM ----
    if (path === '/api/linux-mdm/policy' && method === 'GET') {
      const { uid } = await requireFirebaseUser(request, env);
      const kv = requireKv(env);
      const stored = await kvReadJson<LinuxMdmPolicy | null>(kv, kLinuxPolicy(uid), null);
      return jsonResponse({ policy: stored || defaultLinuxMdmPolicy(uid) });
    }

    if (path === '/api/linux-mdm/policy' && method === 'PUT') {
      const { uid } = await requireFirebaseUser(request, env);
      const kv = requireKv(env);
      const body = await readJsonBody<Record<string, unknown>>(request);
      const policy = sanitizeLinuxMdmPolicy(uid, body);
      await kv.put(kLinuxPolicy(uid), JSON.stringify(policy));
      return jsonResponse({ ok: true, policy });
    }

    if (path === '/api/linux-mdm/devices' && method === 'GET') {
      const { uid } = await requireFirebaseUser(request, env);
      const kv = requireKv(env);
      const map = await kvReadJson<Record<string, LinuxDeviceRecord>>(kv, kLinuxDevices(uid), {});
      const devices = Object.values(map).sort((a, b) =>
        b.lastCheckInIso.localeCompare(a.lastCheckInIso)
      );
      return jsonResponse({ devices });
    }

    const linuxDeleteMatch = path.match(/^\/api\/linux-mdm\/devices\/([a-zA-Z0-9._:-]{1,96})$/);
    if (linuxDeleteMatch && method === 'DELETE') {
      const { uid } = await requireFirebaseUser(request, env);
      const kv = requireKv(env);
      const cleanId = sanitizeLinuxDeviceId(linuxDeleteMatch[1]);
      const map = await kvReadJson<Record<string, LinuxDeviceRecord>>(kv, kLinuxDevices(uid), {});
      const existed = Boolean(cleanId && map[cleanId]);
      if (existed) {
        delete map[cleanId];
        await kv.put(kLinuxDevices(uid), JSON.stringify(map));
      }
      return jsonResponse({ ok: existed });
    }

    if (path === '/api/linux-mdm/commands' && method === 'GET') {
      const { uid } = await requireFirebaseUser(request, env);
      const kv = requireKv(env);
      const cmds = await kvReadJson<LinuxCommand[]>(kv, kLinuxCommands(uid), []);
      return jsonResponse({ commands: cmds.slice(-60).reverse() });
    }

    if (path === '/api/linux-mdm/command' && method === 'POST') {
      const { uid } = await requireFirebaseUser(request, env);
      const kv = requireKv(env);
      const body = await readJsonBody<{
        deviceId?: unknown;
        type?: unknown;
        payload?: unknown;
      }>(request);
      const cleanDevice = sanitizeLinuxDeviceId(body.deviceId);
      const type = String(body.type || '') as LinuxCommandType;
      if (!cleanDevice || cleanDevice.length < 3) {
        return jsonResponse({ error: 'Valid deviceId is required.' }, 400);
      }
      if (!ALLOWED_LINUX_COMMANDS.has(type)) {
        return jsonResponse({ error: 'Unsupported Linux command type.' }, 400);
      }
      const payload = sanitizeLinuxCommandPayload(type, body.payload);
      const cmd: LinuxCommand = {
        id: crypto.randomUUID(),
        ownerId: uid,
        deviceId: cleanDevice,
        type,
        ...(payload ? { payload } : {}),
        status: 'queued',
        createdAtIso: new Date().toISOString(),
      };
      const cmds = await kvReadJson<LinuxCommand[]>(kv, kLinuxCommands(uid), []);
      cmds.push(cmd);
      await kv.put(kLinuxCommands(uid), JSON.stringify(cmds.slice(-300)));
      if (cmd.type === 'START_REMOTE_CONTROL' && cmd.payload?.transport !== 'krdp') {
        await Promise.all([
          kv.delete(kLinuxWebRtcSignals(uid, cleanDevice, 'admin')),
          kv.delete(kLinuxWebRtcSignals(uid, cleanDevice, 'agent')),
        ]);
      }
      return jsonResponse({ ok: true, command: cmd });
    }

    if (path === '/api/linux-mdm/installer' && method === 'POST') {
      const { uid } = await requireFirebaseUser(request, env);
      const kv = requireKv(env);
      const stored = await kvReadJson<LinuxMdmPolicy | null>(kv, kLinuxPolicy(uid), null);
      const policy = stored || defaultLinuxMdmPolicy(uid);
      const checkinToken = await mintMdmCheckinToken(env, uid);
      const binContent = buildLinuxBinInstaller({
        serverOrigin: origin,
        checkinToken,
        orgName: policy.orgName,
        pollIntervalMinutes: policy.pollIntervalMinutes,
        requiredAdminUsername: policy.requiredAdminUsername,
        requiredAdminDisplayName: policy.requiredAdminDisplayName,
        restrictToAdminAccount: policy.restrictToAdminAccount,
        preventNonAdminStop: policy.preventNonAdminStop,
      });
      return new Response(binContent, {
        status: 200,
        headers: {
          'Content-Type': 'application/octet-stream',
          'Content-Disposition': 'attachment; filename="pwx-global-mdm-linux.bin"',
          'Cache-Control': 'no-store',
        },
      });
    }

    if (path === '/api/linux-mdm/agent/sync' && method === 'POST') {
      const token = extractBearer(request);
      if (!token) return jsonResponse({ error: 'Missing check-in Bearer token.' }, 401);
      const ownerId = await verifyMdmCheckinToken(env, token);
      if (!ownerId) return jsonResponse({ error: 'Invalid check-in token.' }, 403);
      const kv = requireKv(env);
      const body = await readJsonBody<Record<string, unknown>>(request);
      const record = sanitizeLinuxDeviceRecord(ownerId, body, reqIp);
      const [map, storedPolicy, cmds] = await Promise.all([
        kvReadJson<Record<string, LinuxDeviceRecord>>(kv, kLinuxDevices(ownerId), {}),
        kvReadJson<LinuxMdmPolicy | null>(kv, kLinuxPolicy(ownerId), null),
        kvReadJson<LinuxCommand[]>(kv, kLinuxCommands(ownerId), []),
      ]);
      map[record.deviceId] = record;
      const now = new Date().toISOString();
      const delivered: LinuxCommand[] = [];
      let dirty = false;
      for (const cmd of cmds) {
        if (cmd.ownerId === ownerId && cmd.deviceId === record.deviceId && cmd.status === 'queued') {
          cmd.status = 'delivered';
          cmd.deliveredAtIso = now;
          delivered.push({ ...cmd });
          dirty = true;
        }
      }
      await Promise.all([
        kv.put(kLinuxDevices(ownerId), JSON.stringify(map)),
        dirty ? kv.put(kLinuxCommands(ownerId), JSON.stringify(cmds.slice(-300))) : Promise.resolve(),
      ]);
      return jsonResponse({
        ok: true,
        record,
        policy: storedPolicy || defaultLinuxMdmPolicy(ownerId),
        commands: delivered,
        latestAgentVersion: LINUX_AGENT_VERSION,
        latestAgentVersionCode: LINUX_AGENT_VERSION_CODE,
        agentUpdateUrl: `${origin}/api/linux-mdm/agent/bundle`,
      });
    }

    if (path === '/api/linux-mdm/agent/bundle' && method === 'GET') {
      const token = extractBearer(request);
      if (!token) return jsonResponse({ error: 'Missing check-in Bearer token.' }, 401);
      const ownerId = await verifyMdmCheckinToken(env, token);
      if (!ownerId) return jsonResponse({ error: 'Invalid check-in token.' }, 403);
      const bundle = await buildLinuxAgentBundle();
      return new Response(JSON.stringify(bundle), {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
        },
      });
    }

    if (path === '/api/linux-mdm/remote/frame' && method === 'POST') {
      const token = extractBearer(request);
      if (!token) return jsonResponse({ error: 'Missing check-in Bearer token.' }, 401);
      const ownerId = await verifyMdmCheckinToken(env, token);
      if (!ownerId) return jsonResponse({ error: 'Invalid check-in token.' }, 403);
      const kv = requireKv(env);
      const body = await readJsonBody<Record<string, unknown>>(request);
      const { deviceId, frame } = sanitizeLinuxRemoteFrame(body);
      await kv.put(kLinuxRemoteFrame(ownerId, deviceId), JSON.stringify(frame), { expirationTtl: 60 });
      const pending = await kvReadJson<LinuxRemoteAction[]>(kv, kLinuxRemoteActions(ownerId, deviceId), []);
      if (pending.length > 0) {
        await kv.delete(kLinuxRemoteActions(ownerId, deviceId));
      }
      return jsonResponse({ ok: true, actions: pending.slice(0, 20) });
    }

    const linuxFrameGet = path.match(/^\/api\/linux-mdm\/remote\/frame\/([a-zA-Z0-9._:-]{1,96})$/);
    if (linuxFrameGet && method === 'GET') {
      const { uid } = await requireFirebaseUser(request, env);
      const kv = requireKv(env);
      const cleanId = sanitizeLinuxDeviceId(linuxFrameGet[1]);
      const frame = await kvReadJson<LinuxRemoteFrame | null>(kv, kLinuxRemoteFrame(uid, cleanId), null);
      const active = Boolean(frame && Date.now() - frame.updatedAtMs <= 15_000);
      return jsonResponse({ active, frame: active ? frame : null });
    }

    const linuxInputPost = path.match(/^\/api\/linux-mdm\/remote\/input\/([a-zA-Z0-9._:-]{1,96})$/);
    if (linuxInputPost && method === 'POST') {
      const { uid } = await requireFirebaseUser(request, env);
      const kv = requireKv(env);
      const cleanId = sanitizeLinuxDeviceId(linuxInputPost[1]);
      if (!cleanId) return jsonResponse({ error: 'Valid deviceId is required.' }, 400);
      const body = await readJsonBody<Record<string, unknown>>(request);
      const action = sanitizeLinuxRemoteAction(body);
      const existing = await kvReadJson<LinuxRemoteAction[]>(kv, kLinuxRemoteActions(uid, cleanId), []);
      existing.push(action);
      await kv.put(kLinuxRemoteActions(uid, cleanId), JSON.stringify(existing.slice(-20)), { expirationTtl: 60 });
      if (action.type === 'stop') {
        await kv.delete(kLinuxRemoteFrame(uid, cleanId));
      }
      return jsonResponse({ ok: true, queued: existing.length });
    }

    if (path === '/api/linux-mdm/webrtc/signal' && method === 'POST') {
      const token = extractBearer(request);
      if (!token) return jsonResponse({ error: 'Missing authentication token.' }, 401);
      const kv = requireKv(env);
      const body = await readJsonBody<Record<string, unknown>>(request);
      const checkinOwner = await verifyMdmCheckinToken(env, token);
      const from: 'admin' | 'agent' = checkinOwner ? 'agent' : 'admin';
      const ownerId = checkinOwner || (await requireFirebaseUser(request, env)).uid;
      const { deviceId, signals } = sanitizeLinuxWebRtcSignalBatch(body, from);
      const target: 'admin' | 'agent' = from === 'admin' ? 'agent' : 'admin';
      const targetKey = kLinuxWebRtcSignals(ownerId, deviceId, target);
      const cutoff = Date.now() - 90_000;
      const queue = (await kvReadJson<LinuxWebRtcSignal[]>(kv, targetKey, [])).filter((s) => s.ts >= cutoff);
      queue.push(...signals);
      await kv.put(targetKey, JSON.stringify(queue.slice(-160)), { expirationTtl: 120 });
      if (signals.some((s) => s.kind === 'bye')) {
        await kv.delete(kLinuxWebRtcSignals(ownerId, deviceId, from));
      }
      return jsonResponse({ ok: true, count: signals.length, id: signals[signals.length - 1].id });
    }

    const linuxWebRtcGet = path.match(/^\/api\/linux-mdm\/webrtc\/signal\/([a-zA-Z0-9._:-]{1,96})$/);
    if (linuxWebRtcGet && method === 'GET') {
      const token = extractBearer(request);
      if (!token) return jsonResponse({ error: 'Missing authentication token.' }, 401);
      const kv = requireKv(env);
      const cleanId = sanitizeLinuxDeviceId(linuxWebRtcGet[1]);
      if (!cleanId) return jsonResponse({ ok: true, signals: [] });
      const checkinOwner = await verifyMdmCheckinToken(env, token);
      const role: 'admin' | 'agent' = checkinOwner ? 'agent' : 'admin';
      const ownerId = checkinOwner || (await requireFirebaseUser(request, env)).uid;
      const key = kLinuxWebRtcSignals(ownerId, cleanId, role);
      const cutoff = Date.now() - 90_000;
      const queue = (await kvReadJson<LinuxWebRtcSignal[]>(kv, key, [])).filter((s) => s.ts >= cutoff);
      if (queue.length > 0) await kv.delete(key);
      return jsonResponse({ ok: true, signals: queue });
    }

    if (path === '/api/linux-mdm/agent/ack' && method === 'POST') {
      const token = extractBearer(request);
      if (!token) return jsonResponse({ error: 'Missing check-in Bearer token.' }, 401);
      const ownerId = await verifyMdmCheckinToken(env, token);
      if (!ownerId) return jsonResponse({ error: 'Invalid check-in token.' }, 403);
      const kv = requireKv(env);
      const body = await readJsonBody<{
        commandId?: unknown;
        status?: unknown;
        resultMessage?: unknown;
      }>(request);
      const cmdId = String(body.commandId || '');
      const cmds = await kvReadJson<LinuxCommand[]>(kv, kLinuxCommands(ownerId), []);
      const target = cmds.find((c) => c.ownerId === ownerId && c.id === cmdId);
      if (target) {
        target.status = body.status === 'completed' ? 'completed' : 'failed';
        target.resultMessage = sanitizeLinuxText(body.resultMessage, 240);
        target.completedAtIso = new Date().toISOString();
        await kv.put(kLinuxCommands(ownerId), JSON.stringify(cmds.slice(-300)));
      }
      return jsonResponse({ ok: Boolean(target) });
    }

    // ---- Direct Android DPC Policy ----
    if (path === '/api/mdm/dpc/policy' && method === 'GET') {
      const { uid } = await requireFirebaseUser(request, env);
      const kv = requireKv(env);
      return jsonResponse({ policy: await getPolicy(kv, uid) });
    }

    if (path === '/api/mdm/dpc/policy' && method === 'PUT') {
      const { uid } = await requireFirebaseUser(request, env);
      const kv = requireKv(env);
      const body = await readJsonBody<Record<string, unknown>>(request);
      const policy = sanitizePolicy(uid, body);
      await kv.put(kPolicy(uid), JSON.stringify(policy));
      return jsonResponse({ ok: true, policy });
    }

    // ---- Direct Android DPC Commands ----
    if (path === '/api/mdm/dpc/commands' && method === 'GET') {
      const { uid } = await requireFirebaseUser(request, env);
      const kv = requireKv(env);
      const commands = await kvReadJson<DirectDpcCommand[]>(kv, kCommands(uid), []);
      return jsonResponse({ commands: commands.slice().reverse() });
    }

    if (path === '/api/mdm/dpc/command' && method === 'POST') {
      const { uid } = await requireFirebaseUser(request, env);
      const kv = requireKv(env);
      const body = await readJsonBody<{
        deviceId?: unknown;
        type?: unknown;
        payload?: Record<string, unknown>;
      }>(request);
      const deviceId = typeof body.deviceId === 'string' ? body.deviceId : '';
      const type = (typeof body.type === 'string' ? body.type.trim().toUpperCase() : '') as DirectDpcCommandType;
      const command = await enqueueCommand(kv, uid, deviceId, type, body.payload);
      return jsonResponse({ ok: true, command });
    }

    // ---- Direct Android DPC Custom Scripts ----
    if (path === '/api/mdm/dpc/scripts' && method === 'GET') {
      const { uid } = await requireFirebaseUser(request, env);
      const kv = requireKv(env);
      const [scripts, logs] = await Promise.all([
        kvReadJson<DirectDpcScript[]>(kv, kScripts(uid), []),
        kvReadJson<DirectDpcScriptLog[]>(kv, kScriptLogs(uid), []),
      ]);
      return jsonResponse({
        scripts: scripts.slice().reverse(),
        logs: logs.slice(-60).reverse(),
        allowedActions: Array.from(ALLOWED_DPM_SCRIPT_ACTIONS).sort(),
      });
    }

    if (path === '/api/mdm/dpc/scripts' && method === 'POST') {
      const { uid } = await requireFirebaseUser(request, env);
      const kv = requireKv(env);
      const input = await readJsonBody<Record<string, unknown>>(request);
      const name = sanitizeText(input.name, 80);
      if (!name) return jsonResponse({ error: 'Script name is required.' }, 400);
      const description = sanitizeText(input.description, 240);
      const actions = validateScriptActions(input.actions);
      const targetScope = input.targetScope === 'device' ? 'device' : 'all';
      const targetDeviceId =
        targetScope === 'device'
          ? sanitizeText(input.targetDeviceId, 96).replace(/[^a-zA-Z0-9._:-]/g, '')
          : '';
      if (targetScope === 'device' && targetDeviceId.length < 3) {
        return jsonResponse({ error: 'Select a target deviceId when targetScope is "device".' }, 400);
      }

      const list = await kvReadJson<DirectDpcScript[]>(kv, kScripts(uid), []);
      const existingId = typeof input.id === 'string' ? input.id.trim() : '';
      const existingIdx = existingId ? list.findIndex((s) => s.id === existingId) : -1;
      const now = new Date().toISOString();
      const script: DirectDpcScript = {
        id: existingIdx >= 0 ? list[existingIdx].id : crypto.randomUUID(),
        ownerId: uid,
        name,
        description,
        enabled: input.enabled !== false,
        targetScope,
        targetDeviceId,
        actions,
        createdAtIso: existingIdx >= 0 ? list[existingIdx].createdAtIso : now,
        updatedAtIso: now,
      };
      if (existingIdx >= 0) list[existingIdx] = script;
      else list.push(script);
      await kv.put(kScripts(uid), JSON.stringify(list.slice(-200)));
      return jsonResponse({ ok: true, script });
    }

    const deleteScriptMatch = path.match(/^\/api\/mdm\/dpc\/scripts\/([^/]+)$/);
    if (deleteScriptMatch && method === 'DELETE') {
      const { uid } = await requireFirebaseUser(request, env);
      const kv = requireKv(env);
      const scriptId = decodeURIComponent(deleteScriptMatch[1]);
      const list = await kvReadJson<DirectDpcScript[]>(kv, kScripts(uid), []);
      const filtered = list.filter((s) => s.id !== scriptId);
      const deleted = filtered.length !== list.length;
      if (deleted) await kv.put(kScripts(uid), JSON.stringify(filtered));
      return jsonResponse({ ok: deleted });
    }

    const runScriptMatch = path.match(/^\/api\/mdm\/dpc\/scripts\/([^/]+)\/run$/);
    if (runScriptMatch && method === 'POST') {
      const { uid } = await requireFirebaseUser(request, env);
      const kv = requireKv(env);
      const scriptId = decodeURIComponent(runScriptMatch[1]);
      const scripts = await kvReadJson<DirectDpcScript[]>(kv, kScripts(uid), []);
      const script = scripts.find((s) => s.id === scriptId);
      if (!script) return jsonResponse({ error: 'Script not found.' }, 404);
      const body = await readJsonBody<{ deviceId?: unknown }>(request);
      const explicitDevice = typeof body.deviceId === 'string' ? body.deviceId.trim() : '';
      const devices = await listDevices(kv, uid);
      const targets = explicitDevice
        ? [explicitDevice]
        : script.targetScope === 'device' && script.targetDeviceId
          ? [script.targetDeviceId]
          : devices.filter((d) => d.platform === 'Android').map((d) => d.deviceId);
      if (targets.length === 0) {
        return jsonResponse({ error: 'No enrolled Android devices found to target.' }, 400);
      }
      const queued: DirectDpcCommand[] = [];
      for (const devId of targets) {
        queued.push(await enqueueCommand(kv, uid, devId, 'RUN_SCRIPT', { scriptId: script.id }));
      }
      return jsonResponse({ ok: true, queuedCount: queued.length, commands: queued });
    }

    if (path === '/api/mdm/dpc/script-logs' && method === 'POST') {
      const token = extractBearer(request);
      if (!token) return jsonResponse({ error: 'Missing check-in Bearer token.' }, 401);
      const ownerId = await verifyMdmCheckinToken(env, token);
      if (!ownerId) return jsonResponse({ error: 'Invalid check-in token.' }, 403);
      const kv = requireKv(env);
      const body = await readJsonBody<{ deviceId?: unknown; logs?: unknown }>(request);
      const cleanDevice =
        typeof body.deviceId === 'string'
          ? body.deviceId.trim().replace(/[^a-zA-Z0-9._:-]/g, '').slice(0, 96)
          : '';
      if (!cleanDevice || !Array.isArray(body.logs)) return jsonResponse({ ok: true, added: 0 });
      const list = await kvReadJson<DirectDpcScriptLog[]>(kv, kScriptLogs(ownerId), []);
      const now = new Date().toISOString();
      let added = 0;
      for (const item of body.logs.slice(0, 25)) {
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
        list.push({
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
      if (added > 0) await kv.put(kScriptLogs(ownerId), JSON.stringify(list.slice(-300)));
      return jsonResponse({ ok: true, added });
    }

    // ---- Consent-Based Remote Support Relay (device Bearer token for frames; Firebase Auth for viewer/input) ----
    if (path === '/api/mdm/dpc/remote/frame' && method === 'POST') {
      const token = extractBearer(request);
      if (!token) return jsonResponse({ error: 'Missing check-in Bearer token.' }, 401);
      const ownerId = await verifyMdmCheckinToken(env, token);
      if (!ownerId) return jsonResponse({ error: 'Invalid check-in token.' }, 403);
      const kv = requireKv(env);
      const body = await readJsonBody<{
        deviceId?: unknown;
        imageBase64?: unknown;
        width?: unknown;
        height?: unknown;
        accessibilityEnabled?: unknown;
      }>(request);
      const cleanDevice =
        typeof body.deviceId === 'string'
          ? body.deviceId.trim().replace(/[^a-zA-Z0-9._:-]/g, '').slice(0, 96)
          : '';
      const imageBase64 = typeof body.imageBase64 === 'string' ? body.imageBase64.trim() : '';
      if (!cleanDevice || !imageBase64 || imageBase64.length > 400_000 || !/^[A-Za-z0-9+/=]+$/.test(imageBase64)) {
        return jsonResponse({ error: 'Invalid remote frame payload.' }, 400);
      }
      const frameObj = {
        imageBase64,
        width: clampInt(body.width, 100, 1920, 540),
        height: clampInt(body.height, 100, 2400, 960),
        accessibilityEnabled: Boolean(body.accessibilityEnabled),
        captureSource:
          (body as Record<string, unknown>).captureSource === 'enforced_accessibility'
            ? 'enforced_accessibility'
            : 'media_projection',
        updatedAtMs: Date.now(),
        updatedAtIso: new Date().toISOString(),
      };
      const actionsKey = kRemoteActions(ownerId, cleanDevice);
      const pending = await kvReadJson<Array<Record<string, unknown>>>(kv, actionsKey, []);
      await Promise.all([
        kv.put(kRemoteFrame(ownerId, cleanDevice), JSON.stringify(frameObj), { expirationTtl: 60 }),
        pending.length > 0 ? kv.delete(actionsKey) : Promise.resolve(),
      ]);
      return jsonResponse({ ok: true, actions: pending.slice(0, 20) });
    }

    const remoteFrameGetMatch = path.match(/^\/api\/mdm\/dpc\/remote\/frame\/([a-zA-Z0-9._:-]{1,96})$/);
    if (remoteFrameGetMatch && method === 'GET') {
      const { uid } = await requireFirebaseUser(request, env);
      const kv = requireKv(env);
      const deviceId = remoteFrameGetMatch[1];
      const frame = await kvReadJson<{
        imageBase64: string;
        width: number;
        height: number;
        accessibilityEnabled: boolean;
        updatedAtMs: number;
        updatedAtIso: string;
      } | null>(kv, kRemoteFrame(uid, deviceId), null);
      if (!frame || Date.now() - frame.updatedAtMs > 15_000) {
        return jsonResponse({ active: false, frame: null });
      }
      return new Response(JSON.stringify({ active: true, frame }), {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
        },
      });
    }

    const remoteInputMatch = path.match(/^\/api\/mdm\/dpc\/remote\/input\/([a-zA-Z0-9._:-]{1,96})$/);
    if (remoteInputMatch && method === 'POST') {
      const { uid } = await requireFirebaseUser(request, env);
      const kv = requireKv(env);
      const deviceId = remoteInputMatch[1];
      const body = await readJsonBody<{
        type?: unknown;
        x?: unknown;
        y?: unknown;
        x2?: unknown;
        y2?: unknown;
      }>(request);
      const type = String(body.type || '').trim();
      const allowed = new Set(['tap', 'swipe', 'back', 'home', 'recents', 'stop']);
      if (!allowed.has(type)) {
        return jsonResponse({ error: 'Unsupported remote action type.' }, 400);
      }
      const norm = (v: unknown) => {
        const n = Number(v);
        return Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 0;
      };
      const action: Record<string, unknown> = { type, ts: Date.now() };
      if (type === 'tap') {
        action.x = norm(body.x);
        action.y = norm(body.y);
      } else if (type === 'swipe') {
        action.x = norm(body.x);
        action.y = norm(body.y);
        action.x2 = norm(body.x2);
        action.y2 = norm(body.y2);
      }
      const actionsKey = kRemoteActions(uid, deviceId);
      const existing = await kvReadJson<Array<Record<string, unknown>>>(kv, actionsKey, []);
      existing.push(action);
      await kv.put(actionsKey, JSON.stringify(existing.slice(-20)), { expirationTtl: 60 });
      if (type === 'stop') {
        await kv.delete(kRemoteFrame(uid, deviceId));
      }
      return jsonResponse({ ok: true, queued: existing.length });
    }

    // ---- Android Device Owner Sync Endpoint (called by phones every 15 min) ----
    if (path === '/api/mdm/dpc/sync' && method === 'POST') {
      const token = extractBearer(request);
      if (!token) return jsonResponse({ error: 'Missing check-in Bearer token.' }, 401);
      const ownerId = await verifyMdmCheckinToken(env, token);
      if (!ownerId) return jsonResponse({ error: 'Invalid check-in token.' }, 403);
      const kv = requireKv(env);
      const body = await readJsonBody<Record<string, unknown>>(request);
      const record = await recordCheckin(kv, ownerId, { ...body, platform: 'Android' }, reqIp);
      const [policy, scripts, pendingCommands] = await Promise.all([
        getPolicy(kv, ownerId),
        kvReadJson<DirectDpcScript[]>(kv, kScripts(ownerId), []),
        popCommands(kv, ownerId, record.deviceId),
      ]);
      return jsonResponse({
        ok: true,
        record,
        policy,
        scripts: scripts.slice().reverse(),
        pendingCommands,
      });
    }

    // ---- Silent Background Antivirus API (Koodous / VirusTotal v3 / MalwareBazaar / Heuristic) ----
    const getAvStatusObj = () => {
      const koodous = Boolean(env.KOODOUS_API_TOKEN?.trim());
      const vt = Boolean(env.VIRUSTOTAL_API_KEY?.trim());
      const mb = Boolean(env.ABUSECH_AUTH_KEY?.trim());
      return {
        koodousConfigured: koodous,
        virusTotalConfigured: vt,
        malwareBazaarConfigured: mb,
        activeProvider: (koodous
          ? 'koodous'
          : vt
            ? 'virustotal'
            : mb
              ? 'malwarebazaar'
              : 'local_heuristic') as
          | 'koodous'
          | 'virustotal'
          | 'malwarebazaar'
          | 'local_heuristic',
      };
    };

    if (path === '/api/mdm/dpc/av/status' && method === 'GET') {
      await requireFirebaseUser(request, env);
      return jsonResponse(getAvStatusObj());
    }

    if (path === '/api/mdm/dpc/av/reports' && method === 'GET') {
      const { uid } = await requireFirebaseUser(request, env);
      const kv = requireKv(env);
      const map = await kvReadJson<Record<string, Record<string, unknown>>>(kv, kAvReports(uid), {});
      const reports = Object.values(map).sort((a, b) =>
        String(b.lastScanAtIso || '').localeCompare(String(a.lastScanAtIso || ''))
      );
      return jsonResponse({ reports, providerStatus: getAvStatusObj() });
    }

    const avDeleteMatch = path.match(/^\/api\/mdm\/dpc\/av\/reports\/([a-zA-Z0-9._:-]{1,96})$/);
    if (avDeleteMatch && method === 'DELETE') {
      const { uid } = await requireFirebaseUser(request, env);
      const kv = requireKv(env);
      const map = await kvReadJson<Record<string, Record<string, unknown>>>(kv, kAvReports(uid), {});
      const existed = Boolean(map[avDeleteMatch[1]]);
      if (existed) {
        delete map[avDeleteMatch[1]];
        await kv.put(kAvReports(uid), JSON.stringify(map));
      }
      return jsonResponse({ ok: existed });
    }

    if (path === '/api/mdm/dpc/av/scan' && method === 'POST') {
      const token = extractBearer(request);
      if (!token) return jsonResponse({ error: 'Missing check-in Bearer token.' }, 401);
      const ownerId = await verifyMdmCheckinToken(env, token);
      if (!ownerId) return jsonResponse({ error: 'Invalid check-in token.' }, 403);
      const kv = requireKv(env);
      const body = await readJsonBody<Record<string, unknown>>(request);
      const cleanDevice = safeText(body.deviceId, '', 96).replace(/[^a-zA-Z0-9._:-]/g, '');
      if (!cleanDevice || cleanDevice.length < 3) {
        return jsonResponse({ error: 'Valid deviceId is required.' }, 400);
      }
      const deviceName = sanitizeText(body.deviceName, 80) || cleanDevice;
      const fullScan = Boolean(body.fullScan);
      const appsRaw = Array.isArray(body.apps) ? body.apps.slice(0, 80) : [];
      const now = new Date().toISOString();
      const status = getAvStatusObj();
      const trustedInstallers = new Set([
        'com.android.vending',
        'com.google.android.feedback',
        'com.samsung.android.app.spage',
        'com.sec.android.app.samsungapps',
        'com.amazon.venezia',
        'com.pwxglobal.mdmagent',
      ]);

      const evalHeuristic = (
        installerPackage: string,
        riskyPermissions: string[],
        source: 'koodous' | 'virustotal' | 'malwarebazaar' | 'local_heuristic',
        baseNote: string
      ) => {
        const isSideloaded = !installerPackage || !trustedInstallers.has(installerPackage);
        const permSet = new Set(riskyPermissions);
        const hasAcc = permSet.has('BIND_ACCESSIBILITY_SERVICE');
        const hasSms = permSet.has('READ_SMS') || permSet.has('RECEIVE_SMS') || permSet.has('SEND_SMS');
        const hasDrop = permSet.has('REQUEST_INSTALL_PACKAGES');
        const hasOverlay = permSet.has('SYSTEM_ALERT_WINDOW');
        if (isSideloaded && hasAcc && (hasSms || hasDrop || hasOverlay)) {
          return {
            verdict: 'suspicious' as const,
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
            verdict: 'suspicious' as const,
            source,
            maliciousCount: 0,
            suspiciousCount: 1,
            totalEngines: 1,
            detail: `Sideloaded app requests ${riskyPermissions.length} high-risk permissions. ${baseNote}`,
            reportUrl: '',
          };
        }
        return {
          verdict: 'clean' as const,
          source,
          maliciousCount: 0,
          suspiciousCount: 0,
          totalEngines: 1,
          detail: baseNote,
          reportUrl: '',
        };
      };

      const [policy, reportsMap] = await Promise.all([
        getPolicy(kv, ownerId),
        kvReadJson<Record<string, Record<string, unknown>>>(kv, kAvReports(ownerId), {}),
      ]);
      const findingsMap = new Map<string, Record<string, unknown>>();
      const prevFindings = reportsMap[cleanDevice]?.findings;
      if (!fullScan && Array.isArray(prevFindings)) {
        for (const f of prevFindings as Array<Record<string, unknown>>) {
          if (f && typeof f.packageName === 'string') findingsMap.set(f.packageName, f);
        }
      }

      const koodousToken = env.KOODOUS_API_TOKEN?.trim() || '';
      const vtKey = env.VIRUSTOTAL_API_KEY?.trim() || '';
      const mbKey = env.ABUSECH_AUTH_KEY?.trim() || '';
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
          ? obj.riskyPermissions.map((p) => sanitizeText(p, 64)).filter(Boolean).slice(0, 20)
          : [];

        let intel: {
          verdict: 'clean' | 'suspicious' | 'malicious' | 'unknown';
          source: 'koodous' | 'virustotal' | 'malwarebazaar' | 'local_heuristic';
          maliciousCount: number;
          suspiciousCount: number;
          totalEngines: number;
          detail: string;
          reportUrl: string;
        } | null = null;

        if (koodousToken || vtKey || mbKey) {
          const cached = await kvReadJson<typeof intel>(kv, kAvHashCache(sha256), null);
          if (cached) {
            intel = cached;
          } else if (externalLookups < (koodousToken ? 40 : 10)) {
            externalLookups += 1;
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
                  const verdict: 'clean' | 'suspicious' | 'malicious' =
                    detected || rating <= -2
                      ? 'malicious'
                      : rating < 0
                        ? 'suspicious'
                        : 'clean';
                  intel = {
                    verdict,
                    source: 'koodous',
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
                  await kv.put(kAvHashCache(sha256), JSON.stringify(intel), { expirationTtl: 86400 });
                } else if (kRes.status === 404) {
                  intel = evalHeuristic(
                    installerPackage,
                    riskyPermissions,
                    'koodous',
                    'APK hash not yet indexed on Koodous.'
                  );
                  await kv.put(kAvHashCache(sha256), JSON.stringify(intel), { expirationTtl: 21600 });
                }
              } catch {
                // Fall through to VirusTotal / MalwareBazaar / heuristic
              }
            }
            if (!intel && vtKey) {
              try {
                const vtRes = await fetch(`https://www.virustotal.com/api/v3/files/${sha256}`, {
                  headers: { 'x-apikey': vtKey, Accept: 'application/json' },
                });
                if (vtRes.ok) {
                  const vtJson = (await vtRes.json()) as {
                    data?: { attributes?: { last_analysis_stats?: Record<string, number> } };
                  };
                  const stats = vtJson.data?.attributes?.last_analysis_stats || {};
                  const mal = Number(stats.malicious || 0);
                  const sus = Number(stats.suspicious || 0);
                  const total = mal + sus + Number(stats.harmless || 0) + Number(stats.undetected || 0);
                  intel = {
                    verdict: mal >= 2 ? 'malicious' : mal >= 1 || sus >= 2 ? 'suspicious' : 'clean',
                    source: 'virustotal',
                    maliciousCount: mal,
                    suspiciousCount: sus,
                    totalEngines: total,
                    detail: total > 0 ? `VirusTotal: ${mal}/${total} malicious, ${sus} suspicious.` : 'VirusTotal: no engine detections.',
                    reportUrl: `https://www.virustotal.com/gui/file/${sha256}`,
                  };
                  await kv.put(kAvHashCache(sha256), JSON.stringify(intel), { expirationTtl: 86400 });
                } else if (vtRes.status === 404) {
                  intel = {
                    ...evalHeuristic(installerPackage, riskyPermissions, 'virustotal', 'Hash not yet indexed on VirusTotal.'),
                    reportUrl: `https://www.virustotal.com/gui/file/${sha256}`,
                  };
                }
              } catch {
                // Fall through
              }
            }
            if (!intel && mbKey) {
              try {
                const form = new URLSearchParams({ query: 'get_info', hash: sha256 });
                const mbRes = await fetch('https://mb-api.abuse.ch/api/v1/', {
                  method: 'POST',
                  headers: { 'Auth-Key': mbKey, 'Content-Type': 'application/x-www-form-urlencoded' },
                  body: form.toString(),
                });
                if (mbRes.ok) {
                  const mbJson = (await mbRes.json()) as {
                    query_status?: string;
                    data?: Array<{ signature?: string | null }>;
                  };
                  if (mbJson.query_status === 'ok' && Array.isArray(mbJson.data) && mbJson.data.length > 0) {
                    const sig = sanitizeText(mbJson.data[0]?.signature || 'Known Malware', 80);
                    intel = {
                      verdict: 'malicious',
                      source: 'malwarebazaar',
                      maliciousCount: 1,
                      suspiciousCount: 0,
                      totalEngines: 1,
                      detail: `MalwareBazaar match: ${sig}`,
                      reportUrl: `https://bazaar.abuse.ch/sample/${sha256}/`,
                    };
                    await kv.put(kAvHashCache(sha256), JSON.stringify(intel), { expirationTtl: 86400 });
                  } else if (mbJson.query_status === 'hash_not_found') {
                    intel = evalHeuristic(installerPackage, riskyPermissions, 'malwarebazaar', 'Not listed in MalwareBazaar.');
                    await kv.put(kAvHashCache(sha256), JSON.stringify(intel), { expirationTtl: 21600 });
                  }
                }
              } catch {
                // Fall through
              }
            }
          }
        }

        if (!intel) {
          intel = evalHeuristic(
            installerPackage,
            riskyPermissions,
            'local_heuristic',
            koodousToken || vtKey || mbKey
              ? 'Queued for external hash check on next cycle.'
              : 'Heuristic check (configure KOODOUS_API_TOKEN or VIRUSTOTAL_API_KEY secret for full engine lookup).'
          );
        }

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

      const rank = (v: unknown) => (v === 'malicious' ? 0 : v === 'suspicious' ? 1 : v === 'unknown' ? 2 : 3);
      const findings = Array.from(findingsMap.values())
        .sort((a, b) => rank(a.verdict) - rank(b.verdict) || String(a.appName || '').localeCompare(String(b.appName || '')))
        .slice(0, 120);
      const maliciousPackages = findings
        .filter((f) => f.verdict === 'malicious')
        .map((f) => String(f.packageName));
      const suspiciousCount = findings.filter((f) => f.verdict === 'suspicious').length;

      reportsMap[cleanDevice] = {
        ownerId,
        deviceId: cleanDevice,
        deviceName,
        lastScanAtIso: now,
        provider: status.activeProvider,
        scannedCount: findings.length,
        maliciousCount: maliciousPackages.length,
        suspiciousCount,
        cleanCount: findings.filter((f) => f.verdict === 'clean').length,
        findings,
      };
      await kv.put(kAvReports(ownerId), JSON.stringify(reportsMap));

      return jsonResponse({
        ok: true,
        provider: status.activeProvider,
        scannedCount: findings.length,
        threatsCount: maliciousPackages.length + suspiciousCount,
        maliciousPackages,
        autoSuspend: policy.avAutoSuspendMalicious,
      });
    }

    // ---- Built-In Aurora Token Dispenser (admin config: Firebase Auth; device read: check-in Bearer token) ----
    if (path === '/api/mdm/dpc/aurora-config' && method === 'GET') {
      const { uid } = await requireFirebaseUser(request, env);
      const kv = requireKv(env);
      const saved = await kvReadJson<{ email?: string; aasToken?: string; updatedAtIso?: string } | null>(
        kv,
        kAuroraConfig(uid),
        null
      );
      if (saved?.email && saved?.aasToken) {
        return jsonResponse({
          configured: true,
          source: 'kv',
          email: saved.email,
          updatedAtIso: saved.updatedAtIso || '',
          dispenserUrl: `${origin}/api/mdm/dpc/aurora-auth`,
        });
      }
      const envEmail = (env.AURORA_EMAIL || '').trim();
      const envToken = (env.AURORA_AAS_TOKEN || '').trim();
      if (envEmail && envToken) {
        return jsonResponse({
          configured: true,
          source: 'env',
          email: envEmail,
          updatedAtIso: '',
          dispenserUrl: `${origin}/api/mdm/dpc/aurora-auth`,
        });
      }
      return jsonResponse({
        configured: false,
        source: 'none',
        email: '',
        updatedAtIso: '',
        dispenserUrl: `${origin}/api/mdm/dpc/aurora-auth`,
      });
    }

    if (path === '/api/mdm/dpc/aurora-config' && method === 'PUT') {
      const { uid } = await requireFirebaseUser(request, env);
      const kv = requireKv(env);
      const body = await readJsonBody<{ email?: unknown; aasToken?: unknown }>(request);
      const email = typeof body.email === 'string' ? body.email.trim() : '';
      let rawToken = typeof body.aasToken === 'string' ? body.aasToken.trim() : '';
      if (!/^[^\s@]{1,64}@[^\s@]{1,120}\.[^\s@]{2,24}$/.test(email)) {
        return jsonResponse({ error: 'Enter a valid burner Gmail address.' }, 400);
      }
      if (!rawToken || rawToken.length < 16 || rawToken.length > 4096 || /\s/.test(rawToken)) {
        return jsonResponse(
          { error: 'Paste your oauth_token cookie (oauth2_4/...) or Aurora AAS token (aas_et/...) with no spaces.' },
          400
        );
      }

      let aasToken = rawToken;
      let exchanged = false;
      if (/^oauth2_4\//i.test(rawToken)) {
        const randBytes = new Uint8Array(new ArrayBuffer(8));
        crypto.getRandomValues(randBytes);
        const androidId = Array.from(randBytes, (b) => b.toString(16).padStart(2, '0')).join('');
        const form = new URLSearchParams({
          accountType: 'HOSTED_OR_GOOGLE',
          Email: email,
          has_permission: '1',
          add_account: '1',
          ACCESS_TOKEN: '1',
          Token: rawToken,
          service: 'ac2dm',
          source: 'android',
          androidId,
          device_country: 'us',
          operatorCountry: 'us',
          lang: 'en',
          sdk_version: '17',
          google_play_services_version: '240913000',
          client_sig: '38918a453d07199354f8b19af05ec6562ced5788',
          callerSig: '38918a453d07199354f8b19af05ec6562ced5788',
          droidguard_results: 'dummy123',
        });
        let exchangeRes: Response;
        try {
          exchangeRes = await fetch('https://android.clients.google.com/auth', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/x-www-form-urlencoded',
              'Accept-Encoding': 'identity',
              'User-Agent': 'GoogleAuth/1.4',
            },
            body: form.toString(),
          });
        } catch {
          return jsonResponse(
            { error: 'Could not reach Google auth endpoint to exchange oauth_token. Try again or paste an aas_et/... token.' },
            502
          );
        }
        const text = await exchangeRes.text();
        const kvPairs: Record<string, string> = {};
        for (const line of text.split(/\r?\n/)) {
          const eq = line.indexOf('=');
          if (eq > 0) {
            kvPairs[line.slice(0, eq).trim()] = line.slice(eq + 1).trim();
          }
        }
        const minted = kvPairs.Token || '';
        if (!exchangeRes.ok || !minted) {
          const reason = kvPairs.Error || `HTTP ${exchangeRes.status}`;
          return jsonResponse(
            {
              error: `Google rejected the oauth_token exchange (${reason}). Grab a fresh oauth_token cookie from https://accounts.google.com/EmbeddedSetup (incognito) and try again immediately.`,
            },
            400
          );
        }
        aasToken = minted;
        exchanged = true;
      }

      const updatedAtIso = new Date().toISOString();
      await kv.put(kAuroraConfig(uid), JSON.stringify({ email, aasToken, updatedAtIso }));
      return jsonResponse({
        ok: true,
        configured: true,
        source: 'kv',
        email,
        updatedAtIso,
        exchanged,
        dispenserUrl: `${origin}/api/mdm/dpc/aurora-auth`,
      });
    }

    if (path === '/api/mdm/dpc/aurora-config' && method === 'DELETE') {
      const { uid } = await requireFirebaseUser(request, env);
      const kv = requireKv(env);
      await kv.delete(kAuroraConfig(uid));
      return jsonResponse({
        ok: true,
        configured: Boolean(env.AURORA_EMAIL?.trim() && env.AURORA_AAS_TOKEN?.trim()),
        source: env.AURORA_EMAIL?.trim() && env.AURORA_AAS_TOKEN?.trim() ? 'env' : 'none',
        email: (env.AURORA_EMAIL || '').trim(),
        updatedAtIso: '',
        dispenserUrl: `${origin}/api/mdm/dpc/aurora-auth`,
      });
    }

    if (path === '/api/mdm/dpc/aurora-auth' && method === 'GET') {
      const token = extractBearer(request);
      if (!token) return jsonResponse({ error: 'Missing check-in Bearer token.' }, 401);
      const ownerId = await verifyMdmCheckinToken(env, token);
      if (!ownerId) return jsonResponse({ error: 'Invalid check-in token.' }, 403);
      const kv = requireKv(env);
      const saved = await kvReadJson<{ email?: string; aasToken?: string } | null>(
        kv,
        kAuroraConfig(ownerId),
        null
      );
      const email = (saved?.email || env.AURORA_EMAIL || '').trim();
      const aasToken = (saved?.aasToken || env.AURORA_AAS_TOKEN || '').trim();
      if (!email || !aasToken) {
        return jsonResponse(
          { error: 'Built-in Aurora dispenser not configured yet. Save email and AAS token in the dashboard.' },
          404
        );
      }
      return new Response(JSON.stringify({ email, aasToken }), {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
        },
      });
    }

    // ---- Custom Wallpaper Hosting in Cloudflare KV (PNG/JPEG/WebP up to 5 MB) ----
    if (path === '/api/mdm/dpc/wallpaper' && method === 'POST') {
      const { uid } = await requireFirebaseUser(request, env);
      const kv = requireKv(env);
      const maxBytes = 5 * 1024 * 1024;
      const contentLen = Number(request.headers.get('content-length') || '0');
      if (contentLen > maxBytes) {
        return jsonResponse({ error: 'Wallpaper image must be 5 MB or smaller.' }, 413);
      }
      const rawBuf = await request.arrayBuffer();
      if (rawBuf.byteLength === 0) {
        return jsonResponse({ error: 'Empty image upload.' }, 400);
      }
      if (rawBuf.byteLength > maxBytes) {
        return jsonResponse({ error: 'Wallpaper image must be 5 MB or smaller.' }, 413);
      }
      const bytes = new Uint8Array(rawBuf);
      const mimeType = detectImageMimeType(bytes);
      if (!mimeType) {
        return jsonResponse(
          { error: 'Unsupported image format. Upload a valid PNG, JPEG, or WebP file.' },
          400
        );
      }
      const publicId = crypto.randomUUID().replace(/-/g, '').toLowerCase();
      const uploadedAtIso = new Date().toISOString();
      const prevId = await kv.get(kWallpaperOwner(uid));
      if (prevId && /^[a-f0-9]{32}$/.test(prevId)) {
        await kv.delete(kWallpaperFile(prevId));
      }
      await kv.put(
        kWallpaperFile(publicId),
        JSON.stringify({
          ownerId: uid,
          mimeType,
          sizeBytes: bytes.byteLength,
          data: bytesToBase64Url(bytes),
          uploadedAtIso,
        })
      );
      await kv.put(kWallpaperOwner(uid), publicId);
      const wallpaperUrl = `${origin}/api/mdm/dpc/wallpaper/${publicId}`;
      const current = await getPolicy(kv, uid);
      const updated = sanitizePolicy(uid, {
        ...current,
        wallpaperUrl,
      });
      await kv.put(kPolicy(uid), JSON.stringify(updated));
      return jsonResponse({
        ok: true,
        publicId,
        wallpaperUrl,
        mimeType,
        sizeBytes: bytes.byteLength,
        uploadedAtIso,
      });
    }

    if (path === '/api/mdm/dpc/wallpaper' && method === 'DELETE') {
      const { uid } = await requireFirebaseUser(request, env);
      const kv = requireKv(env);
      const prevId = await kv.get(kWallpaperOwner(uid));
      if (prevId && /^[a-f0-9]{32}$/.test(prevId)) {
        await kv.delete(kWallpaperFile(prevId));
      }
      await kv.delete(kWallpaperOwner(uid));
      const current = await getPolicy(kv, uid);
      if (prevId && current.wallpaperUrl.includes(`/api/mdm/dpc/wallpaper/${prevId}`)) {
        const updated = sanitizePolicy(uid, { ...current, wallpaperUrl: '' });
        await kv.put(kPolicy(uid), JSON.stringify(updated));
      }
      return jsonResponse({ ok: true });
    }

    const wallpaperGetMatch = path.match(/^\/api\/mdm\/dpc\/wallpaper\/([a-f0-9]{32})$/);
    if (wallpaperGetMatch && method === 'GET') {
      const kv = requireKv(env);
      const publicId = wallpaperGetMatch[1];
      const saved = await kvReadJson<{
        mimeType?: string;
        data?: string;
      } | null>(kv, kWallpaperFile(publicId), null);
      if (!saved?.data || !saved?.mimeType) {
        return jsonResponse({ error: 'Wallpaper not found.' }, 404);
      }
      const allowedMimes = ['image/png', 'image/jpeg', 'image/webp'];
      if (!allowedMimes.includes(saved.mimeType)) {
        return jsonResponse({ error: 'Invalid wallpaper format.' }, 404);
      }
      const bytes = base64UrlToBytes(saved.data);
      const outBuf = new ArrayBuffer(bytes.byteLength);
      new Uint8Array(outBuf).set(bytes);
      return new Response(outBuf, {
        status: 200,
        headers: {
          'Content-Type': saved.mimeType,
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'public, max-age=86400',
        },
      });
    }

    // ---- Custom MDM App Logo / Icon Hosting in Cloudflare KV (PNG/JPEG/WebP up to 2 MB) ----
    if (path === '/api/mdm/dpc/app-logo' && method === 'POST') {
      const { uid } = await requireFirebaseUser(request, env);
      const kv = requireKv(env);
      const maxBytes = 2 * 1024 * 1024;
      const contentLen = Number(request.headers.get('content-length') || '0');
      if (contentLen > maxBytes) {
        return jsonResponse({ error: 'App logo image must be 2 MB or smaller.' }, 413);
      }
      const rawBuf = await request.arrayBuffer();
      if (rawBuf.byteLength === 0) {
        return jsonResponse({ error: 'Empty image upload.' }, 400);
      }
      if (rawBuf.byteLength > maxBytes) {
        return jsonResponse({ error: 'App logo image must be 2 MB or smaller.' }, 413);
      }
      const bytes = new Uint8Array(rawBuf);
      const mimeType = detectImageMimeType(bytes);
      if (!mimeType) {
        return jsonResponse(
          { error: 'Unsupported image format. Upload a valid PNG, JPEG, or WebP file.' },
          400
        );
      }
      const publicId = crypto.randomUUID().replace(/-/g, '').toLowerCase();
      const uploadedAtIso = new Date().toISOString();
      const prevId = await kv.get(kAppLogoOwner(uid));
      if (prevId && /^[a-f0-9]{32}$/.test(prevId)) {
        await kv.delete(kAppLogoFile(prevId));
      }
      await kv.put(
        kAppLogoFile(publicId),
        JSON.stringify({
          ownerId: uid,
          mimeType,
          sizeBytes: bytes.byteLength,
          data: bytesToBase64Url(bytes),
          uploadedAtIso,
        })
      );
      await kv.put(kAppLogoOwner(uid), publicId);
      const agentLogoUrl = `${origin}/api/mdm/dpc/app-logo/${publicId}`;
      const current = await getPolicy(kv, uid);
      const updated = sanitizePolicy(uid, {
        ...current,
        agentLogoUrl,
      });
      await kv.put(kPolicy(uid), JSON.stringify(updated));
      return jsonResponse({
        ok: true,
        publicId,
        agentLogoUrl,
        mimeType,
        sizeBytes: bytes.byteLength,
        uploadedAtIso,
      });
    }

    if (path === '/api/mdm/dpc/app-logo' && method === 'DELETE') {
      const { uid } = await requireFirebaseUser(request, env);
      const kv = requireKv(env);
      const prevId = await kv.get(kAppLogoOwner(uid));
      if (prevId && /^[a-f0-9]{32}$/.test(prevId)) {
        await kv.delete(kAppLogoFile(prevId));
      }
      await kv.delete(kAppLogoOwner(uid));
      const current = await getPolicy(kv, uid);
      if (prevId && current.agentLogoUrl.includes(`/api/mdm/dpc/app-logo/${prevId}`)) {
        const updated = sanitizePolicy(uid, { ...current, agentLogoUrl: '' });
        await kv.put(kPolicy(uid), JSON.stringify(updated));
      }
      return jsonResponse({ ok: true });
    }

    const appLogoGetMatch = path.match(/^\/api\/mdm\/dpc\/app-logo\/([a-f0-9]{32})$/);
    if (appLogoGetMatch && method === 'GET') {
      const kv = requireKv(env);
      const publicId = appLogoGetMatch[1];
      const saved = await kvReadJson<{
        mimeType?: string;
        data?: string;
      } | null>(kv, kAppLogoFile(publicId), null);
      if (!saved?.data || !saved?.mimeType) {
        return jsonResponse({ error: 'App logo not found.' }, 404);
      }
      const allowedMimes = ['image/png', 'image/jpeg', 'image/webp'];
      if (!allowedMimes.includes(saved.mimeType)) {
        return jsonResponse({ error: 'Invalid app logo format.' }, 404);
      }
      const bytes = base64UrlToBytes(saved.data);
      const outBuf = new ArrayBuffer(bytes.byteLength);
      new Uint8Array(outBuf).set(bytes);
      return new Response(outBuf, {
        status: 200,
        headers: {
          'Content-Type': saved.mimeType,
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'public, max-age=86400',
        },
      });
    }

    // ---- GitHub Releases APK Sync (Metadata stored in KV; phones download from GitHub CDN) ----
    if (path === '/api/mdm/dpc/github-sync' && method === 'POST') {
      const { uid } = await requireFirebaseUser(request, env);
      const kv = requireKv(env);
      const body = await readJsonBody<{ repo?: unknown; githubToken?: unknown }>(request);
      const rawRepo = typeof body.repo === 'string' ? body.repo.trim() : '';
      const cleanRepo = rawRepo
        .replace(/^https?:\/\/github\.com\//i, '')
        .replace(/\.git$/i, '')
        .replace(/\/+$/, '');
      if (!/^[A-Za-z0-9_.-]{1,64}\/[A-Za-z0-9_.-]{1,100}$/.test(cleanRepo)) {
        return jsonResponse({ error: 'Enter a valid GitHub repo in owner/repo format.' }, 400);
      }
      const ghToken = typeof body.githubToken === 'string' ? body.githubToken.trim() : '';
      const ghHeaders: Record<string, string> = {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'PWX-Global-MDM-Worker',
        'X-GitHub-Api-Version': '2022-11-28',
      };
      if (ghToken) ghHeaders.Authorization = `Bearer ${ghToken}`;

      const relRes = await fetch(`https://api.github.com/repos/${cleanRepo}/releases/latest`, {
        headers: ghHeaders,
      });
      if (!relRes.ok) {
        return jsonResponse(
          {
            error:
              relRes.status === 404
                ? `No GitHub Release found yet for ${cleanRepo}. Wait for the Android APK GitHub Action to finish.`
                : `GitHub API returned HTTP ${relRes.status}.`,
          },
          404
        );
      }
      const relJson = (await relRes.json()) as {
        name?: string;
        body?: string;
        tag_name?: string;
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
      if (!apkAsset || !apkAsset.browser_download_url) {
        return jsonResponse({ error: 'Latest GitHub Release does not contain an .apk asset yet.' }, 404);
      }

      const verMatch =
        relBody.match(/VERSION_CODE:\s*(\d+)/i) ||
        String(relJson.name || '').match(/\(v(\d+)\)/i) ||
        String(relJson.tag_name || '').match(/v(\d+)/i);
      const sigMatch = relBody.match(/SIG_CHECKSUM:\s*([A-Za-z0-9_+/=-]{32,128})/i);
      const pkgMatch = relBody.match(/PKG_CHECKSUM:\s*([A-Za-z0-9_+/=-]{32,128})/i);

      const apk: StoredApkInfo = {
        ownerId: uid,
        publicId: `gh-${cleanRepo.replace('/', '--')}`,
        sizeBytes: apkAsset.size || 0,
        packageChecksum: pkgMatch ? pkgMatch[1] : '',
        signatureChecksum: sigMatch ? sigMatch[1] : '',
        versionCode: verMatch ? Number(verMatch[1]) : 0,
        originalName: apkAsset.name || 'pwx-global-mdm-agent.apk',
        uploadedAtIso: new Date().toISOString(),
        downloadUrl: apkAsset.browser_download_url,
      };
      await kv.put(kApkMeta(uid), JSON.stringify(apk));

      if (apk.versionCode > 0 && apk.downloadUrl.startsWith('https://')) {
        const current = await getPolicy(kv, uid);
        const updated = sanitizePolicy(uid, {
          ...current,
          agentUpdateUrl: apk.downloadUrl,
          agentUpdateVersionCode: apk.versionCode,
        });
        await kv.put(kPolicy(uid), JSON.stringify(updated));
      }

      return jsonResponse({
        ok: true,
        repo: cleanRepo,
        releaseName: relJson.name || relJson.tag_name || 'latest',
        apk,
      });
    }

    if (path === '/api/mdm/dpc/apk/meta' && method === 'GET') {
      const { uid } = await requireFirebaseUser(request, env);
      const kv = requireKv(env);
      const apk = await kvReadJson<StoredApkInfo | null>(kv, kApkMeta(uid), null);
      return jsonResponse({ apk });
    }

    if (path === '/api/mdm/dpc/apk' && method === 'DELETE') {
      const { uid } = await requireFirebaseUser(request, env);
      const kv = requireKv(env);
      await kv.delete(kApkMeta(uid));
      return jsonResponse({ ok: true });
    }

    if (path === '/api/mdm/dpc/apk/upload-token' && method === 'GET') {
      await requireFirebaseUser(request, env);
      return jsonResponse({ token: '', serverUrl: origin });
    }

    if (path === '/api/mdm/dpc/apk' && method === 'POST') {
      await requireFirebaseUser(request, env);
      return jsonResponse(
        {
          error:
            'Cloudflare Workers hosts APKs via GitHub Releases. Click "Sync Latest Build" to pull your latest signed .apk automatically.',
        },
        501
      );
    }

    if (path === '/api/mdm/dpc/github-status' && method === 'POST') {
      await requireFirebaseUser(request, env);
      const body = await readJsonBody<{ repo?: unknown; githubToken?: unknown }>(request);
      const cleanRepo = String(body.repo || '')
        .trim()
        .replace(/^https?:\/\/github\.com\//i, '')
        .replace(/\.git$/i, '')
        .replace(/\/+$/, '');
      if (!/^[A-Za-z0-9_.-]{1,64}\/[A-Za-z0-9_.-]{1,100}$/.test(cleanRepo)) {
        return jsonResponse({ error: 'Enter a valid GitHub repo in owner/repo format.' }, 400);
      }
      const ghToken =
        (typeof body.githubToken === 'string' && body.githubToken.trim()) ||
        (env.GITHUB_TOKEN || '').trim();
      const ghHeaders: Record<string, string> = {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'PWX-Global-MDM-Worker',
        'X-GitHub-Api-Version': '2022-11-28',
      };
      if (ghToken) ghHeaders.Authorization = `Bearer ${ghToken}`;

      const [runsRes, relRes] = await Promise.all([
        fetch(`https://api.github.com/repos/${cleanRepo}/actions/runs?per_page=10`, {
          headers: ghHeaders,
        }),
        fetch(`https://api.github.com/repos/${cleanRepo}/releases/latest`, {
          headers: ghHeaders,
        }),
      ]);

      let latestRun: Record<string, unknown> | null = null;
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

      let latestRelease: Record<string, unknown> | null = null;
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

      return jsonResponse({
        ok: true,
        repo: cleanRepo,
        canTrigger: Boolean(ghToken),
        latestRun,
        latestRelease,
      });
    }

    if (path === '/api/mdm/dpc/github-trigger' && method === 'POST') {
      await requireFirebaseUser(request, env);
      const body = await readJsonBody<{ repo?: unknown; githubToken?: unknown; ref?: unknown }>(
        request
      );
      const cleanRepo = String(body.repo || '')
        .trim()
        .replace(/^https?:\/\/github\.com\//i, '')
        .replace(/\.git$/i, '')
        .replace(/\/+$/, '');
      if (!/^[A-Za-z0-9_.-]{1,64}\/[A-Za-z0-9_.-]{1,100}$/.test(cleanRepo)) {
        return jsonResponse({ error: 'Enter a valid GitHub repo in owner/repo format.' }, 400);
      }
      const ghToken =
        (typeof body.githubToken === 'string' && body.githubToken.trim()) ||
        (env.GITHUB_TOKEN || '').trim();
      if (!ghToken) {
        return jsonResponse(
          {
            needsToken: true,
            actionsUrl: `https://github.com/${cleanRepo}/actions/workflows/build-android-dpc.yml`,
            error:
              'Add a GitHub token with actions:write (in the optional token field or as a Cloudflare Worker secret named GITHUB_TOKEN) to trigger builds in one click, or click "Open GitHub Actions".',
          },
          400
        );
      }
      const ref =
        typeof body.ref === 'string' && /^[A-Za-z0-9._/-]{1,80}$/.test(body.ref.trim())
          ? body.ref.trim()
          : 'main';
      const dispatchRes = await fetch(
        `https://api.github.com/repos/${cleanRepo}/actions/workflows/build-android-dpc.yml/dispatches`,
        {
          method: 'POST',
          headers: {
            Accept: 'application/vnd.github+json',
            Authorization: `Bearer ${ghToken}`,
            'Content-Type': 'application/json',
            'User-Agent': 'PWX-Global-MDM-Worker',
            'X-GitHub-Api-Version': '2022-11-28',
          },
          body: JSON.stringify({ ref }),
        }
      );
      if (!dispatchRes.ok) {
        return jsonResponse(
          {
            error: `GitHub rejected workflow trigger (HTTP ${dispatchRes.status}). Make sure your token has Actions (Read & Write) permission.`,
          },
          dispatchRes.status === 401 || dispatchRes.status === 403 ? 403 : 400
        );
      }
      return jsonResponse({
        ok: true,
        repo: cleanRepo,
        ref,
        actionsUrl: `https://github.com/${cleanRepo}/actions/workflows/build-android-dpc.yml`,
      });
    }

    if (path === '/api/mdm/dpc/agent-project.zip' && method === 'POST') {
      await requireFirebaseUser(request, env);
      return jsonResponse(
        {
          error:
            'Your Android DPC project builds directly on GitHub Actions. Use "Build on GitHub" or "Sync Latest Build" in QR Setup & GitHub Build.',
        },
        501
      );
    }

    return jsonResponse({ error: `API route not found: ${method} ${path}` }, 404);
  } catch (err) {
    return errorResponse(err);
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      return handleApi(request, env, url);
    }
    return env.ASSETS.fetch(request);
  },
};
