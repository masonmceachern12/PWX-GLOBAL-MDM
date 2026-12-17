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
  extensionId: string;
  syncToken: string;
  serverOrigin: string;
  customUpdateUrl: string;
  crxDownloadUrl: string;
  zipDownloadUrl: string;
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
  const isSameOrigin =
    typeof window !== 'undefined' && cleanOrigin === window.location.origin;
  const base = isSameOrigin ? '' : cleanOrigin;
  const url = `${base}/api/chrome-extension/setup?o=${encodeURIComponent(cleanOrigin)}`;

  const response = await fetch(url, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${firebaseIdToken}`,
    },
  });

  const contentType = response.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    if (response.status === 405 || response.status === 404 || response.ok) {
      throw new Error(
        'This preview URL is serving static files without the Node backend. Open the Development App URL or re-publish the app so the Chrome Extension server is active.'
      );
    }
  }

  const payload = (await response.json().catch(() => ({}))) as Partial<ChromeExtensionSetupInfo> & {
    error?: string;
  };
  if (!response.ok || !payload.extensionId || !payload.customUpdateUrl) {
    throw new Error(payload.error || `Extension setup failed with HTTP ${response.status}.`);
  }
  return payload as ChromeExtensionSetupInfo;
}

export async function fetchExtensionSyncedFleet(
  firebaseIdToken: string,
  serverOrigin?: string
): Promise<ExtensionSyncedBrowser[]> {
  const cleanOrigin = serverOrigin?.trim().replace(/\/+$/, '');
  const isSameOrigin =
    !cleanOrigin || (typeof window !== 'undefined' && cleanOrigin === window.location.origin);
  const base = isSameOrigin ? '' : cleanOrigin;

  const response = await fetch(`${base}/api/chrome-extension/fleet`, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${firebaseIdToken}`,
    },
  });
  const contentType = response.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    return [];
  }
  if (!response.ok) {
    const payload = (await response.json().catch(() => ({}))) as { error?: string };
    throw new Error(payload.error || `Unable to fetch synced extension fleet (HTTP ${response.status}).`);
  }
  const payload = (await response.json()) as { browsers?: ExtensionSyncedBrowser[] };
  return Array.isArray(payload.browsers) ? payload.browsers : [];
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
