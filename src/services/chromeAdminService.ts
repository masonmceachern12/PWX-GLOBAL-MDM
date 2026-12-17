import type { ChromeBrowserDevice, ChromeManagedProfile } from '../types/mdm';

export interface ChromeFleetFetchResult {
  browsers: ChromeBrowserDevice[];
  profiles: ChromeManagedProfile[];
  browsersError: string | null;
  profilesError: string | null;
  needsReauth: boolean;
}

interface DirectoryBrowsersResponse {
  browsers?: ChromeBrowserDevice[];
  nextPageToken?: string;
  error?: { code?: number; message?: string; status?: string };
}

interface ChromeProfilesResponse {
  chromeUserProfiles?: ChromeManagedProfile[];
  profiles?: ChromeManagedProfile[];
  nextPageToken?: string;
  error?: { code?: number; message?: string; status?: string };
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

export async function fetchChromeFleet(accessToken: string): Promise<ChromeFleetFetchResult> {
  const headers = {
    Authorization: `Bearer ${accessToken}`,
  };

  const [browsersOutcome, profilesOutcome] = await Promise.allSettled([
    fetch(
      'https://admin.googleapis.com/admin/directory/v1/customer/my_customer/devices/chromebrowsers?projection=FULL&maxResults=100',
      { headers }
    ),
    fetch(
      'https://chromemanagement.googleapis.com/v1/customers/my_customer/profiles?pageSize=100',
      { headers }
    ),
  ]);

  let browsers: ChromeBrowserDevice[] = [];
  let browsersError: string | null = null;
  let profiles: ChromeManagedProfile[] = [];
  let profilesError: string | null = null;
  let needsReauth = false;

  if (browsersOutcome.status === 'fulfilled') {
    const res = browsersOutcome.value;
    const data = (await res.json().catch(() => ({}))) as DirectoryBrowsersResponse;
    if (!res.ok) {
      if (res.status === 401) needsReauth = true;
      browsersError = formatGoogleApiError(res.status, data.error?.message);
    } else {
      browsers = Array.isArray(data.browsers) ? data.browsers : [];
    }
  } else {
    browsersError =
      browsersOutcome.reason instanceof Error
        ? browsersOutcome.reason.message
        : 'Network error fetching enrolled Chrome browsers.';
  }

  if (profilesOutcome.status === 'fulfilled') {
    const res = profilesOutcome.value;
    const data = (await res.json().catch(() => ({}))) as ChromeProfilesResponse;
    if (!res.ok) {
      if (res.status === 401) needsReauth = true;
      profilesError = formatGoogleApiError(res.status, data.error?.message);
    } else {
      profiles = Array.isArray(data.chromeUserProfiles)
        ? data.chromeUserProfiles
        : Array.isArray(data.profiles)
        ? data.profiles
        : [];
    }
  } else {
    profilesError =
      profilesOutcome.reason instanceof Error
        ? profilesOutcome.reason.message
        : 'Network error fetching Chrome managed profiles.';
  }

  return {
    browsers,
    profiles,
    browsersError,
    profilesError,
    needsReauth,
  };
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
