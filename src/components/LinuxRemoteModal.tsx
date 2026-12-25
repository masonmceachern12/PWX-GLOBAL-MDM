import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Globe,
  Lock,
  Maximize2,
  Minimize2,
  Monitor,
  Play,
  ShieldAlert,
  ShieldCheck,
  Square,
  X,
} from 'lucide-react';
import {
  enqueueLinuxCommand,
  pollLinuxWebRtcSignals,
  sendLinuxWebRtcSignalsBatch,
  type LinuxDeviceRecord,
} from '../services/mdmApiService';

interface Props {
  device: LinuxDeviceRecord;
  remoteAccessMode: 'request' | 'enforced';
  defaultPort?: number;
  getIdToken: () => Promise<string>;
  onCommandQueued?: () => Promise<void> | void;
  onClose: () => void;
}

type ModalTab = 'webrtc' | 'krdp';
type ConnState = 'idle' | 'waiting' | 'connecting' | 'live' | 'error';

const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

const KRDP_PREAUTH_CMD =
  'flatpak permission-set kde-authorized remote-desktop org.kde.krdpserver yes';

function sanitizeHost(raw: string): string {
  const trimmed = (raw || '').trim();
  if (/^[a-zA-Z0-9._:-]+$/.test(trimmed) && trimmed !== '—') {
    return trimmed;
  }
  return '127.0.0.1';
}

function sanitizeFileSlug(raw: string): string {
  return (raw || 'kde-device').replace(/[^a-zA-Z0-9._-]/g, '-').slice(0, 64) || 'kde-device';
}

export const LinuxRemoteModal: React.FC<Props> = ({
  device,
  remoteAccessMode,
  defaultPort = 3389,
  getIdToken,
  onCommandQueued,
  onClose,
}) => {
  const [tab, setTab] = useState<ModalTab>('webrtc');

  // --- Native Wayland WebRTC state (PipeWire + XDG RemoteDesktop Portal) ---
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const dcRef = useRef<RTCDataChannel | null>(null);
  const pollTimerRef = useRef<number | null>(null);
  const pollInFlightRef = useRef(false);
  const outQueueRef = useRef<
    Array<{
      kind: 'offer' | 'answer' | 'ice' | 'bye';
      sdp?: string;
      candidate?: string;
      sdpMLineIndex?: number;
    }>
  >([]);
  const flushingRef = useRef(false);
  const gotOfferRef = useRef(false);
  const lastMoveTsRef = useRef(0);
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);

  const [connState, setConnState] = useState<ConnState>('idle');
  const [webrtcStatus, setWebrtcStatus] = useState<string>(
    device.webrtcReady
      ? 'Ready for live PipeWire / WebRTC remote desktop (same KDE Wayland RemoteDesktop API as krdpserver — zero extra servers).'
      : device.webrtcMissing
        ? `Missing on PC: ${device.webrtcMissing}`
        : 'Click Start Session below. On first connect, approve the one-time KDE portal prompt (saved persistently via restore_token).'
  );
  const [resolution, setResolution] = useState('');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [dcOpen, setDcOpen] = useState(false);
  const [startingMode, setStartingMode] = useState<'request' | 'enforced' | 'stop' | null>(null);

  // --- Native KRdp state ---
  const port =
    device.krdpPort && device.krdpPort >= 1024 && device.krdpPort <= 65535
      ? device.krdpPort
      : defaultPort;
  const host = sanitizeHost(device.ipAddress);
  const allowedUser = (device.requiredAdminUsername || 'pwxadmin').trim().toLowerCase();
  const unitName = device.krdpUnitName || 'app-org.kde.krdpserver.service';
  const rdpUri = `rdp://${encodeURIComponent(allowedUser)}@${host}:${port}`;
  const xfreerdpCmd = `xfreerdp /v:${host}:${port} /u:${allowedUser} /dynamic-resolution`;
  const firewallCmd = `sudo firewall-cmd --permanent --add-port=${port}/tcp && sudo firewall-cmd --reload`;

  const [krdpBusy, setKrdpBusy] = useState<'request' | 'enforced' | 'stop' | null>(null);
  const [krdpStatus, setKrdpStatus] = useState<string>(
    device.krdpRunning
      ? `Native KDE Remote Desktop (KRdp) is running on ${host}:${port}. Connect with KDE Connections, Remmina, or Windows Remote Desktop.`
      : device.krdpAvailable
        ? `KRdp is auto-configured on ${device.hostname} and currently stopped. Start or enforce it below.`
        : `krdpserver was not detected on ${device.hostname} yet.`
  );
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const cleanupPeer = useCallback(() => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    pollInFlightRef.current = false;
    gotOfferRef.current = false;
    outQueueRef.current = [];
    try {
      dcRef.current?.close();
    } catch {
      // ignore
    }
    dcRef.current = null;
    try {
      pcRef.current?.close();
    } catch {
      // ignore
    }
    pcRef.current = null;
    pendingIceRef.current = [];
    setDcOpen(false);
    setResolution('');
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const flushOutgoingSignals = useCallback(async () => {
    if (flushingRef.current) return;
    flushingRef.current = true;
    try {
      while (outQueueRef.current.length > 0) {
        const batch = outQueueRef.current.splice(0, 25);
        try {
          const token = await getIdToken();
          await sendLinuxWebRtcSignalsBatch(token, device.deviceId, batch);
        } catch {
          // Best-effort relay; keep draining subsequent signals
        }
      }
    } finally {
      flushingRef.current = false;
    }
  }, [device.deviceId, getIdToken]);

  const queueOutgoingSignal = useCallback(
    (sig: {
      kind: 'offer' | 'answer' | 'ice' | 'bye';
      sdp?: string;
      candidate?: string;
      sdpMLineIndex?: number;
    }) => {
      outQueueRef.current.push(sig);
      void flushOutgoingSignals();
    },
    [flushOutgoingSignals]
  );

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      cleanupPeer();
    };
  }, [cleanupPeer]);

  const sendInput = useCallback((ev: Record<string, unknown>) => {
    const dc = dcRef.current;
    if (!dc || dc.readyState !== 'open') return;
    try {
      dc.send(JSON.stringify(ev));
    } catch {
      // ignore transient send errors
    }
  }, []);

  const ensurePeerConnection = useCallback(() => {
    if (pcRef.current) return pcRef.current;
    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });

    const bindChannel = (chan: RTCDataChannel) => {
      dcRef.current = chan;
      chan.onopen = () => setDcOpen(true);
      chan.onclose = () => setDcOpen(false);
    };

    pc.ondatachannel = (event) => {
      bindChannel(event.channel);
    };

    pc.ontrack = (event) => {
      const videoEl = videoRef.current;
      if (!videoEl) return;
      // GStreamer webrtcbin may omit msid, leaving event.streams empty — wrap track directly
      const stream =
        event.streams && event.streams[0] ? event.streams[0] : new MediaStream([event.track]);
      videoEl.muted = true;
      videoEl.srcObject = stream;
      void videoEl.play().catch(() => undefined);
    };

    pc.onicecandidate = (event) => {
      if (!event.candidate || !event.candidate.candidate) return;
      queueOutgoingSignal({
        kind: 'ice',
        candidate: event.candidate.candidate,
        sdpMLineIndex: event.candidate.sdpMLineIndex ?? 0,
      });
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') {
        setConnState('live');
        setWebrtcStatus(
          `Live WebRTC PipeWire stream connected to ${device.hostname}. Click the video to control mouse & keyboard.`
        );
      } else if (pc.connectionState === 'connecting') {
        setConnState('connecting');
        setWebrtcStatus('Negotiating encrypted WebRTC connection...');
      } else if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
        setConnState('error');
        setWebrtcStatus(`WebRTC connection ${pc.connectionState}. Click Start Session to reconnect.`);
      } else if (pc.connectionState === 'closed') {
        setConnState('idle');
      }
    };

    pcRef.current = pc;
    return pc;
  }, [device.hostname, queueOutgoingSignal]);

  const startSignalPolling = useCallback(() => {
    if (pollTimerRef.current !== null) return;
    pollTimerRef.current = window.setInterval(() => {
      if (pollInFlightRef.current) return;
      pollInFlightRef.current = true;
      void (async () => {
        try {
          const token = await getIdToken();
          const signals = await pollLinuxWebRtcSignals(token, device.deviceId);
          for (const sig of signals) {
            if (sig.kind === 'offer' && sig.sdp) {
              gotOfferRef.current = true;
              setConnState('connecting');
              setWebrtcStatus('Received WebRTC video offer from PC. Answering...');
              const pc = ensurePeerConnection();
              await pc.setRemoteDescription({ type: 'offer', sdp: sig.sdp });
              const queued = pendingIceRef.current.splice(0);
              for (const cand of queued) {
                try {
                  await pc.addIceCandidate(cand);
                } catch {
                  // ignore stale candidate
                }
              }
              const answer = await pc.createAnswer();
              await pc.setLocalDescription(answer);
              if (answer.sdp) {
                queueOutgoingSignal({
                  kind: 'answer',
                  sdp: answer.sdp,
                });
              }
            } else if (sig.kind === 'ice' && sig.candidate) {
              const cand: RTCIceCandidateInit = {
                candidate: sig.candidate,
                sdpMLineIndex: sig.sdpMLineIndex ?? 0,
              };
              const pc = pcRef.current;
              if (pc && pc.remoteDescription) {
                try {
                  await pc.addIceCandidate(cand);
                } catch {
                  // ignore duplicate candidate
                }
              } else {
                pendingIceRef.current.push(cand);
              }
            } else if (sig.kind === 'bye' && gotOfferRef.current) {
              cleanupPeer();
              setConnState('idle');
              setWebrtcStatus('Remote desktop session ended.');
              break;
            }
          }
        } catch {
          // keep polling
        } finally {
          pollInFlightRef.current = false;
        }
      })();
    }, 350);
  }, [cleanupPeer, device.deviceId, ensurePeerConnection, getIdToken, queueOutgoingSignal]);

  const handleStartWebRtc = async (mode: 'request' | 'enforced') => {
    setStartingMode(mode);
    cleanupPeer();
    setConnState('waiting');
    try {
      const token = await getIdToken();
      await enqueueLinuxCommand(token, device.deviceId, 'START_REMOTE_CONTROL', {
        mode,
        transport: 'live',
      });
      ensurePeerConnection();
      startSignalPolling();
      setWebrtcStatus(
        `Waiting for ${device.hostname} to open KDE Wayland RemoteDesktop portal & stream PipeWire video (~8s). First connection prompts once on the PC and saves a restore token.`
      );
      await onCommandQueued?.();
    } catch (err) {
      setConnState('error');
      setWebrtcStatus(err instanceof Error ? err.message : 'Unable to start WebRTC session.');
    } finally {
      setStartingMode(null);
    }
  };

  const handleStopWebRtc = async () => {
    setStartingMode('stop');
    sendInput({ type: 'stop' });
    try {
      const token = await getIdToken();
      await sendLinuxWebRtcSignalsBatch(token, device.deviceId, [{ kind: 'bye' }]);
      await enqueueLinuxCommand(token, device.deviceId, 'STOP_REMOTE_CONTROL', {
        transport: 'live',
      });
      await onCommandQueued?.();
    } catch {
      // ignore errors during stop
    } finally {
      cleanupPeer();
      setConnState('idle');
      setWebrtcStatus('WebRTC remote session stopped.');
      setStartingMode(null);
    }
  };

  const getNormCoords = (e: React.PointerEvent<HTMLVideoElement> | React.WheelEvent<HTMLVideoElement>) => {
    const el = videoRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const vw = el.videoWidth || rect.width;
    const vh = el.videoHeight || rect.height;
    const videoAspect = vw / vh;
    const boxAspect = rect.width / rect.height;
    let drawW = rect.width;
    let drawH = rect.height;
    let offsetX = 0;
    let offsetY = 0;
    if (boxAspect > videoAspect) {
      drawW = rect.height * videoAspect;
      offsetX = (rect.width - drawW) / 2;
    } else {
      drawH = rect.width / videoAspect;
      offsetY = (rect.height - drawH) / 2;
    }
    const x = Math.max(0, Math.min(1, (e.clientX - rect.left - offsetX) / drawW));
    const y = Math.max(0, Math.min(1, (e.clientY - rect.top - offsetY) / drawH));
    return { x, y };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLVideoElement>) => {
    if (connState !== 'live' || !dcOpen) return;
    const now = performance.now();
    if (now - lastMoveTsRef.current < 35) return;
    lastMoveTsRef.current = now;
    const coords = getNormCoords(e);
    if (coords) sendInput({ type: 'move', x: coords.x, y: coords.y });
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLVideoElement>) => {
    if (connState !== 'live' || !dcOpen) return;
    e.currentTarget.focus();
    const coords = getNormCoords(e);
    if (coords) sendInput({ type: 'move', x: coords.x, y: coords.y });
    sendInput({ type: 'button', button: e.button, down: true });
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLVideoElement>) => {
    if (connState !== 'live' || !dcOpen) return;
    sendInput({ type: 'button', button: e.button, down: false });
  };

  const handleWheel = (e: React.WheelEvent<HTMLVideoElement>) => {
    if (connState !== 'live' || !dcOpen) return;
    e.preventDefault();
    sendInput({ type: 'wheel', dx: e.deltaX, dy: e.deltaY });
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLVideoElement>) => {
    if (connState !== 'live' || !dcOpen) return;
    e.preventDefault();
    sendInput({ type: 'key', key: e.key, down: true });
  };

  const handleKeyUp = (e: React.KeyboardEvent<HTMLVideoElement>) => {
    if (connState !== 'live' || !dcOpen) return;
    e.preventDefault();
    sendInput({ type: 'key', key: e.key, down: false });
  };

  const toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (stageRef.current) {
        await stageRef.current.requestFullscreen();
      }
    } catch {
      // ignore fullscreen errors
    }
  };

  const handleCopy = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800);
    } catch {
      setKrdpStatus('Unable to copy to clipboard.');
    }
  };

  const handleDownloadRdp = () => {
    const rdpLines = [
      `full address:s:${host}:${port}`,
      `username:s:${allowedUser}`,
      'prompt for credentials:i:1',
      'screen mode id:i:2',
      'use multimon:i:0',
      'dynamic resolution:i:1',
      'authentication level:i:2',
      'enablecredsspsupport:i:1',
      'redirectclipboard:i:1',
      'autoreconnection enabled:i:1',
    ].join('\r\n');
    const blob = new Blob([rdpLines + '\r\n'], { type: 'application/x-rdp' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${sanitizeFileSlug(device.hostname)}-krdp.rdp`;
    a.click();
    URL.revokeObjectURL(url);
    setKrdpStatus(`Downloaded ${sanitizeFileSlug(device.hostname)}-krdp.rdp for ${host}:${port}.`);
  };

  const handleStartKrdp = async (mode: 'request' | 'enforced') => {
    setKrdpBusy(mode);
    try {
      const token = await getIdToken();
      await enqueueLinuxCommand(token, device.deviceId, 'START_REMOTE_CONTROL', {
        mode,
        transport: 'krdp',
        port,
      });
      setKrdpStatus(
        mode === 'enforced'
          ? `Queued auto-configured KRdp start & autostart on :${port} (user ${allowedUser}).`
          : `Queued auto-configured KRdp start request on :${port} (user ${allowedUser}).`
      );
      await onCommandQueued?.();
    } catch (err) {
      setKrdpStatus(err instanceof Error ? err.message : 'Unable to start KRdp.');
    } finally {
      setKrdpBusy(null);
    }
  };

  const handleStopKrdp = async () => {
    setKrdpBusy('stop');
    try {
      const token = await getIdToken();
      await enqueueLinuxCommand(token, device.deviceId, 'STOP_REMOTE_CONTROL', {
        transport: 'krdp',
      });
      setKrdpStatus(`Queued stop for native KDE Remote Desktop (${unitName}).`);
      await onCommandQueued?.();
    } catch (err) {
      setKrdpStatus(err instanceof Error ? err.message : 'Unable to stop KRdp.');
    } finally {
      setKrdpBusy(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
      <div className="w-full max-w-5xl bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xl max-h-[94vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 bg-slate-50 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <Monitor className="w-4 h-4 text-green-800 shrink-0" />
            <div className="min-w-0">
              <div className="text-sm font-semibold text-slate-900 truncate">
                KDE Remote Desktop · {device.hostname}
              </div>
              <div className="text-[11px] font-mono text-slate-500 truncate">
                {device.deviceId} · Account: {device.runningAsUser} · Agent: v{device.agentVersion} · Policy: {remoteAccessMode}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              cleanupPeer();
              onClose();
            }}
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-200/70"
            aria-label="Close remote desktop modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="px-5 pt-3.5 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="inline-flex p-1 bg-slate-100 rounded-lg gap-1" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'webrtc'}
              onClick={() => setTab('webrtc')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                tab === 'webrtc'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Globe className="w-3.5 h-3.5" />
              <span>Live WebRTC (PipeWire)</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'krdp'}
              onClick={() => setTab('krdp')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                tab === 'krdp'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Monitor className="w-3.5 h-3.5" />
              <span>Native KDE KRdp (.rdp)</span>
            </button>
          </div>
          {tab === 'webrtc' && (
            <div className="text-[11px] font-mono text-slate-500">
              {connState === 'live'
                ? `LIVE${resolution ? ` · ${resolution}` : ''}${dcOpen ? ' · Input ready' : ''}`
                : connState === 'waiting'
                  ? 'WAITING FOR AGENT'
                  : connState === 'connecting'
                    ? 'CONNECTING'
                    : device.webrtcReady
                      ? 'PipeWire + WebRTC Ready'
                      : 'Check PC WebRTC deps'}
            </div>
          )}
        </div>

        <div className="p-5 overflow-y-auto flex-1">
          {tab === 'webrtc' ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-slate-600 flex-1 min-w-[240px]">{webrtcStatus}</span>
                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={startingMode !== null}
                    onClick={() => void handleStartWebRtc('request')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 font-semibold text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50"
                  >
                    <Play className="w-3 h-3" />
                    <span>{startingMode === 'request' ? 'Starting...' : 'Start Session'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={startingMode !== null}
                    onClick={() => void handleStartWebRtc('enforced')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 font-semibold text-white bg-green-800 rounded-lg hover:bg-green-900 disabled:opacity-50"
                  >
                    <ShieldCheck className="w-3 h-3" />
                    <span>{startingMode === 'enforced' ? 'Starting...' : 'Enforce Session'}</span>
                  </button>
                  {(connState === 'waiting' || connState === 'connecting' || connState === 'live') && (
                    <button
                      type="button"
                      disabled={startingMode !== null}
                      onClick={() => void handleStopWebRtc()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 font-semibold text-red-700 bg-red-50 border border-red-200 rounded-lg hover:bg-red-100 disabled:opacity-50"
                    >
                      <Square className="w-3 h-3" />
                      <span>Stop</span>
                    </button>
                  )}
                </div>
              </div>

              <div
                ref={stageRef}
                className="relative bg-slate-950 rounded-xl border border-slate-800 overflow-hidden flex items-center justify-center min-h-[380px] max-h-[60vh]"
              >
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  tabIndex={0}
                  onLoadedMetadata={(e) => {
                    const v = e.currentTarget;
                    if (v.videoWidth && v.videoHeight) {
                      setResolution(`${v.videoWidth}x${v.videoHeight}`);
                    }
                  }}
                  onPointerMove={handlePointerMove}
                  onPointerDown={handlePointerDown}
                  onPointerUp={handlePointerUp}
                  onWheel={handleWheel}
                  onKeyDown={handleKeyDown}
                  onKeyUp={handleKeyUp}
                  onContextMenu={(e) => e.preventDefault()}
                  className={`w-full max-h-[60vh] object-contain outline-none ${
                    connState === 'live' ? 'block cursor-crosshair' : 'hidden'
                  }`}
                />
                {connState !== 'live' && (
                  <div className="text-center p-8 text-xs text-slate-400 space-y-2 max-w-lg">
                    <Globe className="w-8 h-8 mx-auto opacity-40" />
                    <p className="font-semibold text-slate-200">
                      Real Wayland WebRTC Remote Desktop
                    </p>
                    <p className="text-[11px] text-slate-400">
                      Streams live VP8 video from <span className="font-mono">PipeWire</span> via KDE&apos;s official{' '}
                      <span className="font-mono">org.freedesktop.portal.RemoteDesktop</span> API directly into your browser with real mouse &amp; keyboard control over a WebRTC DataChannel. Zero extra servers, zero Docker, zero manual RDP setup.
                    </p>
                    {!device.webrtcReady && device.webrtcMissing && (
                      <p className="text-[11px] text-amber-300 font-mono">
                        Detected missing: {device.webrtcMissing}
                      </p>
                    )}
                  </div>
                )}
              </div>

              {connState === 'live' && (
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        sendInput({ type: 'key', key: 'Meta', down: true });
                        sendInput({ type: 'key', key: 'Meta', down: false });
                      }}
                      className="px-2.5 py-1 font-mono text-slate-700 bg-slate-100 border border-slate-200 rounded-md hover:bg-slate-200"
                    >
                      Super
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        sendInput({ type: 'key', key: 'Escape', down: true });
                        sendInput({ type: 'key', key: 'Escape', down: false });
                      }}
                      className="px-2.5 py-1 font-mono text-slate-700 bg-slate-100 border border-slate-200 rounded-md hover:bg-slate-200"
                    >
                      Esc
                    </button>
                    <button
                      type="button"
                      onClick={() => sendInput({ type: 'lock' })}
                      className="inline-flex items-center gap-1 px-2.5 py-1 font-semibold text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50"
                    >
                      <Lock className="w-3 h-3" />
                      <span>Lock PC</span>
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => void toggleFullscreen()}
                    className="inline-flex items-center gap-1 px-2.5 py-1 font-semibold text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50"
                  >
                    {isFullscreen ? <Minimize2 className="w-3 h-3" /> : <Maximize2 className="w-3 h-3" />}
                    <span>{isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}</span>
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                <div className="p-2.5 rounded-lg border border-slate-200 bg-slate-50">
                  <div className="text-[11px] text-slate-500">KRdp Server</div>
                  <div
                    className={`font-semibold mt-0.5 ${
                      device.krdpRunning
                        ? 'text-green-800'
                        : device.krdpAvailable
                          ? 'text-amber-700'
                          : 'text-slate-600'
                    }`}
                  >
                    {device.krdpRunning ? 'Running' : device.krdpAvailable ? 'Stopped' : 'Not installed'}
                  </div>
                </div>
                <div className="p-2.5 rounded-lg border border-slate-200 bg-slate-50">
                  <div className="text-[11px] text-slate-500">RDP Endpoint</div>
                  <div className="font-mono font-semibold text-slate-900 mt-0.5 truncate">
                    {host}:{port}
                  </div>
                </div>
                <div className="p-2.5 rounded-lg border border-slate-200 bg-slate-50">
                  <div className="text-[11px] text-slate-500">Allowed User</div>
                  <div className="font-mono font-semibold text-slate-900 mt-0.5 truncate">
                    {allowedUser}
                  </div>
                </div>
                <div className="p-2.5 rounded-lg border border-slate-200 bg-slate-50">
                  <div className="text-[11px] text-slate-500">Wayland Portal</div>
                  <div className="font-semibold text-slate-900 mt-0.5 flex items-center gap-1">
                    {device.krdpAuthorized ? (
                      <>
                        <ShieldCheck className="w-3.5 h-3.5 text-green-800 shrink-0" />
                        <span>Authorized</span>
                      </>
                    ) : (
                      <span className="text-slate-600">Auto-set on sync</span>
                    )}
                  </div>
                </div>
              </div>

              <div className="text-[11px] font-mono text-slate-500">
                Systemd unit: <span className="text-slate-700">{unitName}</span>
              </div>

              <div className="p-3 rounded-lg border border-slate-200 bg-slate-50 text-xs text-slate-700">
                {krdpStatus}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={krdpBusy !== null}
                  onClick={() => void handleStartKrdp('request')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>{krdpBusy === 'request' ? 'Starting...' : 'Start KRdp (Request)'}</span>
                </button>
                <button
                  type="button"
                  disabled={krdpBusy !== null}
                  onClick={() => void handleStartKrdp('enforced')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-green-800 rounded-lg hover:bg-green-900 disabled:opacity-50"
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>{krdpBusy === 'enforced' ? 'Enforcing...' : 'Enforce KRdp (Autostart)'}</span>
                </button>
                <button
                  type="button"
                  disabled={krdpBusy !== null}
                  onClick={() => void handleStopKrdp()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-red-700 bg-red-50 border border-red-200 rounded-lg hover:bg-red-100 disabled:opacity-50"
                >
                  <Square className="w-3.5 h-3.5" />
                  <span>{krdpBusy === 'stop' ? 'Stopping...' : 'Stop KRdp'}</span>
                </button>
              </div>

              <div className="border-t border-slate-200 pt-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-xs font-bold text-slate-900">Connect with Native RDP Client</h4>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleDownloadRdp}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-green-800 rounded-lg hover:bg-green-900"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Download .rdp File</span>
                    </button>
                    <a
                      href={rdpUri}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>Open rdp://</span>
                    </a>
                  </div>
                </div>

                <div className="space-y-2 text-xs">
                  <div className="flex items-center gap-2">
                    <code className="flex-1 px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded font-mono text-[11px] text-slate-800 overflow-x-auto">
                      {rdpUri}
                    </code>
                    <button
                      type="button"
                      onClick={() => void handleCopy('uri', rdpUri)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 font-semibold text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-100 shrink-0"
                    >
                      {copiedKey === 'uri' ? <Check className="w-3 h-3 text-green-800" /> : <Copy className="w-3 h-3" />}
                      <span>{copiedKey === 'uri' ? 'Copied' : 'Copy URI'}</span>
                    </button>
                  </div>
                  <div className="flex items-center gap-2">
                    <code className="flex-1 px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded font-mono text-[11px] text-slate-800 overflow-x-auto">
                      {xfreerdpCmd}
                    </code>
                    <button
                      type="button"
                      onClick={() => void handleCopy('xfreerdp', xfreerdpCmd)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 font-semibold text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-100 shrink-0"
                    >
                      {copiedKey === 'xfreerdp' ? <Check className="w-3 h-3 text-green-800" /> : <Copy className="w-3 h-3" />}
                      <span>{copiedKey === 'xfreerdp' ? 'Copied' : 'Copy CLI'}</span>
                    </button>
                  </div>
                </div>
              </div>

              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg text-[11px] text-slate-600 space-y-2.5">
                <div className="flex items-start gap-2">
                  <ShieldAlert className="w-3.5 h-3.5 mt-0.5 text-slate-500 shrink-0" />
                  <p>
                    Optional manual commands (the agent already auto-configures <span className="font-mono">krdpserverrc</span>, TLS cert, and portal pre-authorization on sync):
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <code className="flex-1 px-2.5 py-1.5 bg-white border border-slate-200 rounded font-mono text-[11px] text-slate-800 overflow-x-auto">
                    {KRDP_PREAUTH_CMD}
                  </code>
                  <button
                    type="button"
                    onClick={() => void handleCopy('preauth', KRDP_PREAUTH_CMD)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 font-semibold text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-100 shrink-0"
                  >
                    {copiedKey === 'preauth' ? <Check className="w-3 h-3 text-green-800" /> : <Copy className="w-3 h-3" />}
                    <span>{copiedKey === 'preauth' ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
                <div className="flex items-center gap-2">
                  <code className="flex-1 px-2.5 py-1.5 bg-white border border-slate-200 rounded font-mono text-[11px] text-slate-800 overflow-x-auto">
                    {firewallCmd}
                  </code>
                  <button
                    type="button"
                    onClick={() => void handleCopy('fw', firewallCmd)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 font-semibold text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-100 shrink-0"
                  >
                    {copiedKey === 'fw' ? <Check className="w-3 h-3 text-green-800" /> : <Copy className="w-3 h-3" />}
                    <span>{copiedKey === 'fw' ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
