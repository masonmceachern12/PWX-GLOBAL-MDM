import React from 'react';
import {
  CheckCircle2,
  AlertTriangle,
  ShieldAlert,
  Lock,
  Eraser,
} from 'lucide-react';
import type { ComplianceStatus } from '../types/mdm';

export function DeviceStatusText({ status }: { status: ComplianceStatus }) {
  switch (status) {
    case 'Compliant':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-green-700 whitespace-nowrap">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          <span>Compliant</span>
        </span>
      );
    case 'Outdated OS':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700 whitespace-nowrap">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          <span>Outdated OS</span>
        </span>
      );
    case 'Non-Compliant':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-700 whitespace-nowrap">
          <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
          <span>Non-Compliant</span>
        </span>
      );
    case 'Locked':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-700 whitespace-nowrap">
          <Lock className="w-3.5 h-3.5 shrink-0" />
          <span>Locked</span>
        </span>
      );
    case 'Wiped':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 whitespace-nowrap">
          <Eraser className="w-3.5 h-3.5 shrink-0" />
          <span>Wiped</span>
        </span>
      );
  }
}
