// ============================================================================
// PWX Global MDM — Shared Linux, KDE Plasma 6 & Bazzite Types, Validators,
// Remote Control Relay Types & Distro-Universal `.bin` Installer Builder
// ============================================================================

export type LinuxCommandType =
  | 'SYNC_POLICY'
  | 'LOCK_SESSION'
  | 'REBOOT'
  | 'UPDATE_FLATPAKS'
  | 'CHECK_OS_UPDATE'
  | 'INSTALL_FLATPAK'
  | 'UNINSTALL_FLATPAK'
  | 'LOCK_WIDGETS'
  | 'UNLOCK_WIDGETS'
  | 'RECONFIGURE_KDE'
  | 'SET_WALLPAPER'
  | 'NOTIFY_USER'
  | 'START_REMOTE_CONTROL'
  | 'STOP_REMOTE_CONTROL'
  | 'UPDATE_AGENT'
  | 'ENABLE_KRDP';

export const ALLOWED_LINUX_COMMANDS = new Set<LinuxCommandType>([
  'SYNC_POLICY',
  'LOCK_SESSION',
  'REBOOT',
  'UPDATE_FLATPAKS',
  'CHECK_OS_UPDATE',
  'INSTALL_FLATPAK',
  'UNINSTALL_FLATPAK',
  'LOCK_WIDGETS',
  'UNLOCK_WIDGETS',
  'RECONFIGURE_KDE',
  'SET_WALLPAPER',
  'NOTIFY_USER',
  'START_REMOTE_CONTROL',
  'STOP_REMOTE_CONTROL',
  'UPDATE_AGENT',
  'ENABLE_KRDP',
]);

export interface LinuxMdmPolicy {
  ownerId: string;
  updatedAtIso: string;
  orgName: string;
  pollIntervalMinutes: number;
  // KDE Plasma 6 Kiosk Framework (kdeglobals)
  enforceKioskImmutability: boolean;
  lockPlasmaWidgets: boolean;
  disableKRunner: boolean;
  disableLogout: boolean;
  disableLockScreenAction: boolean;
  disablePrinting: boolean;
  disableShellAccess: boolean;
  restrictKcmNetwork: boolean;
  restrictKcmUsers: boolean;
  restrictKcmBluetooth: boolean;
  restrictKcmWallpaper: boolean;
  // Screen Lock (kscreenlockerrc / logind)
  enforceScreenLock: boolean;
  screenLockTimeoutMinutes: number;
  lockOnResume: boolean;
  // Corporate Wallpaper (org.kde.plasmashell D-Bus)
  wallpaperUrl: string;
  // Bazzite / Flatpak & OS Policy
  requiredFlatpaks: string[];
  blockedFlatpaks: string[];
  autoUpdateFlatpaks: boolean;
  flatpakRestrictHostFs: boolean;
  requireFirewallActive: boolean;
  requireDiskEncryption: boolean;
  // Native KDE Plasma 6 Remote Desktop (KRdp / krdpserver)
  remoteAccessEnabled: boolean;
  remoteAccessMode: 'request' | 'enforced';
  krdpPort: number;
  krdpAutostart: boolean;
  krdpSystemUserEnabled: boolean;
  // Agent Auto-Update
  autoUpdateAgent: boolean;
  agentUpdateUrl: string;
  // Dedicated IT Admin Account & Tamper Protection
  restrictToAdminAccount: boolean;
  requiredAdminUsername: string;
  requiredAdminDisplayName: string;
  preventNonAdminStop: boolean;
  // Compliance Notice
  complianceBannerMessage: string;
}

export interface LinuxDeviceRecord {
  ownerId: string;
  deviceId: string;
  hostname: string;
  distroName: string;
  distroId: string;
  osVersion: string;
  kernelVersion: string;
  desktopEnv: string;
  kdeVersion: string;
  isImmutableOs: boolean;
  ostreeDeployment: string;
  installMode: 'user' | 'system';
  agentVersion: string;
  agentVersionCode: number;
  runningAsUser: string;
  requiredAdminUsername: string;
  adminAccountLocked: boolean;
  tamperProtected: boolean;
  remoteAccessReady: boolean;
  remoteTool: string;
  inputTool: string;
  webrtcReady: boolean;
  webrtcMissing: string;
  krdpAvailable: boolean;
  krdpRunning: boolean;
  krdpPort: number;
  krdpUnitName: string;
  krdpAuthorized: boolean;
  remoteSessionActive: boolean;
  lastUpdateStatus: string;
  diskEncrypted: boolean;
  firewallActive: boolean;
  screenLockCompliant: boolean;
  batteryPct: number | null;
  ipAddress: string;
  flatpakCount: number;
  flatpakApps: string[];
  pendingOsUpdate: boolean;
  policyAppliedAtIso: string;
  policySyncStatus: string;
  lastCheckInIso: string;
}

export interface LinuxCommand {
  id: string;
  ownerId: string;
  deviceId: string;
  type: LinuxCommandType;
  payload?: Record<string, unknown>;
  status: 'queued' | 'delivered' | 'completed' | 'failed';
  resultMessage?: string;
  createdAtIso: string;
  deliveredAtIso?: string;
  completedAtIso?: string;
}

export interface LinuxRemoteFrame {
  imageBase64: string;
  mimeType: 'image/jpeg' | 'image/png';
  width: number;
  height: number;
  captureTool: string;
  inputTool: string;
  inputEnabled: boolean;
  captureSource: 'request' | 'enforced';
  updatedAtMs: number;
  updatedAtIso: string;
}

export type LinuxRemoteActionType =
  | 'tap'
  | 'double_tap'
  | 'right_click'
  | 'swipe'
  | 'key'
  | 'text'
  | 'lock'
  | 'stop';

export interface LinuxRemoteAction {
  type: LinuxRemoteActionType;
  x?: number;
  y?: number;
  x2?: number;
  y2?: number;
  key?: string;
  text?: string;
  ts: number;
}

export const LINUX_REMOTE_ALLOWED_ACTIONS = new Set<LinuxRemoteActionType>([
  'tap',
  'double_tap',
  'right_click',
  'swipe',
  'key',
  'text',
  'lock',
  'stop',
]);

export const LINUX_REMOTE_ALLOWED_KEYS = new Set([
  'Escape',
  'Return',
  'BackSpace',
  'Tab',
  'Super_L',
  'space',
  'Up',
  'Down',
  'Left',
  'Right',
]);

export interface LinuxWebRtcSignal {
  id: string;
  from: 'admin' | 'agent';
  kind: 'offer' | 'answer' | 'ice' | 'bye';
  sdp?: string;
  candidate?: string;
  sdpMLineIndex?: number;
  ts: number;
}

export function sanitizeLinuxWebRtcSignal(
  body: Record<string, unknown>,
  from: 'admin' | 'agent'
): { deviceId: string; signal: LinuxWebRtcSignal } {
  const deviceId = sanitizeLinuxDeviceId(body.deviceId);
  if (!deviceId || deviceId.length < 3) {
    throw new Error('Valid deviceId is required.');
  }
  const kind = String(body.kind || '').trim();
  if (kind !== 'offer' && kind !== 'answer' && kind !== 'ice' && kind !== 'bye') {
    throw new Error('Invalid WebRTC signal kind.');
  }
  const signal: LinuxWebRtcSignal = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
    from,
    kind,
    ts: Date.now(),
  };
  if (kind === 'offer' || kind === 'answer') {
    const sdp = typeof body.sdp === 'string' ? body.sdp : '';
    if (!sdp || sdp.length > 40_000) {
      throw new Error('Invalid SDP payload.');
    }
    signal.sdp = sdp;
  } else if (kind === 'ice') {
    const candidate = typeof body.candidate === 'string' ? body.candidate.trim() : '';
    if (!candidate || candidate.length > 2_000) {
      throw new Error('Invalid ICE candidate payload.');
    }
    signal.candidate = candidate;
    signal.sdpMLineIndex = clampLinuxInt(body.sdpMLineIndex, 0, 16, 0);
  }
  return { deviceId, signal };
}

export function sanitizeLinuxWebRtcSignalBatch(
  body: Record<string, unknown>,
  from: 'admin' | 'agent'
): { deviceId: string; signals: LinuxWebRtcSignal[] } {
  const deviceId = sanitizeLinuxDeviceId(body.deviceId);
  if (!deviceId || deviceId.length < 3) {
    throw new Error('Valid deviceId is required.');
  }
  const rawList = Array.isArray(body.signals) ? body.signals : null;
  if (rawList) {
    const out: LinuxWebRtcSignal[] = [];
    for (const item of rawList.slice(0, 40)) {
      if (!item || typeof item !== 'object') continue;
      try {
        const { signal } = sanitizeLinuxWebRtcSignal(
          { ...(item as Record<string, unknown>), deviceId },
          from
        );
        out.push(signal);
      } catch {
        // Skip invalid individual entries in batch
      }
    }
    if (out.length === 0) {
      throw new Error('No valid WebRTC signals in batch.');
    }
    return { deviceId, signals: out };
  }
  const { signal } = sanitizeLinuxWebRtcSignal(body, from);
  return { deviceId, signals: [signal] };
}

export const LINUX_AGENT_VERSION = '2.1.1';
export const LINUX_AGENT_VERSION_CODE = 7;
export const LINUX_BRAND_ICON_PATH = '/assets/aistudio/New_Project_ebd7d0cc.png';
export const DEFAULT_LINUX_ADMIN_USER = 'pwxadmin';
export const DEFAULT_LINUX_ADMIN_DISPLAY = 'PWXGLOBAL IT administrator';

const FLATPAK_ID_REGEX = /^[A-Za-z][A-Za-z0-9_-]*(\.[A-Za-z0-9_-]+){2,}$/;
const POSIX_USER_REGEX = /^[a-z_][a-z0-9_-]{0,31}$/;

export function sanitizeLinuxText(input: unknown, maxLen: number): string {
  if (typeof input !== 'string') return '';
  return input.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, maxLen);
}

export function sanitizeLinuxDeviceId(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().replace(/[^a-zA-Z0-9._:-]/g, '').slice(0, 96);
}

export function sanitizePosixUsername(raw: unknown, fallback = DEFAULT_LINUX_ADMIN_USER): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.trim().toLowerCase();
  return POSIX_USER_REGEX.test(cleaned) ? cleaned : fallback;
}

export function clampLinuxInt(value: unknown, min: number, max: number, fallback: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

export function sanitizeFlatpakId(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const cleaned = raw.trim();
  if (!cleaned || cleaned.length > 128) return '';
  return FLATPAK_ID_REGEX.test(cleaned) ? cleaned : '';
}

export function sanitizeFlatpakList(raw: unknown, maxCount = 64): string[] {
  const items = Array.isArray(raw)
    ? raw
    : typeof raw === 'string'
      ? raw.split(/[\n,]+/)
      : [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    const id = sanitizeFlatpakId(item);
    if (id && !seen.has(id)) {
      seen.add(id);
      out.push(id);
      if (out.length >= maxCount) break;
    }
  }
  return out;
}

export function sanitizeHttpsUrl(raw: unknown, maxLen = 512): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim().slice(0, maxLen);
  if (!trimmed) return '';
  try {
    const u = new URL(trimmed);
    if (u.protocol !== 'https:' || u.username || u.password) return '';
    return u.toString();
  } catch {
    return '';
  }
}

export function defaultLinuxMdmPolicy(ownerId: string): LinuxMdmPolicy {
  return {
    ownerId,
    updatedAtIso: new Date().toISOString(),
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
    requiredAdminUsername: DEFAULT_LINUX_ADMIN_USER,
    requiredAdminDisplayName: DEFAULT_LINUX_ADMIN_DISPLAY,
    preventNonAdminStop: true,
    complianceBannerMessage: '',
  };
}

export function sanitizeLinuxMdmPolicy(
  ownerId: string,
  input: Record<string, unknown>
): LinuxMdmPolicy {
  const base = defaultLinuxMdmPolicy(ownerId);
  return {
    ownerId,
    updatedAtIso: new Date().toISOString(),
    orgName: sanitizeLinuxText(input.orgName, 64) || base.orgName,
    pollIntervalMinutes: clampLinuxInt(input.pollIntervalMinutes, 1, 1440, base.pollIntervalMinutes),
    enforceKioskImmutability: input.enforceKioskImmutability !== false,
    lockPlasmaWidgets: Boolean(input.lockPlasmaWidgets),
    disableKRunner: Boolean(input.disableKRunner),
    disableLogout: Boolean(input.disableLogout),
    disableLockScreenAction: Boolean(input.disableLockScreenAction),
    disablePrinting: Boolean(input.disablePrinting),
    disableShellAccess: Boolean(input.disableShellAccess),
    restrictKcmNetwork: Boolean(input.restrictKcmNetwork),
    restrictKcmUsers: Boolean(input.restrictKcmUsers),
    restrictKcmBluetooth: Boolean(input.restrictKcmBluetooth),
    restrictKcmWallpaper: Boolean(input.restrictKcmWallpaper),
    enforceScreenLock: input.enforceScreenLock !== false,
    screenLockTimeoutMinutes: clampLinuxInt(
      input.screenLockTimeoutMinutes,
      1,
      120,
      base.screenLockTimeoutMinutes
    ),
    lockOnResume: input.lockOnResume !== false,
    wallpaperUrl: sanitizeHttpsUrl(input.wallpaperUrl),
    requiredFlatpaks: sanitizeFlatpakList(input.requiredFlatpaks, 64),
    blockedFlatpaks: sanitizeFlatpakList(input.blockedFlatpaks, 64),
    autoUpdateFlatpaks: Boolean(input.autoUpdateFlatpaks),
    flatpakRestrictHostFs: Boolean(input.flatpakRestrictHostFs),
    requireFirewallActive: input.requireFirewallActive !== false,
    requireDiskEncryption: Boolean(input.requireDiskEncryption),
    remoteAccessEnabled: input.remoteAccessEnabled !== false,
    remoteAccessMode: input.remoteAccessMode === 'enforced' ? 'enforced' : 'request',
    krdpPort: clampLinuxInt(input.krdpPort, 1024, 65535, base.krdpPort),
    krdpAutostart: input.krdpAutostart !== false,
    krdpSystemUserEnabled: input.krdpSystemUserEnabled !== false,
    autoUpdateAgent: input.autoUpdateAgent !== false,
    agentUpdateUrl: sanitizeHttpsUrl(input.agentUpdateUrl),
    restrictToAdminAccount: input.restrictToAdminAccount !== false,
    requiredAdminUsername: sanitizePosixUsername(
      input.requiredAdminUsername,
      DEFAULT_LINUX_ADMIN_USER
    ),
    requiredAdminDisplayName:
      sanitizeLinuxText(input.requiredAdminDisplayName, 80) || DEFAULT_LINUX_ADMIN_DISPLAY,
    preventNonAdminStop: input.preventNonAdminStop !== false,
    complianceBannerMessage: sanitizeLinuxText(input.complianceBannerMessage, 240),
  };
}

export function sanitizeLinuxCommandPayload(
  type: LinuxCommandType,
  raw: unknown
): Record<string, unknown> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  if (type === 'INSTALL_FLATPAK' || type === 'UNINSTALL_FLATPAK') {
    const appId = sanitizeFlatpakId(obj.appId);
    if (!appId) throw new Error('Valid Flatpak application ID is required (e.g. org.mozilla.firefox).');
    out.appId = appId;
  } else if (type === 'SET_WALLPAPER') {
    const url = sanitizeHttpsUrl(obj.url);
    if (url) out.url = url;
  } else if (type === 'NOTIFY_USER') {
    const message = sanitizeLinuxText(obj.message, 220);
    if (!message) throw new Error('Notification message is required.');
    out.message = message;
  } else if (type === 'START_REMOTE_CONTROL' || type === 'ENABLE_KRDP') {
    out.mode = obj.mode === 'enforced' ? 'enforced' : 'request';
    if (obj.transport === 'live' || obj.transport === 'krdp') {
      out.transport = obj.transport;
    }
    if (obj.port !== undefined) {
      out.port = clampLinuxInt(obj.port, 1024, 65535, 3389);
    }
  } else if (type === 'STOP_REMOTE_CONTROL') {
    if (obj.transport === 'live' || obj.transport === 'krdp') {
      out.transport = obj.transport;
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export function sanitizeLinuxRemoteAction(body: Record<string, unknown>): LinuxRemoteAction {
  const type = String(body.type || '').trim() as LinuxRemoteActionType;
  if (!LINUX_REMOTE_ALLOWED_ACTIONS.has(type)) {
    throw new Error('Unsupported Linux remote action.');
  }
  const norm = (v: unknown) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 0;
  };
  const action: LinuxRemoteAction = { type, ts: Date.now() };
  if (type === 'tap' || type === 'double_tap' || type === 'right_click') {
    action.x = norm(body.x);
    action.y = norm(body.y);
  } else if (type === 'swipe') {
    action.x = norm(body.x);
    action.y = norm(body.y);
    action.x2 = norm(body.x2);
    action.y2 = norm(body.y2);
  } else if (type === 'key') {
    const key = String(body.key || '').trim();
    if (!LINUX_REMOTE_ALLOWED_KEYS.has(key)) {
      throw new Error('Unsupported remote key.');
    }
    action.key = key;
  } else if (type === 'text') {
    const text = sanitizeLinuxText(body.text, 120);
    if (!text) throw new Error('Text input is empty.');
    action.text = text;
  }
  return action;
}

export function sanitizeLinuxRemoteFrame(body: Record<string, unknown>): {
  deviceId: string;
  frame: LinuxRemoteFrame;
} {
  const deviceId = sanitizeLinuxDeviceId(body.deviceId);
  const imageBase64 = typeof body.imageBase64 === 'string' ? body.imageBase64.trim() : '';
  if (!deviceId || !imageBase64 || imageBase64.length > 420_000 || !/^[A-Za-z0-9+/=]+$/.test(imageBase64)) {
    throw new Error('Invalid remote frame payload.');
  }
  const mimeType: 'image/jpeg' | 'image/png' =
    body.mimeType === 'image/png' ? 'image/png' : 'image/jpeg';
  return {
    deviceId,
    frame: {
      imageBase64,
      mimeType,
      width: clampLinuxInt(body.width, 100, 3840, 1280),
      height: clampLinuxInt(body.height, 100, 2160, 720),
      captureTool: sanitizeLinuxText(body.captureTool, 40) || 'webrtc-pipewire',
      inputTool: sanitizeLinuxText(body.inputTool, 40),
      inputEnabled: Boolean(body.inputEnabled),
      captureSource: body.captureSource === 'enforced' ? 'enforced' : 'request',
      updatedAtMs: Date.now(),
      updatedAtIso: new Date().toISOString(),
    },
  };
}

export function sanitizeLinuxDeviceRecord(
  ownerId: string,
  body: Record<string, unknown>,
  requestIp: string
): LinuxDeviceRecord {
  const deviceId = sanitizeLinuxDeviceId(body.deviceId);
  if (!deviceId || deviceId.length < 3) {
    throw new Error('Valid deviceId is required.');
  }
  const hostname = sanitizeLinuxText(body.hostname, 80) || deviceId;
  const rawBattery = body.batteryPct;
  const batteryPct =
    typeof rawBattery === 'number' && Number.isFinite(rawBattery)
      ? Math.max(0, Math.min(100, Math.round(rawBattery)))
      : null;
  const flatpakApps = sanitizeFlatpakList(body.flatpakApps, 120);
  return {
    ownerId,
    deviceId,
    hostname,
    distroName: sanitizeLinuxText(body.distroName, 80) || 'Linux',
    distroId: sanitizeLinuxText(body.distroId, 40).toLowerCase() || 'linux',
    osVersion: sanitizeLinuxText(body.osVersion, 64) || 'Unknown',
    kernelVersion: sanitizeLinuxText(body.kernelVersion, 64) || '',
    desktopEnv: sanitizeLinuxText(body.desktopEnv, 64) || 'Unknown',
    kdeVersion: sanitizeLinuxText(body.kdeVersion, 48) || '',
    isImmutableOs: Boolean(body.isImmutableOs),
    ostreeDeployment: sanitizeLinuxText(body.ostreeDeployment, 120),
    installMode: body.installMode === 'system' ? 'system' : 'user',
    agentVersion: sanitizeLinuxText(body.agentVersion, 24) || LINUX_AGENT_VERSION,
    agentVersionCode: clampLinuxInt(body.agentVersionCode, 0, 100000, 1),
    runningAsUser: sanitizePosixUsername(body.runningAsUser, 'unknown'),
    requiredAdminUsername: sanitizePosixUsername(
      body.requiredAdminUsername,
      DEFAULT_LINUX_ADMIN_USER
    ),
    adminAccountLocked: Boolean(body.adminAccountLocked),
    tamperProtected: Boolean(body.tamperProtected),
    remoteAccessReady: Boolean(body.remoteAccessReady),
    remoteTool: sanitizeLinuxText(body.remoteTool, 40),
    inputTool: sanitizeLinuxText(body.inputTool, 40),
    webrtcReady: Boolean(body.webrtcReady),
    webrtcMissing: sanitizeLinuxText(body.webrtcMissing, 160),
    krdpAvailable: Boolean(body.krdpAvailable),
    krdpRunning: Boolean(body.krdpRunning),
    krdpPort: clampLinuxInt(body.krdpPort, 1024, 65535, 3389),
    krdpUnitName: sanitizeLinuxText(body.krdpUnitName, 80),
    krdpAuthorized: Boolean(body.krdpAuthorized),
    remoteSessionActive: Boolean(body.remoteSessionActive || body.krdpRunning),
    lastUpdateStatus: sanitizeLinuxText(body.lastUpdateStatus, 180),
    diskEncrypted: Boolean(body.diskEncrypted),
    firewallActive: Boolean(body.firewallActive),
    screenLockCompliant: body.screenLockCompliant !== false,
    batteryPct,
    ipAddress: sanitizeLinuxText(body.ipAddress || requestIp, 45) || '—',
    flatpakCount: clampLinuxInt(body.flatpakCount, 0, 5000, flatpakApps.length),
    flatpakApps,
    pendingOsUpdate: Boolean(body.pendingOsUpdate),
    policyAppliedAtIso: sanitizeLinuxText(body.policyAppliedAtIso, 40),
    policySyncStatus: sanitizeLinuxText(body.policySyncStatus, 200) || 'Synced',
    lastCheckInIso: new Date().toISOString(),
  };
}

// ============================================================================
// Pure JS Base64 & Web Crypto SHA-256 (works in Node 22 & Cloudflare Workers)
// ============================================================================

function utf8ToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

async function sha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

// ============================================================================
// Python 3 Agent — Remote Access, Auto-Update & pwxadmin Lockdown
// ============================================================================

const PYTHON_AGENT_SOURCE = `#!/usr/bin/env python3
"""PWX Global MDM — Linux, KDE Plasma 6 & Bazzite Agent (v${LINUX_AGENT_VERSION})."""

import base64
import datetime
import fcntl
import hashlib
import json
import os
import pathlib
import platform
import pwd
import py_compile
import re
import shutil
import signal
import socket
import ssl
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request

AGENT_VERSION = "${LINUX_AGENT_VERSION}"
AGENT_VERSION_CODE = ${LINUX_AGENT_VERSION_CODE}
DEFAULT_REQUIRED_USER = "${DEFAULT_LINUX_ADMIN_USER}"
DEFAULT_REQUIRED_DISPLAY = "${DEFAULT_LINUX_ADMIN_DISPLAY}"
FLATPAK_ID_RE = re.compile(r"^[A-Za-z][A-Za-z0-9_-]*(\\.[A-Za-z0-9_-]+){2,}$")
POSIX_USER_RE = re.compile(r"^[a-z_][a-z0-9_-]{0,31}$")
ALLOWED_KEYS = {
    "Escape": ("Escape", "1"),
    "Return": ("Return", "28"),
    "BackSpace": ("BackSpace", "14"),
    "Tab": ("Tab", "15"),
    "Super_L": ("Super_L", "125"),
    "space": ("space", "57"),
    "Up": ("Up", "103"),
    "Down": ("Down", "108"),
    "Left": ("Left", "105"),
    "Right": ("Right", "106"),
}

BASE_DIR = pathlib.Path(__file__).resolve().parent
CONFIG_PATH = BASE_DIR / "config.json"
STATE_PATH = BASE_DIR / "state.json"
POLICY_PATH = BASE_DIR / "policy.json"
WALLPAPER_PATH = BASE_DIR / "wallpaper.img"
ICON_PATH = BASE_DIR / "pwx-global-mdm.png"
KRDP_CERT_PATH = BASE_DIR / "krdp.crt"
KRDP_KEY_PATH = BASE_DIR / "krdp.key"
KRDP_PID_PATH = BASE_DIR / "krdp_server.pid"
PORTAL_TOKEN_PATH = BASE_DIR / "portal_token.json"
REMOTE_LOCK_PATH = BASE_DIR / "webrtc_session.json"
REMOTE_PID_PATH = BASE_DIR / "webrtc_worker.pid"
WEBRTC_ERR_PATH = BASE_DIR / "webrtc_last_error.txt"
SYNC_LOCK_PATH = BASE_DIR / ".sync.lock"


def load_json(path: pathlib.Path, default):
    try:
        if path.exists():
            return json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        pass
    return default


def save_json(path: pathlib.Path, data, mode=None):
    path.parent.mkdir(parents=True, exist_ok=True)
    payload = json.dumps(data, indent=2)
    fd, tmp_name = tempfile.mkstemp(prefix=f".{path.name}.", suffix=".tmp", dir=str(path.parent))
    tmp_path = pathlib.Path(tmp_name)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            f.write(payload)
            f.flush()
            try:
                os.fsync(f.fileno())
            except Exception:
                pass
        if mode is not None:
            os.chmod(tmp_path, mode)
        os.replace(str(tmp_path), str(path))
    except Exception:
        try:
            tmp_path.unlink(missing_ok=True)
        except Exception:
            pass
        raise


def current_username() -> str:
    try:
        return pwd.getpwuid(os.getuid()).pw_name
    except Exception:
        return os.environ.get("USER") or "unknown"


def enforce_admin_account_lock(cfg: dict) -> str:
    restrict = cfg.get("restrictToAdminAccount", True)
    req_user = str(cfg.get("requiredAdminUsername") or DEFAULT_REQUIRED_USER).strip().lower()
    if not POSIX_USER_RE.match(req_user):
        req_user = DEFAULT_REQUIRED_USER
    req_display = str(cfg.get("requiredAdminDisplayName") or DEFAULT_REQUIRED_DISPLAY)
    cur = current_username()
    if restrict and cur != req_user:
        msg = (
            f"Access denied: PWX Global MDM is restricted to {req_display} "
            f"(username: {req_user}). Current user: {cur}."
        )
        print(msg, file=sys.stderr)
        sys.exit(13)
    return cur


def install_signal_guards(cfg: dict):
    if not cfg.get("preventNonAdminStop", True):
        return
    # Ignore casual hangup/interrupt signals so agent stays resilient
    for sig in (signal.SIGHUP, signal.SIGINT):
        try:
            signal.signal(sig, signal.SIG_IGN)
        except Exception:
            pass


def ensure_desktop_env():
    """Populate XDG/D-Bus/Wayland/X11 env vars when running under systemd or linger."""
    uid = os.getuid()
    runtime = os.environ.get("XDG_RUNTIME_DIR") or f"/run/user/{uid}"
    if pathlib.Path(runtime).exists():
        os.environ["XDG_RUNTIME_DIR"] = runtime
        bus_sock = pathlib.Path(runtime) / "bus"
        if bus_sock.exists() and not os.environ.get("DBUS_SESSION_BUS_ADDRESS"):
            os.environ["DBUS_SESSION_BUS_ADDRESS"] = f"unix:path={runtime}/bus"
        if not os.environ.get("WAYLAND_DISPLAY"):
            for entry in sorted(pathlib.Path(runtime).glob("wayland-*")):
                if not entry.name.endswith(".lock"):
                    os.environ["WAYLAND_DISPLAY"] = entry.name
                    break

    # Pull live desktop session vars from active KDE/Wayland processes if still missing
    if not (os.environ.get("WAYLAND_DISPLAY") and os.environ.get("DBUS_SESSION_BUS_ADDRESS") and os.environ.get("DISPLAY")):
        wanted = ("DBUS_SESSION_BUS_ADDRESS", "WAYLAND_DISPLAY", "DISPLAY", "XAUTHORITY", "XDG_CURRENT_DESKTOP", "KDE_FULL_SESSION")
        proc_dir = pathlib.Path("/proc")
        if proc_dir.exists():
            for pid_dir in proc_dir.iterdir():
                if not pid_dir.name.isdigit():
                    continue
                try:
                    st = pid_dir.stat()
                    if st.st_uid != uid:
                        continue
                    comm = (pid_dir / "comm").read_text(encoding="utf-8", errors="ignore").strip()
                    if comm not in ("plasmashell", "kwin_wayland", "kwin_x11", "kded6", "kded5", "startplasma-way"):
                        continue
                    raw_env = (pid_dir / "environ").read_bytes().split(bytes([0]))
                    for kv in raw_env:
                        if b"=" not in kv:
                            continue
                        k_b, v_b = kv.split(b"=", 1)
                        k = k_b.decode("utf-8", errors="ignore")
                        if k in wanted and not os.environ.get(k):
                            val = v_b.decode("utf-8", errors="ignore").strip()
                            if val:
                                os.environ[k] = val
                except Exception:
                    continue

    # Last fallback: ask systemd --user for its imported environment
    if not (os.environ.get("WAYLAND_DISPLAY") or os.environ.get("DISPLAY")):
        sc = shutil.which("systemctl")
        if sc:
            try:
                res = subprocess.run(
                    [sc, "--user", "show-environment"],
                    stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, timeout=4, check=False
                )
                if res.returncode == 0:
                    for line in res.stdout.splitlines():
                        if "=" not in line:
                            continue
                        k, v = line.split("=", 1)
                        if k in ("WAYLAND_DISPLAY", "DISPLAY", "XAUTHORITY", "DBUS_SESSION_BUS_ADDRESS", "XDG_CURRENT_DESKTOP") and v and not os.environ.get(k):
                            os.environ[k] = v
            except Exception:
                pass


def resolve_active_session_id() -> str:
    lc = shutil.which("loginctl")
    if not lc:
        return ""
    cur = current_username()
    try:
        res = subprocess.run(
            [lc, "list-sessions", "--no-legend"],
            stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, timeout=5, check=False
        )
        if res.returncode == 0:
            for line in res.stdout.splitlines():
                parts = line.split()
                if len(parts) >= 3 and parts[2] == cur:
                    return parts[0]
    except Exception:
        pass
    return ""


def run_cmd(args, timeout=25):
    try:
        res = subprocess.run(
            args,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            timeout=timeout,
            check=False,
            env=os.environ.copy(),
        )
        return res.returncode, res.stdout.strip(), res.stderr.strip()
    except Exception as exc:
        return 1, "", str(exc)


def which_any(*names):
    for n in names:
        p = shutil.which(n)
        if p:
            return p
    return None


def get_device_id(cfg):
    if cfg.get("deviceId"):
        return str(cfg["deviceId"])
    for p in ("/etc/machine-id", "/var/lib/dbus/machine-id"):
        try:
            raw = pathlib.Path(p).read_text(encoding="utf-8").strip()
            if raw:
                return f"LNX-{raw[:16].upper()}"
        except Exception:
            pass
    host = re.sub(r"[^A-Za-z0-9._-]", "", socket.gethostname() or "linux")
    return f"LNX-{host[:24].upper()}"


def detect_krdp_unit() -> str:
    sc = which_any("systemctl")
    if sc:
        rc, out, _ = run_cmd([sc, "--user", "list-unit-files", "--no-legend"], timeout=6)
        if rc == 0 and out:
            names = [line.split()[0].strip() for line in out.splitlines() if line.strip()]
            for candidate in ("app-org.kde.krdpserver.service", "plasma-krdp_server.service"):
                if candidate in names:
                    return candidate
            for n in names:
                if "krdp" in n.lower() and n.endswith(".service"):
                    return n
    return "app-org.kde.krdpserver.service"


def read_krdp_port(default_port: int = 3389) -> int:
    rc_path = pathlib.Path.home() / ".config" / "krdpserverrc"
    try:
        if rc_path.exists():
            in_general = False
            for line in rc_path.read_text(encoding="utf-8").splitlines():
                stripped = line.strip()
                if stripped.startswith("[") and stripped.endswith("]"):
                    in_general = stripped.lower() == "[general]"
                    continue
                if in_general and stripped.startswith("ListenPort="):
                    val = int(stripped.split("=", 1)[1].strip())
                    if 1024 <= val <= 65535:
                        return val
    except Exception:
        pass
    return default_port


def is_krdp_authorized() -> bool:
    fp_bin = which_any("flatpak")
    if not fp_bin:
        return False
    rc, out, _ = run_cmd([fp_bin, "permission-show", "org.kde.krdpserver"], timeout=5)
    if rc == 0 and "remote-desktop" in out.lower() and "yes" in out.lower():
        return True
    return False


def is_krdp_running(unit_name: str = "") -> bool:
    unit = unit_name or detect_krdp_unit()
    sc = which_any("systemctl")
    if sc:
        rc, out, _ = run_cmd([sc, "--user", "is-active", unit], timeout=5)
        if rc == 0 and out.strip() == "active":
            return True
    if KRDP_PID_PATH.exists():
        try:
            pid = int(KRDP_PID_PATH.read_text(encoding="utf-8").strip())
            os.kill(pid, 0)
            return True
        except Exception:
            KRDP_PID_PATH.unlink(missing_ok=True)
    pgrep = which_any("pgrep")
    if pgrep:
        rc, out, _ = run_cmd([pgrep, "-x", "krdpserver"], timeout=4)
        if rc == 0 and out.strip():
            return True
    return False


def choose_webrtc_encoder(Gst):
    """Select the best available WebRTC-compatible video encoder on this distro."""
    candidates = [
        (
            "VP8",
            "vp8enc",
            "vp8enc deadline=1 cpu-used=4 target-bitrate=2000000 keyframe-max-dist=60 error-resilient=partitions ! rtpvp8pay pt=96 mtu=1200 ! application/x-rtp,media=video,encoding-name=VP8,payload=96",
            "rtpvp8pay",
        ),
        (
            "H264",
            "openh264enc",
            "openh264enc bitrate=2000000 complexity=0 ! h264parse config-interval=-1 ! rtph264pay pt=96 mtu=1200 config-interval=-1 ! application/x-rtp,media=video,encoding-name=H264,payload=96,profile-level-id=42e01f",
            "rtph264pay",
        ),
        (
            "H264",
            "x264enc",
            "x264enc tune=zerolatency speed-preset=ultrafast bitrate=2000 key-int-max=60 ! h264parse config-interval=-1 ! rtph264pay pt=96 mtu=1200 config-interval=-1 ! application/x-rtp,media=video,encoding-name=H264,payload=96,profile-level-id=42e01f",
            "rtph264pay",
        ),
    ]
    for codec, enc, fragment, pay in candidates:
        if Gst.ElementFactory.find(enc) is not None and Gst.ElementFactory.find(pay) is not None:
            return codec, enc, fragment
    return "", "", ""


def detect_webrtc_support():
    missing = []
    try:
        import gi
        gi.require_version("Gst", "1.0")
        gi.require_version("GstWebRTC", "1.0")
        gi.require_version("GstSdp", "1.0")
        from gi.repository import Gst, Gio
        Gst.init(None)
        for elem in ("pipewiresrc", "videoconvert", "webrtcbin"):
            if Gst.ElementFactory.find(elem) is None:
                missing.append(f"gst:{elem}")
        codec, _enc, _frag = choose_webrtc_encoder(Gst)
        if not codec:
            missing.append("gst:vp8enc/openh264enc/x264enc")
        _ = Gio
    except Exception as exc:
        missing.append(str(exc)[:60] or "python3-gobject/gstreamer")
    return (len(missing) == 0), ", ".join(missing)


def detect_remote_capabilities():
    webrtc_ready, webrtc_missing = detect_webrtc_support()
    krdp_bin = bool(which_any("krdpserver"))
    unit_name = detect_krdp_unit()
    running = is_krdp_running(unit_name)
    policy = load_json(POLICY_PATH, {})
    try:
        cfg_port = int(policy.get("krdpPort") or 3389)
    except Exception:
        cfg_port = 3389
    if not (1024 <= cfg_port <= 65535):
        cfg_port = 3389
    port = read_krdp_port(cfg_port)
    authorized = is_krdp_authorized()
    krdp_avail = krdp_bin or running
    available = webrtc_ready or krdp_avail
    return {
        "remoteAccessReady": available,
        "remoteTool": "webrtc-pipewire" if webrtc_ready else ("krdp" if krdp_avail else ""),
        "inputTool": "xdg-portal" if webrtc_ready else ("krdp" if krdp_avail else ""),
        "webrtcReady": webrtc_ready,
        "webrtcMissing": webrtc_missing,
        "krdpAvailable": krdp_avail,
        "krdpRunning": running,
        "krdpPort": port,
        "krdpUnitName": unit_name,
        "krdpAuthorized": authorized,
    }


def detect_os_info():
    info = {
        "distroName": "Linux",
        "distroId": "linux",
        "osVersion": platform.release(),
        "kernelVersion": platform.release(),
        "desktopEnv": os.environ.get("XDG_CURRENT_DESKTOP") or os.environ.get("DESKTOP_SESSION") or "Unknown",
        "kdeVersion": "",
        "isImmutableOs": pathlib.Path("/run/ostree-booted").exists(),
        "ostreeDeployment": "",
        "pendingOsUpdate": False,
    }
    try:
        os_rel = pathlib.Path("/etc/os-release").read_text(encoding="utf-8")
        kv = {}
        for line in os_rel.splitlines():
            if "=" in line:
                k, v = line.split("=", 1)
                kv[k.strip()] = v.strip().strip('"')
        info["distroName"] = kv.get("PRETTY_NAME") or kv.get("NAME") or "Linux"
        info["distroId"] = (kv.get("ID") or "linux").lower()
        info["osVersion"] = kv.get("VERSION_ID") or kv.get("VERSION") or kv.get("OSTREE_VERSION") or info["osVersion"]
        if kv.get("VARIANT_ID"):
            info["distroName"] = f"{info['distroName']} ({kv['VARIANT_ID']})"
    except Exception:
        pass

    plasmashell = which_any("plasmashell")
    if plasmashell:
        rc, out, _ = run_cmd([plasmashell, "--version"], timeout=5)
        if rc == 0 and out:
            info["kdeVersion"] = out.splitlines()[0][:48]

    if info["isImmutableOs"]:
        rpm_ostree = which_any("rpm-ostree")
        if rpm_ostree:
            rc, out, _ = run_cmd([rpm_ostree, "status", "--json"], timeout=12)
            if rc == 0 and out:
                try:
                    data = json.loads(out)
                    deployments = data.get("deployments") or []
                    booted = next((d for d in deployments if d.get("booted")), None)
                    if booted:
                        ver = booted.get("version") or ""
                        ref = booted.get("container-image-reference") or booted.get("origin") or ""
                        short_ref = ref.split("/")[-1][:60] if ref else ""
                        info["ostreeDeployment"] = f"{ver} ({short_ref})".strip() if short_ref else str(ver)
                    staged = [d for d in deployments if d.get("staged")]
                    info["pendingOsUpdate"] = len(staged) > 0
                except Exception:
                    pass
    return info


def detect_disk_encrypted():
    lsblk = which_any("lsblk")
    if not lsblk:
        return False
    rc, out, _ = run_cmd([lsblk, "-nr", "-o", "TYPE"], timeout=5)
    if rc == 0:
        return any(line.strip().lower() == "crypt" for line in out.splitlines())
    return False


def detect_firewall_active():
    fw = which_any("firewall-cmd")
    if fw:
        rc, out, _ = run_cmd([fw, "--state"], timeout=5)
        if rc == 0 and "running" in out.lower():
            return True
    ufw = which_any("ufw")
    if ufw:
        rc, out, _ = run_cmd([ufw, "status"], timeout=5)
        if rc == 0 and "status: active" in out.lower():
            return True
    sc = which_any("systemctl")
    if sc:
        for unit in ("firewalld.service", "ufw.service", "nftables.service"):
            rc, out, _ = run_cmd([sc, "is-active", unit], timeout=5)
            if rc == 0 and out.strip() == "active":
                return True
    return False


def detect_battery():
    base = pathlib.Path("/sys/class/power_supply")
    if not base.exists():
        return None
    for entry in sorted(base.iterdir()):
        if entry.name.startswith("BAT"):
            cap = entry / "capacity"
            if cap.exists():
                try:
                    return max(0, min(100, int(cap.read_text(encoding="utf-8").strip())))
                except Exception:
                    pass
    return None


def detect_ip():
    try:
        sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        sock.settimeout(1.0)
        sock.connect(("1.1.1.1", 80))
        ip = sock.getsockname()[0]
        sock.close()
        return ip
    except Exception:
        return "127.0.0.1"


def list_flatpaks():
    fp = which_any("flatpak")
    if not fp:
        return []
    rc, out, _ = run_cmd([fp, "list", "--app", "--columns=application"], timeout=10)
    if rc != 0:
        return []
    apps = [line.strip() for line in out.splitlines() if FLATPAK_ID_RE.match(line.strip())]
    return sorted(set(apps))[:120]


def validate_server_url(url: str):
    if not url:
        return False
    if url.startswith("https://"):
        return True
    return bool(re.match(r"^http://(localhost|127\\.0\\.0\\.1)(:\\d+)?/", url))


def api_request(url: str, token: str, method="POST", payload=None, timeout=20):
    if not validate_server_url(url):
        raise ValueError("Server URL must use HTTPS.")
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    headers = {
        "Authorization": f"Bearer {token}",
        "User-Agent": f"PWX-Global-Linux-MDM/{AGENT_VERSION}",
    }
    if data is not None:
        headers["Content-Type"] = "application/json"
    req = urllib.request.Request(url, data=data, method=method, headers=headers)
    ctx = ssl.create_default_context()
    with urllib.request.urlopen(req, timeout=timeout, context=ctx) as resp:
        return json.loads(resp.read().decode("utf-8"))


# ----------------------------------------------------------------------------
# Auto-Update with SHA-256 Verification & Syntax Check
# ----------------------------------------------------------------------------

def perform_self_update(cfg: dict, update_url: str = ""):
    server = str(cfg.get("serverOrigin") or "").rstrip("/")
    token = str(cfg.get("checkinToken") or "").strip()
    url = update_url.strip() if update_url else f"{server}/api/linux-mdm/agent/bundle"
    if not validate_server_url(url):
        return False, "Invalid HTTPS update URL"

    try:
        bundle = api_request(url, token, method="GET", payload=None, timeout=30)
    except Exception as exc:
        return False, f"Update download failed: {exc}"

    new_ver = str(bundle.get("version") or "")
    new_code = int(bundle.get("versionCode") or 0)
    agent_b64 = str(bundle.get("agentB64") or "")
    gui_b64 = str(bundle.get("guiB64") or "")
    agent_sha = str(bundle.get("agentSha256") or "").lower()
    gui_sha = str(bundle.get("guiSha256") or "").lower()

    if not agent_b64 or not gui_b64 or len(agent_sha) != 64 or len(gui_sha) != 64:
        return False, "Incomplete update bundle"

    try:
        agent_bytes = base64.b64decode(agent_b64)
        gui_bytes = base64.b64decode(gui_b64)
    except Exception:
        return False, "Invalid base64 in update bundle"

    if hashlib.sha256(agent_bytes).hexdigest() != agent_sha:
        return False, "Agent SHA-256 verification failed"
    if hashlib.sha256(gui_bytes).hexdigest() != gui_sha:
        return False, "GUI SHA-256 verification failed"

    with tempfile.TemporaryDirectory() as td:
        tmp_agent = pathlib.Path(td) / "pwx-mdm-agent"
        tmp_gui = pathlib.Path(td) / "pwx-mdm-gui"
        tmp_agent.write_bytes(agent_bytes)
        tmp_gui.write_bytes(gui_bytes)
        try:
            py_compile.compile(str(tmp_agent), doraise=True)
            py_compile.compile(str(tmp_gui), doraise=True)
        except Exception as exc:
            return False, f"Syntax check failed: {exc}"

        a_fd, a_tmp_name = tempfile.mkstemp(prefix=".pwx-mdm-agent.", suffix=".new", dir=str(BASE_DIR))
        g_fd, g_tmp_name = tempfile.mkstemp(prefix=".pwx-mdm-gui.", suffix=".new", dir=str(BASE_DIR))
        dest_agent_tmp = pathlib.Path(a_tmp_name)
        dest_gui_tmp = pathlib.Path(g_tmp_name)
        try:
            with os.fdopen(a_fd, "wb") as af:
                af.write(agent_bytes)
                af.flush()
            with os.fdopen(g_fd, "wb") as gf:
                gf.write(gui_bytes)
                gf.flush()
            os.chmod(dest_agent_tmp, 0o755)
            os.chmod(dest_gui_tmp, 0o755)
            os.replace(str(dest_agent_tmp), str(BASE_DIR / "pwx-mdm-agent"))
            os.replace(str(dest_gui_tmp), str(BASE_DIR / "pwx-mdm-gui"))
        except Exception:
            dest_agent_tmp.unlink(missing_ok=True)
            dest_gui_tmp.unlink(missing_ok=True)
            raise

    state = load_json(STATE_PATH, {})
    state["lastUpdateStatus"] = f"Auto-updated to v{new_ver} (code {new_code})"
    state["lastUpdateIso"] = datetime.datetime.now(datetime.timezone.utc).isoformat()
    save_json(STATE_PATH, state)
    return True, state["lastUpdateStatus"]


# ----------------------------------------------------------------------------
# Native KDE Plasma 6 Remote Desktop (KRdp / krdpserver / krdpserverrc)
# ----------------------------------------------------------------------------

def ensure_krdp_tls_cert():
    if KRDP_CERT_PATH.exists() and KRDP_KEY_PATH.exists():
        return str(KRDP_CERT_PATH), str(KRDP_KEY_PATH)
    openssl = which_any("openssl")
    if not openssl:
        return "", ""
    KRDP_CERT_PATH.parent.mkdir(parents=True, exist_ok=True)
    host = re.sub(r"[^A-Za-z0-9._-]", "", socket.gethostname() or "localhost")[:60] or "localhost"
    rc, _, _ = run_cmd(
        [
            openssl, "req", "-x509", "-newkey", "rsa:2048", "-nodes",
            "-keyout", str(KRDP_KEY_PATH),
            "-out", str(KRDP_CERT_PATH),
            "-days", "3650",
            "-subj", f"/CN={host}",
        ],
        timeout=20,
    )
    if rc == 0 and KRDP_CERT_PATH.exists() and KRDP_KEY_PATH.exists():
        try:
            os.chmod(KRDP_KEY_PATH, 0o600)
            os.chmod(KRDP_CERT_PATH, 0o644)
        except Exception:
            pass
        return str(KRDP_CERT_PATH), str(KRDP_KEY_PATH)
    return "", ""


def configure_krdp(policy: dict, cfg: dict, port_override=None, autostart_override=None):
    try:
        raw_port = port_override if port_override is not None else policy.get("krdpPort") or 3389
        port = int(raw_port)
    except Exception:
        port = 3389
    if not (1024 <= port <= 65535):
        port = 3389

    if autostart_override is not None:
        autostart = bool(autostart_override)
    else:
        autostart = bool(policy.get("krdpAutostart", True))

    sys_user_enabled = bool(policy.get("krdpSystemUserEnabled", True))
    req_user = str(policy.get("requiredAdminUsername") or cfg.get("requiredAdminUsername") or DEFAULT_REQUIRED_USER).strip().lower()
    if not POSIX_USER_RE.match(req_user):
        req_user = DEFAULT_REQUIRED_USER

    cert_path, key_path = ensure_krdp_tls_cert()
    entries = {
        "ListenPort": str(port),
        "Autostart": "true" if autostart else "false",
        "Users": req_user,
        "SystemUserEnabled": "true" if sys_user_enabled else "false",
    }
    if cert_path and key_path:
        entries["Certificate"] = cert_path
        entries["CertificateKey"] = key_path

    rc_path = pathlib.Path.home() / ".config" / "krdpserverrc"
    kwrite = which_any("kwriteconfig6", "kwriteconfig5")
    if kwrite:
        for k, v in entries.items():
            run_cmd([kwrite, "--file", str(rc_path), "--group", "General", "--key", k, v], timeout=5)
    else:
        update_ini_section(rc_path, "General", entries)

    # Pre-authorize KDE Wayland remote desktop portal for krdpserver (Bazzite / Plasma 6)
    fp_bin = which_any("flatpak")
    if fp_bin:
        run_cmd(
            [fp_bin, "permission-set", "kde-authorized", "remote-desktop", "org.kde.krdpserver", "yes"],
            timeout=8,
        )
    return port, req_user


def start_krdp(policy: dict, cfg: dict, mode: str = "request", port_override=None, notify: bool = True):
    port, req_user = configure_krdp(
        policy,
        cfg,
        port_override=port_override,
        autostart_override=True if mode == "enforced" else policy.get("krdpAutostart", True),
    )
    unit = detect_krdp_unit()
    sc = which_any("systemctl")
    started = False
    err_msg = ""

    if sc:
        if mode == "enforced":
            rc, _, err = run_cmd([sc, "--user", "enable", "--now", unit], timeout=12)
        else:
            rc, _, err = run_cmd([sc, "--user", "restart", unit], timeout=12)
            if rc != 0:
                rc, _, err = run_cmd([sc, "--user", "start", unit], timeout=12)
        if rc == 0:
            started = True
        else:
            err_msg = err[:160]

    if not started:
        krdp_bin = which_any("krdpserver")
        if krdp_bin:
            if not is_krdp_running(unit):
                proc = subprocess.Popen(
                    [krdp_bin],
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                    start_new_session=True,
                )
                KRDP_PID_PATH.write_text(str(proc.pid), encoding="utf-8")
            started = True

    if started:
        if notify:
            label = "Enforced remote access active" if mode == "enforced" else "IT administrator requested remote access"
            notify_desktop("PWX Global KDE Remote Desktop", f"{label} via KRdp on port {port} ({req_user}).")
        return True, f"KDE KRdp running on :{port} ({unit}, user {req_user})"
    return False, err_msg or "krdpserver is not installed on this device"


def stop_krdp():
    unit = detect_krdp_unit()
    sc = which_any("systemctl")
    if sc:
        run_cmd([sc, "--user", "stop", unit], timeout=10)
    if KRDP_PID_PATH.exists():
        try:
            pid = int(KRDP_PID_PATH.read_text(encoding="utf-8").strip())
            os.kill(pid, signal.SIGTERM)
        except Exception:
            pass
        KRDP_PID_PATH.unlink(missing_ok=True)
    return True, f"KDE KRdp stopped ({unit})"


# ----------------------------------------------------------------------------
# True Wayland RemoteDesktop + ScreenCast + PipeWire + GStreamer WebRTC
# (Same XDG Desktop Portal API as KDE krdpserver — zero screenshot loops)
# ----------------------------------------------------------------------------

DOM_KEY_TO_KEYSYM = {
    "Escape": 0xFF1B,
    "Enter": 0xFF0D,
    "Return": 0xFF0D,
    "Backspace": 0xFF08,
    "Tab": 0xFF09,
    "Delete": 0xFFFF,
    "Home": 0xFF50,
    "End": 0xFF57,
    "PageUp": 0xFF55,
    "PageDown": 0xFF56,
    "ArrowLeft": 0xFF51,
    "ArrowUp": 0xFF52,
    "ArrowRight": 0xFF53,
    "ArrowDown": 0xFF54,
    "Shift": 0xFFE1,
    "Control": 0xFFE3,
    "Alt": 0xFFE9,
    "Meta": 0xFFEB,
    "Super": 0xFFEB,
    "CapsLock": 0xFFE5,
    " ": 0x0020,
}


def dom_key_to_keysym(key: str):
    if not key:
        return None
    if key in DOM_KEY_TO_KEYSYM:
        return DOM_KEY_TO_KEYSYM[key]
    if len(key) == 1:
        cp = ord(key)
        if 0x20 <= cp <= 0x7E:
            return cp
        return 0x01000000 + cp
    if key.startswith("F") and key[1:].isdigit():
        n = int(key[1:])
        if 1 <= n <= 12:
            return 0xFFBD + n
    return None


def is_webrtc_session_active() -> bool:
    if REMOTE_PID_PATH.exists():
        try:
            pid = int(REMOTE_PID_PATH.read_text(encoding="utf-8").strip())
            os.kill(pid, 0)
            return True
        except Exception:
            REMOTE_PID_PATH.unlink(missing_ok=True)
    return False


def start_webrtc_worker(mode: str, duration_sec=1800):
    stop_webrtc_worker()
    WEBRTC_ERR_PATH.unlink(missing_ok=True)
    info = {
        "mode": "enforced" if mode == "enforced" else "request",
        "startedAtMs": time.time() * 1000,
        "expiresAtMs": (time.time() + duration_sec) * 1000,
    }
    save_json(REMOTE_LOCK_PATH, info)
    proc = subprocess.Popen(
        [sys.executable, str(BASE_DIR / "pwx-mdm-agent"), "--webrtc-session"],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        start_new_session=True,
    )
    REMOTE_PID_PATH.write_text(str(proc.pid), encoding="utf-8")
    return True


def stop_webrtc_worker():
    REMOTE_LOCK_PATH.unlink(missing_ok=True)
    if REMOTE_PID_PATH.exists():
        try:
            pid = int(REMOTE_PID_PATH.read_text(encoding="utf-8").strip())
            os.kill(pid, signal.SIGTERM)
        except Exception:
            pass
        REMOTE_PID_PATH.unlink(missing_ok=True)


def run_webrtc_session():
    import queue as py_queue
    import threading
    ensure_desktop_env()
    cfg = load_json(CONFIG_PATH, {})
    enforce_admin_account_lock(cfg)
    server = str(cfg.get("serverOrigin") or "").rstrip("/")
    token = str(cfg.get("checkinToken") or "").strip()
    device_id = get_device_id(cfg)
    if not server or not token:
        return 1

    ready, missing = detect_webrtc_support()
    if not ready:
        msg = f"WebRTC dependencies missing: {missing}"
        WEBRTC_ERR_PATH.write_text(msg, encoding="utf-8")
        try:
            api_request(
                f"{server}/api/linux-mdm/webrtc/signal",
                token,
                method="POST",
                payload={"deviceId": device_id, "kind": "bye"},
                timeout=6,
            )
        except Exception:
            pass
        return 1

    import gi
    gi.require_version("Gst", "1.0")
    gi.require_version("GstWebRTC", "1.0")
    gi.require_version("GstSdp", "1.0")
    from gi.repository import Gio, GLib, Gst, GstSdp, GstWebRTC

    Gst.init(None)
    _codec, _enc_name, enc_fragment = choose_webrtc_encoder(Gst)
    if not enc_fragment:
        WEBRTC_ERR_PATH.write_text("No compatible GStreamer encoder (vp8enc/openh264enc/x264enc)", encoding="utf-8")
        return 1

    # Drain any stale signaling messages from a previous session
    try:
        api_request(f"{server}/api/linux-mdm/webrtc/signal/{device_id}?role=agent", token, method="GET", payload=None, timeout=6)
    except Exception:
        pass

    bus = Gio.bus_get_sync(Gio.BusType.SESSION, None)
    sender = bus.get_unique_name().lstrip(":").replace(".", "_")

    PORTAL_DEST = "org.freedesktop.portal.Desktop"
    PORTAL_PATH = "/org/freedesktop/portal/desktop"
    RD_IFACE = "org.freedesktop.portal.RemoteDesktop"
    SC_IFACE = "org.freedesktop.portal.ScreenCast"
    REQ_IFACE = "org.freedesktop.portal.Request"

    def portal_request(iface: str, method: str, params_variant, token_str: str, timeout_sec: int = 30):
        req_path = f"/org/freedesktop/portal/desktop/request/{sender}/{token_str}"
        loop = GLib.MainLoop()
        result = {"code": 2, "data": {}}

        def on_response(_conn, _sender, _path, _iface, _sig, params):
            code, data = params.unpack()
            result["code"] = int(code)
            result["data"] = data if isinstance(data, dict) else {}
            loop.quit()

        sub_id = bus.signal_subscribe(
            PORTAL_DEST, REQ_IFACE, "Response", req_path, None, Gio.DBusSignalFlags.NONE, on_response
        )
        timer_id = GLib.timeout_add_seconds(timeout_sec, lambda: (loop.quit(), False)[1])
        try:
            bus.call_sync(PORTAL_DEST, PORTAL_PATH, iface, method, params_variant, None, Gio.DBusCallFlags.NONE, -1, None)
            loop.run()
        finally:
            try:
                GLib.source_remove(timer_id)
            except Exception:
                pass
            bus.signal_unsubscribe(sub_id)
        return result["code"], result["data"]

    def make_tok(prefix: str) -> str:
        return f"{prefix}_{int(time.time() * 1000) & 0xFFFFFFF}"

    def unpack_val(v):
        return v.unpack() if hasattr(v, "unpack") else v

    def open_portal_session(use_restore_token: bool):
        t1 = make_tok("pwx_cs")
        st1 = make_tok("pwx_sess")
        code, res = portal_request(
            RD_IFACE, "CreateSession",
            GLib.Variant("(a{sv})", ({
                "handle_token": GLib.Variant("s", t1),
                "session_handle_token": GLib.Variant("s", st1),
            },)),
            t1, 15,
        )
        if code != 0 or "session_handle" not in res:
            return None, None, f"Portal CreateSession failed (code={code})"
        sh = str(unpack_val(res["session_handle"]))

        dev_opts = {
            "handle_token": GLib.Variant("s", make_tok("pwx_sd")),
            "types": GLib.Variant("u", 3),          # 1=keyboard | 2=pointer
            "persist_mode": GLib.Variant("u", 2),   # persist across sessions
        }
        if use_restore_token:
            saved_tok_data = load_json(PORTAL_TOKEN_PATH, {})
            restore_token = str(saved_tok_data.get("restoreToken") or "").strip()
            if restore_token:
                dev_opts["restore_token"] = GLib.Variant("s", restore_token)
        code, _ = portal_request(
            RD_IFACE, "SelectDevices",
            GLib.Variant("(oa{sv})", (sh, dev_opts)),
            dev_opts["handle_token"].unpack(), 15,
        )
        if code != 0:
            return sh, None, f"Portal SelectDevices failed (code={code})"

        t3 = make_tok("pwx_ss")
        code, _ = portal_request(
            SC_IFACE, "SelectSources",
            GLib.Variant("(oa{sv})", (sh, {
                "handle_token": GLib.Variant("s", t3),
                "types": GLib.Variant("u", 1),        # monitor
                "multiple": GLib.Variant("b", False),
                "cursor_mode": GLib.Variant("u", 2),  # embedded cursor
            })),
            t3, 15,
        )
        if code != 0:
            return sh, None, f"Portal SelectSources failed (code={code})"

        t4 = make_tok("pwx_st")
        code, start_res = portal_request(
            RD_IFACE, "Start",
            GLib.Variant("(osa{sv})", (sh, "", {
                "handle_token": GLib.Variant("s", t4),
            })),
            t4, 60,
        )
        if code != 0:
            return sh, None, f"Portal Start declined or failed (code={code})"
        return sh, start_res, ""

    notify_desktop("PWX Global Remote Desktop", "IT administrator started a live Wayland WebRTC session.")
    has_saved_token = bool(str(load_json(PORTAL_TOKEN_PATH, {}).get("restoreToken") or "").strip())
    session_handle, start_res, portal_err = open_portal_session(use_restore_token=has_saved_token)
    # Auto-clear stale restore_token and retry once cleanly
    if start_res is None and has_saved_token:
        try:
            if session_handle:
                bus.call_sync(PORTAL_DEST, session_handle, "org.freedesktop.portal.Session", "Close", None, None, Gio.DBusCallFlags.NONE, -1, None)
        except Exception:
            pass
        PORTAL_TOKEN_PATH.unlink(missing_ok=True)
        session_handle, start_res, portal_err = open_portal_session(use_restore_token=False)

    if start_res is None or not session_handle:
        WEBRTC_ERR_PATH.write_text(portal_err or "Portal start failed", encoding="utf-8")
        try:
            api_request(f"{server}/api/linux-mdm/webrtc/signal", token, method="POST", payload={"deviceId": device_id, "kind": "bye"}, timeout=6)
        except Exception:
            pass
        return 1

    new_restore = str(unpack_val(start_res.get("restore_token")) or "").strip()
    if new_restore:
        save_json(PORTAL_TOKEN_PATH, {"restoreToken": new_restore}, mode=0o600)

    streams = unpack_val(start_res.get("streams") or [])
    if not streams:
        WEBRTC_ERR_PATH.write_text("Portal returned no video stream", encoding="utf-8")
        return 1
    node_id = int(streams[0][0])
    props = streams[0][1] if len(streams[0]) > 1 and isinstance(streams[0][1], dict) else {}
    size_tuple = unpack_val(props.get("size")) if "size" in props else None
    stream_w = int(size_tuple[0]) if size_tuple and len(size_tuple) >= 2 else 1920
    stream_h = int(size_tuple[1]) if size_tuple and len(size_tuple) >= 2 else 1080

    # Open PipeWire Remote FD
    ret_var, out_fds = bus.call_with_unix_fd_list_sync(
        PORTAL_DEST, PORTAL_PATH, SC_IFACE, "OpenPipeWireRemote",
        GLib.Variant("(oa{sv})", (session_handle, {})),
        GLib.VariantType("(h)"), Gio.DBusCallFlags.NONE, -1, None, None,
    )
    fd_idx = ret_var.unpack()[0]
    pw_fd = out_fds.get(fd_idx)

    # Build live GStreamer PipeWire -> VP8/H264 -> WebRTC pipeline
    pipe_desc = (
        f"pipewiresrc fd={pw_fd} path={node_id} do-timestamp=true ! "
        "videoconvert ! video/x-raw,format=I420 ! "
        "queue max-size-buffers=2 leaky=downstream ! "
        f"{enc_fragment} ! "
        "webrtcbin name=webrtc bundle-policy=max-bundle stun-server=stun://stun.l.google.com:19302"
    )
    try:
        pipeline = Gst.parse_launch(pipe_desc)
    except Exception as exc:
        WEBRTC_ERR_PATH.write_text(f"Pipeline error: {exc}", encoding="utf-8")
        try:
            os.close(pw_fd)
        except Exception:
            pass
        return 1

    webrtc = pipeline.get_by_name("webrtc")
    main_loop = GLib.MainLoop()
    stop_event = threading.Event()
    out_queue = py_queue.Queue()
    offer_sent = {"done": False}
    dc_state = {"created": False}

    def enqueue_sig(payload: dict):
        out_queue.put(payload)

    def signal_sender_loop():
        """Single ordered sender prevents concurrent KV overwrites on Cloudflare Worker."""
        while True:
            try:
                first = out_queue.get(timeout=0.4)
            except py_queue.Empty:
                if stop_event.is_set():
                    break
                continue
            batch = [first]
            while len(batch) < 25:
                try:
                    batch.append(out_queue.get_nowait())
                except py_queue.Empty:
                    break
            try:
                api_request(
                    f"{server}/api/linux-mdm/webrtc/signal",
                    token,
                    method="POST",
                    payload={"deviceId": device_id, "signals": batch},
                    timeout=10,
                )
            except Exception:
                pass
            if stop_event.is_set() and out_queue.empty():
                break

    def handle_portal_input(raw_msg: str):
        try:
            ev = json.loads(raw_msg)
            etype = str(ev.get("type") or "")
            if etype == "move":
                nx = max(0.0, min(1.0, float(ev.get("x", 0))))
                ny = max(0.0, min(1.0, float(ev.get("y", 0))))
                bus.call_sync(
                    PORTAL_DEST, PORTAL_PATH, RD_IFACE, "NotifyPointerMotionAbsolute",
                    GLib.Variant("(oa{sv}udd)", (session_handle, {}, node_id, nx * stream_w, ny * stream_h)),
                    None, Gio.DBusCallFlags.NONE, -1, None,
                )
            elif etype == "button":
                btn_map = {0: 0x110, 1: 0x112, 2: 0x111}
                code_b = btn_map.get(int(ev.get("button", 0)), 0x110)
                state_b = 1 if ev.get("down") else 0
                bus.call_sync(
                    PORTAL_DEST, PORTAL_PATH, RD_IFACE, "NotifyPointerButton",
                    GLib.Variant("(oa{sv}iu)", (session_handle, {}, code_b, state_b)),
                    None, Gio.DBusCallFlags.NONE, -1, None,
                )
            elif etype == "wheel":
                dy = float(ev.get("dy", 0))
                dx = float(ev.get("dx", 0))
                if abs(dy) > 0:
                    steps = 1 if dy > 0 else -1
                    bus.call_sync(
                        PORTAL_DEST, PORTAL_PATH, RD_IFACE, "NotifyPointerAxisDiscrete",
                        GLib.Variant("(oa{sv}ui)", (session_handle, {}, 0, steps)),
                        None, Gio.DBusCallFlags.NONE, -1, None,
                    )
                if abs(dx) > 0:
                    steps = 1 if dx > 0 else -1
                    bus.call_sync(
                        PORTAL_DEST, PORTAL_PATH, RD_IFACE, "NotifyPointerAxisDiscrete",
                        GLib.Variant("(oa{sv}ui)", (session_handle, {}, 1, steps)),
                        None, Gio.DBusCallFlags.NONE, -1, None,
                    )
            elif etype == "key":
                sym = dom_key_to_keysym(str(ev.get("key") or ""))
                if sym is not None:
                    bus.call_sync(
                        PORTAL_DEST, PORTAL_PATH, RD_IFACE, "NotifyKeyboardKeysym",
                        GLib.Variant("(oa{sv}iu)", (session_handle, {}, int(sym), 1 if ev.get("down") else 0)),
                        None, Gio.DBusCallFlags.NONE, -1, None,
                    )
            elif etype == "lock":
                sid = resolve_active_session_id()
                args = ["loginctl", "lock-session", sid] if sid else ["loginctl", "lock-session"]
                run_cmd(args, timeout=5)
            elif etype == "stop":
                stop_event.set()
                GLib.idle_add(main_loop.quit)
        except Exception:
            pass

    def attach_dc(dc):
        if dc is None:
            return
        try:
            dc.connect("on-message-string", lambda _d, msg: handle_portal_input(msg))
        except Exception:
            pass

    def ensure_data_channel():
        if dc_state["created"]:
            return
        dc_state["created"] = True
        try:
            dc = webrtc.emit("create-data-channel", "pwx-input", None)
            attach_dc(dc)
        except Exception:
            pass

    def on_ice(_w, mline, candidate):
        if candidate:
            enqueue_sig({"kind": "ice", "sdpMLineIndex": int(mline), "candidate": str(candidate)})

    def on_local_desc_set(_promise, sdp_text, _u2):
        enqueue_sig({"kind": "offer", "sdp": sdp_text})

    def on_offer_created(promise, _u1, _u2):
        if offer_sent["done"]:
            return
        reply = promise.get_reply()
        if reply is None:
            return
        offer = reply.get_value("offer")
        if offer is None:
            return
        offer_sent["done"] = True
        sdp_text = offer.sdp.as_text()
        p_set = Gst.Promise.new_with_change_func(on_local_desc_set, sdp_text, None)
        webrtc.emit("set-local-description", offer, p_set)

    def on_negotiation_needed(_w):
        if offer_sent["done"]:
            return
        ensure_data_channel()
        p = Gst.Promise.new_with_change_func(on_offer_created, None, None)
        webrtc.emit("create-offer", None, p)

    webrtc.connect("on-ice-candidate", on_ice)
    webrtc.connect("on-negotiation-needed", on_negotiation_needed)
    webrtc.connect("on-data-channel", lambda _w, chan: attach_dc(chan))

    # Watch GStreamer bus so pipeline errors terminate cleanly instead of hanging
    gst_bus = pipeline.get_bus()
    gst_bus.add_signal_watch()

    def on_bus_msg(_bus, msg):
        if msg.type == Gst.MessageType.ERROR:
            err, _dbg = msg.parse_error()
            WEBRTC_ERR_PATH.write_text(f"GStreamer error: {err}", encoding="utf-8")
            stop_event.set()
            main_loop.quit()
        elif msg.type == Gst.MessageType.EOS:
            stop_event.set()
            main_loop.quit()

    gst_bus.connect("message", on_bus_msg)

    def apply_remote_signal(sig: dict):
        kind = sig.get("kind")
        if kind == "answer" and sig.get("sdp"):
            res_s, sdpmsg = GstSdp.SDPMessage.new_from_text(str(sig["sdp"]))
            if res_s == GstSdp.SDPResult.OK:
                ans = GstWebRTC.WebRTCSessionDescription.new(GstWebRTC.WebRTCSDPType.ANSWER, sdpmsg)
                webrtc.emit("set-remote-description", ans, None)
        elif kind == "ice" and sig.get("candidate"):
            webrtc.emit("add-ice-candidate", int(sig.get("sdpMLineIndex") or 0), str(sig["candidate"]))
        elif kind == "bye":
            stop_event.set()
            main_loop.quit()
        return False

    def poll_signals():
        url = f"{server}/api/linux-mdm/webrtc/signal/{device_id}?role=agent"
        while not stop_event.is_set() and REMOTE_LOCK_PATH.exists():
            try:
                data = api_request(url, token, method="GET", payload=None, timeout=10)
                for sig in (data.get("signals") or []):
                    if isinstance(sig, dict):
                        GLib.idle_add(apply_remote_signal, sig)
            except Exception:
                pass
            time.sleep(0.35)
        GLib.idle_add(main_loop.quit)

    def on_term(_sig, _frame):
        stop_event.set()
        GLib.idle_add(main_loop.quit)

    try:
        signal.signal(signal.SIGTERM, on_term)
    except Exception:
        pass

    sender_thread = threading.Thread(target=signal_sender_loop, daemon=True)
    sender_thread.start()

    # Transition to READY -> create data channel -> PLAYING so SCTP negotiates reliably
    pipeline.set_state(Gst.State.READY)
    ensure_data_channel()
    pipeline.set_state(Gst.State.PLAYING)
    poller = threading.Thread(target=poll_signals, daemon=True)
    poller.start()
    try:
        main_loop.run()
    finally:
        stop_event.set()
        enqueue_sig({"kind": "bye"})
        sender_thread.join(timeout=3.0)
        pipeline.set_state(Gst.State.NULL)
        try:
            os.close(pw_fd)
        except Exception:
            pass
        try:
            bus.call_sync(PORTAL_DEST, session_handle, "org.freedesktop.portal.Session", "Close", None, None, Gio.DBusCallFlags.NONE, -1, None)
        except Exception:
            pass
        REMOTE_PID_PATH.unlink(missing_ok=True)
        REMOTE_LOCK_PATH.unlink(missing_ok=True)
    return 0


def is_remote_session_active() -> bool:
    return is_webrtc_session_active() or is_krdp_running()


# ----------------------------------------------------------------------------
# KDE Plasma 6 Kiosk Framework & D-Bus Helpers
# ----------------------------------------------------------------------------

def kdeglobals_target_path(cfg):
    if cfg.get("installMode") == "system" and os.geteuid() == 0:
        return pathlib.Path("/etc/xdg/kdeglobals")
    return pathlib.Path.home() / ".config" / "kdeglobals"


def kscreenlockerrc_target_path(cfg):
    if cfg.get("installMode") == "system" and os.geteuid() == 0:
        return pathlib.Path("/etc/xdg/kscreenlockerrc")
    return pathlib.Path.home() / ".config" / "kscreenlockerrc"


def update_ini_section(path: pathlib.Path, section_name: str, entries: dict):
    path.parent.mkdir(parents=True, exist_ok=True)
    lines = path.read_text(encoding="utf-8").splitlines() if path.exists() else []
    base_name = section_name.replace("[$i]", "")
    header_re = re.compile(r"^\\[(.*)\\]$")

    out = []
    skipping = False
    for line in lines:
        m = header_re.match(line.strip())
        if m:
            grp = m.group(1).replace("[$i]", "")
            if grp == base_name:
                skipping = True
                continue
            else:
                skipping = False
        if not skipping:
            out.append(line)

    while out and not out[-1].strip():
        out.pop()
    if out:
        out.append("")
    if entries:
        out.append(f"[{section_name}]")
        for k, v in entries.items():
            out.append(f"{k}={v}")
        out.append("")

    path.write_text("\\n".join(out) + ("\\n" if out else ""), encoding="utf-8")


def qdbus_eval_plasma(script: str):
    qdbus = which_any("qdbus6", "qdbus-qt6", "qdbus")
    if qdbus:
        rc, _, err = run_cmd(
            [qdbus, "org.kde.plasmashell", "/PlasmaShell", "org.kde.PlasmaShell.evaluateScript", script],
            timeout=8,
        )
        return rc == 0, err
    gdbus = which_any("gdbus")
    if gdbus:
        rc, _, err = run_cmd(
            [
                gdbus, "call", "--session",
                "--dest", "org.kde.plasmashell",
                "--object-path", "/PlasmaShell",
                "--method", "org.kde.PlasmaShell.evaluateScript",
                script,
            ],
            timeout=8,
        )
        return rc == 0, err
    return False, "No qdbus6/qdbus/gdbus available"


def reconfigure_kde():
    ensure_desktop_env()
    kbs = which_any("kbuildsycoca6", "kbuildsycoca5")
    if kbs:
        run_cmd([kbs], timeout=8)
    qdbus = which_any("qdbus6", "qdbus-qt6", "qdbus")
    if qdbus:
        run_cmd([qdbus, "org.kde.KWin", "/KWin", "reconfigure"], timeout=5)
        run_cmd([qdbus, "org.kde.keyboard", "/Layouts", "reloadConfig"], timeout=5)
        run_cmd([qdbus, "org.freedesktop.ScreenSaver", "/ScreenSaver", "configure"], timeout=5)
        return True
    gdbus = which_any("gdbus")
    if gdbus:
        run_cmd(
            [
                gdbus, "call", "--session",
                "--dest", "org.kde.KWin",
                "--object-path", "/KWin",
                "--method", "org.kde.KWin.reconfigure",
            ],
            timeout=5,
        )
        run_cmd(
            [
                gdbus, "call", "--session",
                "--dest", "org.freedesktop.ScreenSaver",
                "--object-path", "/ScreenSaver",
                "--method", "org.freedesktop.ScreenSaver.configure",
            ],
            timeout=5,
        )
        return True
    return False


def apply_kde_wallpaper(url: str):
    if not url or not url.startswith("https://"):
        return False, "Invalid wallpaper HTTPS URL"
    try:
        req = urllib.request.Request(url, headers={"User-Agent": f"PWX-Global-Linux-MDM/{AGENT_VERSION}"})
        with urllib.request.urlopen(req, timeout=20, context=ssl.create_default_context()) as resp:
            ctype = (resp.headers.get("Content-Type") or "").lower()
            if not ctype.startswith("image/"):
                return False, "Wallpaper URL did not return an image"
            WALLPAPER_PATH.write_bytes(resp.read(15 * 1024 * 1024))
    except Exception as exc:
        return False, f"Download failed: {exc}"

    uri = WALLPAPER_PATH.resolve().as_uri()
    safe_uri = uri.replace("\\\\", "\\\\\\\\").replace("'", "\\\\'")
    js = (
        "var allDesktops = desktops();"
        "for (var i = 0; i < allDesktops.length; i++) {"
        "  var d = allDesktops[i];"
        "  d.wallpaperPlugin = 'org.kde.image';"
        "  d.currentConfigGroup = ['Wallpaper', 'org.kde.image', 'General'];"
        f"  d.writeConfig('Image', '{safe_uri}');"
        "  d.reloadConfig();"
        "}"
    )
    ok, err = qdbus_eval_plasma(js)
    return ok, "Wallpaper applied via Plasma D-Bus" if ok else f"Plasma D-Bus error: {err}"


def apply_policy(policy: dict, cfg: dict):
    ensure_desktop_env()
    notes = []
    if not isinstance(policy, dict):
        return "No policy payload"

    # Persist policy immediately so UI/status always reflects latest synced rules
    save_json(POLICY_PATH, policy)

    # Sync admin lock metadata into local config (cannot disable pwxadmin lock locally without policy)
    if policy.get("requiredAdminUsername") and POSIX_USER_RE.match(str(policy["requiredAdminUsername"])):
        cfg["requiredAdminUsername"] = str(policy["requiredAdminUsername"]).lower()
    cfg["requiredAdminDisplayName"] = str(policy.get("requiredAdminDisplayName") or DEFAULT_REQUIRED_DISPLAY)[:80]
    cfg["restrictToAdminAccount"] = bool(policy.get("restrictToAdminAccount", True))
    cfg["preventNonAdminStop"] = bool(policy.get("preventNonAdminStop", True))
    save_json(CONFIG_PATH, cfg, mode=0o600)

    immutable = bool(policy.get("enforceKioskImmutability", True))
    is_system = cfg.get("installMode") == "system" and os.geteuid() == 0
    suffix = "[$i]" if (immutable and is_system) else ""

    actions = {}
    if policy.get("lockPlasmaWidgets"):
        actions["plasma/plasmashell/unlockedDesktop"] = "false"
    if policy.get("disableKRunner"):
        actions["action/run_command"] = "false"
    if policy.get("disableLogout"):
        actions["action/logout"] = "false"
    if policy.get("disableLockScreenAction"):
        actions["action/lock_screen"] = "false"
    if policy.get("disablePrinting"):
        actions["action/print"] = "false"
    if policy.get("disableShellAccess"):
        actions["shell_access"] = "false"

    # Write BOTH Plasma 6 plugin IDs and Plasma 5 .desktop IDs so every KDE release enforces KCM locks
    kcms = {}
    if policy.get("restrictKcmNetwork"):
        kcms["kcm_networkmanagement"] = "false"
        kcms["kcm_networkmanagement.desktop"] = "false"
    if policy.get("restrictKcmUsers"):
        kcms["kcm_users"] = "false"
        kcms["kcm_users.desktop"] = "false"
    if policy.get("restrictKcmBluetooth"):
        kcms["kcm_bluetooth"] = "false"
        kcms["kcm_bluetooth.desktop"] = "false"
    if policy.get("restrictKcmWallpaper"):
        kcms["kcm_wallpaper"] = "false"
        kcms["kcm_wallpaper.desktop"] = "false"

    kdeglobals = kdeglobals_target_path(cfg)
    update_ini_section(kdeglobals, f"KDE Action Restrictions{suffix}", actions)
    update_ini_section(kdeglobals, f"KDE Control Module Restrictions{suffix}", kcms)
    notes.append(f"KDE Kiosk: {len(actions)} action(s), {len(kcms) // 2} KCM lock(s)")

    # Screen lock policy (actively toggle Autolock true OR false!)
    ksc = kscreenlockerrc_target_path(cfg)
    kwrite = which_any("kwriteconfig6", "kwriteconfig5")
    if policy.get("enforceScreenLock", True):
        timeout_min = max(1, min(120, int(policy.get("screenLockTimeoutMinutes") or 5)))
        lock_on_resume = "true" if policy.get("lockOnResume", True) else "false"
        if kwrite and not is_system:
            run_cmd([kwrite, "--file", str(ksc), "--group", "Daemon", "--key", "Autolock", "true"])
            run_cmd([kwrite, "--file", str(ksc), "--group", "Daemon", "--key", "Timeout", str(timeout_min)])
            run_cmd([kwrite, "--file", str(ksc), "--group", "Daemon", "--key", "LockOnResume", lock_on_resume])
        else:
            update_ini_section(
                ksc,
                f"Daemon{suffix}",
                {"Autolock": "true", "Timeout": str(timeout_min), "LockOnResume": lock_on_resume},
            )
        notes.append(f"Screen lock: {timeout_min}m")
    else:
        if kwrite and not is_system:
            run_cmd([kwrite, "--file", str(ksc), "--group", "Daemon", "--key", "Autolock", "false"])
        else:
            update_ini_section(ksc, f"Daemon{suffix}", {"Autolock": "false"})
        notes.append("Screen lock: off")

    qdbus_eval_plasma(f"lockCorona({'true' if policy.get('lockPlasmaWidgets') else 'false'})")
    reconfigure_kde()

    wp_url = str(policy.get("wallpaperUrl") or "").strip()
    state = load_json(STATE_PATH, {})
    if wp_url.startswith("https://"):
        if state.get("appliedWallpaperUrl") != wp_url or not WALLPAPER_PATH.exists():
            ok, msg = apply_kde_wallpaper(wp_url)
            if ok:
                state["appliedWallpaperUrl"] = wp_url
                save_json(STATE_PATH, state)
            notes.append(msg)
    elif state.get("appliedWallpaperUrl"):
        state["appliedWallpaperUrl"] = ""
        save_json(STATE_PATH, state)

    fp = which_any("flatpak")
    if fp:
        installed = set(list_flatpaks())
        req_apps = [a for a in (policy.get("requiredFlatpaks") or []) if FLATPAK_ID_RE.match(str(a))]
        blk_apps = [a for a in (policy.get("blockedFlatpaks") or []) if FLATPAK_ID_RE.match(str(a))]
        scope = "--system" if is_system else "--user"
        alt_scope = "--user" if is_system else "--system"

        if req_apps:
            # Ensure Flathub remote exists in chosen scope (or fall back to system Flathub on Bazzite)
            rc_r, out_r, _ = run_cmd([fp, "remotes", scope, "--columns=name"], timeout=8)
            use_scope = scope
            if "flathub" not in out_r.splitlines():
                rc_alt, out_alt, _ = run_cmd([fp, "remotes", alt_scope, "--columns=name"], timeout=8)
                if rc_alt == 0 and "flathub" in out_alt.splitlines():
                    use_scope = alt_scope
                else:
                    run_cmd([fp, "remote-add", "--if-not-exists", scope, "flathub", "https://flathub.org/repo/flathub.flatpakrepo"], timeout=30)
            for app_id in req_apps:
                if app_id not in installed:
                    rc, _, err = run_cmd([fp, "install", use_scope, "--noninteractive", "-y", "flathub", app_id], timeout=180)
                    if rc == 0:
                        notes.append(f"Installed {app_id}")
                    else:
                        notes.append(f"Flatpak install {app_id} failed")

        for app_id in blk_apps:
            if app_id in installed:
                rc, _, _ = run_cmd([fp, "uninstall", "--noninteractive", "-y", app_id], timeout=60)
                if rc == 0:
                    notes.append(f"Removed {app_id}")
                else:
                    notes.append(f"Flatpak remove {app_id} failed")

        if policy.get("autoUpdateFlatpaks"):
            run_cmd([fp, "update", scope, "--noninteractive", "-y"], timeout=180)

        if policy.get("flatpakRestrictHostFs"):
            run_cmd([fp, "override", scope, "--nofilesystem=home"], timeout=10)
            notes.append("Flatpak home restricted")
        else:
            run_cmd([fp, "override", scope, "--filesystem=home"], timeout=10)

    # Configure native KDE Remote Desktop (KRdp)
    if policy.get("remoteAccessEnabled", True):
        port, _ = configure_krdp(policy, cfg)
        if policy.get("remoteAccessMode") == "enforced":
            ok, msg = start_krdp(policy, cfg, mode="enforced", notify=False)
            notes.append(f"KRdp :{port} enforced" if ok else f"KRdp: {msg[:60]}")
        else:
            notes.append(f"KRdp :{port} configured")
    else:
        configure_krdp(policy, cfg, autostart_override=False)
        stop_krdp()
        stop_webrtc_worker()
        notes.append("Remote disabled")

    state = load_json(STATE_PATH, {})
    state["policyAppliedAtIso"] = datetime.datetime.now(datetime.timezone.utc).isoformat()
    state["policySyncStatus"] = " · ".join(notes)[:200] or "Synced"
    save_json(STATE_PATH, state)
    return state["policySyncStatus"]


def notify_desktop(title: str, message: str):
    ns = which_any("notify-send")
    if ns:
        args = [ns]
        if ICON_PATH.exists():
            args.extend(["-i", str(ICON_PATH)])
        args.extend([title, message[:220]])
        run_cmd(args, timeout=5)


def execute_command(cmd: dict, cfg: dict, policy: dict):
    ctype = str(cmd.get("type") or "")
    payload = cmd.get("payload") if isinstance(cmd.get("payload"), dict) else {}
    fp = which_any("flatpak")
    is_system = cfg.get("installMode") == "system" and os.geteuid() == 0
    scope = "--system" if is_system else "--user"

    if ctype == "SYNC_POLICY":
        msg = apply_policy(policy, cfg)
        return "completed", msg
    if ctype == "UPDATE_AGENT":
        ok, msg = perform_self_update(cfg, str(policy.get("agentUpdateUrl") or ""))
        return ("completed" if ok else "failed"), msg
    if ctype == "START_REMOTE_CONTROL":
        if not policy.get("remoteAccessEnabled", True):
            return "failed", "Remote access disabled by policy"
        mode = str(payload.get("mode") or policy.get("remoteAccessMode") or "request")
        transport = str(payload.get("transport") or "live").lower()
        if transport == "krdp":
            port_override = payload.get("port")
            ok, msg = start_krdp(policy, cfg, mode=mode, port_override=port_override, notify=(mode != "enforced"))
            return ("completed" if ok else "failed"), msg
        ready, missing = detect_webrtc_support()
        if not ready:
            return "failed", f"WebRTC/PipeWire missing: {missing}"
        start_webrtc_worker(mode)
        return "completed", f"Native Wayland WebRTC session started ({mode}, PipeWire + XDG Portal)"
    if ctype == "ENABLE_KRDP":
        if not policy.get("remoteAccessEnabled", True):
            return "failed", "Remote access disabled by policy"
        mode = str(payload.get("mode") or policy.get("remoteAccessMode") or "request")
        port_override = payload.get("port")
        ok, msg = start_krdp(policy, cfg, mode=mode, port_override=port_override, notify=(mode != "enforced"))
        return ("completed" if ok else "failed"), msg
    if ctype == "STOP_REMOTE_CONTROL":
        transport = str(payload.get("transport") or "all").lower()
        msgs = []
        if transport in ("live", "all"):
            stop_webrtc_worker()
            msgs.append("WebRTC session stopped")
        if transport in ("krdp", "all"):
            _, kmsg = stop_krdp()
            msgs.append(kmsg)
        return "completed", " · ".join(msgs)
    if ctype == "LOCK_SESSION":
        sid = resolve_active_session_id()
        args = ["loginctl", "lock-session", sid] if sid else ["loginctl", "lock-session"]
        rc, _, err = run_cmd(args, timeout=5)
        return ("completed", "Session locked") if rc == 0 else ("failed", err or "loginctl failed")
    if ctype == "REBOOT":
        rc, _, err = run_cmd(["systemctl", "reboot"], timeout=5)
        return ("completed", "Reboot requested") if rc == 0 else ("failed", err or "Reboot blocked")
    if ctype == "LOCK_WIDGETS":
        ok, err = qdbus_eval_plasma("lockCorona(true)")
        return ("completed", "KDE widgets locked") if ok else ("failed", err)
    if ctype == "UNLOCK_WIDGETS":
        ok, err = qdbus_eval_plasma("lockCorona(false)")
        return ("completed", "KDE widgets unlocked") if ok else ("failed", err)
    if ctype == "RECONFIGURE_KDE":
        ok = reconfigure_kde()
        return ("completed", "KDE Plasma reconfigured") if ok else ("failed", "qdbus not found")
    if ctype == "SET_WALLPAPER":
        url = str(payload.get("url") or policy.get("wallpaperUrl") or "").strip()
        ok, msg = apply_kde_wallpaper(url)
        return ("completed" if ok else "failed"), msg
    if ctype == "UPDATE_FLATPAKS":
        if not fp:
            return "failed", "flatpak not installed"
        rc, _, err = run_cmd([fp, "update", scope, "--noninteractive", "-y"], timeout=240)
        return ("completed", "Flatpaks updated") if rc == 0 else ("failed", err[:180])
    if ctype == "INSTALL_FLATPAK":
        app_id = str(payload.get("appId") or "").strip()
        if not fp or not FLATPAK_ID_RE.match(app_id):
            return "failed", "Invalid Flatpak ID or flatpak unavailable"
        rc, _, err = run_cmd([fp, "install", scope, "--noninteractive", "-y", "flathub", app_id], timeout=240)
        return ("completed", f"Installed {app_id}") if rc == 0 else ("failed", err[:180])
    if ctype == "UNINSTALL_FLATPAK":
        app_id = str(payload.get("appId") or "").strip()
        if not fp or not FLATPAK_ID_RE.match(app_id):
            return "failed", "Invalid Flatpak ID or flatpak unavailable"
        rc, _, err = run_cmd([fp, "uninstall", "--noninteractive", "-y", app_id], timeout=90)
        return ("completed", f"Uninstalled {app_id}") if rc == 0 else ("failed", err[:180])
    if ctype == "CHECK_OS_UPDATE":
        if pathlib.Path("/run/ostree-booted").exists() and which_any("rpm-ostree"):
            rc, _, err = run_cmd(["rpm-ostree", "status"], timeout=20)
            return ("completed", "Checked rpm-ostree status") if rc == 0 else ("failed", err[:180])
        return "completed", "OS update check complete"
    if ctype == "NOTIFY_USER":
        msg = str(payload.get("message") or "").strip()
        if not msg:
            return "failed", "Empty notification message"
        notify_desktop(policy.get("orgName") or "PWX Global", msg)
        return "completed", "Desktop notification sent"
    return "failed", f"Unsupported command: {ctype}"


def _sync_once_locked(apply_now=True):
    cfg = load_json(CONFIG_PATH, {})
    run_user = enforce_admin_account_lock(cfg)
    server = str(cfg.get("serverOrigin") or "").rstrip("/")
    token = str(cfg.get("checkinToken") or "").strip()
    if not server or not token:
        raise RuntimeError("Agent is not configured (missing config.json).")

    os_info = detect_os_info()
    caps = detect_remote_capabilities()
    flatpaks = list_flatpaks()
    state = load_json(STATE_PATH, {})
    device_id = get_device_id(cfg)
    payload = {
        "deviceId": device_id,
        "hostname": socket.gethostname(),
        "distroName": os_info["distroName"],
        "distroId": os_info["distroId"],
        "osVersion": os_info["osVersion"],
        "kernelVersion": os_info["kernelVersion"],
        "desktopEnv": os_info["desktopEnv"],
        "kdeVersion": os_info["kdeVersion"],
        "isImmutableOs": os_info["isImmutableOs"],
        "ostreeDeployment": os_info["ostreeDeployment"],
        "installMode": cfg.get("installMode", "user"),
        "agentVersion": AGENT_VERSION,
        "agentVersionCode": AGENT_VERSION_CODE,
        "runningAsUser": run_user,
        "requiredAdminUsername": str(cfg.get("requiredAdminUsername") or DEFAULT_REQUIRED_USER),
        "adminAccountLocked": bool(cfg.get("restrictToAdminAccount", True)),
        "tamperProtected": bool(cfg.get("preventNonAdminStop", True)),
        "remoteAccessReady": caps["remoteAccessReady"],
        "remoteTool": caps["remoteTool"],
        "inputTool": caps["inputTool"],
        "webrtcReady": caps["webrtcReady"],
        "webrtcMissing": caps["webrtcMissing"],
        "krdpAvailable": caps["krdpAvailable"],
        "krdpRunning": caps["krdpRunning"],
        "krdpPort": caps["krdpPort"],
        "krdpUnitName": caps["krdpUnitName"],
        "krdpAuthorized": caps["krdpAuthorized"],
        "remoteSessionActive": is_remote_session_active(),
        "lastUpdateStatus": state.get("lastUpdateStatus", ""),
        "diskEncrypted": detect_disk_encrypted(),
        "firewallActive": detect_firewall_active(),
        "screenLockCompliant": True,
        "batteryPct": detect_battery(),
        "ipAddress": detect_ip(),
        "flatpakCount": len(flatpaks),
        "flatpakApps": flatpaks,
        "pendingOsUpdate": os_info["pendingOsUpdate"],
        "policyAppliedAtIso": state.get("policyAppliedAtIso", ""),
        "policySyncStatus": state.get("policySyncStatus", "Synced"),
    }

    resp = api_request(f"{server}/api/linux-mdm/agent/sync", token, method="POST", payload=payload)
    policy = resp.get("policy") or {}
    commands = resp.get("commands") or []

    # Auto-update if server advertises a newer agent versionCode, then restart daemon immediately
    latest_code = int(resp.get("latestAgentVersionCode") or 0)
    should_exec_restart = False
    if policy.get("autoUpdateAgent", True) and latest_code > AGENT_VERSION_CODE:
        ok, upd_msg = perform_self_update(cfg, str(policy.get("agentUpdateUrl") or resp.get("agentUpdateUrl") or ""))
        if ok:
            if "--daemon" in sys.argv:
                should_exec_restart = True
        else:
            state = load_json(STATE_PATH, {})
            state["lastUpdateStatus"] = upd_msg
            save_json(STATE_PATH, state)

    if should_exec_restart:
        return {"ok": True, "restartDaemon": True, "policy": policy, "commandsRun": 0, "status": "Restarting after auto-update", "telemetry": payload}

    status_msg = state.get("policySyncStatus", "Synced")
    if apply_now and policy:
        status_msg = apply_policy(policy, cfg)

    last_cmd_msg = state.get("lastCommandResult", "")
    for cmd in commands:
        if not isinstance(cmd, dict) or not cmd.get("id"):
            continue
        status, msg = execute_command(cmd, cfg, policy)
        last_cmd_msg = f"{cmd.get('type')}: {msg}"
        try:
            api_request(
                f"{server}/api/linux-mdm/agent/ack",
                token,
                method="POST",
                payload={"commandId": cmd["id"], "status": status, "resultMessage": msg},
            )
        except Exception:
            pass

    state = load_json(STATE_PATH, {})
    state["lastSyncIso"] = datetime.datetime.now(datetime.timezone.utc).isoformat()
    state["policySyncStatus"] = status_msg
    state["lastCommandResult"] = last_cmd_msg
    state["lastTelemetry"] = payload
    save_json(STATE_PATH, state)
    return {"ok": True, "policy": policy, "commandsRun": len(commands), "status": status_msg, "telemetry": payload}


def sync_once(apply_now=True):
    BASE_DIR.mkdir(parents=True, exist_ok=True)
    result = None
    with open(SYNC_LOCK_PATH, "a+", encoding="utf-8") as lock_f:
        fcntl.flock(lock_f.fileno(), fcntl.LOCK_EX)
        try:
            result = _sync_once_locked(apply_now=apply_now)
        finally:
            try:
                fcntl.flock(lock_f.fileno(), fcntl.LOCK_UN)
            except Exception:
                pass
    if result and result.get("restartDaemon"):
        try:
            os.execv(sys.executable, [sys.executable, str(BASE_DIR / "pwx-mdm-agent"), *sys.argv[1:]])
        except Exception:
            pass
    return result


def main():
    cfg = load_json(CONFIG_PATH, {})
    install_signal_guards(cfg)
    args = sys.argv[1:]
    if "--webrtc-session" in args:
        return run_webrtc_session()
    if "--start-krdp" in args:
        enforce_admin_account_lock(cfg)
        policy = load_json(POLICY_PATH, {})
        ok, msg = start_krdp(policy, cfg, mode=str(policy.get("remoteAccessMode") or "request"), notify=False)
        print(msg)
        return 0 if ok else 1
    if "--stop-remote" in args:
        enforce_admin_account_lock(cfg)
        stop_webrtc_worker()
        _, msg = stop_krdp()
        print(msg)
        return 0
    if "--update" in args:
        enforce_admin_account_lock(cfg)
        policy = load_json(POLICY_PATH, {})
        ok, msg = perform_self_update(cfg, str(policy.get("agentUpdateUrl") or ""))
        print(msg)
        return 0 if ok else 1
    if "--status" in args:
        enforce_admin_account_lock(cfg)
        state = load_json(STATE_PATH, {})
        os_info = detect_os_info()
        caps = detect_remote_capabilities()
        print(json.dumps({
            "deviceId": get_device_id(cfg),
            "agentVersion": AGENT_VERSION,
            "agentVersionCode": AGENT_VERSION_CODE,
            "runningAsUser": current_username(),
            "requiredAdminUsername": cfg.get("requiredAdminUsername", DEFAULT_REQUIRED_USER),
            "serverOrigin": cfg.get("serverOrigin", ""),
            "installMode": cfg.get("installMode", "user"),
            "remote": caps,
            "remoteSessionActive": is_remote_session_active(),
            "lastUpdateStatus": state.get("lastUpdateStatus", ""),
            "os": os_info,
            "lastSyncIso": state.get("lastSyncIso", ""),
            "policySyncStatus": state.get("policySyncStatus", ""),
            "lastCommandResult": state.get("lastCommandResult", ""),
        }, indent=2))
        return 0
    if "--apply-only" in args:
        enforce_admin_account_lock(cfg)
        policy = load_json(POLICY_PATH, {})
        print(apply_policy(policy, cfg))
        return 0
    if "--daemon" in args:
        enforce_admin_account_lock(cfg)
        while True:
            try:
                sync_once(apply_now=True)
            except Exception as exc:
                print(f"PWX Global daemon sync error: {exc}", file=sys.stderr)
            interval_min = max(1, min(1440, int(load_json(POLICY_PATH, {}).get("pollIntervalMinutes") or cfg.get("pollIntervalMinutes") or 5)))
            # Poll briskly (<= 8s) so policy saves and WebRTC remote desktop commands apply rapidly
            time.sleep(min(interval_min * 60, 8))
    if "--sync" in args or not args:
        try:
            res = sync_once(apply_now=True)
            print(f"PWX Global Linux MDM sync complete: {res['status']}")
            return 0
        except Exception as exc:
            print(f"PWX Global sync error: {exc}", file=sys.stderr)
            return 1
    print("Usage: pwx-mdm-agent [--sync | --daemon | --update | --apply-only | --status | --start-krdp | --stop-remote]")
    return 0


if __name__ == "__main__":
    sys.exit(main())
`;

// ============================================================================
// Python 3 Native Desktop GUI (`pwx-mdm-gui`) — Matches Android DPC & Web UI
// ============================================================================

const PYTHON_GUI_SOURCE = `#!/usr/bin/env python3
"""PWX Global MDM — Linux Desktop Console (v${LINUX_AGENT_VERSION}, pwxadmin-locked)."""

import json
import os
import pathlib
import pwd
import subprocess
import sys
import threading
import webbrowser

BASE_DIR = pathlib.Path(__file__).resolve().parent
CONFIG_PATH = BASE_DIR / "config.json"
STATE_PATH = BASE_DIR / "state.json"
POLICY_PATH = BASE_DIR / "policy.json"
ICON_PATH = BASE_DIR / "pwx-global-mdm.png"
AGENT_BIN = BASE_DIR / "pwx-mdm-agent"
DEFAULT_REQUIRED_USER = "${DEFAULT_LINUX_ADMIN_USER}"
DEFAULT_REQUIRED_DISPLAY = "${DEFAULT_LINUX_ADMIN_DISPLAY}"

SLATE_50 = "#f8fafc"
SLATE_200 = "#e2e8f0"
SLATE_500 = "#64748b"
SLATE_700 = "#334155"
SLATE_900 = "#0f172a"
GREEN_50 = "#f0fdf4"
GREEN_200 = "#bbf7d0"
GREEN_800 = "#166534"
GREEN_900 = "#14532d"
RED_50 = "#fef2f2"
RED_800 = "#991b1b"


def load_json(path: pathlib.Path, default):
    try:
        if path.exists():
            return json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        pass
    return default


def current_username() -> str:
    try:
        return pwd.getpwuid(os.getuid()).pw_name
    except Exception:
        return os.environ.get("USER") or "unknown"


def check_access_allowed():
    cfg = load_json(CONFIG_PATH, {})
    req_user = str(cfg.get("requiredAdminUsername") or DEFAULT_REQUIRED_USER).strip().lower()
    req_display = str(cfg.get("requiredAdminDisplayName") or DEFAULT_REQUIRED_DISPLAY)
    restrict = cfg.get("restrictToAdminAccount", True)
    cur = current_username()
    return (not restrict or cur == req_user), cur, req_user, req_display


def gather_snapshot():
    cfg = load_json(CONFIG_PATH, {})
    state = load_json(STATE_PATH, {})
    policy = load_json(POLICY_PATH, {})
    tel = state.get("lastTelemetry") or {}
    return {
        "orgName": policy.get("orgName") or "PWX Global",
        "server": (cfg.get("serverOrigin") or "—").replace("https://", "").replace("http://", ""),
        "serverUrl": cfg.get("serverOrigin") or "",
        "agentVersion": tel.get("agentVersion") or "${LINUX_AGENT_VERSION}",
        "runningAs": tel.get("runningAsUser") or current_username(),
        "requiredUser": cfg.get("requiredAdminUsername") or DEFAULT_REQUIRED_USER,
        "distro": tel.get("distroName") or "Linux",
        "desktop": tel.get("kdeVersion") or tel.get("desktopEnv") or "Unknown",
        "immutable": bool(tel.get("isImmutableOs")),
        "mode": cfg.get("installMode") or "user",
        "encrypted": bool(tel.get("diskEncrypted")),
        "firewall": bool(tel.get("firewallActive")),
        "krdpAvailable": bool(tel.get("krdpAvailable")),
        "krdpRunning": bool(tel.get("krdpRunning") or tel.get("remoteSessionActive")),
        "krdpPort": tel.get("krdpPort") or policy.get("krdpPort") or 3389,
        "krdpStatus": (
            f"Running :{tel.get('krdpPort') or policy.get('krdpPort') or 3389}"
            if (tel.get("krdpRunning") or tel.get("remoteSessionActive"))
            else ("Stopped" if tel.get("krdpAvailable") else "Not installed")
        ),
        "flatpaks": str(tel.get("flatpakCount", 0)),
        "lastUpdate": state.get("lastUpdateStatus") or "Up to date",
        "lastSync": (state.get("lastSyncIso") or "Never").replace("T", " ")[:19],
        "syncStatus": state.get("policySyncStatus") or "Ready to sync",
        "policy": policy,
    }


def policy_summary_lines(policy: dict):
    lines = []
    req_user = policy.get("requiredAdminUsername") or DEFAULT_REQUIRED_USER
    lines.append(f"• Account lock: {req_user} only (Tamper Guard active)")
    if policy.get("autoUpdateAgent", True):
        lines.append("• Auto-update: Enabled (SHA-256 verified)")
    if policy.get("remoteAccessEnabled", True):
        port = policy.get("krdpPort", 3389)
        lines.append(f"• KDE Remote Desktop (KRdp): :{port} ({policy.get('remoteAccessMode', 'request')} mode)")
    if policy.get("lockPlasmaWidgets"):
        lines.append("• KDE Plasma panels & widgets locked")
    if policy.get("disableKRunner"):
        lines.append("• KRunner (Alt+F2) disabled")
    if policy.get("disableLogout"):
        lines.append("• Session logout action restricted")
    if policy.get("enforceScreenLock", True):
        lines.append(f"• Screen lock enforced ({policy.get('screenLockTimeoutMinutes', 5)} min)")
    return lines


def run_agent_flag(flag: str):
    res = subprocess.run(
        [sys.executable, str(AGENT_BIN), flag],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        timeout=120,
        check=False,
    )
    return res.returncode == 0, (res.stdout or res.stderr).strip()


def launch_qt(qt_name: str):
    if qt_name == "PyQt6":
        from PyQt6 import QtCore, QtGui, QtWidgets
    elif qt_name == "PySide6":
        from PySide6 import QtCore, QtGui, QtWidgets
    else:
        from PyQt5 import QtCore, QtGui, QtWidgets

    allowed, cur, req_user, req_display = check_access_allowed()
    app = QtWidgets.QApplication(sys.argv)
    app.setApplicationName("PWX Global MDM")
    if ICON_PATH.exists():
        app.setWindowIcon(QtGui.QIcon(str(ICON_PATH)))

    win = QtWidgets.QWidget()
    win.setWindowTitle("PWX Global MDM — Linux & KDE")
    win.resize(470, 740 if allowed else 280)
    win.setStyleSheet(f"""
        QWidget {{
            background-color: {SLATE_50};
            color: {SLATE_900};
            font-family: "Plus Jakarta Sans", "Noto Sans", sans-serif;
            font-size: 13px;
        }}
        QFrame#Card {{
            background-color: #ffffff;
            border: 1px solid {SLATE_200};
            border-radius: 12px;
        }}
        QLabel#CardTitle {{
            color: {SLATE_500};
            font-size: 11px;
            font-weight: 700;
            letter-spacing: 1px;
        }}
        QLabel#Badge {{
            background-color: {GREEN_50};
            color: {GREEN_800};
            border: 1px solid {GREEN_200};
            border-radius: 6px;
            padding: 3px 9px;
            font-size: 11px;
            font-weight: 700;
        }}
        QPushButton#PrimaryBtn {{
            background-color: {GREEN_800};
            color: #ffffff;
            border: none;
            border-radius: 8px;
            padding: 10px 16px;
            font-weight: 700;
            font-size: 13px;
        }}
        QPushButton#PrimaryBtn:hover {{ background-color: {GREEN_900}; }}
        QPushButton#SecondaryBtn {{
            background-color: #ffffff;
            color: {SLATE_700};
            border: 1px solid {SLATE_200};
            border-radius: 8px;
            padding: 8px 12px;
            font-weight: 600;
            font-size: 12px;
        }}
        QPushButton#SecondaryBtn:hover {{ background-color: {SLATE_50}; }}
    """)

    outer = QtWidgets.QVBoxLayout(win)
    outer.setContentsMargins(20, 20, 20, 20)
    outer.setSpacing(14)

    hdr = QtWidgets.QHBoxLayout()
    hdr.setSpacing(12)
    logo_lbl = QtWidgets.QLabel()
    logo_lbl.setFixedSize(52, 52)
    if ICON_PATH.exists():
        pix = QtGui.QPixmap(str(ICON_PATH)).scaled(
            52, 52,
            QtCore.Qt.AspectRatioMode.KeepAspectRatioByExpanding
            if hasattr(QtCore.Qt, "AspectRatioMode") else QtCore.Qt.KeepAspectRatioByExpanding,
            QtCore.Qt.TransformationMode.SmoothTransformation
            if hasattr(QtCore.Qt, "TransformationMode") else QtCore.Qt.SmoothTransformation,
        )
        logo_lbl.setPixmap(pix)
        logo_lbl.setStyleSheet(f"border-radius: 12px; border: 1px solid {SLATE_200};")
    hdr.addWidget(logo_lbl)
    title_col = QtWidgets.QVBoxLayout()
    title_col.setSpacing(2)
    org_lbl = QtWidgets.QLabel("PWX Global")
    org_lbl.setStyleSheet(f"font-size: 20px; font-weight: 700; color: {SLATE_900};")
    sub_lbl = QtWidgets.QLabel("Linux & KDE Device Management")
    sub_lbl.setStyleSheet(f"font-size: 12px; font-weight: 600; color: {SLATE_500};")
    title_col.addWidget(org_lbl)
    title_col.addWidget(sub_lbl)
    hdr.addLayout(title_col, 1)
    outer.addLayout(hdr)

    if not allowed:
        lock_card = QtWidgets.QFrame()
        lock_card.setObjectName("Card")
        lc = QtWidgets.QVBoxLayout(lock_card)
        lc.setContentsMargins(16, 16, 16, 16)
        lc.setSpacing(8)
        msg = QtWidgets.QLabel(
            f"Restricted to {req_display} ({req_user}).\\n\\n"
            f"You are currently signed in as '{cur}'. Sign in as '{req_user}' to open, "
            "modify, or stop PWX Global MDM."
        )
        msg.setWordWrap(True)
        msg.setStyleSheet(f"color: {RED_800}; background: {RED_50}; padding: 12px; border-radius: 8px; font-weight: 600;")
        lc.addWidget(msg)
        outer.addWidget(lock_card)
        outer.addStretch(1)
        win.show()
        sys.exit(app.exec() if hasattr(app, "exec") else app.exec_())

    status_card = QtWidgets.QFrame()
    status_card.setObjectName("Card")
    sc_lay = QtWidgets.QVBoxLayout(status_card)
    sc_lay.setContentsMargins(16, 14, 16, 14)
    sc_lay.setSpacing(7)

    sc_top = QtWidgets.QHBoxLayout()
    sc_title = QtWidgets.QLabel("DEVICE STATUS")
    sc_title.setObjectName("CardTitle")
    badge = QtWidgets.QLabel("MANAGED")
    badge.setObjectName("Badge")
    sc_top.addWidget(sc_title, 1)
    sc_top.addWidget(badge)
    sc_lay.addLayout(sc_top)

    metric_labels = {}
    for label_text, key, mono in [
        ("Agent Version", "agentVersion", True),
        ("Admin Account", "runningAs", True),
        ("Server", "server", True),
        ("OS / Distro", "distro", False),
        ("Desktop / KDE", "desktop", False),
        ("KDE KRdp Server", "krdpStatus", True),
        ("Disk / Firewall", "security", False),
        ("Auto-Update", "lastUpdate", False),
        ("Last Sync", "lastSync", True),
    ]:
        row = QtWidgets.QHBoxLayout()
        k_lbl = QtWidgets.QLabel(label_text)
        k_lbl.setStyleSheet(f"color: {SLATE_500}; font-size: 12px; background: transparent; border: none;")
        v_lbl = QtWidgets.QLabel("—")
        v_lbl.setStyleSheet(
            f"color: {SLATE_900}; font-size: 12px; font-weight: 600; background: transparent; border: none;"
            + (' font-family: "IBM Plex Mono", monospace;' if mono else "")
        )
        row.addWidget(k_lbl, 1)
        row.addWidget(v_lbl)
        sc_lay.addLayout(row)
        metric_labels[key] = v_lbl

    sync_btn = QtWidgets.QPushButton("Sync Policy Now")
    sync_btn.setObjectName("PrimaryBtn")
    sc_lay.addSpacing(4)
    sc_lay.addWidget(sync_btn)

    status_note = QtWidgets.QLabel("")
    status_note.setWordWrap(True)
    status_note.setStyleSheet(f"color: {SLATE_500}; font-size: 11px; background: transparent; border: none;")
    sc_lay.addWidget(status_note)
    outer.addWidget(status_card)

    pol_card = QtWidgets.QFrame()
    pol_card.setObjectName("Card")
    pc_lay = QtWidgets.QVBoxLayout(pol_card)
    pc_lay.setContentsMargins(16, 14, 16, 14)
    pc_lay.setSpacing(6)
    pc_title = QtWidgets.QLabel("ACTIVE KDE & BAZZITE POLICIES")
    pc_title.setObjectName("CardTitle")
    pc_lay.addWidget(pc_title)
    pol_body = QtWidgets.QLabel("")
    pol_body.setWordWrap(True)
    pol_body.setStyleSheet(f"color: {SLATE_700}; font-size: 12px; background: transparent; border: none;")
    pc_lay.addWidget(pol_body)
    outer.addWidget(pol_card)

    btn_row = QtWidgets.QHBoxLayout()
    btn_row.setSpacing(6)
    upd_btn = QtWidgets.QPushButton("Updates")
    upd_btn.setObjectName("SecondaryBtn")
    start_krdp_btn = QtWidgets.QPushButton("Start KRdp")
    start_krdp_btn.setObjectName("SecondaryBtn")
    stop_krdp_btn = QtWidgets.QPushButton("Stop KRdp")
    stop_krdp_btn.setObjectName("SecondaryBtn")
    open_btn = QtWidgets.QPushButton("Console")
    open_btn.setObjectName("SecondaryBtn")
    btn_row.addWidget(upd_btn)
    btn_row.addWidget(start_krdp_btn)
    btn_row.addWidget(stop_krdp_btn)
    btn_row.addWidget(open_btn)
    outer.addLayout(btn_row)
    outer.addStretch(1)

    def refresh_ui():
        snap = gather_snapshot()
        org_lbl.setText(snap["orgName"])
        badge.setText("LOCKED · IMMUTABLE" if snap["immutable"] else "LOCKED · pwxadmin")
        metric_labels["agentVersion"].setText(f"v{snap['agentVersion']}")
        metric_labels["runningAs"].setText(f"{snap['runningAs']} (verified)")
        metric_labels["server"].setText(snap["server"][:32])
        metric_labels["distro"].setText(snap["distro"][:28])
        metric_labels["desktop"].setText(snap["desktop"][:28])
        metric_labels["krdpStatus"].setText(snap["krdpStatus"])
        metric_labels["security"].setText(f"{'LUKS' if snap['encrypted'] else 'Plain'} · {'FW On' if snap['firewall'] else 'FW Off'}")
        metric_labels["lastUpdate"].setText(snap["lastUpdate"][:30])
        metric_labels["lastSync"].setText(snap["lastSync"])
        status_note.setText(snap["syncStatus"])
        pol_body.setText("\\n".join(policy_summary_lines(snap["policy"])))
        open_btn.setProperty("url", snap["serverUrl"])

    def trigger_flag(flag: str, busy_text: str):
        sync_btn.setEnabled(False)
        upd_btn.setEnabled(False)
        start_krdp_btn.setEnabled(False)
        stop_krdp_btn.setEnabled(False)
        status_note.setText(busy_text)

        def worker():
            ok, msg = run_agent_flag(flag)
            def done():
                sync_btn.setEnabled(True)
                upd_btn.setEnabled(True)
                start_krdp_btn.setEnabled(True)
                stop_krdp_btn.setEnabled(True)
                refresh_ui()
                if msg and not ok:
                    status_note.setText(msg[:160])
            QtCore.QTimer.singleShot(0, done)

        threading.Thread(target=worker, daemon=True).start()

    sync_btn.clicked.connect(lambda: trigger_flag("--sync", "Syncing policy with PWX Global..."))
    upd_btn.clicked.connect(lambda: trigger_flag("--update", "Checking for verified agent updates..."))
    start_krdp_btn.clicked.connect(lambda: trigger_flag("--start-krdp", "Starting native KDE Remote Desktop (KRdp)..."))
    stop_krdp_btn.clicked.connect(lambda: trigger_flag("--stop-remote", "Stopping KDE Remote Desktop (KRdp)..."))
    open_btn.clicked.connect(lambda: webbrowser.open(open_btn.property("url") or "https://cloud.pwxglobal.co.uk"))

    refresh_ui()
    win.show()
    sys.exit(app.exec() if hasattr(app, "exec") else app.exec_())


def launch_tk():
    import tkinter as tk
    allowed, cur, req_user, req_display = check_access_allowed()
    root = tk.Tk()
    root.title("PWX Global MDM — Linux & KDE")
    root.geometry("450x620" if allowed else "420x220")
    root.configure(bg=SLATE_50)
    if ICON_PATH.exists():
        try:
            root.iconphoto(True, tk.PhotoImage(file=str(ICON_PATH)))
        except Exception:
            pass
    if not allowed:
        tk.Label(
            root,
            text=f"Restricted to {req_display} ({req_user}).\\nCurrent user: {cur}.",
            bg=RED_50, fg=RED_800, font=("Sans", 10, "bold"), padx=16, pady=24, wraplength=360,
        ).pack(fill="both", expand=True, padx=20, pady=20)
        root.mainloop()
        return

    snap = gather_snapshot()
    header = tk.Frame(root, bg=SLATE_50)
    header.pack(fill="x", padx=20, pady=(20, 12))
    tk.Label(header, text=snap["orgName"], bg=SLATE_50, fg=SLATE_900, font=("Sans", 18, "bold")).pack(anchor="w")
    tk.Label(header, text="Linux & KDE Device Management (pwxadmin)", bg=SLATE_50, fg=SLATE_500, font=("Sans", 10)).pack(anchor="w")
    card = tk.Frame(root, bg="#ffffff", highlightbackground=SLATE_200, highlightthickness=1)
    card.pack(fill="x", padx=20, pady=8)
    tk.Label(card, text="DEVICE STATUS", bg="#ffffff", fg=SLATE_500, font=("Sans", 9, "bold")).pack(anchor="w", padx=14, pady=(12, 6))
    vars_map = {}
    for label_text, key in [
        ("Agent Version", "agentVersion"),
        ("Admin Account", "runningAs"),
        ("Server", "server"),
        ("KDE KRdp Server", "krdpStatus"),
        ("Auto-Update", "lastUpdate"),
        ("Last Sync", "lastSync"),
    ]:
        row = tk.Frame(card, bg="#ffffff")
        row.pack(fill="x", padx=14, pady=2)
        tk.Label(row, text=label_text, bg="#ffffff", fg=SLATE_500, font=("Sans", 9)).pack(side="left")
        v = tk.StringVar(value=str(snap[key]))
        tk.Label(row, textvariable=v, bg="#ffffff", fg=SLATE_900, font=("Sans", 9, "bold")).pack(side="right")
        vars_map[key] = v
    note_var = tk.StringVar(value=snap["syncStatus"])

    def do_flag(flag):
        note_var.set("Running...")
        def worker():
            ok, msg = run_agent_flag(flag)
            s = gather_snapshot()
            def upd():
                for k, v in vars_map.items():
                    v.set(str(s[k]))
                note_var.set(s["syncStatus"] if ok else (msg[:160] or "Error"))
            root.after(0, upd)
        threading.Thread(target=worker, daemon=True).start()

    tk.Button(card, text="Sync Policy Now", command=lambda: do_flag("--sync"), bg=GREEN_800, fg="#ffffff", relief="flat", font=("Sans", 10, "bold"), pady=8).pack(fill="x", padx=14, pady=(12, 4))
    tk.Button(card, text="Check for Updates", command=lambda: do_flag("--update"), bg="#ffffff", fg=SLATE_700, relief="solid", bd=1, font=("Sans", 9, "bold"), pady=5).pack(fill="x", padx=14, pady=(0, 6))
    tk.Label(card, textvariable=note_var, bg="#ffffff", fg=SLATE_500, font=("Sans", 8), wraplength=380).pack(anchor="w", padx=14, pady=(0, 12))
    root.mainloop()


def main():
    for qt in ("PyQt6", "PySide6", "PyQt5"):
        try:
            __import__(qt)
            launch_qt(qt)
            return
        except Exception:
            continue
    launch_tk()


if __name__ == "__main__":
    main()
`;

// ============================================================================
// Exported Auto-Update Bundle Builder (Single Source for Node & Worker)
// ============================================================================

export async function buildLinuxAgentBundle(): Promise<{
  version: string;
  versionCode: number;
  agentSha256: string;
  guiSha256: string;
  agentB64: string;
  guiB64: string;
}> {
  const [agentSha256, guiSha256] = await Promise.all([
    sha256Hex(PYTHON_AGENT_SOURCE),
    sha256Hex(PYTHON_GUI_SOURCE),
  ]);
  return {
    version: LINUX_AGENT_VERSION,
    versionCode: LINUX_AGENT_VERSION_CODE,
    agentSha256,
    guiSha256,
    agentB64: utf8ToBase64(PYTHON_AGENT_SOURCE),
    guiB64: utf8ToBase64(PYTHON_GUI_SOURCE),
  };
}

// ============================================================================
// Universal Self-Extracting POSIX `.bin` Installer Builder (pwxadmin-locked)
// ============================================================================

export function buildLinuxBinInstaller(opts: {
  serverOrigin: string;
  checkinToken: string;
  orgName?: string;
  pollIntervalMinutes?: number;
  requiredAdminUsername?: string;
  requiredAdminDisplayName?: string;
  restrictToAdminAccount?: boolean;
  preventNonAdminStop?: boolean;
  iconPngBase64?: string;
}): string {
  const origin = opts.serverOrigin.trim().replace(/\/+$/, '');
  if (!/^https?:\/\/[a-zA-Z0-9._:-]+$/i.test(origin)) {
    throw new Error('Invalid server origin URL.');
  }
  const pollMin = clampLinuxInt(opts.pollIntervalMinutes, 1, 1440, 5);
  const orgName = sanitizeLinuxText(opts.orgName, 64) || 'PWX Global';
  const reqUser = sanitizePosixUsername(opts.requiredAdminUsername, DEFAULT_LINUX_ADMIN_USER);
  const reqDisplay =
    sanitizeLinuxText(opts.requiredAdminDisplayName, 80) || DEFAULT_LINUX_ADMIN_DISPLAY;
  const restrictAdmin = opts.restrictToAdminAccount !== false;
  const preventStop = opts.preventNonAdminStop !== false;
  const iconUrl = `${origin}${LINUX_BRAND_ICON_PATH}`;
  const configB64 = utf8ToBase64(
    JSON.stringify(
      {
        serverOrigin: origin,
        checkinToken: opts.checkinToken.trim(),
        orgName,
        pollIntervalMinutes: pollMin,
        restrictToAdminAccount: restrictAdmin,
        requiredAdminUsername: reqUser,
        requiredAdminDisplayName: reqDisplay,
        preventNonAdminStop: preventStop,
      },
      null,
      2
    )
  );
  const agentB64 = utf8ToBase64(PYTHON_AGENT_SOURCE);
  const guiB64 = utf8ToBase64(PYTHON_GUI_SOURCE);
  const embeddedIconB64 = (opts.iconPngBase64 || '').replace(/[^A-Za-z0-9+/=]/g, '');

  const iconInstallBlock = embeddedIconB64
    ? `python3 - "$INSTALL_DIR/pwx-global-mdm.png" <<'__PWX_ICON_PY__'
import base64, sys
data = """${embeddedIconB64}"""
with open(sys.argv[1], "wb") as f:
    f.write(base64.b64decode(data))
__PWX_ICON_PY__`
    : `if command -v curl >/dev/null 2>&1; then
  curl -fsSL "${iconUrl}" -o "$INSTALL_DIR/pwx-global-mdm.png" || true
elif command -v python3 >/dev/null 2>&1; then
  python3 -c 'import urllib.request, sys; urllib.request.urlretrieve(sys.argv[1], sys.argv[2])' "${iconUrl}" "$INSTALL_DIR/pwx-global-mdm.png" 2>/dev/null || true
fi`;

  return `#!/usr/bin/env sh
# =============================================================================
# PWX Global MDM — Universal Linux, KDE Plasma 6 & Bazzite Installer v${LINUX_AGENT_VERSION}
# Restricted Account: ${reqDisplay} (username: ${reqUser})
# Features: Native KDE Remote Desktop (KRdp / krdpserver), Auto-Update,
#           KDE Kiosk & Plasma D-Bus policies, Tamper/Polkit Stop Protection
# =============================================================================
set -eu

REQUIRED_USER="${reqUser}"
REQUIRED_DISPLAY="${reqDisplay}"
RESTRICT_ADMIN="${restrictAdmin ? '1' : '0'}"
PREVENT_STOP="${preventStop ? '1' : '0'}"

ACTION="install"
OPEN_GUI="0"
for arg in "$@"; do
  case "$arg" in
    --uninstall) ACTION="uninstall" ;;
    --gui) OPEN_GUI="1" ;;
    --silent) OPEN_GUI="0" ;;
    --help|-h)
      echo "PWX Global MDM Linux Installer v${LINUX_AGENT_VERSION}"
      echo "Account lock: $REQUIRED_DISPLAY ($REQUIRED_USER)"
      echo "Options: --gui  --silent  --uninstall  --help"
      exit 0
      ;;
  esac
done

CURRENT_USER="$(id -un)"
IS_IMMUTABLE="0"
if [ -f /run/ostree-booted ]; then
  IS_IMMUTABLE="1"
fi

# Strictly require the dedicated IT administrator account for uninstall and non-root install
if [ "$ACTION" = "uninstall" ] && [ "$RESTRICT_ADMIN" = "1" ] && [ "$CURRENT_USER" != "$REQUIRED_USER" ]; then
  echo "ERROR: Uninstalling PWX Global MDM requires being logged in as $REQUIRED_DISPLAY ($REQUIRED_USER)." >&2
  echo "Current account: $CURRENT_USER" >&2
  exit 13
fi

if [ "$RESTRICT_ADMIN" = "1" ] && [ "$CURRENT_USER" != "$REQUIRED_USER" ] && [ "$(id -u)" -ne 0 ]; then
  echo "ERROR: This installer is locked to $REQUIRED_DISPLAY (username: $REQUIRED_USER)." >&2
  echo "Please switch to '$REQUIRED_USER' and run this installer again." >&2
  exit 13
fi

if [ "$(id -u)" -eq 0 ] && ! id "$REQUIRED_USER" >/dev/null 2>&1; then
  echo "ERROR: Account '$REQUIRED_USER' ($REQUIRED_DISPLAY) was not found on this PC." >&2
  echo "Create it first or log in as '$REQUIRED_USER' before installing." >&2
  exit 1
fi

TARGET_HOME="$HOME"
TARGET_UID="$(id -u)"
if [ "$(id -u)" -eq 0 ]; then
  TARGET_UID="$(id -u "$REQUIRED_USER")"
  TARGET_HOME="$(python3 -c 'import pwd,sys; print(pwd.getpwnam(sys.argv[1]).pw_dir)' "$REQUIRED_USER" 2>/dev/null || getent passwd "$REQUIRED_USER" | cut -d: -f6 || echo "")"
  if [ -z "$TARGET_HOME" ] || [ ! -d "$TARGET_HOME" ]; then
    echo "ERROR: Could not find home directory for '$REQUIRED_USER'." >&2
    exit 1
  fi
fi

if [ "$(id -u)" -eq 0 ] && [ "$IS_IMMUTABLE" -eq 0 ]; then
  INSTALL_MODE="system"
  INSTALL_DIR="/opt/pwx-mdm"
  BIN_DIR="/usr/local/bin"
  APPS_DIR="/usr/share/applications"
  ICON_DIR="/usr/share/icons/hicolor/256x256/apps"
  UNIT_DIR="/etc/systemd/system"
  POLKIT_RULE="/etc/polkit-1/rules.d/49-pwx-mdm-lockdown.rules"
else
  INSTALL_MODE="user"
  if [ "$(id -u)" -eq 0 ]; then
    # Running via sudo on immutable OS (e.g. Bazzite): install into REQUIRED_USER's home, NOT /var/roothome
    INSTALL_DIR="$TARGET_HOME/.local/share/pwx-mdm"
    BIN_DIR="$TARGET_HOME/.local/bin"
    APPS_DIR="$TARGET_HOME/.local/share/applications"
    ICON_DIR="$TARGET_HOME/.local/share/icons/hicolor/256x256/apps"
    UNIT_DIR="$TARGET_HOME/.config/systemd/user"
  else
    INSTALL_DIR="\${XDG_DATA_HOME:-$HOME/.local/share}/pwx-mdm"
    BIN_DIR="$HOME/.local/bin"
    APPS_DIR="\${XDG_DATA_HOME:-$HOME/.local/share}/applications"
    ICON_DIR="\${XDG_DATA_HOME:-$HOME/.local/share}/icons/hicolor/256x256/apps"
    UNIT_DIR="\${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
  fi
  POLKIT_RULE=""
fi

if [ "$ACTION" = "uninstall" ]; then
  echo "Removing PWX Global MDM agent ($INSTALL_MODE mode, authorized user: $CURRENT_USER)..."
  if command -v systemctl >/dev/null 2>&1; then
    if [ "$INSTALL_MODE" = "system" ]; then
      systemctl disable --now pwx-mdm-agent.service pwx-mdm-agent.timer 2>/dev/null || true
      rm -f "$UNIT_DIR/pwx-mdm-agent.service" "$UNIT_DIR/pwx-mdm-agent.timer"
      [ -n "$POLKIT_RULE" ] && rm -f "$POLKIT_RULE"
      systemctl daemon-reload 2>/dev/null || true
    else
      systemctl --user disable --now pwx-mdm-agent.service pwx-mdm-agent.timer 2>/dev/null || true
      rm -f "$UNIT_DIR/pwx-mdm-agent.service" "$UNIT_DIR/pwx-mdm-agent.timer"
      systemctl --user daemon-reload 2>/dev/null || true
    fi
  fi
  rm -f "$BIN_DIR/pwx-mdm-agent" "$BIN_DIR/pwx-global-mdm" "$APPS_DIR/pwx-global-mdm.desktop" "$ICON_DIR/pwx-global-mdm.png"
  rm -rf "$INSTALL_DIR"
  echo "PWX Global MDM uninstalled."
  exit 0
fi

if ! command -v python3 >/dev/null 2>&1; then
  echo "Error: python3 is required to run PWX Global MDM." >&2
  exit 1
fi

echo "Installing PWX Global MDM v${LINUX_AGENT_VERSION} (locked to $REQUIRED_DISPLAY / $REQUIRED_USER)..."
if [ "$IS_IMMUTABLE" -eq 1 ]; then
  echo "Detected immutable / rpm-ostree OS (e.g. Bazzite / Fedora Atomic) — using atomic user-space install under $REQUIRED_USER."
fi

mkdir -p "$INSTALL_DIR" "$BIN_DIR" "$APPS_DIR" "$ICON_DIR" "$UNIT_DIR"
chmod 700 "$INSTALL_DIR"

# If run as root on an immutable OS after an older install put files under /var/roothome or /root,
# migrate saved state/policy/portal token and cleanly stop/remove the old duplicate copy.
if [ "$(id -u)" -eq 0 ] && [ "$INSTALL_MODE" = "user" ]; then
  for LEGACY_HOME in /var/roothome /root "$HOME"; do
    LEGACY_DIR="$LEGACY_HOME/.local/share/pwx-mdm"
    if [ -n "$LEGACY_HOME" ] && [ "$LEGACY_HOME" != "$TARGET_HOME" ] && [ -d "$LEGACY_DIR" ]; then
      echo "Migrating older install from $LEGACY_DIR to $INSTALL_DIR..."
      for KEEP in state.json policy.json portal_token.json; do
        if [ -f "$LEGACY_DIR/$KEEP" ] && [ ! -f "$INSTALL_DIR/$KEEP" ]; then
          cp -p "$LEGACY_DIR/$KEEP" "$INSTALL_DIR/$KEEP" 2>/dev/null || true
        fi
      done
      if command -v systemctl >/dev/null 2>&1; then
        systemctl --user disable --now pwx-mdm-agent.service pwx-mdm-agent.timer 2>/dev/null || true
      fi
      pkill -f "$LEGACY_DIR/pwx-mdm-agent" 2>/dev/null || true
      rm -f "$LEGACY_HOME/.config/systemd/user/pwx-mdm-agent.service" "$LEGACY_HOME/.config/systemd/user/pwx-mdm-agent.timer"
      rm -f "$LEGACY_HOME/.local/bin/pwx-mdm-agent" "$LEGACY_HOME/.local/bin/pwx-global-mdm"
      rm -f "$LEGACY_HOME/.local/share/applications/pwx-global-mdm.desktop" "$LEGACY_HOME/.local/share/icons/hicolor/256x256/apps/pwx-global-mdm.png"
      rm -rf "$LEGACY_DIR"
    fi
  done
fi

python3 - "$INSTALL_DIR" "$INSTALL_MODE" <<'__PWX_EXTRACT__'
import base64, json, os, pathlib, sys
install_dir = pathlib.Path(sys.argv[1])
mode = sys.argv[2]

cfg = json.loads(base64.b64decode("${configB64}").decode("utf-8"))
cfg["installMode"] = mode
cfg_path = install_dir / "config.json"
cfg_path.write_text(json.dumps(cfg, indent=2), encoding="utf-8")
os.chmod(cfg_path, 0o600)

agent_path = install_dir / "pwx-mdm-agent"
agent_path.write_bytes(base64.b64decode("${agentB64}"))
os.chmod(agent_path, 0o755)

gui_path = install_dir / "pwx-mdm-gui"
gui_path.write_bytes(base64.b64decode("${guiB64}"))
os.chmod(gui_path, 0o755)
__PWX_EXTRACT__

# Install the exact same PWX Global MDM app icon
${iconInstallBlock}
if [ -f "$INSTALL_DIR/pwx-global-mdm.png" ]; then
  cp "$INSTALL_DIR/pwx-global-mdm.png" "$ICON_DIR/pwx-global-mdm.png"
  chmod 0644 "$ICON_DIR/pwx-global-mdm.png"
fi

# Restrict ownership strictly to the required admin account
if [ "$(id -u)" -eq 0 ]; then
  chown -R "$REQUIRED_USER:$REQUIRED_USER" "$INSTALL_DIR"
  chmod 700 "$INSTALL_DIR"
  if [ "$INSTALL_MODE" = "user" ]; then
    chown "$REQUIRED_USER:$REQUIRED_USER" "$BIN_DIR" "$APPS_DIR" "$ICON_DIR" "$UNIT_DIR" 2>/dev/null || true
    chown "$REQUIRED_USER:$REQUIRED_USER" "$TARGET_HOME/.local" "$TARGET_HOME/.local/share" "$TARGET_HOME/.local/share/icons" "$TARGET_HOME/.local/share/icons/hicolor" "$TARGET_HOME/.local/share/icons/hicolor/256x256" "$TARGET_HOME/.config" "$TARGET_HOME/.config/systemd" 2>/dev/null || true
  fi
fi

ln -sf "$INSTALL_DIR/pwx-mdm-agent" "$BIN_DIR/pwx-mdm-agent"
ln -sf "$INSTALL_DIR/pwx-mdm-gui" "$BIN_DIR/pwx-global-mdm"

cat > "$APPS_DIR/pwx-global-mdm.desktop" <<__PWX_DESKTOP__
[Desktop Entry]
Type=Application
Name=PWX Global MDM
GenericName=Device Management Console
Comment=PWX Global Linux & KDE console (locked to $REQUIRED_USER)
Exec=$INSTALL_DIR/pwx-mdm-gui
Icon=$INSTALL_DIR/pwx-global-mdm.png
Terminal=false
Categories=System;Settings;
StartupNotify=true
__PWX_DESKTOP__
chmod 0644 "$APPS_DIR/pwx-global-mdm.desktop"

# Persistent watchdog service (runs ONLY as $REQUIRED_USER and auto-restarts)
if [ "$INSTALL_MODE" = "system" ]; then
  cat > "$UNIT_DIR/pwx-mdm-agent.service" <<__PWX_SYS_SVC__
[Unit]
Description=PWX Global MDM Persistent Daemon ($REQUIRED_DISPLAY)
After=network-online.target
RefuseManualStop=${preventStop ? 'yes' : 'no'}
StartLimitIntervalSec=0

[Service]
Type=simple
User=$REQUIRED_USER
ExecStart=/usr/bin/env python3 $INSTALL_DIR/pwx-mdm-agent --daemon
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
__PWX_SYS_SVC__

  # Polkit rule: block non-$REQUIRED_USER accounts from stopping/restarting/disabling the MDM service
  if [ "$PREVENT_STOP" = "1" ] && [ -d /etc/polkit-1/rules.d ]; then
    cat > "$POLKIT_RULE" <<__PWX_POLKIT__
polkit.addRule(function(action, subject) {
  if (action.id === "org.freedesktop.systemd1.manage-units") {
    var unit = action.lookup("unit");
    if (unit === "pwx-mdm-agent.service" || unit === "pwx-mdm-agent.timer") {
      if (subject.user === "$REQUIRED_USER") {
        return polkit.Result.YES;
      }
      return polkit.Result.NO;
    }
  }
});
__PWX_POLKIT__
    chmod 0644 "$POLKIT_RULE"
  fi
  systemctl daemon-reload 2>/dev/null || true
  systemctl enable --now pwx-mdm-agent.service 2>/dev/null || true
else
  cat > "$UNIT_DIR/pwx-mdm-agent.service" <<__PWX_USR_SVC__
[Unit]
Description=PWX Global MDM Persistent Agent ($REQUIRED_DISPLAY)
After=network-online.target
StartLimitIntervalSec=0

[Service]
Type=simple
ExecStart=/usr/bin/env python3 $INSTALL_DIR/pwx-mdm-agent --daemon
Restart=always
RestartSec=5

[Install]
WantedBy=default.target
__PWX_USR_SVC__

  cat > "$UNIT_DIR/pwx-mdm-agent.timer" <<__PWX_USR_TMR__
[Unit]
Description=PWX Global MDM Watchdog Timer

[Timer]
OnBootSec=30s
OnUnitActiveSec=60s
Unit=pwx-mdm-agent.service
Persistent=true

[Install]
WantedBy=default.target
__PWX_USR_TMR__

  if [ "$(id -u)" -eq 0 ]; then
    chown "$REQUIRED_USER:$REQUIRED_USER" "$BIN_DIR/pwx-mdm-agent" "$BIN_DIR/pwx-global-mdm" "$APPS_DIR/pwx-global-mdm.desktop" "$UNIT_DIR/pwx-mdm-agent.service" "$UNIT_DIR/pwx-mdm-agent.timer" 2>/dev/null || true
    [ -f "$ICON_DIR/pwx-global-mdm.png" ] && chown "$REQUIRED_USER:$REQUIRED_USER" "$ICON_DIR/pwx-global-mdm.png" 2>/dev/null || true
  fi

  # Enable lingering so $REQUIRED_USER's agent keeps running when other users log in
  if command -v loginctl >/dev/null 2>&1; then
    loginctl enable-linger "$REQUIRED_USER" 2>/dev/null || echo "Tip (one-time): run 'sudo loginctl enable-linger $REQUIRED_USER' so the agent stays active across user switches."
  fi
  if command -v systemctl >/dev/null 2>&1; then
    if [ "$(id -u)" -eq 0 ]; then
      su -s /bin/sh "$REQUIRED_USER" -c "XDG_RUNTIME_DIR='/run/user/$TARGET_UID' DBUS_SESSION_BUS_ADDRESS='unix:path=/run/user/$TARGET_UID/bus' systemctl --user daemon-reload && XDG_RUNTIME_DIR='/run/user/$TARGET_UID' DBUS_SESSION_BUS_ADDRESS='unix:path=/run/user/$TARGET_UID/bus' systemctl --user enable --now pwx-mdm-agent.service pwx-mdm-agent.timer && XDG_RUNTIME_DIR='/run/user/$TARGET_UID' DBUS_SESSION_BUS_ADDRESS='unix:path=/run/user/$TARGET_UID/bus' systemctl --user restart pwx-mdm-agent.service" 2>/dev/null || true
    else
      systemctl --user daemon-reload 2>/dev/null || true
      systemctl --user enable --now pwx-mdm-agent.service pwx-mdm-agent.timer 2>/dev/null || true
      systemctl --user restart pwx-mdm-agent.service 2>/dev/null || true
    fi
  fi
fi

command -v update-desktop-database >/dev/null 2>&1 && update-desktop-database "$APPS_DIR" 2>/dev/null || true
command -v kbuildsycoca6 >/dev/null 2>&1 && kbuildsycoca6 --noincremental 2>/dev/null || true

if [ "$(id -u)" -eq 0 ]; then
  su -s /bin/sh "$REQUIRED_USER" -c "python3 '$INSTALL_DIR/pwx-mdm-agent' --sync" || true
else
  python3 "$INSTALL_DIR/pwx-mdm-agent" --sync || echo "Note: initial sync will retry automatically."
fi

echo ""
echo "PWX Global MDM v${LINUX_AGENT_VERSION} installed!"
echo "  Locked Account : $REQUIRED_DISPLAY ($REQUIRED_USER)"
echo "  Remote Access  : Native Wayland WebRTC (PipeWire) + KRdp backup"
echo "  Auto-Update    : Enabled (SHA-256 verified from server)"
echo "  Tamper Guard   : Restart=always + pwxadmin-only uninstall/polkit"
echo "  Console App    : PWX Global MDM (in KDE Application Launcher)"

if [ "$OPEN_GUI" = "1" ] && [ "$CURRENT_USER" = "$REQUIRED_USER" ] && [ -n "\${DISPLAY:-}\${WAYLAND_DISPLAY:-}" ]; then
  nohup python3 "$INSTALL_DIR/pwx-mdm-gui" >/dev/null 2>&1 &
fi
`;
}
