export interface ClientBuiltExtensionAssets {
  extensionId: string;
  customUpdateUrl: string;
  updateXmlContent: string;
  zipBlobUrl: string;
  hostingZipBlobUrl: string;
}

const CLIENT_RSA_KEY_STORAGE = 'pwx_client_crx_pkcs8_v1';

function buildManifest(apiOrigin: string) {
  const cleanOrigin = apiOrigin.replace(/\/+$/, '');
  const hostPerms = Array.from(
    new Set([
      `${cleanOrigin}/*`,
      'https://pwx-global-md.powerxedits7567.workers.dev/*',
      'https://cloud.pwxglobal.co.uk/*',
      'https://*.run.app/*',
    ])
  );

  return {
    manifest_version: 3,
    name: 'PWX Global Fleet Agent',
    version: '1.0.3',
    update_url: `${cleanOrigin}/chrome-extension/update.xml`,
    description:
      'Reports enrolled Chrome browser metadata, signed-in profiles, and executes managed admin actions for PWX Global.',
    permissions: ['identity', 'identity.email', 'alarms', 'storage', 'management', 'tabs', 'notifications'],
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
          'http://localhost/*',
        ],
        js: ['bridge.js'],
        run_at: 'document_idle',
      },
    ],
  };
}

function buildBackgroundJs(): string {
  return `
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
  } catch {
    // Background sync skipped when static-only host is used; bridge.js handles web portal sync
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
}

function buildBridgeJs(): string {
  return `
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
    // Extension context invalidated on reload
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
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function concatBytes(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, p) => sum + p.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
}

function createStoredZip(files: Record<string, Uint8Array>): Uint8Array {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const [name, content] of Object.entries(files)) {
    const nameBytes = encoder.encode(name);
    const sum = crc32(content);

    const local = new Uint8Array(30);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0, true);
    lv.setUint16(8, 0, true); // store (uncompressed)
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 0, true);
    lv.setUint32(14, sum, true);
    lv.setUint32(18, content.length, true);
    lv.setUint32(22, content.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);

    localParts.push(local, nameBytes, content);

    const central = new Uint8Array(46);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0, true);
    cv.setUint32(16, sum, true);
    cv.setUint32(20, content.length, true);
    cv.setUint32(24, content.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);

    centralParts.push(central, nameBytes);
    offset += local.length + nameBytes.length + content.length;
  }

  const centralDir = concatBytes(centralParts);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  const count = Object.keys(files).length;
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, count, true);
  ev.setUint16(10, count, true);
  ev.setUint32(12, centralDir.length, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  return concatBytes([...localParts, centralDir, end]);
}

function encodeVarint(value: number): Uint8Array {
  const bytes: number[] = [];
  let v = value >>> 0;
  while (v >= 0x80) {
    bytes.push((v & 0x7f) | 0x80);
    v >>>= 7;
  }
  bytes.push(v);
  return new Uint8Array(bytes);
}

function encodeFieldBytes(fieldNum: number, data: Uint8Array): Uint8Array {
  return concatBytes([encodeVarint((fieldNum << 3) | 2), encodeVarint(data.length), data]);
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function fromBase64(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

async function getOrCreateClientSigningKeys(): Promise<{
  privateKey: CryptoKey;
  publicKeySpki: Uint8Array;
  extensionId: string;
}> {
  let pkcs8Bytes: Uint8Array | null = null;
  try {
    const saved = localStorage.getItem(CLIENT_RSA_KEY_STORAGE);
    if (saved) pkcs8Bytes = fromBase64(saved);
  } catch {
    // Ignore storage unavailability
  }

  let privateKey: CryptoKey;
  let publicKeySpki: Uint8Array;

  if (pkcs8Bytes) {
    privateKey = await crypto.subtle.importKey(
      'pkcs8',
      toArrayBuffer(pkcs8Bytes),
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      true,
      ['sign']
    );
    // Derive public key via JWK export (strips private exponents)
    const jwk = await crypto.subtle.exportKey('jwk', privateKey);
    const pubJwk: JsonWebKey = {
      kty: jwk.kty,
      n: jwk.n,
      e: jwk.e,
      alg: 'RS256',
      ext: true,
    };
    const publicKey = await crypto.subtle.importKey(
      'jwk',
      pubJwk,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      true,
      []
    );
    publicKeySpki = new Uint8Array(await crypto.subtle.exportKey('spki', publicKey));
  } else {
    const pair = await crypto.subtle.generateKey(
      {
        name: 'RSASSA-PKCS1-v1_5',
        modulusLength: 2048,
        publicExponent: new Uint8Array([1, 0, 1]),
        hash: 'SHA-256',
      },
      true,
      ['sign', 'verify']
    );
    privateKey = pair.privateKey;
    const exportedPriv = new Uint8Array(await crypto.subtle.exportKey('pkcs8', pair.privateKey));
    publicKeySpki = new Uint8Array(await crypto.subtle.exportKey('spki', pair.publicKey));
    try {
      localStorage.setItem(CLIENT_RSA_KEY_STORAGE, toBase64(exportedPriv));
    } catch {
      // Ignore storage error
    }
  }

  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', toArrayBuffer(publicKeySpki)));
  const crxId = digest.subarray(0, 16);
  let extensionId = '';
  for (let i = 0; i < crxId.length; i += 1) {
    const byte = crxId[i];
    extensionId += String.fromCharCode(97 + ((byte >> 4) & 0x0f));
    extensionId += String.fromCharCode(97 + (byte & 0x0f));
  }

  return { privateKey, publicKeySpki, extensionId };
}

export async function buildClientSideExtensionAssets(
  hostingOrigin: string
): Promise<ClientBuiltExtensionAssets> {
  const cleanOrigin = hostingOrigin.trim().replace(/\/+$/, '');
  const encoder = new TextEncoder();
  const { privateKey, publicKeySpki, extensionId } = await getOrCreateClientSigningKeys();

  const files: Record<string, Uint8Array> = {
    'manifest.json': encoder.encode(JSON.stringify(buildManifest(cleanOrigin), null, 2)),
    'config.json': encoder.encode(
      JSON.stringify({ apiBase: cleanOrigin, syncToken: '', intervalMinutes: 5 }, null, 2)
    ),
    'background.js': encoder.encode(buildBackgroundJs()),
    'bridge.js': encoder.encode(buildBridgeJs()),
  };

  const zipBytes = createStoredZip(files);

  // Build CRX3 binary in WebCrypto
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', toArrayBuffer(publicKeySpki)));
  const crxId = digest.subarray(0, 16);
  const signedData = encodeFieldBytes(1, crxId);
  const signedSizeBuf = new Uint8Array(4);
  new DataView(signedSizeBuf.buffer).setUint32(0, signedData.length, true);

  const prefixLabel = encoder.encode('CRX3 SignedData\x00');
  const toSign = concatBytes([prefixLabel, signedSizeBuf, signedData, zipBytes]);
  const signature = new Uint8Array(
    await crypto.subtle.sign('RSASSA-PKCS1-v1_5', privateKey, toArrayBuffer(toSign))
  );

  const keyProof = concatBytes([
    encodeFieldBytes(1, publicKeySpki),
    encodeFieldBytes(2, signature),
  ]);
  const headerProto = concatBytes([
    encodeFieldBytes(2, keyProof),
    encodeFieldBytes(10000, signedData),
  ]);

  const crxPrefix = new Uint8Array(12);
  crxPrefix.set(encoder.encode('Cr24'), 0);
  const pv = new DataView(crxPrefix.buffer);
  pv.setUint32(4, 3, true);
  pv.setUint32(8, headerProto.length, true);

  const crxBytes = concatBytes([crxPrefix, headerProto, zipBytes]);

  const crxStaticPath = `${cleanOrigin}/chrome-extension/pwx-global-fleet-agent.crx`;
  const customUpdateUrl = `${cleanOrigin}/chrome-extension/update.xml`;
  const updateXmlContent = `<?xml version="1.0" encoding="UTF-8"?>
<gupdate xmlns="http://www.google.com/update2/response" protocol="2.0">
  <app appid="${extensionId}">
    <updatecheck codebase="${crxStaticPath}" version="1.0.3" status="ok" />
  </app>
</gupdate>
`;

  const readmeContent = `PWX Global Fleet Agent - Self-Hosting Pack ($0)
================================================
Extension ID: ${extensionId}
Update URL:   ${customUpdateUrl}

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
   -> URL:          ${customUpdateUrl}
   -> Save and set to "Force install".
`;

  const hostingZipBytes = createStoredZip({
    'pwx-global-fleet-agent.crx': crxBytes,
    'update.xml': encoder.encode(updateXmlContent),
    'README.txt': encoder.encode(readmeContent),
  });

  const zipBlobUrl = URL.createObjectURL(
    new Blob([toArrayBuffer(zipBytes)], { type: 'application/zip' })
  );
  const hostingZipBlobUrl = URL.createObjectURL(
    new Blob([toArrayBuffer(hostingZipBytes)], { type: 'application/zip' })
  );

  return {
    extensionId,
    customUpdateUrl,
    updateXmlContent,
    zipBlobUrl,
    hostingZipBlobUrl,
  };
}
