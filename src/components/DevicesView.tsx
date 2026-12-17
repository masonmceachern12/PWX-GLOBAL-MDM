import React, { useMemo, useState } from 'react';
import {
  Laptop,
  Smartphone,
  TabletSmartphone,
  Monitor,
  Search,
  Plus,
  ChevronRight,
  Database,
} from 'lucide-react';
import type { ComplianceStatus, DevicePlatform, ManagedDevice } from '../types/mdm';
import { formatTimestamp } from '../services/mdmService';
import { DeviceStatusText } from './DeviceStatusText';

interface DevicesViewProps {
  devices: ManagedDevice[];
  loading: boolean;
  hasSeededBefore: boolean;
  seeding: boolean;
  onSeedSampleFleet: () => Promise<void>;
  onSelectDevice: (device: ManagedDevice) => void;
  onOpenEnrollModal: () => void;
  onOpenEnrollment?: () => void;
}

const PLATFORM_FILTERS: Array<'All' | DevicePlatform> = [
  'All',
  'macOS',
  'iOS',
  'Android',
  'Windows',
];

const STATUS_FILTERS: Array<'All' | ComplianceStatus> = [
  'All',
  'Compliant',
  'Outdated OS',
  'Non-Compliant',
  'Locked',
];

function PlatformIcon({ platform }: { platform: DevicePlatform }) {
  switch (platform) {
    case 'macOS':
      return <Laptop className="w-4 h-4 text-slate-500 shrink-0" />;
    case 'iOS':
      return <Smartphone className="w-4 h-4 text-slate-500 shrink-0" />;
    case 'Android':
      return <TabletSmartphone className="w-4 h-4 text-slate-500 shrink-0" />;
    case 'Windows':
      return <Monitor className="w-4 h-4 text-slate-500 shrink-0" />;
  }
}

export function DevicesView({
  devices,
  loading,
  hasSeededBefore,
  seeding,
  onSeedSampleFleet,
  onSelectDevice,
  onOpenEnrollModal,
  onOpenEnrollment,
}: DevicesViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [platformFilter, setPlatformFilter] = useState<'All' | DevicePlatform>('All');
  const [statusFilter, setStatusFilter] = useState<'All' | ComplianceStatus>('All');

  const stats = useMemo(() => {
    const total = devices.length;
    const compliant = devices.filter((d) => d.complianceStatus === 'Compliant').length;
    const encrypted = devices.filter((d) => d.diskEncrypted).length;
    const attention = devices.filter(
      (d) => d.complianceStatus === 'Non-Compliant' || d.complianceStatus === 'Outdated OS' || d.complianceStatus === 'Locked'
    ).length;
    const complianceRate = total > 0 ? Math.round((compliant / total) * 100) : 0;
    return { total, compliant, encrypted, attention, complianceRate };
  }, [devices]);

  const filteredDevices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return devices.filter((device) => {
      if (platformFilter !== 'All' && device.platform !== platformFilter) return false;
      if (statusFilter !== 'All' && device.complianceStatus !== statusFilter) return false;
      if (!q) return true;
      return (
        device.name.toLowerCase().includes(q) ||
        device.serialNumber.toLowerCase().includes(q) ||
        device.assigneeName.toLowerCase().includes(q) ||
        device.assigneeEmail.toLowerCase().includes(q) ||
        device.department.toLowerCase().includes(q) ||
        device.model.toLowerCase().includes(q)
      );
    });
  }, [devices, searchQuery, platformFilter, statusFilter]);

  return (
    <div className="space-y-6">
      {/* Page Header & Summary Strip */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Endpoint Inventory
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Monitor device encryption, OS patch baselines, and dispatch remote MDM actions.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {onOpenEnrollment && (
            <button
              type="button"
              onClick={onOpenEnrollment}
              className="px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
            >
              Enrollment Tokens
            </button>
          )}
          {!hasSeededBefore && devices.length === 0 && !loading && (
            <button
              type="button"
              onClick={onSeedSampleFleet}
              disabled={seeding}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
            >
              <Database className="w-3.5 h-3.5" />
              <span>{seeding ? 'Loading Sample Fleet...' : 'Load Sample Fleet'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Single-Elevation 4-Column Metric Strip */}
      <div className="bg-white border border-slate-200 rounded-xl grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Enrolled Endpoints</p>
          <p className="text-2xl font-bold text-slate-900 mt-1.5 tabular-nums">
            {stats.total}
          </p>
          <p className="text-xs text-slate-500 mt-1">Active across 4 OS platforms</p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Fleet Compliance Rate</p>
          <p className="text-2xl font-bold text-slate-900 mt-1.5 tabular-nums">
            {stats.complianceRate}%
          </p>
          <p className="text-xs text-slate-500 mt-1 tabular-nums">
            {stats.compliant} of {stats.total} compliant
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Hardware Encrypted</p>
          <p className="text-2xl font-bold text-slate-900 mt-1.5 tabular-nums">
            {stats.encrypted}
          </p>
          <p className="text-xs text-slate-500 mt-1">FileVault · BitLocker · AES-256</p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Requires Attention</p>
          <p className={`text-2xl font-bold mt-1.5 tabular-nums ${stats.attention > 0 ? 'text-amber-700' : 'text-slate-900'}`}>
            {stats.attention}
          </p>
          <p className="text-xs text-slate-500 mt-1">Outdated, locked, or non-compliant</p>
        </div>
      </div>

      {/* Filter & Search Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search hostname, serial, assignee, or model..."
            aria-label="Search devices"
            className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-green-800/20 focus:border-green-800"
          />
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex items-center p-1 bg-slate-100 rounded-lg" role="group" aria-label="Platform filter">
            {PLATFORM_FILTERS.map((platform) => (
              <button
                key={platform}
                type="button"
                onClick={() => setPlatformFilter(platform)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  platformFilter === platform
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {platform}
              </button>
            ))}
          </div>

          <div className="inline-flex items-center p-1 bg-slate-100 rounded-lg" role="group" aria-label="Compliance filter">
            {STATUS_FILTERS.map((status) => (
              <button
                key={status}
                type="button"
                onClick={() => setStatusFilter(status)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  statusFilter === status
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {status}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* High-Density Device Data Grid */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? (
          <div className="divide-y divide-slate-100">
            {[1, 2, 3, 4, 5].map((idx) => (
              <div key={idx} className="h-12 px-5 flex items-center gap-6 animate-pulse">
                <div className="h-3.5 w-32 bg-slate-200 rounded" />
                <div className="h-3.5 w-40 bg-slate-100 rounded" />
                <div className="h-3.5 w-24 bg-slate-100 rounded" />
                <div className="h-3.5 w-28 bg-slate-100 rounded ml-auto" />
              </div>
            ))}
          </div>
        ) : filteredDevices.length === 0 ? (
          <div className="py-16 px-6 text-center space-y-4">
            <p className="text-sm font-semibold text-slate-900">
              {devices.length === 0
                ? 'No endpoints enrolled yet'
                : 'No devices match your current filters'}
            </p>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              {devices.length === 0
                ? 'Enroll your first corporate or BYOD device manually, or load a sample multi-OS fleet to explore remote commands and compliance evaluation.'
                : 'Try clearing the search term or switching platform and compliance filters.'}
            </p>
            <div className="flex items-center justify-center gap-3 pt-1">
              <button
                type="button"
                onClick={onOpenEnrollModal}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-green-800 rounded-lg hover:bg-green-900 transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Enroll First Device</span>
              </button>
              {!hasSeededBefore && devices.length === 0 && (
                <button
                  type="button"
                  onClick={onSeedSampleFleet}
                  disabled={seeding}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
                >
                  <Database className="w-3.5 h-3.5" />
                  <span>{seeding ? 'Loading...' : 'Load Sample Fleet'}</span>
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-500">
                  <th className="py-2.5 px-4 whitespace-nowrap">Endpoint</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Assignee &amp; Scope</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Platform &amp; OS</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Serial Number</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Posture</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Status</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">Last Check-In</th>
                  <th className="py-2.5 px-3 w-8" aria-label="Inspect" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredDevices.map((device) => (
                  <tr
                    key={device.id}
                    onClick={() => onSelectDevice(device)}
                    className="h-11 hover:bg-slate-50/90 cursor-pointer transition-colors"
                  >
                    <td className="py-2.5 px-4">
                      <div className="flex items-center gap-2.5">
                        <PlatformIcon platform={device.platform} />
                        <div>
                          <div className="font-semibold text-slate-900 leading-tight">
                            {device.name}
                          </div>
                          <div className="text-xs text-slate-500 leading-tight mt-0.5">
                            {device.model}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="py-2.5 px-4">
                      <div className="text-slate-900 font-medium leading-tight">
                        {device.assigneeName}
                      </div>
                      <div className="text-xs text-slate-500 leading-tight mt-0.5">
                        {device.ownership} · {device.department}
                      </div>
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      <span className="text-slate-900 font-medium">{device.platform}</span>
                      <span className="text-slate-400 mx-1.5" aria-hidden="true">/</span>
                      <span className="font-mono text-xs text-slate-600 tabular-nums">
                        {device.osVersion}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                      {device.serialNumber}
                    </td>
                    <td className="py-2.5 px-4 text-xs text-slate-600 whitespace-nowrap">
                      <span>{device.diskEncrypted ? 'Encrypted' : 'Unencrypted'}</span>
                      <span className="text-slate-300 mx-1.5" aria-hidden="true">·</span>
                      <span>{device.passcodeCompliant ? 'Passcode OK' : 'No Passcode'}</span>
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      <DeviceStatusText status={device.complianceStatus} />
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono text-xs text-slate-500 tabular-nums whitespace-nowrap">
                      {formatTimestamp(device.lastCheckIn)}
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <ChevronRight className="w-4 h-4 text-slate-400 inline-block" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
