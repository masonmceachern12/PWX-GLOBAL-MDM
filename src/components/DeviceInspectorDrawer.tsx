import React, { useEffect, useState } from 'react';
import {
  X,
  RefreshCw,
  Lock,
  Unlock,
  MapPinOff,
  ArrowUpCircle,
  Eraser,
  Trash2,
  Save,
  ShieldCheck,
} from 'lucide-react';
import type {
  AuditCommand,
  DeviceOwnership,
  ManagedDevice,
} from '../types/mdm';
import { MDM_LIMITS } from '../types/mdm';
import {
  formatTimestamp,
  retireDevice,
  runDeviceCommand,
  updateDeviceMetadata,
} from '../services/mdmService';
import { DeviceStatusText } from './DeviceStatusText';

interface DeviceInspectorDrawerProps {
  device: ManagedDevice | null;
  ownerId: string;
  actorEmail: string;
  deviceCommands: AuditCommand[];
  onClose: () => void;
}

export function DeviceInspectorDrawer({
  device,
  ownerId,
  actorEmail,
  deviceCommands,
  onClose,
}: DeviceInspectorDrawerProps) {
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [confirmWipe, setConfirmWipe] = useState(false);
  const [confirmRetire, setConfirmRetire] = useState(false);

  const [editMode, setEditMode] = useState(false);
  const [name, setName] = useState('');
  const [assigneeName, setAssigneeName] = useState('');
  const [assigneeEmail, setAssigneeEmail] = useState('');
  const [department, setDepartment] = useState('');
  const [ownership, setOwnership] = useState<DeviceOwnership>('Corporate');
  const [diskEncrypted, setDiskEncrypted] = useState(true);
  const [passcodeCompliant, setPasscodeCompliant] = useState(true);
  const [activationLockEnabled, setActivationLockEnabled] = useState(true);

  useEffect(() => {
    if (!device) return;
    setName(device.name);
    setAssigneeName(device.assigneeName);
    setAssigneeEmail(device.assigneeEmail);
    setDepartment(device.department);
    setOwnership(device.ownership);
    setDiskEncrypted(device.diskEncrypted);
    setPasscodeCompliant(device.passcodeCompliant);
    setActivationLockEnabled(device.activationLockEnabled);
    setEditMode(false);
    setConfirmWipe(false);
    setConfirmRetire(false);
    setFeedback(null);
  }, [device?.id]);

  if (!device) return null;

  const isWiped = device.complianceStatus === 'Wiped';

  const handleCommand = async (
    action: 'Sync' | 'Lock' | 'Unlock' | 'Lost Mode' | 'Clear Lost Mode' | 'OS Update' | 'Remote Wipe'
  ) => {
    setBusyAction(action);
    setFeedback(null);
    try {
      await runDeviceCommand(ownerId, actorEmail, device, action);
      setConfirmWipe(false);
      setFeedback({ type: 'ok', text: `${action} command completed.` });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : `Failed to dispatch ${action}.`,
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveMetadata = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyAction('Save');
    setFeedback(null);
    try {
      await updateDeviceMetadata(ownerId, actorEmail, device, {
        name,
        assigneeName,
        assigneeEmail,
        department,
        ownership,
        diskEncrypted,
        passcodeCompliant,
        activationLockEnabled,
      });
      setEditMode(false);
      setFeedback({ type: 'ok', text: 'Endpoint metadata and security posture saved.' });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to save device changes.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleRetire = async () => {
    setBusyAction('Retire');
    setFeedback(null);
    try {
      await retireDevice(ownerId, actorEmail, device);
      onClose();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to retire endpoint.',
      });
      setBusyAction(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/35" role="dialog" aria-modal="true" aria-label={`Inspect ${device.name}`}>
      <div className="w-full max-w-xl bg-white h-full border-l border-slate-200 flex flex-col overflow-hidden">
        {/* Drawer Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-3">
              <h2 className="text-lg font-bold text-slate-900 truncate">{device.name}</h2>
              <DeviceStatusText status={device.complianceStatus} />
            </div>
            <p className="text-xs text-slate-500 mt-0.5 truncate">
              {device.model} · <span className="font-mono">{device.serialNumber}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close inspector"
            className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Inspector Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
          {feedback && (
            <div
              className={`px-3.5 py-2.5 rounded-lg border text-xs font-medium ${
                feedback.type === 'ok'
                  ? 'bg-green-50 border-green-200 text-green-800'
                  : 'bg-red-50 border-red-200 text-red-800'
              }`}
              role="status"
            >
              {feedback.text}
            </div>
          )}

          {/* Remote MDM Commands */}
          <section className="space-y-3">
            <h3 className="text-xs font-semibold text-slate-500">Remote MDM Commands</h3>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              <button
                type="button"
                disabled={Boolean(busyAction) || isWiped}
                onClick={() => handleCommand('Sync')}
                className="inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${busyAction === 'Sync' ? 'animate-spin' : ''}`} />
                <span>Sync Now</span>
              </button>

              {device.lockState === 'Unlocked' ? (
                <button
                  type="button"
                  disabled={Boolean(busyAction) || isWiped}
                  onClick={() => handleCommand('Lock')}
                  className="inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap"
                >
                  <Lock className="w-3.5 h-3.5" />
                  <span>Lock Device</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={Boolean(busyAction) || isWiped}
                  onClick={() => handleCommand(device.lockState === 'Lost Mode' ? 'Clear Lost Mode' : 'Unlock')}
                  className="inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold text-green-800 bg-green-50 border border-green-200 rounded-lg hover:bg-green-100 disabled:opacity-50 transition-colors whitespace-nowrap"
                >
                  <Unlock className="w-3.5 h-3.5" />
                  <span>{device.lockState === 'Lost Mode' ? 'Clear Lost Mode' : 'Unlock Device'}</span>
                </button>
              )}

              {device.lockState !== 'Lost Mode' && (
                <button
                  type="button"
                  disabled={Boolean(busyAction) || isWiped}
                  onClick={() => handleCommand('Lost Mode')}
                  className="inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg hover:bg-amber-100 disabled:opacity-50 transition-colors whitespace-nowrap"
                >
                  <MapPinOff className="w-3.5 h-3.5" />
                  <span>Lost Mode</span>
                </button>
              )}

              <button
                type="button"
                disabled={Boolean(busyAction) || isWiped}
                onClick={() => handleCommand('OS Update')}
                className="inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                <ArrowUpCircle className="w-3.5 h-3.5" />
                <span>Push OS Update</span>
              </button>

              <button
                type="button"
                disabled={Boolean(busyAction) || isWiped}
                onClick={() => {
                  setConfirmWipe((v) => !v);
                  setConfirmRetire(false);
                }}
                className="inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold text-red-700 bg-white border border-red-200 rounded-lg hover:bg-red-50 disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                <Eraser className="w-3.5 h-3.5" />
                <span>Remote Wipe</span>
              </button>

              <button
                type="button"
                disabled={Boolean(busyAction)}
                onClick={() => {
                  setConfirmRetire((v) => !v);
                  setConfirmWipe(false);
                }}
                className="inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold text-slate-600 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Retire Device</span>
              </button>
            </div>

            {confirmWipe && (
              <div className="p-3.5 bg-red-50 border border-red-200 rounded-lg space-y-2.5">
                <p className="text-xs font-semibold text-red-900">
                  Confirm cryptographic remote wipe for {device.name}?
                </p>
                <p className="text-xs text-red-700">
                  This marks the endpoint as Wiped and locks all non-admin recovery mutations.
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={Boolean(busyAction)}
                    onClick={() => handleCommand('Remote Wipe')}
                    className="px-3 py-1.5 text-xs font-semibold text-white bg-red-700 rounded-md hover:bg-red-800 transition-colors"
                  >
                    {busyAction === 'Remote Wipe' ? 'Wiping...' : 'Confirm Remote Wipe'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmWipe(false)}
                    className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {confirmRetire && (
              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg space-y-2.5">
                <p className="text-xs font-semibold text-slate-900">
                  Retire and unenroll {device.name} from fleet inventory?
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={Boolean(busyAction)}
                    onClick={handleRetire}
                    className="px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800 transition-colors"
                  >
                    {busyAction === 'Retire' ? 'Retiring...' : 'Confirm Retire'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmRetire(false)}
                    className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </section>

          <hr className="border-slate-200" />

          {/* Hardware & Security Telemetry */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-slate-500">
                Hardware &amp; Security Posture
              </h3>
              {!isWiped && (
                <button
                  type="button"
                  onClick={() => setEditMode((v) => !v)}
                  className="text-xs font-semibold text-green-800 hover:text-green-900"
                >
                  {editMode ? 'Cancel Edit' : 'Edit Assignment & Posture'}
                </button>
              )}
            </div>

            {editMode ? (
              <form onSubmit={handleSaveMetadata} className="space-y-3.5 bg-slate-50 p-4 rounded-xl border border-slate-200">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Hostname</label>
                    <input
                      type="text"
                      required
                      maxLength={MDM_LIMITS.deviceNameMax}
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      className="w-full px-3 py-1.5 text-sm bg-white border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Department</label>
                    <input
                      type="text"
                      required
                      maxLength={MDM_LIMITS.departmentMax}
                      value={department}
                      onChange={(e) => setDepartment(e.target.value)}
                      className="w-full px-3 py-1.5 text-sm bg-white border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Assignee Name</label>
                    <input
                      type="text"
                      required
                      maxLength={MDM_LIMITS.assigneeNameMax}
                      value={assigneeName}
                      onChange={(e) => setAssigneeName(e.target.value)}
                      className="w-full px-3 py-1.5 text-sm bg-white border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Assignee Email</label>
                    <input
                      type="email"
                      required
                      maxLength={MDM_LIMITS.emailMax}
                      value={assigneeEmail}
                      onChange={(e) => setAssigneeEmail(e.target.value)}
                      className="w-full px-3 py-1.5 text-sm bg-white border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-4 pt-1">
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700">
                    <input
                      type="checkbox"
                      checked={diskEncrypted}
                      onChange={(e) => setDiskEncrypted(e.target.checked)}
                      className="rounded border-slate-300 text-blue-700"
                    />
                    <span>Disk Encrypted</span>
                  </label>
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700">
                    <input
                      type="checkbox"
                      checked={passcodeCompliant}
                      onChange={(e) => setPasscodeCompliant(e.target.checked)}
                      className="rounded border-slate-300 text-blue-700"
                    />
                    <span>Passcode Compliant</span>
                  </label>
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700">
                    <input
                      type="checkbox"
                      checked={activationLockEnabled}
                      onChange={(e) => setActivationLockEnabled(e.target.checked)}
                      className="rounded border-slate-300 text-blue-700"
                    />
                    <span>Activation Lock</span>
                  </label>
                </div>

                <div className="flex items-center justify-between pt-2">
                  <select
                    value={ownership}
                    onChange={(e) => setOwnership(e.target.value as DeviceOwnership)}
                    className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 rounded-lg"
                  >
                    <option value="Corporate">Corporate Owned</option>
                    <option value="BYOD">BYOD</option>
                  </select>
                  <button
                    type="submit"
                    disabled={busyAction === 'Save'}
                    className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-white bg-green-800 rounded-lg hover:bg-green-900 disabled:opacity-60"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{busyAction === 'Save' ? 'Saving...' : 'Save Changes'}</span>
                  </button>
                </div>
              </form>
            ) : (
              <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm">
                <div>
                  <dt className="text-xs text-slate-500">Assignee</dt>
                  <dd className="font-medium text-slate-900 mt-0.5">{device.assigneeName}</dd>
                  <dd className="text-xs text-slate-500">{device.assigneeEmail}</dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Department &amp; Ownership</dt>
                  <dd className="font-medium text-slate-900 mt-0.5">
                    {device.department} · {device.ownership}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Operating System</dt>
                  <dd className="font-medium text-slate-900 mt-0.5">
                    {device.platform} {device.osVersion}{' '}
                    <span className="font-mono text-xs text-slate-500">({device.osBuild})</span>
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Lock State</dt>
                  <dd className="font-medium text-slate-900 mt-0.5">{device.lockState}</dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Disk Encryption</dt>
                  <dd className="font-medium text-slate-900 mt-0.5 flex items-center gap-1.5">
                    <ShieldCheck className={`w-3.5 h-3.5 ${device.diskEncrypted ? 'text-green-700' : 'text-red-700'}`} />
                    <span>{device.diskEncrypted ? 'Verified Active' : 'Disabled'}</span>
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Passcode &amp; Activation Lock</dt>
                  <dd className="font-medium text-slate-900 mt-0.5">
                    {device.passcodeCompliant ? 'Passcode Enforced' : 'Non-Compliant'} ·{' '}
                    {device.activationLockEnabled ? 'Lock On' : 'Lock Off'}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Storage &amp; Battery</dt>
                  <dd className="font-mono text-xs text-slate-700 tabular-nums mt-0.5">
                    {device.storageUsedPct}% used · {device.batteryPct}% charge
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">IP Address &amp; Check-In</dt>
                  <dd className="font-mono text-xs text-slate-700 tabular-nums mt-0.5">
                    {device.ipAddress} · {formatTimestamp(device.lastCheckIn)}
                  </dd>
                </div>
              </dl>
            )}
          </section>

          <hr className="border-slate-200" />

          {/* Device Command History */}
          <section className="space-y-3">
            <h3 className="text-xs font-semibold text-slate-500">Endpoint Command Log</h3>
            {deviceCommands.length === 0 ? (
              <p className="text-xs text-slate-500">No commands recorded for this endpoint yet.</p>
            ) : (
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                {deviceCommands.slice(0, 12).map((cmd) => (
                  <div key={cmd.id} className="px-3.5 py-2.5 flex items-start justify-between gap-4">
                    <div>
                      <p className="text-xs font-semibold text-slate-900">{cmd.action}</p>
                      <p className="text-xs text-slate-500 mt-0.5">{cmd.notes}</p>
                    </div>
                    <span className="font-mono text-xs text-slate-400 tabular-nums shrink-0">
                      {formatTimestamp(cmd.createdAt)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
