import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

export interface SyncedChromeBrowserPayload {
  deviceId: string;
  machineName: string;
  osPlatform: string;
  osVersion: string;
  chromeVersion: string;
  signedInUsers: string;
  extensionCount: number;
  policyCount: number;
  orgUnitPath: string;
  lastActivityIso: string;
}

interface StoredExtensionRecord extends SyncedChromeBrowserPayload {
  ownerId: string;
  updatedAtMs: number;
}

interface CachedCerts {
  certs: Record<string, string>;
  expiresAtMs: number;
}

const DATA_DIR = path.resolve(process.cwd(), '.data');
const KEY_PATH = path.join(DATA_DIR, 'crx-signing-key.pem');
const SECRET_PATH = path.join(DATA_DIR, 'extension-sync-secret.key');
const STORE_PATH = path.join(DATA_DIR, 'chrome-extension-fleet.json');

let cachedKeyPair: { privateKeyPem: string; publicKeySpkiDer: Buffer; extensionId: string } | null =
  null;
let cachedHmacSecret: Buffer | null = null;
let cachedCerts: CachedCerts | null = null;
const memoryFleetStore = new Map<string, StoredExtensionRecord>();
let storeLoaded = false;

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function loadStoreOnce(): void {
  if (storeLoaded) return;
  storeLoaded = true;
  try {
    if (fs.existsSync(STORE_PATH)) {
      const raw = fs.readFileSync(STORE_PATH, 'utf8');
      const parsed = JSON.parse(raw) as Record<string, StoredExtensionRecord>;
      for (const [key, val] of Object.entries(parsed)) {
        if (val && typeof val.ownerId === 'string' && typeof val.deviceId === 'string') {
          memoryFleetStore.set(key, val);
        }
      }
    }
  } catch {
    // Ignore corrupt cache file and start clean
  }
}

function persistStore(): void {
  try {
    ensureDataDir();
    const obj: Record<string, StoredExtensionRecord> = {};
    for (const [k, v] of memoryFleetStore.entries()) {
      obj[k] = v;
    }
    fs.writeFileSync(STORE_PATH, JSON.stringify(obj, null, 2), 'utf8');
  } catch {
    // Best-effort persistence on ephemeral filesystem
  }
}

function getHmacSecret(): Buffer {
  if (cachedHmacSecret) return cachedHmacSecret;
  if (process.env.EXTENSION_SYNC_SECRET) {
    cachedHmacSecret = crypto
      .createHash('sha256')
      .update(process.env.EXTENSION_SYNC_SECRET)
      .digest();
    return cachedHmacSecret;
  }
  ensureDataDir();
  if (fs.existsSync(SECRET_PATH)) {
    const hex = fs.readFileSync(SECRET_PATH, 'utf8').trim();
    if (hex.length >= 64) {
      cachedHmacSecret = Buffer.from(hex, 'hex');
      return cachedHmacSecret;
    }
  }
  const generated = crypto.randomBytes(32);
  fs.writeFileSync(SECRET_PATH, generated.toString('hex'), { mode: 0o600 });
  cachedHmacSecret = generated;
  return cachedHmacSecret;
}

export function getExtensionIdentity(): {
  privateKeyPem: string;
  publicKeySpkiDer: Buffer;
  extensionId: string;
} {
  if (cachedKeyPair) return cachedKeyPair;

  ensureDataDir();
  let privateKeyPem: string;
  if (fs.existsSync(KEY_PATH)) {
    privateKeyPem = fs.readFileSync(KEY_PATH, 'utf8');
  } else {
    const { privateKey } = crypto.generateKeyPairSync('rsa', {
      modulusLength: 2048,
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
      publicKeyEncoding: { type: 'spki', format: 'der' },
    });
    privateKeyPem = privateKey;
    fs.writeFileSync(KEY_PATH, privateKeyPem, { mode: 0o600 });
  }

  const publicKeyObj = crypto.createPublicKey(privateKeyPem);
  const publicKeySpkiDer = publicKeyObj.export({ type: 'spki', format: 'der' }) as Buffer;
  const hash = crypto.createHash('sha256').update(publicKeySpkiDer).digest();
  const crxIdBytes = hash.subarray(0, 16);

  let extensionId = '';
  for (let i = 0; i < crxIdBytes.length; i += 1) {
    const byte = crxIdBytes[i];
    extensionId += String.fromCharCode(97 + ((byte >> 4) & 0x0f));
    extensionId += String.fromCharCode(97 + (byte & 0x0f));
  }

  cachedKeyPair = { privateKeyPem, publicKeySpkiDer, extensionId };
  return cachedKeyPair;
}

export function mintSyncToken(ownerId: string): string {
  const payload = Buffer.from(ownerId, 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', getHmacSecret()).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

export function verifySyncToken(token: string): string | null {
  const trimmed = token.trim();
  const dot = trimmed.indexOf('.');
  if (dot <= 0 || dot === trimmed.length - 1) return null;
  const payload = trimmed.slice(0, dot);
  const sig = trimmed.slice(dot + 1);

  const expected = crypto.createHmac('sha256', getHmacSecret()).update(payload).digest('base64url');
  const a = Buffer.from(sig, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }

  try {
    const uid = Buffer.from(payload, 'base64url').toString('utf8');
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(uid)) return null;
    return uid;
  } catch {
    return null;
  }
}

async function fetchFirebasePublicCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (cachedCerts && now < cachedCerts.expiresAtMs) {
    return cachedCerts.certs;
  }
  const resp = await fetch(
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com'
  );
  if (!resp.ok) {
    throw new Error('Unable to fetch Google public certificates for token verification.');
  }
  const certs = (await resp.json()) as Record<string, string>;
  const cacheControl = resp.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeMs = maxAgeMatch ? Number.parseInt(maxAgeMatch[1], 10) * 1000 : 3600_000;
  cachedCerts = { certs, expiresAtMs: now + Math.max(60_000, maxAgeMs) };
  return certs;
}

export async function verifyFirebaseIdToken(
  idToken: string,
  expectedProjectId: string
): Promise<{ uid: string; email?: string }> {
  const parts = idToken.trim().split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed Firebase ID token.');
  }
  const [headerB64, payloadB64, sigB64] = parts;
  const header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8')) as {
    alg?: string;
    kid?: string;
  };
  const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    email?: string;
    email_verified?: boolean;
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

  const certs = await fetchFirebasePublicCerts();
  const certPem = certs[header.kid];
  if (!certPem) {
    throw new Error('Unknown Firebase signing key.');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const sigBuf = Buffer.from(sigB64, 'base64url');
  if (!verifier.verify(certPem, sigBuf)) {
    throw new Error('Invalid Firebase ID token signature.');
  }

  return { uid: payload.sub, email: payload.email };
}

function buildExtensionFiles(apiOrigin: string, syncToken: string): Record<string, Buffer> {
  const cleanOrigin = apiOrigin.replace(/\/+$/, '');
  const hostPerms = Array.from(
    new Set([
      `${cleanOrigin}/*`,
      'https://pwx-global-md.powerxedits7567.workers.dev/*',
      'https://cloud.pwxglobal.co.uk/*',
      'https://*.run.app/*',
    ])
  );
  const manifest = {
    manifest_version: 3,
    name: 'PWX Global Fleet Agent',
    version: '1.0.0',
    description:
      'Reports enrolled Chrome browser metadata and signed-in profile info to PWX Global MDM.',
    permissions: ['identity', 'identity.email', 'alarms', 'storage', 'management'],
    host_permissions: hostPerms,
    background: {
      service_worker: 'background.js',
    },
    content_scripts: [
      {
        matches: [
          'https://pwx-global-md.powerxedits7567.workers.dev/*',
          'https://cloud.pwxglobal.co.uk/*',
          'https://*.run.app/*',
          'http://localhost:*/*',
        ],
        js: ['bridge.js'],
        run_at: 'document_idle',
      },
    ],
  };

  const config = {
    apiBase: cleanOrigin,
    syncToken,
    intervalMinutes: 5,
  };

  const backgroundJs = `
const STORAGE_DEVICE_ID = 'pwx_chrome_device_id';
const ALARM_NAME = 'pwx_fleet_heartbeat';

async function loadConfig() {
  const res = await fetch(chrome.runtime.getURL('config.json'));
  return res.json();
}

async function getOrCreateDeviceId() {
  const stored = await chrome.storage.local.get(STORAGE_DEVICE_ID);
  if (stored[STORAGE_DEVICE_ID]) return stored[STORAGE_DEVICE_ID];
  const generated = 'ext-' + crypto.randomUUID().replace(/-/g, '').slice(0, 16);
  await chrome.storage.local.set({ [STORAGE_DEVICE_ID]: generated });
  return generated;
}

function detectEnvironment() {
  const ua = navigator.userAgent || '';
  const chromeMatch = ua.match(/Chrome\\/([0-9.]+)/);
  const chromeVersion = chromeMatch ? chromeMatch[1] : 'Unknown';

  let osPlatform = 'Unknown';
  let osVersion = '';

  if (navigator.userAgentData && navigator.userAgentData.platform) {
    osPlatform = navigator.userAgentData.platform;
  } else if (/CrOS/.test(ua)) {
    osPlatform = 'ChromeOS';
  } else if (/Windows/.test(ua)) {
    osPlatform = 'Windows';
  } else if (/Mac OS X|Macintosh/.test(ua)) {
    osPlatform = 'macOS';
  } else if (/Linux/.test(ua)) {
    osPlatform = 'Linux';
  }

  if (/Windows NT 10\\.0/.test(ua)) osVersion = '10/11';
  else if (/Mac OS X ([0-9_]+)/.test(ua)) {
    const m = ua.match(/Mac OS X ([0-9_]+)/);
    osVersion = m ? m[1].replace(/_/g, '.') : '';
  }

  return { osPlatform, osVersion, chromeVersion };
}

function getSignedInProfile() {
  return new Promise((resolve) => {
    if (!chrome.identity || !chrome.identity.getProfileUserInfo) {
      resolve({ email: '' });
      return;
    }
    chrome.identity.getProfileUserInfo({ accountStatus: 'ANY' }, (info) => {
      resolve({ email: (info && info.email) || '' });
    });
  });
}

async function getExtensionCount() {
  try {
    const all = await chrome.management.getAll();
    return Array.isArray(all) ? all.filter((e) => e.enabled).length : 0;
  } catch {
    return 0;
  }
}

async function collectTelemetry() {
  const [deviceId, profile, extCount] = await Promise.all([
    getOrCreateDeviceId(),
    getSignedInProfile(),
    getExtensionCount(),
  ]);
  const env = detectEnvironment();
  const machinePrefix = env.osPlatform.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6) || 'CHROME';
  const machineName = machinePrefix + '-' + deviceId.slice(-6).toUpperCase();

  return {
    deviceId,
    machineName,
    osPlatform: env.osPlatform,
    osVersion: env.osVersion,
    chromeVersion: env.chromeVersion,
    signedInUsers: profile.email || '',
    extensionCount: extCount,
    policyCount: 0,
    orgUnitPath: '/',
    lastActivityIso: new Date().toISOString(),
  };
}

async function sendHeartbeat() {
  try {
    const [cfg, telemetry] = await Promise.all([loadConfig(), collectTelemetry()]);
    if (!cfg.syncToken) return;
    await fetch(cfg.apiBase + '/api/chrome-extension/sync', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + cfg.syncToken,
      },
      body: JSON.stringify(telemetry),
    });
  } catch (err) {
    console.warn('PWX Global Fleet sync deferred:', err);
  }
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message && message.type === 'PWX_COLLECT_TELEMETRY') {
    collectTelemetry()
      .then((telemetry) => sendResponse({ ok: true, telemetry }))
      .catch(() => sendResponse({ ok: false }));
    return true;
  }
  return false;
});

chrome.runtime.onInstalled.addListener(() => {
  chrome.alarms.create(ALARM_NAME, { periodInMinutes: 5 });
  void sendHeartbeat();
});

chrome.runtime.onStartup.addListener(() => {
  chrome.alarms.create(ALARM_NAME, { periodInMinutes: 5 });
  void sendHeartbeat();
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARM_NAME) {
    void sendHeartbeat();
  }
});
`.trimStart();

  const bridgeJs = `
function pushTelemetry() {
  try {
    chrome.runtime.sendMessage({ type: 'PWX_COLLECT_TELEMETRY' }, (resp) => {
      if (chrome.runtime.lastError || !resp || !resp.ok || !resp.telemetry) return;
      window.postMessage(
        {
          source: 'pwx-fleet-agent',
          type: 'PWX_BROWSER_TELEMETRY',
          payload: resp.telemetry,
        },
        window.location.origin
      );
    });
  } catch {
    // Ignore context invalidation
  }
}

window.addEventListener('message', (event) => {
  if (event.source !== window) return;
  const data = event.data;
  if (data && data.source === 'pwx-mdm-web' && data.type === 'PWX_REQUEST_TELEMETRY') {
    pushTelemetry();
  }
});

pushTelemetry();
`.trimStart();

  return {
    'manifest.json': Buffer.from(JSON.stringify(manifest, null, 2), 'utf8'),
    'config.json': Buffer.from(JSON.stringify(config, null, 2), 'utf8'),
    'background.js': Buffer.from(backgroundJs, 'utf8'),
    'bridge.js': Buffer.from(bridgeJs, 'utf8'),
  };
}

function createZipBuffer(files: Record<string, Buffer>): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const [filename, content] of Object.entries(files)) {
    const nameBuf = Buffer.from(filename, 'utf8');
    const compressed = zlib.deflateRawSync(content);
    const crc = zlib.crc32(content) >>> 0;

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0, 6);
    localHeader.writeUInt16LE(8, 8); // deflate
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(content.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localParts.push(localHeader, nameBuf, compressed);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0, 8);
    centralHeader.writeUInt16LE(8, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(compressed.length, 20);
    centralHeader.writeUInt32LE(content.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + compressed.length;
  }

  const centralDir = Buffer.concat(centralParts);
  const endRecord = Buffer.alloc(22);
  const fileCount = Object.keys(files).length;
  endRecord.writeUInt32LE(0x06054b50, 0);
  endRecord.writeUInt16LE(0, 4);
  endRecord.writeUInt16LE(0, 6);
  endRecord.writeUInt16LE(fileCount, 8);
  endRecord.writeUInt16LE(fileCount, 10);
  endRecord.writeUInt32LE(centralDir.length, 12);
  endRecord.writeUInt32LE(offset, 16);
  endRecord.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDir, endRecord]);
}

function encodeVarint(value: number): Buffer {
  const bytes: number[] = [];
  let v = value >>> 0;
  while (v >= 0x80) {
    bytes.push((v & 0x7f) | 0x80);
    v >>>= 7;
  }
  bytes.push(v);
  return Buffer.from(bytes);
}

function encodeLengthDelimitedField(fieldNumber: number, payload: Buffer): Buffer {
  const tag = encodeVarint((fieldNumber << 3) | 2);
  const len = encodeVarint(payload.length);
  return Buffer.concat([tag, len, payload]);
}

export function buildExtensionZip(apiOrigin: string, syncToken: string): Buffer {
  return createZipBuffer(buildExtensionFiles(apiOrigin, syncToken));
}

export function buildExtensionCrx3(apiOrigin: string, syncToken: string): Buffer {
  const zipBuf = buildExtensionZip(apiOrigin, syncToken);
  const { privateKeyPem, publicKeySpkiDer } = getExtensionIdentity();

  const crxId = crypto.createHash('sha256').update(publicKeySpkiDer).digest().subarray(0, 16);
  // SignedData { bytes crx_id = 1; }
  const signedData = encodeLengthDelimitedField(1, crxId);

  const signedDataSizeBuf = Buffer.alloc(4);
  signedDataSizeBuf.writeUInt32LE(signedData.length, 0);

  const signer = crypto.createSign('RSA-SHA256');
  signer.update(Buffer.from('CRX3 SignedData\x00', 'ascii'));
  signer.update(signedDataSizeBuf);
  signer.update(signedData);
  signer.update(zipBuf);
  const signature = signer.sign(privateKeyPem);

  // AsymmetricKeyProof { bytes public_key = 1; bytes signature = 2; }
  const keyProof = Buffer.concat([
    encodeLengthDelimitedField(1, publicKeySpkiDer),
    encodeLengthDelimitedField(2, signature),
  ]);

  // CrxFileHeader { repeated AsymmetricKeyProof sha256_with_rsa = 2; bytes signed_header_data = 10000; }
  const headerProto = Buffer.concat([
    encodeLengthDelimitedField(2, keyProof),
    encodeLengthDelimitedField(10000, signedData),
  ]);

  const prefix = Buffer.alloc(12);
  prefix.write('Cr24', 0, 'ascii');
  prefix.writeUInt32LE(3, 4);
  prefix.writeUInt32LE(headerProto.length, 8);

  return Buffer.concat([prefix, headerProto, zipBuf]);
}

export function buildExtensionHostingPackZip(apiOrigin: string, syncToken: string): Buffer {
  const cleanOrigin = apiOrigin.replace(/\/+$/, '');
  const { extensionId } = getExtensionIdentity();
  const crxBuffer = buildExtensionCrx3(cleanOrigin, syncToken);
  const staticCrxUrl = `${cleanOrigin}/chrome-extension/pwx-global-fleet-agent.crx`;
  const staticUpdateUrl = `${cleanOrigin}/chrome-extension/update.xml`;
  const updateXml = buildUpdateManifestXml(extensionId, staticCrxUrl);
  const readme = `PWX Global Fleet Agent - Self-Hosting Pack ($0)
================================================
Extension ID: ${extensionId}
Update URL:   ${staticUpdateUrl}

Why is the .crx inside a .zip?
Google Chrome intercepts direct .crx downloads, tries to install them, and
deletes the file automatically. Unzipping this archive gives you the exact
files intact.

To host for Google Admin Force-Install:
1. Upload pwx-global-fleet-agent.crx and update.xml to:
   ${cleanOrigin}/chrome-extension/
2. In Google Admin (admin.google.com):
   Devices -> Chrome -> Apps & extensions -> Users & browsers
   -> Click (+) -> Add Chrome app or extension by ID
   -> Switch to "From a custom URL"
   -> Extension ID: ${extensionId}
   -> URL:          ${staticUpdateUrl}
   -> Save and set to "Force install".
`;

  return createZipBuffer({
    'pwx-global-fleet-agent.crx': crxBuffer,
    'update.xml': Buffer.from(updateXml, 'utf8'),
    'README.txt': Buffer.from(readme, 'utf8'),
  });
}

export function buildUpdateManifestXml(extensionId: string, codebaseUrl: string): string {
  const escapedUrl = codebaseUrl
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

  return `<?xml version="1.0" encoding="UTF-8"?>
<gupdate xmlns="http://www.google.com/update2/response" protocol="2.0">
  <app appid="${extensionId}">
    <updatecheck codebase="${escapedUrl}" version="1.0.0" />
  </app>
</gupdate>
`;
}

export function recordSyncedChromeBrowser(
  ownerId: string,
  input: Partial<SyncedChromeBrowserPayload>
): StoredExtensionRecord {
  loadStoreOnce();
  const cleanDeviceId = String(input.deviceId || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 80);
  if (!cleanDeviceId) {
    throw new Error('Missing valid Chrome browser deviceId.');
  }

  const record: StoredExtensionRecord = {
    ownerId,
    deviceId: cleanDeviceId,
    machineName: String(input.machineName || `Chrome-${cleanDeviceId.slice(-6)}`).trim().slice(0, 100),
    osPlatform: String(input.osPlatform || 'Unknown').trim().slice(0, 40),
    osVersion: String(input.osVersion || '').trim().slice(0, 40),
    chromeVersion: String(input.chromeVersion || '').trim().slice(0, 40),
    signedInUsers: String(input.signedInUsers || '').trim().slice(0, 500),
    extensionCount: Math.max(0, Math.min(10000, Number(input.extensionCount) || 0)),
    policyCount: Math.max(0, Math.min(10000, Number(input.policyCount) || 0)),
    orgUnitPath: String(input.orgUnitPath || '/').trim().slice(0, 120) || '/',
    lastActivityIso: new Date().toISOString(),
    updatedAtMs: Date.now(),
  };

  memoryFleetStore.set(`${ownerId}::${cleanDeviceId}`, record);
  persistStore();
  return record;
}

export function listSyncedChromeBrowsers(ownerId: string): StoredExtensionRecord[] {
  loadStoreOnce();
  const results: StoredExtensionRecord[] = [];
  for (const item of memoryFleetStore.values()) {
    if (item.ownerId === ownerId) {
      results.push(item);
    }
  }
  results.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
  return results;
}
