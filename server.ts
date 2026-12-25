import 'dotenv/config';
import express from 'express';
import type { Request, Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'url';
import {
  buildExtensionCrx3,
  buildExtensionHostingPackZip,
  buildExtensionZip,
  buildUpdateManifestXml,
  enqueueChromeCommands,
  getExtensionIdentity,
  listChromeCommands,
  listSyncedChromeBrowsers,
  mintSyncToken,
  popPendingCommandsForDevice,
  recordSyncedChromeBrowser,
  verifyFirebaseIdToken,
  verifySyncToken,
} from './server/chromeExtension.ts';
import {
  ALLOWED_ANDROID_COMMANDS,
  buildAppleMobileConfigXml,
  buildWindowsEnrollmentScript,
  isValidDeviceName,
  isValidEnterpriseName,
  listMdmCheckins,
  mintMdmCheckinToken,
  recordMdmCheckin,
  sanitizePolicyId,
  verifyMdmCheckinToken,
} from './server/mdmApi.ts';
import {
  ALLOWED_DPM_SCRIPT_ACTIONS,
  buildDirectDpcAgentZip,
  deleteDirectDpcScript,
  deleteHostedDpcApk,
  enqueueDirectDpcCommand,
  getDirectDpcPolicy,
  getHostedDpcApkMeta,
  listDirectDpcCommands,
  listDirectDpcScriptLogs,
  listDirectDpcScripts,
  mintDpcApkUploadToken,
  popDirectDpcCommands,
  recordDirectDpcScriptLogs,
  resolveHostedDpcApkFile,
  deleteAvReport,
  enqueueRemoteAction,
  getActiveRemoteFrame,
  getAvProviderStatus,
  listAvReports,
  processAvScanSubmission,
  saveDirectDpcPolicy,
  saveDirectDpcScript,
  saveHostedDpcApk,
  storeRemoteFrameAndPopActions,
  verifyDpcApkUploadToken,
  type DirectDpcCommandType,
} from './server/directDpc.ts';
import {
  ackLinuxCommand,
  clearLinuxWebRtcQueues,
  deleteLinuxDevice,
  enqueueLinuxCommand,
  enqueueLinuxRemoteAction,
  generateOwnerLinuxBinInstaller,
  getActiveLinuxRemoteFrame,
  getLinuxMdmPolicy,
  listLinuxCommands,
  listLinuxDevices,
  popLinuxWebRtcSignals,
  pushLinuxWebRtcSignal,
  recordLinuxDeviceSync,
  saveLinuxMdmPolicy,
  storeLinuxRemoteFrameAndPopActions,
} from './server/linuxMdm.ts';
import {
  buildLinuxAgentBundle,
  LINUX_AGENT_VERSION,
  LINUX_AGENT_VERSION_CODE,
  type LinuxCommandType,
} from './shared/linuxMdmShared.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function loadFirebaseProjectId(): string {
  try {
    const raw = fs.readFileSync(path.resolve(__dirname, 'firebase-applet-config.json'), 'utf8');
    const parsed = JSON.parse(raw) as { projectId?: string };
    return parsed.projectId || 'gen-lang-client-0736138001';
  } catch {
    return 'gen-lang-client-0736138001';
  }
}

const FIREBASE_PROJECT_ID = loadFirebaseProjectId();

interface GoogleApiErrorBody {
  error?: {
    code?: number;
    message?: string;
    status?: string;
  };
}

interface DirectoryBrowsersBody extends GoogleApiErrorBody {
  browsers?: unknown[];
}

interface ChromeProfilesBody extends GoogleApiErrorBody {
  chromeBrowserProfiles?: unknown[];
  chromeUserProfiles?: unknown[];
  profiles?: unknown[];
  nextPageToken?: string;
}

function formatGoogleApiError(status: number, rawMessage?: string): string {
  if (status === 401) {
    return 'Your Google Admin session expired. Please reconnect with Google to refresh access.';
  }
  if (status === 403) {
    return (
      rawMessage ||
      'Access denied. Make sure you are signed in with a Google Workspace Admin account that has Chrome Browser Cloud Management read permissions.'
    );
  }
  return rawMessage || `Google Admin request failed with status ${status}.`;
}

const DEFAULT_HOSTING_ORIGIN = (
  process.env.PUBLIC_APP_URL || 'https://pwx-global-md.powerxedits7567.workers.dev'
).replace(/\/+$/, '');

function resolveRequestOrigin(req: Request, requestedOrigin?: string): string {
  if (requestedOrigin && /^https?:\/\/[a-zA-Z0-9._:-]+$/.test(requestedOrigin.trim())) {
    return requestedOrigin.trim().replace(/\/+$/, '');
  }
  const forwardedProto = req.headers['x-forwarded-proto'];
  const proto =
    typeof forwardedProto === 'string' && forwardedProto.split(',')[0].trim()
      ? forwardedProto.split(',')[0].trim()
      : req.protocol || 'https';
  const host = req.get('host');
  if (host) {
    return `${proto}://${host}`;
  }
  return DEFAULT_HOSTING_ORIGIN;
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(['/api/mdm/dpc/remote/frame', '/api/mdm/dpc/av/scan', '/api/linux-mdm/remote/frame'], express.json({ limit: '512kb' }));
  app.use(express.json({ limit: '64kb' }));

  const allowedMdmOrigins = new Set<string>(
    [
      DEFAULT_HOSTING_ORIGIN,
      ...(process.env.ALLOWED_ORIGINS || '')
        .split(',')
        .map((o) => o.trim().replace(/\/+$/, ''))
        .filter(Boolean),
    ].filter(Boolean)
  );

  app.use(['/api/mdm', '/api/windows-mdm', '/api/linux-mdm'], (req: Request, res: Response, next) => {
    const reqOrigin = typeof req.headers.origin === 'string' ? req.headers.origin.replace(/\/+$/, '') : '';
    if (reqOrigin && allowedMdmOrigins.has(reqOrigin)) {
      res.setHeader('Access-Control-Allow-Origin', reqOrigin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Authorization, Content-Type, X-File-Name, X-Agent-Version-Code, X-Signature-Checksum, X-Server-Origin'
      );
      if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
      }
    }
    next();
  });

  const port = Number(process.env.PORT || 3000);

  // =========================================================================
  // Self-Hosted $0 Chrome Extension Distribution & Live Sync
  // =========================================================================

  const handleExtensionSetup = async (req: Request, res: Response) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Missing Firebase authentication token.' });
      return;
    }

    try {
      const idToken = authHeader.slice('Bearer '.length).trim();
      const { uid } = await verifyFirebaseIdToken(idToken, FIREBASE_PROJECT_ID);
      const { extensionId } = getExtensionIdentity();
      const syncToken = mintSyncToken(uid);
      const rawOrigin =
        req.body && typeof req.body.serverOrigin === 'string'
          ? req.body.serverOrigin
          : typeof req.query.o === 'string'
          ? req.query.o
          : undefined;
      const origin = resolveRequestOrigin(req, rawOrigin);
      const encodedToken = encodeURIComponent(syncToken);
      const encodedOrigin = encodeURIComponent(origin);

      res.json({
        extensionId,
        syncToken,
        serverOrigin: origin,
        customUpdateUrl: `${origin}/chrome-extension/update.xml`,
        dynamicUpdateUrl: `${origin}/api/chrome-extension/update.xml?t=${encodedToken}&o=${encodedOrigin}`,
        crxDownloadUrl: `/api/chrome-extension/pwx-agent.crx?t=${encodedToken}&o=${encodedOrigin}`,
        hostingPackDownloadUrl: `/api/chrome-extension/hosting-pack.zip?t=${encodedToken}&o=${encodedOrigin}`,
        zipDownloadUrl: `/api/chrome-extension/pwx-agent.zip?t=${encodedToken}&o=${encodedOrigin}`,
      });
    } catch (err) {
      res.status(401).json({
        error: err instanceof Error ? err.message : 'Unable to verify Firebase session.',
      });
    }
  };

  app.post('/api/chrome-extension/setup', handleExtensionSetup);
  app.get('/api/chrome-extension/setup', handleExtensionSetup);

  app.get('/api/chrome-extension/update.xml', (req: Request, res: Response) => {
    const token = typeof req.query.t === 'string' ? req.query.t : '';
    const ownerId = verifySyncToken(token);
    if (!ownerId) {
      res.status(403).type('text/plain').send('Invalid extension sync token.');
      return;
    }
    const reqOrigin = typeof req.query.o === 'string' ? req.query.o : undefined;
    const origin = resolveRequestOrigin(req, reqOrigin);
    const { extensionId } = getExtensionIdentity();
    const codebaseUrl = `${origin}/api/chrome-extension/pwx-agent.crx?t=${encodeURIComponent(token)}&o=${encodeURIComponent(origin)}`;
    const xml = buildUpdateManifestXml(extensionId, codebaseUrl);
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.send(xml);
  });

  app.get('/api/chrome-extension/pwx-agent.crx', (req: Request, res: Response) => {
    const token = typeof req.query.t === 'string' ? req.query.t : '';
    const ownerId = verifySyncToken(token);
    if (!ownerId) {
      res.status(403).type('text/plain').send('Invalid extension sync token.');
      return;
    }
    const reqOrigin = typeof req.query.o === 'string' ? req.query.o : undefined;
    const origin = resolveRequestOrigin(req, reqOrigin);
    const crxBuffer = buildExtensionCrx3(origin, token);
    const isManualDownload = req.query.dl === '1';
    res.setHeader(
      'Content-Type',
      isManualDownload ? 'application/octet-stream' : 'application/x-chrome-extension'
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', 'attachment; filename="pwx-global-fleet-agent.crx"');
    res.setHeader('Cache-Control', 'no-store');
    res.send(crxBuffer);
  });

  app.get('/api/chrome-extension/hosting-pack.zip', (req: Request, res: Response) => {
    const token = typeof req.query.t === 'string' ? req.query.t : '';
    const ownerId = verifySyncToken(token);
    if (!ownerId) {
      res.status(403).type('text/plain').send('Invalid extension sync token.');
      return;
    }
    const reqOrigin = typeof req.query.o === 'string' ? req.query.o : undefined;
    const origin = resolveRequestOrigin(req, reqOrigin);
    const packBuffer = buildExtensionHostingPackZip(origin, token);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="pwx-global-fleet-agent-hosting.zip"'
    );
    res.setHeader('Cache-Control', 'no-store');
    res.send(packBuffer);
  });

  app.get('/api/chrome-extension/pwx-agent.zip', (req: Request, res: Response) => {
    const token = typeof req.query.t === 'string' ? req.query.t : '';
    const ownerId = verifySyncToken(token);
    if (!ownerId) {
      res.status(403).type('text/plain').send('Invalid extension sync token.');
      return;
    }
    const reqOrigin = typeof req.query.o === 'string' ? req.query.o : undefined;
    const origin = resolveRequestOrigin(req, reqOrigin);
    const zipBuffer = buildExtensionZip(origin, token);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="pwx-global-fleet-agent.zip"');
    res.setHeader('Cache-Control', 'no-store');
    res.send(zipBuffer);
  });

  app.options('/api/chrome-extension/sync', (_req: Request, res: Response) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.status(204).end();
  });

  app.post('/api/chrome-extension/sync', (req: Request, res: Response) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Missing extension sync token.' });
      return;
    }

    const token = authHeader.slice('Bearer '.length).trim();
    const ownerId = verifySyncToken(token);
    if (!ownerId) {
      res.status(403).json({ error: 'Invalid extension sync token.' });
      return;
    }

    try {
      const record = recordSyncedChromeBrowser(ownerId, req.body || {});
      const pendingCommands = popPendingCommandsForDevice(ownerId, record.deviceId);
      res.json({ ok: true, record, pendingCommands });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Invalid browser telemetry payload.',
      });
    }
  });

  app.get('/api/chrome-extension/fleet', async (req: Request, res: Response) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Missing Firebase authentication token.' });
      return;
    }

    try {
      const idToken = authHeader.slice('Bearer '.length).trim();
      const { uid } = await verifyFirebaseIdToken(idToken, FIREBASE_PROJECT_ID);
      const browsers = listSyncedChromeBrowsers(uid);
      res.json({ browsers });
    } catch (err) {
      res.status(401).json({
        error: err instanceof Error ? err.message : 'Unable to verify Firebase session.',
      });
    }
  });

  app.get('/api/chrome-extension/commands', async (req: Request, res: Response) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Missing Firebase authentication token.' });
      return;
    }

    try {
      const idToken = authHeader.slice('Bearer '.length).trim();
      const { uid } = await verifyFirebaseIdToken(idToken, FIREBASE_PROJECT_ID);
      const commands = listChromeCommands(uid);
      res.json({ commands });
    } catch (err) {
      res.status(401).json({
        error: err instanceof Error ? err.message : 'Unable to verify Firebase session.',
      });
    }
  });

  app.post('/api/chrome-extension/command', async (req: Request, res: Response) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Missing Firebase authentication token.' });
      return;
    }

    try {
      const idToken = authHeader.slice('Bearer '.length).trim();
      const { uid } = await verifyFirebaseIdToken(idToken, FIREBASE_PROJECT_ID);
      const body = (req.body || {}) as {
        deviceIds?: unknown;
        type?: unknown;
        payloadText?: unknown;
      };
      const deviceIds = Array.isArray(body.deviceIds)
        ? body.deviceIds.map((v) => String(v || ''))
        : [];
      const type = typeof body.type === 'string' ? body.type : '';
      const payloadText = typeof body.payloadText === 'string' ? body.payloadText : '';
      const created = enqueueChromeCommands(uid, deviceIds, type, payloadText);
      res.json({ ok: true, commands: created });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to queue Chrome command.';
      const status = msg.includes('Firebase') || msg.includes('token') ? 401 : 400;
      res.status(status).json({ error: msg });
    }
  });

  // =========================================================================
  // Optional Google Admin API Proxy
  // =========================================================================

  app.get('/api/chrome-fleet', async (req: Request, res: Response) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({
        browsers: [],
        profiles: [],
        browsersError: 'Missing Google access token.',
        profilesError: 'Missing Google access token.',
        needsReauth: true,
      });
      return;
    }

    const token = authHeader.slice('Bearer '.length).trim();
    if (!token || token.length > 4096) {
      res.status(401).json({
        browsers: [],
        profiles: [],
        browsersError: 'Invalid Google access token.',
        profilesError: 'Invalid Google access token.',
        needsReauth: true,
      });
      return;
    }

    const headers = {
      Authorization: `Bearer ${token}`,
    };

    const fetchAllManagedProfiles = async (): Promise<{
      profiles: unknown[];
      error: string | null;
      needsReauth: boolean;
    }> => {
      const collected: unknown[] = [];
      let pageToken: string | undefined;
      for (let page = 0; page < 5; page += 1) {
        const params = new URLSearchParams({ pageSize: '100' });
        if (pageToken) params.set('pageToken', pageToken);
        const upstream = await fetch(
          `https://chromemanagement.googleapis.com/v1/customers/my_customer/profiles?${params.toString()}`,
          { headers }
        );
        const data = (await upstream.json().catch(() => ({}))) as ChromeProfilesBody;
        if (!upstream.ok) {
          return {
            profiles: collected,
            error: formatGoogleApiError(upstream.status, data.error?.message),
            needsReauth: upstream.status === 401,
          };
        }
        const batch = Array.isArray(data.chromeBrowserProfiles)
          ? data.chromeBrowserProfiles
          : Array.isArray(data.chromeUserProfiles)
          ? data.chromeUserProfiles
          : Array.isArray(data.profiles)
          ? data.profiles
          : [];
        collected.push(...batch);
        if (!data.nextPageToken) break;
        pageToken = data.nextPageToken;
      }
      return { profiles: collected, error: null, needsReauth: false };
    };

    const includeBrowsers = req.query.includeBrowsers === '1';

    const [profilesOutcome, browsersOutcome] = await Promise.allSettled([
      fetchAllManagedProfiles(),
      includeBrowsers
        ? fetch(
            'https://admin.googleapis.com/admin/directory/v1/customer/my_customer/devices/chromebrowsers?projection=FULL&maxResults=100',
            { headers }
          )
        : Promise.resolve(null),
    ]);

    let browsers: unknown[] = [];
    let browsersError: string | null = null;
    let profiles: unknown[] = [];
    let profilesError: string | null = null;
    let needsReauth = false;

    if (profilesOutcome.status === 'fulfilled') {
      profiles = profilesOutcome.value.profiles;
      profilesError = profilesOutcome.value.error;
      if (profilesOutcome.value.needsReauth) needsReauth = true;
    } else {
      profilesError =
        profilesOutcome.reason instanceof Error
          ? profilesOutcome.reason.message
          : 'Unable to reach Chrome Management Profiles API.';
    }

    if (includeBrowsers && browsersOutcome.status === 'fulfilled' && browsersOutcome.value) {
      const upstream = browsersOutcome.value;
      const data = (await upstream.json().catch(() => ({}))) as DirectoryBrowsersBody;
      if (!upstream.ok) {
        if (upstream.status === 401 && !profiles.length) needsReauth = true;
        browsersError = formatGoogleApiError(upstream.status, data.error?.message);
      } else {
        browsers = Array.isArray(data.browsers) ? data.browsers : [];
      }
    } else if (includeBrowsers && browsersOutcome.status === 'rejected') {
      browsersError =
        browsersOutcome.reason instanceof Error
          ? browsersOutcome.reason.message
          : 'Unable to reach Admin SDK Chrome Browsers API.';
    }

    res.json({
      browsers,
      profiles,
      browsersError,
      profilesError,
      needsReauth,
    });
  });

  // =========================================================================
  // Android Management API Proxy (pass-through user OAuth Bearer token)
  // =========================================================================

  const ANDROID_API_BASE = 'https://androidmanagement.googleapis.com/v1';

  const extractBearer = (req: Request): string | null => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
    const token = authHeader.slice('Bearer '.length).trim();
    if (!token || token.length > 4096) return null;
    return token;
  };

  app.get('/api/android-mdm/enterprises', async (req: Request, res: Response) => {
    const token = extractBearer(req);
    if (!token) {
      res.status(401).json({ error: 'Missing Google access token.' });
      return;
    }
    const projectId =
      typeof req.query.projectId === 'string' && /^[a-z0-9-]{4,64}$/.test(req.query.projectId)
        ? req.query.projectId
        : FIREBASE_PROJECT_ID;
    try {
      const upstream = await fetch(
        `${ANDROID_API_BASE}/enterprises?projectId=${encodeURIComponent(projectId)}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      const data = await upstream.json().catch(() => ({}));
      res.status(upstream.status).json(data);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to reach Android Management API.',
      });
    }
  });

  app.post('/api/android-mdm/signup-url', async (req: Request, res: Response) => {
    const token = extractBearer(req);
    if (!token) {
      res.status(401).json({ error: 'Missing Google access token.' });
      return;
    }
    const body = (req.body || {}) as { projectId?: unknown; callbackUrl?: unknown };
    const projectId =
      typeof body.projectId === 'string' && /^[a-z0-9-]{4,64}$/.test(body.projectId)
        ? body.projectId
        : FIREBASE_PROJECT_ID;
    const callbackUrl = typeof body.callbackUrl === 'string' ? body.callbackUrl.trim() : '';
    if (!/^https?:\/\//i.test(callbackUrl)) {
      res.status(400).json({ error: 'A valid http/https callbackUrl is required.' });
      return;
    }
    try {
      const qs = new URLSearchParams({ projectId, callbackUrl }).toString();
      const upstream = await fetch(`${ANDROID_API_BASE}/signupUrls?${qs}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await upstream.json().catch(() => ({}));
      res.status(upstream.status).json(data);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to reach Android Management API.',
      });
    }
  });

  app.post('/api/android-mdm/enterprises', async (req: Request, res: Response) => {
    const token = extractBearer(req);
    if (!token) {
      res.status(401).json({ error: 'Missing Google access token.' });
      return;
    }
    const body = (req.body || {}) as {
      projectId?: unknown;
      signupUrlName?: unknown;
      enterpriseToken?: unknown;
      enterpriseDisplayName?: unknown;
    };
    const projectId =
      typeof body.projectId === 'string' && /^[a-z0-9-]{4,64}$/.test(body.projectId)
        ? body.projectId
        : FIREBASE_PROJECT_ID;
    const signupUrlName = typeof body.signupUrlName === 'string' ? body.signupUrlName.trim() : '';
    const enterpriseToken =
      typeof body.enterpriseToken === 'string' ? body.enterpriseToken.trim() : '';
    if (!/^signupUrls\/[a-zA-Z0-9_-]+$/.test(signupUrlName) || !enterpriseToken) {
      res.status(400).json({ error: 'Valid signupUrlName and enterpriseToken are required.' });
      return;
    }
    const displayName =
      typeof body.enterpriseDisplayName === 'string' && body.enterpriseDisplayName.trim()
        ? body.enterpriseDisplayName.trim().slice(0, 80)
        : 'PWX Global Android MDM';
    try {
      const qs = new URLSearchParams({
        projectId,
        signupUrlName,
        enterpriseToken,
      }).toString();
      const upstream = await fetch(`${ANDROID_API_BASE}/enterprises?${qs}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ enterpriseDisplayName: displayName }),
      });
      const data = await upstream.json().catch(() => ({}));
      res.status(upstream.status).json(data);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to bind Android Enterprise.',
      });
    }
  });

  app.get('/api/android-mdm/devices', async (req: Request, res: Response) => {
    const token = extractBearer(req);
    if (!token) {
      res.status(401).json({ error: 'Missing Google access token.' });
      return;
    }
    const enterpriseName =
      typeof req.query.enterpriseName === 'string' ? req.query.enterpriseName.trim() : '';
    if (!isValidEnterpriseName(enterpriseName)) {
      res.status(400).json({ error: 'Valid enterpriseName is required.' });
      return;
    }
    try {
      const upstream = await fetch(`${ANDROID_API_BASE}/${enterpriseName}/devices?pageSize=100`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await upstream.json().catch(() => ({}));
      res.status(upstream.status).json(data);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to fetch Android devices.',
      });
    }
  });

  app.post('/api/android-mdm/devices/command', async (req: Request, res: Response) => {
    const token = extractBearer(req);
    if (!token) {
      res.status(401).json({ error: 'Missing Google access token.' });
      return;
    }
    const body = (req.body || {}) as {
      deviceName?: unknown;
      command?: { type?: unknown; [key: string]: unknown };
    };
    const deviceName = typeof body.deviceName === 'string' ? body.deviceName.trim() : '';
    const cmdType = typeof body.command?.type === 'string' ? body.command.type.trim() : '';
    if (!isValidDeviceName(deviceName) || !ALLOWED_ANDROID_COMMANDS.has(cmdType)) {
      res.status(400).json({ error: 'Valid deviceName and supported command type are required.' });
      return;
    }
    try {
      const upstream = await fetch(`${ANDROID_API_BASE}/${deviceName}:issueCommand`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(body.command),
      });
      const data = await upstream.json().catch(() => ({}));
      res.status(upstream.status).json(data);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to issue Android device command.',
      });
    }
  });

  app.post('/api/android-mdm/devices/wipe', async (req: Request, res: Response) => {
    const token = extractBearer(req);
    if (!token) {
      res.status(401).json({ error: 'Missing Google access token.' });
      return;
    }
    const body = (req.body || {}) as { deviceName?: unknown; preserveResetProtection?: unknown };
    const deviceName = typeof body.deviceName === 'string' ? body.deviceName.trim() : '';
    if (!isValidDeviceName(deviceName)) {
      res.status(400).json({ error: 'Valid deviceName is required.' });
      return;
    }
    const qs = body.preserveResetProtection
      ? '?wipeDataFlags=PRESERVE_RESET_PROTECTION_DATA'
      : '';
    try {
      const upstream = await fetch(`${ANDROID_API_BASE}/${deviceName}${qs}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await upstream.json().catch(() => ({}));
      res.status(upstream.status).json(data);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to wipe Android device.',
      });
    }
  });

  app.get('/api/android-mdm/policies', async (req: Request, res: Response) => {
    const token = extractBearer(req);
    if (!token) {
      res.status(401).json({ error: 'Missing Google access token.' });
      return;
    }
    const enterpriseName =
      typeof req.query.enterpriseName === 'string' ? req.query.enterpriseName.trim() : '';
    if (!isValidEnterpriseName(enterpriseName)) {
      res.status(400).json({ error: 'Valid enterpriseName is required.' });
      return;
    }
    try {
      const upstream = await fetch(`${ANDROID_API_BASE}/${enterpriseName}/policies`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await upstream.json().catch(() => ({}));
      res.status(upstream.status).json(data);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to fetch Android policies.',
      });
    }
  });

  app.put('/api/android-mdm/policies', async (req: Request, res: Response) => {
    const token = extractBearer(req);
    if (!token) {
      res.status(401).json({ error: 'Missing Google access token.' });
      return;
    }
    const body = (req.body || {}) as {
      enterpriseName?: unknown;
      policyId?: unknown;
      policy?: unknown;
    };
    const enterpriseName =
      typeof body.enterpriseName === 'string' ? body.enterpriseName.trim() : '';
    const policyId = sanitizePolicyId(typeof body.policyId === 'string' ? body.policyId : 'default');
    if (!isValidEnterpriseName(enterpriseName) || !body.policy || typeof body.policy !== 'object') {
      res.status(400).json({ error: 'Valid enterpriseName and policy object are required.' });
      return;
    }
    try {
      const upstream = await fetch(
        `${ANDROID_API_BASE}/${enterpriseName}/policies/${encodeURIComponent(policyId)}`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(body.policy),
        }
      );
      const data = await upstream.json().catch(() => ({}));
      res.status(upstream.status).json(data);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to save Android policy.',
      });
    }
  });

  app.post('/api/android-mdm/enrollment-tokens', async (req: Request, res: Response) => {
    const token = extractBearer(req);
    if (!token) {
      res.status(401).json({ error: 'Missing Google access token.' });
      return;
    }
    const body = (req.body || {}) as {
      enterpriseName?: unknown;
      policyName?: unknown;
      durationSeconds?: unknown;
    };
    const enterpriseName =
      typeof body.enterpriseName === 'string' ? body.enterpriseName.trim() : '';
    const policyName = typeof body.policyName === 'string' ? body.policyName.trim() : '';
    if (!isValidEnterpriseName(enterpriseName) || !policyName.startsWith(`${enterpriseName}/policies/`)) {
      res.status(400).json({ error: 'Valid enterpriseName and matching policyName are required.' });
      return;
    }
    const duration =
      typeof body.durationSeconds === 'number' && Number.isFinite(body.durationSeconds)
        ? Math.max(300, Math.min(2592000, Math.round(body.durationSeconds)))
        : 604800;
    try {
      const upstream = await fetch(`${ANDROID_API_BASE}/${enterpriseName}/enrollmentTokens`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          policyName,
          duration: `${duration}s`,
        }),
      });
      const data = await upstream.json().catch(() => ({}));
      res.status(upstream.status).json(data);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to create Android enrollment token.',
      });
    }
  });

  app.post('/api/android-mdm/web-token', async (req: Request, res: Response) => {
    const token = extractBearer(req);
    if (!token) {
      res.status(401).json({ error: 'Missing Google access token.' });
      return;
    }
    const body = (req.body || {}) as {
      enterpriseName?: unknown;
      parentFrameUrl?: unknown;
    };
    const enterpriseName =
      typeof body.enterpriseName === 'string' ? body.enterpriseName.trim() : '';
    const rawParentUrl =
      typeof body.parentFrameUrl === 'string' ? body.parentFrameUrl.trim() : '';

    if (!isValidEnterpriseName(enterpriseName)) {
      res.status(400).json({ error: 'Valid enterpriseName is required.' });
      return;
    }

    let safeParentUrl = '';
    try {
      const parsed = new URL(rawParentUrl);
      if (parsed.protocol !== 'https:') {
        res.status(400).json({
          error: 'Managed Google Play requires an HTTPS parentFrameUrl.',
        });
        return;
      }
      safeParentUrl = parsed.origin;
    } catch {
      res.status(400).json({ error: 'Valid HTTPS parentFrameUrl is required.' });
      return;
    }

    try {
      const upstream = await fetch(`${ANDROID_API_BASE}/${enterpriseName}/webTokens`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          parentFrameUrl: safeParentUrl,
        }),
      });
      const data = await upstream.json().catch(() => ({}));
      res.status(upstream.status).json(data);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to create Managed Google Play web token.',
      });
    }
  });

  // =========================================================================
  // Apple .mobileconfig Profile Generator (Firebase-authenticated)
  // =========================================================================

  app.post('/api/apple-mdm/profile', async (req: Request, res: Response) => {
    const idToken = extractBearer(req);
    if (!idToken) {
      res.status(401).json({ error: 'Missing Firebase authentication token.' });
      return;
    }
    try {
      await verifyFirebaseIdToken(idToken, FIREBASE_PROJECT_ID);
      const body = (req.body || {}) as Record<string, unknown>;
      const xml = buildAppleMobileConfigXml({
        organization: String(body.organization || 'PWX Global'),
        displayName: String(body.displayName || 'PWX Global MDM Baseline'),
        identifierPrefix: String(body.identifierPrefix || 'com.pwxglobal.mdm'),
        requirePasscode: body.requirePasscode !== false,
        minPasscodeLength: Number(body.minPasscodeLength || 6),
        maxInactivityMinutes: Number(body.maxInactivityMinutes || 5),
        disableCamera: Boolean(body.disableCamera),
        disableAppInstall: Boolean(body.disableAppInstall),
        requireEncryptedBackup: Boolean(body.requireEncryptedBackup),
        wifiSsid: typeof body.wifiSsid === 'string' ? body.wifiSsid : undefined,
        wifiPassword: typeof body.wifiPassword === 'string' ? body.wifiPassword : undefined,
        mdmServerUrl: typeof body.mdmServerUrl === 'string' ? body.mdmServerUrl : undefined,
        apnsTopic: typeof body.apnsTopic === 'string' ? body.apnsTopic : undefined,
      });
      res.setHeader('Content-Type', 'application/x-apple-aspen-config; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="pwx-global-mdm.mobileconfig"');
      res.send(xml);
    } catch (err) {
      res.status(401).json({
        error: err instanceof Error ? err.message : 'Unable to generate Apple profile.',
      });
    }
  });

  // =========================================================================
  // Universal Cross-Platform MDM Check-In & Windows Script APIs
  // =========================================================================

  app.get('/api/mdm/checkin/token', async (req: Request, res: Response) => {
    const idToken = extractBearer(req);
    if (!idToken) {
      res.status(401).json({ error: 'Missing Firebase authentication token.' });
      return;
    }
    try {
      const { uid } = await verifyFirebaseIdToken(idToken, FIREBASE_PROJECT_ID);
      const token = mintMdmCheckinToken(uid);
      const origin = resolveRequestOrigin(
        req,
        typeof req.query.o === 'string' ? req.query.o : undefined
      );
      res.json({
        token,
        checkinUrl: `${origin}/api/mdm/checkin`,
      });
    } catch (err) {
      res.status(401).json({
        error: err instanceof Error ? err.message : 'Unable to issue check-in token.',
      });
    }
  });

  app.get('/api/mdm/checkin/devices', async (req: Request, res: Response) => {
    const idToken = extractBearer(req);
    if (!idToken) {
      res.status(401).json({ error: 'Missing Firebase authentication token.' });
      return;
    }
    try {
      const { uid } = await verifyFirebaseIdToken(idToken, FIREBASE_PROJECT_ID);
      res.json({ devices: listMdmCheckins(uid) });
    } catch (err) {
      res.status(401).json({
        error: err instanceof Error ? err.message : 'Unable to list checked-in devices.',
      });
    }
  });

  app.post('/api/mdm/checkin', (req: Request, res: Response) => {
    const token = extractBearer(req);
    if (!token) {
      res.status(401).json({ error: 'Missing check-in Bearer token.' });
      return;
    }
    const ownerId = verifyMdmCheckinToken(token);
    if (!ownerId) {
      res.status(403).json({ error: 'Invalid check-in token.' });
      return;
    }
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const record = recordMdmCheckin(ownerId, body, req.ip || '—');
      res.json({ ok: true, record });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Invalid check-in payload.',
      });
    }
  });

  app.post('/api/windows-mdm/script', async (req: Request, res: Response) => {
    const idToken = extractBearer(req);
    if (!idToken) {
      res.status(401).json({ error: 'Missing Firebase authentication token.' });
      return;
    }
    try {
      const { uid } = await verifyFirebaseIdToken(idToken, FIREBASE_PROJECT_ID);
      const body = (req.body || {}) as {
        serverOrigin?: unknown;
        enforceScreenLock?: unknown;
        screenLockMinutes?: unknown;
      };
      const origin = resolveRequestOrigin(
        req,
        typeof body.serverOrigin === 'string' ? body.serverOrigin : undefined
      );
      const checkinToken = mintMdmCheckinToken(uid);
      const script = buildWindowsEnrollmentScript({
        serverOrigin: origin,
        checkinToken,
        enforceScreenLock: body.enforceScreenLock !== false,
        screenLockMinutes: Number(body.screenLockMinutes || 10),
      });
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="pwx-global-enroll.ps1"');
      res.send(script);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to generate Windows script.';
      res.status(msg.includes('Invalid server origin') ? 400 : 401).json({ error: msg });
    }
  });

  // =========================================================================
  // Linux, KDE Plasma 6 & Bazzite MDM (Self-Extracting .bin Installer + API)
  // =========================================================================

  app.get('/api/linux-mdm/policy', async (req: Request, res: Response) => {
    const idToken = extractBearer(req);
    if (!idToken) {
      res.status(401).json({ error: 'Missing Firebase authentication token.' });
      return;
    }
    try {
      const { uid } = await verifyFirebaseIdToken(idToken, FIREBASE_PROJECT_ID);
      res.json({ policy: getLinuxMdmPolicy(uid) });
    } catch (err) {
      res.status(401).json({
        error: err instanceof Error ? err.message : 'Unable to load Linux policy.',
      });
    }
  });

  app.put('/api/linux-mdm/policy', async (req: Request, res: Response) => {
    const idToken = extractBearer(req);
    if (!idToken) {
      res.status(401).json({ error: 'Missing Firebase authentication token.' });
      return;
    }
    try {
      const { uid } = await verifyFirebaseIdToken(idToken, FIREBASE_PROJECT_ID);
      const saved = saveLinuxMdmPolicy(uid, (req.body || {}) as Record<string, unknown>);
      res.json({ ok: true, policy: saved });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to save Linux policy.',
      });
    }
  });

  app.get('/api/linux-mdm/devices', async (req: Request, res: Response) => {
    const idToken = extractBearer(req);
    if (!idToken) {
      res.status(401).json({ error: 'Missing Firebase authentication token.' });
      return;
    }
    try {
      const { uid } = await verifyFirebaseIdToken(idToken, FIREBASE_PROJECT_ID);
      res.json({ devices: listLinuxDevices(uid) });
    } catch (err) {
      res.status(401).json({
        error: err instanceof Error ? err.message : 'Unable to list Linux devices.',
      });
    }
  });

  app.delete('/api/linux-mdm/devices/:deviceId', async (req: Request, res: Response) => {
    const idToken = extractBearer(req);
    if (!idToken) {
      res.status(401).json({ error: 'Missing Firebase authentication token.' });
      return;
    }
    try {
      const { uid } = await verifyFirebaseIdToken(idToken, FIREBASE_PROJECT_ID);
      const ok = deleteLinuxDevice(uid, String(req.params.deviceId || ''));
      res.json({ ok });
    } catch (err) {
      res.status(401).json({
        error: err instanceof Error ? err.message : 'Unable to remove Linux device.',
      });
    }
  });

  app.get('/api/linux-mdm/commands', async (req: Request, res: Response) => {
    const idToken = extractBearer(req);
    if (!idToken) {
      res.status(401).json({ error: 'Missing Firebase authentication token.' });
      return;
    }
    try {
      const { uid } = await verifyFirebaseIdToken(idToken, FIREBASE_PROJECT_ID);
      res.json({ commands: listLinuxCommands(uid) });
    } catch (err) {
      res.status(401).json({
        error: err instanceof Error ? err.message : 'Unable to load Linux commands.',
      });
    }
  });

  app.post('/api/linux-mdm/command', async (req: Request, res: Response) => {
    const idToken = extractBearer(req);
    if (!idToken) {
      res.status(401).json({ error: 'Missing Firebase authentication token.' });
      return;
    }
    try {
      const { uid } = await verifyFirebaseIdToken(idToken, FIREBASE_PROJECT_ID);
      const body = (req.body || {}) as {
        deviceId?: unknown;
        type?: unknown;
        payload?: unknown;
      };
      const command = enqueueLinuxCommand(
        uid,
        String(body.deviceId || ''),
        String(body.type || '') as LinuxCommandType,
        body.payload
      );
      if (command.type === 'START_REMOTE_CONTROL' && command.payload?.transport !== 'krdp') {
        clearLinuxWebRtcQueues(uid, command.deviceId);
      }
      res.json({ ok: true, command });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to queue Linux command.',
      });
    }
  });

  app.post('/api/linux-mdm/installer', async (req: Request, res: Response) => {
    const idToken = extractBearer(req);
    if (!idToken) {
      res.status(401).json({ error: 'Missing Firebase authentication token.' });
      return;
    }
    try {
      const { uid } = await verifyFirebaseIdToken(idToken, FIREBASE_PROJECT_ID);
      const body = (req.body || {}) as { serverOrigin?: unknown };
      const origin = resolveRequestOrigin(
        req,
        typeof body.serverOrigin === 'string' ? body.serverOrigin : undefined
      );
      const checkinToken = mintMdmCheckinToken(uid);
      const binContent = generateOwnerLinuxBinInstaller({
        ownerId: uid,
        serverOrigin: origin,
        checkinToken,
      });
      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('Content-Disposition', 'attachment; filename="pwx-global-mdm-linux.bin"');
      res.setHeader('Cache-Control', 'no-store');
      res.send(binContent);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to build Linux .bin installer.';
      res.status(msg.includes('Invalid server origin') ? 400 : 401).json({ error: msg });
    }
  });

  app.post('/api/linux-mdm/agent/sync', (req: Request, res: Response) => {
    const token = extractBearer(req);
    if (!token) {
      res.status(401).json({ error: 'Missing check-in Bearer token.' });
      return;
    }
    const ownerId = verifyMdmCheckinToken(token);
    if (!ownerId) {
      res.status(403).json({ error: 'Invalid check-in token.' });
      return;
    }
    try {
      const result = recordLinuxDeviceSync(
        ownerId,
        (req.body || {}) as Record<string, unknown>,
        req.ip || '—'
      );
      const origin = resolveRequestOrigin(req);
      res.json({
        ok: true,
        ...result,
        latestAgentVersion: LINUX_AGENT_VERSION,
        latestAgentVersionCode: LINUX_AGENT_VERSION_CODE,
        agentUpdateUrl: `${origin}/api/linux-mdm/agent/bundle`,
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Invalid Linux sync payload.',
      });
    }
  });

  app.get('/api/linux-mdm/agent/bundle', async (req: Request, res: Response) => {
    const token = extractBearer(req);
    if (!token) {
      res.status(401).json({ error: 'Missing check-in Bearer token.' });
      return;
    }
    const ownerId = verifyMdmCheckinToken(token);
    if (!ownerId) {
      res.status(403).json({ error: 'Invalid check-in token.' });
      return;
    }
    try {
      const bundle = await buildLinuxAgentBundle();
      res.setHeader('Cache-Control', 'no-store');
      res.json(bundle);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to build Linux update bundle.',
      });
    }
  });

  app.post('/api/linux-mdm/remote/frame', (req: Request, res: Response) => {
    const token = extractBearer(req);
    if (!token) {
      res.status(401).json({ error: 'Missing check-in Bearer token.' });
      return;
    }
    const ownerId = verifyMdmCheckinToken(token);
    if (!ownerId) {
      res.status(403).json({ error: 'Invalid check-in token.' });
      return;
    }
    try {
      const actions = storeLinuxRemoteFrameAndPopActions(
        ownerId,
        (req.body || {}) as Record<string, unknown>
      );
      res.json({ ok: true, actions });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Invalid remote frame payload.',
      });
    }
  });

  app.get('/api/linux-mdm/remote/frame/:deviceId', async (req: Request, res: Response) => {
    const idToken = extractBearer(req);
    if (!idToken) {
      res.status(401).json({ error: 'Missing Firebase authentication token.' });
      return;
    }
    try {
      const { uid } = await verifyFirebaseIdToken(idToken, FIREBASE_PROJECT_ID);
      const frame = getActiveLinuxRemoteFrame(uid, String(req.params.deviceId || ''));
      res.json({ active: Boolean(frame), frame });
    } catch (err) {
      res.status(401).json({
        error: err instanceof Error ? err.message : 'Unable to read Linux remote frame.',
      });
    }
  });

  app.post('/api/linux-mdm/remote/input/:deviceId', async (req: Request, res: Response) => {
    const idToken = extractBearer(req);
    if (!idToken) {
      res.status(401).json({ error: 'Missing Firebase authentication token.' });
      return;
    }
    try {
      const { uid } = await verifyFirebaseIdToken(idToken, FIREBASE_PROJECT_ID);
      const queued = enqueueLinuxRemoteAction(
        uid,
        String(req.params.deviceId || ''),
        (req.body || {}) as Record<string, unknown>
      );
      res.json({ ok: true, queued });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to queue Linux remote input.',
      });
    }
  });

  app.post('/api/linux-mdm/webrtc/signal', async (req: Request, res: Response) => {
    const token = extractBearer(req);
    if (!token) {
      res.status(401).json({ error: 'Missing authentication token.' });
      return;
    }
    try {
      const checkinOwner = verifyMdmCheckinToken(token);
      if (checkinOwner) {
        const signal = pushLinuxWebRtcSignal(
          checkinOwner,
          'agent',
          (req.body || {}) as Record<string, unknown>
        );
        res.json({ ok: true, id: signal.id });
        return;
      }
      const { uid } = await verifyFirebaseIdToken(token, FIREBASE_PROJECT_ID);
      const signal = pushLinuxWebRtcSignal(
        uid,
        'admin',
        (req.body || {}) as Record<string, unknown>
      );
      res.json({ ok: true, id: signal.id });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to send WebRTC signal.',
      });
    }
  });

  app.get('/api/linux-mdm/webrtc/signal/:deviceId', async (req: Request, res: Response) => {
    const token = extractBearer(req);
    if (!token) {
      res.status(401).json({ error: 'Missing authentication token.' });
      return;
    }
    const deviceId = String(req.params.deviceId || '');
    try {
      const checkinOwner = verifyMdmCheckinToken(token);
      if (checkinOwner) {
        const signals = popLinuxWebRtcSignals(checkinOwner, deviceId, 'agent');
        res.json({ ok: true, signals });
        return;
      }
      const { uid } = await verifyFirebaseIdToken(token, FIREBASE_PROJECT_ID);
      const signals = popLinuxWebRtcSignals(uid, deviceId, 'admin');
      res.json({ ok: true, signals });
    } catch (err) {
      res.status(401).json({
        error: err instanceof Error ? err.message : 'Unable to poll WebRTC signals.',
      });
    }
  });

  app.post('/api/linux-mdm/agent/ack', (req: Request, res: Response) => {
    const token = extractBearer(req);
    if (!token) {
      res.status(401).json({ error: 'Missing check-in Bearer token.' });
      return;
    }
    const ownerId = verifyMdmCheckinToken(token);
    if (!ownerId) {
      res.status(403).json({ error: 'Invalid check-in token.' });
      return;
    }
    const body = (req.body || {}) as {
      commandId?: unknown;
      status?: unknown;
      resultMessage?: unknown;
    };
    const ok = ackLinuxCommand(
      ownerId,
      String(body.commandId || ''),
      String(body.status || 'failed'),
      String(body.resultMessage || '')
    );
    res.json({ ok });
  });

  // =========================================================================
  // Direct Android Device Owner MDM (Zero Google Cloud Quota)
  // =========================================================================

  app.get('/api/mdm/dpc/policy', async (req: Request, res: Response) => {
    const idToken = extractBearer(req);
    if (!idToken) {
      res.status(401).json({ error: 'Missing Firebase authentication token.' });
      return;
    }
    try {
      const { uid } = await verifyFirebaseIdToken(idToken, FIREBASE_PROJECT_ID);
      res.json({ policy: getDirectDpcPolicy(uid) });
    } catch (err) {
      res.status(401).json({
        error: err instanceof Error ? err.message : 'Unable to load Direct DPC policy.',
      });
    }
  });

  app.put('/api/mdm/dpc/policy', async (req: Request, res: Response) => {
    const idToken = extractBearer(req);
    if (!idToken) {
      res.status(401).json({ error: 'Missing Firebase authentication token.' });
      return;
    }
    try {
      const { uid } = await verifyFirebaseIdToken(idToken, FIREBASE_PROJECT_ID);
      const saved = saveDirectDpcPolicy(uid, (req.body || {}) as Record<string, unknown>);
      res.json({ ok: true, policy: saved });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to save Direct DPC policy.',
      });
    }
  });

  app.get('/api/mdm/dpc/commands', async (req: Request, res: Response) => {
    const idToken = extractBearer(req);
    if (!idToken) {
      res.status(401).json({ error: 'Missing Firebase authentication token.' });
      return;
    }
    try {
      const { uid } = await verifyFirebaseIdToken(idToken, FIREBASE_PROJECT_ID);
      res.json({ commands: listDirectDpcCommands(uid) });
    } catch (err) {
      res.status(401).json({
        error: err instanceof Error ? err.message : 'Unable to load DPC commands.',
      });
    }
  });

  app.post('/api/mdm/dpc/command', async (req: Request, res: Response) => {
    const idToken = extractBearer(req);
    if (!idToken) {
      res.status(401).json({ error: 'Missing Firebase authentication token.' });
      return;
    }
    try {
      const { uid } = await verifyFirebaseIdToken(idToken, FIREBASE_PROJECT_ID);
      const body = (req.body || {}) as {
        deviceId?: unknown;
        type?: unknown;
        payload?: Record<string, unknown>;
      };
      const deviceId = typeof body.deviceId === 'string' ? body.deviceId : '';
      const type = (typeof body.type === 'string' ? body.type.trim().toUpperCase() : '') as DirectDpcCommandType;
      const command = enqueueDirectDpcCommand(uid, deviceId, type, body.payload);
      res.json({ ok: true, command });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to queue DPC command.';
      res.status(msg.includes('Firebase') || msg.includes('token') ? 401 : 400).json({ error: msg });
    }
  });

  app.get('/api/mdm/dpc/scripts', async (req: Request, res: Response) => {
    const idToken = extractBearer(req);
    if (!idToken) {
      res.status(401).json({ error: 'Missing Firebase authentication token.' });
      return;
    }
    try {
      const { uid } = await verifyFirebaseIdToken(idToken, FIREBASE_PROJECT_ID);
      res.json({
        scripts: listDirectDpcScripts(uid),
        logs: listDirectDpcScriptLogs(uid),
        allowedActions: Array.from(ALLOWED_DPM_SCRIPT_ACTIONS).sort(),
      });
    } catch (err) {
      res.status(401).json({
        error: err instanceof Error ? err.message : 'Unable to load DPM scripts.',
      });
    }
  });

  app.post('/api/mdm/dpc/scripts', async (req: Request, res: Response) => {
    const idToken = extractBearer(req);
    if (!idToken) {
      res.status(401).json({ error: 'Missing Firebase authentication token.' });
      return;
    }
    try {
      const { uid } = await verifyFirebaseIdToken(idToken, FIREBASE_PROJECT_ID);
      const script = saveDirectDpcScript(uid, (req.body || {}) as Record<string, unknown>);
      res.json({ ok: true, script });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to save DPM script.';
      res.status(msg.includes('Firebase') || msg.includes('token') ? 401 : 400).json({ error: msg });
    }
  });

  app.delete('/api/mdm/dpc/scripts/:id', async (req: Request, res: Response) => {
    const idToken = extractBearer(req);
    if (!idToken) {
      res.status(401).json({ error: 'Missing Firebase authentication token.' });
      return;
    }
    try {
      const { uid } = await verifyFirebaseIdToken(idToken, FIREBASE_PROJECT_ID);
      const scriptId = String(req.params.id || '').trim();
      const deleted = deleteDirectDpcScript(uid, scriptId);
      res.json({ ok: deleted });
    } catch (err) {
      res.status(401).json({
        error: err instanceof Error ? err.message : 'Unable to delete DPM script.',
      });
    }
  });

  app.post('/api/mdm/dpc/scripts/:id/run', async (req: Request, res: Response) => {
    const idToken = extractBearer(req);
    if (!idToken) {
      res.status(401).json({ error: 'Missing Firebase authentication token.' });
      return;
    }
    try {
      const { uid } = await verifyFirebaseIdToken(idToken, FIREBASE_PROJECT_ID);
      const scriptId = String(req.params.id || '').trim();
      const script = listDirectDpcScripts(uid).find((s) => s.id === scriptId);
      if (!script) {
        res.status(404).json({ error: 'Script not found.' });
        return;
      }
      const body = (req.body || {}) as { deviceId?: unknown };
      const explicitDevice = typeof body.deviceId === 'string' ? body.deviceId.trim() : '';
      const targets = explicitDevice
        ? [explicitDevice]
        : script.targetScope === 'device' && script.targetDeviceId
          ? [script.targetDeviceId]
          : listMdmCheckins(uid)
              .filter((d) => d.platform === 'Android')
              .map((d) => d.deviceId);
      if (targets.length === 0) {
        res.status(400).json({ error: 'No enrolled Android devices found to target.' });
        return;
      }
      const queued = targets.map((devId) =>
        enqueueDirectDpcCommand(uid, devId, 'RUN_SCRIPT', { scriptId: script.id })
      );
      res.json({ ok: true, queuedCount: queued.length, commands: queued });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to queue DPM script.';
      res.status(msg.includes('Firebase') || msg.includes('token') ? 401 : 400).json({ error: msg });
    }
  });

  app.post('/api/mdm/dpc/script-logs', (req: Request, res: Response) => {
    const token = extractBearer(req);
    if (!token) {
      res.status(401).json({ error: 'Missing check-in Bearer token.' });
      return;
    }
    const ownerId = verifyMdmCheckinToken(token);
    if (!ownerId) {
      res.status(403).json({ error: 'Invalid check-in token.' });
      return;
    }
    const body = (req.body || {}) as { deviceId?: unknown; logs?: unknown };
    const deviceId = typeof body.deviceId === 'string' ? body.deviceId : '';
    const added = recordDirectDpcScriptLogs(ownerId, deviceId, body.logs);
    res.json({ ok: true, added });
  });

  app.post('/api/mdm/dpc/sync', (req: Request, res: Response) => {
    const token = extractBearer(req);
    if (!token) {
      res.status(401).json({ error: 'Missing check-in Bearer token.' });
      return;
    }
    const ownerId = verifyMdmCheckinToken(token);
    if (!ownerId) {
      res.status(403).json({ error: 'Invalid check-in token.' });
      return;
    }
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const record = recordMdmCheckin(ownerId, { ...body, platform: 'Android' }, req.ip || '—');
      const policy = getDirectDpcPolicy(ownerId);
      const scripts = listDirectDpcScripts(ownerId);
      const pendingCommands = popDirectDpcCommands(ownerId, record.deviceId);
      res.json({ ok: true, record, policy, scripts, pendingCommands });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Invalid DPC sync payload.',
      });
    }
  });

  // ---- Remote Support / Enforced Remote Control Relay ----
  app.post('/api/mdm/dpc/remote/frame', (req: Request, res: Response) => {
    const token = extractBearer(req);
    if (!token) {
      res.status(401).json({ error: 'Missing check-in Bearer token.' });
      return;
    }
    const ownerId = verifyMdmCheckinToken(token);
    if (!ownerId) {
      res.status(403).json({ error: 'Invalid check-in token.' });
      return;
    }
    try {
      const actions = storeRemoteFrameAndPopActions(ownerId, (req.body || {}) as Record<string, unknown>);
      res.json({ ok: true, actions });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Invalid remote frame payload.',
      });
    }
  });

  app.get('/api/mdm/dpc/remote/frame/:deviceId', async (req: Request, res: Response) => {
    const idToken = extractBearer(req);
    if (!idToken) {
      res.status(401).json({ error: 'Missing Firebase authentication token.' });
      return;
    }
    try {
      const { uid } = await verifyFirebaseIdToken(idToken, FIREBASE_PROJECT_ID);
      const deviceId = String(req.params.deviceId || '').trim();
      const frame = getActiveRemoteFrame(uid, deviceId);
      if (!frame) {
        res.json({ active: false, frame: null });
        return;
      }
      res.setHeader('Cache-Control', 'no-store');
      res.json({ active: true, frame });
    } catch (err) {
      res.status(401).json({
        error: err instanceof Error ? err.message : 'Unable to load remote frame.',
      });
    }
  });

  app.post('/api/mdm/dpc/remote/input/:deviceId', async (req: Request, res: Response) => {
    const idToken = extractBearer(req);
    if (!idToken) {
      res.status(401).json({ error: 'Missing Firebase authentication token.' });
      return;
    }
    try {
      const { uid } = await verifyFirebaseIdToken(idToken, FIREBASE_PROJECT_ID);
      const deviceId = String(req.params.deviceId || '').trim();
      const queued = enqueueRemoteAction(uid, deviceId, (req.body || {}) as Record<string, unknown>);
      res.json({ ok: true, queued });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to send remote action.';
      res.status(msg.includes('Firebase') || msg.includes('token') ? 401 : 400).json({ error: msg });
    }
  });

  // ---- Silent Background Antivirus API (VirusTotal v3 / MalwareBazaar / Heuristic) ----
  app.post('/api/mdm/dpc/av/scan', async (req: Request, res: Response) => {
    const token = extractBearer(req);
    if (!token) {
      res.status(401).json({ error: 'Missing check-in Bearer token.' });
      return;
    }
    const ownerId = verifyMdmCheckinToken(token);
    if (!ownerId) {
      res.status(403).json({ error: 'Invalid check-in token.' });
      return;
    }
    try {
      const policy = getDirectDpcPolicy(ownerId);
      const result = await processAvScanSubmission(ownerId, (req.body || {}) as Record<string, unknown>);
      res.json({
        ok: true,
        provider: result.provider,
        scannedCount: result.report.scannedCount,
        threatsCount: result.report.maliciousCount + result.report.suspiciousCount,
        maliciousPackages: result.maliciousPackages,
        autoSuspend: policy.avAutoSuspendMalicious,
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Invalid antivirus scan payload.',
      });
    }
  });

  app.get('/api/mdm/dpc/av/status', async (req: Request, res: Response) => {
    const idToken = extractBearer(req);
    if (!idToken) {
      res.status(401).json({ error: 'Missing Firebase authentication token.' });
      return;
    }
    try {
      await verifyFirebaseIdToken(idToken, FIREBASE_PROJECT_ID);
      res.json(getAvProviderStatus());
    } catch (err) {
      res.status(401).json({
        error: err instanceof Error ? err.message : 'Unable to load antivirus provider status.',
      });
    }
  });

  app.get('/api/mdm/dpc/av/reports', async (req: Request, res: Response) => {
    const idToken = extractBearer(req);
    if (!idToken) {
      res.status(401).json({ error: 'Missing Firebase authentication token.' });
      return;
    }
    try {
      const { uid } = await verifyFirebaseIdToken(idToken, FIREBASE_PROJECT_ID);
      res.json({
        reports: listAvReports(uid),
        providerStatus: getAvProviderStatus(),
      });
    } catch (err) {
      res.status(401).json({
        error: err instanceof Error ? err.message : 'Unable to load antivirus reports.',
      });
    }
  });

  app.delete('/api/mdm/dpc/av/reports/:deviceId', async (req: Request, res: Response) => {
    const idToken = extractBearer(req);
    if (!idToken) {
      res.status(401).json({ error: 'Missing Firebase authentication token.' });
      return;
    }
    try {
      const { uid } = await verifyFirebaseIdToken(idToken, FIREBASE_PROJECT_ID);
      const deleted = deleteAvReport(uid, String(req.params.deviceId || ''));
      res.json({ ok: deleted });
    } catch (err) {
      res.status(401).json({
        error: err instanceof Error ? err.message : 'Unable to delete antivirus report.',
      });
    }
  });

  app.post('/api/mdm/dpc/agent-project.zip', async (req: Request, res: Response) => {
    const idToken = extractBearer(req);
    if (!idToken) {
      res.status(401).json({ error: 'Missing Firebase authentication token.' });
      return;
    }
    try {
      const { uid } = await verifyFirebaseIdToken(idToken, FIREBASE_PROJECT_ID);
      const body = (req.body || {}) as { serverOrigin?: unknown };
      const origin = resolveRequestOrigin(
        req,
        typeof body.serverOrigin === 'string' ? body.serverOrigin : undefined
      );
      const checkinToken = mintMdmCheckinToken(uid);
      const zipBuffer = buildDirectDpcAgentZip(origin, checkinToken);
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="pwx-global-android-dpc.zip"'
      );
      res.setHeader('Cache-Control', 'no-store');
      res.send(zipBuffer);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to generate Android DPC project.';
      res.status(msg.includes('Invalid server origin') ? 400 : 401).json({ error: msg });
    }
  });

  app.get('/api/mdm/dpc/apk/meta', async (req: Request, res: Response) => {
    const idToken = extractBearer(req);
    if (!idToken) {
      res.status(401).json({ error: 'Missing Firebase authentication token.' });
      return;
    }
    try {
      const { uid } = await verifyFirebaseIdToken(idToken, FIREBASE_PROJECT_ID);
      const meta = getHostedDpcApkMeta(uid);
      if (!meta) {
        res.json({ apk: null });
        return;
      }
      const origin = resolveRequestOrigin(
        req,
        typeof req.query.origin === 'string' ? req.query.origin : undefined
      );
      res.json({
        apk: {
          ...meta,
          downloadUrl: `${origin}/api/mdm/dpc/apk/${meta.publicId}`,
        },
      });
    } catch (err) {
      res.status(401).json({
        error: err instanceof Error ? err.message : 'Unable to load hosted APK metadata.',
      });
    }
  });

  app.get('/api/mdm/dpc/apk/upload-token', async (req: Request, res: Response) => {
    const idToken = extractBearer(req);
    if (!idToken) {
      res.status(401).json({ error: 'Missing Firebase authentication token.' });
      return;
    }
    try {
      const { uid } = await verifyFirebaseIdToken(idToken, FIREBASE_PROJECT_ID);
      const origin = resolveRequestOrigin(
        req,
        typeof req.query.origin === 'string' ? req.query.origin : undefined
      );
      res.json({
        token: mintDpcApkUploadToken(uid),
        serverUrl: origin,
      });
    } catch (err) {
      res.status(401).json({
        error: err instanceof Error ? err.message : 'Unable to create APK upload token.',
      });
    }
  });

  app.post(
    '/api/mdm/dpc/apk',
    express.raw({
      type: ['application/vnd.android.package-archive', 'application/octet-stream'],
      limit: '80mb',
    }),
    async (req: Request, res: Response) => {
      const bearer = extractBearer(req);
      if (!bearer) {
        res.status(401).json({ error: 'Missing authentication token.' });
        return;
      }
      try {
        // Accept either the scoped GitHub Actions HMAC upload token OR a Firebase ID token
        const uploadOwnerId = verifyDpcApkUploadToken(bearer);
        const uid = uploadOwnerId || (await verifyFirebaseIdToken(bearer, FIREBASE_PROJECT_ID)).uid;
        if (!Buffer.isBuffer(req.body)) {
          res.status(400).json({ error: 'Upload the raw .apk binary file.' });
          return;
        }
        const rawVer = req.headers['x-agent-version-code'];
        const rawSig = req.headers['x-signature-checksum'];
        const rawName = req.headers['x-file-name'];
        const rawOrigin = req.headers['x-server-origin'];
        const signedRelease = String(req.headers['x-signed-release'] || '').toLowerCase() === 'true';
        const meta = saveHostedDpcApk(uid, req.body, {
          originalName: typeof rawName === 'string' ? decodeURIComponent(rawName) : undefined,
          versionCode: typeof rawVer === 'string' ? Number(rawVer) : undefined,
          signatureChecksum: typeof rawSig === 'string' ? rawSig : undefined,
        });
        const origin = resolveRequestOrigin(
          req,
          typeof rawOrigin === 'string' ? rawOrigin : undefined
        );
        const downloadUrl = `${origin}/api/mdm/dpc/apk/${meta.publicId}`;
        // Automatically point enrolled devices at newly built signed releases for silent OTA updates
        if (signedRelease && meta.versionCode > 0 && origin.startsWith('https://')) {
          const current = getDirectDpcPolicy(uid);
          saveDirectDpcPolicy(uid, {
            ...current,
            agentUpdateUrl: downloadUrl,
            agentUpdateVersionCode: meta.versionCode,
          });
        }
        res.json({
          ok: true,
          apk: {
            ...meta,
            downloadUrl,
          },
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to host APK file.';
        res.status(msg.includes('Firebase') || msg.includes('token') ? 401 : 400).json({ error: msg });
      }
    }
  );

  app.delete('/api/mdm/dpc/apk', async (req: Request, res: Response) => {
    const idToken = extractBearer(req);
    if (!idToken) {
      res.status(401).json({ error: 'Missing Firebase authentication token.' });
      return;
    }
    try {
      const { uid } = await verifyFirebaseIdToken(idToken, FIREBASE_PROJECT_ID);
      const deleted = deleteHostedDpcApk(uid);
      res.json({ ok: true, deleted });
    } catch (err) {
      res.status(401).json({
        error: err instanceof Error ? err.message : 'Unable to delete hosted APK.',
      });
    }
  });

  app.post('/api/mdm/dpc/github-sync', async (req: Request, res: Response) => {
    const idToken = extractBearer(req);
    if (!idToken) {
      res.status(401).json({ error: 'Missing Firebase authentication token.' });
      return;
    }
    try {
      const { uid } = await verifyFirebaseIdToken(idToken, FIREBASE_PROJECT_ID);
      const body = (req.body || {}) as {
        repo?: unknown;
        githubToken?: unknown;
        origin?: unknown;
      };
      const rawRepo = typeof body.repo === 'string' ? body.repo.trim() : '';
      const cleanRepo = rawRepo
        .replace(/^https?:\/\/github\.com\//i, '')
        .replace(/\.git$/i, '')
        .replace(/\/+$/, '');
      if (!/^[A-Za-z0-9_.-]{1,64}\/[A-Za-z0-9_.-]{1,100}$/.test(cleanRepo)) {
        res.status(400).json({ error: 'Enter a valid GitHub repo in owner/repo format.' });
        return;
      }

      const ghToken = typeof body.githubToken === 'string' ? body.githubToken.trim() : '';
      const ghHeaders: Record<string, string> = {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'PWX-Global-MDM',
        'X-GitHub-Api-Version': '2022-11-28',
      };
      if (ghToken) {
        ghHeaders.Authorization = `Bearer ${ghToken}`;
      }

      const relRes = await fetch(`https://api.github.com/repos/${cleanRepo}/releases/latest`, {
        headers: ghHeaders,
      });
      if (!relRes.ok) {
        const hint =
          relRes.status === 404
            ? 'No GitHub Release found yet. Push this repo to GitHub and wait for the Android APK workflow to finish (or provide a GitHub token if the repo is private).'
            : `GitHub API returned HTTP ${relRes.status}.`;
        res.status(404).json({ error: hint });
        return;
      }
      const relJson = (await relRes.json()) as {
        name?: string;
        body?: string;
        tag_name?: string;
        assets?: Array<{
          name?: string;
          url?: string;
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
      if (!apkAsset || !apkAsset.url) {
        res.status(404).json({
          error: 'Latest GitHub Release does not contain an .apk asset yet.',
        });
        return;
      }
      if ((apkAsset.size || 0) > 80 * 1024 * 1024) {
        res.status(400).json({ error: 'APK asset exceeds the 80 MB hosting limit.' });
        return;
      }

      const assetUrl = new URL(apkAsset.url);
      if (assetUrl.protocol !== 'https:' || assetUrl.hostname !== 'api.github.com') {
        res.status(400).json({ error: 'Unexpected GitHub asset host.' });
        return;
      }

      const binHeaders: Record<string, string> = {
        Accept: 'application/octet-stream',
        'User-Agent': 'PWX-Global-MDM',
      };
      if (ghToken) {
        binHeaders.Authorization = `Bearer ${ghToken}`;
      }
      const binRes = await fetch(assetUrl.toString(), {
        headers: binHeaders,
        redirect: 'follow',
      });
      if (!binRes.ok) {
        res.status(502).json({ error: `Failed to download APK from GitHub (HTTP ${binRes.status}).` });
        return;
      }
      const apkBuffer = Buffer.from(await binRes.arrayBuffer());

      const verMatch =
        relBody.match(/VERSION_CODE:\s*(\d+)/i) ||
        String(relJson.name || '').match(/\(v(\d+)\)/i) ||
        String(relJson.tag_name || '').match(/v(\d+)/i);
      const sigMatch = relBody.match(/SIG_CHECKSUM:\s*([A-Za-z0-9_+/=-]{32,128})/i);

      const meta = saveHostedDpcApk(uid, apkBuffer, {
        originalName: apkAsset.name || 'pwx-global-mdm-agent.apk',
        versionCode: verMatch ? Number(verMatch[1]) : 0,
        signatureChecksum: sigMatch ? sigMatch[1] : undefined,
      });
      const origin = resolveRequestOrigin(
        req,
        typeof body.origin === 'string' ? body.origin : undefined
      );
      const downloadUrl = `${origin}/api/mdm/dpc/apk/${meta.publicId}`;

      if (meta.versionCode > 0 && origin.startsWith('https://')) {
        const current = getDirectDpcPolicy(uid);
        saveDirectDpcPolicy(uid, {
          ...current,
          agentUpdateUrl: downloadUrl,
          agentUpdateVersionCode: meta.versionCode,
        });
      }

      res.json({
        ok: true,
        repo: cleanRepo,
        releaseName: relJson.name || relJson.tag_name || 'latest',
        apk: {
          ...meta,
          downloadUrl,
        },
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to sync APK from GitHub.';
      res.status(msg.includes('Firebase') || msg.includes('token') ? 401 : 400).json({ error: msg });
    }
  });

  app.get('/api/mdm/dpc/apk/:publicId', (req: Request, res: Response) => {
    const publicId = String(req.params.publicId || '').trim();
    const found = resolveHostedDpcApkFile(publicId);
    if (!found) {
      res.status(404).send('Hosted APK not found.');
      return;
    }
    res.setHeader('Content-Type', 'application/vnd.android.package-archive');
    res.setHeader('Content-Disposition', 'attachment; filename="pwx-global-mdm-agent.apk"');
    res.setHeader('Content-Length', String(found.meta.sizeBytes));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.sendFile(found.filePath);
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`PWX Global MDM listening on http://0.0.0.0:${port}`);
  });
}

void startServer();

