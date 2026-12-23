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
  | 'UPDATE_AGENT';

export interface DirectDpcPolicy {
  ownerId: string;
  updatedAtIso: string;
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
  blockUnknownSources: boolean;
  alwaysOnVpnPackage: string;
  alwaysOnVpnLockdown: boolean;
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
  // Updates & Power
  systemUpdateType:
    | 'SYSTEM_UPDATE_TYPE_UNSPECIFIED'
    | 'AUTOMATIC'
    | 'WINDOWED'
    | 'POSTPONE';
  stayOnPluggedIn: boolean;
  // Wallpaper, Kiosk, Apps & Messages
  wallpaperUrl: string;
  kioskPackageName: string;
  kioskDisablePowerMenu: boolean;
  kioskDisableStatusBar: boolean;
  blockedPackages: string[];
  silentInstallApkUrls: string[];
  lockScreenMessage: string;
  shortSupportMessage: string;
  // Silent OTA Agent Self-Update (no re-enrollment needed)
  agentUpdateUrl: string;
  agentUpdateVersionCode: number;
}

export interface DirectDpcCommand {
  id: string;
  ownerId: string;
  deviceId: string;
  type: DirectDpcCommandType;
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
  'UPDATE_AGENT',
]);

const DATA_DIR = path.resolve(process.cwd(), '.data');
const POLICIES_PATH = path.join(DATA_DIR, 'direct-dpc-policies.json');
const COMMANDS_PATH = path.join(DATA_DIR, 'direct-dpc-commands.json');
const HOSTED_APK_DIR = path.join(DATA_DIR, 'hosted-dpc');
const HOSTED_APK_META_PATH = path.join(DATA_DIR, 'hosted-dpc-meta.json');
const DPC_UPLOAD_SECRET_PATH = path.join(DATA_DIR, 'dpc-upload-secret.key');

let loadedPolicies = false;
let loadedCommands = false;
let loadedApks = false;
let cachedUploadSecret: Buffer | null = null;
const policyStore = new Map<string, DirectDpcPolicy>();
const commandStore: DirectDpcCommand[] = [];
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
    for (const [k, v] of policyStore.entries()) {
      obj[k] = v;
    }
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

function sanitizeText(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, maxLen);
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
    blockUnknownSources: true,
    alwaysOnVpnPackage: '',
    alwaysOnVpnLockdown: false,
    cameraDisabled: false,
    usbFileTransferDisabled: false,
    debuggingFeaturesAllowed: false,
    screenCaptureDisabled: false,
    setWallpaperDisabled: false,
    factoryResetDisabled: false,
    installAppsDisabled: false,
    uninstallAppsDisabled: false,
    bluetoothDisabled: false,
    wifiConfigDisabled: false,
    tetheringConfigDisabled: false,
    mountPhysicalMediaDisabled: false,
    safeBootDisabled: false,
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
    wallpaperUrl: '',
    kioskPackageName: '',
    kioskDisablePowerMenu: false,
    kioskDisableStatusBar: false,
    blockedPackages: [],
    silentInstallApkUrls: [],
    lockScreenMessage: '',
    shortSupportMessage: '',
    agentUpdateUrl: '',
    agentUpdateVersionCode: 0,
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

export function saveDirectDpcPolicy(
  ownerId: string,
  input: Record<string, unknown>
): DirectDpcPolicy {
  loadPoliciesOnce();
  const minLen = Number(input.minPasswordLength);
  const maxFail = Number(input.maximumFailedPasswordsForWipe);
  const maxLockSec = Number(input.maximumTimeToLockSeconds);
  const agentVer = Number(input.agentUpdateVersionCode);
  const rawQuality = String(input.passwordQuality || 'NUMERIC_COMPLEX') as DirectDpcPolicy['passwordQuality'];
  const rawLoc = String(input.locationMode || 'LOCATION_MODE_UNSPECIFIED') as DirectDpcPolicy['locationMode'];
  const rawUpdate = String(input.systemUpdateType || 'SYSTEM_UPDATE_TYPE_UNSPECIFIED') as DirectDpcPolicy['systemUpdateType'];

  const apkUrlsRaw = Array.isArray(input.silentInstallApkUrls) ? input.silentInstallApkUrls : [];
  const silentInstallApkUrls = apkUrlsRaw
    .map((u) => sanitizeHttpsUrl(u))
    .filter(Boolean)
    .slice(0, 20);

  const blockedRaw = Array.isArray(input.blockedPackages) ? input.blockedPackages : [];
  const blockedPackages = Array.from(
    new Set(blockedRaw.map((p) => sanitizePackageName(p)).filter(Boolean))
  ).slice(0, 100);

  const policy: DirectDpcPolicy = {
    ownerId,
    updatedAtIso: new Date().toISOString(),
    passwordQuality: VALID_PASSWORD_QUALITIES.has(rawQuality) ? rawQuality : 'NUMERIC_COMPLEX',
    minPasswordLength: Number.isFinite(minLen)
      ? Math.max(4, Math.min(16, Math.round(minLen)))
      : 6,
    maximumFailedPasswordsForWipe: Number.isFinite(maxFail)
      ? Math.max(0, Math.min(100, Math.round(maxFail)))
      : 0,
    maximumTimeToLockSeconds: Number.isFinite(maxLockSec)
      ? Math.max(0, Math.min(86400, Math.round(maxLockSec)))
      : 0,
    blockUnknownSources: input.blockUnknownSources !== false,
    alwaysOnVpnPackage: sanitizePackageName(input.alwaysOnVpnPackage),
    alwaysOnVpnLockdown: Boolean(input.alwaysOnVpnLockdown),
    cameraDisabled: Boolean(input.cameraDisabled),
    usbFileTransferDisabled: Boolean(input.usbFileTransferDisabled),
    debuggingFeaturesAllowed: Boolean(input.debuggingFeaturesAllowed),
    screenCaptureDisabled: Boolean(input.screenCaptureDisabled),
    setWallpaperDisabled: Boolean(input.setWallpaperDisabled),
    factoryResetDisabled: Boolean(input.factoryResetDisabled),
    installAppsDisabled: Boolean(input.installAppsDisabled),
    uninstallAppsDisabled: Boolean(input.uninstallAppsDisabled),
    bluetoothDisabled: Boolean(input.bluetoothDisabled),
    wifiConfigDisabled: Boolean(input.wifiConfigDisabled),
    tetheringConfigDisabled: Boolean(input.tetheringConfigDisabled ?? input.tetheringDisabled),
    mountPhysicalMediaDisabled: Boolean(input.mountPhysicalMediaDisabled),
    safeBootDisabled: Boolean(input.safeBootDisabled),
    outgoingBeamDisabled: Boolean(input.outgoingBeamDisabled),
    smsDisabled: Boolean(input.smsDisabled),
    outgoingCallsDisabled: Boolean(input.outgoingCallsDisabled),
    adjustVolumeDisabled: Boolean(input.adjustVolumeDisabled),
    addUserDisabled: Boolean(input.addUserDisabled),
    removeUserDisabled: Boolean(input.removeUserDisabled),
    modifyAccountsDisabled: Boolean(input.modifyAccountsDisabled),
    statusBarDisabled: Boolean(input.statusBarDisabled),
    locationMode: VALID_LOCATION_MODES.has(rawLoc) ? rawLoc : 'LOCATION_MODE_UNSPECIFIED',
    systemUpdateType: VALID_UPDATE_TYPES.has(rawUpdate)
      ? rawUpdate
      : 'SYSTEM_UPDATE_TYPE_UNSPECIFIED',
    stayOnPluggedIn: Boolean(input.stayOnPluggedIn),
    wallpaperUrl: sanitizeHttpsUrl(input.wallpaperUrl),
    kioskPackageName: sanitizePackageName(input.kioskPackageName),
    kioskDisablePowerMenu: Boolean(input.kioskDisablePowerMenu),
    kioskDisableStatusBar: Boolean(input.kioskDisableStatusBar),
    blockedPackages,
    silentInstallApkUrls,
    lockScreenMessage: sanitizeText(input.lockScreenMessage, 240),
    shortSupportMessage: sanitizeText(input.shortSupportMessage, 200),
    agentUpdateUrl: sanitizeHttpsUrl(input.agentUpdateUrl),
    agentUpdateVersionCode: Number.isFinite(agentVer)
      ? Math.max(0, Math.min(2000000000, Math.round(agentVer)))
      : 0,
  };

  policyStore.set(ownerId, policy);
  persistPolicies();
  return policy;
}

export function enqueueDirectDpcCommand(
  ownerId: string,
  deviceId: string,
  type: DirectDpcCommandType
): DirectDpcCommand {
  loadCommandsOnce();
  const cleanDevice = deviceId.trim().replace(/[^a-zA-Z0-9._:-]/g, '').slice(0, 96);
  if (!cleanDevice || cleanDevice.length < 3) {
    throw new Error('Valid deviceId is required.');
  }
  if (!ALLOWED_DIRECT_DPC_COMMANDS.has(type)) {
    throw new Error('Unsupported DPC command type.');
  }
  const cmd: DirectDpcCommand = {
    id: crypto.randomUUID(),
    ownerId,
    deviceId: cleanDevice,
    type,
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
    .slice(-50)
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
    for (const [k, v] of apkMetaByOwner.entries()) {
      obj[k] = v;
    }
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
  // Every Android .apk is a ZIP archive starting with PK\x03\x04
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
  // Reuse publicId so existing QR codes / OTA links stay stable on re-upload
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
  const originalName = sanitizeText(options?.originalName || 'pwx-global-mdm-agent.apk', 120) || 'pwx-global-mdm-agent.apk';

  const filePath = apkDiskPath(publicId);
  fs.writeFileSync(filePath, apkBuffer);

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

export function resolveHostedDpcApkFile(publicId: string): { filePath: string; meta: HostedDpcApkMeta } | null {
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
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
  } catch {
    // Ignore unlink failure
  }
  apkMetaByOwner.delete(ownerId);
  apkOwnerByPublicId.delete(meta.publicId);
  persistApkMeta();
  return true;
}

function escapeKotlinString(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\$/g, '\\$')
    .replace(/\r?\n/g, ' ');
}

export function buildDirectDpcAgentZip(serverOrigin: string, checkinToken: string): Buffer {
  const cleanOrigin = serverOrigin.trim().replace(/\/+$/, '');
  if (!/^https?:\/\/[a-zA-Z0-9._:-]+$/i.test(cleanOrigin)) {
    throw new Error('Invalid server origin URL.');
  }
  const ktOrigin = escapeKotlinString(cleanOrigin);
  const ktToken = escapeKotlinString(checkinToken.trim());

  const files: Record<string, string> = {
    'settings.gradle.kts': `pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}
dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}
rootProject.name = "PwxGlobalMdmAgent"
include(":app")
`,
    'build.gradle.kts': `plugins {
    id("com.android.application") version "8.5.2" apply false
    id("org.jetbrains.kotlin.android") version "1.9.24" apply false
}
`,
    'gradle.properties': `org.gradle.jvmargs=-Xmx2048m -Dfile.encoding=UTF-8
android.useAndroidX=true
kotlin.code.style=official
android.nonTransitiveRClass=true
`,
    'app/build.gradle.kts': `plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "com.pwxglobal.mdmagent"
    compileSdk = 34

    defaultConfig {
        applicationId = "com.pwxglobal.mdmagent"
        minSdk = 26
        targetSdk = 34
        versionCode = System.getenv("VERSION_CODE")?.toIntOrNull() ?: 1
        versionName = "1.0.\${System.getenv("VERSION_CODE")?.toIntOrNull() ?: 1}"
    }

    val ksPath = System.getenv("KEYSTORE_PATH")
    val ksPass = System.getenv("KEYSTORE_PASSWORD")
    val keyAliasName = System.getenv("KEY_ALIAS")
    val keyPass = System.getenv("KEY_PASSWORD")
    val hasReleaseKeystore = !ksPath.isNullOrBlank() && !ksPass.isNullOrBlank() && !keyAliasName.isNullOrBlank() && !keyPass.isNullOrBlank()

    signingConfigs {
        if (hasReleaseKeystore) {
            create("release") {
                storeFile = file(ksPath!!)
                storePassword = ksPass
                keyAlias = keyAliasName
                keyPassword = keyPass
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            if (hasReleaseKeystore) {
                signingConfig = signingConfigs.getByName("release")
            }
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("androidx.work:work-runtime-ktx:2.9.0")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.8.1")
}
`,
    'app/src/main/AndroidManifest.xml': `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">

    <uses-permission android:name="android.permission.INTERNET" />
    <uses-permission android:name="android.permission.RECEIVE_BOOT_COMPLETED" />
    <uses-permission android:name="android.permission.SET_WALLPAPER" />
    <uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />

    <application
        android:allowBackup="false"
        android:testOnly="false"
        android:label="@string/app_name"
        android:networkSecurityConfig="@xml/network_security_config"
        android:supportsRtl="true"
        android:theme="@style/Theme.AppCompat.Light.NoActionBar">

        <activity
            android:name=".MainActivity"
            android:exported="true">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>

        <activity
            android:name=".ProvisioningModeActivity"
            android:exported="true"
            android:permission="android.permission.BIND_DEVICE_ADMIN">
            <intent-filter>
                <action android:name="android.app.action.GET_PROVISIONING_MODE" />
                <category android:name="android.intent.category.DEFAULT" />
            </intent-filter>
        </activity>

        <activity
            android:name=".PolicyComplianceActivity"
            android:exported="true"
            android:permission="android.permission.BIND_DEVICE_ADMIN">
            <intent-filter>
                <action android:name="android.app.action.ADMIN_POLICY_COMPLIANCE" />
                <category android:name="android.intent.category.DEFAULT" />
            </intent-filter>
        </activity>

        <receiver
            android:name=".PwxDeviceAdminReceiver"
            android:exported="true"
            android:permission="android.permission.BIND_DEVICE_ADMIN">
            <meta-data
                android:name="android.app.device_admin"
                android:resource="@xml/device_admin" />
            <intent-filter>
                <action android:name="android.app.action.DEVICE_ADMIN_ENABLED" />
                <action android:name="android.app.action.PROFILE_PROVISIONING_COMPLETE" />
            </intent-filter>
        </receiver>

        <receiver
            android:name=".PwxBootReceiver"
            android:exported="true">
            <intent-filter>
                <action android:name="android.intent.action.BOOT_COMPLETED" />
                <action android:name="android.intent.action.MY_PACKAGE_REPLACED" />
            </intent-filter>
        </receiver>
    </application>
</manifest>
`,
    'app/src/main/res/values/strings.xml': `<resources>
    <string name="app_name">PWX Global MDM Agent</string>
</resources>
`,
    'app/src/main/res/xml/device_admin.xml': `<device-admin>
    <uses-policies>
        <limit-password />
        <watch-login />
        <reset-password />
        <force-lock />
        <wipe-data />
        <expire-password />
        <encrypted-storage />
        <disable-camera />
    </uses-policies>
</device-admin>
`,
    'app/src/main/res/xml/network_security_config.xml': `<?xml version="1.0" encoding="utf-8"?>
<network-security-config>
    <base-config cleartextTrafficPermitted="false" />
</network-security-config>
`,
    'app/src/main/java/com/pwxglobal/mdmagent/PwxConfig.kt': `package com.pwxglobal.mdmagent

import android.content.Context

object PwxConfig {
    private const val PREFS = "pwx_mdm_prefs"
    private const val KEY_SERVER_URL = "server_url"
    private const val KEY_CHECKIN_TOKEN = "checkin_token"
    private const val KEY_LAST_WALLPAPER = "last_wallpaper_url"
    private const val KEY_LAST_SYNC = "last_sync_iso"
    private const val KEY_LAST_BLOCKED = "last_blocked_packages"
    private const val KEY_LAST_APKS = "last_installed_apks"
    private const val KEY_LAST_UPDATE_ATTEMPT = "last_update_attempt_ver"

    const val DEFAULT_SERVER_URL = "${ktOrigin}"
    const val DEFAULT_CHECKIN_TOKEN = "${ktToken}"

    fun saveProvisioning(context: Context, serverUrl: String?, token: String?) {
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
        if (!serverUrl.isNullOrBlank()) prefs.putString(KEY_SERVER_URL, serverUrl.trim().trimEnd('/'))
        if (!token.isNullOrBlank()) prefs.putString(KEY_CHECKIN_TOKEN, token.trim())
        prefs.apply()
    }

    fun serverUrl(context: Context): String {
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        return prefs.getString(KEY_SERVER_URL, DEFAULT_SERVER_URL) ?: DEFAULT_SERVER_URL
    }

    fun checkinToken(context: Context): String {
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        return prefs.getString(KEY_CHECKIN_TOKEN, DEFAULT_CHECKIN_TOKEN) ?: DEFAULT_CHECKIN_TOKEN
    }

    fun lastWallpaper(context: Context): String =
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_LAST_WALLPAPER, "") ?: ""

    fun setLastWallpaper(context: Context, url: String) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY_LAST_WALLPAPER, url).apply()
    }

    fun lastSync(context: Context): String =
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_LAST_SYNC, "Never") ?: "Never"

    fun setLastSync(context: Context, iso: String) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY_LAST_SYNC, iso).apply()
    }

    fun lastBlocked(context: Context): Set<String> =
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .getStringSet(KEY_LAST_BLOCKED, emptySet())?.toSet() ?: emptySet()

    fun setLastBlocked(context: Context, pkgs: Set<String>) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .putStringSet(KEY_LAST_BLOCKED, pkgs.toSet()).apply()
    }

    fun lastInstalledApks(context: Context): Set<String> =
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .getStringSet(KEY_LAST_APKS, emptySet())?.toSet() ?: emptySet()

    fun setLastInstalledApks(context: Context, urls: Set<String>) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .putStringSet(KEY_LAST_APKS, urls.toSet()).apply()
    }

    fun lastUpdateAttemptVersion(context: Context): Int =
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getInt(KEY_LAST_UPDATE_ATTEMPT, 0)

    fun setLastUpdateAttemptVersion(context: Context, ver: Int) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .putInt(KEY_LAST_UPDATE_ATTEMPT, ver).apply()
    }
}
`,
    'app/src/main/java/com/pwxglobal/mdmagent/PwxDeviceAdminReceiver.kt': `package com.pwxglobal.mdmagent

import android.app.admin.DeviceAdminReceiver
import android.app.admin.DevicePolicyManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.PersistableBundle

class PwxDeviceAdminReceiver : DeviceAdminReceiver() {
    override fun onProfileProvisioningComplete(context: Context, intent: Intent) {
        super.onProfileProvisioningComplete(context, intent)
        val extras = intent.getParcelableExtra<PersistableBundle>(
            DevicePolicyManager.EXTRA_PROVISIONING_ADMIN_EXTRAS_BUNDLE
        )
        if (extras != null) {
            PwxConfig.saveProvisioning(
                context,
                extras.getString("server_url"),
                extras.getString("checkin_token")
            )
        }
        val dpm = context.getSystemService(Context.DEVICE_POLICY_SERVICE) as DevicePolicyManager
        val admin = componentName(context)
        try {
            dpm.setProfileName(admin, "PWX Global Managed Device")
            dpm.setProfileEnabled(admin)
        } catch (_: Exception) {}
        PwxSyncWorker.schedulePeriodic(context)
        PwxSyncWorker.runNow(context)
    }

    override fun onEnabled(context: Context, intent: Intent) {
        super.onEnabled(context, intent)
        PwxSyncWorker.schedulePeriodic(context)
        PwxSyncWorker.runNow(context)
    }

    companion object {
        fun componentName(context: Context): ComponentName =
            ComponentName(context, PwxDeviceAdminReceiver::class.java)
    }
}
`,
    'app/src/main/java/com/pwxglobal/mdmagent/PwxBootReceiver.kt': `package com.pwxglobal.mdmagent

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

class PwxBootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        PwxSyncWorker.schedulePeriodic(context)
        PwxSyncWorker.runNow(context)
    }
}
`,
    'app/src/main/java/com/pwxglobal/mdmagent/PwxPolicyEnforcer.kt': `package com.pwxglobal.mdmagent

import android.app.PendingIntent
import android.app.WallpaperManager
import android.app.admin.DevicePolicyManager
import android.app.admin.SystemUpdatePolicy
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.graphics.BitmapFactory
import android.os.Build
import android.os.UserManager
import android.provider.Settings
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

object PwxPolicyEnforcer {
    fun applyPolicy(context: Context, policy: JSONObject, forceWallpaper: Boolean = false) {
        val dpm = context.getSystemService(Context.DEVICE_POLICY_SERVICE) as DevicePolicyManager
        val admin = PwxDeviceAdminReceiver.componentName(context)
        if (!dpm.isDeviceOwnerApp(context.packageName)) return

        fun toggleRestriction(key: String, disabled: Boolean) {
            try {
                if (disabled) dpm.addUserRestriction(admin, key)
                else dpm.clearUserRestriction(admin, key)
            } catch (_: Exception) {}
        }

        // Passcode, Wipe Attempts & Lock Timeout
        try {
            dpm.setCameraDisabled(admin, policy.optBoolean("cameraDisabled", false))
            dpm.setScreenCaptureDisabled(admin, policy.optBoolean("screenCaptureDisabled", false))
            val minLen = policy.optInt("minPasswordLength", 6).coerceIn(4, 16)
            val quality = policy.optString("passwordQuality", "NUMERIC_COMPLEX")
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                val complexity = when (quality) {
                    "COMPLEX", "ALPHANUMERIC" -> DevicePolicyManager.PASSWORD_COMPLEXITY_HIGH
                    "NUMERIC_COMPLEX", "ALPHABETIC" -> DevicePolicyManager.PASSWORD_COMPLEXITY_MEDIUM
                    "NUMERIC" -> DevicePolicyManager.PASSWORD_COMPLEXITY_LOW
                    else -> when {
                        minLen >= 8 -> DevicePolicyManager.PASSWORD_COMPLEXITY_HIGH
                        minLen >= 6 -> DevicePolicyManager.PASSWORD_COMPLEXITY_MEDIUM
                        else -> DevicePolicyManager.PASSWORD_COMPLEXITY_LOW
                    }
                }
                dpm.setRequiredPasswordComplexity(complexity)
            } else {
                @Suppress("DEPRECATION")
                dpm.setPasswordMinimumLength(admin, minLen)
                @Suppress("DEPRECATION")
                val dpmQuality = when (quality) {
                    "NUMERIC" -> DevicePolicyManager.PASSWORD_QUALITY_NUMERIC
                    "NUMERIC_COMPLEX" -> DevicePolicyManager.PASSWORD_QUALITY_NUMERIC_COMPLEX
                    "ALPHABETIC" -> DevicePolicyManager.PASSWORD_QUALITY_ALPHABETIC
                    "ALPHANUMERIC" -> DevicePolicyManager.PASSWORD_QUALITY_ALPHANUMERIC
                    "COMPLEX" -> DevicePolicyManager.PASSWORD_QUALITY_COMPLEX
                    else -> DevicePolicyManager.PASSWORD_QUALITY_UNSPECIFIED
                }
                @Suppress("DEPRECATION")
                dpm.setPasswordQuality(admin, dpmQuality)
            }

            val maxFailed = policy.optInt("maximumFailedPasswordsForWipe", 0)
            dpm.setMaximumFailedPasswordsForWipe(admin, maxFailed.coerceIn(0, 100))

            val maxLockSec = policy.optInt("maximumTimeToLockSeconds", 0)
            dpm.setMaximumTimeToLock(admin, if (maxLockSec > 0) maxLockSec.toLong() * 1000L else 0L)
        } catch (_: Exception) {}

        // Hardware & System Restrictions (all 21)
        toggleRestriction(UserManager.DISALLOW_USB_FILE_TRANSFER, policy.optBoolean("usbFileTransferDisabled", false))
        toggleRestriction(UserManager.DISALLOW_DEBUGGING_FEATURES, !policy.optBoolean("debuggingFeaturesAllowed", false))
        toggleRestriction(UserManager.DISALLOW_FACTORY_RESET, policy.optBoolean("factoryResetDisabled", false))
        toggleRestriction(UserManager.DISALLOW_INSTALL_APPS, policy.optBoolean("installAppsDisabled", false))
        toggleRestriction(UserManager.DISALLOW_UNINSTALL_APPS, policy.optBoolean("uninstallAppsDisabled", false))
        toggleRestriction(UserManager.DISALLOW_SET_WALLPAPER, policy.optBoolean("setWallpaperDisabled", false))
        toggleRestriction(UserManager.DISALLOW_BLUETOOTH, policy.optBoolean("bluetoothDisabled", false))
        toggleRestriction(UserManager.DISALLOW_CONFIG_WIFI, policy.optBoolean("wifiConfigDisabled", false))
        toggleRestriction(UserManager.DISALLOW_CONFIG_TETHERING, policy.optBoolean("tetheringConfigDisabled", false))
        toggleRestriction(UserManager.DISALLOW_MOUNT_PHYSICAL_MEDIA, policy.optBoolean("mountPhysicalMediaDisabled", false))
        toggleRestriction(UserManager.DISALLOW_SAFE_BOOT, policy.optBoolean("safeBootDisabled", false))
        toggleRestriction(UserManager.DISALLOW_OUTGOING_BEAM, policy.optBoolean("outgoingBeamDisabled", false))
        toggleRestriction(UserManager.DISALLOW_SMS, policy.optBoolean("smsDisabled", false))
        toggleRestriction(UserManager.DISALLOW_OUTGOING_CALLS, policy.optBoolean("outgoingCallsDisabled", false))
        toggleRestriction(UserManager.DISALLOW_ADJUST_VOLUME, policy.optBoolean("adjustVolumeDisabled", false))
        toggleRestriction(UserManager.DISALLOW_ADD_USER, policy.optBoolean("addUserDisabled", false))
        toggleRestriction(UserManager.DISALLOW_REMOVE_USER, policy.optBoolean("removeUserDisabled", false))
        toggleRestriction(UserManager.DISALLOW_MODIFY_ACCOUNTS, policy.optBoolean("modifyAccountsDisabled", false))

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            toggleRestriction(UserManager.DISALLOW_INSTALL_UNKNOWN_SOURCES_GLOBALLY, policy.optBoolean("blockUnknownSources", true))
        } else {
            toggleRestriction(UserManager.DISALLOW_INSTALL_UNKNOWN_SOURCES, policy.optBoolean("blockUnknownSources", true))
        }

        try {
            dpm.setStatusBarDisabled(admin, policy.optBoolean("statusBarDisabled", false))
        } catch (_: Exception) {}

        // Location Mode
        val locMode = policy.optString("locationMode", "LOCATION_MODE_UNSPECIFIED")
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            try {
                when (locMode) {
                    "LOCATION_ENFORCED" -> {
                        dpm.setLocationEnabled(admin, true)
                        toggleRestriction(UserManager.DISALLOW_CONFIG_LOCATION, true)
                    }
                    "LOCATION_DISABLED" -> {
                        dpm.setLocationEnabled(admin, false)
                        toggleRestriction(UserManager.DISALLOW_CONFIG_LOCATION, true)
                    }
                    "LOCATION_USER_CHOICE" -> toggleRestriction(UserManager.DISALLOW_CONFIG_LOCATION, false)
                }
            } catch (_: Exception) {}
        }

        // Always-On VPN
        val vpnPkg = policy.optString("alwaysOnVpnPackage", "").trim()
        val vpnLockdown = policy.optBoolean("alwaysOnVpnLockdown", false)
        try {
            if (vpnPkg.isNotEmpty()) {
                dpm.setAlwaysOnVpnPackage(admin, vpnPkg, vpnLockdown)
            } else {
                dpm.setAlwaysOnVpnPackage(admin, null, false)
            }
        } catch (_: Exception) {}

        // System Updates & Stay-On Power
        try {
            when (policy.optString("systemUpdateType", "SYSTEM_UPDATE_TYPE_UNSPECIFIED")) {
                "AUTOMATIC" -> dpm.setSystemUpdatePolicy(admin, SystemUpdatePolicy.createAutomaticInstallPolicy())
                "WINDOWED" -> dpm.setSystemUpdatePolicy(admin, SystemUpdatePolicy.createWindowedInstallPolicy(120, 300))
                "POSTPONE" -> dpm.setSystemUpdatePolicy(admin, SystemUpdatePolicy.createPostponeInstallPolicy())
            }
        } catch (_: Exception) {}

        try {
            val stayOn = policy.optBoolean("stayOnPluggedIn", false)
            dpm.setGlobalSetting(admin, Settings.Global.STAY_ON_WHILE_PLUGGED_IN, if (stayOn) "7" else "0")
        } catch (_: Exception) {}

        // Lock Screen & Support Messages
        val lockMsg = policy.optString("lockScreenMessage", "")
        val supportMsg = policy.optString("shortSupportMessage", "")
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            try {
                dpm.setDeviceOwnerLockScreenInfo(admin, lockMsg.ifBlank { null })
                dpm.setShortSupportMessage(admin, supportMsg.ifBlank { null })
            } catch (_: Exception) {}
        }

        // Kiosk Mode & Features (automatically clears when blanked)
        val kioskPkg = policy.optString("kioskPackageName", "").trim()
        try {
            if (kioskPkg.isNotEmpty()) {
                dpm.setLockTaskPackages(admin, arrayOf(kioskPkg, context.packageName))
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                    var features = DevicePolicyManager.LOCK_TASK_FEATURE_NONE
                    if (!policy.optBoolean("kioskDisablePowerMenu", false)) {
                        features = features or DevicePolicyManager.LOCK_TASK_FEATURE_GLOBAL_ACTIONS
                    }
                    if (!policy.optBoolean("kioskDisableStatusBar", false)) {
                        features = features or DevicePolicyManager.LOCK_TASK_FEATURE_SYSTEM_INFO
                    }
                    dpm.setLockTaskFeatures(admin, features)
                }
            } else {
                dpm.setLockTaskPackages(admin, emptyArray())
            }
        } catch (_: Exception) {}

        // Blocked Apps (hide new ones AND unhide removed ones without re-enrolling)
        val newBlocked = mutableSetOf<String>()
        val blocked = policy.optJSONArray("blockedPackages")
        if (blocked != null) {
            for (i in 0 until blocked.length()) {
                val pkg = blocked.optString(i, "").trim()
                if (pkg.isNotEmpty() && pkg != context.packageName) {
                    newBlocked.add(pkg)
                }
            }
        }
        val prevBlocked = PwxConfig.lastBlocked(context)
        for (pkg in prevBlocked - newBlocked) {
            try {
                dpm.setApplicationHidden(admin, pkg, false)
            } catch (_: Exception) {}
        }
        for (pkg in newBlocked) {
            try {
                dpm.setApplicationHidden(admin, pkg, true)
            } catch (_: Exception) {}
        }
        PwxConfig.setLastBlocked(context, newBlocked)

        // Custom Wallpaper across ALL Android brands
        val wallpaperUrl = policy.optString("wallpaperUrl", "").trim()
        if (wallpaperUrl.startsWith("https://") && (forceWallpaper || wallpaperUrl != PwxConfig.lastWallpaper(context))) {
            if (applyWallpaperFromUrl(context, wallpaperUrl)) {
                PwxConfig.setLastWallpaper(context, wallpaperUrl)
            }
        }

        // Auto-install newly added silent APK URLs (no re-enrollment needed)
        val apkUrlsArr = policy.optJSONArray("silentInstallApkUrls")
        if (apkUrlsArr != null) {
            val desiredUrls = mutableSetOf<String>()
            val newUrls = JSONArray()
            val alreadyInstalled = PwxConfig.lastInstalledApks(context)
            for (i in 0 until apkUrlsArr.length()) {
                val u = apkUrlsArr.optString(i, "").trim()
                if (u.startsWith("https://")) {
                    desiredUrls.add(u)
                    if (!alreadyInstalled.contains(u)) {
                        newUrls.put(u)
                    }
                }
            }
            if (newUrls.length() > 0) {
                val okUrls = installApks(context, newUrls)
                PwxConfig.setLastInstalledApks(context, (alreadyInstalled.intersect(desiredUrls)) + okUrls)
            } else {
                PwxConfig.setLastInstalledApks(context, alreadyInstalled.intersect(desiredUrls))
            }
        }

        // Silent OTA Agent Self-Update (same signing key + higher versionCode = zero re-enroll)
        val updateUrl = policy.optString("agentUpdateUrl", "").trim()
        val updateVer = policy.optInt("agentUpdateVersionCode", 0)
        if (updateUrl.startsWith("https://") && updateVer > 0) {
            selfUpdateAgentIfNeeded(context, updateUrl, updateVer, force = false)
        }
    }

    fun applyWallpaperFromUrl(context: Context, imageUrl: String): Boolean {
        return try {
            val conn = (URL(imageUrl).openConnection() as HttpURLConnection).apply {
                connectTimeout = 10000
                readTimeout = 15000
                instanceFollowRedirects = true
            }
            conn.inputStream.use { stream ->
                val bitmap = BitmapFactory.decodeStream(stream) ?: return false
                val wm = WallpaperManager.getInstance(context)
                wm.setBitmap(bitmap)
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                    wm.setBitmap(bitmap, null, true, WallpaperManager.FLAG_LOCK)
                }
                true
            }
        } catch (_: Exception) {
            false
        }
    }

    fun currentVersionCode(context: Context): Int {
        return try {
            val info = context.packageManager.getPackageInfo(context.packageName, 0)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                info.longVersionCode.toInt()
            } else {
                @Suppress("DEPRECATION")
                info.versionCode
            }
        } catch (_: Exception) {
            1
        }
    }

    fun installApks(context: Context, urls: JSONArray?): Set<String> {
        val succeeded = mutableSetOf<String>()
        if (urls == null) return succeeded
        val installer = context.packageManager.packageInstaller
        for (i in 0 until urls.length()) {
            val apkUrl = urls.optString(i, "").trim()
            if (!apkUrl.startsWith("https://")) continue
            try {
                val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL)
                val sessionId = installer.createSession(params)
                installer.openSession(sessionId).use { session ->
                    val conn = (URL(apkUrl).openConnection() as HttpURLConnection).apply {
                        connectTimeout = 10000
                        readTimeout = 60000
                        instanceFollowRedirects = true
                    }
                    conn.inputStream.use { input ->
                        session.openWrite("pwx_$i.apk", 0, -1).use { out ->
                            input.copyTo(out)
                            session.fsync(out)
                        }
                    }
                    val intent = Intent(context, MainActivity::class.java)
                    val pi = PendingIntent.getActivity(
                        context,
                        sessionId,
                        intent,
                        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE
                    )
                    session.commit(pi.intentSender)
                }
                succeeded.add(apkUrl)
            } catch (_: Exception) {}
        }
        return succeeded
    }

    fun selfUpdateAgentIfNeeded(context: Context, updateUrl: String, targetVersionCode: Int, force: Boolean) {
        if (!updateUrl.startsWith("https://")) return
        val curVer = currentVersionCode(context)
        if (!force && (targetVersionCode <= curVer || PwxConfig.lastUpdateAttemptVersion(context) == targetVersionCode)) {
            return
        }
        PwxConfig.setLastUpdateAttemptVersion(context, targetVersionCode)
        val arr = JSONArray().apply { put(updateUrl) }
        installApks(context, arr)
    }

    fun executeCommand(context: Context, commandType: String, policy: JSONObject?) {
        val dpm = context.getSystemService(Context.DEVICE_POLICY_SERVICE) as DevicePolicyManager
        val admin = PwxDeviceAdminReceiver.componentName(context)
        if (!dpm.isDeviceOwnerApp(context.packageName)) return
        when (commandType) {
            "LOCK" -> try { dpm.lockNow() } catch (_: Exception) {}
            "REBOOT" -> if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                try { dpm.reboot(admin) } catch (_: Exception) {}
            }
            "WIPE" -> try { dpm.wipeData(0) } catch (_: Exception) {}
            "SET_WALLPAPER" -> if (policy != null) applyPolicy(context, policy, forceWallpaper = true)
            "REFRESH_POLICY" -> if (policy != null) applyPolicy(context, policy, forceWallpaper = false)
            "INSTALL_APKS" -> {
                val installed = installApks(context, policy?.optJSONArray("silentInstallApkUrls"))
                if (installed.isNotEmpty()) {
                    PwxConfig.setLastInstalledApks(context, PwxConfig.lastInstalledApks(context) + installed)
                }
            }
            "UPDATE_AGENT" -> {
                val url = policy?.optString("agentUpdateUrl", "")?.trim() ?: ""
                val ver = policy?.optInt("agentUpdateVersionCode", 0) ?: 0
                if (url.startsWith("https://")) {
                    selfUpdateAgentIfNeeded(context, url, ver, force = true)
                }
            }
        }
    }
}
`,
    'app/src/main/java/com/pwxglobal/mdmagent/PwxSyncWorker.kt': `package com.pwxglobal.mdmagent

import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.BatteryManager
import android.os.Build
import android.provider.Settings
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import org.json.JSONObject
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL
import java.time.Instant
import java.util.concurrent.TimeUnit

class PwxSyncWorker(
    appContext: Context,
    params: WorkerParameters
) : CoroutineWorker(appContext, params) {

    @SuppressLint("HardwareIds")
    override suspend fun doWork(): Result {
        val serverUrl = PwxConfig.serverUrl(applicationContext)
        val token = PwxConfig.checkinToken(applicationContext)
        if (!serverUrl.startsWith("http") || token.isBlank()) return Result.failure()

        val deviceId = Settings.Secure.getString(
            applicationContext.contentResolver,
            Settings.Secure.ANDROID_ID
        ) ?: "android-device"

        val batteryIntent = applicationContext.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        val level = batteryIntent?.getIntExtra(BatteryManager.EXTRA_LEVEL, -1) ?: -1
        val scale = batteryIntent?.getIntExtra(BatteryManager.EXTRA_SCALE, -1) ?: -1
        val batteryPct = if (level >= 0 && scale > 0) (level * 100) / scale else JSONObject.NULL

        val body = JSONObject().apply {
            put("deviceId", deviceId)
            put("deviceName", "\${Build.MANUFACTURER} \${Build.MODEL}")
            put("platform", "Android")
            put("osVersion", "Android \${Build.VERSION.RELEASE} (API \${Build.VERSION.SDK_INT})")
            put("model", "\${Build.MANUFACTURER} \${Build.MODEL}")
            put("serialNumber", deviceId)
            put("diskEncrypted", true)
            put("passcodeCompliant", true)
            put("batteryPct", batteryPct)
            put("agentVersionCode", PwxPolicyEnforcer.currentVersionCode(applicationContext))
        }

        return try {
            val conn = (URL("\$serverUrl/api/mdm/dpc/sync").openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                connectTimeout = 10000
                readTimeout = 15000
                doOutput = true
                setRequestProperty("Authorization", "Bearer \$token")
                setRequestProperty("Content-Type", "application/json")
            }
            OutputStreamWriter(conn.outputStream).use { it.write(body.toString()) }
            val code = conn.responseCode
            if (code !in 200..299) return Result.retry()

            val respText = conn.inputStream.bufferedReader().use { it.readText() }
            val resp = JSONObject(respText)
            val policy = resp.optJSONObject("policy")
            if (policy != null) {
                PwxPolicyEnforcer.applyPolicy(applicationContext, policy)
            }
            val commands = resp.optJSONArray("pendingCommands")
            if (commands != null) {
                for (i in 0 until commands.length()) {
                    val cmd = commands.optJSONObject(i) ?: continue
                    PwxPolicyEnforcer.executeCommand(
                        applicationContext,
                        cmd.optString("type", ""),
                        policy
                    )
                }
            }
            PwxConfig.setLastSync(applicationContext, Instant.now().toString())
            Result.success()
        } catch (_: Exception) {
            Result.retry()
        }
    }

    companion object {
        private const val PERIODIC_WORK_NAME = "pwx_mdm_periodic_sync"

        fun schedulePeriodic(context: Context) {
            val constraints = Constraints.Builder()
                .setRequiredNetworkType(NetworkType.CONNECTED)
                .build()
            val req = PeriodicWorkRequestBuilder<PwxSyncWorker>(15, TimeUnit.MINUTES)
                .setConstraints(constraints)
                .build()
            WorkManager.getInstance(context).enqueueUniquePeriodicWork(
                PERIODIC_WORK_NAME,
                ExistingPeriodicWorkPolicy.KEEP,
                req
            )
        }

        fun runNow(context: Context) {
            val req = OneTimeWorkRequestBuilder<PwxSyncWorker>().build()
            WorkManager.getInstance(context).enqueue(req)
        }
    }
}
`,
    'app/src/main/java/com/pwxglobal/mdmagent/MainActivity.kt': `package com.pwxglobal.mdmagent

import android.app.admin.DevicePolicyManager
import android.content.Context
import android.os.Bundle
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity

class MainActivity : AppCompatActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val dpm = getSystemService(Context.DEVICE_POLICY_SERVICE) as DevicePolicyManager
        val isOwner = dpm.isDeviceOwnerApp(packageName)

        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(48, 80, 48, 48)
        }
        val title = TextView(this).apply {
            text = "PWX Global MDM Agent"
            textSize = 22f
        }
        val status = TextView(this).apply {
            text = "Device Owner: \${if (isOwner) "Active" else "Not provisioned"}\\n" +
                "Agent VersionCode: \${PwxPolicyEnforcer.currentVersionCode(this@MainActivity)}\\n" +
                "Server: \${PwxConfig.serverUrl(this@MainActivity)}\\n" +
                "Last Sync: \${PwxConfig.lastSync(this@MainActivity)}"
            setPadding(0, 24, 0, 32)
        }
        val syncBtn = Button(this).apply {
            text = "Sync Policy Now"
            setOnClickListener {
                PwxSyncWorker.runNow(this@MainActivity)
                status.text = "Sync triggered! Wait a moment and reopen to check status."
            }
        }
        root.addView(title)
        root.addView(status)
        root.addView(syncBtn)
        setContentView(root)
    }
}
`,
    'app/src/main/java/com/pwxglobal/mdmagent/ProvisioningModeActivity.kt': `package com.pwxglobal.mdmagent

import android.app.Activity
import android.app.admin.DevicePolicyManager
import android.content.Intent
import android.os.Bundle
import android.os.PersistableBundle

class ProvisioningModeActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val extras = intent.getParcelableExtra<PersistableBundle>(
            DevicePolicyManager.EXTRA_PROVISIONING_ADMIN_EXTRAS_BUNDLE
        )
        if (extras != null) {
            PwxConfig.saveProvisioning(
                this,
                extras.getString("server_url"),
                extras.getString("checkin_token")
            )
        }
        val reply = Intent().apply {
            putExtra(
                DevicePolicyManager.EXTRA_PROVISIONING_MODE,
                DevicePolicyManager.PROVISIONING_MODE_FULLY_MANAGED_DEVICE
            )
        }
        setResult(Activity.RESULT_OK, reply)
        finish()
    }
}
`,
    'app/src/main/java/com/pwxglobal/mdmagent/PolicyComplianceActivity.kt': `package com.pwxglobal.mdmagent

import android.app.Activity
import android.app.admin.DevicePolicyManager
import android.content.Context
import android.os.Bundle
import android.os.PersistableBundle

class PolicyComplianceActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val extras = intent.getParcelableExtra<PersistableBundle>(
            DevicePolicyManager.EXTRA_PROVISIONING_ADMIN_EXTRAS_BUNDLE
        )
        if (extras != null) {
            PwxConfig.saveProvisioning(
                this,
                extras.getString("server_url"),
                extras.getString("checkin_token")
            )
        }
        val dpm = getSystemService(Context.DEVICE_POLICY_SERVICE) as DevicePolicyManager
        if (dpm.isDeviceOwnerApp(packageName)) {
            PwxSyncWorker.schedulePeriodic(this)
            PwxSyncWorker.runNow(this)
        }
        setResult(Activity.RESULT_OK)
        finish()
    }
}
`,
    '.github/workflows/build-apk.yml': `name: Build PWX Global MDM Agent APK
on:
  workflow_dispatch:
  push:
    branches: [ main ]

permissions:
  contents: write

jobs:
  build:
    runs-on: ubuntu-latest
    timeout-minutes: 15
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-java@v4
        with:
          distribution: temurin
          java-version: '17'
      - uses: gradle/actions/setup-gradle@v4
        with:
          gradle-version: '8.7'
      - name: Accept Android SDK Licenses
        run: |
          if [ -n "$ANDROID_HOME" ] && [ -x "$ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager" ]; then
            yes | "$ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager" --licenses > /dev/null || true
          fi
      - name: Restore Persistent Signing Keystore (optional secrets for OTA updates)
        id: keystore
        env:
          KEYSTORE_BASE64: \${{ secrets.KEYSTORE_BASE64 }}
          KEYSTORE_PASSWORD: \${{ secrets.KEYSTORE_PASSWORD }}
          KEY_ALIAS: \${{ secrets.KEY_ALIAS }}
          KEY_PASSWORD: \${{ secrets.KEY_PASSWORD }}
        run: |
          if [ -n "$KEYSTORE_BASE64" ] && [ -n "$KEYSTORE_PASSWORD" ] && [ -n "$KEY_ALIAS" ] && [ -n "$KEY_PASSWORD" ]; then
            echo "$KEYSTORE_BASE64" | base64 -d > "$RUNNER_TEMP/pwx-release.jks"
            echo "signed=true" >> "$GITHUB_OUTPUT"
            echo "Using persistent release keystore (supports silent OTA self-updates without re-enrolling!)."
          else
            echo "signed=false" >> "$GITHUB_OUTPUT"
            echo "No KEYSTORE_BASE64 secrets set — building debug APK. Add KEYSTORE_BASE64/KEYSTORE_PASSWORD/KEY_ALIAS/KEY_PASSWORD secrets once to enable silent OTA agent upgrades with no re-enrollment."
          fi
      - name: Build APK
        env:
          VERSION_CODE: \${{ github.run_number }}
          KEYSTORE_PATH: \${{ runner.temp }}/pwx-release.jks
          KEYSTORE_PASSWORD: \${{ secrets.KEYSTORE_PASSWORD }}
          KEY_ALIAS: \${{ secrets.KEY_ALIAS }}
          KEY_PASSWORD: \${{ secrets.KEY_PASSWORD }}
        run: |
          if [ "\${{ steps.keystore.outputs.signed }}" = "true" ]; then
            gradle assembleRelease --no-daemon --stacktrace
            echo "APK_PATH=app/build/outputs/apk/release/app-release.apk" >> "$GITHUB_ENV"
          else
            gradle assembleDebug --no-daemon --stacktrace
            echo "APK_PATH=app/build/outputs/apk/debug/app-debug.apk" >> "$GITHUB_ENV"
          fi
      - name: Print VersionCode & Provisioning SHA-256 Checksum
        run: |
          echo "=== VERSION_CODE ==="
          echo "\${{ github.run_number }}"
          echo "=== PROVISIONING_DEVICE_ADMIN_SIGNATURE_CHECKSUM ==="
          APKSIGNER="$(find "$ANDROID_HOME/build-tools" -name apksigner 2>/dev/null | sort -V | tail -n1 || true)"
          if [ -n "$APKSIGNER" ]; then
            HEX="$("$APKSIGNER" verify --print-certs "$APK_PATH" | awk -F': ' '/SHA-256 digest/ {print $2; exit}' | tr -d ':')"
          else
            HEX="$(keytool -printcert -jarfile "$APK_PATH" | awk '/SHA256:/ {gsub(":", "", $2); print $2; exit}')"
          fi
          echo "$HEX" | xxd -r -p | base64 -w0 | tr '+/' '-_' | tr -d '='
          echo ""
      - uses: actions/upload-artifact@v4
        with:
          name: pwx-global-mdm-agent-apk
          path: \${{ env.APK_PATH }}
      - name: Publish Latest Release APK (Direct HTTPS URL)
        uses: softprops/action-gh-release@v2
        if: github.ref == 'refs/heads/main'
        with:
          tag_name: latest
          name: PWX Global MDM Agent (Latest v\${{ github.run_number }})
          body: "Automated build v\${{ github.run_number }}. Paste the asset URL into PWX Global MDM -> Direct Android MDM -> Agent OTA Update URL."
          files: \${{ env.APK_PATH }}
          make_latest: true
`,
    'README.md': `# PWX Global Direct Android MDM Agent

Zero Google Cloud quota. Works on every Android 8+ device (Pixel, Samsung, Lenovo, Motorola, etc.) via standard Android Device Owner QR provisioning.

## Quick Build (No Android Studio Needed)
1. Push this folder to a **GitHub repo** (keep the repo public or host the APK on a public HTTPS URL).
2. Open **Actions → Build PWX Global MDM Agent APK** (runs automatically on push to \`main\`).
3. GitHub automatically publishes the built APK to **Releases → \`latest\`** and prints:
   - **\`VERSION_CODE\`** (auto-increments on every build!)
   - **\`PROVISIONING_DEVICE_ADMIN_SIGNATURE_CHECKSUM\`**
4. Paste the Release APK HTTPS URL and checksum into **PWX Global MDM → Direct Android MDM (No Quota)** to generate your live enrollment QR code.

## Never Re-Enroll Again (Live Policy Sync + Silent OTA Agent Updates)
- **All Policy Changes Sync Automatically**: Restrictions, password rules, wallpaper, kiosk mode (and clearing kiosk), blocked apps (hide + unhide), and newly added silent APK URLs apply automatically on every 15-minute check-in (or instantly via **Sync**) — no re-enrollment ever.
- **Silent OTA Self-Updates for New Agent Code**:
  1. Generate a signing keystore **once** on any computer:
     \`keytool -genkeypair -v -keystore pwx-release.jks -alias pwx -keyalg RSA -keysize 2048 -validity 10000\`
  2. Base64-encode it (\`base64 -w0 pwx-release.jks\`) and save 4 GitHub repo secrets: \`KEYSTORE_BASE64\`, \`KEYSTORE_PASSWORD\`, \`KEY_ALIAS\`, \`KEY_PASSWORD\`.
  3. Every future GitHub build keeps the **exact same signature** and bumps \`VERSION_CODE\` automatically.
  4. Paste the new Release APK HTTPS URL + \`VERSION_CODE\` into **Silent Agent OTA Update** in PWX Global MDM — every enrolled phone silently updates itself in the background with zero prompts and zero re-enrollment.

## Enroll Any Android Device as Device Owner
- **QR Code (Android 8–15)**: Factory-reset the phone, tap the Welcome screen **6 times** to open the QR scanner, and scan your PWX Global QR code.
- **Or via ADB (no factory reset, if no accounts are signed in yet)**:
  \`adb install -r app-release.apk\`
  \`adb shell dpm set-device-owner com.pwxglobal.mdmagent/.PwxDeviceAdminReceiver\`
- Includes Android 12+ \`GET_PROVISIONING_MODE\` (\`PROVISIONING_MODE_FULLY_MANAGED_DEVICE\`) and \`ADMIN_POLICY_COMPLIANCE\` handlers with \`testOnly="false"\`, so full **Device Owner** provisioning completes cleanly.
- Syncs directly with **${cleanOrigin}**.
`,
  };

  const buffers: Record<string, Buffer> = {};
  for (const [name, content] of Object.entries(files)) {
    buffers[name] = Buffer.from(content, 'utf8');
  }
  return createZipBuffer(buffers);
}
