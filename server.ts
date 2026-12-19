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
  app.use(express.json({ limit: '64kb' }));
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

