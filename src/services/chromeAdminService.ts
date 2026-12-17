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
  const response = await fetch('/api/chrome-extension/setup', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${firebaseIdToken}`,
    },
    body: JSON.stringify({ serverOrigin }),
  });

  const payload = (await response.json().catch(() => ({}))) as Partial<ChromeExtensionSetupInfo> & {
    error?: string;
  };
  if (!response.ok || !payload.extensionId || !payload.customUpdateUrl) {
    throw new Error(payload.error || `Extension setup failed with HTTP ${response.status}.`);
  }
  return payload as ChromeExtensionSetupInfo;
}

export async function fetchExtensionSyncedFleet(
  firebaseIdToken: string
): Promise<ExtensionSyncedBrowser[]> {
  const response = await fetch('/api/chrome-extension/fleet', {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${firebaseIdToken}`,
    },
  });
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
