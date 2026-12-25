import React, { useCallback, useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  AlertTriangle,
  Check,
  Code2,
  Copy,
  Download,
  ExternalLink,
  KeyRound,
  Lock,
  Monitor,
  QrCode,
  RefreshCw,
  Shield,
  Smartphone,
  Trash2,
  Upload,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  clearAuroraDispenserConfig,
  deleteDpcAppLogo,
  deleteDpcAvReport,
  deleteDpcWallpaper,
  deleteHostedDpcApk,
  enqueueDirectDpcCommand,
  fetchAuroraDispenserStatus,
  fetchDirectDpcCommands,
  fetchDirectDpcPolicy,
  fetchDirectDpcScripts,
  fetchDpcApkUploadToken,
  fetchDpcAvReports,
  fetchGithubDpcBuildStatus,
  fetchHostedDpcApk,
  fetchMdmCheckinDevices,
  fetchMdmCheckinToken,
  getDpcApiBaseUrl,
  isStaticHostError,
  saveAuroraDispenserConfig,
  saveDirectDpcPolicy,
  setDpcApiBaseUrl,
  syncHostedDpcApkFromGithub,
  uploadDpcAppLogo,
  uploadDpcWallpaper,
  uploadHostedDpcApk,
  type AuroraDispenserStatus,
  type AvDeviceReport,
  type AvProviderStatus,
  type DirectDpcCommand,
  type DirectDpcCommandType,
  type DirectDpcPolicy,
  type DirectDpcScript,
  type DirectDpcScriptLog,
  type GithubDpcBuildStatus,
  type HostedDpcApkInfo,
  type MdmCheckinRecord,
} from '../services/mdmApiService';
import { formatIsoDate } from '../services/chromeAdminService';
import { DirectDpcScriptsSection } from './DirectDpcScriptsSection';
import { DirectAndroidRemoteModal } from './DirectAndroidRemoteModal';
import {
  generateAndroidKeystore,
  type GeneratedAndroidKeystore,
} from '../utils/generateAndroidKeystore';

type PanelSubTab = 'policies' | 'scripts' | 'qr' | 'devices';

const DEFAULT_POLICY: Omit<DirectDpcPolicy, 'ownerId' | 'updatedAtIso'> = {
  passwordQuality: 'NUMERIC_COMPLEX',
  minPasswordLength: 6,
  maximumFailedPasswordsForWipe: 0,
  maximumTimeToLockSeconds: 0,
  passwordExpirationTimeoutDays: 0,
  passwordHistoryLength: 0,
  blockUnknownSources: true,
  alwaysOnVpnPackage: '',
  alwaysOnVpnLockdown: false,
  keyguardDisabled: false,
  keyguardDisableSecureCamera: false,
  keyguardDisableSecureNotifications: false,
  keyguardDisableUnredactedNotifications: false,
  keyguardDisableTrustAgents: false,
  keyguardDisableFingerprint: false,
  keyguardDisableFace: false,
  keyguardDisableIris: false,
  keyguardDisableBiometrics: false,
  keyguardDisableRemoteInput: false,
  keyguardDisableWidgets: false,
  keyguardDisableShortcuts: false,
  cameraDisabled: false,
  usbFileTransferDisabled: false,
  usbDataSignalingDisabled: false,
  debuggingFeaturesAllowed: false,
  screenCaptureDisabled: false,
  setWallpaperDisabled: false,
  factoryResetDisabled: false,
  installAppsDisabled: false,
  uninstallAppsDisabled: false,
  bluetoothDisabled: false,
  bluetoothContactSharingDisabled: false,
  wifiConfigDisabled: false,
  tetheringConfigDisabled: false,
  mountPhysicalMediaDisabled: false,
  safeBootDisabled: false,
  outgoingBeamDisabled: false,
  smsDisabled: false,
  outgoingCallsDisabled: false,
  adjustVolumeDisabled: false,
  masterVolumeMuted: false,
  addUserDisabled: false,
  removeUserDisabled: false,
  modifyAccountsDisabled: false,
  statusBarDisabled: false,
  disallowConfigCredentials: false,
  disallowConfigDateTime: false,
  disallowConfigLocale: false,
  disallowConfigMobileNetworks: false,
  disallowConfigVpn: false,
  disallowDataRoaming: false,
  disallowAirplaneMode: false,
  disallowCellular2g: false,
  disallowUltraWidebandRadio: false,
  disallowShareLocation: false,
  disallowCameraToggle: false,
  disallowMicrophoneToggle: false,
  disallowPrinting: false,
  disallowNetworkReset: false,
  disallowCrossProfileCopyPaste: false,
  disallowFun: false,
  disallowAutofill: false,
  disallowContentCapture: false,
  disallowContentSuggestions: false,
  disallowAmbientDisplay: false,
  disallowUnifiedPassword: false,
  disallowSystemErrorDialogs: false,
  disallowCreateWindows: false,
  networkLoggingEnabled: false,
  securityLoggingEnabled: false,
  backupServiceEnabled: true,
  commonCriteriaModeEnabled: false,
  crossProfileCallerIdDisabled: false,
  autoTimeEnabled: true,
  autoTimeZoneEnabled: true,
  preferredTimeZone: '',
  wifiMinimumSecurityLevel: 0,
  mtePolicy: 0,
  locationMode: 'LOCATION_MODE_UNSPECIFIED',
  permissionPolicy: 'PERMISSION_POLICY_PROMPT',
  systemUpdateType: 'SYSTEM_UPDATE_TYPE_UNSPECIFIED',
  systemUpdateWindowStartMin: 120,
  systemUpdateWindowEndMin: 300,
  stayOnPluggedIn: false,
  hideGooglePlayStore: false,
  auroraDispenserUrl: '',
  playStoreAppPackages: [],
  wallpaperUrl: '',
  agentLogoUrl: '',
  kioskPackageName: '',
  kioskDisablePowerMenu: false,
  kioskDisableStatusBar: false,
  kioskEnableHome: false,
  kioskEnableOverview: false,
  kioskEnableNotifications: false,
  kioskEnableKeyguard: false,
  blockedPackages: [],
  suspendedPackages: [],
  userControlDisabledPackages: [],
  keepUninstalledPackages: [],
  silentInstallApkUrls: [],
  managedAppConfigs: {},
  organizationName: '',
  organizationColor: '',
  lockScreenMessage: '',
  shortSupportMessage: '',
  longSupportMessage: '',
  agentUpdateUrl: '',
  agentUpdateVersionCode: 0,
  remoteControlMode: 'request',
  avScanEnabled: true,
  avAutoSuspendMalicious: false,
  avScanIntervalHours: 6,
};

function safeHttpsPreview(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' ? parsed.toString() : '';
  } catch {
    return '';
  }
}

function splitPkgList(raw: string): string[] {
  return raw
    .split(/[\n,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

const KEYGUARD_FLAGS: Array<[keyof typeof DEFAULT_POLICY, string]> = [
  ['keyguardDisabled', 'Disable Keyguard Entirely'],
  ['keyguardDisableSecureCamera', 'Disable Lock Screen Camera'],
  ['keyguardDisableSecureNotifications', 'Disable Lock Screen Notifications'],
  ['keyguardDisableUnredactedNotifications', 'Hide Sensitive Notification Text'],
  ['keyguardDisableTrustAgents', 'Disable Smart Lock / Trust Agents'],
  ['keyguardDisableFingerprint', 'Disable Fingerprint Unlock'],
  ['keyguardDisableFace', 'Disable Face Unlock'],
  ['keyguardDisableIris', 'Disable Iris Unlock'],
  ['keyguardDisableBiometrics', 'Disable All Biometrics'],
  ['keyguardDisableRemoteInput', 'Disable Lock Screen Replies'],
  ['keyguardDisableWidgets', 'Disable Keyguard Widgets'],
  ['keyguardDisableShortcuts', 'Disable Lock Screen Shortcuts'],
];

const CORE_RESTRICTIONS: Array<[keyof typeof DEFAULT_POLICY, string]> = [
  ['cameraDisabled', 'Disable Camera'],
  ['usbFileTransferDisabled', 'Block USB File Transfer'],
  ['usbDataSignalingDisabled', 'Disable USB Data Signaling'],
  ['screenCaptureDisabled', 'Block Screenshots'],
  ['setWallpaperDisabled', 'Lock Wallpaper Changes'],
  ['factoryResetDisabled', 'Disable Factory Reset'],
  ['installAppsDisabled', 'Block User App Installs'],
  ['uninstallAppsDisabled', 'Block App Uninstalls'],
  ['debuggingFeaturesAllowed', 'Allow USB Debugging (ADB)'],
  ['bluetoothDisabled', 'Disable Bluetooth'],
  ['bluetoothContactSharingDisabled', 'Block Bluetooth Contact Sharing'],
  ['wifiConfigDisabled', 'Lock Wi-Fi Configuration'],
  ['tetheringConfigDisabled', 'Disable Hotspot / Tethering'],
  ['mountPhysicalMediaDisabled', 'Block SD Card / USB Media'],
  ['safeBootDisabled', 'Disable Safe Boot'],
  ['outgoingBeamDisabled', 'Disable NFC Beam'],
  ['smsDisabled', 'Disable SMS'],
  ['outgoingCallsDisabled', 'Disable Outgoing Calls'],
  ['adjustVolumeDisabled', 'Lock Volume Adjustment'],
  ['masterVolumeMuted', 'Mute Master Volume'],
  ['addUserDisabled', 'Disable Adding Users'],
  ['removeUserDisabled', 'Disable Removing Users'],
  ['modifyAccountsDisabled', 'Lock Account Changes'],
  ['statusBarDisabled', 'Disable Status Bar'],
];

const EXTENDED_RESTRICTIONS: Array<[keyof typeof DEFAULT_POLICY, string]> = [
  ['disallowConfigCredentials', 'Lock Credential Config'],
  ['disallowConfigDateTime', 'Lock Date & Time Settings'],
  ['disallowConfigLocale', 'Lock Language / Locale'],
  ['disallowConfigMobileNetworks', 'Lock Mobile Network Settings'],
  ['disallowConfigVpn', 'Lock VPN Settings'],
  ['disallowDataRoaming', 'Disable Data Roaming'],
  ['disallowAirplaneMode', 'Disable Airplane Mode'],
  ['disallowCellular2g', 'Disable 2G Cellular'],
  ['disallowUltraWidebandRadio', 'Disable UWB Radio'],
  ['disallowShareLocation', 'Block Location Sharing'],
  ['disallowCameraToggle', 'Lock Camera Privacy Toggle'],
  ['disallowMicrophoneToggle', 'Lock Mic Privacy Toggle'],
  ['disallowPrinting', 'Disable Printing'],
  ['disallowNetworkReset', 'Block Network Reset'],
  ['disallowCrossProfileCopyPaste', 'Block Cross-Profile Copy/Paste'],
  ['disallowFun', 'Disable Easter Eggs'],
  ['disallowAutofill', 'Disable System Autofill'],
  ['disallowContentCapture', 'Disable Content Capture'],
  ['disallowContentSuggestions', 'Disable Content Suggestions'],
  ['disallowAmbientDisplay', 'Disable Ambient Display'],
  ['disallowUnifiedPassword', 'Disallow Unified Password'],
  ['disallowSystemErrorDialogs', 'Suppress Error Dialogs'],
  ['disallowCreateWindows', 'Block Overlay Windows'],
];

const ENTERPRISE_FLAGS: Array<[keyof typeof DEFAULT_POLICY, string]> = [
  ['networkLoggingEnabled', 'Enable Network Logging'],
  ['securityLoggingEnabled', 'Enable Security Logging'],
  ['backupServiceEnabled', 'Enable Backup Service'],
  ['commonCriteriaModeEnabled', 'Common Criteria Mode'],
  ['crossProfileCallerIdDisabled', 'Disable Cross-Profile Caller ID'],
  ['autoTimeEnabled', 'Enforce Automatic Time'],
  ['autoTimeZoneEnabled', 'Enforce Automatic Time Zone'],
];

export function DirectAndroidMdmPanel({
  onOpenGooglePlay,
}: {
  onOpenGooglePlay?: () => void;
} = {}) {
  const { user } = useAuth();
  const [subTab, setSubTab] = useState<PanelSubTab>('policies');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [staticHostMode, setStaticHostMode] = useState(false);
  const [setupNotice, setSetupNotice] = useState('');
  const [apiBaseUrlInput, setApiBaseUrlInput] = useState(() => getDpcApiBaseUrl());
  const [apiBaseUrlError, setApiBaseUrlError] = useState('');

  const [checkinToken, setCheckinToken] = useState('');
  const [serverOrigin, setServerOrigin] = useState(() => {
    const saved = getDpcApiBaseUrl();
    if (saved) return saved;
    return typeof window !== 'undefined' ? window.location.origin : '';
  });
  const [policy, setPolicy] = useState(DEFAULT_POLICY);
  const [blockedAppsInput, setBlockedAppsInput] = useState('');
  const [suspendedAppsInput, setSuspendedAppsInput] = useState('');
  const [userControlAppsInput, setUserControlAppsInput] = useState('');
  const [keepUninstalledAppsInput, setKeepUninstalledAppsInput] = useState('');
  const [playAppsInput, setPlayAppsInput] = useState('');
  const [apkUrlsInput, setApkUrlsInput] = useState('');
  const [managedConfigsJson, setManagedConfigsJson] = useState('{}');

  const [devices, setDevices] = useState<MdmCheckinRecord[]>([]);
  const [commands, setCommands] = useState<DirectDpcCommand[]>([]);
  const [scripts, setScripts] = useState<DirectDpcScript[]>([]);
  const [scriptLogs, setScriptLogs] = useState<DirectDpcScriptLog[]>([]);
  const [allowedActions, setAllowedActions] = useState<string[]>([]);

  // Hosted APK state
  const [hostedApk, setHostedApk] = useState<HostedDpcApkInfo | null>(null);
  const [uploadingApk, setUploadingApk] = useState(false);
  const [uploadToken, setUploadToken] = useState('');
  const [uploadServerUrl, setUploadServerUrl] = useState('');
  const [githubRepo, setGithubRepo] = useState('masonmceachern12/PWX-GLOBAL-MDM');
  const [githubToken, setGithubToken] = useState('');
  const [syncingGithub, setSyncingGithub] = useState(false);
  const [buildStatus, setBuildStatus] = useState<GithubDpcBuildStatus | null>(null);
  const [checkingBuild, setCheckingBuild] = useState(false);

  // QR generator inputs
  const [apkDownloadUrl, setApkDownloadUrl] = useState('');
  const [signatureChecksum, setSignatureChecksum] = useState('');
  const [checksumMode, setChecksumMode] = useState<'package' | 'signature'>('package');
  const [wifiSsid, setWifiSsid] = useState('');
  const [wifiPassword, setWifiPassword] = useState('');
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [qrJsonPreview, setQrJsonPreview] = useState('');
  const [generatedKeystore, setGeneratedKeystore] = useState<GeneratedAndroidKeystore | null>(null);
  const [generatingKeystore, setGeneratingKeystore] = useState(false);

  // Built-in Cloudflare Worker Aurora dispenser state (never persists aasToken in browser storage)
  const [auroraStatus, setAuroraStatus] = useState<AuroraDispenserStatus | null>(null);
  const [auroraEmailInput, setAuroraEmailInput] = useState('');
  const [auroraTokenInput, setAuroraTokenInput] = useState('');
  const [savingAurora, setSavingAurora] = useState(false);
  const [uploadingWallpaper, setUploadingWallpaper] = useState(false);
  const [enforcingWallpaper, setEnforcingWallpaper] = useState(false);
  const [uploadingAppLogo, setUploadingAppLogo] = useState(false);
  const [remoteDevice, setRemoteDevice] = useState<MdmCheckinRecord | null>(null);
  const [avReports, setAvReports] = useState<AvDeviceReport[]>([]);
  const [avProviderStatus, setAvProviderStatus] = useState<AvProviderStatus>({
    koodousConfigured: false,
    virusTotalConfigured: false,
    malwareBazaarConfigured: false,
    activeProvider: 'local_heuristic',
  });

  const getIdToken = useCallback(async () => {
    if (!user) throw new Error('Sign in required.');
    return user.getIdToken();
  }, [user]);

  const loadAll = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const idToken = await user.getIdToken();
      const configuredBase = getDpcApiBaseUrl();
      const browserOrigin =
        configuredBase || (typeof window !== 'undefined' ? window.location.origin : undefined);
      const [tokenRes, pol, devs, cmds, scriptsRes, apkInfo, uploadInfo, auroraInfo, avRes] = await Promise.all([
        fetchMdmCheckinToken(idToken),
        fetchDirectDpcPolicy(idToken),
        fetchMdmCheckinDevices(idToken),
        fetchDirectDpcCommands(idToken),
        fetchDirectDpcScripts(idToken).catch(() => ({ scripts: [], logs: [], allowedActions: [] })),
        fetchHostedDpcApk(idToken, browserOrigin).catch(() => null),
        fetchDpcApkUploadToken(idToken, browserOrigin).catch(() => ({ token: '', serverUrl: '' })),
        fetchAuroraDispenserStatus(idToken).catch(() => null),
        fetchDpcAvReports(idToken).catch(() => null),
      ]);
      setStaticHostMode(false);
      setSetupNotice('');
      setCheckinToken(tokenRes.token);
      setUploadToken(uploadInfo.token);
      setUploadServerUrl(uploadInfo.serverUrl);
      if (auroraInfo) {
        setAuroraStatus(auroraInfo);
        if (auroraInfo.email) setAuroraEmailInput((prev) => prev || auroraInfo.email);
      }
      if (tokenRes.checkinUrl) {
        try {
          setServerOrigin(new URL(tokenRes.checkinUrl).origin);
        } catch {
          // Keep default origin
        }
      }
      setHostedApk(apkInfo);
      if (apkInfo) {
        setApkDownloadUrl((prev) => prev || apkInfo.downloadUrl);
        setSignatureChecksum((prev) => {
          if (prev) return prev;
          setChecksumMode(apkInfo.signatureChecksum ? 'signature' : 'package');
          return apkInfo.signatureChecksum || apkInfo.packageChecksum;
        });
      }
      setPolicy({ ...DEFAULT_POLICY, ...pol });
      setBlockedAppsInput((pol.blockedPackages || []).join('\n'));
      setSuspendedAppsInput((pol.suspendedPackages || []).join('\n'));
      setUserControlAppsInput((pol.userControlDisabledPackages || []).join('\n'));
      setKeepUninstalledAppsInput((pol.keepUninstalledPackages || []).join('\n'));
      setPlayAppsInput((pol.playStoreAppPackages || []).join('\n'));
      setApkUrlsInput((pol.silentInstallApkUrls || []).join('\n'));
      setManagedConfigsJson(JSON.stringify(pol.managedAppConfigs || {}, null, 2));
      setDevices(devs.filter((d) => d.platform === 'Android'));
      setCommands(cmds);
      setScripts(scriptsRes.scripts);
      setScriptLogs(scriptsRes.logs);
      setAllowedActions(scriptsRes.allowedActions);
      if (avRes) {
        setAvReports(avRes.reports);
        setAvProviderStatus(avRes.providerStatus);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to load Direct Android MDM.';
      if (isStaticHostError(err) || msg.includes('MDM_KV')) {
        setStaticHostMode(true);
        setSetupNotice(msg.includes('MDM_KV') ? msg : '');
        setFeedback((prev) =>
          prev?.type === 'err' && (prev.text.includes('Static host detected') || prev.text.includes('MDM_KV'))
            ? null
            : prev
        );
        const fallbackBase = getDpcApiBaseUrl();
        if (fallbackBase) {
          setServerOrigin(fallbackBase);
        }
      } else {
        setFeedback({
          type: 'err',
          text: msg,
        });
      }
    } finally {
      setLoading(false);
    }
  }, [user]);

  const handleSaveApiBaseUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    setApiBaseUrlError('');
    setFeedback(null);
    try {
      const clean = setDpcApiBaseUrl(apiBaseUrlInput);
      setApiBaseUrlInput(clean);
      setServerOrigin(clean || (typeof window !== 'undefined' ? window.location.origin : ''));
      await loadAll();
    } catch (err) {
      setApiBaseUrlError(err instanceof Error ? err.message : 'Invalid backend API URL.');
    }
  };

  const handleClearApiBaseUrl = async () => {
    setApiBaseUrlError('');
    setFeedback(null);
    setDpcApiBaseUrl('');
    setApiBaseUrlInput('');
    setServerOrigin(typeof window !== 'undefined' ? window.location.origin : '');
    await loadAll();
  };

  const checkGithubBuild = useCallback(
    async (silent = false) => {
      if (!user) return;
      if (!silent) setCheckingBuild(true);
      try {
        const idToken = await user.getIdToken();
        const status = await fetchGithubDpcBuildStatus(
          idToken,
          githubRepo,
          githubToken.trim() || undefined
        );
        setBuildStatus(status);
        if (status.latestRelease) {
          const rel = status.latestRelease;
          const isStaleDebug = (url: string) =>
            /\/releases\/download\/latest\/app-debug\.apk$/i.test(url.trim());
          setApkDownloadUrl((prev) => {
            if (!prev || (rel.fileName === 'app-release.apk' && isStaleDebug(prev))) {
              return rel.downloadUrl;
            }
            return prev;
          });
          setSignatureChecksum((prev) => {
            if (prev && rel.fileName !== 'app-release.apk') return prev;
            if (rel.signatureChecksum) {
              setChecksumMode('signature');
              return rel.signatureChecksum;
            }
            if (rel.packageChecksum) {
              setChecksumMode('package');
              return rel.packageChecksum;
            }
            return prev;
          });
          if (rel.versionCode > 0) {
            setPolicy((p) => {
              const shouldReplace =
                !p.agentUpdateUrl ||
                p.agentUpdateVersionCode < rel.versionCode ||
                (rel.fileName === 'app-release.apk' && isStaleDebug(p.agentUpdateUrl));
              if (!shouldReplace) return p;
              return {
                ...p,
                agentUpdateUrl: rel.downloadUrl,
                agentUpdateVersionCode: rel.versionCode,
              };
            });
          }
        }
      } catch {
        // Keep existing state if GitHub check fails transiently
      } finally {
        if (!silent) setCheckingBuild(false);
      }
    },
    [user, githubRepo, githubToken]
  );

  useEffect(() => {
    void loadAll();
    void checkGithubBuild(true);
  }, [loadAll, checkGithubBuild]);

  // Auto-poll every 10s while a GitHub Actions APK build is queued or running
  useEffect(() => {
    const runState = buildStatus?.latestRun?.status;
    if (runState !== 'queued' && runState !== 'in_progress' && runState !== 'waiting') return;
    const timer = window.setInterval(() => {
      void checkGithubBuild(true);
    }, 10000);
    return () => window.clearInterval(timer);
  }, [buildStatus?.latestRun?.status, checkGithubBuild]);

  const handleCopy = async (key: string, value: string) => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleSavePolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setSaving(true);
    setFeedback(null);
    let managedAppConfigs: Record<string, Record<string, unknown>> = {};
    try {
      const parsed = JSON.parse(managedConfigsJson || '{}');
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('Must be a JSON object keyed by package name.');
      }
      managedAppConfigs = parsed as Record<string, Record<string, unknown>>;
    } catch (err) {
      setSaving(false);
      setFeedback({
        type: 'err',
        text: `Managed App Configs JSON invalid: ${err instanceof Error ? err.message : 'syntax error'}`,
      });
      return;
    }
    try {
      const idToken = await user.getIdToken();
      await saveDirectDpcPolicy(idToken, {
        ...policy,
        blockedPackages: splitPkgList(blockedAppsInput),
        suspendedPackages: splitPkgList(suspendedAppsInput),
        userControlDisabledPackages: splitPkgList(userControlAppsInput),
        keepUninstalledPackages: splitPkgList(keepUninstalledAppsInput),
        playStoreAppPackages: splitPkgList(playAppsInput),
        silentInstallApkUrls: splitPkgList(apkUrlsInput),
        managedAppConfigs,
      });
      setFeedback({
        type: 'ok',
        text: 'Saved full DevicePolicyManager policy. Enrolled devices enforce changes automatically on next check-in (or click Sync).',
      });
      await loadAll();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to save policy.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleUploadApk = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !user) return;
    setUploadingApk(true);
    setFeedback(null);
    try {
      const idToken = await user.getIdToken();
      const info = await uploadHostedDpcApk(idToken, file, {
        versionCode: policy.agentUpdateVersionCode > 0 ? policy.agentUpdateVersionCode : undefined,
        signatureChecksum:
          checksumMode === 'signature' && signatureChecksum.trim()
            ? signatureChecksum.trim()
            : undefined,
        origin: serverOrigin || window.location.origin,
      });
      setHostedApk(info);
      setApkDownloadUrl(info.downloadUrl);
      if (info.signatureChecksum) {
        setChecksumMode('signature');
        setSignatureChecksum(info.signatureChecksum);
      } else {
        setChecksumMode('package');
        setSignatureChecksum(info.packageChecksum);
      }
      setFeedback({
        type: 'ok',
        text: `Hosted ${info.originalName} (${(info.sizeBytes / (1024 * 1024)).toFixed(2)} MB) and auto-filled your QR URL + SHA-256 package checksum.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to upload APK.',
      });
    } finally {
      setUploadingApk(false);
    }
  };

  const handleDeleteApk = async () => {
    if (!user || !hostedApk) return;
    setFeedback(null);
    try {
      const idToken = await user.getIdToken();
      await deleteHostedDpcApk(idToken);
      setHostedApk(null);
      setFeedback({ type: 'ok', text: 'Removed hosted APK from this site.' });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to delete hosted APK.',
      });
    }
  };

  const handleSyncGithubApk = async () => {
    if (!user) return;
    setSyncingGithub(true);
    setFeedback(null);
    try {
      const idToken = await user.getIdToken();
      const result = await syncHostedDpcApkFromGithub(idToken, githubRepo, {
        githubToken: githubToken.trim() || undefined,
        origin: serverOrigin || window.location.origin,
      });
      if (result.hostedLocally) setHostedApk(result.apk);
      setApkDownloadUrl(result.apk.downloadUrl);
      if (result.apk.signatureChecksum) {
        setChecksumMode('signature');
        setSignatureChecksum(result.apk.signatureChecksum);
      } else if (result.apk.packageChecksum) {
        setChecksumMode('package');
        setSignatureChecksum(result.apk.packageChecksum);
      }
      if (result.apk.versionCode > 0) {
        setPolicy((p) => ({
          ...p,
          agentUpdateUrl: result.apk.downloadUrl,
          agentUpdateVersionCode: result.apk.versionCode,
        }));
      }
      setFeedback({
        type: 'ok',
        text: result.hostedLocally
          ? `Pulled ${result.releaseName} from ${result.repo} and auto-filled your QR URL, checksum, and OTA update settings.`
          : `Found ${result.releaseName} on ${result.repo} and auto-filled the direct GitHub APK link and OTA version code.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to sync latest build from GitHub.',
      });
    } finally {
      setSyncingGithub(false);
    }
  };

  const handleGenerateQr = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    let effectiveApkUrl = apkDownloadUrl.trim();
    const latestRel = buildStatus?.latestRelease;
    if (
      latestRel &&
      latestRel.fileName === 'app-release.apk' &&
      /\/releases\/download\/latest\/app-debug\.apk$/i.test(effectiveApkUrl)
    ) {
      effectiveApkUrl = latestRel.downloadUrl;
      setApkDownloadUrl(latestRel.downloadUrl);
    }
    const cleanApkUrl = safeHttpsPreview(effectiveApkUrl);
    const rawChecksum = signatureChecksum.trim();
    const hexOnly = rawChecksum.replace(/[:\s]/g, '');
    let cleanChecksum = '';
    if (/^[0-9a-fA-F]{64}$/.test(hexOnly)) {
      const bytes = new Uint8Array(32);
      for (let i = 0; i < 32; i++) bytes[i] = parseInt(hexOnly.slice(i * 2, i * 2 + 2), 16);
      let bin = '';
      bytes.forEach((b) => {
        bin += String.fromCharCode(b);
      });
      cleanChecksum = btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    } else {
      cleanChecksum = rawChecksum.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    }
    if (!cleanApkUrl) {
      setFeedback({ type: 'err', text: 'Enter a direct public HTTPS URL to your hosted .apk file.' });
      return;
    }
    if (!/^[A-Za-z0-9_-]{32,128}$/.test(cleanChecksum)) {
      setFeedback({
        type: 'err',
        text: 'Enter a valid SHA-256 checksum (Base64, URL-safe Base64, or 64-character hex).',
      });
      return;
    }
    const checksumKey =
      checksumMode === 'package'
        ? 'android.app.extra.PROVISIONING_DEVICE_ADMIN_PACKAGE_CHECKSUM'
        : 'android.app.extra.PROVISIONING_DEVICE_ADMIN_SIGNATURE_CHECKSUM';
    const payload: Record<string, unknown> = {
      'android.app.extra.PROVISIONING_DEVICE_ADMIN_COMPONENT_NAME':
        'com.pwxglobal.mdmagent/.PwxDeviceAdminReceiver',
      'android.app.extra.PROVISIONING_DEVICE_ADMIN_PACKAGE_DOWNLOAD_LOCATION': cleanApkUrl,
      [checksumKey]: cleanChecksum,
      'android.app.extra.PROVISIONING_LEAVE_ALL_SYSTEM_APPS_ENABLED': true,
      'android.app.extra.PROVISIONING_ADMIN_EXTRAS_BUNDLE': {
        server_url: serverOrigin || window.location.origin,
        checkin_token: checkinToken,
      },
    };
    if (wifiSsid.trim()) {
      payload['android.app.extra.PROVISIONING_WIFI_SSID'] = wifiSsid.trim();
      payload['android.app.extra.PROVISIONING_WIFI_SECURITY_TYPE'] = wifiPassword.trim() ? 'WPA' : 'NONE';
      if (wifiPassword.trim()) payload['android.app.extra.PROVISIONING_WIFI_PASSWORD'] = wifiPassword.trim();
    }
    const jsonText = JSON.stringify(payload);
    setQrJsonPreview(JSON.stringify(payload, null, 2));
    try {
      const dataUrl = await QRCode.toDataURL(jsonText, {
        width: 280,
        margin: 2,
        errorCorrectionLevel: 'M',
        color: { dark: '#0f172a', light: '#ffffff' },
      });
      setQrDataUrl(dataUrl);
      setFeedback({
        type: 'ok',
        text: 'Generated Device Owner QR code. Factory-reset any Android 8+ device, tap the welcome screen 6 times, and scan.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to render QR code.',
      });
    }
  };

  const handleQueueCommand = async (deviceId: string, type: DirectDpcCommandType) => {
    if (!user) return;
    setFeedback(null);
    try {
      const idToken = await user.getIdToken();
      await enqueueDirectDpcCommand(idToken, deviceId, type);
      setFeedback({
        type: 'ok',
        text: `Queued ${type.replace(/_/g, ' ')} for ${deviceId}. Runs on next check-in.`,
      });
      await loadAll();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to queue command.',
      });
    }
  };

  const handlePushUpdateAllDevices = async () => {
    if (!user) return;
    const cleanUrl = safeHttpsPreview(policy.agentUpdateUrl || apkDownloadUrl);
    const targetVer = policy.agentUpdateVersionCode || hostedApk?.versionCode || 0;
    if (!cleanUrl || targetVer <= 0) {
      setFeedback({
        type: 'err',
        text: 'Sync or enter an HTTPS agent APK URL and target versionCode first.',
      });
      return;
    }
    setFeedback(null);
    try {
      const idToken = await user.getIdToken();
      await saveDirectDpcPolicy(idToken, {
        ...policy,
        blockedPackages: splitPkgList(blockedAppsInput),
        suspendedPackages: splitPkgList(suspendedAppsInput),
        userControlDisabledPackages: splitPkgList(userControlAppsInput),
        keepUninstalledPackages: splitPkgList(keepUninstalledAppsInput),
        playStoreAppPackages: splitPkgList(playAppsInput),
        silentInstallApkUrls: splitPkgList(apkUrlsInput),
        agentUpdateUrl: cleanUrl,
        agentUpdateVersionCode: targetVer,
      });
      await Promise.all(
        devices.map((dev) => enqueueDirectDpcCommand(idToken, dev.deviceId, 'UPDATE_AGENT'))
      );
      setFeedback({
        type: 'ok',
        text: `Saved OTA target v${targetVer} and queued silent self-update for ${devices.length} device${devices.length === 1 ? '' : 's'}. Devices keep Device Owner status with zero re-enrollment.`,
      });
      await loadAll();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to push agent update.',
      });
    }
  };

  const previewWallpaperUrl = safeHttpsPreview(policy.wallpaperUrl);

  return (
    <div className="space-y-6">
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
            className="font-semibold opacity-75 hover:opacity-100 shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {(staticHostMode || getDpcApiBaseUrl()) && (
        <section
          className={`rounded-xl border px-4 py-3.5 text-xs space-y-2.5 ${
            staticHostMode
              ? 'bg-amber-50 border-amber-200 text-amber-950'
              : 'bg-slate-50 border-slate-200 text-slate-800'
          }`}
        >
          <div className="flex items-start gap-2">
            <AlertTriangle
              className={`w-4 h-4 mt-0.5 shrink-0 ${
                staticHostMode ? 'text-amber-700' : 'text-slate-600'
              }`}
            />
            <div className="space-y-1.5">
              <p className="font-semibold">
                {staticHostMode
                  ? setupNotice
                    ? 'Almost done: bind your free Cloudflare KV namespace (MDM_KV)'
                    : 'Finish enabling your self-hosted Cloudflare Worker API'
                  : `Using custom API URL override: ${getDpcApiBaseUrl()}`}
              </p>
              {staticHostMode ? (
                <div className="space-y-1 text-amber-900/90">
                  <p>
                    {setupNotice ||
                      'This app now includes its own built-in Cloudflare Worker backend (worker/index.ts + wrangler.jsonc) — no external Express server needed.'}
                  </p>
                  <ol className="list-decimal list-inside space-y-0.5 pt-0.5">
                    <li>
                      Push the latest repo changes to GitHub so Cloudflare Workers deploys{' '}
                      <span className="font-mono">worker/index.ts</span> automatically.
                    </li>
                    <li>
                      In Cloudflare Dashboard → <strong>Workers &amp; Pages</strong> →{' '}
                      <span className="font-mono">pwx-global-md</span> → <strong>Settings → Bindings</strong>,
                      add a free <strong>KV Namespace</strong> named <span className="font-mono font-semibold">MDM_KV</span> and redeploy.
                    </li>
                  </ol>
                  <p className="pt-0.5">
                    Until then, policy drafts, Custom DPM Scripts, GitHub APK sync, and QR generation still work right here.
                  </p>
                </div>
              ) : (
                <p className="text-slate-600">
                  All Direct DPC policy, script, device, and command requests are routed to this custom HTTPS URL.
                </p>
              )}
            </div>
          </div>

          <details className="pt-0.5">
            <summary className="cursor-pointer font-semibold text-slate-700 hover:text-slate-900">
              Advanced: optional custom API URL override
            </summary>
            <form
              onSubmit={(e) => void handleSaveApiBaseUrl(e)}
              className="flex flex-col sm:flex-row sm:items-center gap-2 pt-2"
            >
              <label htmlFor="dpc-api-base-url" className="font-semibold whitespace-nowrap shrink-0">
                API URL
              </label>
              <input
                id="dpc-api-base-url"
                type="url"
                value={apiBaseUrlInput}
                onChange={(e) => {
                  setApiBaseUrlInput(e.target.value);
                  if (apiBaseUrlError) setApiBaseUrlError('');
                }}
                placeholder="Leave blank to use this site's own Cloudflare Worker"
                className="flex-1 min-w-0 px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-green-800/30 focus:border-green-800"
              />
              <button
                type="submit"
                disabled={loading}
                className="px-3 py-1.5 text-xs font-semibold text-white bg-green-800 rounded-lg hover:bg-green-900 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {loading ? 'Connecting...' : 'Save & Reconnect'}
              </button>
              {(apiBaseUrlInput || getDpcApiBaseUrl()) && (
                <button
                  type="button"
                  onClick={() => void handleClearApiBaseUrl()}
                  disabled={loading}
                  className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  Clear
                </button>
              )}
            </form>
            {apiBaseUrlError && <p className="text-red-700 font-medium pt-1">{apiBaseUrlError}</p>}
          </details>
        </section>
      )}

      {/* Header */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-sm font-bold text-slate-900">
              Self-Owned Android DevicePolicyManager Console (Zero Google Quota)
            </h2>
            <p className="text-xs text-slate-600 max-w-3xl">
              Direct control over Android&apos;s open <span className="font-mono">DevicePolicyManager</span> APIs on every Android 8+ device—plus Aurora OSS <span className="font-mono">gplayapi</span> app installs, Play Store UI hiding (keeping Google Play Services &amp; Workspace apps active), custom JSON DPM scripts, and automatic GitHub Actions APK builds.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                void loadAll();
                void checkGithubBuild(false);
              }}
              disabled={loading || checkingBuild}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading || checkingBuild ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              disabled={syncingGithub}
              onClick={() => {
                setSubTab('qr');
                void handleSyncGithubApk();
                void checkGithubBuild(true);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-green-800 rounded-lg hover:bg-green-900 disabled:opacity-50 whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncingGithub ? 'animate-spin' : ''}`} />
              <span>{syncingGithub ? 'Syncing APK...' : 'Sync Latest APK'}</span>
            </button>
            <a
              href={`https://github.com/${githubRepo.trim()}/actions/workflows/build-android-dpc.yml`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
            >
              <span>GitHub Builds</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        </div>

        <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-amber-950">
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0 text-amber-700" />
            <span>
              <strong>Play Store vs Workspace &amp; Aurora:</strong> Enabling <strong>Hide Google Play Store</strong> only hides <span className="font-mono">com.android.vending</span>—Google Play Services and Workspace apps (Gmail, Drive, Docs, Chrome, Meet) keep working. Aurora <span className="font-mono">gplayapi</span> is an unofficial client and requires your own HTTPS anonymous token dispenser (never enter Google Workspace passwords).
            </span>
          </div>
          {onOpenGooglePlay && (
            <button
              type="button"
              onClick={onOpenGooglePlay}
              className="px-3 py-1.5 text-xs font-semibold text-green-900 bg-white border border-green-300 rounded-md hover:bg-green-50 whitespace-nowrap shrink-0"
            >
              Managed Google Play Tab
            </button>
          )}
        </div>

        {/* Sub-navigation */}
        <div className="flex flex-wrap gap-1 border-b border-slate-200 pt-1">
          {(
            [
              { id: 'policies', label: 'Policies (Full DPM API)', icon: Shield },
              { id: 'scripts', label: `Custom DPM Scripts (${scripts.length})`, icon: Code2 },
              { id: 'qr', label: 'QR Setup & GitHub Build', icon: QrCode },
              { id: 'devices', label: `Enrolled Devices (${devices.length})`, icon: Smartphone },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = subTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSubTab(item.id)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap ${
                  active
                    ? 'border-green-800 text-green-900'
                    : 'border-transparent text-slate-600 hover:text-slate-900'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* SUB-TAB 1: FULL DEVICEPOLICYMANAGER POLICIES */}
      {subTab === 'policies' && (
        <form onSubmit={handleSavePolicy} className="space-y-6">
          {/* Play Store UI, Workspace & Aurora gplayapi */}
          <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4 text-xs">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Google Play Store, Workspace Access &amp; Aurora (<span className="font-mono">gplayapi</span>)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Hide the Play Store UI while keeping Google Play Services and Workspace apps active, manage runtime permissions, push managed configs, and install apps via your Aurora-compatible dispenser.
              </p>
            </div>

            <label className="flex items-start gap-2.5 p-3 bg-slate-50 border border-slate-200 rounded-lg cursor-pointer">
              <input
                type="checkbox"
                checked={policy.hideGooglePlayStore}
                onChange={(e) => setPolicy((p) => ({ ...p, hideGooglePlayStore: e.target.checked }))}
                className="mt-0.5 rounded border-slate-300 text-green-800 focus:ring-green-800"
              />
              <span>
                <strong className="text-slate-900">Hide Google Play Store (<span className="font-mono">com.android.vending</span>)</strong>
                <span className="block text-slate-600">
                  Users cannot open the Play Store app, while Google Play Services (<span className="font-mono">com.google.android.gms</span>), Gmail, Drive, Docs, Calendar, Meet, and Chrome remain signed in and working.
                </span>
              </span>
            </label>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Aurora / gplayapi Token Dispenser URL (HTTPS)
                </label>
                <div className="flex gap-2">
                  <input
                    type="url"
                    placeholder={`${serverOrigin || 'https://pwx-global-md.powerxedits7567.workers.dev'}/api/mdm/dpc/aurora-auth`}
                    value={policy.auroraDispenserUrl}
                    onChange={(e) => setPolicy((p) => ({ ...p, auroraDispenserUrl: e.target.value }))}
                    className="flex-1 min-w-0 px-3 py-2 font-mono bg-white border border-slate-300 rounded-lg"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const builtInUrl =
                        auroraStatus?.dispenserUrl ||
                        `${serverOrigin || window.location.origin}/api/mdm/dpc/aurora-auth`;
                      setPolicy((p) => ({ ...p, auroraDispenserUrl: builtInUrl }));
                    }}
                    className="px-2.5 py-2 text-[11px] font-semibold text-green-900 bg-green-50 border border-green-200 rounded-lg hover:bg-green-100 whitespace-nowrap shrink-0"
                  >
                    Use Built-In URL
                  </button>
                </div>
                <p className="text-[11px] text-slate-500 mt-1">
                  Points phones to your built-in Cloudflare Worker dispenser (secured by each device&apos;s signed check-in token) or any external HTTPS dispenser returning <span className="font-mono">{'{ email, aasToken }'}</span>.
                </p>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Runtime Permission Policy (<span className="font-mono">setPermissionPolicy</span>)
                </label>
                <select
                  value={policy.permissionPolicy}
                  onChange={(e) =>
                    setPolicy((p) => ({
                      ...p,
                      permissionPolicy: e.target.value as DirectDpcPolicy['permissionPolicy'],
                    }))
                  }
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg"
                >
                  <option value="PERMISSION_POLICY_PROMPT">Prompt User</option>
                  <option value="PERMISSION_POLICY_AUTO_GRANT">Auto-Grant All</option>
                  <option value="PERMISSION_POLICY_AUTO_DENY">Auto-Deny All</option>
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Aurora / Play Package Names (auto-install via gplayapi)
                </label>
                <textarea
                  rows={3}
                  placeholder="com.android.chrome&#10;com.google.android.apps.docs"
                  value={playAppsInput}
                  onChange={(e) => setPlayAppsInput(e.target.value)}
                  className="w-full px-3 py-2 font-mono bg-white border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Silent Direct APK URLs (optional HTTPS URLs)
                </label>
                <textarea
                  rows={3}
                  placeholder="https://your-host.example/app.apk"
                  value={apkUrlsInput}
                  onChange={(e) => setApkUrlsInput(e.target.value)}
                  className="w-full px-3 py-2 font-mono bg-white border border-slate-300 rounded-lg"
                />
              </div>
              <div className="md:col-span-2 p-3.5 bg-slate-50 border border-slate-200 rounded-lg space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-semibold text-slate-900">
                      Built-In Aurora Token Dispenser (Hosted on Your Cloudflare Worker)
                    </div>
                    <p className="text-[11px] text-slate-500">
                      Status:{' '}
                      <strong className={auroraStatus?.configured ? 'text-green-800' : 'text-amber-800'}>
                        {auroraStatus?.configured
                          ? `Configured (${auroraStatus.source === 'env' ? 'Worker secret' : 'Cloudflare KV'}: ${auroraStatus.email})`
                          : 'Not configured yet'}
                      </strong>{' '}
                      · Use a burner Gmail account only (never a real Google Workspace account/password).
                    </p>
                  </div>
                  {auroraStatus?.source === 'kv' && (
                    <button
                      type="button"
                      disabled={savingAurora}
                      onClick={async () => {
                        if (!user) return;
                        setSavingAurora(true);
                        setFeedback(null);
                        try {
                          const idToken = await user.getIdToken();
                          const next = await clearAuroraDispenserConfig(idToken);
                          setAuroraStatus(next);
                          setAuroraTokenInput('');
                          setFeedback({ type: 'ok', text: 'Cleared built-in Aurora credentials from Cloudflare KV.' });
                        } catch (err) {
                          setFeedback({
                            type: 'err',
                            text: err instanceof Error ? err.message : 'Unable to clear Aurora credentials.',
                          });
                        } finally {
                          setSavingAurora(false);
                        }
                      }}
                      className="px-2.5 py-1 text-[11px] font-semibold text-red-800 bg-white border border-red-200 rounded hover:bg-red-50 disabled:opacity-50"
                    >
                      Clear Saved Token
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-1 md:grid-cols-[1fr_1fr_auto] gap-2">
                  <input
                    type="email"
                    placeholder="burner-account@gmail.com"
                    value={auroraEmailInput}
                    onChange={(e) => setAuroraEmailInput(e.target.value)}
                    autoComplete="off"
                    className="px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                  />
                  <input
                    type="password"
                    placeholder="Paste oauth2_4/... cookie OR aas_et/... token"
                    value={auroraTokenInput}
                    onChange={(e) => setAuroraTokenInput(e.target.value)}
                    autoComplete="new-password"
                    className="px-3 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-lg"
                  />
                  <button
                    type="button"
                    disabled={savingAurora || !auroraEmailInput.trim() || !auroraTokenInput.trim()}
                    onClick={async () => {
                      if (!user) return;
                      setSavingAurora(true);
                      setFeedback(null);
                      try {
                        const idToken = await user.getIdToken();
                        const next = await saveAuroraDispenserConfig(
                          idToken,
                          auroraEmailInput,
                          auroraTokenInput
                        );
                        setAuroraStatus(next);
                        setAuroraTokenInput('');
                        setPolicy((p) => ({
                          ...p,
                          auroraDispenserUrl: p.auroraDispenserUrl || next.dispenserUrl,
                        }));
                        setFeedback({
                          type: 'ok',
                          text: next.exchanged
                            ? 'Exchanged your oauth2_4/ cookie into a long-lived Aurora AAS token, saved it in Cloudflare KV, and auto-filled your dispenser URL. Click Save Policy to push to phones.'
                            : 'Saved burner Aurora credentials in Cloudflare KV and auto-filled your dispenser URL. Click Save Policy to push to phones.',
                        });
                      } catch (err) {
                        setFeedback({
                          type: 'err',
                          text: err instanceof Error ? err.message : 'Unable to save Aurora credentials.',
                        });
                      } finally {
                        setSavingAurora(false);
                      }
                    }}
                    className="px-3 py-1.5 text-xs font-semibold text-white bg-green-800 rounded-lg hover:bg-green-900 disabled:opacity-50 whitespace-nowrap"
                  >
                    {savingAurora ? 'Saving...' : 'Exchange & Save'}
                  </button>
                </div>
                <p className="text-[11px] text-slate-600">
                  No Python needed: open{' '}
                  <a
                    href="https://accounts.google.com/EmbeddedSetup"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline font-semibold text-slate-800"
                  >
                    accounts.google.com/EmbeddedSetup
                  </a>{' '}
                  (incognito), sign into your burner Gmail, press <span className="font-mono">F12</span> → Application → Cookies, copy <span className="font-mono">oauth_token</span> (<span className="font-mono">oauth2_4/...</span>), and paste it above. Your Worker converts it to <span className="font-mono">aas_et/...</span> automatically.
                </p>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Hidden / Blocked Packages (<span className="font-mono">setApplicationHidden</span>)
                </label>
                <textarea
                  rows={2}
                  placeholder="com.zhiliaoapp.musically, com.facebook.katana"
                  value={blockedAppsInput}
                  onChange={(e) => setBlockedAppsInput(e.target.value)}
                  className="w-full px-3 py-2 font-mono bg-white border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Suspended Packages (<span className="font-mono">setPackagesSuspended</span>)
                </label>
                <textarea
                  rows={2}
                  placeholder="com.example.distraction"
                  value={suspendedAppsInput}
                  onChange={(e) => setSuspendedAppsInput(e.target.value)}
                  className="w-full px-3 py-2 font-mono bg-white border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  User-Control Disabled (<span className="font-mono">setUserControlDisabledPackages</span>)
                </label>
                <textarea
                  rows={2}
                  placeholder="com.pwxglobal.mdmagent"
                  value={userControlAppsInput}
                  onChange={(e) => setUserControlAppsInput(e.target.value)}
                  className="w-full px-3 py-2 font-mono bg-white border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Keep Uninstalled Data (<span className="font-mono">setKeepUninstalledPackages</span>)
                </label>
                <textarea
                  rows={2}
                  placeholder="com.example.workapp"
                  value={keepUninstalledAppsInput}
                  onChange={(e) => setKeepUninstalledAppsInput(e.target.value)}
                  className="w-full px-3 py-2 font-mono bg-white border border-slate-300 rounded-lg"
                />
              </div>
              <div className="md:col-span-2">
                <label className="block font-medium text-slate-700 mb-1">
                  Managed App Configs JSON (<span className="font-mono">setApplicationRestrictions</span>)
                </label>
                <textarea
                  rows={4}
                  spellCheck={false}
                  value={managedConfigsJson}
                  onChange={(e) => setManagedConfigsJson(e.target.value)}
                  placeholder='{"com.android.chrome":{"HomepageLocation":"https://pwxglobal.co.uk"}}'
                  className="w-full px-3 py-2 font-mono text-[11px] bg-slate-50 border border-slate-300 rounded-lg"
                />
              </div>
            </div>
          </section>

          {/* Passcode, Keyguard & Branding */}
          <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4 text-xs">
            <h3 className="text-sm font-bold text-slate-900">
              Passcode, Keyguard Features &amp; Organization Branding
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Password Quality</label>
                <select
                  value={policy.passwordQuality}
                  onChange={(e) =>
                    setPolicy((p) => ({
                      ...p,
                      passwordQuality: e.target.value as DirectDpcPolicy['passwordQuality'],
                    }))
                  }
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg"
                >
                  <option value="PASSWORD_QUALITY_UNSPECIFIED">Unspecified</option>
                  <option value="NUMERIC">Numeric PIN</option>
                  <option value="NUMERIC_COMPLEX">Numeric Complex</option>
                  <option value="ALPHABETIC">Alphabetic</option>
                  <option value="ALPHANUMERIC">Alphanumeric</option>
                  <option value="COMPLEX">Complex</option>
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Min Password Length</label>
                <input
                  type="number"
                  min={4}
                  max={16}
                  value={policy.minPasswordLength}
                  onChange={(e) => setPolicy((p) => ({ ...p, minPasswordLength: Number(e.target.value) }))}
                  className="w-full px-3 py-2 font-mono bg-white border border-slate-300 rounded-lg tabular-nums"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Max Failed Attempts (Wipe)</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={policy.maximumFailedPasswordsForWipe}
                  onChange={(e) =>
                    setPolicy((p) => ({ ...p, maximumFailedPasswordsForWipe: Number(e.target.value) }))
                  }
                  className="w-full px-3 py-2 font-mono bg-white border border-slate-300 rounded-lg tabular-nums"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Lock Timeout (sec)</label>
                <input
                  type="number"
                  min={0}
                  max={86400}
                  value={policy.maximumTimeToLockSeconds}
                  onChange={(e) =>
                    setPolicy((p) => ({ ...p, maximumTimeToLockSeconds: Number(e.target.value) }))
                  }
                  className="w-full px-3 py-2 font-mono bg-white border border-slate-300 rounded-lg tabular-nums"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Expiration (days, 0 = off)</label>
                <input
                  type="number"
                  min={0}
                  max={3650}
                  value={policy.passwordExpirationTimeoutDays}
                  onChange={(e) =>
                    setPolicy((p) => ({ ...p, passwordExpirationTimeoutDays: Number(e.target.value) }))
                  }
                  className="w-full px-3 py-2 font-mono bg-white border border-slate-300 rounded-lg tabular-nums"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Password History Length</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={policy.passwordHistoryLength}
                  onChange={(e) => setPolicy((p) => ({ ...p, passwordHistoryLength: Number(e.target.value) }))}
                  className="w-full px-3 py-2 font-mono bg-white border border-slate-300 rounded-lg tabular-nums"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Always-On VPN Package</label>
                <input
                  type="text"
                  placeholder="com.wireguard.android"
                  value={policy.alwaysOnVpnPackage}
                  onChange={(e) => setPolicy((p) => ({ ...p, alwaysOnVpnPackage: e.target.value }))}
                  className="w-full px-3 py-2 font-mono bg-white border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Organization Name</label>
                <input
                  type="text"
                  placeholder="PWX Global"
                  value={policy.organizationName}
                  onChange={(e) => setPolicy((p) => ({ ...p, organizationName: e.target.value }))}
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Organization Accent (#hex)</label>
                <input
                  type="text"
                  placeholder="#14532d"
                  value={policy.organizationColor}
                  onChange={(e) => setPolicy((p) => ({ ...p, organizationColor: e.target.value }))}
                  className="w-full px-3 py-2 font-mono bg-white border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-5 pt-1">
              <label className="flex items-center gap-2 cursor-pointer text-slate-700">
                <input
                  type="checkbox"
                  checked={policy.blockUnknownSources}
                  onChange={(e) => setPolicy((p) => ({ ...p, blockUnknownSources: e.target.checked }))}
                  className="rounded border-slate-300 text-green-800 focus:ring-green-800"
                />
                <span>Block Unknown Sources (Sideloading)</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer text-slate-700">
                <input
                  type="checkbox"
                  checked={policy.alwaysOnVpnLockdown}
                  onChange={(e) => setPolicy((p) => ({ ...p, alwaysOnVpnLockdown: e.target.checked }))}
                  className="rounded border-slate-300 text-green-800 focus:ring-green-800"
                />
                <span>VPN Lockdown (Block Non-VPN Traffic)</span>
              </label>
            </div>

            <div className="pt-3 border-t border-slate-200 space-y-2">
              <p className="font-semibold text-slate-700">Keyguard Disabled Features</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-slate-700">
                {KEYGUARD_FLAGS.map(([field, label]) => (
                  <label key={field} className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(policy[field])}
                      onChange={(e) => setPolicy((p) => ({ ...p, [field]: e.target.checked }))}
                      className="rounded border-slate-300 text-green-800 focus:ring-green-800"
                    />
                    <span>{label}</span>
                  </label>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-3 border-t border-slate-200">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Lock Screen Message (max 240 chars)</label>
                <input
                  type="text"
                  maxLength={240}
                  value={policy.lockScreenMessage}
                  onChange={(e) => setPolicy((p) => ({ ...p, lockScreenMessage: e.target.value }))}
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Short Support Message (max 200 chars)</label>
                <input
                  type="text"
                  maxLength={200}
                  value={policy.shortSupportMessage}
                  onChange={(e) => setPolicy((p) => ({ ...p, shortSupportMessage: e.target.value }))}
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg"
                />
              </div>
              <div className="md:col-span-2">
                <label className="block font-medium text-slate-700 mb-1">Long Support Message (max 1000 chars)</label>
                <textarea
                  rows={2}
                  maxLength={1000}
                  value={policy.longSupportMessage}
                  onChange={(e) => setPolicy((p) => ({ ...p, longSupportMessage: e.target.value }))}
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg"
                />
              </div>
            </div>
          </section>

          {/* All Hardware, Network & System Restrictions */}
          <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5 text-xs">
            <h3 className="text-sm font-bold text-slate-900">
              Hardware, Network &amp; System Restrictions (47 Controls)
            </h3>

            <div>
              <p className="font-semibold text-slate-700 mb-2">Core Device Restrictions</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-slate-700">
                {CORE_RESTRICTIONS.map(([field, label]) => (
                  <label key={field} className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(policy[field])}
                      onChange={(e) => setPolicy((p) => ({ ...p, [field]: e.target.checked }))}
                      className="rounded border-slate-300 text-green-800 focus:ring-green-800"
                    />
                    <span>{label}</span>
                  </label>
                ))}
              </div>
            </div>

            <div className="pt-3 border-t border-slate-200">
              <p className="font-semibold text-slate-700 mb-2">Extended UserManager Restrictions</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-slate-700">
                {EXTENDED_RESTRICTIONS.map(([field, label]) => (
                  <label key={field} className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(policy[field])}
                      onChange={(e) => setPolicy((p) => ({ ...p, [field]: e.target.checked }))}
                      className="rounded border-slate-300 text-green-800 focus:ring-green-800"
                    />
                    <span>{label}</span>
                  </label>
                ))}
              </div>
            </div>

            <div className="pt-3 border-t border-slate-200 space-y-3">
              <p className="font-semibold text-slate-700">Enterprise Security, Logging, Radio &amp; Time</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-slate-700">
                {ENTERPRISE_FLAGS.map(([field, label]) => (
                  <label key={field} className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(policy[field])}
                      onChange={(e) => setPolicy((p) => ({ ...p, [field]: e.target.checked }))}
                      className="rounded border-slate-300 text-green-800 focus:ring-green-800"
                    />
                    <span>{label}</span>
                  </label>
                ))}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Location Mode</label>
                  <select
                    value={policy.locationMode}
                    onChange={(e) =>
                      setPolicy((p) => ({ ...p, locationMode: e.target.value as DirectDpcPolicy['locationMode'] }))
                    }
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg"
                  >
                    <option value="LOCATION_MODE_UNSPECIFIED">Unspecified</option>
                    <option value="LOCATION_USER_CHOICE">User Choice</option>
                    <option value="LOCATION_ENFORCED">Enforce On</option>
                    <option value="LOCATION_DISABLED">Disabled</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Wi-Fi Min Security (API 33+)</label>
                  <select
                    value={policy.wifiMinimumSecurityLevel}
                    onChange={(e) =>
                      setPolicy((p) => ({ ...p, wifiMinimumSecurityLevel: Number(e.target.value) }))
                    }
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg"
                  >
                    <option value={0}>Any (Open allowed)</option>
                    <option value={1}>WPA2 Personal+</option>
                    <option value={2}>WPA2 Enterprise+</option>
                    <option value={3}>WPA3 Enterprise 192-bit</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">MTE Policy (API 34+)</label>
                  <select
                    value={policy.mtePolicy}
                    onChange={(e) => setPolicy((p) => ({ ...p, mtePolicy: Number(e.target.value) }))}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg"
                  >
                    <option value={0}>Not Controlled</option>
                    <option value={1}>Enabled</option>
                    <option value={2}>Disabled</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Preferred Time Zone</label>
                  <input
                    type="text"
                    placeholder="Europe/London"
                    value={policy.preferredTimeZone}
                    onChange={(e) => setPolicy((p) => ({ ...p, preferredTimeZone: e.target.value }))}
                    className="w-full px-3 py-2 font-mono bg-white border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
            </div>
          </section>

          {/* Kiosk, Updates, Wallpaper & OTA */}
          <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4 text-xs">
            <h3 className="text-sm font-bold text-slate-900">
              Kiosk Mode, System Updates, Wallpaper &amp; Silent OTA Self-Update
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Kiosk App Package Name</label>
                <input
                  type="text"
                  placeholder="com.android.chrome"
                  value={policy.kioskPackageName}
                  onChange={(e) => setPolicy((p) => ({ ...p, kioskPackageName: e.target.value }))}
                  className="w-full px-3 py-2 font-mono bg-white border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Enforced Wallpaper (Upload PNG/JPG/WebP or HTTPS URL)
                </label>
                <div className="flex flex-wrap gap-2">
                  <input
                    type="url"
                    placeholder="https://example.com/wallpaper.png"
                    value={policy.wallpaperUrl}
                    onChange={(e) => setPolicy((p) => ({ ...p, wallpaperUrl: e.target.value }))}
                    className="flex-1 min-w-[180px] px-3 py-2 font-mono bg-white border border-slate-300 rounded-lg"
                  />
                  <label className="inline-flex items-center gap-1.5 px-3 py-2 text-[11px] font-semibold text-white bg-green-800 rounded-lg hover:bg-green-900 cursor-pointer whitespace-nowrap shrink-0">
                    <Upload className="w-3.5 h-3.5" />
                    <span>{uploadingWallpaper ? 'Uploading...' : 'Upload Wallpaper'}</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      disabled={uploadingWallpaper}
                      className="sr-only"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (!file || !user) return;
                        if (file.size > 5 * 1024 * 1024) {
                          setFeedback({ type: 'err', text: 'Wallpaper image must be 5 MB or smaller.' });
                          return;
                        }
                        setUploadingWallpaper(true);
                        setFeedback(null);
                        try {
                          const idToken = await user.getIdToken();
                          const uploaded = await uploadDpcWallpaper(idToken, file);
                          setPolicy((p) => ({
                            ...p,
                            wallpaperUrl: uploaded.wallpaperUrl,
                            setWallpaperDisabled: true,
                          }));
                          setFeedback({
                            type: 'ok',
                            text: 'Uploaded wallpaper to Cloudflare KV and locked changes. Click Enforce Wallpaper Now (or Save Policy) to push to phones.',
                          });
                        } catch (err) {
                          setFeedback({
                            type: 'err',
                            text: err instanceof Error ? err.message : 'Unable to upload wallpaper.',
                          });
                        } finally {
                          setUploadingWallpaper(false);
                        }
                      }}
                    />
                  </label>
                </div>
                <p className="text-[11px] text-slate-500 mt-1">
                  Enforced on both Home Screen and Lock Screen. Upload PNG/JPG/WebP up to 5 MB (hosted directly on your Cloudflare Worker).
                </p>
              </div>
            </div>

            {previewWallpaperUrl && (
              <div className="flex flex-wrap items-center justify-between gap-3 p-2.5 bg-slate-50 border border-slate-200 rounded-lg">
                <div className="flex items-center gap-3 min-w-0">
                  <img
                    src={previewWallpaperUrl}
                    alt="Wallpaper preview"
                    className="w-20 h-14 object-cover rounded border border-slate-200 bg-white shrink-0"
                  />
                  <div className="min-w-0">
                    <span className="block font-mono text-[11px] text-slate-700 truncate">
                      {previewWallpaperUrl}
                    </span>
                    <span className="block text-[11px] text-slate-500">
                      {policy.setWallpaperDisabled
                        ? 'Locked: users cannot change wallpaper'
                        : 'Unlocked: users can still change wallpaper'}
                    </span>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={enforcingWallpaper}
                    onClick={async () => {
                      if (!user) return;
                      const cleanUrl = safeHttpsPreview(policy.wallpaperUrl);
                      if (!cleanUrl) {
                        setFeedback({ type: 'err', text: 'Upload an image or enter a valid HTTPS wallpaper URL first.' });
                        return;
                      }
                      setEnforcingWallpaper(true);
                      setFeedback(null);
                      try {
                        const idToken = await user.getIdToken();
                        await saveDirectDpcPolicy(idToken, {
                          ...policy,
                          wallpaperUrl: cleanUrl,
                          setWallpaperDisabled: true,
                          blockedPackages: splitPkgList(blockedAppsInput),
                          suspendedPackages: splitPkgList(suspendedAppsInput),
                          userControlDisabledPackages: splitPkgList(userControlAppsInput),
                          keepUninstalledPackages: splitPkgList(keepUninstalledAppsInput),
                          playStoreAppPackages: splitPkgList(playAppsInput),
                          silentInstallApkUrls: splitPkgList(apkUrlsInput),
                        });
                        setPolicy((p) => ({ ...p, setWallpaperDisabled: true }));
                        await Promise.all(
                          devices.map((dev) => enqueueDirectDpcCommand(idToken, dev.deviceId, 'SET_WALLPAPER'))
                        );
                        setFeedback({
                          type: 'ok',
                          text:
                            devices.length > 0
                              ? `Wallpaper locked and queued for ${devices.length} enrolled device${devices.length === 1 ? '' : 's'}. Applies on next check-in.`
                              : 'Wallpaper saved and locked. Every newly enrolled phone will apply it automatically.',
                        });
                        await loadAll();
                      } catch (err) {
                        setFeedback({
                          type: 'err',
                          text: err instanceof Error ? err.message : 'Unable to enforce wallpaper.',
                        });
                      } finally {
                        setEnforcingWallpaper(false);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
                  >
                    <Lock className="w-3.5 h-3.5" />
                    <span>{enforcingWallpaper ? 'Enforcing...' : 'Enforce Wallpaper Now'}</span>
                  </button>
                  {previewWallpaperUrl.includes('/api/mdm/dpc/wallpaper/') && (
                    <button
                      type="button"
                      onClick={async () => {
                        if (!user) return;
                        setFeedback(null);
                        try {
                          const idToken = await user.getIdToken();
                          await deleteDpcWallpaper(idToken);
                          setPolicy((p) => ({ ...p, wallpaperUrl: '' }));
                          setFeedback({ type: 'ok', text: 'Removed uploaded wallpaper from Cloudflare KV.' });
                        } catch (err) {
                          setFeedback({
                            type: 'err',
                            text: err instanceof Error ? err.message : 'Unable to remove wallpaper.',
                          });
                        }
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-red-800 bg-white border border-red-200 rounded-lg hover:bg-red-50 whitespace-nowrap"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Remove</span>
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Custom MDM Agent In-App Image / Logo */}
            <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-0.5 max-w-2xl">
                  <div className="font-semibold text-slate-900">
                    MDM App Image / Logo (Shown Inside the Android App)
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Upload your own PNG, JPEG, or WebP image (up to 2 MB). Syncs straight to enrolled phones automatically with zero APK rebuild.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-semibold text-white bg-green-800 rounded-lg hover:bg-green-900 cursor-pointer whitespace-nowrap">
                    <Upload className="w-3.5 h-3.5" />
                    <span>{uploadingAppLogo ? 'Uploading...' : 'Upload App Image'}</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      disabled={uploadingAppLogo}
                      className="sr-only"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (!file || !user) return;
                        if (file.size > 2 * 1024 * 1024) {
                          setFeedback({ type: 'err', text: 'App image must be 2 MB or smaller.' });
                          return;
                        }
                        setUploadingAppLogo(true);
                        setFeedback(null);
                        try {
                          const idToken = await user.getIdToken();
                          const uploaded = await uploadDpcAppLogo(idToken, file);
                          setPolicy((p) => ({ ...p, agentLogoUrl: uploaded.agentLogoUrl }));
                          setFeedback({
                            type: 'ok',
                            text: 'Uploaded your custom MDM app image. Enrolled phones will display it inside the app on their next check-in.',
                          });
                        } catch (err) {
                          setFeedback({
                            type: 'err',
                            text: err instanceof Error ? err.message : 'Unable to upload app image.',
                          });
                        } finally {
                          setUploadingAppLogo(false);
                        }
                      }}
                    />
                  </label>
                  {safeHttpsPreview(policy.agentLogoUrl || '') && (
                    <button
                      type="button"
                      onClick={async () => {
                        if (!user) return;
                        setFeedback(null);
                        try {
                          const idToken = await user.getIdToken();
                          await deleteDpcAppLogo(idToken);
                          setPolicy((p) => ({ ...p, agentLogoUrl: '' }));
                          setFeedback({ type: 'ok', text: 'Removed custom MDM app image.' });
                        } catch (err) {
                          setFeedback({
                            type: 'err',
                            text: err instanceof Error ? err.message : 'Unable to remove app image.',
                          });
                        }
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-red-800 bg-white border border-red-200 rounded-lg hover:bg-red-50 whitespace-nowrap"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Remove</span>
                    </button>
                  )}
                </div>
              </div>
              {safeHttpsPreview(policy.agentLogoUrl || '') && (
                <div className="space-y-2.5 pt-1">
                  <div className="flex items-center gap-3">
                    <img
                      src={safeHttpsPreview(policy.agentLogoUrl || '')}
                      alt="MDM App logo preview"
                      className="w-12 h-12 object-contain rounded-lg border border-slate-200 bg-white p-1 shrink-0"
                    />
                    <span className="font-mono text-[11px] text-slate-600 truncate">
                      {safeHttpsPreview(policy.agentLogoUrl || '')}
                    </span>
                  </div>
                  <div className="p-2.5 bg-white border border-slate-200 rounded-lg space-y-2">
                    <div className="text-[11px] text-slate-700 leading-relaxed">
                      <strong>Want this as the home-screen app icon too?</strong> Android locks launcher icons inside the signed APK, so set the GitHub Actions variable{' '}
                      <span className="font-mono font-semibold text-slate-900">APP_ICON_URL</span> to this URL once (or upload{' '}
                      <span className="font-mono">android-dpc/custom-icon.png</span> to your repo). Every APK build will bake it in automatically and push over OTA.
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleCopy('appIconUrl', safeHttpsPreview(policy.agentLogoUrl || ''))}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-slate-700 bg-slate-50 border border-slate-300 rounded hover:bg-slate-100 whitespace-nowrap"
                      >
                        <Copy className="w-3 h-3" />
                        <span>{copiedKey === 'appIconUrl' ? 'Copied Icon URL' : 'Copy Icon URL'}</span>
                      </button>
                      {/^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/.test(githubRepo.trim()) && (
                        <a
                          href={`https://github.com/${githubRepo.trim()}/settings/variables/actions/new`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-green-800 bg-green-50 border border-green-200 rounded hover:bg-green-100 whitespace-nowrap"
                        >
                          <ExternalLink className="w-3 h-3" />
                          <span>Set APP_ICON_URL on GitHub</span>
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={async () => {
                          const iconUrl = safeHttpsPreview(policy.agentLogoUrl || '');
                          if (!iconUrl) return;
                          try {
                            const res = await fetch(iconUrl);
                            if (!res.ok) throw new Error(`HTTP ${res.status}`);
                            const blob = await res.blob();
                            const imgBitmap = await createImageBitmap(blob);
                            const canvas = document.createElement('canvas');
                            canvas.width = 512;
                            canvas.height = 512;
                            const ctx = canvas.getContext('2d');
                            if (!ctx) throw new Error('Canvas unavailable');
                            ctx.fillStyle = '#FFFFFF';
                            ctx.fillRect(0, 0, 512, 512);
                            const scale = Math.min(440 / imgBitmap.width, 440 / imgBitmap.height);
                            const w = Math.round(imgBitmap.width * scale);
                            const h = Math.round(imgBitmap.height * scale);
                            ctx.drawImage(imgBitmap, Math.round((512 - w) / 2), Math.round((512 - h) / 2), w, h);
                            const pngBlob = await new Promise<Blob>((resolve, reject) =>
                              canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG export failed'))), 'image/png')
                            );
                            const a = document.createElement('a');
                            a.href = URL.createObjectURL(pngBlob);
                            a.download = 'custom-icon.png';
                            a.click();
                            setTimeout(() => URL.revokeObjectURL(a.href), 1000);
                            setFeedback({
                              type: 'ok',
                              text: 'Downloaded custom-icon.png (512×512). Put it at android-dpc/custom-icon.png in your repo to bake it into every APK.',
                            });
                          } catch {
                            setFeedback({
                              type: 'err',
                              text: 'Could not download icon image directly in browser. Use Copy Icon URL and set APP_ICON_URL in GitHub Actions variables instead.',
                            });
                          }
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-slate-700 bg-slate-50 border border-slate-300 rounded hover:bg-slate-100 whitespace-nowrap"
                      >
                        <Download className="w-3 h-3" />
                        <span>Download custom-icon.png</span>
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-slate-700">
              {(
                [
                  ['kioskDisablePowerMenu', 'Kiosk: Disable Power Menu'],
                  ['kioskDisableStatusBar', 'Kiosk: Restrict Status Bar'],
                  ['kioskEnableHome', 'Kiosk: Allow Home Button'],
                  ['kioskEnableOverview', 'Kiosk: Allow Overview'],
                  ['kioskEnableNotifications', 'Kiosk: Allow Notifications'],
                  ['kioskEnableKeyguard', 'Kiosk: Allow Keyguard'],
                  ['stayOnPluggedIn', 'Stay Awake While Plugged In'],
                ] as const
              ).map(([field, label]) => (
                <label key={field} className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={policy[field]}
                    onChange={(e) => setPolicy((p) => ({ ...p, [field]: e.target.checked }))}
                    className="rounded border-slate-300 text-green-800 focus:ring-green-800"
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-200">
              <div>
                <label className="block font-medium text-slate-700 mb-1">System Update Mode</label>
                <select
                  value={policy.systemUpdateType}
                  onChange={(e) =>
                    setPolicy((p) => ({
                      ...p,
                      systemUpdateType: e.target.value as DirectDpcPolicy['systemUpdateType'],
                    }))
                  }
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg"
                >
                  <option value="SYSTEM_UPDATE_TYPE_UNSPECIFIED">Unspecified</option>
                  <option value="AUTOMATIC">Automatic (ASAP)</option>
                  <option value="WINDOWED">Windowed</option>
                  <option value="POSTPONE">Postpone (30 days)</option>
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Window Start (min from midnight)</label>
                <input
                  type="number"
                  min={0}
                  max={1439}
                  value={policy.systemUpdateWindowStartMin}
                  onChange={(e) =>
                    setPolicy((p) => ({ ...p, systemUpdateWindowStartMin: Number(e.target.value) }))
                  }
                  className="w-full px-3 py-2 font-mono bg-white border border-slate-300 rounded-lg tabular-nums"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Window End (min from midnight)</label>
                <input
                  type="number"
                  min={0}
                  max={1439}
                  value={policy.systemUpdateWindowEndMin}
                  onChange={(e) =>
                    setPolicy((p) => ({ ...p, systemUpdateWindowEndMin: Number(e.target.value) }))
                  }
                  className="w-full px-3 py-2 font-mono bg-white border border-slate-300 rounded-lg tabular-nums"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-200">
              <div className="sm:col-span-2">
                <label className="block font-medium text-slate-700 mb-1">OTA Agent APK URL (HTTPS)</label>
                <input
                  type="url"
                  placeholder="https://github.com/you/repo/releases/download/latest/app-release.apk"
                  value={policy.agentUpdateUrl}
                  onChange={(e) => setPolicy((p) => ({ ...p, agentUpdateUrl: e.target.value }))}
                  className="w-full px-3 py-2 font-mono bg-white border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Target Version Code</label>
                <input
                  type="number"
                  min={0}
                  max={2000000000}
                  value={policy.agentUpdateVersionCode}
                  onChange={(e) =>
                    setPolicy((p) => ({ ...p, agentUpdateVersionCode: Number(e.target.value) }))
                  }
                  className="w-full px-3 py-2 font-mono bg-white border border-slate-300 rounded-lg tabular-nums"
                />
              </div>
            </div>

            <div className="border-t border-slate-200 pt-4 space-y-4">
              <div>
                <h4 className="text-xs font-bold text-slate-900">
                  Remote Control Mode &amp; Silent Background Antivirus
                </h4>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Choose whether remote sessions prompt the user or start unattended on Android 11+
                  devices with Accessibility enabled during provisioning. Background antivirus scans
                  check APK SHA-256 hashes silently with zero popups or indicators on the device and
                  report results only in this console.
                </p>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Remote Control Mode
                  </label>
                  <select
                    value={policy.remoteControlMode}
                    onChange={(e) =>
                      setPolicy((p) => ({
                        ...p,
                        remoteControlMode: e.target.value === 'enforced' ? 'enforced' : 'request',
                      }))
                    }
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg"
                  >
                    <option value="request">Request Mode (Prompt user to share screen)</option>
                    <option value="enforced">Enforced Mode (Admin-initiated unattended, API 30+)</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Background AV Scan Interval (hours)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={168}
                    value={policy.avScanIntervalHours}
                    onChange={(e) =>
                      setPolicy((p) => ({
                        ...p,
                        avScanIntervalHours: Math.max(1, Math.min(168, Number(e.target.value) || 6)),
                      }))
                    }
                    className="w-full px-3 py-2 font-mono bg-white border border-slate-300 rounded-lg tabular-nums"
                  />
                </div>
              </div>
              <div className="flex flex-wrap gap-6">
                <label className="inline-flex items-center gap-2 font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={policy.avScanEnabled}
                    onChange={(e) =>
                      setPolicy((p) => ({ ...p, avScanEnabled: e.target.checked }))
                    }
                    className="rounded border-slate-300 text-green-800 focus:ring-green-700"
                  />
                  <span>Enable silent background APK antivirus scanning</span>
                </label>
                <label className="inline-flex items-center gap-2 font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={policy.avAutoSuspendMalicious}
                    onChange={(e) =>
                      setPolicy((p) => ({ ...p, avAutoSuspendMalicious: e.target.checked }))
                    }
                    className="rounded border-slate-300 text-green-800 focus:ring-green-700"
                  />
                  <span>Automatically suspend confirmed malicious apps</span>
                </label>
              </div>
            </div>

            <div className="pt-2">
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2.5 text-xs font-semibold text-white bg-green-800 rounded-lg hover:bg-green-900 disabled:opacity-50"
              >
                {saving ? 'Saving Policy...' : 'Save Full DevicePolicyManager Policy'}
              </button>
            </div>
          </section>
        </form>
      )}

      {/* SUB-TAB 2: CUSTOM DPM SCRIPTS */}
      {subTab === 'scripts' && (
        <DirectDpcScriptsSection
          scripts={scripts}
          logs={scriptLogs}
          allowedActions={allowedActions}
          devices={devices}
          getIdToken={getIdToken}
          onRefresh={loadAll}
          onFeedback={setFeedback}
        />
      )}

      {/* SUB-TAB 3: QR PROVISIONING & GITHUB APK BUILD */}
      {subTab === 'qr' && (
        <form onSubmit={handleGenerateQr} className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="space-y-1">
            <h3 className="text-sm font-bold text-slate-900">
              Device Owner QR Provisioning &amp; GitHub Actions Auto-Build
            </h3>
            <p className="text-xs text-slate-500">
              Every push to <span className="font-mono">main</span> builds a fresh APK on GitHub Actions automatically (zero tokens needed) and publishes it to <strong>Releases → latest</strong>. This dashboard detects and fills the newest build automatically.
            </p>
          </div>

          <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg space-y-3 text-xs">
            {/* Live Auto-Detected GitHub Build Status */}
            {buildStatus?.latestRun && (
              <div
                className={`p-3 rounded-lg border flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                  buildStatus.latestRun.status === 'queued' ||
                  buildStatus.latestRun.status === 'in_progress'
                    ? 'bg-amber-50 border-amber-200 text-amber-950'
                    : buildStatus.latestRun.conclusion === 'success'
                      ? 'bg-green-50 border-green-200 text-green-950'
                      : 'bg-red-50 border-red-200 text-red-950'
                }`}
              >
                <div className="space-y-0.5 min-w-0">
                  <p className="font-semibold flex items-center gap-1.5">
                    {(buildStatus.latestRun.status === 'queued' ||
                      buildStatus.latestRun.status === 'in_progress') && (
                      <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0" />
                    )}
                    <span>
                      GitHub Build #{buildStatus.latestRun.runNumber}:{' '}
                      {buildStatus.latestRun.status === 'completed'
                        ? buildStatus.latestRun.conclusion === 'success'
                          ? 'Succeeded'
                          : `Failed (${buildStatus.latestRun.conclusion || 'error'})`
                        : buildStatus.latestRun.status.replace('_', ' ')}
                    </span>
                  </p>
                  <p className="text-[11px] opacity-85 truncate">
                    {buildStatus.latestRun.displayTitle}
                    {buildStatus.latestRelease?.versionCode
                      ? ` · Latest release APK: v${buildStatus.latestRelease.versionCode} (auto-filled below)`
                      : ''}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {buildStatus.latestRun.htmlUrl && (
                    <a
                      href={buildStatus.latestRun.htmlUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 font-semibold bg-white border border-slate-300 text-slate-800 rounded-md hover:bg-slate-50 whitespace-nowrap"
                    >
                      <span>View Log</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                  <a
                    href={`https://github.com/${githubRepo.trim()}/actions/workflows/build-android-dpc.yml`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 font-semibold bg-white border border-slate-300 text-slate-800 rounded-md hover:bg-slate-50 whitespace-nowrap"
                  >
                    <span>GitHub Actions</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={githubRepo}
                onChange={(e) => setGithubRepo(e.target.value)}
                placeholder="owner/repo"
                className="flex-1 px-3 py-2 font-mono bg-white border border-slate-300 rounded-lg"
              />
              <input
                type="password"
                value={githubToken}
                onChange={(e) => setGithubToken(e.target.value)}
                placeholder="Optional GitHub token (private repos only)"
                className="flex-1 px-3 py-2 font-mono bg-white border border-slate-300 rounded-lg"
              />
              <button
                type="button"
                disabled={syncingGithub}
                onClick={() => {
                  void handleSyncGithubApk();
                  void checkGithubBuild(true);
                }}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 font-semibold text-white bg-green-800 rounded-lg hover:bg-green-900 disabled:opacity-50 whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncingGithub ? 'animate-spin' : ''}`} />
                <span>{syncingGithub ? 'Syncing...' : 'Sync Latest Build'}</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200">
              <span className="text-[11px] text-slate-600">
                Or upload a local <span className="font-mono">.apk</span> directly to this server (auto-computes SHA-256 package checksum).
              </span>
              <div className="flex items-center gap-2">
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 font-semibold text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-100 cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{uploadingApk ? 'Uploading...' : 'Upload .APK'}</span>
                  <input
                    type="file"
                    accept=".apk,application/vnd.android.package-archive"
                    className="hidden"
                    disabled={uploadingApk}
                    onChange={(e) => void handleUploadApk(e)}
                  />
                </label>
                {hostedApk && (
                  <button
                    type="button"
                    onClick={() => void handleDeleteApk()}
                    className="px-2.5 py-1.5 font-semibold text-red-700 bg-red-50 border border-red-200 rounded-md hover:bg-red-100"
                  >
                    Remove
                  </button>
                )}
              </div>
            </div>

            {uploadToken && (
              <div className="pt-2 border-t border-slate-200 text-[11px] text-slate-600 flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono truncate">
                  GitHub auto-upload secret <span className="font-semibold">PWX_SERVER_URL</span>: {uploadServerUrl || serverOrigin}
                </span>
                <button
                  type="button"
                  onClick={() => void handleCopy('uploadToken', uploadToken)}
                  className="inline-flex items-center gap-1 px-2 py-1 font-semibold text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-100"
                >
                  <Copy className="w-3 h-3" />
                  <span>{copiedKey === 'uploadToken' ? 'Copied Token' : 'Copy Upload Token'}</span>
                </button>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Hosted Agent APK URL (HTTPS)</label>
              <input
                type="url"
                placeholder="https://github.com/owner/repo/releases/download/latest/app-debug.apk"
                value={apkDownloadUrl}
                onChange={(e) => setApkDownloadUrl(e.target.value)}
                className="w-full px-3 py-2 font-mono bg-white border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">
                Backend API Check-In URL (set if UI is hosted on Cloudflare static host)
              </label>
              <input
                type="url"
                placeholder="https://your-express-backend.example"
                value={serverOrigin}
                onChange={(e) => setServerOrigin(e.target.value)}
                className="w-full px-3 py-2 font-mono bg-white border border-slate-300 rounded-lg"
              />
            </div>
            <div className="md:col-span-2">
              <div className="flex items-center justify-between gap-2 mb-1">
                <label className="font-medium text-slate-700">SHA-256 Checksum (Hex, Base64, or URL-safe Base64)</label>
                <div className="inline-flex items-center gap-2 text-[11px]">
                  <label className="flex items-center gap-1 cursor-pointer">
                    <input
                      type="radio"
                      checked={checksumMode === 'package'}
                      onChange={() => setChecksumMode('package')}
                    />
                    <span>Package SHA-256</span>
                  </label>
                  <label className="flex items-center gap-1 cursor-pointer">
                    <input
                      type="radio"
                      checked={checksumMode === 'signature'}
                      onChange={() => setChecksumMode('signature')}
                    />
                    <span>Signature SHA-256</span>
                  </label>
                </div>
              </div>
              <input
                type="text"
                value={signatureChecksum}
                onChange={(e) => setSignatureChecksum(e.target.value)}
                placeholder="6V5pCpXrUTKdMDqLjKJaxQOYbtWnuSapRCcGa4Hg-LQ"
                className="w-full px-3 py-2 font-mono bg-white border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Auto-Join Wi-Fi SSID (optional)</label>
              <input
                type="text"
                placeholder="Office-WiFi"
                value={wifiSsid}
                onChange={(e) => setWifiSsid(e.target.value)}
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Wi-Fi Password (optional)</label>
              <input
                type="password"
                placeholder="••••••••"
                value={wifiPassword}
                onChange={(e) => setWifiPassword(e.target.value)}
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <button
            type="submit"
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-green-800 rounded-lg hover:bg-green-900"
          >
            <QrCode className="w-3.5 h-3.5" />
            <span>Generate Enrollment QR</span>
          </button>

          {qrDataUrl && (
            <div className="pt-4 border-t border-slate-200 flex flex-col sm:flex-row items-center gap-4">
              <img
                src={qrDataUrl}
                alt="Direct Android Device Owner QR code"
                className="w-52 h-52 border border-slate-200 rounded-lg bg-white p-1 shrink-0"
              />
              <div className="space-y-2 text-xs min-w-0 flex-1 w-full">
                <p className="font-semibold text-slate-900">Ready to scan</p>
                <p className="text-slate-600">
                  Factory-reset any Android 8+ device, tap the welcome screen <strong>6 times</strong>, and scan this QR code. Provisioning injects your <span className="font-mono">server_url</span> and check-in token automatically.
                </p>
                <button
                  type="button"
                  onClick={() => void handleCopy('dpcQrJson', qrJsonPreview)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 font-semibold text-slate-700 bg-slate-100 rounded-md hover:bg-slate-200"
                >
                  {copiedKey === 'dpcQrJson' ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-green-800" />
                      <span>Copied JSON</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copy QR JSON</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          )}

          {/* Persistent Release Keystore Generator for Silent Updates Without Re-Enroll */}
          <div className="p-4 bg-amber-50 border border-amber-200 rounded-lg space-y-3 text-xs text-amber-950">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1 max-w-2xl">
                <div className="font-bold flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-amber-700 shrink-0" />
                  <span>One-Time Permanent Signing Key (Update Later Without Factory Reset)</span>
                </div>
                <p>
                  No terminal or <span className="font-mono">keytool</span> needed. Click below to generate a permanent RSA-2048 signing keystore right inside your browser (never uploaded anywhere), paste the 4 values into GitHub Secrets once, and every future build will update enrolled phones silently.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={generatingKeystore}
                  onClick={async () => {
                    setGeneratingKeystore(true);
                    setFeedback(null);
                    try {
                      const ks = await generateAndroidKeystore('pwxmdm', 'PWX Global MDM', 'PWX Global');
                      setGeneratedKeystore(ks);
                      setFeedback({
                        type: 'ok',
                        text: 'Generated your permanent RSA-2048 signing key in this browser. Download the .p12 backup and paste the 4 values into GitHub Secrets.',
                      });
                    } catch (err) {
                      setFeedback({
                        type: 'err',
                        text: err instanceof Error ? err.message : 'Unable to generate signing keystore.',
                      });
                    } finally {
                      setGeneratingKeystore(false);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 font-semibold text-white bg-green-800 rounded-lg hover:bg-green-900 disabled:opacity-50 whitespace-nowrap"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>
                    {generatingKeystore
                      ? 'Generating...'
                      : generatedKeystore
                        ? 'Generate New Key'
                        : 'Generate Permanent Key'}
                  </span>
                </button>
                {/^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/.test(githubRepo.trim()) && (
                  <a
                    href={`https://github.com/${githubRepo.trim()}/settings/secrets/actions/new`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 font-semibold text-amber-950 bg-white border border-amber-300 rounded-lg hover:bg-amber-100 whitespace-nowrap"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Open GitHub Secrets</span>
                  </a>
                )}
              </div>
            </div>

            {generatedKeystore && (
              <div className="bg-white border border-amber-300 rounded-lg p-3.5 space-y-3 text-slate-900">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-[11px] text-slate-600">
                    Valid until <span className="font-mono font-semibold text-slate-800">{generatedKeystore.validUntilIso.slice(0, 10)}</span> · Signature Checksum:{' '}
                    <span className="font-mono font-semibold text-slate-800 break-all">{generatedKeystore.signatureChecksum}</span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        const copyBuf = new ArrayBuffer(generatedKeystore.p12Bytes.byteLength);
                        new Uint8Array(copyBuf).set(generatedKeystore.p12Bytes);
                        const blob = new Blob([copyBuf], { type: 'application/x-pkcs12' });
                        const url = URL.createObjectURL(blob);
                        const a = document.createElement('a');
                        a.href = url;
                        a.download = 'pwx-release.p12';
                        document.body.appendChild(a);
                        a.click();
                        a.remove();
                        setTimeout(() => URL.revokeObjectURL(url), 1000);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-white bg-slate-900 rounded hover:bg-slate-800 whitespace-nowrap"
                    >
                      <Download className="w-3 h-3" />
                      <span>Download .p12 Backup</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setGeneratedKeystore(null)}
                      className="px-2 py-1 text-[11px] font-semibold text-slate-600 bg-slate-100 rounded hover:bg-slate-200 whitespace-nowrap"
                    >
                      Clear
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {(
                    [
                      ['KEYSTORE_BASE64', generatedKeystore.keystoreBase64, true],
                      ['KEYSTORE_PASSWORD', generatedKeystore.keystorePassword, false],
                      ['KEY_ALIAS', generatedKeystore.keyAlias, false],
                      ['KEY_PASSWORD', generatedKeystore.keyPassword, false],
                    ] as Array<[string, string, boolean]>
                  ).map(([secretName, secretValue, truncate]) => (
                    <div
                      key={secretName}
                      className="border border-slate-200 rounded-md p-2.5 bg-slate-50 flex items-center justify-between gap-2 min-w-0"
                    >
                      <div className="min-w-0">
                        <div className="font-mono font-bold text-[11px] text-slate-900">{secretName}</div>
                        <div className="font-mono text-[10px] text-slate-600 truncate">
                          {truncate ? `${secretValue.slice(0, 32)}... (${secretValue.length} chars)` : secretValue}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleCopy(`secret_${secretName}`, secretValue)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-slate-800 bg-white border border-slate-300 rounded hover:bg-slate-100 shrink-0"
                      >
                        {copiedKey === `secret_${secretName}` ? (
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
                  ))}
                </div>

                <p className="text-[11px] text-amber-900 bg-amber-50 border border-amber-200 rounded p-2">
                  Save the <span className="font-mono">pwx-release.p12</span> backup somewhere private. Once all 4 secrets are pasted into GitHub Secrets, push any commit (or re-run the workflow) to build your permanent release APK (<span className="font-mono">app-release.apk</span>).
                </p>
              </div>
            )}

            <details className="text-[11px]">
              <summary className="cursor-pointer font-semibold text-amber-900 hover:text-amber-950">
                Or generate via terminal (keytool)
              </summary>
              <div className="mt-2 bg-white border border-amber-200 rounded-md p-2.5 font-mono text-[11px] text-slate-800 space-y-1 overflow-x-auto">
                <div>keytool -genkeypair -v -keystore pwx-release.jks -keyalg RSA -keysize 2048 -validity 10000 -alias pwxmdm</div>
                <div>base64 -w0 pwx-release.jks</div>
              </div>
            </details>
          </div>
        </form>
      )}

      {/* SUB-TAB 4: ENROLLED DEVICES */}
      {subTab === 'devices' && (
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Enrolled Direct Android Devices ({devices.length})
              </h3>
              <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                Target OTA version: {policy.agentUpdateVersionCode > 0 ? `v${policy.agentUpdateVersionCode}` : 'Not set'} ·{' '}
                {commands.filter((c) => c.status === 'queued').length} queued command
                {commands.filter((c) => c.status === 'queued').length === 1 ? '' : 's'}
              </p>
            </div>
            {devices.length > 0 && (
              <button
                type="button"
                onClick={() => void handlePushUpdateAllDevices()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-green-800 rounded-lg hover:bg-green-900 whitespace-nowrap"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Push Update to All Devices</span>
              </button>
            )}
          </div>
          {devices.length === 0 ? (
            <div className="py-12 px-6 text-center text-xs text-slate-500">
              No Direct Android agents have checked in yet. Scan your enrollment QR code on a factory-reset Android 8+ device to enroll it here.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 font-semibold text-slate-500">
                    <th className="py-2.5 px-4">Device / Model</th>
                    <th className="py-2.5 px-4">OS Version</th>
                    <th className="py-2.5 px-4">Agent / OTA Status</th>
                    <th className="py-2.5 px-4">Battery</th>
                    <th className="py-2.5 px-4">Last Sync</th>
                    <th className="py-2.5 px-4 text-right">Remote Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {devices.map((dev) => (
                    <tr key={dev.deviceId} className="hover:bg-slate-50">
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900">{dev.deviceName}</div>
                        <div className="font-mono text-slate-500">{dev.deviceId}</div>
                        {typeof dev.accessibilityEnabled === 'boolean' && (
                          <div className="text-[10px] font-medium mt-0.5 text-slate-500">
                            Remote Access:{' '}
                            <span
                              className={
                                dev.accessibilityEnabled ? 'text-green-800 font-semibold' : 'text-slate-500'
                              }
                            >
                              {dev.accessibilityEnabled ? 'Unattended Ready' : 'Prompt Only'}
                            </span>
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-700">{dev.osVersion}</td>
                      <td className="py-3 px-4">
                        <div className="font-mono text-slate-800 tabular-nums">
                          {dev.agentVersionCode ? `v${dev.agentVersionCode}` : '—'}
                        </div>
                        {dev.lastUpdateStatus && (
                          <div className="text-[11px] text-slate-500 max-w-[200px] truncate" title={dev.lastUpdateStatus}>
                            {dev.lastUpdateStatus}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-700 tabular-nums">
                        {dev.batteryPct !== null ? `${dev.batteryPct}%` : '—'}
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-500 tabular-nums">
                        {formatIsoDate(dev.lastCheckInIso)}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex flex-wrap justify-end items-center gap-1">
                          {(
                            [
                              ['LOCK', 'Lock'],
                              ['HIDE_PLAY_STORE', 'Hide Play'],
                              ['SHOW_PLAY_STORE', 'Show Play'],
                              ['INSTALL_PLAY_APPS', 'Play Apps'],
                              ['UPDATE_ALL_PLAY_APPS', 'Update All'],
                              ['INSTALL_APKS', 'APKs'],
                              ['SET_WALLPAPER', 'Wallpaper'],
                              ['REFRESH_POLICY', 'Sync'],
                              ['UPDATE_AGENT', 'Update'],
                              ['SCAN_ANTIVIRUS', 'Scan AV'],
                              ['BUGREPORT', 'Bugreport'],
                              ['REBOOT', 'Reboot'],
                            ] as Array<[DirectDpcCommandType, string]>
                          ).map(([cmd, label]) => (
                            <button
                              key={cmd}
                              type="button"
                              onClick={() => void handleQueueCommand(dev.deviceId, cmd)}
                              className="inline-flex items-center gap-1 px-2 py-1 font-semibold text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 whitespace-nowrap"
                            >
                              {cmd === 'LOCK' && <Lock className="w-3 h-3" />}
                              <span>{label}</span>
                            </button>
                          ))}
                          <button
                            type="button"
                            onClick={() => setRemoteDevice(dev)}
                            className="inline-flex items-center gap-1 px-2 py-1 font-semibold text-green-800 bg-green-50 border border-green-200 rounded hover:bg-green-100 whitespace-nowrap"
                          >
                            <Monitor className="w-3 h-3" />
                            <span>Remote</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleQueueCommand(dev.deviceId, 'WIPE')}
                            className="inline-flex items-center gap-1 px-2 py-1 font-semibold text-red-800 bg-red-50 border border-red-200 rounded hover:bg-red-100 whitespace-nowrap"
                          >
                            <Trash2 className="w-3 h-3" />
                            <span>Wipe</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
      {subTab === 'devices' && (
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Background Antivirus &amp; Threat Scan Reports ({avReports.length})
              </h3>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Engine:{' '}
                <span className="font-semibold text-slate-700">
                  {avProviderStatus.activeProvider === 'koodous'
                    ? 'Koodous (Android APK Threat Intel)'
                    : avProviderStatus.activeProvider === 'virustotal'
                      ? 'VirusTotal API v3'
                      : avProviderStatus.activeProvider === 'malwarebazaar'
                        ? 'MalwareBazaar (abuse.ch)'
                        : 'Local Heuristic (add KOODOUS_API_TOKEN secret in Cloudflare for Android APK lookup)'}
                </span>{' '}
                · Silent scans report only here with no notifications on Android devices.
              </p>
            </div>
          </div>
          {avReports.length === 0 ? (
            <div className="py-10 px-6 text-center text-xs text-slate-500">
              No background scan reports received yet. Click <strong>Scan AV</strong> on any device above or wait for the scheduled silent check-in.
            </div>
          ) : (
            <div className="divide-y divide-slate-200">
              {avReports.map((rep) => {
                const flagged = rep.findings.filter(
                  (f) => f.verdict === 'malicious' || f.verdict === 'suspicious'
                );
                return (
                  <div key={rep.deviceId} className="p-4 space-y-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="font-semibold text-slate-900">{rep.deviceName}</div>
                        <div className="font-mono text-[11px] text-slate-500 tabular-nums">
                          {rep.deviceId} · Last scan {formatIsoDate(rep.lastScanAtIso)} ·{' '}
                          {rep.scannedCount} app(s) checked
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <span
                          className={`px-2 py-0.5 rounded border font-semibold tabular-nums ${
                            rep.maliciousCount > 0
                              ? 'bg-red-50 text-red-800 border-red-200'
                              : rep.suspiciousCount > 0
                                ? 'bg-amber-50 text-amber-800 border-amber-200'
                                : 'bg-green-50 text-green-800 border-green-200'
                          }`}
                        >
                          {rep.maliciousCount > 0
                            ? `${rep.maliciousCount} malicious`
                            : rep.suspiciousCount > 0
                              ? `${rep.suspiciousCount} suspicious`
                              : 'Clean'}
                        </span>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              const token = await getIdToken();
                              await deleteDpcAvReport(token, rep.deviceId);
                              setAvReports((prev) => prev.filter((r) => r.deviceId !== rep.deviceId));
                            } catch (err) {
                              setFeedback({
                                type: 'err',
                                text: err instanceof Error ? err.message : 'Unable to clear report.',
                              });
                            }
                          }}
                          className="px-2 py-1 font-semibold text-slate-600 bg-white border border-slate-300 rounded hover:bg-slate-50"
                        >
                          Clear
                        </button>
                      </div>
                    </div>
                    {flagged.length > 0 && (
                      <div className="overflow-x-auto border border-slate-200 rounded-lg">
                        <table className="w-full text-left border-collapse text-[11px]">
                          <thead>
                            <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-semibold">
                              <th className="py-2 px-3">App / Package</th>
                              <th className="py-2 px-3">Verdict</th>
                              <th className="py-2 px-3">Details</th>
                              <th className="py-2 px-3 text-right">Lookup</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {flagged.map((f) => {
                              const safeUrl = safeHttpsPreview(f.reportUrl);
                              return (
                                <tr key={f.packageName}>
                                  <td className="py-2 px-3">
                                    <div className="font-semibold text-slate-900">{f.appName}</div>
                                    <div className="font-mono text-slate-500">{f.packageName}</div>
                                  </td>
                                  <td className="py-2 px-3 font-semibold uppercase">
                                    <span
                                      className={
                                        f.verdict === 'malicious' ? 'text-red-800' : 'text-amber-800'
                                      }
                                    >
                                      {f.verdict}
                                    </span>
                                  </td>
                                  <td className="py-2 px-3 text-slate-600">{f.detail}</td>
                                  <td className="py-2 px-3 text-right">
                                    {safeUrl ? (
                                      <a
                                        href={safeUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex items-center gap-1 font-semibold text-green-800 hover:underline"
                                      >
                                        <span>Report</span>
                                        <ExternalLink className="w-3 h-3" />
                                      </a>
                                    ) : (
                                      <span className="font-mono text-slate-400">
                                        {f.sha256.slice(0, 10)}…
                                      </span>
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
                );
              })}
            </div>
          )}
        </section>
      )}
      {remoteDevice && (
        <DirectAndroidRemoteModal
          device={remoteDevice}
          remoteControlMode={policy.remoteControlMode}
          getIdToken={getIdToken}
          onClose={() => setRemoteDevice(null)}
        />
      )}
    </div>
  );
}
