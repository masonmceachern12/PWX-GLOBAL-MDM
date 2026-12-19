import React from 'react';
import {
  Camera,
  ExternalLink,
  Globe,
  Lock,
  MessageSquare,
  RefreshCw,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import { formatIsoDate, type ChromeRemoteCommand } from '../services/chromeAdminService';
import type { AuditCommand, ChromeBrowserDevice, ChromeManagedProfile } from '../types/mdm';

export interface UnifiedBrowserEntry {
  key: string;
  firestoreId?: string;
  entryKind: 'profile' | 'browser';
  isManagedProfile: boolean;
  deviceId: string;
  machineName: string;
  osLabel: string;
  chromeVersion: string;
  orgUnitPath: string;
  signedInEmails: string[];
  policyCount: number;
  extensionCount: number;
  lastActivity: string;
  affiliationLabel?: string;
  identityProvider?: string;
  sourceLabel:
    | 'Managed Profile'
    | 'Live Google Admin'
    | 'Google Admin CSV'
    | 'Manual Entry'
    | 'Chrome Extension';
  rawLive?: ChromeBrowserDevice;
  rawProfile?: ChromeManagedProfile;
}

interface ChromeBrowserFocusModalProps {
  browser: UnifiedBrowserEntry | null;
  locked: boolean;
  lastActionNote?: string;
  remoteCommands: ChromeRemoteCommand[];
  auditCommands: AuditCommand[];
  busy: boolean;
  onClose: () => void;
  onLockToggle: (browser: UnifiedBrowserEntry, lock: boolean) => void;
  onOpenMessage: (browser: UnifiedBrowserEntry) => void;
  onOpenLaunchUrl: (browser: UnifiedBrowserEntry) => void;
  onSync: (browser: UnifiedBrowserEntry) => void;
  onSaveSnapshot: (browser: UnifiedBrowserEntry) => void;
  onDeleteRecord?: (firestoreId: string) => void;
}

function getInitials(emailOrName: string): string {
  if (!emailOrName) return 'BR';
  const local = emailOrName.split('@')[0] || emailOrName;
  const parts = local.split(/[._\s-]+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return local.slice(0, 2).toUpperCase();
}

export function ChromeBrowserFocusModal({
  browser,
  locked,
  lastActionNote,
  remoteCommands,
  auditCommands,
  busy,
  onClose,
  onLockToggle,
  onOpenMessage,
  onOpenLaunchUrl,
  onSync,
  onSaveSnapshot,
  onDeleteRecord,
}: ChromeBrowserFocusModalProps) {
  if (!browser) return null;

  const primaryUser = browser.signedInEmails[0] || '';
  const browserRemoteCmds = remoteCommands.filter((c) => c.deviceId === browser.deviceId);
  const browserAuditCmds = auditCommands.filter(
    (c) =>
      c.deviceId === browser.deviceId ||
      c.deviceName.toLowerCase() === browser.machineName.toLowerCase()
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={`Focused view for ${browser.machineName}`}
    >
      <div className="w-full max-w-4xl max-h-[92vh] bg-white border border-slate-200 rounded-xl flex flex-col overflow-hidden">
        {/* Focus Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <span>{browser.sourceLabel}</span>
              {browser.affiliationLabel && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-medium text-slate-700">{browser.affiliationLabel}</span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span className="font-mono">{browser.orgUnitPath}</span>
              {!browser.isManagedProfile && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className={locked ? 'text-red-700 font-semibold' : 'text-green-800 font-semibold'}>
                    {locked ? 'Locked' : 'Active'}
                  </span>
                </>
              )}
            </div>
            <h2 className="text-lg font-bold text-slate-900 truncate mt-0.5">
              {browser.machineName}
            </h2>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {browser.firestoreId && onDeleteRecord && (
              <button
                type="button"
                onClick={() => onDeleteRecord(browser.firestoreId!)}
                aria-label="Remove Chrome browser record"
                className="p-2 text-slate-500 hover:text-red-700 hover:bg-red-50 rounded-lg transition-colors"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close focus view"
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
            >
              <X className="w-3.5 h-3.5" />
              <span>Close</span>
            </button>
          </div>
        </div>

        {/* Action Toolbar */}
        <div className="px-5 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center gap-2">
          {!browser.isManagedProfile && (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() => onLockToggle(browser, !locked)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 ${
                  locked
                    ? 'bg-green-800 text-white hover:bg-green-900'
                    : 'bg-red-700 text-white hover:bg-red-800'
                }`}
              >
                {locked ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                <span>{locked ? 'Unlock Browser' : 'Lock Browser'}</span>
              </button>

              <button
                type="button"
                disabled={busy}
                onClick={() => onOpenMessage(browser)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0 disabled:opacity-60"
              >
                <MessageSquare className="w-3.5 h-3.5" />
                <span>Send Message</span>
              </button>

              <button
                type="button"
                disabled={busy}
                onClick={() => onOpenLaunchUrl(browser)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0 disabled:opacity-60"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Launch URL</span>
              </button>

              <button
                type="button"
                disabled={busy}
                onClick={() => onSync(browser)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0 disabled:opacity-60"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Request Check-in</span>
              </button>
            </>
          )}

          {browser.isManagedProfile && (
            <span className="text-xs text-slate-600">
              Google Workspace Managed Profile · Read-only Chrome Management telemetry
            </span>
          )}

          <button
            type="button"
            onClick={() => onSaveSnapshot(browser)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0 sm:ml-auto"
          >
            <Camera className="w-3.5 h-3.5" />
            <span>Save Snapshot</span>
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-6">
          {/* Telemetry Screen Preview Frame */}
          <div className="rounded-xl overflow-hidden border border-slate-200 bg-slate-900 text-white">
            <div className="px-4 py-2 bg-slate-800 border-b border-slate-700 flex items-center justify-between gap-4 text-xs text-slate-300">
              <div className="flex items-center gap-2 min-w-0">
                <Globe className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <span className="font-mono truncate">
                  {browser.machineName} — Chrome {browser.chromeVersion}
                </span>
              </div>
              <span className="font-mono text-slate-400 whitespace-nowrap shrink-0 tabular-nums">
                {browser.osLabel}
              </span>
            </div>

            <div className="relative p-8 sm:p-10 min-h-[210px] flex flex-col items-center justify-center text-center gap-3">
              {locked ? (
                <>
                  <div className="w-12 h-12 rounded-xl bg-red-900/60 border border-red-500/40 flex items-center justify-center">
                    <Lock className="w-6 h-6 text-red-200" />
                  </div>
                  <p className="text-base font-bold text-white">Session Locked by Administrator</p>
                  <p className="text-xs text-slate-300 max-w-md">
                    A lock directive is active for this Chrome browser. Unlock above to restore normal browsing.
                  </p>
                </>
              ) : primaryUser ? (
                <>
                  <div className="w-14 h-14 rounded-xl bg-green-900/70 border border-green-500/40 flex items-center justify-center text-lg font-bold text-green-100">
                    {getInitials(primaryUser)}
                  </div>
                  <div>
                    <p className="text-base font-semibold text-white">{primaryUser}</p>
                    <p className="text-xs text-slate-400 mt-1">
                      Signed-in Chrome profile · {browser.extensionCount} extensions · {browser.policyCount} policies
                    </p>
                  </div>
                  {lastActionNote && (
                    <p className="text-xs text-green-300 font-medium mt-1">
                      Last action: {lastActionNote}
                    </p>
                  )}
                </>
              ) : (
                <>
                  <div className="w-12 h-12 rounded-xl bg-slate-800 border border-slate-700 flex items-center justify-center">
                    <Globe className="w-6 h-6 text-slate-300" />
                  </div>
                  <p className="text-sm font-semibold text-white">No signed-in user reported</p>
                  <p className="text-xs text-slate-400 max-w-sm">
                    Device telemetry is registered. When a user signs in to Chrome with the PWX Global Fleet Agent installed, their profile appears here automatically.
                  </p>
                </>
              )}
            </div>
          </div>

          {/* Metadata & Signed-In Users */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="space-y-3">
              <h3 className="text-xs font-semibold text-slate-500">
                {browser.isManagedProfile ? 'Profile Details' : 'Endpoint Details'}
              </h3>
              <dl className="divide-y divide-slate-100 border-t border-b border-slate-200 text-xs">
                <div className="py-2.5 flex justify-between gap-4">
                  <dt className="text-slate-500">
                    {browser.isManagedProfile ? 'Profile Permanent ID' : 'Device ID'}
                  </dt>
                  <dd className="font-mono text-slate-900 text-right break-all">{browser.deviceId}</dd>
                </div>
                {browser.affiliationLabel && (
                  <div className="py-2.5 flex justify-between gap-4">
                    <dt className="text-slate-500">Affiliation State</dt>
                    <dd className="font-medium text-slate-900 text-right">{browser.affiliationLabel}</dd>
                  </div>
                )}
                {browser.identityProvider && (
                  <div className="py-2.5 flex justify-between gap-4">
                    <dt className="text-slate-500">Identity Provider</dt>
                    <dd className="font-mono text-slate-900 text-right">{browser.identityProvider}</dd>
                  </div>
                )}
                <div className="py-2.5 flex justify-between gap-4">
                  <dt className="text-slate-500">Operating System</dt>
                  <dd className="font-medium text-slate-900 text-right">{browser.osLabel}</dd>
                </div>
                <div className="py-2.5 flex justify-between gap-4">
                  <dt className="text-slate-500">Chrome Version</dt>
                  <dd className="font-mono text-slate-900 text-right tabular-nums">{browser.chromeVersion}</dd>
                </div>
                <div className="py-2.5 flex justify-between gap-4">
                  <dt className="text-slate-500">Org Unit Path</dt>
                  <dd className="font-mono text-slate-900 text-right">{browser.orgUnitPath}</dd>
                </div>
                <div className="py-2.5 flex justify-between gap-4">
                  <dt className="text-slate-500">Extensions / Policies</dt>
                  <dd className="font-mono text-slate-900 text-right tabular-nums">
                    {browser.extensionCount} ext · {browser.policyCount} policies
                  </dd>
                </div>
                <div className="py-2.5 flex justify-between gap-4">
                  <dt className="text-slate-500">Last Activity</dt>
                  <dd className="font-mono text-slate-900 text-right tabular-nums">{browser.lastActivity}</dd>
                </div>
              </dl>
            </section>

            <section className="space-y-3">
              <h3 className="text-xs font-semibold text-slate-500">
                Signed-In Users &amp; Managed Profiles
              </h3>
              {browser.signedInEmails.length === 0 ? (
                <p className="text-xs text-slate-500 py-3 border-t border-slate-200">
                  No Google Workspace accounts have reported on this browser yet.
                </p>
              ) : (
                <div className="divide-y divide-slate-100 border-t border-b border-slate-200">
                  {browser.signedInEmails.map((email) => (
                    <div key={email} className="py-2.5 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-7 h-7 rounded-md bg-slate-100 border border-slate-200 flex items-center justify-center text-xs font-semibold text-slate-700 shrink-0">
                          {getInitials(email)}
                        </div>
                        <span className="text-xs font-medium text-slate-900 truncate">{email}</span>
                      </div>
                      <span className="text-xs text-slate-500 whitespace-nowrap shrink-0">
                        Active profile
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {browser.rawLive?.browsers && browser.rawLive.browsers.length > 0 && (
                <div className="pt-2 space-y-2">
                  <h4 className="text-xs font-semibold text-slate-500">Browser Channels</h4>
                  <div className="divide-y divide-slate-100 border-t border-slate-200 text-xs">
                    {browser.rawLive.browsers.map((inst, idx) => (
                      <div key={idx} className="py-2 space-y-0.5">
                        <div className="flex justify-between gap-2">
                          <span className="font-mono font-semibold text-slate-900">
                            Chrome {inst.browserVersion || '—'}
                          </span>
                          <span className="text-slate-500">{inst.channel || 'STABLE'}</span>
                        </div>
                        {inst.executablePath && (
                          <p className="font-mono text-slate-500 truncate">{inst.executablePath}</p>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>
          </div>

          {/* Command History */}
          <section className="space-y-3">
            <h3 className="text-xs font-semibold text-slate-500">Recent Commands</h3>
            {browserRemoteCmds.length === 0 && browserAuditCmds.length === 0 ? (
              <p className="text-xs text-slate-500 py-3 border-t border-slate-200">
                No commands have been dispatched to this browser yet.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 border-t border-b border-slate-200 text-xs">
                {browserRemoteCmds.slice(0, 6).map((cmd) => (
                  <div key={cmd.id} className="py-2.5 flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <span className="font-semibold text-slate-900 capitalize">
                        {cmd.type.replace('_', ' ')}
                      </span>
                      {cmd.payloadText && (
                        <span className="text-slate-500 ml-2 truncate">
                          {cmd.payloadText}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0 font-mono text-slate-500 tabular-nums">
                      <span className={cmd.status === 'delivered' ? 'text-green-800' : 'text-amber-700'}>
                        {cmd.status === 'delivered' ? 'Delivered' : 'Queued'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{formatIsoDate(cmd.createdAtIso)}</span>
                    </div>
                  </div>
                ))}
                {browserRemoteCmds.length === 0 &&
                  browserAuditCmds.slice(0, 6).map((entry) => (
                    <div key={entry.id} className="py-2.5 flex items-center justify-between gap-4">
                      <div className="min-w-0">
                        <span className="font-semibold text-slate-900">{entry.action}</span>
                        <span className="text-slate-500 ml-2 truncate">{entry.notes}</span>
                      </div>
                      <span className="font-mono text-slate-500 shrink-0">{entry.status}</span>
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
