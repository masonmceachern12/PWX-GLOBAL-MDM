import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Globe,
  RefreshCw,
  Search,
  UserCheck,
  AlertTriangle,
  ChevronRight,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { fetchChromeFleet, formatIsoDate } from '../services/chromeAdminService';
import type { ChromeBrowserDevice, ChromeManagedProfile } from '../types/mdm';
import { GoogleSignInButton } from './GoogleSignInButton';

type ChromeTab = 'browsers' | 'users';

interface AggregatedSignedInUser {
  key: string;
  email: string;
  displayName: string;
  source: 'Managed Profile' | 'Browser Sign-In';
  affiliated: boolean | null;
  machineName: string;
  osLabel: string;
  browserVersion: string;
  profileId: string;
  lastActivity?: string;
}

export function ChromeBrowsersView() {
  const { googleAccessToken, signInWithGoogle, signingIn, clearGoogleAccessToken } = useAuth();
  const [subTab, setSubTab] = useState<ChromeTab>('browsers');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [browsers, setBrowsers] = useState<ChromeBrowserDevice[]>([]);
  const [profiles, setProfiles] = useState<ChromeManagedProfile[]>([]);
  const [browsersError, setBrowsersError] = useState<string | null>(null);
  const [profilesError, setProfilesError] = useState<string | null>(null);
  const [needsReauth, setNeedsReauth] = useState(false);
  const [selectedBrowser, setSelectedBrowser] = useState<ChromeBrowserDevice | null>(null);

  const loadChromeFleet = useCallback(
    async (token: string) => {
      setLoading(true);
      setBrowsersError(null);
      setProfilesError(null);
      setNeedsReauth(false);
      try {
        const result = await fetchChromeFleet(token);
        setBrowsers(result.browsers);
        setProfiles(result.profiles);
        setBrowsersError(result.browsersError);
        setProfilesError(result.profilesError);
        if (result.needsReauth) {
          setNeedsReauth(true);
          clearGoogleAccessToken();
        }
      } finally {
        setLoading(false);
      }
    },
    [clearGoogleAccessToken]
  );

  useEffect(() => {
    if (googleAccessToken) {
      void loadChromeFleet(googleAccessToken);
    }
  }, [googleAccessToken, loadChromeFleet]);

  const handleConnect = async () => {
    const token = await signInWithGoogle();
    if (token) {
      await loadChromeFleet(token);
    }
  };

  const signedInUsers = useMemo<AggregatedSignedInUser[]>(() => {
    const map = new Map<string, AggregatedSignedInUser>();

    for (const profile of profiles) {
      const email = profile.chromeSignedInUserEmail || '';
      const key = profile.profilePermanentId || profile.name || email;
      if (!key) continue;
      map.set(key, {
        key,
        email: email || 'Unmanaged / Local Profile',
        displayName: profile.displayName || email || 'Chrome Profile',
        source: 'Managed Profile',
        affiliated: typeof profile.affiliated === 'boolean' ? profile.affiliated : null,
        machineName: profile.osInfo?.deviceModel || 'Managed Chrome Endpoint',
        osLabel: [profile.osInfo?.osName, profile.osInfo?.osVersion].filter(Boolean).join(' ') || '—',
        browserVersion: profile.browserInfo?.browserVersion || '—',
        profileId: profile.profilePermanentId || profile.profileId || '—',
        lastActivity: profile.lastActivityTime || profile.lastSyncTime || profile.lastStatusReportTime,
      });
    }

    for (const browser of browsers) {
      const machine = browser.machineName || browser.deviceId;
      const osLabel = [browser.osPlatform, browser.osVersion].filter(Boolean).join(' ') || '—';
      const version =
        browser.browserVersions?.[0] || browser.browsers?.[0]?.browserVersion || '—';

      for (const recent of browser.recentUsers || []) {
        const email = recent.email?.trim();
        if (!email) continue;
        const key = `${email}::${browser.deviceId}`;
        if (map.has(key)) continue;
        map.set(key, {
          key,
          email,
          displayName: email.split('@')[0] || email,
          source: 'Browser Sign-In',
          affiliated: recent.type === 'USER_TYPE_MANAGED' ? true : null,
          machineName: machine,
          osLabel,
          browserVersion: version,
          profileId: browser.deviceId.slice(0, 12),
          lastActivity: browser.lastActivityTime,
        });
      }
    }

    return Array.from(map.values());
  }, [profiles, browsers]);

  const filteredBrowsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return browsers;
    return browsers.filter((b) => {
      const userEmails = (b.recentUsers || []).map((u) => u.email || '').join(' ').toLowerCase();
      return (
        (b.machineName || '').toLowerCase().includes(q) ||
        b.deviceId.toLowerCase().includes(q) ||
        (b.osPlatform || '').toLowerCase().includes(q) ||
        (b.orgUnitPath || '').toLowerCase().includes(q) ||
        userEmails.includes(q)
      );
    });
  }, [browsers, search]);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return signedInUsers;
    return signedInUsers.filter(
      (u) =>
        u.email.toLowerCase().includes(q) ||
        u.displayName.toLowerCase().includes(q) ||
        u.machineName.toLowerCase().includes(q) ||
        u.osLabel.toLowerCase().includes(q)
    );
  }, [signedInUsers, search]);

  const uniqueSignedInEmails = useMemo(() => {
    const set = new Set<string>();
    for (const u of signedInUsers) {
      if (u.email && u.email !== 'Unmanaged / Local Profile') {
        set.add(u.email.toLowerCase());
      }
    }
    return set.size;
  }, [signedInUsers]);

  const totalExtensions = useMemo(
    () => browsers.reduce((acc, b) => acc + (b.extensionCount || 0), 0),
    [browsers]
  );

  if (!googleAccessToken || needsReauth) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Enrolled Chrome Browsers &amp; Signed-In Users
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Pull live enrolled Chrome browsers and signed-in user profiles directly from Google Admin.
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-8 max-w-2xl space-y-5">
          <div className="flex items-start gap-3.5">
            <Globe className="w-6 h-6 text-green-800 mt-0.5 shrink-0" />
            <div className="space-y-1.5">
              <h2 className="text-base font-bold text-slate-900">
                {needsReauth
                  ? 'Reconnect Google Admin Session'
                  : 'Connect Google Admin to Load Chrome Fleet'}
              </h2>
              <p className="text-sm text-slate-600 leading-relaxed">
                {needsReauth
                  ? 'Your Google Admin session expired. Reconnect with your Google Workspace administrator account to refresh enrolled Chrome browsers and signed-in Chrome users.'
                  : 'Authorize read-only access to Google Admin Chrome Browser Cloud Management and Chrome Managed Profiles to list every enrolled browser and signed-in user in your domain.'}
              </p>
            </div>
          </div>

          <div className="pt-1 flex flex-wrap items-center gap-4">
            <GoogleSignInButton
              label={needsReauth ? 'Reconnect with Google' : 'Connect Google Admin'}
              loading={signingIn}
              onClick={handleConnect}
            />
          </div>

          <p className="text-xs text-slate-500">
            Requires a Google Workspace account with Chrome Management / Admin SDK read permissions and Chrome browser reporting enabled in the Google Admin Console.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Enrolled Chrome Browsers &amp; Signed-In Users
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Live browser inventory and signed-in Chrome user profiles synced from Google Admin.
          </p>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => loadChromeFleet(googleAccessToken)}
            disabled={loading}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-60 transition-colors whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{loading ? 'Syncing...' : 'Refresh from Google Admin'}</span>
          </button>
        </div>
      </div>

      {/* Summary Strip */}
      <div className="bg-white border border-slate-200 rounded-xl grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Enrolled Browsers</p>
          <p className="text-2xl font-bold text-slate-900 mt-1.5 tabular-nums">
            {browsers.length}
          </p>
          <p className="text-xs text-slate-500 mt-1">Admin SDK Chrome Browsers</p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Signed-In Users</p>
          <p className="text-2xl font-bold text-slate-900 mt-1.5 tabular-nums">
            {uniqueSignedInEmails}
          </p>
          <p className="text-xs text-slate-500 mt-1">Unique Google accounts active</p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Managed Profiles</p>
          <p className="text-2xl font-bold text-slate-900 mt-1.5 tabular-nums">
            {profiles.length}
          </p>
          <p className="text-xs text-slate-500 mt-1">Chrome Management profiles</p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Reported Extensions</p>
          <p className="text-2xl font-bold text-slate-900 mt-1.5 tabular-nums">
            {totalExtensions}
          </p>
          <p className="text-xs text-slate-500 mt-1">Across enrolled machines</p>
        </div>
      </div>

      {(browsersError || profilesError) && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 space-y-2" role="alert">
          <div className="flex items-start gap-2.5 text-amber-900">
            <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
            <div className="space-y-1 text-xs">
              {browsersError && (
                <p>
                  <span className="font-semibold">Chrome Browsers API:</span> {browsersError}
                </p>
              )}
              {profilesError && (
                <p>
                  <span className="font-semibold">Chrome Profiles API:</span> {profilesError}
                </p>
              )}
            </div>
          </div>
          <div>
            <button
              type="button"
              onClick={handleConnect}
              className="text-xs font-semibold text-amber-900 underline hover:text-amber-950"
            >
              Switch or Reconnect Google Admin Account
            </button>
          </div>
        </div>
      )}

      {/* Search & View Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search machine name, signed-in user email, OS, or OU..."
            aria-label="Search Chrome fleet"
            className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-green-800/20 focus:border-green-800"
          />
        </div>

        <div className="inline-flex items-center p-1 bg-slate-100 rounded-lg">
          <button
            type="button"
            onClick={() => setSubTab('browsers')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              subTab === 'browsers'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Enrolled Browsers ({browsers.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('users')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              subTab === 'users'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Signed-In Chrome Users ({signedInUsers.length})
          </button>
        </div>
      </div>

      {/* Data Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? (
          <div className="divide-y divide-slate-100">
            {[1, 2, 3, 4].map((idx) => (
              <div key={idx} className="h-12 px-5 flex items-center gap-6 animate-pulse">
                <div className="h-3.5 w-36 bg-slate-200 rounded" />
                <div className="h-3.5 w-44 bg-slate-100 rounded" />
                <div className="h-3.5 w-28 bg-slate-100 rounded ml-auto" />
              </div>
            ))}
          </div>
        ) : subTab === 'browsers' ? (
          filteredBrowsers.length === 0 ? (
            <div className="py-16 px-6 text-center space-y-2">
              <p className="text-sm font-semibold text-slate-900">
                {browsers.length === 0
                  ? 'No enrolled Chrome browsers found in Google Admin'
                  : 'No Chrome browsers match your search'}
              </p>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                {browsers.length === 0
                  ? 'Once browsers are enrolled via Chrome Browser Cloud Management in your Google Admin Console, they will appear here automatically.'
                  : 'Try clearing or adjusting your search query.'}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-500">
                    <th className="py-2.5 px-4 whitespace-nowrap">Machine &amp; Device ID</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">OS &amp; Chrome Build</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">Signed-In Users</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">Org Unit</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">Last Activity</th>
                    <th className="py-2.5 px-3 w-8" aria-label="Details" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {filteredBrowsers.map((browser) => {
                    const usersList = (browser.recentUsers || [])
                      .map((u) => u.email)
                      .filter(Boolean) as string[];
                    const version =
                      browser.browserVersions?.[0] ||
                      browser.browsers?.[0]?.browserVersion ||
                      '—';

                    return (
                      <tr
                        key={browser.deviceId}
                        onClick={() => setSelectedBrowser(browser)}
                        className="h-12 hover:bg-slate-50/90 cursor-pointer transition-colors"
                      >
                        <td className="py-2.5 px-4">
                          <div className="font-semibold text-slate-900">
                            {browser.machineName || 'Unnamed Machine'}
                          </div>
                          <div className="font-mono text-xs text-slate-500">
                            {browser.deviceId.slice(0, 16)}
                          </div>
                        </td>
                        <td className="py-2.5 px-4 whitespace-nowrap">
                          <span className="text-slate-900">
                            {browser.osPlatform || 'Unknown OS'} {browser.osVersion || ''}
                          </span>
                          <span className="text-slate-300 mx-1.5" aria-hidden="true">·</span>
                          <span className="font-mono text-xs text-slate-600 tabular-nums">
                            Chrome {version}
                          </span>
                        </td>
                        <td className="py-2.5 px-4 text-xs text-slate-700 max-w-xs truncate">
                          {usersList.length > 0 ? (
                            <span className="font-medium text-slate-900">
                              {usersList.join(' · ')}
                            </span>
                          ) : (
                            <span className="text-slate-400">No signed-in user reported</span>
                          )}
                        </td>
                        <td className="py-2.5 px-4 font-mono text-xs text-slate-600 whitespace-nowrap">
                          {browser.orgUnitPath || '/'}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono text-xs text-slate-500 tabular-nums whitespace-nowrap">
                          {formatIsoDate(browser.lastActivityTime)}
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <ChevronRight className="w-4 h-4 text-slate-400 inline-block" />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )
        ) : filteredUsers.length === 0 ? (
          <div className="py-16 px-6 text-center space-y-2">
            <p className="text-sm font-semibold text-slate-900">
              {signedInUsers.length === 0
                ? 'No signed-in Chrome users reported'
                : 'No Chrome users match your search'}
            </p>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Ensure Chrome browser and profile reporting policies are enabled in Google Admin Console so signed-in user sessions stream to the API.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-500">
                  <th className="py-2.5 px-4 whitespace-nowrap">Signed-In User</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Source &amp; Affiliation</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Endpoint &amp; OS</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Chrome Version</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">Last Activity</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredUsers.map((u) => (
                  <tr key={u.key} className="h-12 hover:bg-slate-50/70">
                    <td className="py-2.5 px-4">
                      <div className="flex items-center gap-2">
                        <UserCheck className="w-4 h-4 text-green-800 shrink-0" />
                        <div>
                          <div className="font-semibold text-slate-900">{u.email}</div>
                          <div className="text-xs text-slate-500">{u.displayName}</div>
                        </div>
                      </div>
                    </td>
                    <td className="py-2.5 px-4 text-xs whitespace-nowrap">
                      <span className="font-medium text-slate-800">{u.source}</span>
                      {u.affiliated !== null && (
                        <>
                          <span className="text-slate-300 mx-1.5" aria-hidden="true">·</span>
                          <span className={u.affiliated ? 'text-green-700 font-semibold' : 'text-slate-500'}>
                            {u.affiliated ? 'Affiliated' : 'Unaffiliated'}
                          </span>
                        </>
                      )}
                    </td>
                    <td className="py-2.5 px-4 text-xs text-slate-700">
                      <div className="font-medium text-slate-900">{u.machineName}</div>
                      <div className="text-slate-500">{u.osLabel}</div>
                    </td>
                    <td className="py-2.5 px-4 font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                      {u.browserVersion}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono text-xs text-slate-500 tabular-nums whitespace-nowrap">
                      {formatIsoDate(u.lastActivity)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Browser Inspector Slide-Over */}
      {selectedBrowser && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-slate-900/35"
          role="dialog"
          aria-modal="true"
          aria-label={`Inspect ${selectedBrowser.machineName || 'Chrome Browser'}`}
        >
          <div className="w-full max-w-lg bg-white h-full border-l border-slate-200 flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
              <div className="min-w-0">
                <h2 className="text-base font-bold text-slate-900 truncate">
                  {selectedBrowser.machineName || 'Enrolled Chrome Browser'}
                </h2>
                <p className="font-mono text-xs text-slate-500 truncate mt-0.5">
                  {selectedBrowser.deviceId}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedBrowser(null)}
                aria-label="Close browser details"
                className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
              <dl className="grid grid-cols-2 gap-4 text-sm">
                <div>
                  <dt className="text-xs text-slate-500">Operating System</dt>
                  <dd className="font-medium text-slate-900 mt-0.5">
                    {selectedBrowser.osPlatform || '—'} {selectedBrowser.osVersion || ''}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Org Unit Path</dt>
                  <dd className="font-mono text-xs text-slate-800 mt-1">
                    {selectedBrowser.orgUnitPath || '/'}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Policies &amp; Extensions</dt>
                  <dd className="font-mono text-xs text-slate-800 tabular-nums mt-1">
                    {selectedBrowser.policyCount ?? 0} policies · {selectedBrowser.extensionCount ?? 0} extensions
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Last Activity</dt>
                  <dd className="font-mono text-xs text-slate-800 tabular-nums mt-1">
                    {formatIsoDate(selectedBrowser.lastActivityTime)}
                  </dd>
                </div>
              </dl>

              <hr className="border-slate-200" />

              <section className="space-y-2.5">
                <h3 className="text-xs font-semibold text-slate-500">
                  Signed-In / Recent Chrome Users
                </h3>
                {(selectedBrowser.recentUsers || []).length === 0 ? (
                  <p className="text-xs text-slate-500">
                    No recent signed-in users reported for this browser.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                    {(selectedBrowser.recentUsers || []).map((u, idx) => (
                      <div key={`${u.email}-${idx}`} className="px-3.5 py-2.5 flex items-center justify-between gap-4">
                        <span className="text-xs font-semibold text-slate-900">
                          {u.email || 'Unknown user'}
                        </span>
                        <span className="text-xs text-slate-500">
                          {u.type === 'USER_TYPE_MANAGED' ? 'Managed Workspace User' : u.type || 'User'}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <section className="space-y-2.5">
                <h3 className="text-xs font-semibold text-slate-500">
                  Browser Channels &amp; Profiles
                </h3>
                {(selectedBrowser.browsers || []).length === 0 ? (
                  <p className="text-xs text-slate-500">
                    Chrome versions: {(selectedBrowser.browserVersions || []).join(', ') || '—'}
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                    {(selectedBrowser.browsers || []).map((inst, idx) => (
                      <div key={idx} className="p-3.5 space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-slate-900 font-mono">
                            Chrome {inst.browserVersion || '—'}
                          </span>
                          <span className="text-slate-500">{inst.channel || 'STABLE'}</span>
                        </div>
                        {inst.executablePath && (
                          <p className="font-mono text-xs text-slate-500 truncate">
                            {inst.executablePath}
                          </p>
                        )}
                        {inst.profiles && inst.profiles.length > 0 && (
                          <p className="text-xs text-slate-600 pt-1">
                            Profiles: {inst.profiles.map((p) => p.name || p.id).filter(Boolean).join(' · ')}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
