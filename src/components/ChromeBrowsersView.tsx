import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Globe,
  RefreshCw,
  Search,
  UserCheck,
  AlertTriangle,
  ChevronRight,
  X,
  Upload,
  Plus,
  Trash2,
  Copy,
  Check,
  Download,
  Puzzle,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  fetchChromeExtensionSetup,
  fetchChromeFleet,
  fetchExtensionSyncedFleet,
  formatIsoDate,
  type ChromeExtensionSetupInfo,
  type ExtensionSyncedBrowser,
} from '../services/chromeAdminService';
import { requestChromeAdminTokenWithClientId } from '../lib/gsi';
import {
  createManualChromeBrowser,
  deleteChromeBrowserRecord,
  formatTimestamp,
  importGoogleAdminChromeCsv,
  upsertSyncedChromeBrowsers,
} from '../services/mdmService';
import type {
  ChromeBrowserDevice,
  ChromeBrowserRecord,
  ChromeManagedProfile,
} from '../types/mdm';
import { GoogleSignInButton } from './GoogleSignInButton';

type ChromeTab = 'browsers' | 'users';

const CLIENT_ID_STORAGE_KEY = 'pwx_chrome_oauth_client_id';
const DEFAULT_HOSTING_ORIGIN = 'https://cloud.pwxglobal.co.uk';

interface ChromeBrowsersViewProps {
  savedBrowsers: ChromeBrowserRecord[];
  ownerId: string;
  actorEmail: string;
}

interface UnifiedBrowserRow {
  key: string;
  firestoreId?: string;
  deviceId: string;
  machineName: string;
  osLabel: string;
  chromeVersion: string;
  orgUnitPath: string;
  signedInEmails: string[];
  policyCount: number;
  extensionCount: number;
  lastActivity: string;
  sourceLabel: 'Live Google Admin' | 'Google Admin CSV' | 'Manual Entry' | 'Chrome Extension';
  rawLive?: ChromeBrowserDevice;
}

interface AggregatedSignedInUser {
  key: string;
  email: string;
  displayName: string;
  source: string;
  affiliated: boolean | null;
  machineName: string;
  osLabel: string;
  browserVersion: string;
  lastActivity: string;
}

export function ChromeBrowsersView({
  savedBrowsers,
  ownerId,
  actorEmail,
}: ChromeBrowsersViewProps) {
  const {
    user,
    googleAccessToken,
    signInWithGoogle,
    setCustomGoogleAccessToken,
    signingIn,
    clearGoogleAccessToken,
  } = useAuth();
  const [subTab, setSubTab] = useState<ChromeTab>('browsers');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [liveBrowsers, setLiveBrowsers] = useState<ChromeBrowserDevice[]>([]);
  const [liveProfiles, setLiveProfiles] = useState<ChromeManagedProfile[]>([]);
  const [extensionFleet, setExtensionFleet] = useState<ExtensionSyncedBrowser[]>([]);
  const [extensionSetup, setExtensionSetup] = useState<ChromeExtensionSetupInfo | null>(null);
  const [extensionOrigin, setExtensionOrigin] = useState<string>(DEFAULT_HOSTING_ORIGIN);
  const [setupError, setSetupError] = useState<string | null>(null);
  const [syncingExtension, setSyncingExtension] = useState(false);

  const [apiNotice, setApiNotice] = useState<string | null>(null);
  const [needsReauth, setNeedsReauth] = useState(false);
  const [selectedBrowser, setSelectedBrowser] = useState<UnifiedBrowserRow | null>(null);

  const [customClientId, setCustomClientId] = useState<string>(() => {
    try {
      return localStorage.getItem(CLIENT_ID_STORAGE_KEY) || '';
    } catch {
      return '';
    }
  });
  const [authorizingCustom, setAuthorizingCustom] = useState(false);
  const [customAuthError, setCustomAuthError] = useState<string | null>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);

  const [showManualForm, setShowManualForm] = useState(false);
  const [machineName, setMachineName] = useState('');
  const [osPlatform, setOsPlatform] = useState('Windows');
  const [osVersion, setOsVersion] = useState('11');
  const [chromeVersion, setChromeVersion] = useState('134.0');
  const [orgUnitPath, setOrgUnitPath] = useState('/');
  const [signedInUsersInput, setSignedInUsersInput] = useState('');
  const [submittingManual, setSubmittingManual] = useState(false);
  const [importFeedback, setImportFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const savedBrowsersRef = useRef<ChromeBrowserRecord[]>(savedBrowsers);
  savedBrowsersRef.current = savedBrowsers;

  const loadExtensionSetupAndFleet = useCallback(
    async (originOverride?: string) => {
      if (!user) return;
      setSyncingExtension(true);
      setSetupError(null);
      try {
        const idToken = await user.getIdToken();
        const targetOrigin = (originOverride || extensionOrigin || window.location.origin).trim();
        const [setupInfo, synced] = await Promise.all([
          fetchChromeExtensionSetup(idToken, targetOrigin),
          fetchExtensionSyncedFleet(idToken, targetOrigin),
        ]);
        setExtensionSetup(setupInfo);
        setExtensionFleet(synced);
        if (synced.length > 0) {
          await upsertSyncedChromeBrowsers(ownerId, synced, savedBrowsersRef.current);
        }
      } catch (err) {
        setSetupError(
          err instanceof Error ? err.message : 'Unable to load Chrome Extension sync config.'
        );
      } finally {
        setSyncingExtension(false);
      }
    },
    [user, ownerId, extensionOrigin]
  );

  const refreshExtensionFleetOnly = useCallback(async () => {
    if (!user) return;
    if (typeof window !== 'undefined') {
      window.postMessage(
        { source: 'pwx-mdm-web', type: 'PWX_REQUEST_TELEMETRY' },
        window.location.origin
      );
    }
    setSyncingExtension(true);
    try {
      const idToken = await user.getIdToken();
      const synced = await fetchExtensionSyncedFleet(idToken, extensionOrigin);
      setExtensionFleet((prev) => {
        const merged = new Map<string, ExtensionSyncedBrowser>();
        for (const item of [...prev, ...synced]) {
          merged.set(item.deviceId, item);
        }
        return Array.from(merged.values());
      });
      if (synced.length > 0) {
        await upsertSyncedChromeBrowsers(ownerId, synced, savedBrowsersRef.current);
      }
    } catch {
      // Quiet background poll failure
    } finally {
      setSyncingExtension(false);
    }
  }, [user, ownerId, extensionOrigin]);

  useEffect(() => {
    void loadExtensionSetupAndFleet();
  }, [loadExtensionSetupAndFleet]);

  useEffect(() => {
    if (typeof window === 'undefined' || !user) return;
    const handleBridgeMessage = (event: MessageEvent) => {
      if (event.source !== window) return;
      const data = event.data as {
        source?: string;
        type?: string;
        payload?: ExtensionSyncedBrowser;
      } | null;
      if (
        !data ||
        data.source !== 'pwx-fleet-agent' ||
        data.type !== 'PWX_BROWSER_TELEMETRY' ||
        !data.payload?.deviceId
      ) {
        return;
      }
      const incoming = data.payload;
      setExtensionFleet((prev) => {
        const map = new Map<string, ExtensionSyncedBrowser>();
        for (const item of prev) map.set(item.deviceId, item);
        map.set(incoming.deviceId, incoming);
        return Array.from(map.values());
      });
      void upsertSyncedChromeBrowsers(ownerId, [incoming], savedBrowsersRef.current);
    };

    window.addEventListener('message', handleBridgeMessage);
    window.postMessage(
      { source: 'pwx-mdm-web', type: 'PWX_REQUEST_TELEMETRY' },
      window.location.origin
    );
    return () => window.removeEventListener('message', handleBridgeMessage);
  }, [user, ownerId]);

  useEffect(() => {
    if (!user) return;
    const timer = window.setInterval(() => {
      void refreshExtensionFleetOnly();
    }, 15000);
    return () => window.clearInterval(timer);
  }, [user, refreshExtensionFleetOnly]);

  const loadChromeFleet = useCallback(
    async (token: string) => {
      setLoading(true);
      setApiNotice(null);
      setNeedsReauth(false);
      try {
        const result = await fetchChromeFleet(token);
        setLiveBrowsers(result.browsers);
        setLiveProfiles(result.profiles);
        if (result.needsReauth) {
          setNeedsReauth(true);
          clearGoogleAccessToken();
        } else if (result.browsersError || result.profilesError) {
          const combined = [result.browsersError, result.profilesError].filter(Boolean).join(' · ');
          setApiNotice(combined);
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

  const handleConnectDefault = async () => {
    const token = await signInWithGoogle();
    if (token) {
      await loadChromeFleet(token);
    }
  };

  const handleConnectWithCustomClientId = async (e: React.FormEvent) => {
    e.preventDefault();
    setCustomAuthError(null);
    setAuthorizingCustom(true);
    try {
      const trimmed = customClientId.trim();
      const token = await requestChromeAdminTokenWithClientId(trimmed);
      try {
        localStorage.setItem(CLIENT_ID_STORAGE_KEY, trimmed);
      } catch {
        // Ignore storage error
      }
      setCustomGoogleAccessToken(token);
      await loadChromeFleet(token);
    } catch (err) {
      setCustomAuthError(
        err instanceof Error ? err.message : 'Unable to authorize with custom OAuth Client ID.'
      );
    } finally {
      setAuthorizingCustom(false);
    }
  };

  const handleCopy = async (field: string, value: string) => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(field);
      setTimeout(() => setCopiedField((prev) => (prev === field ? null : prev)), 2000);
    } catch {
      // Ignore clipboard errors
    }
  };

  const handleCsvUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImportFeedback(null);
    try {
      const text = await file.text();
      const count = await importGoogleAdminChromeCsv(ownerId, actorEmail, text);
      setImportFeedback({
        type: 'ok',
        text: `Imported ${count} Chrome browser record${count === 1 ? '' : 's'} into PWX Global MDM.`,
      });
    } catch (err) {
      setImportFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to parse CSV file.',
      });
    }
  };

  const handleCreateManual = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmittingManual(true);
    setImportFeedback(null);
    try {
      await createManualChromeBrowser(ownerId, actorEmail, {
        machineName,
        osPlatform,
        osVersion,
        chromeVersion,
        orgUnitPath,
        signedInUsers: signedInUsersInput,
      });
      setMachineName('');
      setSignedInUsersInput('');
      setShowManualForm(false);
      setImportFeedback({ type: 'ok', text: 'Chrome browser record saved.' });
    } catch (err) {
      setImportFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to save Chrome browser.',
      });
    } finally {
      setSubmittingManual(false);
    }
  };

  const unifiedBrowsers = useMemo<UnifiedBrowserRow[]>(() => {
    const rows: UnifiedBrowserRow[] = [];
    const seenDeviceIds = new Set<string>();

    for (const b of liveBrowsers) {
      seenDeviceIds.add(b.deviceId);
      rows.push({
        key: `live-${b.deviceId}`,
        deviceId: b.deviceId,
        machineName: b.machineName || 'Unnamed Machine',
        osLabel: [b.osPlatform, b.osVersion].filter(Boolean).join(' ') || 'Unknown OS',
        chromeVersion: b.browserVersions?.[0] || b.browsers?.[0]?.browserVersion || '—',
        orgUnitPath: b.orgUnitPath || '/',
        signedInEmails: (b.recentUsers || [])
          .map((u) => u.email?.trim())
          .filter((e): e is string => Boolean(e)),
        policyCount: b.policyCount ?? 0,
        extensionCount: b.extensionCount ?? 0,
        lastActivity: formatIsoDate(b.lastActivityTime),
        sourceLabel: 'Live Google Admin',
        rawLive: b,
      });
    }

    for (const s of savedBrowsers) {
      seenDeviceIds.add(s.deviceId);
      const emails = s.signedInUsers
        .split(/[,;\s]+/)
        .map((part) => part.trim())
        .filter((part) => part.includes('@'));
      rows.push({
        key: `db-${s.id}`,
        firestoreId: s.id,
        deviceId: s.deviceId,
        machineName: s.machineName,
        osLabel: [s.osPlatform, s.osVersion].filter(Boolean).join(' ') || 'Unknown OS',
        chromeVersion: s.chromeVersion || '—',
        orgUnitPath: s.orgUnitPath || '/',
        signedInEmails: emails,
        policyCount: s.policyCount,
        extensionCount: s.extensionCount,
        lastActivity: s.lastActivityText || formatTimestamp(s.updatedAt),
        sourceLabel: s.source,
      });
    }

    for (const ext of extensionFleet) {
      if (seenDeviceIds.has(ext.deviceId)) continue;
      const emails = ext.signedInUsers
        .split(/[,;\s]+/)
        .map((part) => part.trim())
        .filter((part) => part.includes('@'));
      rows.push({
        key: `ext-${ext.deviceId}`,
        deviceId: ext.deviceId,
        machineName: ext.machineName,
        osLabel: [ext.osPlatform, ext.osVersion].filter(Boolean).join(' ') || 'Unknown OS',
        chromeVersion: ext.chromeVersion || '—',
        orgUnitPath: ext.orgUnitPath || '/',
        signedInEmails: emails,
        policyCount: ext.policyCount,
        extensionCount: ext.extensionCount,
        lastActivity: formatIsoDate(ext.lastActivityIso),
        sourceLabel: 'Chrome Extension',
      });
    }

    return rows;
  }, [liveBrowsers, savedBrowsers, extensionFleet]);

  const signedInUsers = useMemo<AggregatedSignedInUser[]>(() => {
    const map = new Map<string, AggregatedSignedInUser>();

    for (const profile of liveProfiles) {
      const email = profile.chromeSignedInUserEmail || '';
      const key = profile.profilePermanentId || profile.name || email;
      if (!key) continue;
      map.set(key, {
        key,
        email: email || 'Unmanaged / Local Profile',
        displayName: profile.displayName || email || 'Chrome Profile',
        source: 'Live Managed Profile',
        affiliated: typeof profile.affiliated === 'boolean' ? profile.affiliated : null,
        machineName: profile.osInfo?.deviceModel || 'Managed Chrome Endpoint',
        osLabel:
          [profile.osInfo?.osName, profile.osInfo?.osVersion].filter(Boolean).join(' ') || '—',
        browserVersion: profile.browserInfo?.browserVersion || '—',
        lastActivity: formatIsoDate(
          profile.lastActivityTime || profile.lastSyncTime || profile.lastStatusReportTime
        ),
      });
    }

    for (const row of unifiedBrowsers) {
      for (const email of row.signedInEmails) {
        const key = `${email.toLowerCase()}::${row.deviceId}`;
        if (map.has(key)) continue;
        map.set(key, {
          key,
          email,
          displayName: email.split('@')[0] || email,
          source: row.sourceLabel,
          affiliated: true,
          machineName: row.machineName,
          osLabel: row.osLabel,
          browserVersion: row.chromeVersion,
          lastActivity: row.lastActivity,
        });
      }
    }

    return Array.from(map.values());
  }, [liveProfiles, unifiedBrowsers]);

  const filteredBrowsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return unifiedBrowsers;
    return unifiedBrowsers.filter(
      (b) =>
        b.machineName.toLowerCase().includes(q) ||
        b.deviceId.toLowerCase().includes(q) ||
        b.osLabel.toLowerCase().includes(q) ||
        b.orgUnitPath.toLowerCase().includes(q) ||
        b.signedInEmails.join(' ').toLowerCase().includes(q)
    );
  }, [unifiedBrowsers, search]);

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

  const uniqueSignedInCount = useMemo(() => {
    const set = new Set<string>();
    for (const u of signedInUsers) {
      if (u.email && u.email !== 'Unmanaged / Local Profile') {
        set.add(u.email.toLowerCase());
      }
    }
    return set.size;
  }, [signedInUsers]);

  const totalExtensions = useMemo(
    () => unifiedBrowsers.reduce((acc, b) => acc + b.extensionCount, 0),
    [unifiedBrowsers]
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Enrolled Chrome Browsers &amp; Signed-In Users
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Auto-sync enrolled Chrome browsers and signed-in Google profiles using PWX Global&apos;s free self-hosted Chrome agent extension.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => void refreshExtensionFleetOnly()}
            disabled={syncingExtension}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncingExtension ? 'animate-spin' : ''}`} />
            <span>{syncingExtension ? 'Syncing...' : 'Sync Now'}</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,text/csv"
            onChange={handleCsvUpload}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Import CSV</span>
          </button>
          <button
            type="button"
            onClick={() => setShowManualForm((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-green-800 rounded-lg hover:bg-green-900 transition-colors whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Chrome Browser</span>
          </button>
        </div>
      </div>

      {/* Summary Strip */}
      <div className="bg-white border border-slate-200 rounded-xl grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Enrolled Browsers</p>
          <p className="text-2xl font-bold text-slate-900 mt-1.5 tabular-nums">
            {unifiedBrowsers.length}
          </p>
          <p className="text-xs text-slate-500 mt-1">Tracked Chrome installations</p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Signed-In Users</p>
          <p className="text-2xl font-bold text-slate-900 mt-1.5 tabular-nums">
            {uniqueSignedInCount}
          </p>
          <p className="text-xs text-slate-500 mt-1">Unique Google accounts active</p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Browser Sessions</p>
          <p className="text-2xl font-bold text-slate-900 mt-1.5 tabular-nums">
            {signedInUsers.length}
          </p>
          <p className="text-xs text-slate-500 mt-1">User-to-browser mappings</p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Reported Extensions</p>
          <p className="text-2xl font-bold text-slate-900 mt-1.5 tabular-nums">
            {totalExtensions}
          </p>
          <p className="text-xs text-slate-500 mt-1">Across enrolled machines</p>
        </div>
      </div>

      {/* Zero-Fee Self-Hosted Chrome Extension Card */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <Puzzle className="w-5 h-5 text-green-800 mt-0.5 shrink-0" />
            <div className="space-y-1">
              <h2 className="text-sm font-bold text-slate-900">
                Free Self-Hosted Chrome Extension Sync ($0 — No Chrome Web Store Fee, 1 Project)
              </h2>
              <p className="text-xs text-slate-600 leading-relaxed max-w-3xl">
                This app hosts your signed <span className="font-mono">.crx</span> extension and update feed directly so Google never charges a $5 Chrome Web Store fee and you never need a second Google Cloud project. It automatically reports machine OS, Chrome version, installed extensions, and the signed-in Chrome user email every 5 minutes.
              </p>
            </div>
          </div>

          {extensionSetup && (
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <a
                href={extensionSetup.zipDownloadUrl}
                download="pwx-global-fleet-agent.zip"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-green-800 rounded-lg hover:bg-green-900 transition-colors whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download Extension (.zip)</span>
              </a>
              <a
                href={extensionSetup.crxDownloadUrl}
                download="pwx-global-fleet-agent.crx"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download Signed .crx</span>
              </a>
              {extensionSetup.updateXmlContent && (
                <a
                  href={`data:application/xml;charset=utf-8,${encodeURIComponent(extensionSetup.updateXmlContent)}`}
                  download="update.xml"
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>update.xml</span>
                </a>
              )}
            </div>
          )}
        </div>

        {extensionSetup?.mode === 'static' && (
          <div className="px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-600">
            Static hosting mode active: browsers running the extension sync directly to Firestore whenever this portal is open. To enable 5-minute background fleet heartbeats and dynamic <span className="font-mono">/api/chrome-extension/update.xml</span>, run the included Node backend (<span className="font-mono">npm run start</span>) at <span className="font-mono">{extensionSetup.serverOrigin}</span> or host the downloaded <span className="font-mono">.crx</span> + <span className="font-mono">update.xml</span> under <span className="font-mono">/chrome-extension/</span>.
          </div>
        )}

        {setupError && (
          <div className="p-3.5 bg-red-50 border border-red-200 rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-red-800" role="alert">
            <div className="flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
              <span>{setupError}</span>
            </div>
            <button
              type="button"
              onClick={() => void loadExtensionSetupAndFleet()}
              className="px-3 py-1.5 text-xs font-semibold text-red-900 bg-white border border-red-300 rounded-md hover:bg-red-100 whitespace-nowrap shrink-0"
            >
              Retry Setup
            </button>
          </div>
        )}

        {extensionSetup && (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-end gap-3">
              <div className="flex-1">
                <label
                  htmlFor="pwx-sync-server-origin"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Hosting URL baked into extension &amp; update feed
                </label>
                <input
                  id="pwx-sync-server-origin"
                  type="url"
                  value={extensionOrigin}
                  onChange={(e) => setExtensionOrigin(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-300 rounded-lg"
                />
              </div>
              <button
                type="button"
                onClick={() => {
                  setExtensionOrigin(DEFAULT_HOSTING_ORIGIN);
                  void loadExtensionSetupAndFleet(DEFAULT_HOSTING_ORIGIN);
                }}
                className="px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
              >
                Use cloud.pwxglobal.co.uk
              </button>
              <button
                type="button"
                onClick={() => {
                  const current = typeof window !== 'undefined' ? window.location.origin : DEFAULT_HOSTING_ORIGIN;
                  setExtensionOrigin(current);
                  void loadExtensionSetupAndFleet(current);
                }}
                className="px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
              >
                Use Current URL
              </button>
              <button
                type="button"
                onClick={() => void loadExtensionSetupAndFleet(extensionOrigin)}
                className="px-3.5 py-2 text-xs font-semibold text-white bg-green-800 rounded-lg hover:bg-green-900 whitespace-nowrap"
              >
                Apply URL
              </button>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 text-xs">
              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-700">Extension ID</span>
                  <button
                    type="button"
                    onClick={() => void handleCopy('extId', extensionSetup.extensionId)}
                    className="inline-flex items-center gap-1 px-2 py-1 font-semibold text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-100"
                  >
                    {copiedField === 'extId' ? (
                      <>
                        <Check className="w-3 h-3 text-green-700" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" />
                        <span>Copy ID</span>
                      </>
                    )}
                  </button>
                </div>
                <p className="font-mono text-slate-900 break-all">{extensionSetup.extensionId}</p>
              </div>

              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-700">
                    Google Admin Custom Update URL ($0 Force-Install)
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopy('updateUrl', extensionSetup.customUpdateUrl)}
                    className="inline-flex items-center gap-1 px-2 py-1 font-semibold text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-100"
                  >
                    {copiedField === 'updateUrl' ? (
                      <>
                        <Check className="w-3 h-3 text-green-700" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" />
                        <span>Copy URL</span>
                      </>
                    )}
                  </button>
                </div>
                <p className="font-mono text-slate-900 break-all line-clamp-2">
                  {extensionSetup.customUpdateUrl}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs text-slate-600">
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
                <p className="font-semibold text-slate-900">Option A: Force-Install Across Fleet via Google Admin ($0)</p>
                <p className="mt-1 leading-relaxed">
                  In Google Admin &rarr; Devices &rarr; Chrome &rarr; Apps &amp; extensions &rarr; click <span className="font-semibold">+</span> &rarr; Add by ID &rarr; choose <span className="font-semibold">From a custom URL</span> &rarr; paste Extension ID + Custom Update URL &rarr; set to <span className="font-semibold">Force install</span>.
                </p>
              </div>
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
                <p className="font-semibold text-slate-900">Option B: Instant Test on This Computer ($0)</p>
                <p className="mt-1 leading-relaxed">
                  Click <span className="font-semibold">Download Extension (.zip)</span> above, unzip it, open <span className="font-mono">chrome://extensions</span>, enable <span className="font-semibold">Developer mode</span>, and click <span className="font-semibold">Load unpacked</span>—your browser syncs here immediately.
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Secondary Optional Google Admin API Section (Collapsed by Default) */}
        <details className="pt-2 border-t border-slate-200 text-xs">
          <summary className="cursor-pointer font-semibold text-slate-500 hover:text-slate-800 select-none">
            Optional: Connect directly via Google Cloud Admin API instead of the Chrome extension
          </summary>
          <div className="mt-4 space-y-4">
            {apiNotice && (
              <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg flex items-start gap-2 text-xs text-amber-900" role="alert">
                <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
                <span>{apiNotice}</span>
              </div>
            )}
            <div className="flex flex-wrap items-center gap-3">
              <GoogleSignInButton
                label="Connect Google Workspace Admin"
                loading={signingIn}
                onClick={handleConnectDefault}
              />
              {googleAccessToken && (
                <button
                  type="button"
                  onClick={() => void loadChromeFleet(googleAccessToken)}
                  disabled={loading}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                  <span>Refresh API</span>
                </button>
              )}
              {needsReauth && (
                <span className="text-amber-800 font-medium">Session expired—reconnect above.</span>
              )}
            </div>

            <form
              onSubmit={handleConnectWithCustomClientId}
              className="flex flex-col sm:flex-row items-stretch sm:items-end gap-3"
            >
              <div className="flex-1">
                <label
                  htmlFor="pwx-oauth-client-id"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Custom Google Web OAuth Client ID (e.g. from pwxglobal-518019)
                </label>
                <input
                  id="pwx-oauth-client-id"
                  type="text"
                  placeholder="1234567890-abcdefg.apps.googleusercontent.com"
                  value={customClientId}
                  onChange={(e) => setCustomClientId(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-300 rounded-lg"
                />
              </div>
              <button
                type="submit"
                disabled={authorizingCustom || !customClientId.trim()}
                className="px-4 py-2 text-xs font-semibold text-slate-800 bg-slate-100 border border-slate-300 rounded-lg hover:bg-slate-200 disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                {authorizingCustom ? 'Authorizing...' : 'Authorize Client ID'}
              </button>
            </form>
            {customAuthError && (
              <p className="text-xs font-medium text-red-700" role="alert">
                {customAuthError}
              </p>
            )}
          </div>
        </details>
      </div>

      {importFeedback && (
        <div
          className={`px-4 py-2.5 rounded-lg border text-xs font-medium ${
            importFeedback.type === 'ok'
              ? 'bg-green-50 border-green-200 text-green-800'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
          role="status"
        >
          {importFeedback.text}
        </div>
      )}

      {showManualForm && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">
              Register Chrome Browser &amp; Signed-In Users
            </h2>
            <button
              type="button"
              onClick={() => setShowManualForm(false)}
              className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <form onSubmit={handleCreateManual} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Machine Name</label>
                <input
                  type="text"
                  required
                  placeholder="SALES-WIN-012"
                  value={machineName}
                  onChange={(e) => setMachineName(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">OS Platform</label>
                <select
                  value={osPlatform}
                  onChange={(e) => setOsPlatform(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                >
                  <option value="Windows">Windows</option>
                  <option value="macOS">macOS</option>
                  <option value="Linux">Linux</option>
                  <option value="ChromeOS">ChromeOS</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Chrome Version</label>
                <input
                  type="text"
                  value={chromeVersion}
                  onChange={(e) => setChromeVersion(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Org Unit</label>
                <input
                  type="text"
                  value={orgUnitPath}
                  onChange={(e) => setOrgUnitPath(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg"
                />
              </div>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">OS Version</label>
                <input
                  type="text"
                  value={osVersion}
                  onChange={(e) => setOsVersion(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg"
                />
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Signed-In Chrome User Emails (comma-separated)
                </label>
                <input
                  type="text"
                  placeholder="alex@pwxglobal.com, support@pwxglobal.com"
                  value={signedInUsersInput}
                  onChange={(e) => setSignedInUsersInput(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                />
              </div>
            </div>
            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setShowManualForm(false)}
                className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submittingManual}
                className="px-4 py-2 text-xs font-semibold text-white bg-green-800 rounded-lg hover:bg-green-900 disabled:opacity-60"
              >
                {submittingManual ? 'Saving...' : 'Save Browser'}
              </button>
            </div>
          </form>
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
            Enrolled Browsers ({unifiedBrowsers.length})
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
              <Globe className="w-6 h-6 text-slate-400 mx-auto" />
              <p className="text-sm font-semibold text-slate-900">
                {unifiedBrowsers.length === 0
                  ? 'No enrolled Chrome browsers synced yet'
                  : 'No Chrome browsers match your search'}
              </p>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Install or force-deploy the free PWX Global Fleet Agent above and enrolled browsers will appear here automatically.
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
                    <th className="py-2.5 px-4 whitespace-nowrap">Source / OU</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">Last Activity</th>
                    <th className="py-2.5 px-3 w-8" aria-label="Details" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {filteredBrowsers.map((browser) => (
                    <tr
                      key={browser.key}
                      onClick={() => setSelectedBrowser(browser)}
                      className="h-12 hover:bg-slate-50/90 cursor-pointer transition-colors"
                    >
                      <td className="py-2.5 px-4">
                        <div className="font-semibold text-slate-900">{browser.machineName}</div>
                        <div className="font-mono text-xs text-slate-500">
                          {browser.deviceId.slice(0, 18)}
                        </div>
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        <span className="text-slate-900">{browser.osLabel}</span>
                        <span className="text-slate-300 mx-1.5" aria-hidden="true">·</span>
                        <span className="font-mono text-xs text-slate-600 tabular-nums">
                          Chrome {browser.chromeVersion}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-xs text-slate-700 max-w-xs truncate">
                        {browser.signedInEmails.length > 0 ? (
                          <span className="font-medium text-slate-900">
                            {browser.signedInEmails.join(' · ')}
                          </span>
                        ) : (
                          <span className="text-slate-400">No signed-in user reported</span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-xs text-slate-600 whitespace-nowrap">
                        <span>{browser.sourceLabel}</span>
                        <span className="text-slate-300 mx-1.5" aria-hidden="true">·</span>
                        <span className="font-mono">{browser.orgUnitPath}</span>
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono text-xs text-slate-500 tabular-nums whitespace-nowrap">
                        {browser.lastActivity}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <ChevronRight className="w-4 h-4 text-slate-400 inline-block" />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : filteredUsers.length === 0 ? (
          <div className="py-16 px-6 text-center space-y-2">
            <p className="text-sm font-semibold text-slate-900">
              {signedInUsers.length === 0
                ? 'No signed-in Chrome users synced yet'
                : 'No Chrome users match your search'}
            </p>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Once the free PWX Global Fleet Agent runs in Chrome, signed-in Google accounts appear here automatically.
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
                          <span
                            className={
                              u.affiliated ? 'text-green-700 font-semibold' : 'text-slate-500'
                            }
                          >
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
                      {u.lastActivity}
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
          aria-label={`Inspect ${selectedBrowser.machineName}`}
        >
          <div className="w-full max-w-lg bg-white h-full border-l border-slate-200 flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
              <div className="min-w-0">
                <h2 className="text-base font-bold text-slate-900 truncate">
                  {selectedBrowser.machineName}
                </h2>
                <p className="font-mono text-xs text-slate-500 truncate mt-0.5">
                  {selectedBrowser.deviceId} · {selectedBrowser.sourceLabel}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {selectedBrowser.firestoreId && (
                  <button
                    type="button"
                    onClick={async () => {
                      const id = selectedBrowser.firestoreId;
                      if (!id) return;
                      await deleteChromeBrowserRecord(id);
                      setSelectedBrowser(null);
                    }}
                    aria-label="Remove Chrome browser record"
                    className="p-2 text-slate-400 hover:text-red-700 hover:bg-red-50 rounded-lg"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSelectedBrowser(null)}
                  aria-label="Close browser details"
                  className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
              <dl className="grid grid-cols-2 gap-4 text-sm">
                <div>
                  <dt className="text-xs text-slate-500">Operating System</dt>
                  <dd className="font-medium text-slate-900 mt-0.5">{selectedBrowser.osLabel}</dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Chrome Version</dt>
                  <dd className="font-mono text-xs text-slate-800 mt-1">
                    {selectedBrowser.chromeVersion}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Org Unit Path</dt>
                  <dd className="font-mono text-xs text-slate-800 mt-1">
                    {selectedBrowser.orgUnitPath}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Policies &amp; Extensions</dt>
                  <dd className="font-mono text-xs text-slate-800 tabular-nums mt-1">
                    {selectedBrowser.policyCount} policies · {selectedBrowser.extensionCount} extensions
                  </dd>
                </div>
              </dl>

              <hr className="border-slate-200" />

              <section className="space-y-2.5">
                <h3 className="text-xs font-semibold text-slate-500">
                  Signed-In / Recent Chrome Users
                </h3>
                {selectedBrowser.signedInEmails.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    No signed-in Chrome users reported for this browser.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                    {selectedBrowser.signedInEmails.map((email) => (
                      <div key={email} className="px-3.5 py-2.5 flex items-center justify-between gap-4">
                        <span className="text-xs font-semibold text-slate-900">{email}</span>
                        <span className="text-xs text-slate-500">Signed-In Chrome User</span>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {selectedBrowser.rawLive?.browsers && selectedBrowser.rawLive.browsers.length > 0 && (
                <section className="space-y-2.5">
                  <h3 className="text-xs font-semibold text-slate-500">
                    Browser Channels &amp; Profiles
                  </h3>
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                    {selectedBrowser.rawLive.browsers.map((inst, idx) => (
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
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
