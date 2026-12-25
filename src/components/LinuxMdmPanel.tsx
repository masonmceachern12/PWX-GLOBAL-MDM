import React, { useCallback, useEffect, useState } from 'react';
import {
  Bell,
  Check,
  Copy,
  Download,
  Lock,
  Monitor,
  Package,
  RefreshCw,
  RotateCw,
  Save,
  Send,
  Shield,
  Terminal,
  Trash2,
  Unlock,
} from 'lucide-react';
import { LinuxRemoteModal } from './LinuxRemoteModal';
import { useAuth } from '../context/AuthContext';
import {
  deleteLinuxDevice,
  downloadLinuxBinInstaller,
  enqueueLinuxCommand,
  fetchLinuxCommands,
  fetchLinuxDevices,
  fetchLinuxMdmPolicy,
  getDpcApiBaseUrl,
  saveLinuxMdmPolicy,
  type LinuxCommand,
  type LinuxCommandType,
  type LinuxDeviceRecord,
  type LinuxMdmPolicy,
} from '../services/mdmApiService';
import { formatIsoDate } from '../services/chromeAdminService';

type LinuxSubTab = 'policies' | 'devices' | 'installer';

const BRAND_ICON_SRC = '/assets/aistudio/New_Project_ebd7d0cc.png';

const DEFAULT_POLICY: Omit<LinuxMdmPolicy, 'ownerId' | 'updatedAtIso'> = {
  orgName: 'PWX Global',
  pollIntervalMinutes: 5,
  enforceKioskImmutability: true,
  lockPlasmaWidgets: false,
  disableKRunner: false,
  disableLogout: false,
  disableLockScreenAction: false,
  disablePrinting: false,
  disableShellAccess: false,
  restrictKcmNetwork: false,
  restrictKcmUsers: false,
  restrictKcmBluetooth: false,
  restrictKcmWallpaper: false,
  enforceScreenLock: true,
  screenLockTimeoutMinutes: 5,
  lockOnResume: true,
  wallpaperUrl: '',
  requiredFlatpaks: [],
  blockedFlatpaks: [],
  autoUpdateFlatpaks: false,
  flatpakRestrictHostFs: false,
  requireFirewallActive: true,
  requireDiskEncryption: false,
  remoteAccessEnabled: true,
  remoteAccessMode: 'request',
  krdpPort: 3389,
  krdpAutostart: true,
  krdpSystemUserEnabled: true,
  autoUpdateAgent: true,
  agentUpdateUrl: '',
  restrictToAdminAccount: true,
  requiredAdminUsername: 'pwxadmin',
  requiredAdminDisplayName: 'PWXGLOBAL IT administrator',
  preventNonAdminStop: true,
  complianceBannerMessage: '',
};

function splitAppIds(raw: string): string[] {
  return raw
    .split(/[\n,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function LinuxMdmPanel() {
  const { user } = useAuth();
  const [subTab, setSubTab] = useState<LinuxSubTab>('policies');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [policy, setPolicy] = useState<Omit<LinuxMdmPolicy, 'ownerId' | 'updatedAtIso'>>(DEFAULT_POLICY);
  const [requiredFlatpaksInput, setRequiredFlatpaksInput] = useState('');
  const [blockedFlatpaksInput, setBlockedFlatpaksInput] = useState('');
  const [devices, setDevices] = useState<LinuxDeviceRecord[]>([]);
  const [commands, setCommands] = useState<LinuxCommand[]>([]);

  // Per-action inputs
  const [targetDeviceId, setTargetDeviceId] = useState('');
  const [flatpakAppId, setFlatpakAppId] = useState('');
  const [notifyText, setNotifyText] = useState('');
  const [remoteDevice, setRemoteDevice] = useState<LinuxDeviceRecord | null>(null);

  const loadAll = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const idToken = await user.getIdToken();
      const [pol, devs, cmds] = await Promise.all([
        fetchLinuxMdmPolicy(idToken),
        fetchLinuxDevices(idToken),
        fetchLinuxCommands(idToken),
      ]);
      const { ownerId: _o, updatedAtIso: _u, ...rest } = pol;
      setPolicy({ ...DEFAULT_POLICY, ...rest });
      setRequiredFlatpaksInput((pol.requiredFlatpaks || []).join('\n'));
      setBlockedFlatpaksInput((pol.blockedFlatpaks || []).join('\n'));
      setDevices(devs);
      setCommands(cmds);
      setTargetDeviceId((prev) => prev || devs[0]?.deviceId || '');
      setRemoteDevice((prev) =>
        prev ? devs.find((d) => d.deviceId === prev.deviceId) || prev : null
      );
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to load Linux MDM data.',
      });
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleSavePolicy = async () => {
    if (!user || saving) return;
    setSaving(true);
    setFeedback(null);
    try {
      const idToken = await user.getIdToken();
      const saved = await saveLinuxMdmPolicy(idToken, {
        ...policy,
        requiredFlatpaks: splitAppIds(requiredFlatpaksInput),
        blockedFlatpaks: splitAppIds(blockedFlatpaksInput),
      });
      const { ownerId: _o, updatedAtIso: _u, ...rest } = saved;
      setPolicy({ ...DEFAULT_POLICY, ...rest });
      setRequiredFlatpaksInput((saved.requiredFlatpaks || []).join('\n'));
      setBlockedFlatpaksInput((saved.blockedFlatpaks || []).join('\n'));

      let pushed = 0;
      if (devices.length > 0) {
        const results = await Promise.allSettled(
          devices.map((dev) => enqueueLinuxCommand(idToken, dev.deviceId, 'SYNC_POLICY'))
        );
        pushed = results.filter((r) => r.status === 'fulfilled').length;
        await loadAll();
      }

      setFeedback({
        type: 'ok',
        text:
          pushed > 0
            ? `Saved Linux policy and pushed immediate sync to ${pushed} device(s).`
            : 'Saved Linux, KDE Plasma 6 Kiosk & Bazzite policy. Devices apply updates automatically on check-in.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to save Linux policy.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDownloadInstaller = async () => {
    if (!user || downloading) return;
    setDownloading(true);
    setFeedback(null);
    try {
      const idToken = await user.getIdToken();
      const origin = getDpcApiBaseUrl() || window.location.origin;
      const blob = await downloadLinuxBinInstaller(idToken, origin);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'pwx-global-mdm-linux.bin';
      a.click();
      URL.revokeObjectURL(url);
      setFeedback({
        type: 'ok',
        text: 'Downloaded pwx-global-mdm-linux.bin with embedded PWX Global icon, KDE/Bazzite agent, and desktop app.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to download Linux .bin installer.',
      });
    } finally {
      setDownloading(false);
    }
  };

  const handleQueueCommand = async (
    deviceId: string,
    type: LinuxCommandType,
    payload?: Record<string, unknown>
  ) => {
    if (!user || !deviceId) return;
    setFeedback(null);
    try {
      const idToken = await user.getIdToken();
      await enqueueLinuxCommand(idToken, deviceId, type, payload);
      setFeedback({
        type: 'ok',
        text: `Queued ${type.replace(/_/g, ' ')} for ${deviceId}. Runs on next check-in.`,
      });
      await loadAll();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to queue Linux command.',
      });
    }
  };

  const handleRemoveDevice = async (deviceId: string) => {
    if (!user) return;
    setFeedback(null);
    try {
      const idToken = await user.getIdToken();
      await deleteLinuxDevice(idToken, deviceId);
      setFeedback({ type: 'ok', text: `Removed ${deviceId} from Linux inventory.` });
      await loadAll();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to remove device.',
      });
    }
  };

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2000);
    } catch {
      setFeedback({ type: 'err', text: 'Clipboard write failed.' });
    }
  };

  const installCmd = 'chmod +x pwx-global-mdm-linux.bin && ./pwx-global-mdm-linux.bin --gui';
  const installSystemCmd = 'chmod +x pwx-global-mdm-linux.bin && sudo ./pwx-global-mdm-linux.bin --gui';
  const uninstallCmd = './pwx-global-mdm-linux.bin --uninstall';
  const statusCmd = '~/.local/bin/pwx-mdm-agent --status';

  const immutableCount = devices.filter((d) => d.isImmutableOs).length;

  return (
    <div className="space-y-6">
      {/* Header Banner matching PWX Global UI & Brand Icon */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <img
            src={BRAND_ICON_SRC}
            alt="PWX Global MDM"
            referrerPolicy="no-referrer"
            className="w-12 h-12 rounded-xl object-cover border border-slate-200 shrink-0"
          />
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Linux, KDE Plasma 6 &amp; Bazzite MDM
            </h2>
            <p className="text-xs text-slate-600 mt-0.5 max-w-2xl">
              Distro-universal self-extracting <span className="font-mono">.bin</span> installer with
              atomic user-space support for Bazzite / Fedora Kinoite (<span className="font-mono">rpm-ostree</span>),
              KDE Kiosk (<span className="font-mono">kdeglobals</span>) &amp; Plasma D-Bus policies,
              Flatpak app control, and native desktop console using the PWX Global icon and UI.
            </p>
            <div className="flex flex-wrap items-center gap-4 mt-2 text-xs text-slate-500">
              <span>
                Devices: <strong className="text-slate-900 font-mono">{devices.length}</strong>
              </span>
              <span>
                Immutable / Atomic: <strong className="text-slate-900 font-mono">{immutableCount}</strong>
              </span>
              <span>
                Queued / Recent Commands:{' '}
                <strong className="text-slate-900 font-mono">{commands.length}</strong>
              </span>
            </div>
          </div>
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
            onClick={() => void handleDownloadInstaller()}
            disabled={downloading}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-green-800 rounded-lg hover:bg-green-900 disabled:opacity-60 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{downloading ? 'Building .bin...' : 'Download .bin Installer'}</span>
          </button>
        </div>
      </section>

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

      {/* Sub-navigation matching DirectAndroidMdmPanel */}
      <div className="inline-flex flex-wrap items-center p-1 bg-slate-100 rounded-lg gap-1" role="tablist">
        {(
          [
            { id: 'policies', label: 'KDE & Bazzite Policies', icon: Shield },
            { id: 'devices', label: `Linux Devices (${devices.length})`, icon: Terminal },
            { id: 'installer', label: '.bin Installer & Setup', icon: Download },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={subTab === item.id}
              onClick={() => setSubTab(item.id)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                subTab === item.id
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

      {/* ================================================================= */}
      {/* SUB-TAB 1: KDE PLASMA 6 KIOSK & BAZZITE POLICIES                  */}
      {/* ================================================================= */}
      {subTab === 'policies' && (
        <div className="space-y-6">
          <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  KDE Plasma 6 Kiosk Framework &amp; Action Restrictions
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Writes <span className="font-mono">kdeglobals</span> rules and applies live{' '}
                  <span className="font-mono">org.kde.plasmashell</span> D-Bus updates on every check-in.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleSavePolicy()}
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-green-800 rounded-lg hover:bg-green-900 disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{saving ? 'Saving...' : 'Save Linux Policy'}</span>
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <label className="space-y-1">
                <span className="font-semibold text-slate-700">Organization Name</span>
                <input
                  type="text"
                  value={policy.orgName}
                  onChange={(e) => setPolicy((p) => ({ ...p, orgName: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white text-slate-900"
                />
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-slate-700">Background Sync Interval (minutes)</span>
                <input
                  type="number"
                  min={1}
                  max={1440}
                  value={policy.pollIntervalMinutes}
                  onChange={(e) =>
                    setPolicy((p) => ({
                      ...p,
                      pollIntervalMinutes: Math.max(1, Math.min(1440, Number(e.target.value) || 5)),
                    }))
                  }
                  className="w-full px-3 py-2 font-mono border border-slate-300 rounded-lg bg-white text-slate-900"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
              {(
                [
                  ['enforceKioskImmutability', 'Enforce Kiosk Immutability ([$i] on root installs)'],
                  ['lockPlasmaWidgets', 'Lock Plasma Panels & Widgets (lockCorona)'],
                  ['disableKRunner', 'Disable KRunner (Alt+F2)'],
                  ['disableLogout', 'Restrict Session Logout'],
                  ['disableLockScreenAction', 'Hide Manual Lock Screen Action'],
                  ['disablePrinting', 'Disable KDE Printing'],
                  ['disableShellAccess', 'Restrict Shell / Terminal Access'],
                  ['restrictKcmNetwork', 'Lock Network Settings KCM'],
                  ['restrictKcmUsers', 'Lock User Management KCM'],
                  ['restrictKcmBluetooth', 'Lock Bluetooth Settings KCM'],
                  ['restrictKcmWallpaper', 'Lock Wallpaper Settings KCM'],
                ] as const
              ).map(([key, label]) => (
                <label
                  key={key}
                  className="flex items-start gap-2.5 p-3 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={Boolean(policy[key])}
                    onChange={(e) => setPolicy((p) => ({ ...p, [key]: e.target.checked }))}
                    className="mt-0.5 accent-green-800"
                  />
                  <span className="font-medium text-slate-800 leading-snug">{label}</span>
                </label>
              ))}
            </div>
          </section>

          {/* Screen Lock & KDE Wallpaper */}
          <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <h3 className="text-sm font-bold text-slate-900">
              Screen Lock (<span className="font-mono">kscreenlockerrc</span>) &amp; Corporate Wallpaper (Plasma D-Bus)
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
              <label className="flex items-center gap-2.5 p-3 rounded-lg border border-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={policy.enforceScreenLock}
                  onChange={(e) => setPolicy((p) => ({ ...p, enforceScreenLock: e.target.checked }))}
                  className="accent-green-800"
                />
                <span className="font-medium text-slate-800">Enforce Auto Screen Lock</span>
              </label>
              <label className="flex items-center gap-2.5 p-3 rounded-lg border border-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={policy.lockOnResume}
                  onChange={(e) => setPolicy((p) => ({ ...p, lockOnResume: e.target.checked }))}
                  className="accent-green-800"
                />
                <span className="font-medium text-slate-800">Require Password on Resume</span>
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-slate-700">Lock Timeout (minutes)</span>
                <input
                  type="number"
                  min={1}
                  max={120}
                  value={policy.screenLockTimeoutMinutes}
                  onChange={(e) =>
                    setPolicy((p) => ({
                      ...p,
                      screenLockTimeoutMinutes: Math.max(1, Math.min(120, Number(e.target.value) || 5)),
                    }))
                  }
                  className="w-full px-3 py-2 font-mono border border-slate-300 rounded-lg bg-white text-slate-900"
                />
              </label>
            </div>

            <label className="block space-y-1 text-xs">
              <span className="font-semibold text-slate-700">
                Corporate Wallpaper HTTPS URL (optional — pushed via <span className="font-mono">org.kde.plasmashell</span>)
              </span>
              <input
                type="url"
                placeholder="https://example.com/corporate-wallpaper.jpg"
                value={policy.wallpaperUrl}
                onChange={(e) => setPolicy((p) => ({ ...p, wallpaperUrl: e.target.value }))}
                className="w-full px-3 py-2 font-mono border border-slate-300 rounded-lg bg-white text-slate-900"
              />
            </label>
          </section>

          {/* Remote Access, Auto-Update & Dedicated pwxadmin Account */}
          <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Remote Desktop (Wayland WebRTC + KRdp), Auto-Update &amp; Account Lock (<span className="font-mono">pwxadmin</span>)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Enables built-in browser WebRTC remote desktop (PipeWire + KDE <span className="font-mono">RemoteDesktop</span> portal) plus auto-configured <span className="font-mono">krdpserver</span> backup, restricts the agent to the IT admin account, and auto-updates verified builds.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              <label className="flex items-start gap-2.5 p-3 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer">
                <input
                  type="checkbox"
                  checked={policy.remoteAccessEnabled}
                  onChange={(e) => setPolicy((p) => ({ ...p, remoteAccessEnabled: e.target.checked }))}
                  className="mt-0.5 accent-green-800"
                />
                <span className="font-medium text-slate-800 leading-snug">Enable Remote Desktop (WebRTC + KRdp)</span>
              </label>
              <label className="flex items-start gap-2.5 p-3 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer">
                <input
                  type="checkbox"
                  checked={policy.autoUpdateAgent}
                  onChange={(e) => setPolicy((p) => ({ ...p, autoUpdateAgent: e.target.checked }))}
                  className="mt-0.5 accent-green-800"
                />
                <span className="font-medium text-slate-800 leading-snug">Auto-Update Agent (SHA-256 verified)</span>
              </label>
              <label className="flex items-start gap-2.5 p-3 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer">
                <input
                  type="checkbox"
                  checked={policy.restrictToAdminAccount}
                  onChange={(e) => setPolicy((p) => ({ ...p, restrictToAdminAccount: e.target.checked }))}
                  className="mt-0.5 accent-green-800"
                />
                <span className="font-medium text-slate-800 leading-snug">Run ONLY under IT Admin Account</span>
              </label>
              <label className="flex items-start gap-2.5 p-3 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer">
                <input
                  type="checkbox"
                  checked={policy.preventNonAdminStop}
                  onChange={(e) => setPolicy((p) => ({ ...p, preventNonAdminStop: e.target.checked }))}
                  className="mt-0.5 accent-green-800"
                />
                <span className="font-medium text-slate-800 leading-snug">Block Non-Admin Stop / Uninstall</span>
              </label>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
              <label className="space-y-1">
                <span className="font-semibold text-slate-700">Required Account Display Name</span>
                <input
                  type="text"
                  value={policy.requiredAdminDisplayName}
                  onChange={(e) =>
                    setPolicy((p) => ({ ...p, requiredAdminDisplayName: e.target.value }))
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white text-slate-900"
                />
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-slate-700">Required Linux Username</span>
                <input
                  type="text"
                  value={policy.requiredAdminUsername}
                  onChange={(e) =>
                    setPolicy((p) => ({ ...p, requiredAdminUsername: e.target.value.toLowerCase() }))
                  }
                  className="w-full px-3 py-2 font-mono border border-slate-300 rounded-lg bg-white text-slate-900"
                />
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-slate-700">Default Remote Control Mode</span>
                <select
                  value={policy.remoteAccessMode}
                  onChange={(e) =>
                    setPolicy((p) => ({
                      ...p,
                      remoteAccessMode: e.target.value === 'enforced' ? 'enforced' : 'request',
                    }))
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white text-slate-900"
                >
                  <option value="request">Request (Prompt / Visible)</option>
                  <option value="enforced">Enforced (KRdp Autostart)</option>
                </select>
              </label>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
              <label className="space-y-1">
                <span className="font-semibold text-slate-700">KRdp Listen Port</span>
                <input
                  type="number"
                  min={1024}
                  max={65535}
                  value={policy.krdpPort}
                  onChange={(e) =>
                    setPolicy((p) => ({
                      ...p,
                      krdpPort: Math.max(1024, Math.min(65535, Number(e.target.value) || 3389)),
                    }))
                  }
                  className="w-full px-3 py-2 font-mono border border-slate-300 rounded-lg bg-white text-slate-900"
                />
              </label>
              <label className="flex items-center gap-2.5 p-3 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer self-end">
                <input
                  type="checkbox"
                  checked={policy.krdpAutostart}
                  onChange={(e) => setPolicy((p) => ({ ...p, krdpAutostart: e.target.checked }))}
                  className="accent-green-800"
                />
                <span className="font-medium text-slate-800">KRdp Autostart on Login</span>
              </label>
              <label className="flex items-center gap-2.5 p-3 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer self-end">
                <input
                  type="checkbox"
                  checked={policy.krdpSystemUserEnabled}
                  onChange={(e) =>
                    setPolicy((p) => ({ ...p, krdpSystemUserEnabled: e.target.checked }))
                  }
                  className="accent-green-800"
                />
                <span className="font-medium text-slate-800">Allow System User Login (PAM)</span>
              </label>
            </div>

            <label className="block space-y-1 text-xs">
              <span className="font-semibold text-slate-700">
                Custom Auto-Update Bundle URL (optional HTTPS — leave blank to use this server)
              </span>
              <input
                type="url"
                placeholder="https://cloud.pwxglobal.co.uk/api/linux-mdm/agent/bundle"
                value={policy.agentUpdateUrl}
                onChange={(e) => setPolicy((p) => ({ ...p, agentUpdateUrl: e.target.value }))}
                className="w-full px-3 py-2 font-mono border border-slate-300 rounded-lg bg-white text-slate-900"
              />
            </label>

            <p className="text-[11px] text-slate-500">
              Note: Standard desktop users cannot read, stop, or uninstall the <span className="font-mono">{policy.requiredAdminUsername || 'pwxadmin'}</span> agent (protected via <span className="font-mono">0700</span> ownership, systemd <span className="font-mono">Restart=always</span>/<span className="font-mono">RefuseManualStop</span>, and Polkit). On Linux, root/sudo administrators retain OS-level override capability.
            </p>
          </section>

          {/* Bazzite / Flatpak & Compliance */}
          <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Bazzite / Flatpak App Management &amp; Compliance Checks
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Manages apps cleanly on immutable distros (Bazzite, Fedora Kinoite, SteamOS) and standard Linux desktops using Flatpak IDs.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <label className="space-y-1">
                <span className="font-semibold text-slate-700">
                  Required Flatpak App IDs (one per line or comma-separated)
                </span>
                <textarea
                  rows={4}
                  placeholder={'org.mozilla.firefox\ncom.bitwarden.desktop'}
                  value={requiredFlatpaksInput}
                  onChange={(e) => setRequiredFlatpaksInput(e.target.value)}
                  className="w-full px-3 py-2 font-mono border border-slate-300 rounded-lg bg-white text-slate-900"
                />
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-slate-700">
                  Blocked Flatpak App IDs (auto-uninstalled if present)
                </span>
                <textarea
                  rows={4}
                  placeholder="com.example.DisallowedApp"
                  value={blockedFlatpaksInput}
                  onChange={(e) => setBlockedFlatpaksInput(e.target.value)}
                  className="w-full px-3 py-2 font-mono border border-slate-300 rounded-lg bg-white text-slate-900"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              {(
                [
                  ['autoUpdateFlatpaks', 'Auto-update Flatpaks on sync'],
                  ['flatpakRestrictHostFs', 'Restrict Flatpak home access'],
                  ['requireFirewallActive', 'Flag inactive firewall'],
                  ['requireDiskEncryption', 'Flag unencrypted disks (LUKS)'],
                ] as const
              ).map(([key, label]) => (
                <label
                  key={key}
                  className="flex items-start gap-2.5 p-3 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={Boolean(policy[key])}
                    onChange={(e) => setPolicy((p) => ({ ...p, [key]: e.target.checked }))}
                    className="mt-0.5 accent-green-800"
                  />
                  <span className="font-medium text-slate-800 leading-snug">{label}</span>
                </label>
              ))}
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => void handleSavePolicy()}
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-green-800 rounded-lg hover:bg-green-900 disabled:opacity-60"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{saving ? 'Saving...' : 'Save Linux Policy'}</span>
              </button>
            </div>
          </section>
        </div>
      )}

      {/* ================================================================= */}
      {/* SUB-TAB 2: ENROLLED LINUX DEVICES & REMOTE COMMANDS               */}
      {/* ================================================================= */}
      {subTab === 'devices' && (
        <div className="space-y-6">
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Enrolled Linux &amp; Bazzite Endpoints</h3>
                <p className="text-xs text-slate-500">
                  Devices enrolled via <span className="font-mono">pwx-global-mdm-linux.bin</span> check in automatically via systemd timer.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void loadAll()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
            </div>

            {devices.length === 0 ? (
              <div className="py-12 px-6 text-center space-y-3 text-xs text-slate-500">
                <p className="font-semibold text-slate-900">No Linux devices enrolled yet</p>
                <p>
                  Download <span className="font-mono">pwx-global-mdm-linux.bin</span> and run it on your Bazzite or Linux workstation.
                </p>
                <button
                  type="button"
                  onClick={() => setSubTab('installer')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-green-800 rounded-lg hover:bg-green-900"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Open .bin Installer Guide</span>
                </button>
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {devices.map((dev) => {
                  const firewallIssue = policy.requireFirewallActive && !dev.firewallActive;
                  const cryptIssue = policy.requireDiskEncryption && !dev.diskEncrypted;
                  return (
                    <div key={dev.deviceId} className="p-5 space-y-3">
                      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-bold text-slate-900">{dev.hostname}</span>
                            <span className="font-mono text-xs text-slate-500">{dev.deviceId}</span>
                            <span
                              className={`text-xs font-semibold px-2 py-0.5 rounded border ${
                                dev.isImmutableOs
                                  ? 'bg-green-50 text-green-800 border-green-200'
                                  : 'bg-slate-50 text-slate-700 border-slate-200'
                              }`}
                            >
                              {dev.isImmutableOs ? 'Immutable / Atomic' : dev.installMode === 'system' ? 'System' : 'User'}
                            </span>
                            <span className="text-xs font-mono font-semibold px-2 py-0.5 rounded border bg-slate-50 text-slate-700 border-slate-200">
                              v{dev.agentVersion}
                            </span>
                            {dev.runningAsUser && (
                              <span
                                className={`text-xs font-mono font-semibold px-2 py-0.5 rounded border ${
                                  dev.runningAsUser === dev.requiredAdminUsername
                                    ? 'bg-green-50 text-green-800 border-green-200'
                                    : 'bg-red-50 text-red-700 border-red-200'
                                }`}
                              >
                                {dev.runningAsUser}
                              </span>
                            )}
                            {dev.tamperProtected && (
                              <span className="text-xs font-semibold px-2 py-0.5 rounded border bg-slate-50 text-slate-700 border-slate-200">
                                Tamper Guard
                              </span>
                            )}
                            {(firewallIssue || cryptIssue) && (
                              <span className="text-xs font-semibold px-2 py-0.5 rounded border bg-amber-50 text-amber-800 border-amber-200">
                                Policy Alert
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-slate-600">
                            {dev.distroName} · <span className="font-mono">{dev.kdeVersion || dev.desktopEnv}</span>
                            {dev.ostreeDeployment ? ` · ${dev.ostreeDeployment}` : ''}
                          </p>
                          <p className="text-xs text-slate-500 font-mono tabular-nums">
                            IP {dev.ipAddress} · Flatpaks: {dev.flatpakCount} · Disk:{' '}
                            {dev.diskEncrypted ? 'LUKS Encrypted' : 'Unencrypted'} · Firewall:{' '}
                            {dev.firewallActive ? 'Active' : 'Inactive'} · WebRTC:{' '}
                            {dev.webrtcReady ? 'Ready' : 'Missing deps'} ·{' '}
                            {dev.krdpRunning
                              ? `KRdp :${dev.krdpPort || 3389} (Running)`
                              : dev.krdpAvailable
                                ? `KRdp :${dev.krdpPort || 3389} (Stopped)`
                                : 'KRdp Unavailable'}
                            {dev.batteryPct !== null ? ` · Battery ${dev.batteryPct}%` : ''}
                            {dev.pendingOsUpdate ? ' · OS Update Staged' : ''}
                          </p>
                          <p className="text-xs text-slate-500">
                            Last sync: <span className="font-mono">{formatIsoDate(dev.lastCheckInIso)}</span> —{' '}
                            {dev.policySyncStatus}
                            {dev.lastUpdateStatus ? ` · ${dev.lastUpdateStatus}` : ''}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => setRemoteDevice(dev)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-green-800 rounded-md hover:bg-green-900"
                          >
                            <Monitor className="w-3 h-3" />
                            <span>KDE Remote</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleQueueCommand(dev.deviceId, 'SYNC_POLICY')}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50"
                          >
                            <RefreshCw className="w-3 h-3" />
                            <span>Sync</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleQueueCommand(dev.deviceId, 'UPDATE_AGENT')}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50"
                          >
                            <Download className="w-3 h-3" />
                            <span>Update</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleQueueCommand(dev.deviceId, 'LOCK_SESSION')}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50"
                          >
                            <Lock className="w-3 h-3" />
                            <span>Lock</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleQueueCommand(dev.deviceId, 'LOCK_WIDGETS')}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50"
                          >
                            <Lock className="w-3 h-3" />
                            <span>Lock Widgets</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleQueueCommand(dev.deviceId, 'UNLOCK_WIDGETS')}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50"
                          >
                            <Unlock className="w-3 h-3" />
                            <span>Unlock</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleQueueCommand(dev.deviceId, 'UPDATE_FLATPAKS')}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50"
                          >
                            <Package className="w-3 h-3" />
                            <span>Update Flatpaks</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleQueueCommand(dev.deviceId, 'REBOOT')}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-md hover:bg-amber-100"
                          >
                            <RotateCw className="w-3 h-3" />
                            <span>Reboot</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleRemoveDevice(dev.deviceId)}
                            className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-semibold text-red-700 bg-white border border-red-200 rounded-md hover:bg-red-50"
                            title="Remove device"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Targeted Flatpak & Desktop Notification Dispatch */}
          {devices.length > 0 && (
            <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <h3 className="text-sm font-bold text-slate-900">Push Flatpak App or Desktop Notification</h3>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                <label className="space-y-1">
                  <span className="font-semibold text-slate-700">Target Device</span>
                  <select
                    value={targetDeviceId}
                    onChange={(e) => setTargetDeviceId(e.target.value)}
                    className="w-full px-3 py-2 font-mono border border-slate-300 rounded-lg bg-white text-slate-900"
                  >
                    {devices.map((d) => (
                      <option key={d.deviceId} value={d.deviceId}>
                        {d.hostname} ({d.deviceId})
                      </option>
                    ))}
                  </select>
                </label>
                <div className="space-y-1">
                  <span className="font-semibold text-slate-700">Flatpak App ID</span>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      placeholder="org.mozilla.firefox"
                      value={flatpakAppId}
                      onChange={(e) => setFlatpakAppId(e.target.value)}
                      className="flex-1 min-w-0 px-3 py-2 font-mono border border-slate-300 rounded-lg bg-white text-slate-900"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        void handleQueueCommand(targetDeviceId, 'INSTALL_FLATPAK', {
                          appId: flatpakAppId.trim(),
                        })
                      }
                      className="px-3 py-2 text-xs font-semibold text-white bg-green-800 rounded-lg hover:bg-green-900 shrink-0"
                    >
                      Install
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void handleQueueCommand(targetDeviceId, 'UNINSTALL_FLATPAK', {
                          appId: flatpakAppId.trim(),
                        })
                      }
                      className="px-3 py-2 text-xs font-semibold text-red-700 bg-white border border-red-200 rounded-lg hover:bg-red-50 shrink-0"
                    >
                      Remove
                    </button>
                  </div>
                </div>
                <div className="space-y-1">
                  <span className="font-semibold text-slate-700">KDE Notification</span>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      placeholder="Please reboot to finish updates"
                      value={notifyText}
                      onChange={(e) => setNotifyText(e.target.value)}
                      className="flex-1 min-w-0 px-3 py-2 border border-slate-300 rounded-lg bg-white text-slate-900"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        void handleQueueCommand(targetDeviceId, 'NOTIFY_USER', {
                          message: notifyText.trim(),
                        })
                      }
                      className="inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold text-slate-800 bg-slate-100 border border-slate-300 rounded-lg hover:bg-slate-200 shrink-0"
                    >
                      <Bell className="w-3 h-3" />
                      <span>Send</span>
                    </button>
                  </div>
                </div>
              </div>
            </section>
          )}

          {/* Command History */}
          {commands.length > 0 && (
            <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-6 py-3.5 border-b border-slate-200 flex items-center gap-2">
                <Send className="w-3.5 h-3.5 text-slate-500" />
                <h3 className="text-xs font-bold text-slate-900">Recent Remote Commands</h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/70 font-semibold text-slate-500">
                      <th className="py-2 px-4">Command</th>
                      <th className="py-2 px-4">Device</th>
                      <th className="py-2 px-4">Status</th>
                      <th className="py-2 px-4">Result</th>
                      <th className="py-2 px-4 text-right">Created</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {commands.slice(0, 20).map((cmd) => (
                      <tr key={cmd.id}>
                        <td className="py-2.5 px-4 font-mono font-semibold text-slate-900">
                          {cmd.type}
                        </td>
                        <td className="py-2.5 px-4 font-mono text-slate-600">{cmd.deviceId}</td>
                        <td className="py-2.5 px-4">
                          <span
                            className={`font-semibold ${
                              cmd.status === 'completed'
                                ? 'text-green-800'
                                : cmd.status === 'failed'
                                  ? 'text-red-700'
                                  : 'text-slate-600'
                            }`}
                          >
                            {cmd.status}
                          </span>
                        </td>
                        <td className="py-2.5 px-4 text-slate-600 max-w-xs truncate">
                          {cmd.resultMessage || '—'}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono text-slate-500 tabular-nums">
                          {formatIsoDate(cmd.createdAtIso)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* SUB-TAB 3: .BIN INSTALLER & BAZZITE / KDE SETUP                   */}
      {/* ================================================================= */}
      {subTab === 'installer' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex items-center gap-3">
              <img
                src={BRAND_ICON_SRC}
                alt="PWX Global MDM icon"
                referrerPolicy="no-referrer"
                className="w-12 h-12 rounded-xl object-cover border border-slate-200"
              />
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Universal Linux <span className="font-mono">.bin</span> App Installer
                </h3>
                <p className="text-xs text-slate-500">
                  Self-extracting POSIX executable containing the PWX Global icon, KDE/Bazzite agent, and desktop console.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => void handleDownloadInstaller()}
              disabled={downloading}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-green-800 rounded-lg hover:bg-green-900 disabled:opacity-60"
            >
              <Download className="w-4 h-4" />
              <span>{downloading ? 'Building .bin Installer...' : 'Download pwx-global-mdm-linux.bin'}</span>
            </button>

            <div className="space-y-3 text-xs pt-2">
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-700">
                    Bazzite / Fedora Atomic / User Install (recommended)
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopy('installUser', installCmd)}
                    className="inline-flex items-center gap-1 text-green-800 font-semibold hover:underline"
                  >
                    {copiedKey === 'installUser' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    <span>{copiedKey === 'installUser' ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
                <pre className="p-3 bg-slate-900 text-slate-100 rounded-lg font-mono overflow-x-auto">
                  <code>{installCmd}</code>
                </pre>
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-700">
                    System-wide Install with Kiosk <span className="font-mono">[$i]</span> (mutable distros)
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopy('installSys', installSystemCmd)}
                    className="inline-flex items-center gap-1 text-green-800 font-semibold hover:underline"
                  >
                    {copiedKey === 'installSys' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    <span>{copiedKey === 'installSys' ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
                <pre className="p-3 bg-slate-900 text-slate-100 rounded-lg font-mono overflow-x-auto">
                  <code>{installSystemCmd}</code>
                </pre>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div className="space-y-1">
                  <span className="font-semibold text-slate-700">Check Agent Status</span>
                  <pre className="p-2.5 bg-slate-50 border border-slate-200 text-slate-800 rounded-lg font-mono overflow-x-auto">
                    <code>{statusCmd}</code>
                  </pre>
                </div>
                <div className="space-y-1">
                  <span className="font-semibold text-slate-700">Uninstall</span>
                  <pre className="p-2.5 bg-slate-50 border border-slate-200 text-slate-800 rounded-lg font-mono overflow-x-auto">
                    <code>{uninstallCmd}</code>
                  </pre>
                </div>
              </div>
            </div>
          </section>

          <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4 text-xs">
            <h3 className="text-sm font-bold text-slate-900">KDE Plasma 6 &amp; Bazzite APIs Used</h3>
            <ul className="space-y-2.5 text-slate-700">
              <li className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                <strong className="text-slate-900">KDE Kiosk Framework (<span className="font-mono">kdeglobals</span>)</strong>
                <p className="text-slate-600 mt-0.5">
                  Enforces <span className="font-mono">[KDE Action Restrictions]</span> and{' '}
                  <span className="font-mono">[KDE Control Module Restrictions]</span> (adds{' '}
                  <span className="font-mono">[$i]</span> immutability in root/system installs).
                </p>
              </li>
              <li className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                <strong className="text-slate-900">Plasma Shell &amp; KWin D-Bus API</strong>
                <p className="text-slate-600 mt-0.5">
                  Uses <span className="font-mono">qdbus6</span> / <span className="font-mono">gdbus</span> against{' '}
                  <span className="font-mono">org.kde.plasmashell</span> (<span className="font-mono">lockCorona</span>, corporate wallpaper)
                  and <span className="font-mono">org.kde.KWin /KWin reconfigure</span> for live updates without logging out.
                </p>
              </li>
              <li className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                <strong className="text-slate-900">Screen Locker (<span className="font-mono">kwriteconfig6</span> + <span className="font-mono">loginctl</span>)</strong>
                <p className="text-slate-600 mt-0.5">
                  Configures <span className="font-mono">kscreenlockerrc</span> idle timeout &amp; resume lock, and executes remote session locks via{' '}
                  <span className="font-mono">loginctl lock-session</span>.
                </p>
              </li>
              <li className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                <strong className="text-slate-900">Bazzite / Atomic OS &amp; Flatpak</strong>
                <p className="text-slate-600 mt-0.5">
                  Detects <span className="font-mono">/run/ostree-booted</span> automatically, installs cleanly in{' '}
                  <span className="font-mono">~/.local/share/pwx-mdm</span> with a <span className="font-mono">systemd --user</span> timer,
                  monitors <span className="font-mono">rpm-ostree status --json</span>, and manages apps via Flatpak.
                </p>
              </li>
              <li className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                <strong className="text-slate-900">Matching Native Desktop App &amp; Icon</strong>
                <p className="text-slate-600 mt-0.5">
                  Uses the exact PWX Global icon and card layout via PyQt6 / PySide6 on KDE Plasma 6 (with PyQt5 and Tkinter fallbacks for other distros).
                </p>
              </li>
            </ul>
          </section>
        </div>
      )}

      {remoteDevice && user && (
        <LinuxRemoteModal
          device={remoteDevice}
          remoteAccessMode={policy.remoteAccessMode}
          defaultPort={policy.krdpPort}
          getIdToken={() => user.getIdToken()}
          onCommandQueued={() => loadAll()}
          onClose={() => setRemoteDevice(null)}
        />
      )}
    </div>
  );
}
