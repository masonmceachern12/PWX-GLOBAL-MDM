import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Copy,
  Home,
  Monitor,
  ShieldAlert,
  Square,
  X,
} from 'lucide-react';
import {
  enqueueDirectDpcCommand,
  fetchDpcRemoteFrame,
  sendDpcRemoteInput,
  type DpcRemoteFrame,
  type MdmCheckinRecord,
} from '../services/mdmApiService';

interface Props {
  device: MdmCheckinRecord;
  remoteControlMode: 'request' | 'enforced';
  getIdToken: () => Promise<string>;
  onClose: () => void;
}

const ADB_ENABLE_CMD =
  'adb shell settings put secure enabled_accessibility_services com.pwxglobal.mdmagent/.PwxRemoteAccessibilityService';

export const DirectAndroidRemoteModal: React.FC<Props> = ({
  device,
  remoteControlMode,
  getIdToken,
  onClose,
}) => {
  const [frame, setFrame] = useState<DpcRemoteFrame | null>(null);
  const [active, setActive] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string>(
    remoteControlMode === 'enforced'
      ? 'Ready for admin-enforced remote control (uses Android 11+ Accessibility capture with visible indicator).'
      : 'Waiting for the user to start screen sharing on the device...'
  );
  const [sendingAction, setSendingAction] = useState<'invite' | 'enforce' | null>(null);
  const [copiedAdb, setCopiedAdb] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const poll = async () => {
      try {
        const token = await getIdToken();
        const res = await fetchDpcRemoteFrame(token, device.deviceId);
        if (cancelled) return;
        setActive(res.active);
        setFrame(res.frame);
        if (res.active && res.frame) {
          if (res.frame.captureSource === 'enforced_accessibility') {
            setStatusMsg('Live (Enforced) · Click the screen to tap or use navigation buttons below.');
          } else {
            setStatusMsg(
              res.frame.accessibilityEnabled
                ? 'Live (User Shared) · Click the screen to tap or use navigation buttons below.'
                : 'Live (View-only) · Enable Remote Touch Control on the phone to tap remotely.'
            );
          }
        }
      } catch (err) {
        if (!cancelled) {
          setStatusMsg(err instanceof Error ? err.message : 'Unable to reach remote relay.');
        }
      }
    };
    void poll();
    const timer = window.setInterval(() => void poll(), 1200);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [device.deviceId, getIdToken]);

  const sendAction = async (payload: {
    type: 'tap' | 'swipe' | 'back' | 'home' | 'recents' | 'stop';
    x?: number;
    y?: number;
  }) => {
    try {
      const token = await getIdToken();
      await sendDpcRemoteInput(token, device.deviceId, payload);
      if (payload.type === 'stop') {
        setActive(false);
        setFrame(null);
        setStatusMsg('Remote session ended.');
      }
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Unable to send action.');
    }
  };

  const handleScreenClick = (e: React.MouseEvent<HTMLImageElement>) => {
    if (!active || !frame?.accessibilityEnabled) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    void sendAction({ type: 'tap', x, y });
  };

  const handleRequestPrompt = async () => {
    setSendingAction('invite');
    try {
      const token = await getIdToken();
      await enqueueDirectDpcCommand(token, device.deviceId, 'REQUEST_REMOTE_SUPPORT');
      setStatusMsg('Sent a Remote Support notification prompt to the device (shows on next sync).');
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Unable to send invite.');
    } finally {
      setSendingAction(null);
    }
  };

  const handleEnforceStart = async () => {
    setSendingAction('enforce');
    try {
      const token = await getIdToken();
      await enqueueDirectDpcCommand(token, device.deviceId, 'START_REMOTE_CONTROL');
      setStatusMsg(
        'Queued enforced remote control start (runs automatically on next check-in when Accessibility is enabled; falls back to prompt otherwise).'
      );
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Unable to queue enforced session.');
    } finally {
      setSendingAction(null);
    }
  };

  const handleCopyAdb = async () => {
    try {
      await navigator.clipboard.writeText(ADB_ENABLE_CMD);
      setCopiedAdb(true);
      window.setTimeout(() => setCopiedAdb(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
      <div className="w-full max-w-2xl bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xl">
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 bg-slate-50">
          <div className="flex items-center gap-2 min-w-0">
            <Monitor className="w-4 h-4 text-green-800 shrink-0" />
            <div className="min-w-0">
              <div className="text-sm font-semibold text-slate-900 truncate">
                Remote Control · {device.deviceName || device.model || device.deviceId}
              </div>
              <div className="text-[11px] font-mono text-slate-500 truncate">
                {device.deviceId} · Policy:{' '}
                {remoteControlMode === 'enforced' ? 'Enforced (Unattended)' : 'Request (User Consent)'}
                {typeof device.accessibilityEnabled === 'boolean'
                  ? ` · Accessibility: ${device.accessibilityEnabled ? 'Enabled' : 'Not enabled'}`
                  : ''}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-200/70"
            aria-label="Close Remote Control"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <span
              className={`font-semibold px-2 py-0.5 rounded border ${
                active
                  ? 'bg-green-100 text-green-800 border-green-200'
                  : 'bg-slate-100 text-slate-600 border-slate-200'
              }`}
            >
              {active
                ? frame?.captureSource === 'enforced_accessibility'
                  ? 'LIVE · ENFORCED'
                  : 'LIVE · SHARED'
                : 'WAITING'}
            </span>
            <span className="text-slate-600 flex-1 min-w-[200px] truncate" title={statusMsg}>
              {statusMsg}
            </span>
          </div>

          <div className="flex items-center justify-center bg-slate-900 rounded-lg border border-slate-200 min-h-[340px] max-h-[60vh] overflow-hidden">
            {active && frame ? (
              <img
                src={`data:image/jpeg;base64,${frame.imageBase64}`}
                alt="Live Android device screen"
                onClick={handleScreenClick}
                className={`max-h-[58vh] w-auto object-contain select-none ${
                  frame.accessibilityEnabled ? 'cursor-crosshair' : 'cursor-default'
                }`}
              />
            ) : (
              <div className="p-7 text-center space-y-4 max-w-lg">
                <Monitor className="w-8 h-8 text-slate-500 mx-auto" />
                <p className="text-xs text-slate-300 leading-relaxed">
                  Choose <strong>Request Support</strong> to prompt the user for screen sharing, or{' '}
                  <strong>Enforce Remote Control</strong> to start an unattended session on Android 11+
                  devices with Accessibility enabled during provisioning. Active sessions always show a
                  visible notification on the device.
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    disabled={sendingAction !== null}
                    onClick={() => void handleRequestPrompt()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-900 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 disabled:opacity-50"
                  >
                    <span>{sendingAction === 'invite' ? 'Sending...' : 'Request (Prompt User)'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={sendingAction !== null}
                    onClick={() => void handleEnforceStart()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-green-800 rounded-lg hover:bg-green-900 disabled:opacity-50"
                  >
                    <ShieldAlert className="w-3.5 h-3.5" />
                    <span>
                      {sendingAction === 'enforce' ? 'Queueing...' : 'Enforce Remote Control'}
                    </span>
                  </button>
                </div>
                {device.accessibilityEnabled === false && (
                  <div className="text-left bg-slate-800 border border-slate-700 rounded-lg p-2.5 space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-[11px] text-slate-300">
                      <span className="font-semibold">One-time provisioning (ADB)</span>
                      <button
                        type="button"
                        onClick={() => void handleCopyAdb()}
                        className="inline-flex items-center gap-1 text-slate-200 hover:text-white"
                      >
                        {copiedAdb ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                        <span>{copiedAdb ? 'Copied' : 'Copy'}</span>
                      </button>
                    </div>
                    <code className="block text-[10px] font-mono text-slate-400 break-all">
                      {ADB_ENABLE_CMD}
                    </code>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={!active || !frame?.accessibilityEnabled}
                onClick={() => void sendAction({ type: 'back' })}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-40"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back</span>
              </button>
              <button
                type="button"
                disabled={!active || !frame?.accessibilityEnabled}
                onClick={() => void sendAction({ type: 'home' })}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-40"
              >
                <Home className="w-3.5 h-3.5" />
                <span>Home</span>
              </button>
              <button
                type="button"
                disabled={!active || !frame?.accessibilityEnabled}
                onClick={() => void sendAction({ type: 'recents' })}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-40"
              >
                <Square className="w-3.5 h-3.5" />
                <span>Recents</span>
              </button>
            </div>
            <button
              type="button"
              disabled={!active}
              onClick={() => void sendAction({ type: 'stop' })}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-red-800 bg-red-50 border border-red-200 rounded-lg hover:bg-red-100 disabled:opacity-40"
            >
              <span>End Session</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
