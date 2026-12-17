import React from 'react';
import { ShieldCheck, Lock, Laptop, FileCheck2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export function SignInView() {
  const { signInWithGoogle, signingIn, authError } = useAuth();

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      {/* Top Bar Contract: 3 zones */}
      <header className="h-16 bg-white border-b border-slate-200 px-6 lg:px-10 flex items-center justify-between gap-8">
        <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
          <img
            src="/assets/aistudio/New_Project__1__a335269c.png"
            alt="PWX Global"
            referrerPolicy="no-referrer"
            className="h-8 w-8 object-contain shrink-0"
          />
          <span className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
            PWX Global
          </span>
        </div>
        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
          <span className="whitespace-nowrap shrink-0">Endpoint Inventory</span>
          <span className="whitespace-nowrap shrink-0">Policy Baselines</span>
          <span className="whitespace-nowrap shrink-0">App Distribution</span>
          <span className="whitespace-nowrap shrink-0">Audit Trail</span>
        </nav>
        <div className="shrink-0">
          <button
            type="button"
            onClick={signInWithGoogle}
            disabled={signingIn}
            className="px-4 py-2 text-xs font-semibold text-white bg-green-800 rounded-lg hover:bg-green-900 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
          >
            {signingIn ? 'Connecting...' : 'Sign in with Google'}
          </button>
        </div>
      </header>

      <main className="flex-1 max-w-5xl w-full mx-auto px-6 py-16 lg:py-24 grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
        <div className="lg:col-span-7 space-y-6">
          <h1 className="text-3xl lg:text-4xl font-bold tracking-tight text-slate-900 leading-tight [text-wrap:balance]">
            PWX Global Device Management for macOS, iOS, Android, and Windows
          </h1>
          <p className="text-base text-slate-600 leading-relaxed max-w-xl">
            Enroll corporate and BYOD endpoints, enforce encryption and passcode baselines, push
            managed enterprise applications, and execute audited remote lock or wipe commands from one
            console.
          </p>

          <div className="pt-2 flex flex-wrap items-center gap-4">
            <button
              type="button"
              onClick={signInWithGoogle}
              disabled={signingIn}
              className="px-6 py-3 text-sm font-semibold text-white bg-green-800 rounded-lg hover:bg-green-900 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
            >
              {signingIn ? 'Signing in...' : 'Sign in with Google to Launch Console'}
            </button>
          </div>

          {authError && (
            <p className="text-sm text-red-700 font-medium" role="alert">
              {authError}
            </p>
          )}
        </div>

        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="bg-green-950 aspect-video w-full overflow-hidden border-b border-slate-200">
            <img
              src="/assets/aistudio/New_Project__3__76feb1da.png"
              alt="PWX Global MDM Console"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          </div>
          <div className="p-6 space-y-4">
            <h2 className="text-sm font-semibold text-slate-900">
              Workspace Capabilities
            </h2>
            <div className="divide-y divide-slate-100">
              <div className="py-3 flex items-start gap-3">
                <Laptop className="w-4 h-4 text-green-800 mt-0.5 shrink-0" />
                <div>
                  <p className="text-sm font-medium text-slate-900">Multi-OS Endpoint Fleet</p>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Track hardware serials, OS patch levels, encryption posture, and check-ins.
                  </p>
                </div>
              </div>
              <div className="py-3 flex items-start gap-3">
                <ShieldCheck className="w-4 h-4 text-green-800 mt-0.5 shrink-0" />
                <div>
                  <p className="text-sm font-medium text-slate-900">Automated Policy Compliance</p>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Define FileVault, BitLocker, passcode, and OS version baselines per platform.
                  </p>
                </div>
              </div>
              <div className="py-3 flex items-start gap-3">
                <Lock className="w-4 h-4 text-green-800 mt-0.5 shrink-0" />
                <div>
                  <p className="text-sm font-medium text-slate-900">Remote Lock, Lost Mode &amp; Wipe</p>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Dispatch immediate device commands with immutable audit logging.
                  </p>
                </div>
              </div>
              <div className="pt-3 flex items-start gap-3">
                <FileCheck2 className="w-4 h-4 text-green-800 mt-0.5 shrink-0" />
                <div>
                  <p className="text-sm font-medium text-slate-900">Zero-Touch Enrollment Tokens</p>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Issue and revoke ADE, Android Enterprise, and Autopilot onboarding tokens.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
