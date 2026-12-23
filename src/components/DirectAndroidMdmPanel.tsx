import React, { useCallback, useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  Lock,
  QrCode,
  RefreshCw,
  Trash2,
  Upload,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  deleteHostedDpcApk,
  downloadDirectDpcAgentZip,
  enqueueDirectDpcCommand,
  fetchDirectDpcCommands,
  fetchDirectDpcPolicy,
  fetchDpcApkUploadToken,
  fetchHostedDpcApk,
  fetchMdmCheckinDevices,
  fetchMdmCheckinToken,
  saveDirectDpcPolicy,
  syncHostedDpcApkFromGithub,
  uploadHostedDpcApk,
  type DirectDpcCommand,
  type DirectDpcCommandType,
  type DirectDpcPolicy,
  type HostedDpcApkInfo,
  type MdmCheckinRecord,
} from '../services/mdmApiService';
import { formatIsoDate } from '../services/chromeAdminService';

const DEFAULT_POLICY: Omit<DirectDpcPolicy, 'ownerId' | 'updatedAtIso'> = {
  passwordQuality: 'NUMERIC_COMPLEX',
  minPasswordLength: 6,
  maximumFailedPasswordsForWipe: 0,
  maximumTimeToLockSeconds: 0,
  blockUnknownSources: true,
  alwaysOnVpnPackage: '',
  alwaysOnVpnLockdown: false,
  cameraDisabled: false,
  usbFileTransferDisabled: false,
  debuggingFeaturesAllowed: false,
  screenCaptureDisabled: false,
  setWallpaperDisabled: false,
  factoryResetDisabled: false,
  installAppsDisabled: false,
  uninstallAppsDisabled: false,
  bluetoothDisabled: false,
  wifiConfigDisabled: false,
  tetheringConfigDisabled: false,
  mountPhysicalMediaDisabled: false,
  safeBootDisabled: false,
  outgoingBeamDisabled: false,
  smsDisabled: false,
  outgoingCallsDisabled: false,
  adjustVolumeDisabled: false,
  addUserDisabled: false,
  removeUserDisabled: false,
  modifyAccountsDisabled: false,
  statusBarDisabled: false,
  locationMode: 'LOCATION_MODE_UNSPECIFIED',
  systemUpdateType: 'SYSTEM_UPDATE_TYPE_UNSPECIFIED',
  stayOnPluggedIn: false,
  wallpaperUrl: '',
  kioskPackageName: '',
  kioskDisablePowerMenu: false,
  kioskDisableStatusBar: false,
  blockedPackages: [],
  silentInstallApkUrls: [],
  lockScreenMessage: '',
  shortSupportMessage: '',
  agentUpdateUrl: '',
  agentUpdateVersionCode: 0,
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

export function DirectAndroidMdmPanel() {
  const { user } = useAuth();
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [downloadingZip, setDownloadingZip] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [checkinToken, setCheckinToken] = useState('');
  const [serverOrigin, setServerOrigin] = useState(() =>
    typeof window !== 'undefined' ? window.location.origin : ''
  );
  const [policy, setPolicy] = useState(DEFAULT_POLICY);
  const [blockedAppsInput, setBlockedAppsInput] = useState('');
  const [apkUrlsInput, setApkUrlsInput] = useState('');
  const [devices, setDevices] = useState<MdmCheckinRecord[]>([]);
  const [commands, setCommands] = useState<DirectDpcCommand[]>([]);

  // Hosted APK state
  const [hostedApk, setHostedApk] = useState<HostedDpcApkInfo | null>(null);
  const [uploadingApk, setUploadingApk] = useState(false);
  const [uploadToken, setUploadToken] = useState('');
  const [uploadServerUrl, setUploadServerUrl] = useState('');
  const [githubRepo, setGithubRepo] = useState('masonmceachern12/PWX-GLOBAL-MDM');
  const [syncingGithub, setSyncingGithub] = useState(false);

  // QR generator inputs
  const [apkDownloadUrl, setApkDownloadUrl] = useState('');
  const [signatureChecksum, setSignatureChecksum] = useState('');
  const [checksumMode, setChecksumMode] = useState<'package' | 'signature'>('signature');
  const [wifiSsid, setWifiSsid] = useState('');
  const [wifiPassword, setWifiPassword] = useState('');
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [qrJsonPreview, setQrJsonPreview] = useState('');

  const loadAll = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const idToken = await user.getIdToken();
      const browserOrigin = typeof window !== 'undefined' ? window.location.origin : undefined;
      const [tokenRes, pol, devs, cmds, apkInfo, uploadInfo] = await Promise.all([
        fetchMdmCheckinToken(idToken),
        fetchDirectDpcPolicy(idToken),
        fetchMdmCheckinDevices(idToken),
        fetchDirectDpcCommands(idToken),
        fetchHostedDpcApk(idToken, browserOrigin).catch(() => null),
        fetchDpcApkUploadToken(idToken, browserOrigin).catch(() => ({ token: '', serverUrl: '' })),
      ]);
      setCheckinToken(tokenRes.token);
      setUploadToken(uploadInfo.token);
      setUploadServerUrl(uploadInfo.serverUrl);
      if (tokenRes.checkinUrl) {
        try {
          setServerOrigin(new URL(tokenRes.checkinUrl).origin);
        } catch {
          // Keep default window origin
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
      setPolicy({
        passwordQuality: pol.passwordQuality ?? 'NUMERIC_COMPLEX',
        minPasswordLength: pol.minPasswordLength ?? 6,
        maximumFailedPasswordsForWipe: pol.maximumFailedPasswordsForWipe ?? 0,
        maximumTimeToLockSeconds: pol.maximumTimeToLockSeconds ?? 0,
        blockUnknownSources: pol.blockUnknownSources !== false,
        alwaysOnVpnPackage: pol.alwaysOnVpnPackage ?? '',
        alwaysOnVpnLockdown: Boolean(pol.alwaysOnVpnLockdown),
        cameraDisabled: Boolean(pol.cameraDisabled),
        usbFileTransferDisabled: Boolean(pol.usbFileTransferDisabled),
        debuggingFeaturesAllowed: Boolean(pol.debuggingFeaturesAllowed),
        screenCaptureDisabled: Boolean(pol.screenCaptureDisabled),
        setWallpaperDisabled: Boolean(pol.setWallpaperDisabled),
        factoryResetDisabled: Boolean(pol.factoryResetDisabled),
        installAppsDisabled: Boolean(pol.installAppsDisabled),
        uninstallAppsDisabled: Boolean(pol.uninstallAppsDisabled),
        bluetoothDisabled: Boolean(pol.bluetoothDisabled),
        wifiConfigDisabled: Boolean(pol.wifiConfigDisabled),
        tetheringConfigDisabled: Boolean(pol.tetheringConfigDisabled),
        mountPhysicalMediaDisabled: Boolean(pol.mountPhysicalMediaDisabled),
        safeBootDisabled: Boolean(pol.safeBootDisabled),
        outgoingBeamDisabled: Boolean(pol.outgoingBeamDisabled),
        smsDisabled: Boolean(pol.smsDisabled),
        outgoingCallsDisabled: Boolean(pol.outgoingCallsDisabled),
        adjustVolumeDisabled: Boolean(pol.adjustVolumeDisabled),
        addUserDisabled: Boolean(pol.addUserDisabled),
        removeUserDisabled: Boolean(pol.removeUserDisabled),
        modifyAccountsDisabled: Boolean(pol.modifyAccountsDisabled),
        statusBarDisabled: Boolean(pol.statusBarDisabled),
        locationMode: pol.locationMode ?? 'LOCATION_MODE_UNSPECIFIED',
        systemUpdateType: pol.systemUpdateType ?? 'SYSTEM_UPDATE_TYPE_UNSPECIFIED',
        stayOnPluggedIn: Boolean(pol.stayOnPluggedIn),
        wallpaperUrl: pol.wallpaperUrl ?? '',
        kioskPackageName: pol.kioskPackageName ?? '',
        kioskDisablePowerMenu: Boolean(pol.kioskDisablePowerMenu),
        kioskDisableStatusBar: Boolean(pol.kioskDisableStatusBar),
        blockedPackages: pol.blockedPackages || [],
        silentInstallApkUrls: pol.silentInstallApkUrls || [],
        lockScreenMessage: pol.lockScreenMessage ?? '',
        shortSupportMessage: pol.shortSupportMessage ?? '',
        agentUpdateUrl: pol.agentUpdateUrl ?? '',
        agentUpdateVersionCode: pol.agentUpdateVersionCode ?? 0,
      });
      setBlockedAppsInput((pol.blockedPackages || []).join('\n'));
      setApkUrlsInput((pol.silentInstallApkUrls || []).join('\n'));
      setDevices(devs.filter((d) => d.platform === 'Android'));
      setCommands(cmds);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to load Direct Android MDM.',
      });
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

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

  const handleDownloadAgentZip = async () => {
    if (!user) return;
    setDownloadingZip(true);
    setFeedback(null);
    try {
      const idToken = await user.getIdToken();
      const blob = await downloadDirectDpcAgentZip(idToken, serverOrigin || window.location.origin);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'pwx-global-android-dpc.zip';
      a.click();
      URL.revokeObjectURL(url);
      setFeedback({
        type: 'ok',
        text: 'Downloaded pwx-global-android-dpc.zip. Push to GitHub to build app-debug.apk + checksum automatically (no Android Studio needed).',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to download DPC project.',
      });
    } finally {
      setDownloadingZip(false);
    }
  };

  const handleSavePolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setSaving(true);
    setFeedback(null);
    try {
      const idToken = await user.getIdToken();
      const blockedPackages = blockedAppsInput
        .split(/[\n,]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      const silentInstallApkUrls = apkUrlsInput
        .split(/[\n,]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      await saveDirectDpcPolicy(idToken, { ...policy, blockedPackages, silentInstallApkUrls });
      setFeedback({
        type: 'ok',
        text: 'Saved Direct Android DPC policy. Devices automatically apply it on their next check-in (or click Sync Policy).',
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
        text: `Hosted ${info.originalName} (${(info.sizeBytes / (1024 * 1024)).toFixed(2)} MB) directly on this site and auto-filled your QR URL + SHA-256 package checksum.`,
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
        origin: serverOrigin || window.location.origin,
      });
      if (result.hostedLocally) {
        setHostedApk(result.apk);
      }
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
          ? `Pulled ${result.releaseName} from ${result.repo} straight onto this site and auto-filled your QR URL, checksum, and OTA update settings.`
          : `Found ${result.releaseName} on ${result.repo} and auto-filled the direct GitHub APK link${result.apk.signatureChecksum ? ', checksum,' : ''} and OTA version code (running on a static host without local APK storage).`,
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
    const cleanApkUrl = safeHttpsPreview(apkDownloadUrl);
    const rawChecksum = signatureChecksum.trim();
    const hexOnly = rawChecksum.replace(/[:\s]/g, '');
    let cleanChecksum = '';
    if (/^[0-9a-fA-F]{64}$/.test(hexOnly)) {
      const bytes = new Uint8Array(32);
      for (let i = 0; i < 32; i++) {
        bytes[i] = parseInt(hexOnly.slice(i * 2, i * 2 + 2), 16);
      }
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
        text: 'Enter a valid SHA-256 signature checksum (Base64, URL-safe Base64, or 64-character hex).',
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
      payload['android.app.extra.PROVISIONING_WIFI_SECURITY_TYPE'] = wifiPassword.trim()
        ? 'WPA'
        : 'NONE';
      if (wifiPassword.trim()) {
        payload['android.app.extra.PROVISIONING_WIFI_PASSWORD'] = wifiPassword.trim();
      }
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
        text: 'Generated zero-quota Android Device Owner QR code. Tap a factory-reset welcome screen 6 times and scan.',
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
        text: `Queued ${type.replace(/_/g, ' ')} for ${deviceId}. Runs on the device's next check-in.`,
      });
      await loadAll();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to queue command.',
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

      {/* Step 1: Download Self-Owned Agent */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-sm font-bold text-slate-900">
              1. Your Own Android MDM Agent (Zero Google Quota)
            </h2>
            <p className="text-xs text-slate-600 max-w-2xl">
              Enrolls any Android 8+ device (Pixel, Samsung, Lenovo, Motorola, etc.) directly into{' '}
              <strong>PWX Global MDM</strong> using Android&apos;s built-in Device Owner APIs — completely bypassing Google Cloud&apos;s 0-device quota review. Includes a GitHub Actions workflow to build the <span className="font-mono">.apk</span> automatically with no Android Studio required.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void loadAll()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={() => void handleDownloadAgentZip()}
              disabled={downloadingZip}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-green-800 rounded-lg hover:bg-green-900 disabled:opacity-50 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{downloadingZip ? 'Building zip...' : 'Download Agent Project (.zip)'}</span>
            </button>
          </div>
        </div>

        <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg flex items-start gap-2 text-xs text-amber-950">
          <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0 text-amber-700" />
          <span>
            <strong>No re-enrollment needed:</strong> policy changes, blocked apps (hide/unhide), kiosk toggles, wallpapers, and new APK URLs sync automatically on every 15-minute check-in. The zip includes a GitHub Actions workflow that compiles the <span className="font-mono">.apk</span> automatically and publishes it to <strong>Releases → latest</strong> (this web host doesn&apos;t include the Android SDK/Java compiler). Managed Google Play store curation still requires Google&apos;s quota approval in the first tab.
          </span>
        </div>
      </section>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        {/* Step 2: Direct Policy Editor */}
        <form
          onSubmit={handleSavePolicy}
          className="bg-white border border-slate-200 rounded-xl p-6 space-y-5"
        >
          <div>
            <h2 className="text-sm font-bold text-slate-900">2. Direct Policy Controls</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Full parity with Android Management API — enforced directly on every Android brand by your PWX Global MDM Agent.
            </p>
          </div>

          {/* Passcode, Wipe & Security */}
          <div className="pt-4 border-t border-slate-200 space-y-3 text-xs">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Passcode, Wipe &amp; Security
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
                  <option value="PASSWORD_QUALITY_UNSPECIFIED">Unspecified (Device Default)</option>
                  <option value="NUMERIC">Numeric PIN</option>
                  <option value="NUMERIC_COMPLEX">Numeric Complex (no repeats/sequences)</option>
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
                  onChange={(e) =>
                    setPolicy((p) => ({ ...p, minPasswordLength: Number(e.target.value) }))
                  }
                  className="w-full px-3 py-2 font-mono bg-white border border-slate-300 rounded-lg tabular-nums"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Max Failed Passwords (0 = off)
                </label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={policy.maximumFailedPasswordsForWipe}
                  onChange={(e) =>
                    setPolicy((p) => ({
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
                  max={86400}
                  step={30}
                  value={policy.maximumTimeToLockSeconds}
                  onChange={(e) =>
                    setPolicy((p) => ({
                      ...p,
                      maximumTimeToLockSeconds: Number(e.target.value),
                    }))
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
                  value={policy.alwaysOnVpnPackage}
                  onChange={(e) =>
                    setPolicy((p) => ({ ...p, alwaysOnVpnPackage: e.target.value }))
                  }
                  className="w-full px-3 py-2 font-mono bg-white border border-slate-300 rounded-lg"
                />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-slate-700">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={policy.blockUnknownSources}
                  onChange={(e) =>
                    setPolicy((p) => ({ ...p, blockUnknownSources: e.target.checked }))
                  }
                  className="rounded border-slate-300 text-green-800 focus:ring-green-800"
                />
                <span>Block Unknown Sources (Sideloading)</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={policy.alwaysOnVpnLockdown}
                  onChange={(e) =>
                    setPolicy((p) => ({ ...p, alwaysOnVpnLockdown: e.target.checked }))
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
                  ['setWallpaperDisabled', 'Lock Wallpaper Changes'],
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
                    checked={policy[field]}
                    onChange={(e) => setPolicy((p) => ({ ...p, [field]: e.target.checked }))}
                    className="rounded border-slate-300 text-green-800 focus:ring-green-800"
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>
            <div className="pt-1">
              <label className="block font-medium text-slate-700 mb-1">Location Mode</label>
              <select
                value={policy.locationMode}
                onChange={(e) =>
                  setPolicy((p) => ({
                    ...p,
                    locationMode: e.target.value as DirectDpcPolicy['locationMode'],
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

          {/* Updates & Power */}
          <div className="pt-4 border-t border-slate-200 space-y-3 text-xs">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Updates &amp; Power
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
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
                  <option value="WINDOWED">Windowed (Maintenance)</option>
                  <option value="POSTPONE">Postpone (Up to 30 days)</option>
                </select>
              </div>
              <label className="flex items-center gap-2 cursor-pointer text-slate-700 py-2">
                <input
                  type="checkbox"
                  checked={policy.stayOnPluggedIn}
                  onChange={(e) =>
                    setPolicy((p) => ({ ...p, stayOnPluggedIn: e.target.checked }))
                  }
                  className="rounded border-slate-300 text-green-800 focus:ring-green-800"
                />
                <span>Stay Awake While Plugged In</span>
              </label>
            </div>
          </div>

          {/* Wallpaper, Kiosk, Apps & Messages */}
          <div className="pt-4 border-t border-slate-200 space-y-3 text-xs">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Wallpaper, Kiosk, Apps &amp; Messages
            </h3>
            <div>
              <label className="block font-medium text-slate-700 mb-1">
                Custom Wallpaper URL (All Android Brands, HTTPS PNG/JPG)
              </label>
              <input
                type="url"
                placeholder="https://example.com/company-wallpaper.png"
                value={policy.wallpaperUrl}
                onChange={(e) => setPolicy((p) => ({ ...p, wallpaperUrl: e.target.value }))}
                className="w-full px-3 py-2 font-mono bg-white border border-slate-300 rounded-lg"
              />
              {previewWallpaperUrl && (
                <div className="mt-2 flex items-center gap-3 p-2.5 bg-slate-50 border border-slate-200 rounded-lg">
                  <img
                    src={previewWallpaperUrl}
                    alt="Direct DPC wallpaper preview"
                    className="w-20 h-14 object-cover rounded border border-slate-200 bg-white shrink-0"
                  />
                  <span className="font-mono text-[11px] text-slate-600 truncate">
                    Applied directly via Android <span className="font-semibold">WallpaperManager</span> on home &amp; lock screens.
                  </span>
                </div>
              )}
            </div>

            <div>
              <label className="block font-medium text-slate-700 mb-1">
                Kiosk App Package Name (optional)
              </label>
              <input
                type="text"
                placeholder="com.android.chrome"
                value={policy.kioskPackageName}
                onChange={(e) => setPolicy((p) => ({ ...p, kioskPackageName: e.target.value }))}
                className="w-full px-3 py-2 font-mono bg-white border border-slate-300 rounded-lg"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-slate-700">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={policy.kioskDisablePowerMenu}
                  onChange={(e) =>
                    setPolicy((p) => ({ ...p, kioskDisablePowerMenu: e.target.checked }))
                  }
                  className="rounded border-slate-300 text-green-800 focus:ring-green-800"
                />
                <span>Kiosk: Disable Power Menu</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={policy.kioskDisableStatusBar}
                  onChange={(e) =>
                    setPolicy((p) => ({ ...p, kioskDisableStatusBar: e.target.checked }))
                  }
                  className="rounded border-slate-300 text-green-800 focus:ring-green-800"
                />
                <span>Kiosk: Restrict Status Bar</span>
              </label>
            </div>

            <div>
              <label className="block font-medium text-slate-700 mb-1">
                Blocked App Packages (comma or newline separated — hidden via setApplicationHidden)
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
                Silent Install APK URLs (one HTTPS URL per line, optional)
              </label>
              <textarea
                rows={2}
                placeholder="https://your-host.example/app.apk"
                value={apkUrlsInput}
                onChange={(e) => setApkUrlsInput(e.target.value)}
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
                value={policy.lockScreenMessage}
                onChange={(e) => setPolicy((p) => ({ ...p, lockScreenMessage: e.target.value }))}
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
                placeholder="Managed by PWX Global IT — support@pwxglobal.co.uk"
                value={policy.shortSupportMessage}
                onChange={(e) => setPolicy((p) => ({ ...p, shortSupportMessage: e.target.value }))}
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          {/* Silent OTA Agent Self-Update */}
          <div className="pt-4 border-t border-slate-200 space-y-3 text-xs">
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Silent Agent OTA Self-Update (No Re-Enroll)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Push new agent code silently to already-enrolled devices. Must be signed with the <strong>same keystore</strong> and a higher <span className="font-mono">VERSION_CODE</span>.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="block font-medium text-slate-700 mb-1">
                  Latest Agent APK URL (HTTPS)
                </label>
                <input
                  type="url"
                  placeholder="https://github.com/you/repo/releases/download/latest/app-release.apk"
                  value={policy.agentUpdateUrl}
                  onChange={(e) => setPolicy((p) => ({ ...p, agentUpdateUrl: e.target.value }))}
                  className="w-full px-3 py-2 font-mono bg-white border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Target Version Code
                </label>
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
          </div>

          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 text-xs font-semibold text-white bg-green-800 rounded-lg hover:bg-green-900 disabled:opacity-50"
          >
            {saving ? 'Saving...' : 'Save Direct Policy'}
          </button>
        </form>

        {/* Step 3: Zero-Quota Device Owner QR Provisioner */}
        <form
          onSubmit={handleGenerateQr}
          className="bg-white border border-slate-200 rounded-xl p-6 space-y-4"
        >
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              3. Direct Device Owner QR Code (No Quota)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Generates Google&apos;s standard AOSP provisioning QR code pointing straight at your own <span className="font-mono">.apk</span>.
            </p>
          </div>

          {/* Direct APK Hosting on This Site */}
          <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg space-y-3 text-xs">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-semibold text-slate-900">Auto-Sync APK from GitHub (Zero URLs Needed)</p>
                  <p className="text-[11px] text-slate-500">
                    Pulls your latest built <span className="font-mono">.apk</span> straight onto this site, computes the checksum, and auto-fills the QR code &amp; OTA update policy.
                  </p>
                </div>
              </div>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={githubRepo}
                  onChange={(e) => setGithubRepo(e.target.value)}
                  placeholder="owner/repo"
                  className="flex-1 px-3 py-1.5 font-mono bg-white border border-slate-300 rounded-md"
                />
                <button
                  type="button"
                  onClick={() => void handleSyncGithubApk()}
                  disabled={syncingGithub || !githubRepo.trim()}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 font-semibold text-white bg-green-800 rounded-md hover:bg-green-900 disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${syncingGithub ? 'animate-spin' : ''}`} />
                  <span>{syncingGithub ? 'Syncing...' : 'Sync Latest Build'}</span>
                </button>
              </div>
            </div>

            <div className="pt-2.5 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="font-semibold text-slate-800">Or Upload a Local .APK Directly</p>
                <p className="text-[11px] text-slate-500">
                  Hosts your <span className="font-mono">.apk</span> on this site with an auto-computed Android SHA-256 checksum.
                </p>
              </div>
              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 font-semibold text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-100 cursor-pointer whitespace-nowrap shrink-0">
                <Upload className="w-3.5 h-3.5" />
                <span>{uploadingApk ? 'Uploading...' : hostedApk ? 'Replace .APK' : 'Upload .APK'}</span>
                <input
                  type="file"
                  accept=".apk,application/vnd.android.package-archive"
                  onChange={(e) => void handleUploadApk(e)}
                  disabled={uploadingApk}
                  className="hidden"
                />
              </label>
            </div>
            {hostedApk && (
              <div className="pt-2 border-t border-slate-200 space-y-2">
                <div className="flex items-center justify-between gap-2 font-mono text-[11px] text-slate-700">
                  <span className="truncate">{hostedApk.downloadUrl}</span>
                  <button
                    type="button"
                    onClick={() => void handleCopy('hostedApkUrl', hostedApk.downloadUrl)}
                    className="inline-flex items-center gap-1 px-2 py-1 font-sans font-semibold text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-100 shrink-0"
                  >
                    {copiedKey === 'hostedApkUrl' ? (
                      <>
                        <Check className="w-3 h-3 text-green-800" />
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
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                  <span className="tabular-nums">
                    {(hostedApk.sizeBytes / (1024 * 1024)).toFixed(2)} MB · Uploaded {formatIsoDate(hostedApk.uploadedAtIso)}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setPolicy((p) => ({ ...p, agentUpdateUrl: hostedApk.downloadUrl }));
                        setFeedback({
                          type: 'ok',
                          text: 'Copied your hosted APK URL into Silent Agent OTA Self-Update. Set the Target Version Code and click Save Direct Policy.',
                        });
                      }}
                      className="font-semibold text-green-800 hover:underline"
                    >
                      Use for OTA Updates
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteApk()}
                      className="font-semibold text-red-700 hover:underline"
                    >
                      Remove
                    </button>
                  </div>
                </div>
              </div>
            )}
            {uploadToken && (
              <div className="pt-2.5 border-t border-slate-200 space-y-2">
                <p className="text-[11px] font-semibold text-slate-800">
                  Auto-Sync from GitHub Actions (set these 2 repo secrets once)
                </p>
                <p className="text-[11px] text-slate-500">
                  GitHub will build the <span className="font-mono">.apk</span>, automatically upload it straight onto this site, and fill the QR link + checksum for you.
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCopy('ghServerUrl', uploadServerUrl)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-100"
                  >
                    {copiedKey === 'ghServerUrl' ? (
                      <>
                        <Check className="w-3 h-3 text-green-800" />
                        <span>Copied PWX_SERVER_URL</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" />
                        <span>Copy PWX_SERVER_URL</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCopy('ghUploadToken', uploadToken)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-100"
                  >
                    {copiedKey === 'ghUploadToken' ? (
                      <>
                        <Check className="w-3 h-3 text-green-800" />
                        <span>Copied PWX_APK_UPLOAD_TOKEN</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" />
                        <span>Copy PWX_APK_UPLOAD_TOKEN</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="space-y-3 text-xs">
            <div>
              <label className="block font-medium text-slate-700 mb-1">
                Hosted Agent APK URL (HTTPS)
              </label>
              <input
                type="url"
                required
                placeholder="Upload an .apk above or paste any direct HTTPS .apk link"
                value={apkDownloadUrl}
                onChange={(e) => setApkDownloadUrl(e.target.value)}
                className="w-full px-3 py-2 font-mono bg-white border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                <label className="font-medium text-slate-700">
                  {checksumMode === 'package'
                    ? 'Package File SHA-256 Checksum (auto-computed)'
                    : 'Signing Cert SHA-256 Checksum (Base64 / Hex)'}
                </label>
                <div className="inline-flex items-center gap-2 text-[11px]">
                  <button
                    type="button"
                    onClick={() => {
                      setChecksumMode('package');
                      if (hostedApk) setSignatureChecksum(hostedApk.packageChecksum);
                    }}
                    className={`font-semibold ${checksumMode === 'package' ? 'text-green-800 underline' : 'text-slate-500 hover:text-slate-800'}`}
                  >
                    Package SHA-256
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setChecksumMode('signature');
                      if (hostedApk?.signatureChecksum) setSignatureChecksum(hostedApk.signatureChecksum);
                    }}
                    className={`font-semibold ${checksumMode === 'signature' ? 'text-green-800 underline' : 'text-slate-500 hover:text-slate-800'}`}
                  >
                    Signature SHA-256
                  </button>
                </div>
              </div>
              <input
                type="text"
                required
                placeholder={
                  checksumMode === 'package'
                    ? 'Auto-filled when you upload an .apk above'
                    : 'Printed by GitHub Actions workflow summary'
                }
                value={signatureChecksum}
                onChange={(e) => setSignatureChecksum(e.target.value)}
                className="w-full px-3 py-2 font-mono bg-white border border-slate-300 rounded-lg"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Auto-Join Wi-Fi SSID (optional)
                </label>
                <input
                  type="text"
                  placeholder="Office-WiFi"
                  value={wifiSsid}
                  onChange={(e) => setWifiSsid(e.target.value)}
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Wi-Fi Password (optional)
                </label>
                <input
                  type="password"
                  placeholder="••••••••"
                  value={wifiPassword}
                  onChange={(e) => setWifiPassword(e.target.value)}
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg"
                />
              </div>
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
            <div className="pt-3 border-t border-slate-200 flex flex-col sm:flex-row items-center gap-4">
              <img
                src={qrDataUrl}
                alt="Direct Android Device Owner QR code"
                className="w-52 h-52 border border-slate-200 rounded-lg bg-white p-1 shrink-0"
              />
              <div className="space-y-2 text-xs min-w-0 flex-1 w-full">
                <p className="font-semibold text-slate-900">Ready to scan</p>
                <p className="text-slate-600">
                  Factory-reset any Android 8+ device, tap the welcome screen <strong>6 times</strong>, and scan this QR code.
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
        </form>
      </div>

      {/* Step 4: Enrolled Direct Android Devices */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-4">
          <h2 className="text-sm font-bold text-slate-900">
            Enrolled Direct Android Devices ({devices.length})
          </h2>
          {commands.length > 0 && (
            <span className="text-xs text-slate-500 tabular-nums">
              {commands.filter((c) => c.status === 'queued').length} queued command
              {commands.filter((c) => c.status === 'queued').length === 1 ? '' : 's'}
            </span>
          )}
        </div>
        {devices.length === 0 ? (
          <div className="py-12 px-6 text-center text-xs text-slate-500">
            No Direct Android agents have checked in yet. Download the agent project above, scan the QR code, and enrolled devices will appear here automatically.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 font-semibold text-slate-500">
                  <th className="py-2.5 px-4">Device / Model</th>
                  <th className="py-2.5 px-4">OS Version</th>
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
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-700">{dev.osVersion}</td>
                    <td className="py-3 px-4 font-mono text-slate-700 tabular-nums">
                      {dev.batteryPct !== null ? `${dev.batteryPct}%` : '—'}
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-500 tabular-nums">
                      {formatIsoDate(dev.lastCheckInIso)}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleQueueCommand(dev.deviceId, 'LOCK')}
                          className="inline-flex items-center gap-1 px-2 py-1 font-semibold text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50"
                        >
                          <Lock className="w-3 h-3" />
                          <span>Lock</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleQueueCommand(dev.deviceId, 'SET_WALLPAPER')}
                          className="px-2 py-1 font-semibold text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50"
                        >
                          Wallpaper
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleQueueCommand(dev.deviceId, 'INSTALL_APKS')}
                          className="px-2 py-1 font-semibold text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50"
                        >
                          Apps
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleQueueCommand(dev.deviceId, 'UPDATE_AGENT')}
                          className="px-2 py-1 font-semibold text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50"
                        >
                          Update
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleQueueCommand(dev.deviceId, 'REFRESH_POLICY')}
                          className="px-2 py-1 font-semibold text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50"
                        >
                          Sync
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleQueueCommand(dev.deviceId, 'REBOOT')}
                          className="px-2 py-1 font-semibold text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50"
                        >
                          Reboot
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleQueueCommand(dev.deviceId, 'WIPE')}
                          className="inline-flex items-center gap-1 px-2 py-1 font-semibold text-red-800 bg-red-50 border border-red-200 rounded hover:bg-red-100"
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
    </div>
  );
}
