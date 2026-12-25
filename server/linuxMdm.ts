import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  ALLOWED_LINUX_COMMANDS,
  buildLinuxBinInstaller,
  defaultLinuxMdmPolicy,
  sanitizeLinuxCommandPayload,
  sanitizeLinuxDeviceId,
  sanitizeLinuxDeviceRecord,
  sanitizeLinuxMdmPolicy,
  sanitizeLinuxText,
  type LinuxCommand,
  type LinuxCommandType,
  type LinuxDeviceRecord,
  type LinuxMdmPolicy,
} from '../shared/linuxMdmShared.ts';

const DATA_DIR = path.resolve(process.cwd(), '.data');
const LINUX_POLICY_PATH = path.join(DATA_DIR, 'linux-mdm-policies.json');
const LINUX_DEVICES_PATH = path.join(DATA_DIR, 'linux-mdm-devices.json');
const LINUX_COMMANDS_PATH = path.join(DATA_DIR, 'linux-mdm-commands.json');

const policyStore = new Map<string, LinuxMdmPolicy>();
const deviceStore = new Map<string, LinuxDeviceRecord>();
const commandStore: LinuxCommand[] = [];

let loaded = false;
let cachedIconBase64: string | null = null;

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function loadOnce(): void {
  if (loaded) return;
  loaded = true;
  try {
    if (fs.existsSync(LINUX_POLICY_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(LINUX_POLICY_PATH, 'utf8')) as Record<
        string,
        LinuxMdmPolicy
      >;
      for (const [k, v] of Object.entries(parsed)) {
        if (v && typeof v.ownerId === 'string') policyStore.set(k, v);
      }
    }
  } catch {
    // Ignore corrupt store
  }
  try {
    if (fs.existsSync(LINUX_DEVICES_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(LINUX_DEVICES_PATH, 'utf8')) as Record<
        string,
        LinuxDeviceRecord
      >;
      for (const [k, v] of Object.entries(parsed)) {
        if (v && typeof v.ownerId === 'string' && typeof v.deviceId === 'string') {
          deviceStore.set(k, v);
        }
      }
    }
  } catch {
    // Ignore corrupt store
  }
  try {
    if (fs.existsSync(LINUX_COMMANDS_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(LINUX_COMMANDS_PATH, 'utf8')) as LinuxCommand[];
      if (Array.isArray(parsed)) {
        commandStore.push(...parsed.slice(-300));
      }
    }
  } catch {
    // Ignore corrupt store
  }
}

function persistPolicies(): void {
  try {
    ensureDataDir();
    const obj: Record<string, LinuxMdmPolicy> = {};
    for (const [k, v] of policyStore.entries()) obj[k] = v;
    fs.writeFileSync(LINUX_POLICY_PATH, JSON.stringify(obj, null, 2), 'utf8');
  } catch {
    // Best-effort persistence
  }
}

function persistDevices(): void {
  try {
    ensureDataDir();
    const obj: Record<string, LinuxDeviceRecord> = {};
    for (const [k, v] of deviceStore.entries()) obj[k] = v;
    fs.writeFileSync(LINUX_DEVICES_PATH, JSON.stringify(obj, null, 2), 'utf8');
  } catch {
    // Best-effort persistence
  }
}

function persistCommands(): void {
  try {
    ensureDataDir();
    fs.writeFileSync(LINUX_COMMANDS_PATH, JSON.stringify(commandStore.slice(-300), null, 2), 'utf8');
  } catch {
    // Best-effort persistence
  }
}

function getBrandIconBase64(): string {
  if (cachedIconBase64 !== null) return cachedIconBase64;
  const candidates = [
    path.resolve(process.cwd(), 'android-dpc', 'custom-icon.png'),
    path.resolve(process.cwd(), 'public', 'assets', 'aistudio', 'New_Project_ebd7d0cc.png'),
  ];
  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate)) {
        cachedIconBase64 = fs.readFileSync(candidate).toString('base64');
        return cachedIconBase64;
      }
    } catch {
      // Try next
    }
  }
  cachedIconBase64 = '';
  return '';
}

export function getLinuxMdmPolicy(ownerId: string): LinuxMdmPolicy {
  loadOnce();
  return policyStore.get(ownerId) || defaultLinuxMdmPolicy(ownerId);
}

export function saveLinuxMdmPolicy(
  ownerId: string,
  input: Record<string, unknown>
): LinuxMdmPolicy {
  loadOnce();
  const sanitized = sanitizeLinuxMdmPolicy(ownerId, input);
  policyStore.set(ownerId, sanitized);
  persistPolicies();
  return sanitized;
}

export function recordLinuxDeviceSync(
  ownerId: string,
  body: Record<string, unknown>,
  requestIp: string
): { record: LinuxDeviceRecord; policy: LinuxMdmPolicy; commands: LinuxCommand[] } {
  loadOnce();
  const record = sanitizeLinuxDeviceRecord(ownerId, body, requestIp);
  deviceStore.set(`${ownerId}::${record.deviceId}`, record);
  persistDevices();

  const policy = getLinuxMdmPolicy(ownerId);
  const now = new Date().toISOString();
  const delivered: LinuxCommand[] = [];
  for (const cmd of commandStore) {
    if (cmd.ownerId === ownerId && cmd.deviceId === record.deviceId && cmd.status === 'queued') {
      cmd.status = 'delivered';
      cmd.deliveredAtIso = now;
      delivered.push({ ...cmd });
    }
  }
  if (delivered.length > 0) persistCommands();
  return { record, policy, commands: delivered };
}

export function listLinuxDevices(ownerId: string): LinuxDeviceRecord[] {
  loadOnce();
  const rows: LinuxDeviceRecord[] = [];
  for (const rec of deviceStore.values()) {
    if (rec.ownerId === ownerId) rows.push(rec);
  }
  return rows.sort((a, b) => b.lastCheckInIso.localeCompare(a.lastCheckInIso));
}

export function deleteLinuxDevice(ownerId: string, deviceId: string): boolean {
  loadOnce();
  const cleanId = sanitizeLinuxDeviceId(deviceId);
  if (!cleanId) return false;
  const existed = deviceStore.delete(`${ownerId}::${cleanId}`);
  if (existed) persistDevices();
  return existed;
}

export function enqueueLinuxCommand(
  ownerId: string,
  deviceId: string,
  type: LinuxCommandType,
  rawPayload?: unknown
): LinuxCommand {
  loadOnce();
  const cleanDevice = sanitizeLinuxDeviceId(deviceId);
  if (!cleanDevice || cleanDevice.length < 3) {
    throw new Error('Valid deviceId is required.');
  }
  if (!ALLOWED_LINUX_COMMANDS.has(type)) {
    throw new Error('Unsupported Linux command type.');
  }
  const payload = sanitizeLinuxCommandPayload(type, rawPayload);
  const cmd: LinuxCommand = {
    id: crypto.randomUUID(),
    ownerId,
    deviceId: cleanDevice,
    type,
    ...(payload ? { payload } : {}),
    status: 'queued',
    createdAtIso: new Date().toISOString(),
  };
  commandStore.push(cmd);
  if (commandStore.length > 300) commandStore.splice(0, commandStore.length - 300);
  persistCommands();
  return cmd;
}

export function listLinuxCommands(ownerId: string): LinuxCommand[] {
  loadOnce();
  return commandStore
    .filter((c) => c.ownerId === ownerId)
    .slice(-60)
    .reverse();
}

export function ackLinuxCommand(
  ownerId: string,
  commandId: string,
  status: string,
  resultMessage: string
): boolean {
  loadOnce();
  const cmd = commandStore.find((c) => c.ownerId === ownerId && c.id === commandId);
  if (!cmd) return false;
  cmd.status = status === 'completed' ? 'completed' : 'failed';
  cmd.resultMessage = sanitizeLinuxText(resultMessage, 240);
  cmd.completedAtIso = new Date().toISOString();
  persistCommands();
  return true;
}

export function generateOwnerLinuxBinInstaller(opts: {
  ownerId: string;
  serverOrigin: string;
  checkinToken: string;
}): string {
  const policy = getLinuxMdmPolicy(opts.ownerId);
  return buildLinuxBinInstaller({
    serverOrigin: opts.serverOrigin,
    checkinToken: opts.checkinToken,
    orgName: policy.orgName,
    pollIntervalMinutes: policy.pollIntervalMinutes,
    requiredAdminUsername: policy.requiredAdminUsername,
    requiredAdminDisplayName: policy.requiredAdminDisplayName,
    restrictToAdminAccount: policy.restrictToAdminAccount,
    preventNonAdminStop: policy.preventNonAdminStop,
    iconPngBase64: getBrandIconBase64(),
  });
}

// ============================================================================
// Linux / KDE Remote Control Relay (In-Memory Ephemeral Store)
// ============================================================================

import {
  sanitizeLinuxRemoteAction,
  sanitizeLinuxRemoteFrame,
  type LinuxRemoteAction,
  type LinuxRemoteFrame,
} from '../shared/linuxMdmShared.ts';

const linuxRemoteFrames = new Map<string, LinuxRemoteFrame>();
const linuxRemoteActions = new Map<string, LinuxRemoteAction[]>();

function linuxRemoteKey(ownerId: string, deviceId: string): string {
  return `${ownerId}::${deviceId}`;
}

export function storeLinuxRemoteFrameAndPopActions(
  ownerId: string,
  body: Record<string, unknown>
): LinuxRemoteAction[] {
  const { deviceId, frame } = sanitizeLinuxRemoteFrame(body);
  const key = linuxRemoteKey(ownerId, deviceId);
  linuxRemoteFrames.set(key, frame);
  const pending = linuxRemoteActions.get(key) || [];
  if (pending.length > 0) linuxRemoteActions.delete(key);
  return pending.slice(0, 20);
}

export function getActiveLinuxRemoteFrame(
  ownerId: string,
  deviceId: string
): LinuxRemoteFrame | null {
  const cleanId = sanitizeLinuxDeviceId(deviceId);
  if (!cleanId) return null;
  const frame = linuxRemoteFrames.get(linuxRemoteKey(ownerId, cleanId));
  if (!frame || Date.now() - frame.updatedAtMs > 15_000) return null;
  return frame;
}

export function enqueueLinuxRemoteAction(
  ownerId: string,
  deviceId: string,
  body: Record<string, unknown>
): number {
  const cleanId = sanitizeLinuxDeviceId(deviceId);
  if (!cleanId) throw new Error('Valid deviceId is required.');
  const action = sanitizeLinuxRemoteAction(body);
  const key = linuxRemoteKey(ownerId, cleanId);
  const existing = linuxRemoteActions.get(key) || [];
  existing.push(action);
  linuxRemoteActions.set(key, existing.slice(-20));
  if (action.type === 'stop') {
    linuxRemoteFrames.delete(key);
  }
  return existing.length;
}

// ============================================================================
// Linux Wayland WebRTC Signaling Relay (In-Memory Ephemeral Queue)
// ============================================================================

import {
  sanitizeLinuxWebRtcSignalBatch,
  type LinuxWebRtcSignal,
} from '../shared/linuxMdmShared.ts';

const linuxWebRtcQueues = new Map<string, LinuxWebRtcSignal[]>();

function webrtcQueueKey(ownerId: string, deviceId: string, target: 'admin' | 'agent'): string {
  return `${ownerId}::${deviceId}::${target}`;
}

export function clearLinuxWebRtcQueues(ownerId: string, deviceId: string): void {
  const cleanId = sanitizeLinuxDeviceId(deviceId);
  if (!cleanId) return;
  linuxWebRtcQueues.delete(webrtcQueueKey(ownerId, cleanId, 'admin'));
  linuxWebRtcQueues.delete(webrtcQueueKey(ownerId, cleanId, 'agent'));
}

export function pushLinuxWebRtcSignal(
  ownerId: string,
  from: 'admin' | 'agent',
  body: Record<string, unknown>
): LinuxWebRtcSignal {
  const { deviceId, signals } = sanitizeLinuxWebRtcSignalBatch(body, from);
  const target: 'admin' | 'agent' = from === 'admin' ? 'agent' : 'admin';
  const key = webrtcQueueKey(ownerId, deviceId, target);
  const cutoff = Date.now() - 90_000;
  const queue = (linuxWebRtcQueues.get(key) || []).filter((s) => s.ts >= cutoff);
  queue.push(...signals);
  linuxWebRtcQueues.set(key, queue.slice(-160));
  if (signals.some((s) => s.kind === 'bye')) {
    linuxWebRtcQueues.delete(webrtcQueueKey(ownerId, deviceId, from));
  }
  return signals[signals.length - 1];
}

export function popLinuxWebRtcSignals(
  ownerId: string,
  deviceId: string,
  role: 'admin' | 'agent'
): LinuxWebRtcSignal[] {
  const cleanId = sanitizeLinuxDeviceId(deviceId);
  if (!cleanId) return [];
  const key = webrtcQueueKey(ownerId, cleanId, role);
  const cutoff = Date.now() - 90_000;
  const queue = (linuxWebRtcQueues.get(key) || []).filter((s) => s.ts >= cutoff);
  if (queue.length > 0) linuxWebRtcQueues.delete(key);
  return queue;
}



