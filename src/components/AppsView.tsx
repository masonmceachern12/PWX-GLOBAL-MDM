import React, { useState } from 'react';
import { Plus, Send, Trash2, X } from 'lucide-react';
import {
  MDM_LIMITS,
  type AppAssignment,
  type DevicePlatform,
  type ManagedApp,
  type ManagedDevice,
} from '../types/mdm';
import {
  createManagedApp,
  deleteManagedApp,
  pushManagedAppToFleet,
} from '../services/mdmService';

interface AppsViewProps {
  apps: ManagedApp[];
  devices: ManagedDevice[];
  ownerId: string;
  actorEmail: string;
}

export function AppsView({ apps, devices, ownerId, actorEmail }: AppsViewProps) {
  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState('');
  const [bundleId, setBundleId] = useState('');
  const [version, setVersion] = useState('1.0.0');
  const [platform, setPlatform] = useState<DevicePlatform>('macOS');
  const [assignment, setAssignment] = useState<AppAssignment>('Required');
  const [totalLicenses, setTotalLicenses] = useState(50);
  const [autoUpdate, setAutoUpdate] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [pushingId, setPushingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await createManagedApp(ownerId, actorEmail, {
        name,
        bundleId,
        version,
        platform,
        assignment,
        totalLicenses,
        autoUpdate,
      });
      setName('');
      setBundleId('');
      setShowCreate(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to add managed application.');
    } finally {
      setSubmitting(false);
    }
  };

  const handlePush = async (app: ManagedApp) => {
    setPushingId(app.id);
    try {
      const matchingCount = devices.filter(
        (d) => d.platform === app.platform && d.complianceStatus !== 'Wiped'
      ).length;
      await pushManagedAppToFleet(ownerId, actorEmail, app, Math.max(1, matchingCount));
    } finally {
      setPushingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Managed Applications
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Distribute VPP and enterprise packages, track seat licenses, and push updates to target platforms.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowCreate(true)}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-green-800 rounded-lg hover:bg-green-900 transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Add Application</span>
        </button>
      </div>

      {showCreate && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">Register Enterprise Application</h2>
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          {error && (
            <p className="text-xs font-medium text-red-700" role="alert">
              {error}
            </p>
          )}
          <form onSubmit={handleCreate} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">App Name</label>
                <input
                  type="text"
                  required
                  maxLength={MDM_LIMITS.appNameMax}
                  placeholder="1Password Enterprise"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Bundle / Package ID</label>
                <input
                  type="text"
                  required
                  minLength={MDM_LIMITS.bundleIdMin}
                  maxLength={MDM_LIMITS.bundleIdMax}
                  placeholder="com.1password.1password"
                  value={bundleId}
                  onChange={(e) => setBundleId(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Version</label>
                <input
                  type="text"
                  required
                  maxLength={MDM_LIMITS.appVersionMax}
                  value={version}
                  onChange={(e) => setVersion(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Platform</label>
                <select
                  value={platform}
                  onChange={(e) => setPlatform(e.target.value as DevicePlatform)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                >
                  <option value="macOS">macOS</option>
                  <option value="iOS">iOS</option>
                  <option value="Android">Android</option>
                  <option value="Windows">Windows</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Assignment</label>
                <select
                  value={assignment}
                  onChange={(e) => setAssignment(e.target.value as AppAssignment)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                >
                  <option value="Required">Required (Auto-Install)</option>
                  <option value="Available">Available (Self-Service)</option>
                  <option value="Blocked">Blocked</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">VPP Licenses</label>
                <input
                  type="number"
                  min={1}
                  max={100000}
                  value={totalLicenses}
                  onChange={(e) => setTotalLicenses(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg"
                />
              </div>
              <label className="inline-flex items-center gap-2 py-2 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={autoUpdate}
                  onChange={(e) => setAutoUpdate(e.target.checked)}
                  className="rounded border-slate-300 text-blue-700"
                />
                <span>Auto-Update Enabled</span>
              </label>
            </div>

            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 text-xs font-semibold text-white bg-green-800 rounded-lg hover:bg-green-900 disabled:opacity-60"
              >
                {submitting ? 'Adding...' : 'Save Application'}
              </button>
            </div>
          </form>
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {apps.length === 0 ? (
          <div className="py-16 px-6 text-center space-y-3">
            <p className="text-sm font-semibold text-slate-900">No managed applications registered</p>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Add enterprise packages to deploy security agents, identity tools, and productivity software across your fleet.
            </p>
            <button
              type="button"
              onClick={() => setShowCreate(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-green-800 rounded-lg hover:bg-green-900"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add First Application</span>
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-500">
                  <th className="py-2.5 px-4">Application</th>
                  <th className="py-2.5 px-4">Platform</th>
                  <th className="py-2.5 px-4">Assignment</th>
                  <th className="py-2.5 px-4">Version</th>
                  <th className="py-2.5 px-4 text-right">Licenses Used</th>
                  <th className="py-2.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {apps.map((app) => (
                  <tr key={app.id} className="h-12 hover:bg-slate-50/70">
                    <td className="py-2.5 px-4">
                      <div className="font-semibold text-slate-900">{app.name}</div>
                      <div className="font-mono text-xs text-slate-500">{app.bundleId}</div>
                    </td>
                    <td className="py-2.5 px-4 text-slate-700">{app.platform}</td>
                    <td className="py-2.5 px-4">
                      <span
                        className={`text-xs font-semibold ${
                          app.assignment === 'Blocked'
                            ? 'text-red-700'
                            : app.assignment === 'Required'
                            ? 'text-green-800'
                            : 'text-slate-700'
                        }`}
                      >
                        {app.assignment}
                      </span>
                      <span className="text-xs text-slate-400 mx-1.5" aria-hidden="true">·</span>
                      <span className="text-xs text-slate-500">
                        {app.autoUpdate ? 'Auto-update' : 'Manual'}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 font-mono text-xs text-slate-600 tabular-nums">
                      v{app.version}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono text-xs text-slate-700 tabular-nums">
                      {app.installedCount} / {app.totalLicenses}
                    </td>
                    <td className="py-2.5 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          disabled={pushingId === app.id || app.assignment === 'Blocked'}
                          onClick={() => handlePush(app)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 transition-colors"
                        >
                          <Send className="w-3 h-3" />
                          <span>{pushingId === app.id ? 'Pushing...' : 'Push to Fleet'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteManagedApp(app.id)}
                          aria-label={`Remove ${app.name}`}
                          className="p-1.5 text-slate-400 hover:text-red-700 hover:bg-red-50 rounded-lg transition-colors"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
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
