import { buildClientSideExtensionAssets } from '../lib/extensionBuilder';
import type { ChromeBrowserDevice, ChromeManagedProfile } from '../types/mdm';

export interface ChromeFleetFetchResult {
  browsers: ChromeBrowserDevice[];
  profiles: ChromeManagedProfile[];
  browsersError: string | null;
  profilesError: string | null;
  needsReauth: boolean;
}

export async function fetchChromeFleet(accessToken: string): Promise<ChromeFleetFetchResult> {
  const response = await fetch('/api/chrome-fleet', {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });

  if (!response.ok && response.status !== 401) {
    return {
      browsers: [],
      profiles: [],
      browsersError: `Backend proxy returned HTTP ${response.status}.`,
      profilesError: null,
      needsReauth: false,
    };
  }

  const payload = (await response.json()) as Partial<ChromeFleetFetchResult>;
  return {
    browsers: Array.isArray(payload.browsers) ? payload.browsers : [],
    profiles: Array.isArray(payload.profiles) ? payload.profiles : [],
    browsersError: payload.browsersError ?? null,
    profilesError: payload.profilesError ?? null,
    needsReauth: Boolean(payload.needsReauth || response.status === 401),
  };
}

export interface ChromeExtensionSetupInfo {
  mode: 'server' | 'static';
  extensionId: string;
  syncToken: string;
  serverOrigin: string;
  customUpdateUrl: string;
  hostingPackDownloadUrl: string;
  zipDownloadUrl: string;
  updateXmlContent?: string;
}

export interface ExtensionSyncedBrowser {
  deviceId: string;
  machineName: string;
  osPlatform: string;
  osVersion: string;
  chromeVersion: string;
  orgUnitPath: string;
  signedInUsers: string;
  policyCount: number;
  extensionCount: number;
  lastActivityIso: string;
}

export async function fetchChromeExtensionSetup(
  firebaseIdToken: string,
  serverOrigin: string
): Promise<ChromeExtensionSetupInfo> {
  const cleanOrigin = serverOrigin.trim().replace(/\/+$/, '');
  const query = `o=${encodeURIComponent(cleanOrigin)}`;
  const sameOriginUrl = `/api/chrome-extension/setup?${query}`;
  const isSameOrigin =
    typeof window !== 'undefined' && cleanOrigin === window.location.origin;

  const tryBackend = async (url: string): Promise<ChromeExtensionSetupInfo | null> => {
    try {
      const response = await fetch(url, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${firebaseIdToken}`,
        },
      });
      const contentType = response.headers.get('content-type') || '';
      if (!contentType.includes('application/json') || !response.ok) {
        return null;
      }
      const payload = (await response.json().catch(() => ({}))) as Partial<ChromeExtensionSetupInfo>;
      if (!payload.extensionId || !payload.customUpdateUrl) {
        return null;
      }
      return {
        mode: 'server',
        extensionId: payload.extensionId,
        syncToken: payload.syncToken || '',
        serverOrigin: payload.serverOrigin || cleanOrigin,
        customUpdateUrl: payload.customUpdateUrl,
        hostingPackDownloadUrl: payload.hostingPackDownloadUrl || '',
        zipDownloadUrl: payload.zipDownloadUrl || '',
      };
    } catch {
      return null;
    }
  };

  const tryStaticHostedFiles = async (): Promise<ChromeExtensionSetupInfo | null> => {
    try {
      const response = await fetch('/chrome-extension/extension-info.json', {
        method: 'GET',
        cache: 'no-store',
      });
      const contentType = response.headers.get('content-type') || '';
      if (!contentType.includes('application/json') || !response.ok) {
        return null;
      }
      const info = (await response.json().catch(() => null)) as {
        extensionId?: string;
        serverOrigin?: string;
        customUpdateUrl?: string;
        hostingPackDownloadUrl?: string;
        zipDownloadUrl?: string;
      } | null;
      if (!info?.extensionId || !info.zipDownloadUrl || !info.hostingPackDownloadUrl) {
        return null;
      }
      const targetOrigin =
        cleanOrigin || info.serverOrigin || 'https://pwx-global-md.powerxedits7567.workers.dev';
      return {
        mode: 'static',
        extensionId: info.extensionId,
        syncToken: '',
        serverOrigin: targetOrigin,
        customUpdateUrl: `${targetOrigin}/chrome-extension/update.xml`,
        hostingPackDownloadUrl: info.hostingPackDownloadUrl,
        zipDownloadUrl: info.zipDownloadUrl,
      };
    } catch {
      return null;
    }
  };

  const localSetup = await tryBackend(sameOriginUrl);
  if (localSetup) return localSetup;

  if (!isSameOrigin && cleanOrigin) {
    const remoteSetup = await tryBackend(`${cleanOrigin}/api/chrome-extension/setup?${query}`);
    if (remoteSetup) return remoteSetup;
  }

  // Real hosted static files in /public/chrome-extension/ (copied to dist/chrome-extension/)
  const staticHosted = await tryStaticHostedFiles();
  if (staticHosted) return staticHosted;

  // Fallback only if static hosting files are missing
  const localAssets = await buildClientSideExtensionAssets(cleanOrigin);
  return {
    mode: 'static',
    extensionId: localAssets.extensionId,
    syncToken: '',
    serverOrigin: cleanOrigin,
    customUpdateUrl: localAssets.customUpdateUrl,
    hostingPackDownloadUrl: localAssets.hostingZipBlobUrl,
    zipDownloadUrl: localAssets.zipBlobUrl,
    updateXmlContent: localAssets.updateXmlContent,
  };
}

export async function fetchExtensionSyncedFleet(
  firebaseIdToken: string,
  serverOrigin?: string
): Promise<ExtensionSyncedBrowser[]> {
  const cleanOrigin = serverOrigin?.trim().replace(/\/+$/, '');
  const isSameOrigin =
    !cleanOrigin || (typeof window !== 'undefined' && cleanOrigin === window.location.origin);

  const tryFetch = async (url: string): Promise<ExtensionSyncedBrowser[] | null> => {
    try {
      const response = await fetch(url, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${firebaseIdToken}`,
        },
      });
      const contentType = response.headers.get('content-type') || '';
      if (!contentType.includes('application/json') || !response.ok) return null;
      const payload = (await response.json()) as { browsers?: ExtensionSyncedBrowser[] };
      return Array.isArray(payload.browsers) ? payload.browsers : [];
    } catch {
      return null;
    }
  };

  const localResult = await tryFetch('/api/chrome-extension/fleet');
  if (isSameOrigin) {
    return localResult || [];
  }

  const remoteResult = cleanOrigin ? await tryFetch(`${cleanOrigin}/api/chrome-extension/fleet`) : null;
  if (!localResult && !remoteResult) return [];

  const merged = new Map<string, ExtensionSyncedBrowser>();
  for (const item of [...(localResult || []), ...(remoteResult || [])]) {
    merged.set(item.deviceId, item);
  }
  return Array.from(merged.values());
}

export type ChromeCommandType = 'lock' | 'unlock' | 'message' | 'launch_url' | 'sync';

export interface ChromeRemoteCommand {
  id: string;
  ownerId: string;
  deviceId: string;
  type: ChromeCommandType;
  payloadText: string;
  status: 'queued' | 'delivered';
  createdAtIso: string;
  deliveredAtIso?: string;
}

export async function sendChromeCommands(
  firebaseIdToken: string,
  deviceIds: string[],
  type: ChromeCommandType,
  payloadText = ''
): Promise<ChromeRemoteCommand[]> {
  const response = await fetch('/api/chrome-extension/command', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${firebaseIdToken}`,
    },
    body: JSON.stringify({ deviceIds, type, payloadText }),
  });

  const payload = (await response.json().catch(() => ({}))) as {
    commands?: ChromeRemoteCommand[];
    error?: string;
  };

  if (!response.ok) {
    throw new Error(payload.error || `Command dispatch failed (${response.status}).`);
  }

  return Array.isArray(payload.commands) ? payload.commands : [];
}

export async function fetchChromeCommands(
  firebaseIdToken: string
): Promise<ChromeRemoteCommand[]> {
  try {
    const response = await fetch('/api/chrome-extension/commands', {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${firebaseIdToken}`,
      },
    });
    const contentType = response.headers.get('content-type') || '';
    if (!contentType.includes('application/json') || !response.ok) return [];
    const payload = (await response.json().catch(() => ({}))) as {
      commands?: ChromeRemoteCommand[];
    };
    return Array.isArray(payload.commands) ? payload.commands : [];
  } catch {
    return [];
  }
}

export function formatIsoDate(iso?: string): string {
  if (!iso) return '—';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    return new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(d);
  } catch {
    return '—';
  }
}
