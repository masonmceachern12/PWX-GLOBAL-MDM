import React, { useState } from 'react';
import { Play, Plus, Trash2 } from 'lucide-react';
import {
  deleteDirectDpcScript,
  runDirectDpcScript,
  saveDirectDpcScript,
  type DirectDpcScript,
  type DirectDpcScriptAction,
  type DirectDpcScriptLog,
  type MdmCheckinRecord,
} from '../services/mdmApiService';
import { formatIsoDate } from '../services/chromeAdminService';

interface Props {
  scripts: DirectDpcScript[];
  logs: DirectDpcScriptLog[];
  allowedActions: string[];
  devices: MdmCheckinRecord[];
  getIdToken: () => Promise<string>;
  onRefresh: () => Promise<void>;
  onFeedback: (fb: { type: 'ok' | 'err'; text: string } | null) => void;
}

const PRESETS: Array<{
  label: string;
  name: string;
  description: string;
  actions: DirectDpcScriptAction[];
}> = [
  {
    label: 'Hide Play Store (Keep Workspace)',
    name: 'Hide Play Store (Keep GMS & Workspace)',
    description: 'Hides com.android.vending UI while keeping Google Play Services, Gmail, Drive, Docs, and Chrome working.',
    actions: [
      { action: 'hidePlayStore', params: { hidden: true } },
      { action: 'setUserRestriction', params: { restriction: 'no_install_unknown_sources_globally' } },
    ],
  },
  {
    label: 'Strict Kiosk Lockdown',
    name: 'Strict Kiosk Lockdown',
    description: 'Locks status bar, screenshots, USB transfer, factory reset, safe boot, and user app installs.',
    actions: [
      { action: 'setStatusBarDisabled', params: { disabled: true } },
      { action: 'setScreenCaptureDisabled', params: { disabled: true } },
      { action: 'setUserRestriction', params: { restriction: 'no_usb_file_transfer' } },
      { action: 'setUserRestriction', params: { restriction: 'no_factory_reset' } },
      { action: 'setUserRestriction', params: { restriction: 'no_safe_boot' } },
      { action: 'setUserRestriction', params: { restriction: 'no_install_apps' } },
    ],
  },
  {
    label: 'Push Managed Chrome Config',
    name: 'Managed Chrome Policy',
    description: 'Applies Chrome managed restrictions (homepage, incognito disabled) via setApplicationRestrictions.',
    actions: [
      {
        action: 'setApplicationRestrictions',
        params: {
          packageName: 'com.android.chrome',
          config: {
            HomepageLocation: 'https://pwxglobal.co.uk',
            IncognitoModeAvailability: 1,
            BrowserSignin: 2,
          },
        },
      },
    ],
  },
  {
    label: 'Install via Aurora gplayapi',
    name: 'Install Chrome via Aurora gplayapi',
    description: 'Installs an app using your configured HTTPS Aurora dispenser URL.',
    actions: [
      {
        action: 'installPlayApp',
        params: {
          packageName: 'com.android.chrome',
        },
      },
    ],
  },
  {
    label: 'Unhide Play & Enable ADB',
    name: 'Maintenance Mode (Unhide Play + ADB)',
    description: 'Re-enables Google Play Store UI and USB debugging for IT maintenance.',
    actions: [
      { action: 'hidePlayStore', params: { hidden: false } },
      { action: 'clearUserRestriction', params: { restriction: 'no_debugging_features' } },
      { action: 'setStatusBarDisabled', params: { disabled: false } },
    ],
  },
];

const DEFAULT_ACTIONS_JSON = JSON.stringify(PRESETS[0].actions, null, 2);

export function DirectDpcScriptsSection({
  scripts,
  logs,
  allowedActions,
  devices,
  getIdToken,
  onRefresh,
  onFeedback,
}: Props) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [targetScope, setTargetScope] = useState<'all' | 'device'>('all');
  const [targetDeviceId, setTargetDeviceId] = useState('');
  const [enabled, setEnabled] = useState(true);
  const [actionsJson, setActionsJson] = useState(DEFAULT_ACTIONS_JSON);
  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [saving, setSaving] = useState(false);
  const [runningId, setRunningId] = useState<string | null>(null);

  const handleLoadPreset = (preset: (typeof PRESETS)[number]) => {
    setEditingId(undefined);
    setName(preset.name);
    setDescription(preset.description);
    setActionsJson(JSON.stringify(preset.actions, null, 2));
    onFeedback(null);
  };

  const handleEdit = (script: DirectDpcScript) => {
    setEditingId(script.id);
    setName(script.name);
    setDescription(script.description);
    setTargetScope(script.targetScope);
    setTargetDeviceId(script.targetDeviceId || '');
    setEnabled(script.enabled);
    setActionsJson(JSON.stringify(script.actions, null, 2));
  };

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    onFeedback(null);
    let parsed: unknown;
    try {
      parsed = JSON.parse(actionsJson);
    } catch (err) {
      onFeedback({
        type: 'err',
        text: `Invalid JSON in actions: ${err instanceof Error ? err.message : 'syntax error'}`,
      });
      return;
    }
    if (!Array.isArray(parsed)) {
      onFeedback({ type: 'err', text: 'Actions JSON must be an array of { "action", "params" } objects.' });
      return;
    }
    setSaving(true);
    try {
      const idToken = await getIdToken();
      await saveDirectDpcScript(idToken, {
        id: editingId,
        name: name.trim(),
        description: description.trim(),
        enabled,
        targetScope,
        targetDeviceId: targetScope === 'device' ? targetDeviceId.trim() : undefined,
        actions: parsed as DirectDpcScriptAction[],
      });
      setEditingId(undefined);
      setName('');
      setDescription('');
      onFeedback({
        type: 'ok',
        text: 'Published DPM script. Enabled scripts run automatically on targeted devices at their next check-in.',
      });
      await onRefresh();
    } catch (err) {
      onFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to save DPM script.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleRun = async (scriptId: string, deviceId?: string) => {
    setRunningId(scriptId);
    onFeedback(null);
    try {
      const idToken = await getIdToken();
      const res = await runDirectDpcScript(idToken, scriptId, deviceId);
      onFeedback({
        type: 'ok',
        text: `Queued script on ${res.queuedCount} device${res.queuedCount === 1 ? '' : 's'}. Execution logs will appear below after check-in.`,
      });
      await onRefresh();
    } catch (err) {
      onFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to run script.',
      });
    } finally {
      setRunningId(null);
    }
  };

  const handleDelete = async (scriptId: string) => {
    onFeedback(null);
    try {
      const idToken = await getIdToken();
      await deleteDirectDpcScript(idToken, scriptId);
      if (editingId === scriptId) setEditingId(undefined);
      onFeedback({ type: 'ok', text: 'Deleted DPM script.' });
      await onRefresh();
    } catch (err) {
      onFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to delete script.',
      });
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        {/* Publish Script Form */}
        <form onSubmit={handlePublish} className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="space-y-1">
            <h2 className="text-sm font-bold text-slate-900">
              {editingId ? 'Edit DevicePolicyManager Script' : 'Publish Custom DevicePolicyManager Script'}
            </h2>
            <p className="text-xs text-slate-500">
              Define any sequence of allowlisted Android <span className="font-mono">DevicePolicyManager</span> API calls as JSON. Scripts execute safely directly inside your Device Owner agent with zero shell access and report step-by-step logs back here.
            </p>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {PRESETS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => handleLoadPreset(preset)}
                className="px-2.5 py-1 text-[11px] font-semibold text-slate-700 bg-slate-50 border border-slate-200 rounded-md hover:bg-slate-100 whitespace-nowrap"
              >
                {preset.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Script Name</label>
              <input
                type="text"
                required
                placeholder="Hide Play Store & Lock USB"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Target Scope</label>
              <select
                value={targetScope}
                onChange={(e) => setTargetScope(e.target.value as 'all' | 'device')}
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg"
              >
                <option value="all">All Enrolled Android Devices</option>
                <option value="device">Single Device</option>
              </select>
            </div>
          </div>

          {targetScope === 'device' && (
            <div className="text-xs">
              <label className="block font-medium text-slate-700 mb-1">Target Device ID</label>
              <select
                value={targetDeviceId}
                onChange={(e) => setTargetDeviceId(e.target.value)}
                className="w-full px-3 py-2 font-mono bg-white border border-slate-300 rounded-lg"
              >
                <option value="">Select a checked-in device...</option>
                {devices.map((d) => (
                  <option key={d.deviceId} value={d.deviceId}>
                    {d.deviceName} ({d.deviceId})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="text-xs">
            <label className="block font-medium text-slate-700 mb-1">Description (optional)</label>
            <input
              type="text"
              placeholder="What this script enforces on the device"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg"
            />
          </div>

          <div className="text-xs">
            <label className="block font-medium text-slate-700 mb-1">
              DPM Actions (JSON Array — max 50 steps)
            </label>
            <textarea
              rows={11}
              spellCheck={false}
              value={actionsJson}
              onChange={(e) => setActionsJson(e.target.value)}
              className="w-full px-3 py-2 font-mono text-[11px] bg-slate-50 border border-slate-300 rounded-lg leading-relaxed"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={enabled}
                onChange={(e) => setEnabled(e.target.checked)}
                className="rounded border-slate-300 text-green-800 focus:ring-green-800"
              />
              <span>Auto-run when device checks in</span>
            </label>
            <div className="flex items-center gap-2">
              {editingId && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingId(undefined);
                    setName('');
                    setDescription('');
                  }}
                  className="px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
                >
                  Cancel
                </button>
              )}
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-green-800 rounded-lg hover:bg-green-900 disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{saving ? 'Publishing...' : editingId ? 'Update Script' : 'Publish Script'}</span>
              </button>
            </div>
          </div>

          {allowedActions.length > 0 && (
            <details className="pt-3 border-t border-slate-200 text-[11px] text-slate-600">
              <summary className="cursor-pointer font-semibold text-slate-700">
                View all {allowedActions.length} supported DevicePolicyManager actions
              </summary>
              <div className="mt-2 font-mono leading-relaxed text-slate-500">
                {allowedActions.join(', ')}
              </div>
            </details>
          )}
        </form>

        {/* Published Scripts & Execution Logs */}
        <div className="space-y-6">
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">
                Published Scripts ({scripts.length})
              </h3>
            </div>
            {scripts.length === 0 ? (
              <div className="py-10 px-5 text-center text-xs text-slate-500">
                No custom DPM scripts published yet. Pick a preset or write JSON actions to publish your first script.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {scripts.map((script) => (
                  <div key={script.id} className="p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3 text-xs">
                    <div className="space-y-1 min-w-0">
                      <div className="font-semibold text-slate-900 flex items-center gap-2">
                        <span className="truncate">{script.name}</span>
                        <span className="font-mono text-[10px] text-slate-500 shrink-0">
                          {script.actions.length} step{script.actions.length === 1 ? '' : 's'} ·{' '}
                          {script.targetScope === 'device' ? script.targetDeviceId : 'All Android'} ·{' '}
                          {script.enabled ? 'Auto' : 'Manual'}
                        </span>
                      </div>
                      {script.description && (
                        <p className="text-slate-500">{script.description}</p>
                      )}
                      <p className="font-mono text-[10px] text-slate-400 tabular-nums">
                        Updated {formatIsoDate(script.updatedAtIso)}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={runningId === script.id}
                        onClick={() => void handleRun(script.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 font-semibold text-white bg-green-800 rounded-md hover:bg-green-900 disabled:opacity-50"
                      >
                        <Play className="w-3 h-3" />
                        <span>{runningId === script.id ? 'Queuing...' : 'Run Now'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleEdit(script)}
                        className="px-2.5 py-1.5 font-semibold text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDelete(script.id)}
                        className="p-1.5 text-red-700 bg-red-50 border border-red-200 rounded-md hover:bg-red-100"
                        title="Delete script"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200">
              <h3 className="text-sm font-bold text-slate-900">
                Device Script Execution Logs ({logs.length})
              </h3>
            </div>
            {logs.length === 0 ? (
              <div className="py-10 px-5 text-center text-xs text-slate-500">
                No script execution logs reported yet. Results appear here after an enrolled device runs a script.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 max-h-96 overflow-y-auto">
                {logs.map((log) => (
                  <div key={log.id} className="p-4 space-y-1.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900">
                        {log.scriptName}{' '}
                        <span className={`font-mono text-[11px] ${log.ok ? 'text-green-800' : 'text-red-700'}`}>
                          {log.ok ? 'OK' : 'PARTIAL/ERR'}
                        </span>
                      </span>
                      <span className="font-mono text-[10px] text-slate-400 tabular-nums">
                        {log.deviceId} · {formatIsoDate(log.reportedAtIso)}
                      </span>
                    </div>
                    <ul className="space-y-0.5 font-mono text-[11px] text-slate-600">
                      {log.steps.map((s) => (
                        <li key={`${log.id}-${s.index}`}>
                          <span className={s.status === 'ok' ? 'text-green-800' : 'text-red-700'}>
                            [{s.status.toUpperCase()}]
                          </span>{' '}
                          {s.action}: {s.message}
                        </li>
                      ))}
                    </ul>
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
