import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Home,
  Monitor,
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
  getIdToken: () => Promise<string>;
  onClose: () => void;
}

export const DirectAndroidRemoteModal: React.FC<Props> = ({
  device,
  getIdToken,
  onClose,
}) => {
  const [frame, setFrame] = useState<DpcRemoteFrame | null>(null);
  const [active, setActive] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string>('Waiting for the user to start screen sharing on the device...');
  const [sendingInvite, setSendingInvite] = useState(false);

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
          setStatusMsg(
            res.frame.accessibilityEnabled
              ? 'Live · Click the screen to tap or use navigation buttons below.'
              : 'Live (view-only) · Enable Remote Touch Control on the phone to tap remotely.'
          );
        } else {
          setStatusMsg('Waiting for the user to start screen sharing in PWX Global MDM...');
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
        setStatusMsg('Remote Support session ended.');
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
    setSendingInvite(true);
    try {
      const token = await getIdToken();
      await enqueueDirectDpcCommand(token, device.deviceId, 'REQUEST_REMOTE_SUPPORT');
      setStatusMsg('Sent a Remote Support notification prompt to the device (shows on next sync).');
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Unable to send invite.');
    } finally {
      setSendingInvite(false);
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
                Remote Support · {device.deviceName || device.model || device.deviceId}
              </div>
              <div className="text-[11px] font-mono text-slate-500 truncate">{device.deviceId}</div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-200/70"
            aria-label="Close Remote Support"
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
              {active ? 'LIVE SESSION' : 'WAITING'}
            </span>
            <span className="text-slate-600 flex-1 min-w-[200px] truncate" title={statusMsg}>
              {statusMsg}
            </span>
          </div>

          <div className="flex items-center justify-center bg-slate-900 rounded-lg border border-slate-200 min-h-[340px] max-h-[62vh] overflow-hidden">
            {active && frame ? (
              <img
                src={`data:image/jpeg;base64,${frame.imageBase64}`}
                alt="Live Android device screen"
                onClick={handleScreenClick}
                className={`max-h-[60vh] w-auto object-contain select-none ${
                  frame.accessibilityEnabled ? 'cursor-crosshair' : 'cursor-default'
                }`}
              />
            ) : (
              <div className="p-8 text-center space-y-3 max-w-md">
                <Monitor className="w-8 h-8 text-slate-500 mx-auto" />
                <p className="text-xs text-slate-300 leading-relaxed">
                  Open <strong>PWX Global MDM</strong> on this phone and tap{' '}
                  <strong>Start Screen Sharing</strong>. For click-to-tap control, the user can also enable{' '}
                  <strong>Remote Touch Control</strong> inside the app.
                </p>
                <button
                  type="button"
                  disabled={sendingInvite}
                  onClick={() => void handleRequestPrompt()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-green-800 rounded-lg hover:bg-green-900 disabled:opacity-50"
                >
                  <span>{sendingInvite ? 'Sending...' : 'Send Invite Notification'}</span>
                </button>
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
