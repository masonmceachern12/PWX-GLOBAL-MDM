import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  ExternalLink,
  Globe,
  LayoutGrid,
  List,
  Lock,
  MessageSquare,
  Plus,
  Puzzle,
  RefreshCw,
  Search,
  Unlock,
  Upload,
  UserCheck,
  Users,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  extractProfileAffiliation,
  extractProfileBrowserVersion,
  extractProfileDisplayName,
  extractProfileEmail,
  extractProfileExtensionCount,
  extractProfileId,
  extractProfileLastActivityIso,
  extractProfileOsLabel,
  extractProfilePolicyCount,
  fetchChromeCommands,
  fetchChromeExtensionSetup,
  fetchChromeFleet,
  fetchExtensionSyncedFleet,
  formatIsoDate,
  sendChromeCommands,
  type ChromeCommandType,
  type ChromeExtensionSetupInfo,
  type ChromeRemoteCommand,
  type ExtensionSyncedBrowser,
} from '../services/chromeAdminService';
import { requestChromeAdminTokenWithClientId } from '../lib/gsi';
import {
  createManualChromeBrowser,
  deleteChromeBrowserRecord,
  formatTimestamp,
  importGoogleAdminChromeCsv,
  logChromeManagementAction,
  upsertSyncedChromeBrowsers,
} from '../services/mdmService';
import type {
  AuditAction,
  AuditCommand,
  ChromeBrowserDevice,
  ChromeBrowserRecord,
  ChromeManagedProfile,
} from '../types/mdm';
import { GoogleSignInButton } from './GoogleSignInButton';
import {
  ChromeBrowserFocusModal,
  type UnifiedBrowserEntry,
} from './ChromeBrowserFocusModal';
import {
  AddManualBrowserModal,
  LaunchUrlModal,
  SendMessageModal,
} from './ChromeConsoleModals';

export type ChromeConsoleMode = 'console' | 'users' | 'extension';
type DisplayMode = 'grid' | 'list';
type ThumbSize = 'compact' | 'standard' | 'large';
type AffiliationFilter = 'all' | 'affiliated' | 'unaffiliated';
type FleetScopeFilter = 'managed-profiles' | 'all';

const CLIENT_ID_STORAGE_KEY = 'pwx_chrome_oauth_client_id';
const DEFAULT_HOSTING_ORIGIN = 'https://pwx-global-md.powerxedits7567.workers.dev';

interface ChromeBrowsersViewProps {
  mode: ChromeConsoleMode;
  savedBrowsers: ChromeBrowserRecord[];
  auditCommands: AuditCommand[];
  ownerId: string;
  actorEmail: string;
  onNavigateMode: (next: ChromeConsoleMode) => void;
  onFleetCountsChange?: (counts: { browsers: number; users: number }) => void;
}

interface AggregatedSignedInUser {
  key: string;
  email: string;
  displayName: string;
  source: string;
  affiliated: boolean | null;
  orgUnitPath: string;
  machineName: string;
  deviceId: string;
  osLabel: string;
  browserVersion: string;
  lastActivity: string;
}

function getInitials(emailOrName: string): string {
  if (!emailOrName) return 'BR';
  const local = emailOrName.split('@')[0] || emailOrName;
  const parts = local.split(/[._\s-]+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return local.slice(0, 2).toUpperCase();
}

function downloadSnapshotPng(browser: UnifiedBrowserEntry, locked: boolean): void {
  const canvas = document.createElement('canvas');
  canvas.width = 960;
  canvas.height = 540;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, 960, 540);

  ctx.fillStyle = '#1e293b';
  ctx.fillRect(0, 0, 960, 54);

  ctx.fillStyle = '#f8fafc';
  ctx.font = '600 18px sans-serif';
  ctx.fillText(`PWX Global Chrome Snapshot — ${browser.machineName}`, 28, 34);

  ctx.fillStyle = '#94a3b8';
  ctx.font = '400 14px monospace';
  ctx.fillText(`${browser.osLabel} · Chrome ${browser.chromeVersion}`, 610, 33);

  ctx.fillStyle = locked ? '#7f1d1d' : '#14532d';
  ctx.fillRect(28, 84, 904, 108);

  ctx.fillStyle = '#ffffff';
  ctx.font = '700 28px sans-serif';
  ctx.fillText(
    locked ? 'Browser Locked by Administrator' : browser.signedInEmails[0] || 'No signed-in user reported',
    52,
    134
  );

  ctx.fillStyle = '#e2e8f0';
  ctx.font = '400 16px sans-serif';
  ctx.fillText(
    `Source: ${browser.sourceLabel}   |   Org Unit: ${browser.orgUnitPath}   |   Last Activity: ${browser.lastActivity}`,
    52,
    168
  );

  ctx.fillStyle = '#1e293b';
  ctx.fillRect(28, 224, 904, 240);

  const lines = [
    ['Device ID', browser.deviceId],
    ['Operating System', browser.osLabel],
    ['Chrome Version', browser.chromeVersion],
    ['Extensions Reported', String(browser.extensionCount)],
    ['Policies Applied', String(browser.policyCount)],
    ['Signed-In Accounts', browser.signedInEmails.join(', ') || 'None reported'],
    ['Snapshot Captured', new Date().toISOString()],
  ];

  lines.forEach(([label, value], i) => {
    const y = 266 + i * 30;
    ctx.fillStyle = '#94a3b8';
    ctx.font = '500 14px sans-serif';
    ctx.fillText(label, 52, y);
    ctx.fillStyle = '#f8fafc';
    ctx.font = '400 14px monospace';
    ctx.fillText(String(value).slice(0, 74), 250, y);
  });

  ctx.fillStyle = '#64748b';
  ctx.font = '400 12px sans-serif';
  ctx.fillText('Generated from live PWX Global telemetry metadata.', 28, 506);

  const link = document.createElement('a');
  const safeName = browser.machineName.toLowerCase().replace(/[^a-z0-9-]+/g, '-') || 'browser';
  link.download = `pwx-snapshot-${safeName}.png`;
  link.href = canvas.toDataURL('image/png');
  link.click();
}

export function ChromeBrowsersView({
  mode,
  savedBrowsers,
  auditCommands,
  ownerId,
  actorEmail,
  onNavigateMode,
  onFleetCountsChange,
}: ChromeBrowsersViewProps) {
  const {
    user,
    googleAccessToken,
    signInWithGoogle,
    setCustomGoogleAccessToken,
    signingIn,
    clearGoogleAccessToken,
  } = useAuth();

  const [search, setSearch] = useState('');
  const [displayMode, setDisplayMode] = useState<DisplayMode>('grid');
  const [thumbSize, setThumbSize] = useState<ThumbSize>('standard');
  const [fleetScope, setFleetScope] = useState<FleetScopeFilter>('managed-profiles');
  const [selectedOu, setSelectedOu] = useState<string>('ALL');
  const [selectedSource, setSelectedSource] = useState<string>('ALL');
  const [onlySignedIn, setOnlySignedIn] = useState(false);
  const [onlyLocked, setOnlyLocked] = useState(false);
  const [affiliationFilter, setAffiliationFilter] = useState<AffiliationFilter>('all');

  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(() => new Set());
  const [focusedBrowserKey, setFocusedBrowserKey] = useState<string | null>(null);

  const [loading, setLoading] = useState(false);
  const [liveBrowsers, setLiveBrowsers] = useState<ChromeBrowserDevice[]>([]);
  const [liveProfiles, setLiveProfiles] = useState<ChromeManagedProfile[]>([]);
  const [extensionFleet, setExtensionFleet] = useState<ExtensionSyncedBrowser[]>([]);
  const [remoteCommands, setRemoteCommands] = useState<ChromeRemoteCommand[]>([]);
  const [extensionSetup, setExtensionSetup] = useState<ChromeExtensionSetupInfo | null>(null);
  const [extensionOrigin, setExtensionOrigin] = useState<string>(DEFAULT_HOSTING_ORIGIN);
  const [setupError, setSetupError] = useState<string | null>(null);
  const [syncingExtension, setSyncingExtension] = useState(false);

  const [profilesError, setProfilesError] = useState<string | null>(null);
  const [apiNotice, setApiNotice] = useState<string | null>(null);
  const [needsReauth, setNeedsReauth] = useState(false);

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

  const [showManualModal, setShowManualModal] = useState(false);
  const [submittingManual, setSubmittingManual] = useState(false);
  const [commandTargets, setCommandTargets] = useState<UnifiedBrowserEntry[]>([]);
  const [showMessageModal, setShowMessageModal] = useState(false);
  const [showLaunchUrlModal, setShowLaunchUrlModal] = useState(false);
  const [dispatchingCommand, setDispatchingCommand] = useState(false);

  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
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
        const [setupInfo, synced, cmds] = await Promise.all([
          fetchChromeExtensionSetup(idToken, targetOrigin),
          fetchExtensionSyncedFleet(idToken, targetOrigin),
          fetchChromeCommands(idToken),
        ]);
        setExtensionSetup(setupInfo);
        setExtensionFleet(synced);
        setRemoteCommands(cmds);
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
      const [synced, cmds] = await Promise.all([
        fetchExtensionSyncedFleet(idToken, extensionOrigin),
        fetchChromeCommands(idToken),
      ]);
      setExtensionFleet((prev) => {
        const merged = new Map<string, ExtensionSyncedBrowser>();
        for (const item of [...prev, ...synced]) {
          merged.set(item.deviceId, item);
        }
        return Array.from(merged.values());
      });
      setRemoteCommands(cmds);
      if (synced.length > 0) {
        await upsertSyncedChromeBrowsers(ownerId, synced, savedBrowsersRef.current);
      }
    } catch {
      // Quiet background poll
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
      setProfilesError(null);
      setApiNotice(null);
      setNeedsReauth(false);
      try {
        const result = await fetchChromeFleet(token);
        setLiveBrowsers(result.browsers);
        setLiveProfiles(result.profiles);
        setProfilesError(result.profilesError);
        if (result.needsReauth) {
          setNeedsReauth(true);
          clearGoogleAccessToken();
        } else if (result.browsersError || result.profilesError) {
          const combined = [result.profilesError, result.browsersError].filter(Boolean).join(' · ');
          setApiNotice(combined);
        }
      } finally {
        setLoading(false);
      }
    },
    [clearGoogleAccessToken]
  );

  const handleSyncAll = useCallback(async () => {
    const tasks: Promise<unknown>[] = [refreshExtensionFleetOnly()];
    if (googleAccessToken) {
      tasks.push(loadChromeFleet(googleAccessToken));
    }
    await Promise.allSettled(tasks);
  }, [googleAccessToken, loadChromeFleet, refreshExtensionFleetOnly]);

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
      const token = await requestChromeAdminTokenWithClientId(trimmed, [
        'https://www.googleapis.com/auth/chrome.management.profiles.readonly',
      ]);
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
    setFeedback(null);
    try {
      const text = await file.text();
      const count = await importGoogleAdminChromeCsv(ownerId, actorEmail, text);
      setFeedback({
        type: 'ok',
        text: `Imported ${count} Chrome browser record${count === 1 ? '' : 's'}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to parse CSV file.',
      });
    }
  };

  const handleCreateManual = async (data: {
    machineName: string;
    osPlatform: string;
    osVersion: string;
    chromeVersion: string;
    orgUnitPath: string;
    signedInUsers: string;
  }) => {
    setSubmittingManual(true);
    setFeedback(null);
    try {
      await createManualChromeBrowser(ownerId, actorEmail, data);
      setFeedback({ type: 'ok', text: `Registered ${data.machineName}.` });
    } finally {
      setSubmittingManual(false);
    }
  };

  const unifiedBrowsers = useMemo<UnifiedBrowserEntry[]>(() => {
    const rows: UnifiedBrowserEntry[] = [];
    const seenDeviceIds = new Set<string>();

    // First: Google Workspace Managed Chrome Profiles (primary source)
    for (const profile of liveProfiles) {
      const profileId = extractProfileId(profile);
      const email = extractProfileEmail(profile);
      const displayName = extractProfileDisplayName(profile);
      const aff = extractProfileAffiliation(profile);
      rows.push({
        key: `profile-${profileId}`,
        entryKind: 'profile',
        isManagedProfile: true,
        deviceId: profileId,
        machineName: displayName,
        osLabel: extractProfileOsLabel(profile),
        chromeVersion: extractProfileBrowserVersion(profile),
        orgUnitPath: '/',
        signedInEmails: email ? [email] : [],
        policyCount: extractProfilePolicyCount(profile),
        extensionCount: extractProfileExtensionCount(profile),
        lastActivity: formatIsoDate(extractProfileLastActivityIso(profile)),
        affiliationLabel: aff.label,
        identityProvider: profile.identityProvider || undefined,
        sourceLabel: 'Managed Profile',
        rawProfile: profile,
      });
    }

    // Secondary / optional: Browser-level devices (shown only when scope = "All Reported")
    for (const b of liveBrowsers) {
      seenDeviceIds.add(b.deviceId);
      rows.push({
        key: `live-${b.deviceId}`,
        entryKind: 'browser',
        isManagedProfile: false,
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
        entryKind: 'browser',
        isManagedProfile: false,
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
        entryKind: 'browser',
        isManagedProfile: false,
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
  }, [liveProfiles, liveBrowsers, savedBrowsers, extensionFleet]);

  const scopedEntries = useMemo(() => {
    if (fleetScope === 'managed-profiles') {
      return unifiedBrowsers.filter((b) => b.isManagedProfile);
    }
    return unifiedBrowsers;
  }, [unifiedBrowsers, fleetScope]);

  const managedProfileCount = useMemo(
    () => unifiedBrowsers.filter((b) => b.isManagedProfile).length,
    [unifiedBrowsers]
  );

  const lockStateByDeviceId = useMemo(() => {
    const map = new Map<string, boolean>();
    const noteMap = new Map<string, string>();
    // remoteCommands is newest-first
    for (const cmd of [...remoteCommands].reverse()) {
      if (cmd.type === 'lock') {
        map.set(cmd.deviceId, true);
        noteMap.set(cmd.deviceId, 'Locked session');
      } else if (cmd.type === 'unlock') {
        map.set(cmd.deviceId, false);
        noteMap.set(cmd.deviceId, 'Unlocked session');
      } else if (cmd.type === 'message') {
        noteMap.set(cmd.deviceId, `Sent message: "${cmd.payloadText.slice(0, 48)}"`);
      } else if (cmd.type === 'launch_url') {
        noteMap.set(cmd.deviceId, `Launched ${cmd.payloadText.slice(0, 48)}`);
      } else if (cmd.type === 'sync') {
        noteMap.set(cmd.deviceId, 'Requested check-in');
      }
    }
    return { map, noteMap };
  }, [remoteCommands]);

  const signedInUsers = useMemo<AggregatedSignedInUser[]>(() => {
    const map = new Map<string, AggregatedSignedInUser>();

    for (const profile of liveProfiles) {
      const email = extractProfileEmail(profile);
      const profileId = extractProfileId(profile);
      const aff = extractProfileAffiliation(profile);
      const key = profileId || profile.name || email;
      if (!key) continue;
      map.set(key, {
        key,
        email: email || 'No Workspace email reported',
        displayName: extractProfileDisplayName(profile),
        source: aff.label,
        affiliated: aff.isAffiliated,
        orgUnitPath: '/',
        machineName: profile.osInfo?.deviceModel || 'Managed Chrome Profile',
        deviceId: profileId,
        osLabel: extractProfileOsLabel(profile),
        browserVersion: extractProfileBrowserVersion(profile),
        lastActivity: formatIsoDate(extractProfileLastActivityIso(profile)),
      });
    }

    for (const row of unifiedBrowsers) {
      if (row.isManagedProfile) continue;
      for (const email of row.signedInEmails) {
        const key = `${email.toLowerCase()}::${row.deviceId}`;
        if (map.has(key)) continue;
        map.set(key, {
          key,
          email,
          displayName: email.split('@')[0] || email,
          source: row.sourceLabel,
          affiliated: true,
          orgUnitPath: row.orgUnitPath,
          machineName: row.machineName,
          deviceId: row.deviceId,
          osLabel: row.osLabel,
          browserVersion: row.chromeVersion,
          lastActivity: row.lastActivity,
        });
      }
    }

    return Array.from(map.values());
  }, [liveProfiles, unifiedBrowsers]);

  const uniqueSignedInCount = useMemo(() => {
    const set = new Set<string>();
    for (const u of signedInUsers) {
      if (u.email && u.email !== 'No Workspace email reported' && u.email.includes('@')) {
        set.add(u.email.toLowerCase());
      }
    }
    return set.size;
  }, [signedInUsers]);

  const multiDeviceUserCount = useMemo(() => {
    const counts = new Map<string, number>();
    for (const u of signedInUsers) {
      if (!u.email || u.email === 'No Workspace email reported') continue;
      const k = u.email.toLowerCase();
      counts.set(k, (counts.get(k) || 0) + 1);
    }
    let total = 0;
    for (const c of counts.values()) {
      if (c > 1) total += 1;
    }
    return total;
  }, [signedInUsers]);

  useEffect(() => {
    onFleetCountsChange?.({
      browsers: managedProfileCount,
      users: uniqueSignedInCount,
    });
  }, [managedProfileCount, uniqueSignedInCount, onFleetCountsChange]);

  const orgUnits = useMemo(() => {
    const counts = new Map<string, number>();
    for (const b of scopedEntries) {
      const ou = b.orgUnitPath || '/';
      counts.set(ou, (counts.get(ou) || 0) + 1);
    }
    return Array.from(counts.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [scopedEntries]);

  const filteredBrowsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return scopedEntries.filter((b) => {
      if (selectedOu !== 'ALL' && (b.orgUnitPath || '/') !== selectedOu) return false;
      if (selectedSource !== 'ALL' && b.sourceLabel !== selectedSource) return false;
      if (onlySignedIn && b.signedInEmails.length === 0) return false;
      if (onlyLocked && !lockStateByDeviceId.map.get(b.deviceId)) return false;
      if (!q) return true;
      return (
        b.machineName.toLowerCase().includes(q) ||
        b.deviceId.toLowerCase().includes(q) ||
        b.osLabel.toLowerCase().includes(q) ||
        b.orgUnitPath.toLowerCase().includes(q) ||
        (b.affiliationLabel || '').toLowerCase().includes(q) ||
        b.signedInEmails.join(' ').toLowerCase().includes(q)
      );
    });
  }, [scopedEntries, search, selectedOu, selectedSource, onlySignedIn, onlyLocked, lockStateByDeviceId]);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return signedInUsers.filter((u) => {
      if (affiliationFilter === 'affiliated' && u.affiliated !== true) return false;
      if (affiliationFilter === 'unaffiliated' && u.affiliated !== false) return false;
      if (!q) return true;
      return (
        u.email.toLowerCase().includes(q) ||
        u.displayName.toLowerCase().includes(q) ||
        u.machineName.toLowerCase().includes(q) ||
        u.osLabel.toLowerCase().includes(q) ||
        u.orgUnitPath.toLowerCase().includes(q)
      );
    });
  }, [signedInUsers, search, affiliationFilter]);

  const selectedBrowsers = useMemo(
    () => filteredBrowsers.filter((b) => selectedKeys.has(b.key)),
    [filteredBrowsers, selectedKeys]
  );

  const focusedBrowser = useMemo(
    () => unifiedBrowsers.find((b) => b.key === focusedBrowserKey) ?? null,
    [unifiedBrowsers, focusedBrowserKey]
  );

  const toggleSelectBrowser = (key: string) => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const toggleSelectAllFiltered = () => {
    if (selectedBrowsers.length === filteredBrowsers.length && filteredBrowsers.length > 0) {
      setSelectedKeys(new Set());
    } else {
      setSelectedKeys(new Set(filteredBrowsers.map((b) => b.key)));
    }
  };

  const dispatchCommand = useCallback(
    async (
      targets: UnifiedBrowserEntry[],
      type: ChromeCommandType,
      payloadText = ''
    ) => {
      if (!user || targets.length === 0) return;
      setDispatchingCommand(true);
      setFeedback(null);
      try {
        const idToken = await user.getIdToken();
        const deviceIds = targets.map((t) => t.deviceId);
        const created = await sendChromeCommands(idToken, deviceIds, type, payloadText);
        setRemoteCommands((prev) => [...created.reverse(), ...prev].slice(0, 150));

        const auditActionMap: Record<ChromeCommandType, AuditAction> = {
          lock: 'Lock',
          unlock: 'Unlock',
          sync: 'Sync',
          message: 'Policy Update',
          launch_url: 'App Push',
        };
        const label =
          targets.length === 1
            ? targets[0].machineName
            : `${targets.length} Chrome browsers`;
        const summaryNotes =
          type === 'message'
            ? `Queued Chrome message: ${payloadText}`
            : type === 'launch_url'
            ? `Queued Chrome URL launch: ${payloadText}`
            : type === 'lock'
            ? `Queued Chrome lock directive for ${label}.`
            : type === 'unlock'
            ? `Queued Chrome unlock directive for ${label}.`
            : `Requested Chrome telemetry check-in for ${label}.`;

        await logChromeManagementAction(ownerId, actorEmail, {
          deviceId: targets.length === 1 ? targets[0].deviceId : '',
          deviceName: targets.length === 1 ? targets[0].machineName : 'Chrome Fleet',
          action: auditActionMap[type],
          targetLabel: label,
          notes: summaryNotes,
          status: 'Dispatched',
        });

        setFeedback({
          type: 'ok',
          text:
            type === 'lock'
              ? `Lock queued for ${label}.`
              : type === 'unlock'
              ? `Unlock queued for ${label}.`
              : type === 'message'
              ? `Message queued for ${label}.`
              : type === 'launch_url'
              ? `URL launch queued for ${label}.`
              : `Check-in requested for ${label}.`,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to send Chrome command.';
        setFeedback({ type: 'err', text: msg });
        throw err;
      } finally {
        setDispatchingCommand(false);
      }
    },
    [user, ownerId, actorEmail]
  );

  const openMessageFor = (targets: UnifiedBrowserEntry[]) => {
    if (targets.length === 0) return;
    setCommandTargets(targets);
    setShowMessageModal(true);
  };

  const openLaunchUrlFor = (targets: UnifiedBrowserEntry[]) => {
    if (targets.length === 0) return;
    setCommandTargets(targets);
    setShowLaunchUrlModal(true);
  };

  const handleDeleteRecord = async (firestoreId: string) => {
    await deleteChromeBrowserRecord(firestoreId);
    setFocusedBrowserKey(null);
    setFeedback({ type: 'ok', text: 'Removed Chrome browser record.' });
  };

  const gridColumnsClass =
    thumbSize === 'compact'
      ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5'
      : thumbSize === 'large'
      ? 'grid-cols-1 md:grid-cols-2'
      : 'grid-cols-1 sm:grid-cols-2 xl:grid-cols-3';

  const totalExtensions = useMemo(
    () => scopedEntries.reduce((acc, b) => acc + b.extensionCount, 0),
    [scopedEntries]
  );

  const lockedCount = useMemo(
    () => scopedEntries.filter((b) => lockStateByDeviceId.map.get(b.deviceId)).length,
    [scopedEntries, lockStateByDeviceId]
  );

  const targetSummaryLabel =
    commandTargets.length === 1
      ? commandTargets[0].machineName
      : `${commandTargets.length} selected items`;

  return (
    <div className="space-y-6">
      <input
        ref={fileInputRef}
        type="file"
        accept=".csv,text/csv"
        onChange={handleCsvUpload}
        className="hidden"
      />

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`px-4 py-2.5 rounded-lg border text-xs font-medium flex items-center justify-between gap-4 ${
            feedback.type === 'ok'
              ? 'bg-green-50 border-green-200 text-green-900'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
          role="status"
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-current opacity-70 hover:opacity-100 text-xs font-semibold shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* =================================================================== */}
      {/* MODE 1: MANAGED CHROME PROFILES (Default) & ALL REPORTED SESSIONS   */}
      {/* =================================================================== */}
      {mode === 'console' && (
        <>
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-slate-900">
                {fleetScope === 'managed-profiles'
                  ? 'Managed Chrome Profiles'
                  : 'All Reported Chrome Sessions'}
              </h1>
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 mt-1.5 tabular-nums">
                <span>
                  <strong className="font-semibold text-slate-900">{managedProfileCount}</strong>{' '}
                  managed profile{managedProfileCount === 1 ? '' : 's'}
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  <strong className="font-semibold text-slate-900">{uniqueSignedInCount}</strong>{' '}
                  signed-in user{uniqueSignedInCount === 1 ? '' : 's'}
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  <strong className="font-semibold text-slate-900">{totalExtensions}</strong>{' '}
                  extensions
                </span>
                {fleetScope === 'all' && lockedCount > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-red-700 font-semibold">{lockedCount} locked</span>
                  </>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {!googleAccessToken && (
                <GoogleSignInButton
                  label="Connect Google Admin"
                  loading={signingIn}
                  onClick={handleConnectDefault}
                />
              )}
              <button
                type="button"
                onClick={() => void handleSyncAll()}
                disabled={loading || syncingExtension}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${loading || syncingExtension ? 'animate-spin' : ''}`}
                />
                <span>{loading || syncingExtension ? 'Syncing...' : 'Sync Profiles'}</span>
              </button>
              {fleetScope === 'all' && (
                <>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Import CSV</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowManualModal(true)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-green-800 rounded-lg hover:bg-green-900 transition-colors whitespace-nowrap shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Browser</span>
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Inline Google Workspace Admin Status / Error Notice */}
          {(!googleAccessToken || profilesError || needsReauth) && (
            <div
              className={`p-4 border rounded-xl space-y-3 text-xs ${
                profilesError
                  ? 'bg-amber-50 border-amber-200 text-amber-950'
                  : 'bg-white border-slate-200 text-slate-700'
              }`}
              role={profilesError ? 'alert' : undefined}
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle
                    className={`w-4 h-4 mt-0.5 shrink-0 ${
                      profilesError ? 'text-amber-700' : 'text-slate-400'
                    }`}
                  />
                  <div className="space-y-0.5">
                    <p className="font-semibold text-slate-900">
                      {profilesError &&
                      /has not been used in project|is disabled|serviceusage/i.test(profilesError)
                        ? 'Chrome Management API is disabled on the default Firebase project'
                        : profilesError
                        ? 'Could not load Google Workspace Managed Profiles'
                        : needsReauth
                        ? 'Google Workspace session expired'
                        : 'Authorize Google Workspace to stream managed Chrome profiles'}
                    </p>
                    <p className="text-slate-600 leading-relaxed">
                      {profilesError &&
                      /has not been used in project|is disabled|serviceusage/i.test(profilesError)
                        ? 'Enable Chrome Management API in your connected Google Cloud project, or authorize with a Web OAuth Client ID from a project where Chrome Management API is enabled below.'
                        : profilesError
                        ? profilesError
                        : 'Sign in with a Google Workspace Admin account holding the Chrome Management read-only scope. BYOD browsers stay hidden by default.'}
                    </p>
                  </div>
                </div>
                <div className="shrink-0">
                  <GoogleSignInButton
                    label={profilesError || needsReauth ? 'Reconnect Google Admin' : 'Connect Google Admin'}
                    loading={signingIn}
                    onClick={handleConnectDefault}
                  />
                </div>
              </div>

              {profilesError &&
                /has not been used in project|is disabled|serviceusage/i.test(profilesError) && (
                  <form
                    onSubmit={handleConnectWithCustomClientId}
                    className="pt-3 border-t border-amber-200/80 flex flex-col sm:flex-row items-stretch sm:items-end gap-2.5"
                  >
                    <div className="flex-1">
                      <label
                        htmlFor="pwx-inline-oauth-client-id"
                        className="block text-xs font-medium text-amber-950 mb-1"
                      >
                        Your Google Cloud Web OAuth Client ID
                      </label>
                      <input
                        id="pwx-inline-oauth-client-id"
                        type="text"
                        placeholder="1234567890-abcdefg.apps.googleusercontent.com"
                        value={customClientId}
                        onChange={(e) => setCustomClientId(e.target.value)}
                        className="w-full px-3 py-2 text-xs font-mono bg-white border border-amber-300 rounded-lg text-slate-900"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={authorizingCustom || !customClientId.trim()}
                      className="px-4 py-2 text-xs font-semibold text-white bg-green-800 rounded-lg hover:bg-green-900 disabled:opacity-60 whitespace-nowrap shrink-0"
                    >
                      {authorizingCustom ? 'Authorizing...' : 'Authorize Client ID'}
                    </button>
                  </form>
                )}

              {profilesError &&
                /has not been used in project|is disabled|serviceusage/i.test(profilesError) &&
                customAuthError && (
                  <p className="text-xs font-medium text-red-700" role="alert">
                    {customAuthError}
                  </p>
                )}
            </div>
          )}

          {/* Scope & Action Toolbar */}
          <div className="bg-white border border-slate-200 rounded-xl p-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <div
                className="inline-flex items-center p-0.5 bg-slate-100 rounded-lg"
                role="group"
                aria-label="Fleet scope"
              >
                <button
                  type="button"
                  onClick={() => {
                    setFleetScope('managed-profiles');
                    setSelectedKeys(new Set());
                    setSelectedSource('ALL');
                  }}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    fleetScope === 'managed-profiles'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Managed Profiles ({managedProfileCount})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFleetScope('all');
                    setSelectedKeys(new Set());
                  }}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    fleetScope === 'all'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  All Reported ({unifiedBrowsers.length})
                </button>
              </div>

              {fleetScope === 'all' && (
                <>
                  <div className="h-5 w-px bg-slate-200 hidden sm:block" aria-hidden="true" />
                  <button
                    type="button"
                    onClick={toggleSelectAllFiltered}
                    disabled={filteredBrowsers.length === 0}
                    className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    {selectedBrowsers.length > 0 && selectedBrowsers.length === filteredBrowsers.length
                      ? 'Clear Selection'
                      : 'Select All'}
                  </button>

                  <span className="text-xs text-slate-500 tabular-nums px-1 whitespace-nowrap">
                    {selectedBrowsers.length} selected
                  </span>

                  <button
                    type="button"
                    disabled={selectedBrowsers.length === 0 || dispatchingCommand}
                    onClick={() => void dispatchCommand(selectedBrowsers.filter((b) => !b.isManagedProfile), 'lock')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-red-800 bg-red-50 border border-red-200 rounded-lg hover:bg-red-100 disabled:opacity-45 whitespace-nowrap shrink-0"
                  >
                    <Lock className="w-3.5 h-3.5" />
                    <span>Lock</span>
                  </button>

                  <button
                    type="button"
                    disabled={selectedBrowsers.length === 0 || dispatchingCommand}
                    onClick={() => void dispatchCommand(selectedBrowsers.filter((b) => !b.isManagedProfile), 'unlock')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-45 whitespace-nowrap shrink-0"
                  >
                    <Unlock className="w-3.5 h-3.5" />
                    <span>Unlock</span>
                  </button>

                  <button
                    type="button"
                    disabled={selectedBrowsers.length === 0 || dispatchingCommand}
                    onClick={() => openMessageFor(selectedBrowsers.filter((b) => !b.isManagedProfile))}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-45 whitespace-nowrap shrink-0"
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    <span>Message</span>
                  </button>

                  <button
                    type="button"
                    disabled={selectedBrowsers.length === 0 || dispatchingCommand}
                    onClick={() => openLaunchUrlFor(selectedBrowsers.filter((b) => !b.isManagedProfile))}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-45 whitespace-nowrap shrink-0"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Launch URL</span>
                  </button>

                  <button
                    type="button"
                    disabled={selectedBrowsers.length === 0 || dispatchingCommand}
                    onClick={() => void dispatchCommand(selectedBrowsers.filter((b) => !b.isManagedProfile), 'sync')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-45 whitespace-nowrap shrink-0"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Check-in</span>
                  </button>
                </>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {displayMode === 'grid' && (
                <div className="inline-flex items-center p-0.5 bg-slate-100 rounded-lg" role="group" aria-label="Thumbnail size">
                  {(['compact', 'standard', 'large'] as const).map((sz) => (
                    <button
                      key={sz}
                      type="button"
                      onClick={() => setThumbSize(sz)}
                      className={`px-2.5 py-1 text-xs font-medium rounded-md capitalize transition-colors whitespace-nowrap shrink-0 ${
                        thumbSize === sz
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {sz}
                    </button>
                  ))}
                </div>
              )}

              <div className="inline-flex items-center p-0.5 bg-slate-100 rounded-lg" role="group" aria-label="View layout">
                <button
                  type="button"
                  onClick={() => setDisplayMode('grid')}
                  aria-label="Thumbnail grid view"
                  className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    displayMode === 'grid'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <LayoutGrid className="w-3.5 h-3.5" />
                  <span>Thumbnails</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDisplayMode('list')}
                  aria-label="List table view"
                  className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    displayMode === 'list'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <List className="w-3.5 h-3.5" />
                  <span>List</span>
                </button>
              </div>
            </div>
          </div>

          {/* Search & Groups Layout */}
          <div className="flex flex-col xl:flex-row gap-6 items-start">
            {/* Groups / Org Units Filter Column */}
            <div className="w-full xl:w-52 shrink-0 space-y-5">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Filter users or devices..."
                  aria-label="Search Chrome fleet"
                  className="w-full pl-9 pr-3 py-2 text-xs bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-green-800/20 focus:border-green-800"
                />
              </div>

              <div className="space-y-1">
                <p className="px-2 text-xs font-semibold text-slate-500">Org Units / Groups</p>
                <button
                  type="button"
                  onClick={() => setSelectedOu('ALL')}
                  className={`w-full flex items-center justify-between px-2.5 py-1.5 text-xs font-medium rounded-lg transition-colors ${
                    selectedOu === 'ALL'
                      ? 'bg-slate-200/75 text-slate-900'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <span>All Groups</span>
                  <span className="font-mono tabular-nums text-slate-500">
                    {scopedEntries.length}
                  </span>
                </button>
                {orgUnits.map(([ou, count]) => (
                  <button
                    key={ou}
                    type="button"
                    onClick={() => setSelectedOu(ou)}
                    className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 text-xs font-medium rounded-lg transition-colors ${
                      selectedOu === ou
                        ? 'bg-slate-200/75 text-slate-900'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                    }`}
                  >
                    <span className="font-mono truncate">{ou}</span>
                    <span className="font-mono tabular-nums text-slate-500 shrink-0">{count}</span>
                  </button>
                ))}
              </div>

              <div className="space-y-2 pt-2 border-t border-slate-200">
                {fleetScope === 'all' && (
                  <>
                    <label htmlFor="pwx-source-filter" className="block px-2 text-xs font-semibold text-slate-500">
                      Source
                    </label>
                    <select
                      id="pwx-source-filter"
                      value={selectedSource}
                      onChange={(e) => setSelectedSource(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-800"
                    >
                      <option value="ALL">All Sources</option>
                      <option value="Managed Profile">Managed Profile</option>
                      <option value="Chrome Extension">Chrome Extension</option>
                      <option value="Live Google Admin">Live Google Admin</option>
                      <option value="Google Admin CSV">Google Admin CSV</option>
                      <option value="Manual Entry">Manual Entry</option>
                    </select>
                  </>
                )}

                <label className="flex items-center gap-2 px-2 pt-1 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={onlySignedIn}
                    onChange={(e) => setOnlySignedIn(e.target.checked)}
                    className="rounded border-slate-300 text-green-800 focus:ring-green-800"
                  />
                  <span>With email address</span>
                </label>

                {fleetScope === 'all' && (
                  <label className="flex items-center gap-2 px-2 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={onlyLocked}
                      onChange={(e) => setOnlyLocked(e.target.checked)}
                      className="rounded border-slate-300 text-green-800 focus:ring-green-800"
                    />
                    <span>Locked only</span>
                  </label>
                )}
              </div>
            </div>

            {/* Thumbnail Grid or List Viewport */}
            <div className="flex-1 min-w-0 w-full">
              {loading ? (
                <div className={`grid ${gridColumnsClass} gap-4`}>
                  {[1, 2, 3, 4, 5, 6].map((idx) => (
                    <div
                      key={idx}
                      className="bg-white border border-slate-200 rounded-xl overflow-hidden animate-pulse"
                    >
                      <div className="h-9 bg-slate-100 border-b border-slate-200" />
                      <div className="h-40 bg-slate-200/70" />
                      <div className="h-8 bg-white" />
                    </div>
                  ))}
                </div>
              ) : filteredBrowsers.length === 0 ? (
                <div className="bg-white border border-slate-200 rounded-xl py-16 px-6 text-center space-y-4">
                  <Users className="w-7 h-7 text-slate-400 mx-auto" />
                  <div className="space-y-1.5">
                    <h2 className="text-base font-semibold text-slate-900">
                      {scopedEntries.length === 0
                        ? fleetScope === 'managed-profiles'
                          ? googleAccessToken
                            ? 'No Google Workspace managed profiles returned'
                            : 'Connect Google Workspace to view managed profiles'
                          : 'No Chrome sessions connected yet'
                        : 'No entries match your current filters'}
                    </h2>
                    <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
                      {fleetScope === 'managed-profiles'
                        ? googleAccessToken
                          ? 'Make sure the Chrome Management API is enabled in your Google Cloud project and users have signed in to a managed Google Workspace Chrome profile.'
                          : 'BYOD browsers are hidden by default. Connect your Google Workspace Admin account to list every managed Chrome profile reporting policies, OS, and activity.'
                        : 'Switch to Managed Profiles to focus strictly on Workspace accounts, or deploy the extension to report browser sessions.'}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                    {!googleAccessToken ? (
                      <GoogleSignInButton
                        label="Connect Google Admin"
                        loading={signingIn}
                        onClick={handleConnectDefault}
                      />
                    ) : (
                      <button
                        type="button"
                        onClick={() => void handleSyncAll()}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-green-800 rounded-lg hover:bg-green-900"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>Sync Profiles Now</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onNavigateMode('extension')}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
                    >
                      <Puzzle className="w-3.5 h-3.5" />
                      <span>Extension &amp; API Setup</span>
                    </button>
                  </div>
                </div>
              ) : displayMode === 'grid' ? (
                <div className={`grid ${gridColumnsClass} gap-4`}>
                  {filteredBrowsers.map((browser) => {
                    const isSelected = selectedKeys.has(browser.key);
                    const isLocked = Boolean(lockStateByDeviceId.map.get(browser.deviceId));
                    const primaryUser = browser.signedInEmails[0] || '';
                    const lastNote = lockStateByDeviceId.noteMap.get(browser.deviceId);
                    const viewportHeight =
                      thumbSize === 'compact'
                        ? 'min-h-[132px]'
                        : thumbSize === 'large'
                        ? 'min-h-[220px]'
                        : 'min-h-[168px]';

                    return (
                      <article
                        key={browser.key}
                        className={`bg-white border rounded-xl overflow-hidden transition-colors flex flex-col ${
                          isSelected
                            ? 'border-green-800 ring-1 ring-green-800/30'
                            : 'border-slate-200 hover:border-slate-300'
                        }`}
                      >
                        {/* Profile / Browser Card Header */}
                        <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
                          {browser.isManagedProfile ? (
                            <span className="text-xs font-semibold text-slate-900 truncate">
                              {browser.machineName}
                            </span>
                          ) : (
                            <label className="flex items-center gap-2 min-w-0 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={isSelected}
                                onChange={() => toggleSelectBrowser(browser.key)}
                                aria-label={`Select ${browser.machineName}`}
                                className="rounded border-slate-300 text-green-800 focus:ring-green-800 shrink-0"
                              />
                              <span className="text-xs font-semibold text-slate-900 truncate">
                                {browser.machineName}
                              </span>
                            </label>
                          )}
                          <span className="font-mono text-xs text-slate-500 tabular-nums shrink-0">
                            {browser.chromeVersion !== '—' ? `v${browser.chromeVersion}` : 'Profile'}
                          </span>
                        </div>

                        {/* Clickable Thumbnail Viewport */}
                        <button
                          type="button"
                          onClick={() => setFocusedBrowserKey(browser.key)}
                          className={`w-full text-left flex-1 ${viewportHeight} bg-slate-900 text-white p-4 flex flex-col justify-between transition-opacity hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-green-500`}
                        >
                          <div className="flex items-center justify-between gap-2 text-xs text-slate-400">
                            <span className="truncate">{browser.osLabel}</span>
                            <span
                              className={
                                browser.isManagedProfile
                                  ? 'text-green-300 shrink-0'
                                  : isLocked
                                  ? 'text-red-300 font-semibold shrink-0'
                                  : 'text-green-300 shrink-0'
                              }
                            >
                              {browser.isManagedProfile
                                ? browser.affiliationLabel || 'Managed Profile'
                                : isLocked
                                ? 'Locked'
                                : 'Active'}
                            </span>
                          </div>

                          {!browser.isManagedProfile && isLocked ? (
                            <div className="py-3 flex flex-col items-center justify-center text-center gap-1.5">
                              <Lock className="w-6 h-6 text-red-300" />
                              <span className="text-xs font-semibold text-red-100">
                                Browser Locked
                              </span>
                            </div>
                          ) : primaryUser ? (
                            <div className="py-2 flex items-center gap-3 min-w-0">
                              <div className="w-10 h-10 rounded-lg bg-green-900/80 border border-green-500/40 flex items-center justify-center text-xs font-bold text-green-100 shrink-0">
                                {getInitials(primaryUser)}
                              </div>
                              <div className="min-w-0">
                                <p className="text-xs font-semibold text-white truncate">
                                  {primaryUser}
                                </p>
                                {browser.isManagedProfile && browser.identityProvider && (
                                  <p className="text-xs text-slate-400 truncate mt-0.5 font-mono">
                                    {browser.identityProvider}
                                  </p>
                                )}
                                {!browser.isManagedProfile && browser.signedInEmails.length > 1 && (
                                  <p className="text-xs text-slate-400 truncate mt-0.5">
                                    +{browser.signedInEmails.length - 1} more account
                                    {browser.signedInEmails.length - 1 === 1 ? '' : 's'}
                                  </p>
                                )}
                                {!browser.isManagedProfile && lastNote && (
                                  <p className="text-xs text-green-300/90 truncate mt-0.5">
                                    {lastNote}
                                  </p>
                                )}
                              </div>
                            </div>
                          ) : (
                            <div className="py-2 text-xs text-slate-400">
                              {browser.isManagedProfile
                                ? 'Managed profile without reported email'
                                : 'No signed-in Google account reported'}
                            </div>
                          )}

                          <div className="flex items-center justify-between gap-2 text-xs font-mono text-slate-400 tabular-nums">
                            <span>{browser.extensionCount} ext · {browser.policyCount} pol</span>
                            <span className="truncate">{browser.lastActivity}</span>
                          </div>
                        </button>

                        {/* Quiet Metadata Footer */}
                        <div className="px-3 py-2 bg-white border-t border-slate-100 flex items-center justify-between gap-2 text-xs text-slate-500">
                          <span className="truncate">
                            {browser.sourceLabel}{' '}
                            {!browser.isManagedProfile && (
                              <>
                                · <span className="font-mono">{browser.orgUnitPath}</span>
                              </>
                            )}
                          </span>
                          <button
                            type="button"
                            onClick={() => setFocusedBrowserKey(browser.key)}
                            className="font-semibold text-green-800 hover:text-green-950 whitespace-nowrap shrink-0"
                          >
                            {browser.isManagedProfile ? 'Inspect' : 'Focus'}
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              ) : (
                <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-500">
                          {fleetScope === 'all' && (
                            <th className="py-2.5 px-3 w-10">
                              <input
                                type="checkbox"
                                checked={
                                  filteredBrowsers.length > 0 &&
                                  selectedBrowsers.length === filteredBrowsers.length
                                }
                                onChange={toggleSelectAllFiltered}
                                aria-label="Select all entries"
                                className="rounded border-slate-300 text-green-800 focus:ring-green-800"
                              />
                            </th>
                          )}
                          <th className="py-2.5 px-3 whitespace-nowrap">
                            {fleetScope === 'managed-profiles' ? 'Profile / ID' : 'Entry / ID'}
                          </th>
                          <th className="py-2.5 px-3 whitespace-nowrap">
                            {fleetScope === 'managed-profiles' ? 'Workspace Email' : 'Signed-In Users'}
                          </th>
                          <th className="py-2.5 px-3 whitespace-nowrap">OS &amp; Chrome</th>
                          <th className="py-2.5 px-3 whitespace-nowrap">Source</th>
                          <th className="py-2.5 px-3 whitespace-nowrap">
                            {fleetScope === 'managed-profiles' ? 'Affiliation' : 'State'}
                          </th>
                          <th className="py-2.5 px-4 text-right whitespace-nowrap">Last Activity</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-xs">
                        {filteredBrowsers.map((browser) => {
                          const isSelected = selectedKeys.has(browser.key);
                          const isLocked = Boolean(lockStateByDeviceId.map.get(browser.deviceId));
                          return (
                            <tr
                              key={browser.key}
                              className={`h-11 transition-colors ${
                                isSelected ? 'bg-green-50/60' : 'hover:bg-slate-50'
                              }`}
                            >
                              {fleetScope === 'all' && (
                                <td className="py-2 px-3">
                                  {!browser.isManagedProfile && (
                                    <input
                                      type="checkbox"
                                      checked={isSelected}
                                      onChange={() => toggleSelectBrowser(browser.key)}
                                      aria-label={`Select ${browser.machineName}`}
                                      className="rounded border-slate-300 text-green-800 focus:ring-green-800"
                                    />
                                  )}
                                </td>
                              )}
                              <td className="py-2 px-3">
                                <button
                                  type="button"
                                  onClick={() => setFocusedBrowserKey(browser.key)}
                                  className="text-left group"
                                >
                                  <div className="font-semibold text-slate-900 group-hover:text-green-800">
                                    {browser.machineName}
                                  </div>
                                  <div className="font-mono text-slate-500">
                                    {browser.deviceId.slice(0, 18)}
                                  </div>
                                </button>
                              </td>
                              <td className="py-2 px-3 max-w-xs truncate text-slate-800">
                                {browser.signedInEmails.length > 0
                                  ? browser.signedInEmails.join(' · ')
                                  : 'No email reported'}
                              </td>
                              <td className="py-2 px-3 whitespace-nowrap text-slate-700">
                                {browser.osLabel}{' '}
                                <span className="text-slate-300" aria-hidden="true">·</span>{' '}
                                <span className="font-mono tabular-nums">{browser.chromeVersion}</span>
                              </td>
                              <td className="py-2 px-3 whitespace-nowrap text-slate-600">
                                {!browser.isManagedProfile && (
                                  <>
                                    <span className="font-mono">{browser.orgUnitPath}</span>{' '}
                                    <span className="text-slate-300" aria-hidden="true">·</span>{' '}
                                  </>
                                )}
                                {browser.sourceLabel}
                              </td>
                              <td className="py-2 px-3 whitespace-nowrap font-semibold">
                                {browser.isManagedProfile ? (
                                  <span className="text-green-800">
                                    {browser.affiliationLabel || 'Managed Profile'}
                                  </span>
                                ) : (
                                  <span className={isLocked ? 'text-red-700' : 'text-green-800'}>
                                    {isLocked ? 'Locked' : 'Active'}
                                  </span>
                                )}
                              </td>
                              <td className="py-2 px-4 text-right font-mono text-slate-500 tabular-nums whitespace-nowrap">
                                {browser.lastActivity}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          </div>
        </>
      )}

      {/* =================================================================== */}
      {/* MODE 2: LOGGED-IN USERS & MANAGED PROFILES                          */}
      {/* =================================================================== */}
      {mode === 'users' && (
        <>
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-slate-900">
                Logged-In Users &amp; Managed Profiles
              </h1>
              <p className="text-sm text-slate-500 mt-1">
                Directory of every signed-in Google Workspace account and Chrome profile reporting from the extension or Google Admin API.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {!googleAccessToken && (
                <GoogleSignInButton
                  label="Connect Google Admin"
                  loading={signingIn}
                  onClick={handleConnectDefault}
                />
              )}
              <button
                type="button"
                onClick={() => void handleSyncAll()}
                disabled={loading || syncingExtension}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${loading || syncingExtension ? 'animate-spin' : ''}`}
                />
                <span>{loading || syncingExtension ? 'Syncing...' : 'Refresh Users'}</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigateMode('console')}
                className="px-3.5 py-2 text-xs font-semibold text-white bg-green-800 rounded-lg hover:bg-green-900 whitespace-nowrap"
              >
                Open Managed Profiles
              </button>
            </div>
          </div>

          {(!googleAccessToken || profilesError || needsReauth) && (
            <div
              className={`p-3.5 border rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs ${
                profilesError
                  ? 'bg-amber-50 border-amber-200 text-amber-950'
                  : 'bg-white border-slate-200 text-slate-700'
              }`}
              role={profilesError ? 'alert' : undefined}
            >
              <div className="flex items-start gap-2.5">
                <AlertTriangle
                  className={`w-4 h-4 mt-0.5 shrink-0 ${
                    profilesError ? 'text-amber-700' : 'text-slate-400'
                  }`}
                />
                <span>
                  {profilesError ||
                    (needsReauth
                      ? 'Your Google Workspace session expired. Reconnect above to load managed profiles.'
                      : 'Connect Google Workspace Admin to stream live managed Chrome profile accounts.')}
                </span>
              </div>
              <GoogleSignInButton
                label="Connect Google Admin"
                loading={signingIn}
                onClick={handleConnectDefault}
              />
            </div>
          )}

          <div className="bg-white border border-slate-200 rounded-xl grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
            <div className="p-5">
              <p className="text-xs font-medium text-slate-500">Unique Users</p>
              <p className="text-2xl font-bold text-slate-900 mt-1.5 tabular-nums">
                {uniqueSignedInCount}
              </p>
            </div>
            <div className="p-5">
              <p className="text-xs font-medium text-slate-500">Managed Profiles</p>
              <p className="text-2xl font-bold text-slate-900 mt-1.5 tabular-nums">
                {liveProfiles.length}
              </p>
            </div>
            <div className="p-5">
              <p className="text-xs font-medium text-slate-500">Active Sessions</p>
              <p className="text-2xl font-bold text-slate-900 mt-1.5 tabular-nums">
                {signedInUsers.length}
              </p>
            </div>
            <div className="p-5">
              <p className="text-xs font-medium text-slate-500">Multi-Browser Users</p>
              <p className="text-2xl font-bold text-slate-900 mt-1.5 tabular-nums">
                {multiDeviceUserCount}
              </p>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search user email, display name, machine, or OU..."
                className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-green-800/20 focus:border-green-800"
              />
            </div>

            <div className="inline-flex items-center p-1 bg-slate-100 rounded-lg">
              {(['all', 'affiliated', 'unaffiliated'] as const).map((aff) => (
                <button
                  key={aff}
                  type="button"
                  onClick={() => setAffiliationFilter(aff)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md capitalize transition-colors whitespace-nowrap shrink-0 ${
                    affiliationFilter === aff
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {aff}
                </button>
              ))}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            {filteredUsers.length === 0 ? (
              <div className="py-16 px-6 text-center space-y-2">
                <UserCheck className="w-6 h-6 text-slate-400 mx-auto" />
                <p className="text-sm font-semibold text-slate-900">
                  {signedInUsers.length === 0
                    ? 'No signed-in Chrome users or profiles reported yet'
                    : 'No users match your current filter'}
                </p>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  Connect Google Workspace Admin or deploy the Chrome Extension to populate managed user profiles automatically.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-500">
                      <th className="py-2.5 px-4 whitespace-nowrap">User / Profile</th>
                      <th className="py-2.5 px-4 whitespace-nowrap">Source &amp; Affiliation</th>
                      <th className="py-2.5 px-4 whitespace-nowrap">Browser / OS</th>
                      <th className="py-2.5 px-4 whitespace-nowrap">Chrome</th>
                      <th className="py-2.5 px-4 text-right whitespace-nowrap">Last Activity</th>
                      <th className="py-2.5 px-4 text-right whitespace-nowrap">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {filteredUsers.map((u) => {
                      const matchingBrowser = unifiedBrowsers.find((b) => b.deviceId === u.deviceId);
                      return (
                        <tr key={u.key} className="h-12 hover:bg-slate-50">
                          <td className="py-2.5 px-4">
                            <div className="flex items-center gap-2.5">
                              <div className="w-7 h-7 rounded-md bg-slate-100 border border-slate-200 flex items-center justify-center font-semibold text-slate-700 shrink-0">
                                {getInitials(u.email)}
                              </div>
                              <div>
                                <div className="font-semibold text-slate-900">{u.email}</div>
                                <div className="text-slate-500">{u.displayName}</div>
                              </div>
                            </div>
                          </td>
                          <td className="py-2.5 px-4 whitespace-nowrap">
                            <span
                              className={
                                matchingBrowser?.isManagedProfile || u.affiliated
                                  ? 'text-green-800 font-semibold'
                                  : 'text-slate-700'
                              }
                            >
                              {u.source}
                            </span>
                            {u.affiliated !== null &&
                              u.source !== 'Affiliated' &&
                              u.source !== 'Unaffiliated' &&
                              u.source !== 'Managed Profile' && (
                                <>
                                  <span className="text-slate-300 mx-1.5" aria-hidden="true">·</span>
                                  <span
                                    className={
                                      u.affiliated ? 'text-green-800 font-semibold' : 'text-slate-500'
                                    }
                                  >
                                    {u.affiliated ? 'Affiliated' : 'Unaffiliated'}
                                  </span>
                                </>
                              )}
                          </td>
                          <td className="py-2.5 px-4">
                            <div className="font-medium text-slate-900">{u.machineName}</div>
                            <div className="text-slate-500">{u.osLabel}</div>
                          </td>
                          <td className="py-2.5 px-4 font-mono text-slate-600 tabular-nums whitespace-nowrap">
                            {u.browserVersion}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono text-slate-500 tabular-nums whitespace-nowrap">
                            {u.lastActivity}
                          </td>
                          <td className="py-2.5 px-4 text-right whitespace-nowrap">
                            {matchingBrowser ? (
                              <div className="inline-flex items-center gap-2">
                                {!matchingBrowser.isManagedProfile && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => openMessageFor([matchingBrowser])}
                                      className="font-semibold text-slate-700 hover:text-slate-900"
                                    >
                                      Message
                                    </button>
                                    <span className="text-slate-300" aria-hidden="true">·</span>
                                  </>
                                )}
                                <button
                                  type="button"
                                  onClick={() => {
                                    setFocusedBrowserKey(matchingBrowser.key);
                                  }}
                                  className="font-semibold text-green-800 hover:text-green-950"
                                >
                                  Inspect
                                </button>
                              </div>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {/* =================================================================== */}
      {/* MODE 3: GOOGLE WORKSPACE CHROME EXTENSION & ADMIN API CONFIG        */}
      {/* =================================================================== */}
      {mode === 'extension' && (
        <>
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-slate-900">
                Google Workspace Chrome Extension
              </h1>
              <p className="text-sm text-slate-500 mt-1">
                Force-install the PWX Global Fleet Agent across your Google Workspace OUs with zero Chrome Web Store fees, or connect the Google Admin API directly.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {extensionSetup && (
                <>
                  <a
                    href={extensionSetup.zipDownloadUrl}
                    download="pwx-global-fleet-agent.zip"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-green-800 rounded-lg hover:bg-green-900 whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download .zip (Unpacked)</span>
                  </a>
                  <a
                    href={extensionSetup.hostingPackDownloadUrl}
                    download="pwx-global-fleet-agent-hosting.zip"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Hosting Pack (.crx + xml)</span>
                  </a>
                </>
              )}
            </div>
          </div>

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

          {/* Extension Distribution Card */}
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            <div className="space-y-1">
              <h2 className="text-sm font-bold text-slate-900">
                Agent Extension v1.0.3 — Google Admin Force-Install
              </h2>
              <p className="text-xs text-slate-600 leading-relaxed max-w-3xl">
                Reports machine OS, Chrome build, installed extension count, and signed-in Google Workspace profile emails every 5 minutes, and polls queued remote commands (Lock, Unlock, Send Message, Launch URL, Check-in) using Manifest V3 permissions (<span className="font-mono">identity</span>, <span className="font-mono">identity.email</span>, <span className="font-mono">alarms</span>, <span className="font-mono">storage</span>, <span className="font-mono">management</span>, <span className="font-mono">tabs</span>, <span className="font-mono">notifications</span>).
              </p>
            </div>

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
                Use workers.dev URL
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

            {extensionSetup && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-2 border-t border-slate-200 text-xs">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-700">Extension ID</span>
                    <button
                      type="button"
                      onClick={() => void handleCopy('extId', extensionSetup.extensionId)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 font-semibold text-slate-700 bg-slate-100 rounded-md hover:bg-slate-200"
                    >
                      {copiedField === 'extId' ? (
                        <>
                          <Check className="w-3 h-3 text-green-800" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" />
                          <span>Copy</span>
                        </>
                      )}
                    </button>
                  </div>
                  <p className="font-mono text-slate-900 break-all bg-slate-50 px-3 py-2 rounded-lg">
                    {extensionSetup.extensionId}
                  </p>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-700">Custom Update URL</span>
                    <div className="flex items-center gap-1.5">
                      {/^https?:\/\//i.test(extensionSetup.customUpdateUrl) && (
                        <a
                          href={extensionSetup.customUpdateUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-1 font-semibold text-green-800 bg-green-50 border border-green-200 rounded-md hover:bg-green-100"
                        >
                          <ExternalLink className="w-3 h-3" />
                          <span>Open XML</span>
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleCopy('updateUrl', extensionSetup.customUpdateUrl)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 font-semibold text-slate-700 bg-slate-100 rounded-md hover:bg-slate-200"
                      >
                        {copiedField === 'updateUrl' ? (
                          <>
                            <Check className="w-3 h-3 text-green-800" />
                            <span>Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" />
                            <span>Copy</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                  <p className="font-mono text-slate-900 break-all bg-slate-50 px-3 py-2 rounded-lg">
                    {extensionSetup.customUpdateUrl}
                  </p>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-3 border-t border-slate-200 text-xs text-slate-600 leading-relaxed">
              <div>
                <h3 className="font-semibold text-slate-900 mb-1.5">
                  01. Force-Install via Google Workspace Admin
                </h3>
                <p>
                  Open <span className="font-mono">admin.google.com</span> → Devices → Chrome → Apps &amp; extensions → Users &amp; browsers. Target a user OU (so live user profiles report accurately), click Add Chrome app or extension by ID, select <span className="font-semibold text-slate-900">From a custom URL</span>, paste the Extension ID and Custom Update URL above, and set policy to <span className="font-semibold text-slate-900">Force install</span>.
                </p>
              </div>
              <div>
                <h3 className="font-semibold text-slate-900 mb-1.5">
                  02. Quick Local Test in Chrome
                </h3>
                <p>
                  Click <span className="font-semibold text-slate-900">Download .zip (Unpacked)</span> above, extract the folder, open <span className="font-mono">chrome://extensions</span>, turn on Developer mode, and choose Load unpacked. Your signed-in browser checks in to the Live Console immediately.
                </p>
              </div>
            </div>
          </div>

          {/* Direct Google Workspace Admin API Integration */}
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="space-y-1">
              <h2 className="text-sm font-bold text-slate-900">
                Direct Google Workspace Admin API Connection
              </h2>
              <p className="text-xs text-slate-600 max-w-3xl">
                Pull all enrolled Chrome browsers and Chrome Management User Profiles directly from Google Workspace using read-only OAuth scopes. Tokens stay in memory only.
              </p>
            </div>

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
                  <span>Sync Admin API</span>
                </button>
              )}
              {needsReauth && (
                <span className="text-xs text-amber-800 font-medium">
                  Session expired — reconnect above.
                </span>
              )}
              {liveBrowsers.length > 0 || liveProfiles.length > 0 ? (
                <span className="text-xs text-green-800 font-medium tabular-nums">
                  Loaded {liveBrowsers.length} browsers · {liveProfiles.length} managed profiles
                </span>
              ) : null}
            </div>

            <form
              onSubmit={handleConnectWithCustomClientId}
              className="flex flex-col sm:flex-row items-stretch sm:items-end gap-3 pt-3 border-t border-slate-200"
            >
              <div className="flex-1">
                <label
                  htmlFor="pwx-oauth-client-id"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Custom Google Web OAuth Client ID (optional)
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

          {/* Extension Command Queue Feed */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-4">
              <h2 className="text-sm font-bold text-slate-900">Extension Command Queue</h2>
              <span className="text-xs font-mono text-slate-500 tabular-nums">
                {remoteCommands.length} recent
              </span>
            </div>
            {remoteCommands.length === 0 ? (
              <div className="py-10 px-6 text-center text-xs text-slate-500">
                Commands dispatched from the Live Chrome Console appear here until picked up by each browser&apos;s extension heartbeat.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/70 font-semibold text-slate-500">
                      <th className="py-2.5 px-4 whitespace-nowrap">Command</th>
                      <th className="py-2.5 px-4 whitespace-nowrap">Target Device ID</th>
                      <th className="py-2.5 px-4 whitespace-nowrap">Payload</th>
                      <th className="py-2.5 px-4 whitespace-nowrap">Status</th>
                      <th className="py-2.5 px-4 text-right whitespace-nowrap">Created</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {remoteCommands.slice(0, 20).map((cmd) => (
                      <tr key={cmd.id} className="h-10 hover:bg-slate-50">
                        <td className="py-2 px-4 font-semibold text-slate-900 capitalize whitespace-nowrap">
                          {cmd.type.replace('_', ' ')}
                        </td>
                        <td className="py-2 px-4 font-mono text-slate-600 whitespace-nowrap">
                          {cmd.deviceId}
                        </td>
                        <td className="py-2 px-4 text-slate-700 max-w-xs truncate">
                          {cmd.payloadText || '—'}
                        </td>
                        <td className="py-2 px-4 whitespace-nowrap font-semibold">
                          <span className={cmd.status === 'delivered' ? 'text-green-800' : 'text-amber-700'}>
                            {cmd.status === 'delivered' ? 'Delivered' : 'Queued'}
                          </span>
                        </td>
                        <td className="py-2 px-4 text-right font-mono text-slate-500 tabular-nums whitespace-nowrap">
                          {formatIsoDate(cmd.createdAtIso)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {/* Modals */}
      <ChromeBrowserFocusModal
        browser={focusedBrowser}
        locked={Boolean(focusedBrowser && lockStateByDeviceId.map.get(focusedBrowser.deviceId))}
        lastActionNote={
          focusedBrowser ? lockStateByDeviceId.noteMap.get(focusedBrowser.deviceId) : undefined
        }
        remoteCommands={remoteCommands}
        auditCommands={auditCommands}
        busy={dispatchingCommand}
        onClose={() => setFocusedBrowserKey(null)}
        onLockToggle={(b, shouldLock) => void dispatchCommand([b], shouldLock ? 'lock' : 'unlock')}
        onOpenMessage={(b) => openMessageFor([b])}
        onOpenLaunchUrl={(b) => openLaunchUrlFor([b])}
        onSync={(b) => void dispatchCommand([b], 'sync')}
        onSaveSnapshot={(b) =>
          downloadSnapshotPng(b, Boolean(lockStateByDeviceId.map.get(b.deviceId)))
        }
        onDeleteRecord={(id) => void handleDeleteRecord(id)}
      />

      <SendMessageModal
        open={showMessageModal}
        targetCount={commandTargets.length}
        targetLabel={targetSummaryLabel}
        sending={dispatchingCommand}
        onClose={() => setShowMessageModal(false)}
        onSubmit={async (msg) => {
          await dispatchCommand(commandTargets, 'message', msg);
        }}
      />

      <LaunchUrlModal
        open={showLaunchUrlModal}
        targetCount={commandTargets.length}
        targetLabel={targetSummaryLabel}
        sending={dispatchingCommand}
        onClose={() => setShowLaunchUrlModal(false)}
        onSubmit={async (url) => {
          await dispatchCommand(commandTargets, 'launch_url', url);
        }}
      />

      <AddManualBrowserModal
        open={showManualModal}
        submitting={submittingManual}
        onClose={() => setShowManualModal(false)}
        onSubmit={handleCreateManual}
      />
    </div>
  );
}
