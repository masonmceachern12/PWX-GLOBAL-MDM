import React, { useCallback, useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  ExternalLink,
  Laptop,
  Lock,
  Monitor,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Sliders,
  Smartphone,
  Store,
  Terminal,
  Trash2,
} from 'lucide-react';
import firebaseConfig from '../../firebase-applet-config.json';
import { useAuth } from '../context/AuthContext';
import {
  androidPolicyRecordToConfig,
  authorizeAndroidMdm,
  bindAndroidEnterprise,
  createAndroidEnrollmentToken,
  createAndroidSignupUrl,
  defaultAndroidPolicyConfig,
  fetchMdmCheckinDevices,
  fetchMdmCheckinToken,
  generateAppleMobileConfig,
  generateWindowsEnrollmentScript,
  getCachedAndroidMdmToken,
  issueAndroidDeviceCommand,
  LENOVO_OEMCONFIG_PACKAGE,
  listAndroidDevices,
  listAndroidEnterprises,
  listAndroidPolicies,
  MICROSOFT_LAUNCHER_PACKAGE,
  upsertAndroidPolicy,
  wipeAndroidDevice,
  type AndroidCommandType,
  type AndroidDevice,
  type AndroidEnterprise,
  type AndroidPolicyConfig,
  type AndroidPolicyRecord,
  type MdmCheckinRecord,
} from '../services/mdmApiService';
import { formatIsoDate } from '../services/chromeAdminService';
import { GoogleSignInButton } from './GoogleSignInButton';
import {
  ManagedPlayIframeModal,
  type ManagedPlayTargetBucket,
} from './ManagedPlayIframeModal';
import { DirectAndroidMdmPanel } from './DirectAndroidMdmPanel';
import { LinuxMdmPanel } from './LinuxMdmPanel';

type ApiTab = 'direct-android' | 'android' | 'apple' | 'windows' | 'linux' | 'checkin';

const ANDROID_ENABLE_URL = `https://console.cloud.google.com/apis/library/androidmanagement.googleapis.com?project=${firebaseConfig.projectId}`;
const ENTERPRISE_STORAGE_KEY = 'pwx_android_mdm_enterprise';
const SIGNUP_URL_NAME_STORAGE_KEY = 'pwx_android_signup_url_name';
const PENDING_ENTERPRISE_TOKEN_KEY = 'pwx_android_pending_enterprise_token';

function extractEnterpriseToken(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.includes('enterpriseToken=')) {
    try {
      const url = new URL(trimmed);
      return url.searchParams.get('enterpriseToken')?.trim() || trimmed;
    } catch {
      const match = trimmed.match(/enterpriseToken=([^&\s]+)/);
      if (match?.[1]) return decodeURIComponent(match[1]);
    }
  }
  return trimmed;
}

function triggerDownload(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function MdmApisView() {
  const { user } = useAuth();
  const [tab, setTab] = useState<ApiTab>('android');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Android Management API state (token in memory only)
  const [androidToken, setAndroidToken] = useState<string | null>(() => getCachedAndroidMdmToken());
  const [authorizingAndroid, setAuthorizingAndroid] = useState(false);
  const [androidBusy, setAndroidBusy] = useState(false);
  const [androidError, setAndroidError] = useState<string | null>(null);
  const [enterprises, setEnterprises] = useState<AndroidEnterprise[]>([]);
  const [selectedEnterprise, setSelectedEnterprise] = useState<string>(() => {
    try {
      return localStorage.getItem(ENTERPRISE_STORAGE_KEY) || '';
    } catch {
      return '';
    }
  });
  const [signupUrlName, setSignupUrlName] = useState<string>(() => {
    try {
      return localStorage.getItem(SIGNUP_URL_NAME_STORAGE_KEY) || '';
    } catch {
      return '';
    }
  });
  const [signupUrl, setSignupUrl] = useState('');
  const [enterpriseTokenInput, setEnterpriseTokenInput] = useState<string>(() => {
    try {
      if (typeof window !== 'undefined') {
        const fromUrl = new URLSearchParams(window.location.search).get('enterpriseToken');
        if (fromUrl) return fromUrl;
      }
      return sessionStorage.getItem(PENDING_ENTERPRISE_TOKEN_KEY) || '';
    } catch {
      return '';
    }
  });
  const [enterpriseDisplayName, setEnterpriseDisplayName] = useState('PWX Global Android MDM');

  const [androidDevices, setAndroidDevices] = useState<AndroidDevice[]>([]);
  const [androidPolicies, setAndroidPolicies] = useState<AndroidPolicyRecord[]>([]);
  const [selectedPolicyName, setSelectedPolicyName] = useState('');
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [enrollmentTokenValue, setEnrollmentTokenValue] = useState('');
  const [enrollmentExpiry, setEnrollmentExpiry] = useState('');

  const [policyForm, setPolicyForm] = useState<AndroidPolicyConfig>(() =>
    defaultAndroidPolicyConfig('default')
  );
  const [forceAppsInput, setForceAppsInput] = useState('');
  const [blockedAppsInput, setBlockedAppsInput] = useState('');
  const [availableAppsInput, setAvailableAppsInput] = useState('');
  const [showRawPolicyJson, setShowRawPolicyJson] = useState(false);
  const [playModalOpen, setPlayModalOpen] = useState(false);
  const [playModalMode, setPlayModalMode] = useState<'store' | 'mcm'>('store');
  const [playModalPackage, setPlayModalPackage] = useState<string | undefined>(undefined);
  const [playModalTitle, setPlayModalTitle] = useState<string | undefined>(undefined);
  const [playModalBucket, setPlayModalBucket] = useState<ManagedPlayTargetBucket>('force');

  const openPlayPicker = useCallback((bucket: ManagedPlayTargetBucket) => {
    setPlayModalMode('store');
    setPlayModalPackage(undefined);
    setPlayModalTitle(undefined);
    setPlayModalBucket(bucket);
    setPlayModalOpen(true);
  }, []);

  const openManagedConfigEditor = useCallback((pkg: string, title?: string) => {
    setPlayModalMode('mcm');
    setPlayModalPackage(pkg);
    setPlayModalTitle(title);
    setPlayModalOpen(true);
  }, []);

  const handleConfigUpdated = useCallback((pkg: string, mcmId: string, configName?: string) => {
    setPolicyForm((prev) => ({
      ...prev,
      appManagedConfigTemplates: {
        ...prev.appManagedConfigTemplates,
        [pkg]: mcmId,
      },
      ...(pkg === LENOVO_OEMCONFIG_PACKAGE
        ? { lenovoOemConfigEnabled: true, lenovoOemConfigTemplateId: mcmId }
        : {}),
    }));
    setFeedback({
      type: 'ok',
      text: `Linked Managed Configuration ${configName ? `"${configName}" ` : ''}(${mcmId}) to ${pkg}. Click Save Policy to push it.`,
    });
  }, []);

  const handleSelectManagedPlayApp = useCallback(
    (packageName: string, bucket: ManagedPlayTargetBucket) => {
      const splitList = (raw: string) =>
        raw
          .split(/[\n,]+/)
          .map((s) => s.trim())
          .filter(Boolean);
      const withoutPkg = (raw: string) => splitList(raw).filter((p) => p !== packageName);
      const withPkg = (raw: string) => {
        const current = withoutPkg(raw);
        return [...current, packageName].join(', ');
      };

      if (bucket === 'kiosk') {
        setPolicyForm((prev) => ({ ...prev, kioskPackageName: packageName }));
        setForceAppsInput((prev) => withoutPkg(prev).join(', '));
        setBlockedAppsInput((prev) => withoutPkg(prev).join(', '));
        setAvailableAppsInput((prev) => withoutPkg(prev).join(', '));
      } else if (bucket === 'force') {
        setForceAppsInput((prev) => withPkg(prev));
        setBlockedAppsInput((prev) => withoutPkg(prev).join(', '));
        setAvailableAppsInput((prev) => withoutPkg(prev).join(', '));
      } else if (bucket === 'available') {
        setAvailableAppsInput((prev) => withPkg(prev));
        setForceAppsInput((prev) => withoutPkg(prev).join(', '));
        setBlockedAppsInput((prev) => withoutPkg(prev).join(', '));
      } else if (bucket === 'blocked') {
        setBlockedAppsInput((prev) => withPkg(prev));
        setForceAppsInput((prev) => withoutPkg(prev).join(', '));
        setAvailableAppsInput((prev) => withoutPkg(prev).join(', '));
      }
    },
    []
  );

  const loadPolicyIntoEditor = useCallback((record: AndroidPolicyRecord) => {
    const config = androidPolicyRecordToConfig(record);
    setPolicyForm(config);
    setForceAppsInput(config.forceInstallPackages.join(', '));
    setBlockedAppsInput(config.blockedPackages.join(', '));
    setAvailableAppsInput(config.availablePackages.join(', '));
    setSelectedPolicyName(record.name);
  }, []);

  const resetPolicyEditor = useCallback(() => {
    setPolicyForm(defaultAndroidPolicyConfig('default'));
    setForceAppsInput('');
    setBlockedAppsInput('');
    setAvailableAppsInput('');
    setSelectedPolicyName('');
  }, []);

  // Apple .mobileconfig state
  const [appleBusy, setAppleBusy] = useState(false);
  const [appleForm, setAppleForm] = useState({
    organization: 'PWX Global',
    displayName: 'PWX Global MDM Baseline',
    identifierPrefix: 'com.pwxglobal.mdm',
    requirePasscode: true,
    minPasscodeLength: 6,
    maxInactivityMinutes: 5,
    disableCamera: false,
    disableAppInstall: false,
    requireEncryptedBackup: true,
    wifiSsid: '',
    wifiPassword: '',
    mdmServerUrl: '',
    apnsTopic: '',
  });

  // Windows & Universal Check-in state
  const [checkinToken, setCheckinToken] = useState('');
  const [checkinUrl, setCheckinUrl] = useState('');
  const [checkedInDevices, setCheckedInDevices] = useState<MdmCheckinRecord[]>([]);
  const [loadingCheckin, setLoadingCheckin] = useState(false);
  const [enforceWinLock, setEnforceWinLock] = useState(true);
  const [winLockMinutes, setWinLockMinutes] = useState(10);
  const [downloadingWinScript, setDownloadingWinScript] = useState(false);

  const handleCopy = async (key: string, value: string) => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2000);
    } catch {
      // Ignore clipboard error
    }
  };

  // Capture ?enterpriseToken=... automatically after Google Enterprise signup redirect
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const token = params.get('enterpriseToken');
    if (token) {
      setEnterpriseTokenInput(token);
      setTab('android');
      try {
        sessionStorage.setItem(PENDING_ENTERPRISE_TOKEN_KEY, token);
      } catch {
        // Ignore storage error
      }
      setFeedback({
        type: 'ok',
        text: 'Enterprise token captured from Google! Click Connect Android API (if needed), then click Complete Enterprise Binding.',
      });
    }
  }, []);

  const loadAndroidData = useCallback(async (token: string, enterpriseName?: string) => {
    setAndroidBusy(true);
    setAndroidError(null);
    try {
      const list = await listAndroidEnterprises(token);
      setEnterprises(list);
      const activeEnt = enterpriseName || selectedEnterprise || list[0]?.name || '';
      if (activeEnt) {
        setSelectedEnterprise(activeEnt);
        try {
          localStorage.setItem(ENTERPRISE_STORAGE_KEY, activeEnt);
        } catch {
          // Ignore storage error
        }
        const [devs, pols] = await Promise.all([
          listAndroidDevices(token, activeEnt),
          listAndroidPolicies(token, activeEnt),
        ]);
        setAndroidDevices(devs);
        setAndroidPolicies(pols);
        if (pols.length > 0 && !selectedPolicyName) {
          loadPolicyIntoEditor(pols[0]);
        }
      }
    } catch (err) {
      setAndroidError(err instanceof Error ? err.message : 'Unable to load Android Management API.');
    } finally {
      setAndroidBusy(false);
    }
  }, [selectedEnterprise, selectedPolicyName, loadPolicyIntoEditor]);

  const handleAuthorizeAndroid = async () => {
    setAuthorizingAndroid(true);
    setAndroidError(null);
    setFeedback(null);
    try {
      const token = await authorizeAndroidMdm();
      setAndroidToken(token);
      await loadAndroidData(token);
    } catch (err) {
      setAndroidError(
        err instanceof Error ? err.message : 'Unable to authorize Android Management API.'
      );
    } finally {
      setAuthorizingAndroid(false);
    }
  };

  const handleCreateSignupUrl = async () => {
    if (!androidToken) return;
    setAndroidBusy(true);
    setAndroidError(null);
    try {
      const callbackUrl = window.location.origin;
      const result = await createAndroidSignupUrl(androidToken, callbackUrl);
      setSignupUrlName(result.name);
      setSignupUrl(result.url);
      try {
        localStorage.setItem(SIGNUP_URL_NAME_STORAGE_KEY, result.name);
      } catch {
        // Ignore storage error
      }
      setFeedback({
        type: 'ok',
        text: 'Generated Google Android Enterprise signup URL. Open it, click Continue, and you will be redirected straight back here to finish binding.',
      });
    } catch (err) {
      setAndroidError(err instanceof Error ? err.message : 'Unable to create signup URL.');
    } finally {
      setAndroidBusy(false);
    }
  };

  const handleBindEnterprise = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedToken = extractEnterpriseToken(enterpriseTokenInput);
    if (!androidToken || !signupUrlName || !cleanedToken) return;
    setAndroidBusy(true);
    setAndroidError(null);
    try {
      const ent = await bindAndroidEnterprise(androidToken, {
        signupUrlName,
        enterpriseToken: cleanedToken,
        displayName: enterpriseDisplayName,
      });
      setSelectedEnterprise(ent.name);
      try {
        localStorage.setItem(ENTERPRISE_STORAGE_KEY, ent.name);
        localStorage.removeItem(SIGNUP_URL_NAME_STORAGE_KEY);
        sessionStorage.removeItem(PENDING_ENTERPRISE_TOKEN_KEY);
      } catch {
        // Ignore storage error
      }
      if (typeof window !== 'undefined' && window.location.search.includes('enterpriseToken=')) {
        const cleanUrl = new URL(window.location.href);
        cleanUrl.searchParams.delete('enterpriseToken');
        window.history.replaceState({}, '', cleanUrl.pathname + cleanUrl.search + cleanUrl.hash);
      }
      setEnterpriseTokenInput('');
      setSignupUrl('');
      setSignupUrlName('');
      setFeedback({ type: 'ok', text: `Bound Android Enterprise ${ent.name}.` });
      await loadAndroidData(androidToken, ent.name);
    } catch (err) {
      setAndroidError(err instanceof Error ? err.message : 'Unable to bind Android Enterprise.');
    } finally {
      setAndroidBusy(false);
    }
  };

  const handleSaveAndroidPolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!androidToken || !selectedEnterprise) return;
    setAndroidBusy(true);
    setAndroidError(null);
    setFeedback(null);
    try {
      const parsePackageList = (raw: string) =>
        raw
          .split(/[\n,]+/)
          .map((s) => s.trim())
          .filter(Boolean);
      const saved = await upsertAndroidPolicy(androidToken, selectedEnterprise, {
        ...policyForm,
        forceInstallPackages: parsePackageList(forceAppsInput),
        blockedPackages: parsePackageList(blockedAppsInput),
        availablePackages: parsePackageList(availableAppsInput),
      });
      setSelectedPolicyName(saved.name);
      setFeedback({ type: 'ok', text: `Saved Android policy ${saved.name}.` });
      const pols = await listAndroidPolicies(androidToken, selectedEnterprise);
      setAndroidPolicies(pols);
    } catch (err) {
      setAndroidError(err instanceof Error ? err.message : 'Unable to save Android policy.');
    } finally {
      setAndroidBusy(false);
    }
  };

  const handleGenerateQrToken = async () => {
    if (!androidToken || !selectedEnterprise) return;
    const targetPolicy = selectedPolicyName || `${selectedEnterprise}/policies/${policyForm.id || 'default'}`;
    setAndroidBusy(true);
    setAndroidError(null);
    setFeedback(null);
    try {
      const result = await createAndroidEnrollmentToken(
        androidToken,
        selectedEnterprise,
        targetPolicy
      );
      setEnrollmentTokenValue(result.value);
      setEnrollmentExpiry(result.expirationTimestamp || '');
      if (result.qrCode) {
        const dataUrl = await QRCode.toDataURL(result.qrCode, {
          width: 240,
          margin: 2,
          color: { dark: '#0f172a', light: '#ffffff' },
        });
        setQrDataUrl(dataUrl);
      }
      setFeedback({
        type: 'ok',
        text: 'Generated Android enrollment QR code. On a factory-reset Android phone, tap the welcome screen 6 times and scan.',
      });
    } catch (err) {
      setAndroidError(err instanceof Error ? err.message : 'Unable to create enrollment QR token.');
    } finally {
      setAndroidBusy(false);
    }
  };

  const handleAndroidCommand = async (deviceName: string, cmd: AndroidCommandType) => {
    if (!androidToken) return;
    setAndroidBusy(true);
    setAndroidError(null);
    setFeedback(null);
    try {
      await issueAndroidDeviceCommand(
        androidToken,
        deviceName,
        cmd,
        cmd === 'START_LOST_MODE'
          ? { lostModeMessage: 'This device is managed by PWX Global. Please return it.' }
          : undefined
      );
      setFeedback({ type: 'ok', text: `Sent ${cmd.replace(/_/g, ' ')} command.` });
    } catch (err) {
      setAndroidError(err instanceof Error ? err.message : 'Unable to send Android command.');
    } finally {
      setAndroidBusy(false);
    }
  };

  const handleWipeAndroid = async (deviceName: string) => {
    if (!androidToken) return;
    setAndroidBusy(true);
    setAndroidError(null);
    setFeedback(null);
    try {
      await wipeAndroidDevice(androidToken, deviceName, false);
      setFeedback({ type: 'ok', text: `Issued remote wipe for ${deviceName}.` });
      await loadAndroidData(androidToken, selectedEnterprise);
    } catch (err) {
      setAndroidError(err instanceof Error ? err.message : 'Unable to wipe Android device.');
    } finally {
      setAndroidBusy(false);
    }
  };

  const handleDownloadAppleProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setAppleBusy(true);
    setFeedback(null);
    try {
      const idToken = await user.getIdToken();
      const xml = await generateAppleMobileConfig(idToken, appleForm);
      triggerDownload(
        'pwx-global-mdm.mobileconfig',
        xml,
        'application/x-apple-aspen-config'
      );
      setFeedback({
        type: 'ok',
        text: 'Downloaded pwx-global-mdm.mobileconfig. Open it on iOS or macOS to install the baseline policy profile.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to generate Apple profile.',
      });
    } finally {
      setAppleBusy(false);
    }
  };

  const loadCheckinInfo = useCallback(async () => {
    if (!user) return;
    setLoadingCheckin(true);
    try {
      const idToken = await user.getIdToken();
      const [tokenRes, devs] = await Promise.all([
        fetchMdmCheckinToken(idToken),
        fetchMdmCheckinDevices(idToken),
      ]);
      setCheckinToken(tokenRes.token);
      setCheckinUrl(tokenRes.checkinUrl);
      setCheckedInDevices(devs);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to load check-in API credentials.',
      });
    } finally {
      setLoadingCheckin(false);
    }
  }, [user]);

  useEffect(() => {
    if ((tab === 'windows' || tab === 'checkin') && !checkinToken) {
      void loadCheckinInfo();
    }
  }, [tab, checkinToken, loadCheckinInfo]);

  const handleDownloadWindowsScript = async () => {
    if (!user) return;
    setDownloadingWinScript(true);
    setFeedback(null);
    try {
      const idToken = await user.getIdToken();
      const script = await generateWindowsEnrollmentScript(idToken, {
        serverOrigin: window.location.origin,
        enforceScreenLock: enforceWinLock,
        screenLockMinutes: winLockMinutes,
      });
      triggerDownload('pwx-global-enroll.ps1', script, 'text/plain;charset=utf-8');
      setFeedback({
        type: 'ok',
        text: 'Downloaded pwx-global-enroll.ps1. Run it in Administrator PowerShell to enroll and report compliance.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to generate Windows script.',
      });
    } finally {
      setDownloadingWinScript(false);
    }
  };

  const sampleCurl = `curl -X POST "${checkinUrl || `${window.location.origin}/api/mdm/checkin`}" \\
  -H "Authorization: Bearer ${checkinToken || '<CHECKIN_TOKEN>'}" \\
  -H "Content-Type: application/json" \\
  -d '{
    "deviceId": "WIN-SERIAL-001",
    "deviceName": "FINANCE-LAPTOP-01",
    "platform": "Windows",
    "osVersion": "Windows 11 Pro 24H2",
    "diskEncrypted": true,
    "passcodeCompliant": true,
    "batteryPct": 88
  }'`;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Cross-Platform MDM APIs
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Live Android Management API control, Apple <span className="font-mono">.mobileconfig</span> profiles, Windows PowerShell enrollment, and universal device check-in REST API.
          </p>
        </div>
      </div>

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

      {/* Platform API Selector */}
      <div className="inline-flex flex-wrap items-center p-1 bg-slate-100 rounded-lg gap-1" role="tablist">
        {(
          [
            { id: 'android', label: 'Android & Managed Google Play', icon: Smartphone },
            { id: 'direct-android', label: 'Direct Android MDM (No Quota)', icon: QrCode },
            { id: 'apple', label: 'Apple iOS / macOS Profile', icon: ShieldCheck },
            { id: 'windows', label: 'Windows & Enrolled Agents', icon: Monitor },
            { id: 'linux', label: 'Linux & KDE / Bazzite', icon: Laptop },
            { id: 'checkin', label: 'Check-In REST API', icon: Terminal },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              onClick={() => setTab(item.id)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                tab === item.id
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* =================================================================== */}
      {/* TAB 0: DIRECT ANDROID DEVICE OWNER MDM (ZERO GOOGLE QUOTA)          */}
      {/* =================================================================== */}
      {tab === 'direct-android' && (
        <DirectAndroidMdmPanel onOpenGooglePlay={() => setTab('android')} />
      )}

      {/* =================================================================== */}
      {/* TAB: LINUX, KDE PLASMA 6 & BAZZITE MDM                              */}
      {/* =================================================================== */}
      {tab === 'linux' && <LinuxMdmPanel />}

      {/* =================================================================== */}
      {/* TAB 1: REAL GOOGLE ANDROID MANAGEMENT API                           */}
      {/* =================================================================== */}
      {tab === 'android' && (
        <div className="space-y-6">
          <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <h2 className="text-sm font-bold text-slate-900">
                  1. Connect Android Management API ({firebaseConfig.projectId})
                </h2>
                <p className="text-xs text-slate-600 max-w-2xl">
                  Manage apps directly at <span className="font-mono">play.google.com/work</span> with no Google Cloud needed. Connect the Android Management API below only to embed Managed Google Play inside this app or push Play Store apps silently to AMAPI-enrolled devices.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <a
                  href="https://play.google.com/work"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-green-900 bg-green-50 border border-green-200 rounded-lg hover:bg-green-100 whitespace-nowrap"
                >
                  <Store className="w-3.5 h-3.5" />
                  <span>Open Managed Play</span>
                </a>
                <a
                  href={ANDROID_ENABLE_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Enable API in Cloud</span>
                </a>
                <GoogleSignInButton
                  label={androidToken ? 'Reconnect Android API' : 'Connect Android API'}
                  loading={authorizingAndroid}
                  onClick={handleAuthorizeAndroid}
                />
                {androidToken && (
                  <button
                    type="button"
                    onClick={() => void loadAndroidData(androidToken)}
                    disabled={androidBusy}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${androidBusy ? 'animate-spin' : ''}`} />
                    <span>Sync Fleet</span>
                  </button>
                )}
              </div>
            </div>

            {androidError && (
              <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg flex items-start gap-2 text-xs text-amber-950" role="alert">
                <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0 text-amber-700" />
                <span>{androidError}</span>
              </div>
            )}

            {androidToken && enterprises.length > 0 && (
              <div className="pt-3 border-t border-slate-200 flex flex-wrap items-center gap-3 text-xs">
                <label htmlFor="pwx-android-enterprise" className="font-semibold text-slate-700">
                  Active Enterprise:
                </label>
                <select
                  id="pwx-android-enterprise"
                  value={selectedEnterprise}
                  onChange={(e) => {
                    setSelectedEnterprise(e.target.value);
                    void loadAndroidData(androidToken, e.target.value);
                  }}
                  className="px-3 py-1.5 font-mono bg-white border border-slate-300 rounded-lg text-slate-900"
                >
                  {enterprises.map((ent) => (
                    <option key={ent.name} value={ent.name}>
                      {ent.enterpriseDisplayName || ent.name} ({ent.name})
                    </option>
                  ))}
                </select>
                <span className="text-green-800 font-medium tabular-nums">
                  {androidDevices.length} device{androidDevices.length === 1 ? '' : 's'} ·{' '}
                  {androidPolicies.length} polic{androidPolicies.length === 1 ? 'y' : 'ies'}
                </span>
                <button
                  type="button"
                  onClick={() => openPlayPicker('force')}
                  className="ml-auto inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-green-800 rounded-lg hover:bg-green-900 whitespace-nowrap shrink-0"
                >
                  <Store className="w-3.5 h-3.5" />
                  <span>Managed Google Play</span>
                </button>
              </div>
            )}

            {androidToken && (
              <div className="pt-3 border-t border-slate-200 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-xs font-bold text-slate-900">
                      {enterprises.length === 0
                        ? 'Bind an Android Enterprise (one-time setup)'
                        : 'Bind another Android Enterprise'}
                    </h3>
                    <p className="text-xs text-slate-500">
                      Generate a Google signup link, complete it, and paste the returned <span className="font-mono">enterpriseToken</span>.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={androidBusy}
                    onClick={() => void handleCreateSignupUrl()}
                    className="px-3 py-1.5 text-xs font-semibold text-slate-800 bg-slate-100 border border-slate-300 rounded-lg hover:bg-slate-200 whitespace-nowrap"
                  >
                    Create Signup URL
                  </button>
                </div>

                {signupUrl && (
                  <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-mono text-slate-800 truncate flex-1">{signupUrl}</span>
                    <a
                      href={signupUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-3 py-1 font-semibold text-white bg-green-800 rounded-md hover:bg-green-900 shrink-0"
                    >
                      <ExternalLink className="w-3 h-3" />
                      <span>Open Google Signup</span>
                    </a>
                  </div>
                )}

                {(signupUrlName || enterpriseTokenInput) && (
                  <form onSubmit={handleBindEnterprise} className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Enterprise Display Name
                      </label>
                      <input
                        type="text"
                        value={enterpriseDisplayName}
                        onChange={(e) => setEnterpriseDisplayName(e.target.value)}
                        className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        enterpriseToken (or full callback URL)
                      </label>
                      <input
                        type="text"
                        value={enterpriseTokenInput}
                        onChange={(e) => setEnterpriseTokenInput(e.target.value)}
                        placeholder="Auto-filled from callback URL"
                        className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-300 rounded-lg"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={androidBusy || !signupUrlName || !enterpriseTokenInput.trim()}
                      className="px-4 py-2 text-xs font-semibold text-white bg-green-800 rounded-lg hover:bg-green-900 disabled:opacity-50"
                    >
                      Complete Enterprise Binding
                    </button>
                  </form>
                )}
              </div>
            )}

            {!androidToken && enterpriseTokenInput && (
              <div className="pt-3 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-green-900 bg-green-50 border border-green-200 rounded-lg p-3">
                <span>
                  <strong>Enterprise token captured!</strong> Click <strong>Connect Android API</strong> above (with <strong>gsuite@cloud.pwxglobal.co.uk</strong>) to finish binding your domain.
                </span>
              </div>
            )}
          </section>

          {androidToken && selectedEnterprise && (
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
              {/* Real Android Policy Editor */}
              <form
                onSubmit={handleSaveAndroidPolicy}
                className="bg-white border border-slate-200 rounded-xl p-6 space-y-5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-bold text-slate-900">2. Android Policy Controls</h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Configure passcode, encryption, VPN, device restrictions, updates, kiosk mode, apps, and lock screen text.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={resetPolicyEditor}
                      className="px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
                    >
                      New Policy
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowRawPolicyJson((prev) => !prev)}
                      className="px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
                    >
                      {showRawPolicyJson ? 'Hide JSON' : 'Policy JSON'}
                    </button>
                  </div>
                </div>

                {androidPolicies.length > 0 && (
                  <div className="text-xs pt-3 border-t border-slate-200 flex flex-col sm:flex-row sm:items-end gap-2">
                    <div className="flex-1 min-w-0">
                      <label htmlFor="pwx-load-android-policy" className="block font-medium text-slate-700 mb-1">
                        Load Existing Google Policy
                      </label>
                      <select
                        id="pwx-load-android-policy"
                        value={selectedPolicyName}
                        onChange={(e) => {
                          const found = androidPolicies.find((pol) => pol.name === e.target.value);
                          if (found) loadPolicyIntoEditor(found);
                        }}
                        className="w-full px-3 py-2 font-mono bg-white border border-slate-300 rounded-lg text-slate-900"
                      >
                        <option value="">Select a saved policy...</option>
                        {androidPolicies.map((pol) => (
                          <option key={pol.name} value={pol.name}>
                            {pol.name.split('/').pop()} (v{pol.version || '1'})
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}

                {showRawPolicyJson && (
                  <div className="border border-slate-200 rounded-lg bg-slate-50 p-3 space-y-1.5">
                    <p className="text-xs font-semibold text-slate-700">
                      {selectedPolicyName
                        ? `Live Google Policy JSON: ${selectedPolicyName.split('/').pop()}`
                        : 'Select a saved policy to inspect its live JSON from Google'}
                    </p>
                    <pre className="text-[11px] leading-relaxed font-mono text-slate-800 overflow-x-auto max-h-64 overflow-y-auto">
                      {JSON.stringify(
                        androidPolicies.find((p) => p.name === selectedPolicyName) || {
                          note: 'Save this policy to Google Android Management API to inspect its live server JSON.',
                        },
                        null,
                        2
                      )}
                    </pre>
                  </div>
                )}

                {/* Passcode, Encryption & Security */}
                <div className="pt-4 border-t border-slate-200 space-y-3 text-xs">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    Passcode, Encryption &amp; Security
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-medium text-slate-700 mb-1">Policy ID</label>
                      <input
                        type="text"
                        value={policyForm.id}
                        onChange={(e) => setPolicyForm((p) => ({ ...p, id: e.target.value }))}
                        className="w-full px-3 py-2 font-mono bg-white border border-slate-300 rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-slate-700 mb-1">Min Password Length</label>
                      <input
                        type="number"
                        min={4}
                        max={16}
                        value={policyForm.minPasswordLength}
                        onChange={(e) =>
                          setPolicyForm((p) => ({ ...p, minPasswordLength: Number(e.target.value) }))
                        }
                        className="w-full px-3 py-2 font-mono bg-white border border-slate-300 rounded-lg tabular-nums"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block font-medium text-slate-700 mb-1">Password Quality</label>
                      <select
                        value={policyForm.passwordQuality}
                        onChange={(e) =>
                          setPolicyForm((p) => ({
                            ...p,
                            passwordQuality: e.target.value as AndroidPolicyConfig['passwordQuality'],
                          }))
                        }
                        className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg"
                      >
                        <option value="PASSWORD_QUALITY_UNSPECIFIED">Unspecified (Device Default)</option>
                        <option value="NUMERIC">Numeric PIN</option>
                        <option value="NUMERIC_COMPLEX">Numeric Complex (no repeats/sequences)</option>
                        <option value="ALPHABETIC">Alphabetic</option>
                        <option value="ALPHANUMERIC">Alphanumeric</option>
                        <option value="COMPLEX">Complex</option>
                      </select>
                    </div>
                    <div>
                      <label className="block font-medium text-slate-700 mb-1">
                        Max Failed Passwords (0 = off)
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={policyForm.maximumFailedPasswordsForWipe}
                        onChange={(e) =>
                          setPolicyForm((p) => ({
                            ...p,
                            maximumFailedPasswordsForWipe: Number(e.target.value),
                          }))
                        }
                        className="w-full px-3 py-2 font-mono bg-white border border-slate-300 rounded-lg tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-slate-700 mb-1">
                        Screen Lock Timeout, sec (0 = off)
                      </label>
                      <input
                        type="number"
                        min={0}
                        step={30}
                        value={policyForm.maximumTimeToLockSeconds}
                        onChange={(e) =>
                          setPolicyForm((p) => ({
                            ...p,
                            maximumTimeToLockSeconds: Number(e.target.value),
                          }))
                        }
                        className="w-full px-3 py-2 font-mono bg-white border border-slate-300 rounded-lg tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-slate-700 mb-1">Encryption Policy</label>
                      <select
                        value={policyForm.encryptionPolicy}
                        onChange={(e) =>
                          setPolicyForm((p) => ({
                            ...p,
                            encryptionPolicy: e.target.value as AndroidPolicyConfig['encryptionPolicy'],
                          }))
                        }
                        className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg"
                      >
                        <option value="ENCRYPTION_POLICY_UNSPECIFIED">Unspecified</option>
                        <option value="ENABLED_WITHOUT_PASSWORD">Enabled (No Passcode Required)</option>
                        <option value="ENABLED_WITH_PASSWORD">Enabled (Require Passcode)</option>
                      </select>
                    </div>
                    <div>
                      <label className="block font-medium text-slate-700 mb-1">
                        Minimum Android API Level (0 = any)
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={36}
                        value={policyForm.minimumApiLevel}
                        onChange={(e) =>
                          setPolicyForm((p) => ({ ...p, minimumApiLevel: Number(e.target.value) }))
                        }
                        className="w-full px-3 py-2 font-mono bg-white border border-slate-300 rounded-lg tabular-nums"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block font-medium text-slate-700 mb-1">
                        Always-On VPN Package (optional)
                      </label>
                      <input
                        type="text"
                        placeholder="com.wireguard.android"
                        value={policyForm.alwaysOnVpnPackage}
                        onChange={(e) =>
                          setPolicyForm((p) => ({ ...p, alwaysOnVpnPackage: e.target.value }))
                        }
                        className="w-full px-3 py-2 font-mono bg-white border border-slate-300 rounded-lg"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-slate-700">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={policyForm.blockUnknownSources}
                        onChange={(e) =>
                          setPolicyForm((p) => ({ ...p, blockUnknownSources: e.target.checked }))
                        }
                        className="rounded border-slate-300 text-green-800 focus:ring-green-800"
                      />
                      <span>Block Unknown Sources (Sideloading)</span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={policyForm.alwaysOnVpnLockdown}
                        onChange={(e) =>
                          setPolicyForm((p) => ({ ...p, alwaysOnVpnLockdown: e.target.checked }))
                        }
                        className="rounded border-slate-300 text-green-800 focus:ring-green-800"
                      />
                      <span>VPN Lockdown (Block Non-VPN Traffic)</span>
                    </label>
                  </div>
                </div>

                {/* Hardware & System Restrictions */}
                <div className="pt-4 border-t border-slate-200 space-y-3 text-xs">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    Hardware &amp; System Restrictions
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-slate-700">
                    {(
                      [
                        ['cameraDisabled', 'Disable Camera'],
                        ['usbFileTransferDisabled', 'Block USB File Transfer'],
                        ['screenCaptureDisabled', 'Block Screenshots'],
                        ['factoryResetDisabled', 'Disable Factory Reset'],
                        ['installAppsDisabled', 'Block User App Installs'],
                        ['uninstallAppsDisabled', 'Block App Uninstalls'],
                        ['debuggingFeaturesAllowed', 'Allow USB Debugging (ADB)'],
                        ['bluetoothDisabled', 'Disable Bluetooth'],
                        ['wifiConfigDisabled', 'Lock Wi-Fi Configuration'],
                        ['tetheringConfigDisabled', 'Disable Hotspot / Tethering'],
                        ['mountPhysicalMediaDisabled', 'Block SD Card / USB Media'],
                        ['safeBootDisabled', 'Disable Safe Boot'],
                        ['outgoingBeamDisabled', 'Disable NFC Beam'],
                        ['smsDisabled', 'Disable SMS'],
                        ['outgoingCallsDisabled', 'Disable Outgoing Calls'],
                        ['adjustVolumeDisabled', 'Lock Volume Adjustment'],
                        ['addUserDisabled', 'Disable Adding Users'],
                        ['removeUserDisabled', 'Disable Removing Users'],
                        ['modifyAccountsDisabled', 'Lock Account Changes'],
                        ['statusBarDisabled', 'Disable Status Bar'],
                      ] as const
                    ).map(([field, label]) => (
                      <label key={field} className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={policyForm[field]}
                          onChange={(e) =>
                            setPolicyForm((p) => ({ ...p, [field]: e.target.checked }))
                          }
                          className="rounded border-slate-300 text-green-800 focus:ring-green-800"
                        />
                        <span>{label}</span>
                      </label>
                    ))}
                  </div>
                  <div className="pt-1">
                    <label className="block font-medium text-slate-700 mb-1">Location Mode</label>
                    <select
                      value={policyForm.locationMode}
                      onChange={(e) =>
                        setPolicyForm((p) => ({
                          ...p,
                          locationMode: e.target.value as AndroidPolicyConfig['locationMode'],
                        }))
                      }
                      className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg"
                    >
                      <option value="LOCATION_MODE_UNSPECIFIED">Unspecified</option>
                      <option value="LOCATION_USER_CHOICE">User Choice</option>
                      <option value="LOCATION_ENFORCED">Enforce On</option>
                      <option value="LOCATION_DISABLED">Disabled</option>
                    </select>
                  </div>
                </div>

                {/* System Updates & Power */}
                <div className="pt-4 border-t border-slate-200 space-y-3 text-xs">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    System Updates, Power &amp; Play Store
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-medium text-slate-700 mb-1">System Update Mode</label>
                      <select
                        value={policyForm.systemUpdateType}
                        onChange={(e) =>
                          setPolicyForm((p) => ({
                            ...p,
                            systemUpdateType: e.target.value as AndroidPolicyConfig['systemUpdateType'],
                          }))
                        }
                        className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg"
                      >
                        <option value="SYSTEM_UPDATE_TYPE_UNSPECIFIED">Unspecified</option>
                        <option value="AUTOMATIC">Automatic (ASAP)</option>
                        <option value="WINDOWED">Windowed (Maintenance)</option>
                        <option value="POSTPONE">Postpone (Up to 30 days)</option>
                      </select>
                    </div>
                    <div>
                      <label className="block font-medium text-slate-700 mb-1">Play Store Mode</label>
                      <select
                        value={policyForm.playStoreMode}
                        onChange={(e) =>
                          setPolicyForm((p) => ({
                            ...p,
                            playStoreMode: e.target.value as AndroidPolicyConfig['playStoreMode'],
                          }))
                        }
                        className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg"
                      >
                        <option value="PLAY_STORE_MODE_UNSPECIFIED">Unspecified</option>
                        <option value="WHITELIST">Allowlist Only (WHITELIST)</option>
                        <option value="BLACKLIST">All Except Blocked (BLACKLIST)</option>
                      </select>
                    </div>
                  </div>
                  <label className="flex items-center gap-2 cursor-pointer text-slate-700">
                    <input
                      type="checkbox"
                      checked={policyForm.stayOnPluggedIn}
                      onChange={(e) =>
                        setPolicyForm((p) => ({ ...p, stayOnPluggedIn: e.target.checked }))
                      }
                      className="rounded border-slate-300 text-green-800 focus:ring-green-800"
                    />
                    <span>Stay Awake While Plugged In (AC / USB / Wireless)</span>
                  </label>
                </div>

                {/* Kiosk, Apps & Support Messaging */}
                <div className="pt-4 border-t border-slate-200 space-y-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                      Kiosk Mode, Apps &amp; Lock Screen Messages
                    </h3>
                    <button
                      type="button"
                      onClick={() => openPlayPicker('force')}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-green-900 bg-green-50 border border-green-200 rounded-md hover:bg-green-100 whitespace-nowrap shrink-0"
                    >
                      <Store className="w-3.5 h-3.5" />
                      <span>Browse Managed Google Play</span>
                    </button>
                  </div>
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <label className="font-medium text-slate-700">
                        Kiosk App Package Name (optional)
                      </label>
                      <button
                        type="button"
                        onClick={() => openPlayPicker('kiosk')}
                        className="text-[11px] font-semibold text-green-800 hover:underline whitespace-nowrap"
                      >
                        Pick from Play
                      </button>
                    </div>
                    <input
                      type="text"
                      placeholder="com.android.chrome"
                      value={policyForm.kioskPackageName}
                      onChange={(e) =>
                        setPolicyForm((p) => ({ ...p, kioskPackageName: e.target.value }))
                      }
                      className="w-full px-3 py-2 font-mono bg-white border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-slate-700">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={policyForm.kioskDisablePowerMenu}
                        onChange={(e) =>
                          setPolicyForm((p) => ({ ...p, kioskDisablePowerMenu: e.target.checked }))
                        }
                        className="rounded border-slate-300 text-green-800 focus:ring-green-800"
                      />
                      <span>Kiosk: Disable Power Menu</span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={policyForm.kioskDisableStatusBar}
                        onChange={(e) =>
                          setPolicyForm((p) => ({ ...p, kioskDisableStatusBar: e.target.checked }))
                        }
                        className="rounded border-slate-300 text-green-800 focus:ring-green-800"
                      />
                      <span>Kiosk: Restrict Status Bar</span>
                    </label>
                  </div>
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <label className="font-medium text-slate-700">
                        Force-Installed Play Store Packages (comma or newline separated)
                      </label>
                      <button
                        type="button"
                        onClick={() => openPlayPicker('force')}
                        className="text-[11px] font-semibold text-green-800 hover:underline whitespace-nowrap"
                      >
                        Pick from Play
                      </button>
                    </div>
                    <textarea
                      rows={2}
                      placeholder="com.android.chrome, com.google.android.apps.docs"
                      value={forceAppsInput}
                      onChange={(e) => setForceAppsInput(e.target.value)}
                      className="w-full px-3 py-2 font-mono bg-white border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <label className="font-medium text-slate-700">
                        Blocked App Packages (comma or newline separated)
                      </label>
                      <button
                        type="button"
                        onClick={() => openPlayPicker('blocked')}
                        className="text-[11px] font-semibold text-green-800 hover:underline whitespace-nowrap"
                      >
                        Pick from Play
                      </button>
                    </div>
                    <textarea
                      rows={2}
                      placeholder="com.zhiliaoapp.musically, com.facebook.katana"
                      value={blockedAppsInput}
                      onChange={(e) => setBlockedAppsInput(e.target.value)}
                      className="w-full px-3 py-2 font-mono bg-white border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <label className="font-medium text-slate-700">
                        Available (Optional) App Packages (comma or newline separated)
                      </label>
                      <button
                        type="button"
                        onClick={() => openPlayPicker('available')}
                        className="text-[11px] font-semibold text-green-800 hover:underline whitespace-nowrap"
                      >
                        Pick from Play
                      </button>
                    </div>
                    <textarea
                      rows={2}
                      placeholder="com.slack, com.google.android.gm"
                      value={availableAppsInput}
                      onChange={(e) => setAvailableAppsInput(e.target.value)}
                      className="w-full px-3 py-2 font-mono bg-white border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">
                      Lock Screen Message (optional, max 240 chars)
                    </label>
                    <input
                      type="text"
                      maxLength={240}
                      placeholder="Property of PWX Global. If found, contact IT support."
                      value={policyForm.lockScreenMessage}
                      onChange={(e) =>
                        setPolicyForm((p) => ({ ...p, lockScreenMessage: e.target.value }))
                      }
                      className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">
                      Short Support Message (optional, max 200 chars)
                    </label>
                    <input
                      type="text"
                      maxLength={200}
                      placeholder="This setting is managed by PWX Global IT."
                      value={policyForm.shortSupportMessage}
                      onChange={(e) =>
                        setPolicyForm((p) => ({ ...p, shortSupportMessage: e.target.value }))
                      }
                      className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>

                {/* Wallpaper Management (All Android Brands) */}
                <div className="pt-4 border-t border-slate-200 space-y-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                        Wallpaper Management (All Android Devices)
                      </h3>
                      <p className="text-[11px] text-slate-500 mt-0.5 font-mono">
                        {MICROSOFT_LAUNCHER_PACKAGE} · works on Pixel, Samsung, Lenovo, Motorola &amp; more
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => openPlayPicker('force')}
                        className="px-2.5 py-1 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap"
                      >
                        Approve in Play
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          openManagedConfigEditor(
                            MICROSOFT_LAUNCHER_PACKAGE,
                            'Microsoft Launcher (All-Brand Wallpaper)'
                          )
                        }
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-green-900 bg-green-50 border border-green-200 rounded-md hover:bg-green-100 whitespace-nowrap"
                      >
                        <Sliders className="w-3.5 h-3.5" />
                        <span>More Launcher Options</span>
                      </button>
                    </div>
                  </div>
                  <label className="flex items-center gap-2 cursor-pointer text-slate-700">
                    <input
                      type="checkbox"
                      checked={policyForm.universalWallpaperEnabled}
                      onChange={(e) =>
                        setPolicyForm((p) => ({
                          ...p,
                          universalWallpaperEnabled: e.target.checked,
                        }))
                      }
                      className="rounded border-slate-300 text-green-800 focus:ring-green-800"
                    />
                    <span>Push Custom Wallpaper to All Devices (via Microsoft Launcher)</span>
                  </label>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">
                      Direct Public HTTPS Wallpaper Image URL (.png / .jpg)
                    </label>
                    <input
                      type="url"
                      placeholder="https://example.com/company-wallpaper.png"
                      value={policyForm.universalWallpaperUrl}
                      onChange={(e) =>
                        setPolicyForm((p) => ({
                          ...p,
                          universalWallpaperUrl: e.target.value,
                          universalWallpaperEnabled: e.target.value.trim()
                            ? true
                            : p.universalWallpaperEnabled,
                        }))
                      }
                      className="w-full px-3 py-2 font-mono bg-white border border-slate-300 rounded-lg"
                    />
                    {policyForm.universalWallpaperUrl.trim() &&
                      !policyForm.universalWallpaperUrl.trim().toLowerCase().startsWith('https://') && (
                        <p className="text-[11px] text-amber-800 mt-1">
                          Wallpaper URL must start with <span className="font-mono">https://</span> for Android devices to download it securely.
                        </p>
                      )}
                  </div>
                  {(() => {
                    const candidate = policyForm.universalWallpaperUrl.trim();
                    let safePreviewUrl = '';
                    if (candidate) {
                      try {
                        const parsed = new URL(candidate);
                        if (parsed.protocol === 'https:') safePreviewUrl = parsed.toString();
                      } catch {
                        safePreviewUrl = '';
                      }
                    }
                    if (!safePreviewUrl) return null;
                    return (
                      <div className="flex items-center gap-3 p-2.5 bg-slate-50 border border-slate-200 rounded-lg">
                        <img
                          src={safePreviewUrl}
                          alt="Configured corporate wallpaper preview"
                          className="w-20 h-14 object-cover rounded border border-slate-200 bg-white shrink-0"
                        />
                        <div className="min-w-0 text-[11px] text-slate-600 space-y-0.5">
                          <p className="font-semibold text-slate-800">Wallpaper Preview</p>
                          <p className="truncate font-mono">{safePreviewUrl}</p>
                        </div>
                      </div>
                    );
                  })()}
                  <label className="flex items-center gap-2 cursor-pointer text-slate-700">
                    <input
                      type="checkbox"
                      checked={policyForm.setWallpaperDisabled}
                      onChange={(e) =>
                        setPolicyForm((p) => ({ ...p, setWallpaperDisabled: e.target.checked }))
                      }
                      className="rounded border-slate-300 text-green-800 focus:ring-green-800"
                    />
                    <span>Lock Wallpaper (Disable User Wallpaper Changes)</span>
                  </label>
                  <p className="text-[11px] text-slate-500 leading-relaxed">
                    Google&apos;s Android Management API locks wallpaper changes natively (<span className="font-mono">setWallpaperDisabled</span>) and deploys this wallpaper across all Android brands via <span className="font-mono">com.microsoft.launcher</span> managed configuration. Approve Microsoft Launcher in Play once before saving.
                  </p>
                </div>

                {/* Lenovo OEMConfig */}
                <div className="pt-4 border-t border-slate-200 space-y-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                        Lenovo OEMConfig
                      </h3>
                      <p className="text-[11px] text-slate-500 mt-0.5 font-mono">
                        {LENOVO_OEMCONFIG_PACKAGE}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => openPlayPicker('force')}
                        className="px-2.5 py-1 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap"
                      >
                        Approve in Play
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          openManagedConfigEditor(
                            LENOVO_OEMCONFIG_PACKAGE,
                            'Lenovo OEMConfig'
                          )
                        }
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-green-900 bg-green-50 border border-green-200 rounded-md hover:bg-green-100 whitespace-nowrap"
                      >
                        <Sliders className="w-3.5 h-3.5" />
                        <span>Configure Lenovo OEMConfig</span>
                      </button>
                    </div>
                  </div>
                  <label className="flex items-center gap-2 cursor-pointer text-slate-700">
                    <input
                      type="checkbox"
                      checked={policyForm.lenovoOemConfigEnabled}
                      onChange={(e) =>
                        setPolicyForm((p) => ({ ...p, lenovoOemConfigEnabled: e.target.checked }))
                      }
                      className="rounded border-slate-300 text-green-800 focus:ring-green-800"
                    />
                    <span>Force-Install Lenovo OEMConfig on Enrolled Devices</span>
                  </label>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">
                      Lenovo Managed Configuration Template ID (optional)
                    </label>
                    <input
                      type="text"
                      placeholder="Auto-filled after saving inside Configure Lenovo OEMConfig"
                      value={policyForm.lenovoOemConfigTemplateId}
                      onChange={(e) =>
                        setPolicyForm((p) => ({
                          ...p,
                          lenovoOemConfigTemplateId: e.target.value,
                          lenovoOemConfigEnabled: e.target.value.trim()
                            ? true
                            : p.lenovoOemConfigEnabled,
                        }))
                      }
                      className="w-full px-3 py-2 font-mono bg-white border border-slate-300 rounded-lg"
                    />
                  </div>
                  <p className="text-[11px] text-slate-500 leading-relaxed">
                    Opens Lenovo&apos;s official Managed Google Play schema for supported Lenovo tablets and phones (display, wallpaper, power, system updates, and hardware controls).
                  </p>
                </div>

                <div className="pt-2 flex flex-wrap items-center gap-3">
                  <button
                    type="submit"
                    disabled={androidBusy}
                    className="px-4 py-2 text-xs font-semibold text-white bg-green-800 rounded-lg hover:bg-green-900 disabled:opacity-50"
                  >
                    Save Policy to Google Android API
                  </button>
                </div>
              </form>

              {/* Real QR Enrollment Generator */}
              <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-bold text-slate-900">
                      3. Android QR Code Enrollment
                    </h2>
                    <p className="text-xs text-slate-600 mt-1">
                      Generates a real Google enrollment token. Tap a factory-reset Android welcome screen 6 times and scan this QR code.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={androidBusy}
                    onClick={() => void handleGenerateQrToken()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-green-800 rounded-lg hover:bg-green-900 whitespace-nowrap shrink-0"
                  >
                    <QrCode className="w-3.5 h-3.5" />
                    <span>Generate QR</span>
                  </button>
                </div>

                {androidPolicies.length > 0 && (
                  <div className="text-xs">
                    <label className="block font-medium text-slate-700 mb-1">
                      Assign Policy on Enrollment
                    </label>
                    <select
                      value={selectedPolicyName}
                      onChange={(e) => setSelectedPolicyName(e.target.value)}
                      className="w-full px-3 py-2 font-mono bg-white border border-slate-300 rounded-lg"
                    >
                      {androidPolicies.map((pol) => (
                        <option key={pol.name} value={pol.name}>
                          {pol.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {qrDataUrl ? (
                  <div className="flex flex-col sm:flex-row items-center gap-5 pt-2">
                    <img
                      src={qrDataUrl}
                      alt="Android MDM enrollment QR code"
                      className="w-48 h-48 border border-slate-200 rounded-lg bg-white p-1 shrink-0"
                    />
                    <div className="space-y-2 text-xs min-w-0 flex-1 w-full">
                      <p className="font-semibold text-slate-900">Enrollment Token</p>
                      <p className="font-mono bg-slate-50 border border-slate-200 rounded-lg p-2 break-all text-slate-800">
                        {enrollmentTokenValue}
                      </p>
                      {enrollmentExpiry && (
                        <p className="text-slate-500">
                          Expires: <span className="font-mono">{formatIsoDate(enrollmentExpiry)}</span>
                        </p>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleCopy('androidToken', enrollmentTokenValue)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 font-semibold text-slate-700 bg-slate-100 rounded-md hover:bg-slate-200"
                      >
                        {copiedKey === 'androidToken' ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-green-800" />
                            <span>Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            <span>Copy Token</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="py-12 border border-dashed border-slate-200 rounded-lg text-center text-xs text-slate-500">
                    Click <strong>Generate QR</strong> after saving a policy to create a live enrollment code.
                  </div>
                )}
              </section>
            </div>
          )}

          {/* Enrolled Android Devices Table */}
          {androidToken && selectedEnterprise && (
            <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-4">
                <h2 className="text-sm font-bold text-slate-900">
                  Enrolled Android Devices ({androidDevices.length})
                </h2>
              </div>
              {androidDevices.length === 0 ? (
                <div className="py-12 px-6 text-center text-xs text-slate-500">
                  No Android devices enrolled in {selectedEnterprise} yet. Scan the QR code above on a factory-reset device to enroll.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50/70 font-semibold text-slate-500">
                        <th className="py-2.5 px-4">Device / Model</th>
                        <th className="py-2.5 px-4">Android OS</th>
                        <th className="py-2.5 px-4">State</th>
                        <th className="py-2.5 px-4">Last Report</th>
                        <th className="py-2.5 px-4 text-right">Remote Commands</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {androidDevices.map((dev) => {
                        const isLenovo = [dev.hardwareInfo?.brand, dev.hardwareInfo?.manufacturer]
                          .filter(Boolean)
                          .some((v) => String(v).toLowerCase().includes('lenovo'));
                        return (
                        <tr key={dev.name} className="hover:bg-slate-50">
                          <td className="py-3 px-4">
                            <div className="font-semibold text-slate-900">
                              {[dev.hardwareInfo?.brand, dev.hardwareInfo?.model].filter(Boolean).join(' ') || 'Android Device'}
                            </div>
                            <div className="font-mono text-slate-500">
                              {dev.hardwareInfo?.serialNumber || dev.name.split('/').pop()}
                              {isLenovo ? ' · Lenovo OEMConfig Ready' : ''}
                            </div>
                          </td>
                          <td className="py-3 px-4 font-mono text-slate-700">
                            Android {dev.softwareInfo?.androidVersion || '—'}
                          </td>
                          <td className="py-3 px-4 font-semibold text-green-800">
                            {dev.state || dev.appliedState || 'ACTIVE'}
                          </td>
                          <td className="py-3 px-4 font-mono text-slate-500 tabular-nums">
                            {formatIsoDate(dev.lastStatusReportTime)}
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={androidBusy}
                                onClick={() => void handleAndroidCommand(dev.name, 'LOCK')}
                                className="inline-flex items-center gap-1 px-2 py-1 font-semibold text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50"
                              >
                                <Lock className="w-3 h-3" />
                                <span>Lock</span>
                              </button>
                              <button
                                type="button"
                                disabled={androidBusy}
                                onClick={() => void handleAndroidCommand(dev.name, 'REBOOT')}
                                className="px-2 py-1 font-semibold text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50"
                              >
                                Reboot
                              </button>
                              <button
                                type="button"
                                disabled={androidBusy}
                                onClick={() => void handleAndroidCommand(dev.name, 'START_LOST_MODE')}
                                className="px-2 py-1 font-semibold text-amber-900 bg-amber-50 border border-amber-200 rounded hover:bg-amber-100"
                              >
                                Lost Mode
                              </button>
                              <button
                                type="button"
                                disabled={androidBusy}
                                onClick={() => void handleWipeAndroid(dev.name)}
                                className="inline-flex items-center gap-1 px-2 py-1 font-semibold text-red-800 bg-red-50 border border-red-200 rounded hover:bg-red-100"
                              >
                                <Trash2 className="w-3 h-3" />
                                <span>Wipe</span>
                              </button>
                            </div>
                          </td>
                        </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 2: APPLE iOS / macOS .mobileconfig GENERATOR                    */}
      {/* =================================================================== */}
      {tab === 'apple' && (
        <form
          onSubmit={handleDownloadAppleProfile}
          className="bg-white border border-slate-200 rounded-xl p-6 space-y-5 max-w-3xl"
        >
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              Apple Configuration Profile Generator (.mobileconfig)
            </h2>
            <p className="text-xs text-slate-600 mt-1">
              Builds a valid Apple XML configuration profile for iOS, iPadOS, and macOS. Full remote lock/wipe over the air requires adding your Apple Business Manager MDM Server URL and APNs push topic.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Organization</label>
              <input
                type="text"
                value={appleForm.organization}
                onChange={(e) => setAppleForm((p) => ({ ...p, organization: e.target.value }))}
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Profile Name</label>
              <input
                type="text"
                value={appleForm.displayName}
                onChange={(e) => setAppleForm((p) => ({ ...p, displayName: e.target.value }))}
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Identifier Prefix</label>
              <input
                type="text"
                value={appleForm.identifierPrefix}
                onChange={(e) => setAppleForm((p) => ({ ...p, identifierPrefix: e.target.value }))}
                className="w-full px-3 py-2 font-mono bg-white border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Min Passcode Length</label>
              <input
                type="number"
                min={4}
                max={16}
                value={appleForm.minPasscodeLength}
                onChange={(e) =>
                  setAppleForm((p) => ({ ...p, minPasscodeLength: Number(e.target.value) }))
                }
                className="w-full px-3 py-2 font-mono bg-white border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Wi-Fi SSID (optional)</label>
              <input
                type="text"
                value={appleForm.wifiSsid}
                onChange={(e) => setAppleForm((p) => ({ ...p, wifiSsid: e.target.value }))}
                placeholder="Corp-WiFi"
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Wi-Fi Password (optional)</label>
              <input
                type="password"
                value={appleForm.wifiPassword}
                onChange={(e) => setAppleForm((p) => ({ ...p, wifiPassword: e.target.value }))}
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">
                MDM Server URL (optional HTTPS)
              </label>
              <input
                type="url"
                value={appleForm.mdmServerUrl}
                onChange={(e) => setAppleForm((p) => ({ ...p, mdmServerUrl: e.target.value }))}
                placeholder="https://mdm.yourdomain.com/checkin"
                className="w-full px-3 py-2 font-mono bg-white border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">
                APNs Topic (optional)
              </label>
              <input
                type="text"
                value={appleForm.apnsTopic}
                onChange={(e) => setAppleForm((p) => ({ ...p, apnsTopic: e.target.value }))}
                placeholder="com.apple.mgmt.External.xxxx"
                className="w-full px-3 py-2 font-mono bg-white border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs text-slate-700">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={appleForm.requirePasscode}
                onChange={(e) => setAppleForm((p) => ({ ...p, requirePasscode: e.target.checked }))}
                className="rounded border-slate-300 text-green-800 focus:ring-green-800"
              />
              <span>Require device passcode</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={appleForm.requireEncryptedBackup}
                onChange={(e) =>
                  setAppleForm((p) => ({ ...p, requireEncryptedBackup: e.target.checked }))
                }
                className="rounded border-slate-300 text-green-800 focus:ring-green-800"
              />
              <span>Force encrypted backups</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={appleForm.disableCamera}
                onChange={(e) => setAppleForm((p) => ({ ...p, disableCamera: e.target.checked }))}
                className="rounded border-slate-300 text-green-800 focus:ring-green-800"
              />
              <span>Disable camera</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={appleForm.disableAppInstall}
                onChange={(e) =>
                  setAppleForm((p) => ({ ...p, disableAppInstall: e.target.checked }))
                }
                className="rounded border-slate-300 text-green-800 focus:ring-green-800"
              />
              <span>Block App Store installs</span>
            </label>
          </div>

          <button
            type="submit"
            disabled={appleBusy}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-green-800 rounded-lg hover:bg-green-900 disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{appleBusy ? 'Generating...' : 'Download .mobileconfig'}</span>
          </button>
        </form>
      )}

      {/* =================================================================== */}
      {/* TAB 3: WINDOWS POWERSHELL ENROLLMENT & LIVE CHECKED-IN DEVICES      */}
      {/* =================================================================== */}
      {tab === 'windows' && (
        <div className="space-y-6">
          <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  Windows Enrollment &amp; Compliance Script (.ps1)
                </h2>
                <p className="text-xs text-slate-600 mt-1 max-w-2xl">
                  Downloads a signed-token PowerShell script that applies an optional screen-lock policy, reads BitLocker &amp; battery status, and checks the PC into this console via <span className="font-mono">/api/mdm/checkin</span>.
                </p>
              </div>
              <button
                type="button"
                disabled={downloadingWinScript}
                onClick={() => void handleDownloadWindowsScript()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-green-800 rounded-lg hover:bg-green-900 whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{downloadingWinScript ? 'Generating...' : 'Download .ps1 Script'}</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-4 text-xs text-slate-700 pt-2 border-t border-slate-200">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={enforceWinLock}
                  onChange={(e) => setEnforceWinLock(e.target.checked)}
                  className="rounded border-slate-300 text-green-800 focus:ring-green-800"
                />
                <span>Enforce inactivity screen lock</span>
              </label>
              <label className="flex items-center gap-2">
                <span>Timeout (minutes):</span>
                <input
                  type="number"
                  min={1}
                  max={60}
                  value={winLockMinutes}
                  onChange={(e) => setWinLockMinutes(Number(e.target.value))}
                  className="w-20 px-2.5 py-1 font-mono bg-white border border-slate-300 rounded-md"
                />
              </label>
            </div>
          </section>

          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-4">
              <h2 className="text-sm font-bold text-slate-900">
                API Checked-In Devices ({checkedInDevices.length})
              </h2>
              <button
                type="button"
                onClick={() => void loadCheckinInfo()}
                disabled={loadingCheckin}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingCheckin ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
            </div>
            {checkedInDevices.length === 0 ? (
              <div className="py-12 px-6 text-center text-xs text-slate-500">
                No devices have posted to <span className="font-mono">/api/mdm/checkin</span> yet. Run the Windows script above or test via the Check-In REST API tab.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/70 font-semibold text-slate-500">
                      <th className="py-2.5 px-4">Device / Serial</th>
                      <th className="py-2.5 px-4">Platform &amp; OS</th>
                      <th className="py-2.5 px-4">Encryption</th>
                      <th className="py-2.5 px-4">Battery</th>
                      <th className="py-2.5 px-4 text-right">Last Check-In</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {checkedInDevices.map((d) => (
                      <tr key={d.deviceId} className="hover:bg-slate-50">
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-900">{d.deviceName}</div>
                          <div className="font-mono text-slate-500">{d.serialNumber}</div>
                        </td>
                        <td className="py-3 px-4 text-slate-700">
                          {d.platform} · <span className="font-mono">{d.osVersion}</span>
                        </td>
                        <td className="py-3 px-4 font-semibold">
                          <span className={d.diskEncrypted ? 'text-green-800' : 'text-amber-700'}>
                            {d.diskEncrypted ? 'Encrypted' : 'Unencrypted'}
                          </span>
                        </td>
                        <td className="py-3 px-4 font-mono tabular-nums text-slate-700">
                          {d.batteryPct !== null ? `${d.batteryPct}%` : '—'}
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-slate-500 tabular-nums">
                          {formatIsoDate(d.lastCheckInIso)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 4: UNIVERSAL CHECK-IN REST API REFERENCE                        */}
      {/* =================================================================== */}
      {tab === 'checkin' && (
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Universal Device Check-In REST API
              </h2>
              <p className="text-xs text-slate-600 mt-1">
                POST JSON telemetry from any Android companion agent, Windows PowerShell task, macOS LaunchDaemon, or Linux cron script.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleCopy('curl', sampleCurl)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 rounded-md hover:bg-slate-200 shrink-0"
            >
              {copiedKey === 'curl' ? (
                <>
                  <Check className="w-3.5 h-3.5 text-green-800" />
                  <span>Copied curl</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy curl</span>
                </>
              )}
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
            <div className="space-y-1">
              <span className="font-semibold text-slate-700">Endpoint URL</span>
              <p className="font-mono bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 break-all text-slate-900">
                {checkinUrl || `${window.location.origin}/api/mdm/checkin`}
              </p>
            </div>
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-700">Owner Check-In Bearer Token</span>
                <button
                  type="button"
                  onClick={() => void handleCopy('checkinToken', checkinToken)}
                  className="text-green-800 font-semibold hover:underline"
                >
                  {copiedKey === 'checkinToken' ? 'Copied' : 'Copy'}
                </button>
              </div>
              <p className="font-mono bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 break-all text-slate-900">
                {checkinToken || 'Loading token...'}
              </p>
            </div>
          </div>

          <pre className="p-4 bg-slate-900 text-slate-100 rounded-lg font-mono text-xs overflow-x-auto leading-relaxed">
            <code>{sampleCurl}</code>
          </pre>
        </section>
      )}

      {androidToken && selectedEnterprise && (
        <ManagedPlayIframeModal
          isOpen={playModalOpen}
          accessToken={androidToken}
          enterpriseName={selectedEnterprise}
          mode={playModalMode}
          packageName={playModalPackage}
          title={playModalTitle}
          initialBucket={playModalBucket}
          onClose={() => setPlayModalOpen(false)}
          onSelectApp={handleSelectManagedPlayApp}
          onConfigUpdated={handleConfigUpdated}
        />
      )}
    </div>
  );
}
