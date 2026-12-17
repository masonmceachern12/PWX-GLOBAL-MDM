import React, { useState } from 'react';
import { X } from 'lucide-react';
import {
  MDM_LIMITS,
  type DeviceOwnership,
  type DevicePlatform,
} from '../types/mdm';
import { enrollDevice } from '../services/mdmService';

interface EnrollDeviceModalProps {
  open: boolean;
  ownerId: string;
  actorEmail: string;
  onClose: () => void;
}

const PLATFORM_DEFAULTS: Record<
  DevicePlatform,
  { model: string; osVersion: string; osBuild: string }
> = {
  macOS: { model: 'MacBook Pro 14" (M4)', osVersion: '15.4.1', osBuild: '24E263' },
  iOS: { model: 'iPhone 16 Pro', osVersion: '18.4.1', osBuild: '22E252' },
  Android: { model: 'Pixel 9 Pro', osVersion: '15.0', osBuild: 'AP4A.250205' },
  Windows: { model: 'ThinkPad X1 Carbon', osVersion: '11 24H2', osBuild: '26100.3476' },
};

export function EnrollDeviceModal({
  open,
  ownerId,
  actorEmail,
  onClose,
}: EnrollDeviceModalProps) {
  const [platform, setPlatform] = useState<DevicePlatform>('macOS');
  const [name, setName] = useState('');
  const [model, setModel] = useState(PLATFORM_DEFAULTS.macOS.model);
  const [osVersion, setOsVersion] = useState(PLATFORM_DEFAULTS.macOS.osVersion);
  const [osBuild, setOsBuild] = useState(PLATFORM_DEFAULTS.macOS.osBuild);
  const [serialNumber, setSerialNumber] = useState('');
  const [assigneeName, setAssigneeName] = useState('');
  const [assigneeEmail, setAssigneeEmail] = useState('');
  const [department, setDepartment] = useState('Engineering');
  const [ownership, setOwnership] = useState<DeviceOwnership>('Corporate');
  const [diskEncrypted, setDiskEncrypted] = useState(true);
  const [passcodeCompliant, setPasscodeCompliant] = useState(true);
  const [activationLockEnabled, setActivationLockEnabled] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handlePlatformChange = (next: DevicePlatform) => {
    setPlatform(next);
    setModel(PLATFORM_DEFAULTS[next].model);
    setOsVersion(PLATFORM_DEFAULTS[next].osVersion);
    setOsBuild(PLATFORM_DEFAULTS[next].osBuild);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await enrollDevice(ownerId, actorEmail, {
        name,
        model,
        platform,
        osVersion,
        osBuild,
        serialNumber,
        assigneeName,
        assigneeEmail,
        department,
        ownership,
        diskEncrypted,
        passcodeCompliant,
        activationLockEnabled,
      });
      setName('');
      setSerialNumber('');
      setAssigneeName('');
      setAssigneeEmail('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to enroll device.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40" role="dialog" aria-modal="true" aria-label="Enroll new endpoint">
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-slate-900">Enroll New Endpoint</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Register a corporate or BYOD device into PWX Global management.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {error && (
            <div className="p-3 text-xs font-medium text-red-800 bg-red-50 border border-red-200 rounded-lg" role="alert">
              {error}
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Platform</label>
              <select
                value={platform}
                onChange={(e) => handlePlatformChange(e.target.value as DevicePlatform)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              >
                <option value="macOS">macOS</option>
                <option value="iOS">iOS</option>
                <option value="Android">Android</option>
                <option value="Windows">Windows</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Ownership</label>
              <select
                value={ownership}
                onChange={(e) => setOwnership(e.target.value as DeviceOwnership)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              >
                <option value="Corporate">Corporate</option>
                <option value="BYOD">BYOD</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Device Hostname
              </label>
              <input
                type="text"
                required
                maxLength={MDM_LIMITS.deviceNameMax}
                placeholder="ENG-MBP-109"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Serial Number
              </label>
              <input
                type="text"
                required
                minLength={MDM_LIMITS.serialMin}
                maxLength={MDM_LIMITS.serialMax}
                placeholder="C02YM9Q1MD6R"
                value={serialNumber}
                onChange={(e) => setSerialNumber(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg uppercase"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Hardware Model</label>
              <input
                type="text"
                required
                maxLength={MDM_LIMITS.modelMax}
                value={model}
                onChange={(e) => setModel(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">OS Version</label>
              <input
                type="text"
                required
                maxLength={MDM_LIMITS.osVersionMax}
                value={osVersion}
                onChange={(e) => setOsVersion(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Assignee Name</label>
              <input
                type="text"
                required
                maxLength={MDM_LIMITS.assigneeNameMax}
                placeholder="Jordan Taylor"
                value={assigneeName}
                onChange={(e) => setAssigneeName(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Assignee Email</label>
              <input
                type="email"
                required
                maxLength={MDM_LIMITS.emailMax}
                placeholder="jordan@company.com"
                value={assigneeEmail}
                onChange={(e) => setAssigneeEmail(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Department</label>
            <input
              type="text"
              required
              maxLength={MDM_LIMITS.departmentMax}
              value={department}
              onChange={(e) => setDepartment(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
            />
          </div>

          <div className="flex flex-wrap items-center gap-5 pt-1">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700">
              <input
                type="checkbox"
                checked={diskEncrypted}
                onChange={(e) => setDiskEncrypted(e.target.checked)}
                className="rounded border-slate-300 text-blue-700"
              />
              <span>Disk Encryption Verified</span>
            </label>
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700">
              <input
                type="checkbox"
                checked={passcodeCompliant}
                onChange={(e) => setPasscodeCompliant(e.target.checked)}
                className="rounded border-slate-300 text-blue-700"
              />
              <span>Passcode Enforced</span>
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

          <div className="pt-2 flex items-center justify-end gap-3 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 text-xs font-semibold text-white bg-green-800 rounded-lg hover:bg-green-900 disabled:opacity-60"
            >
              {submitting ? 'Enrolling...' : 'Enroll Endpoint'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
