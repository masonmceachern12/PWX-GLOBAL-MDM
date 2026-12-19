import { buildClientSideExtensionAssets } from '../lib/extensionBuilder';
import type { ChromeBrowserDevice, ChromeManagedProfile } from '../types/mdm';

export interface ChromeFleetFetchResult {
  browsers: ChromeBrowserDevice[];
  profiles: ChromeManagedProfile[];
  browsersError: string | null;
  profilesError: string | null;
  needsReauth: boolean;
}

function getPrimaryReportingData(profile: ChromeManagedProfile) {
  if (!profile.reportingData) return null;
  if (Array.isArray(profile.reportingData)) {
    return profile.reportingData[0] ?? null;
  }
  return profile.reportingData;
}

export function extractProfileEmail(profile: ChromeManagedProfile): string {
  return (profile.userEmail || profile.chromeSignedInUserEmail || '').trim();
}

export function extractProfileId(profile: ChromeManagedProfile): string {
  if (profile.profilePermanentId) return profile.profilePermanentId;
  if (profile.profileId) return profile.profileId;
  if (profile.name) {
    const parts = profile.name.split('/').filter(Boolean);
    return parts[parts.length - 1] || profile.name;
  }
  return extractProfileEmail(profile) || 'unknown-profile';
}

export function extractProfileDisplayName(profile: ChromeManagedProfile): string {
  const email = extractProfileEmail(profile);
  return profile.displayName?.trim() || email || `Profile ${extractProfileId(profile).slice(0, 10)}`;
}

export function formatOsPlatformType(raw?: string): string {
  if (!raw) return '';
  const upper = raw.toUpperCase();
  if (upper === 'WINDOWS') return 'Windows';
  if (upper === 'MACOS' || upper === 'MAC_OS' || upper === 'MAC') return 'macOS';
  if (upper === 'CHROME_OS' || upper === 'CHROMEOS') return 'ChromeOS';
  if (upper === 'LINUX') return 'Linux';
  if (upper === 'ANDROID') return 'Android';
  if (upper === 'IOS') return 'iOS';
  return raw;
}

export function extractProfileOsLabel(profile: ChromeManagedProfile): string {
  const rep = getPrimaryReportingData(profile);
  const osName =
    formatOsPlatformType(profile.osPlatformType) ||
    profile.osInfo?.osName ||
    (typeof rep?.osName === 'string' ? rep.osName : '');
  const osVersion =
    profile.osInfo?.osVersion || (typeof rep?.osVersion === 'string' ? rep.osVersion : '');
  return [osName, osVersion].filter(Boolean).join(' ') || 'Unknown OS';
}

export function extractProfileBrowserVersion(profile: ChromeManagedProfile): string {
  const rep = getPrimaryReportingData(profile);
  return (
    profile.browserInfo?.browserVersion ||
    (typeof rep?.browserVersion === 'string' ? rep.browserVersion : '') ||
    '—'
  );
}

export function extractProfileExtensionCount(profile: ChromeManagedProfile): number {
  const rep = getPrimaryReportingData(profile);
  if (!rep) return 0;
  if (typeof rep.extensionCount === 'number') return rep.extensionCount;
  if (Array.isArray(rep.profileExtensions)) return rep.profileExtensions.length;
  if (Array.isArray(rep.installedExtensions)) return rep.installedExtensions.length;
  return 0;
}

export function extractProfilePolicyCount(profile: ChromeManagedProfile): number {
  if (typeof profile.policyCount === 'number' && Number.isFinite(profile.policyCount)) {
    return profile.policyCount;
  }
  if (typeof profile.policyCount === 'string') {
    const parsed = Number.parseInt(profile.policyCount, 10);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

export function extractProfileAffiliation(profile: ChromeManagedProfile): {
  label: string;
  isAffiliated: boolean | null;
} {
  if (profile.affiliationState) {
    const state = profile.affiliationState.toUpperCase();
    if (state === 'AFFILIATED') {
      return { label: 'Affiliated', isAffiliated: true };
    }
    if (state === 'PROFILE_ONLY') {
      return { label: 'Managed Profile', isAffiliated: false };
    }
    if (state === 'UNAFFILIATED') {
      return { label: 'Unaffiliated', isAffiliated: false };
    }
    return { label: profile.affiliationState.replace(/_/g, ' '), isAffiliated: null };
  }
  if (typeof profile.affiliated === 'boolean') {
    return {
      label: profile.affiliated ? 'Affiliated' : 'Managed Profile',
      isAffiliated: profile.affiliated,
    };
  }
  return { label: 'Managed Profile', isAffiliated: null };
}

export function extractProfileLastActivityIso(profile: ChromeManagedProfile): string | undefined {
  return (
    profile.lastActivityTime ||
    profile.lastSyncTime ||
    profile.lastStatusReportTime ||
    profile.lastPolicySyncTime
  );
}

async function fetchProfilesDirectlyFromGoogle(accessToken: string): Promise<ChromeFleetFetchResult> {
  const headers = { Authorization: `Bearer ${accessToken}` };
  const collected: ChromeManagedProfile[] = [];
  let pageToken: string | undefined;
  let profilesError: string | null = null;
  let needsReauth = false;

  try {
    for (let page = 0; page < 5; page += 1) {
      const params = new URLSearchParams({ pageSize: '100' });
      if (pageToken) params.set('pageToken', pageToken);
      const upstream = await fetch(
        `https://chromemanagement.googleapis.com/v1/customers/my_customer/profiles?${params.toString()}`,
        { headers }
      );
      const data = (await upstream.json().catch(() => ({}))) as {
        chromeBrowserProfiles?: ChromeManagedProfile[];
        chromeUserProfiles?: ChromeManagedProfile[];
        profiles?: ChromeManagedProfile[];
        nextPageToken?: string;
        error?: { message?: string };
      };
      if (!upstream.ok) {
        if (upstream.status === 401) needsReauth = true;
        profilesError =
          upstream.status === 401
            ? 'Your Google Admin session expired. Please reconnect with Google to refresh access.'
            : data.error?.message || `Chrome Management API returned HTTP ${upstream.status}.`;
        break;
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
  } catch (err) {
    profilesError =
      err instanceof Error ? err.message : 'Unable to reach Google Chrome Management API.';
  }

  return {
    browsers: [],
    profiles: collected,
    browsersError: null,
    profilesError,
    needsReauth,
  };
}

export async function fetchChromeFleet(accessToken: string): Promise<ChromeFleetFetchResult> {
  try {
    const response = await fetch('/api/chrome-fleet', {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    });
    const contentType = response.headers.get('content-type') || '';

    // Static hosts (e.g. Cloudflare Workers static assets) return HTML or 404 for /api/*
    if (!contentType.includes('application/json') || response.status === 404) {
      return fetchProfilesDirectlyFromGoogle(accessToken);
    }

    if (!response.ok && response.status !== 401) {
      return fetchProfilesDirectlyFromGoogle(accessToken);
    }

    const payload = (await response.json()) as Partial<ChromeFleetFetchResult>;
    return {
      browsers: Array.isArray(payload.browsers) ? payload.browsers : [],
      profiles: Array.isArray(payload.profiles) ? payload.profiles : [],
      browsersError: payload.browsersError ?? null,
      profilesError: payload.profilesError ?? null,
      needsReauth: Boolean(payload.needsReauth || response.status === 401),
    };
  } catch {
    return fetchProfilesDirectlyFromGoogle(accessToken);
  }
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
