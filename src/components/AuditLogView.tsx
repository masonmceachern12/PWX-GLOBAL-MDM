import React, { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import type { AuditAction, AuditCommand } from '../types/mdm';
import { formatTimestamp } from '../services/mdmService';

interface AuditLogViewProps {
  commands: AuditCommand[];
}

const ACTION_FILTERS: Array<'All' | AuditAction> = [
  'All',
  'Enroll',
  'Sync',
  'Lock',
  'Lost Mode',
  'OS Update',
  'Remote Wipe',
  'Policy Update',
  'App Push',
];

export function AuditLogView({ commands }: AuditLogViewProps) {
  const [search, setSearch] = useState('');
  const [actionFilter, setActionFilter] = useState<'All' | AuditAction>('All');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return commands.filter((cmd) => {
      if (actionFilter !== 'All' && cmd.action !== actionFilter) return false;
      if (!q) return true;
      return (
        cmd.deviceName.toLowerCase().includes(q) ||
        cmd.targetLabel.toLowerCase().includes(q) ||
        cmd.notes.toLowerCase().includes(q) ||
        cmd.actorEmail.toLowerCase().includes(q)
      );
    });
  }, [commands, search, actionFilter]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Command &amp; Audit Log
        </h1>
        <p className="text-sm text-slate-500 mt-1">
          Immutable chronological record of device enrollments, policy updates, app deployments, and remote commands.
        </p>
      </div>

      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by target device, actor, or command notes..."
            aria-label="Filter audit log"
            className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-green-800/20 focus:border-green-800"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
          {ACTION_FILTERS.map((action) => (
            <button
              key={action}
              type="button"
              onClick={() => setActionFilter(action)}
              className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                actionFilter === action
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {action}
            </button>
          ))}
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {filtered.length === 0 ? (
          <div className="py-16 px-6 text-center space-y-2">
            <p className="text-sm font-semibold text-slate-900">No audit events found</p>
            <p className="text-xs text-slate-500">
              Events appear automatically whenever endpoints are enrolled, modified, or sent remote MDM commands.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-500">
                  <th className="py-2.5 px-4 whitespace-nowrap">Timestamp</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Command</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Target</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Details</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Actor</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">Outcome</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filtered.map((cmd) => (
                  <tr key={cmd.id} className="h-11 hover:bg-slate-50/70">
                    <td className="py-2.5 px-4 font-mono text-xs text-slate-500 tabular-nums whitespace-nowrap">
                      {formatTimestamp(cmd.createdAt)}
                    </td>
                    <td className="py-2.5 px-4 font-semibold text-slate-900 whitespace-nowrap">
                      {cmd.action}
                    </td>
                    <td className="py-2.5 px-4 text-slate-800 whitespace-nowrap">
                      {cmd.targetLabel}
                    </td>
                    <td className="py-2.5 px-4 text-xs text-slate-600 max-w-md truncate">
                      {cmd.notes}
                    </td>
                    <td className="py-2.5 px-4 text-xs text-slate-500 whitespace-nowrap">
                      {cmd.actorEmail}
                    </td>
                    <td className="py-2.5 px-4 text-right text-xs font-semibold whitespace-nowrap">
                      <span
                        className={
                          cmd.status === 'Failed'
                            ? 'text-red-700'
                            : cmd.status === 'Dispatched'
                            ? 'text-amber-700'
                            : 'text-green-700'
                        }
                      >
                        {cmd.status}
                      </span>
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
