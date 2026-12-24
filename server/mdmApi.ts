import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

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

const DATA_DIR = path.resolve(process.cwd(), '.data');
const CHECKIN_STORE_PATH = path.join(DATA_DIR, 'mdm-checkins.json');
const CHECKIN_SECRET_PATH = path.join(DATA_DIR, 'mdm-checkin-secret.key');

let cachedSecret: Buffer | null = null;
let loaded = false;
const checkinStore = new Map<string, MdmCheckinRecord>();

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function getCheckinSecret(): Buffer {
  if (cachedSecret) return cachedSecret;
  const fromEnv = process.env.MDM_CHECKIN_SECRET?.trim();
  if (fromEnv && fromEnv.length >= 16) {
    cachedSecret = crypto.createHash('sha256').update(fromEnv).digest();
    return cachedSecret;
  }
  try {
    ensureDataDir();
    if (fs.existsSync(CHECKIN_SECRET_PATH)) {
      const hex = fs.readFileSync(CHECKIN_SECRET_PATH, 'utf8').trim();
      if (/^[0-9a-f]{64}$/i.test(hex)) {
        cachedSecret = Buffer.from(hex, 'hex');
        return cachedSecret;
      }
    }
    const generated = crypto.randomBytes(32);
    fs.writeFileSync(CHECKIN_SECRET_PATH, generated.toString('hex'), { mode: 0o600 });
    cachedSecret = generated;
    return cachedSecret;
  } catch {
    cachedSecret = crypto.randomBytes(32);
    return cachedSecret;
  }
}

function loadCheckinsOnce(): void {
  if (loaded) return;
  loaded = true;
  try {
    if (fs.existsSync(CHECKIN_STORE_PATH)) {
      const raw = fs.readFileSync(CHECKIN_STORE_PATH, 'utf8');
      const parsed = JSON.parse(raw) as Record<string, MdmCheckinRecord>;
      for (const [k, v] of Object.entries(parsed)) {
        if (v && typeof v.ownerId === 'string' && typeof v.deviceId === 'string') {
          checkinStore.set(k, v);
        }
      }
    }
  } catch {
    // Ignore corrupt file
  }
}

function persistCheckins(): void {
  try {
    ensureDataDir();
    const obj: Record<string, MdmCheckinRecord> = {};
    for (const [k, v] of checkinStore.entries()) {
      obj[k] = v;
    }
    fs.writeFileSync(CHECKIN_STORE_PATH, JSON.stringify(obj, null, 2), 'utf8');
  } catch {
    // Best-effort persistence
  }
}

export function mintMdmCheckinToken(ownerId: string): string {
  const cleanOwner = ownerId.trim();
  if (!cleanOwner || cleanOwner.length > 128) {
    throw new Error('Invalid ownerId for check-in token.');
  }
  const encodedOwner = Buffer.from(cleanOwner, 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getCheckinSecret())
    .update(`mdm-checkin:${encodedOwner}`)
    .digest('base64url');
  return `${encodedOwner}.${sig}`;
}

export function verifyMdmCheckinToken(token: string): string | null {
  const parts = token.trim().split('.');
  if (parts.length !== 2) return null;
  const [encodedOwner, providedSig] = parts;
  if (!encodedOwner || !providedSig) return null;
  const expectedSig = crypto
    .createHmac('sha256', getCheckinSecret())
    .update(`mdm-checkin:${encodedOwner}`)
    .digest('base64url');
  const a = Buffer.from(providedSig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }
  const ownerId = Buffer.from(encodedOwner, 'base64url').toString('utf8').trim();
  return ownerId || null;
}

const VALID_PLATFORMS = new Set<MdmCheckinRecord['platform']>([
  'Android',
  'iOS',
  'macOS',
  'Windows',
  'Linux',
]);

function safeText(input: unknown, fallback: string, maxLen: number): string {
  if (typeof input !== 'string') return fallback;
  const cleaned = input.replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
  return (cleaned || fallback).slice(0, maxLen);
}

export function recordMdmCheckin(
  ownerId: string,
  body: Record<string, unknown>,
  requestIp: string
): MdmCheckinRecord {
  loadCheckinsOnce();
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

  checkinStore.set(`${ownerId}::${deviceId}`, record);
  persistCheckins();
  return record;
}

export function listMdmCheckins(ownerId: string): MdmCheckinRecord[] {
  loadCheckinsOnce();
  const rows: MdmCheckinRecord[] = [];
  for (const record of checkinStore.values()) {
    if (record.ownerId === ownerId) {
      rows.push(record);
    }
  }
  return rows.sort((a, b) => b.lastCheckInIso.localeCompare(a.lastCheckInIso));
}

// ============================================================================
// Android Management API Validation Helpers
// ============================================================================

export function isValidEnterpriseName(name: string): boolean {
  return /^enterprises\/[a-zA-Z0-9_-]{3,80}$/.test(name.trim());
}

export function isValidDeviceName(name: string): boolean {
  return /^enterprises\/[a-zA-Z0-9_-]{3,80}\/devices\/[a-zA-Z0-9_-]{3,80}$/.test(name.trim());
}

export function isValidPolicyName(name: string): boolean {
  return /^enterprises\/[a-zA-Z0-9_-]{3,80}\/policies\/[a-zA-Z0-9._-]{1,64}$/.test(name.trim());
}

export function sanitizePolicyId(raw: string): string {
  const cleaned = raw.trim().toLowerCase().replace(/[^a-z0-9._-]/g, '-').slice(0, 64);
  return cleaned || 'default';
}

export const ALLOWED_ANDROID_COMMANDS = new Set([
  'LOCK',
  'REBOOT',
  'RESET_PASSWORD',
  'START_LOST_MODE',
  'STOP_LOST_MODE',
  'RELINQUISH_OWNERSHIP',
]);

// ============================================================================
// Apple Configuration Profile (.mobileconfig) XML Generator
// ============================================================================

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export interface AppleProfileOptions {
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

export function buildAppleMobileConfigXml(opts: AppleProfileOptions): string {
  const org = safeText(opts.organization, 'PWX Global', 80);
  const displayName = safeText(opts.displayName, 'PWX Global MDM Baseline', 80);
  const rawPrefix = safeText(opts.identifierPrefix, 'com.pwxglobal.mdm', 64)
    .toLowerCase()
    .replace(/[^a-z0-9.-]/g, '');
  const prefix = rawPrefix || 'com.pwxglobal.mdm';

  const payloads: string[] = [];

  if (opts.requirePasscode) {
    const minLen = Math.max(4, Math.min(16, Math.round(opts.minPasscodeLength || 6)));
    const maxIdle = Math.max(1, Math.min(60, Math.round(opts.maxInactivityMinutes || 5)));
    payloads.push(`    <dict>
      <key>PayloadType</key>
      <string>com.apple.mobiledevice.passwordpolicy</string>
      <key>PayloadVersion</key>
      <integer>1</integer>
      <key>PayloadIdentifier</key>
      <string>${escapeXml(prefix)}.passcode</string>
      <key>PayloadUUID</key>
      <string>${crypto.randomUUID().toUpperCase()}</string>
      <key>PayloadDisplayName</key>
      <string>Passcode Policy</string>
      <key>forcePIN</key>
      <true/>
      <key>allowSimple</key>
      <false/>
      <key>minLength</key>
      <integer>${minLen}</integer>
      <key>maxInactivity</key>
      <integer>${maxIdle}</integer>
      <key>maxFailedAttempts</key>
      <integer>10</integer>
    </dict>`);
  }

  payloads.push(`    <dict>
      <key>PayloadType</key>
      <string>com.apple.applicationaccess</string>
      <key>PayloadVersion</key>
      <integer>1</integer>
      <key>PayloadIdentifier</key>
      <string>${escapeXml(prefix)}.restrictions</string>
      <key>PayloadUUID</key>
      <string>${crypto.randomUUID().toUpperCase()}</string>
      <key>PayloadDisplayName</key>
      <string>Device Restrictions</string>
      <key>allowCamera</key>
      ${opts.disableCamera ? '<false/>' : '<true/>'}
      <key>allowAppInstallation</key>
      ${opts.disableAppInstall ? '<false/>' : '<true/>'}
      <key>forceEncryptedBackup</key>
      ${opts.requireEncryptedBackup ? '<true/>' : '<false/>'}
      <key>allowUntrustedTLSPrompt</key>
      <false/>
    </dict>`);

  const ssid = safeText(opts.wifiSsid, '', 64);
  if (ssid) {
    const wifiPass = safeText(opts.wifiPassword, '', 64);
    payloads.push(`    <dict>
      <key>PayloadType</key>
      <string>com.apple.wifi.managed</string>
      <key>PayloadVersion</key>
      <integer>1</integer>
      <key>PayloadIdentifier</key>
      <string>${escapeXml(prefix)}.wifi</string>
      <key>PayloadUUID</key>
      <string>${crypto.randomUUID().toUpperCase()}</string>
      <key>PayloadDisplayName</key>
      <string>Managed Wi-Fi (${escapeXml(ssid)})</string>
      <key>SSID_STR</key>
      <string>${escapeXml(ssid)}</string>
      <key>AutoJoin</key>
      <true/>
      <key>EncryptionType</key>
      <string>${wifiPass ? 'WPA2' : 'None'}</string>${
        wifiPass
          ? `\n      <key>Password</key>\n      <string>${escapeXml(wifiPass)}</string>`
          : ''
      }
    </dict>`);
  }

  const mdmUrl = typeof opts.mdmServerUrl === 'string' ? opts.mdmServerUrl.trim() : '';
  const apnsTopic = safeText(opts.apnsTopic, '', 120);
  if (/^https:\/\//i.test(mdmUrl) && apnsTopic.startsWith('com.apple.mgmt.')) {
    payloads.push(`    <dict>
      <key>PayloadType</key>
      <string>com.apple.mdm</string>
      <key>PayloadVersion</key>
      <integer>1</integer>
      <key>PayloadIdentifier</key>
      <string>${escapeXml(prefix)}.mdm</string>
      <key>PayloadUUID</key>
      <string>${crypto.randomUUID().toUpperCase()}</string>
      <key>PayloadDisplayName</key>
      <string>MDM Enrollment</string>
      <key>AccessRights</key>
      <integer>8191</integer>
      <key>CheckOutWhenRemoved</key>
      <true/>
      <key>ServerURL</key>
      <string>${escapeXml(mdmUrl)}</string>
      <key>Topic</key>
      <string>${escapeXml(apnsTopic)}</string>
      <key>UseDevelopmentAPNS</key>
      <false/>
    </dict>`);
  }

  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>PayloadContent</key>
  <array>
${payloads.join('\n')}
  </array>
  <key>PayloadDisplayName</key>
  <string>${escapeXml(displayName)}</string>
  <key>PayloadIdentifier</key>
  <string>${escapeXml(prefix)}.root</string>
  <key>PayloadOrganization</key>
  <string>${escapeXml(org)}</string>
  <key>PayloadRemovalDisallowed</key>
  <false/>
  <key>PayloadType</key>
  <string>Configuration</string>
  <key>PayloadUUID</key>
  <string>${crypto.randomUUID().toUpperCase()}</string>
  <key>PayloadVersion</key>
  <integer>1</integer>
</dict>
</plist>
`;
}

// ============================================================================
// Windows PowerShell Enrollment & Check-In Script Generator
// ============================================================================

function escapePowerShellSingleQuoted(value: string): string {
  return value.replace(/'/g, "''");
}

export function buildWindowsEnrollmentScript(opts: {
  serverOrigin: string;
  checkinToken: string;
  enforceScreenLock: boolean;
  screenLockMinutes: number;
}): string {
  const origin = opts.serverOrigin.trim().replace(/\/+$/, '');
  if (!/^https?:\/\/[a-zA-Z0-9._:-]+$/i.test(origin)) {
    throw new Error('Invalid server origin URL.');
  }
  const checkinUrl = `${origin}/api/mdm/checkin`;
  const lockSeconds = Math.max(60, Math.min(3600, Math.round((opts.screenLockMinutes || 10) * 60)));

  return `# PWX Global MDM — Windows Enrollment & Compliance Check-In Script
# Run as Administrator in PowerShell.

$ErrorActionPreference = 'Stop'
$CheckinUrl = '${escapePowerShellSingleQuoted(checkinUrl)}'
$CheckinToken = '${escapePowerShellSingleQuoted(opts.checkinToken)}'

${
  opts.enforceScreenLock
    ? `# Enforce screen lock timeout (${lockSeconds}s)
Set-ItemProperty -Path 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Policies\\System' -Name 'InactivityTimeoutSecs' -Value ${lockSeconds} -Type DWord -Force
`
    : ''
}
$os = Get-CimInstance Win32_OperatingSystem
$cs = Get-CimInstance Win32_ComputerSystem
$bios = Get-CimInstance Win32_BIOS
$bitlockerEncrypted = $false
try {
  $vol = Get-BitLockerVolume -MountPoint 'C:' -ErrorAction Stop
  $bitlockerEncrypted = ($vol.ProtectionStatus -eq 'On')
} catch {
  $bitlockerEncrypted = $false
}

$batteryPct = $null
try {
  $bat = Get-CimInstance Win32_Battery -ErrorAction Stop | Select-Object -First 1
  if ($bat) { $batteryPct = [int]$bat.EstimatedChargeRemaining }
} catch {
  $batteryPct = $null
}

$payload = @{
  deviceId          = $bios.SerialNumber
  deviceName        = $env:COMPUTERNAME
  platform          = 'Windows'
  osVersion         = "$($os.Caption) ($($os.Version))"
  serialNumber      = $bios.SerialNumber
  model             = "$($cs.Manufacturer) $($cs.Model)".Trim()
  diskEncrypted     = $bitlockerEncrypted
  passcodeCompliant = $true
  batteryPct        = $batteryPct
} | ConvertTo-Json -Depth 3

$headers = @{
  'Authorization' = "Bearer $CheckinToken"
  'Content-Type'  = 'application/json'
}

$response = Invoke-RestMethod -Uri $CheckinUrl -Method Post -Headers $headers -Body $payload
Write-Host "PWX Global check-in succeeded for $($response.record.deviceName) ($($response.record.deviceId))" -ForegroundColor Green
`;
}
