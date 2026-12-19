import React, { useState } from 'react';
import { Plus, Copy, Check, Ban, X, Globe } from 'lucide-react';
import {
  MDM_LIMITS,
  type DevicePlatform,
  type EnrollmentToken,
  type EnrollmentType,
} from '../types/mdm';
import {
  createEnrollmentToken,
  formatTimestamp,
  revokeEnrollmentToken,
} from '../services/mdmService';
import firebaseConfig from '../../firebase-applet-config.json';

interface EnrollmentViewProps {
  tokens: EnrollmentToken[];
  ownerId: string;
  actorEmail: string;
  onOpenEnrollModal: () => void;
}

export function EnrollmentView({
  tokens,
  ownerId,
  actorEmail,
  onOpenEnrollModal,
}: EnrollmentViewProps) {
  const [showCreate, setShowCreate] = useState(false);
  const [label, setLabel] = useState('');
  const [platform, setPlatform] = useState<DevicePlatform>('macOS');
  const [department, setDepartment] = useState('Engineering');
  const [enrollmentType, setEnrollmentType] = useState<EnrollmentType>('Zero-Touch ADE');
  const [maxUses, setMaxUses] = useState(25);
  const [submitting, setSubmitting] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copiedSnippet, setCopiedSnippet] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await createEnrollmentToken(ownerId, actorEmail, {
        label,
        platform,
        department,
        enrollmentType,
        maxUses,
      });
      setLabel('');
      setShowCreate(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create enrollment token.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopy = async (token: EnrollmentToken) => {
    try {
      await navigator.clipboard.writeText(token.code);
      setCopiedId(token.id);
      setTimeout(() => setCopiedId((curr) => (curr === token.id ? null : curr)), 2000);
    } catch {
      // Clipboard blocked in some contexts
    }
  };

  const databaseId =
    'firestoreDatabaseId' in firebaseConfig &&
    typeof (firebaseConfig as { firestoreDatabaseId?: unknown }).firestoreDatabaseId === 'string' &&
    (firebaseConfig as { firestoreDatabaseId: string }).firestoreDatabaseId
      ? (firebaseConfig as { firestoreDatabaseId: string }).firestoreDatabaseId
      : '(default)';

  const sdkSnippet = `import { initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';

const app = initializeApp({
  projectId: '${firebaseConfig.projectId}',
  appId: '${firebaseConfig.appId}',
  apiKey: '${firebaseConfig.apiKey}',
  authDomain: '${firebaseConfig.authDomain}',
});

export const auth = getAuth(app);
export const db = ${databaseId === '(default)' ? 'getFirestore(app)' : `getFirestore(app, '${databaseId}')`};`;

  const handleCopySnippet = async () => {
    try {
      await navigator.clipboard.writeText(sdkSnippet);
      setCopiedSnippet(true);
      setTimeout(() => setCopiedSnippet(false), 2000);
    } catch {
      // Clipboard blocked
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Zero-Touch Enrollment
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Issue departmental enrollment tokens for Apple ADE, Android Enterprise, Windows Autopilot, or BYOD onboarding.
          </p>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={onOpenEnrollModal}
            className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
          >
            Manual Device Enroll
          </button>
          <button
            type="button"
            onClick={() => setShowCreate(true)}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-green-800 rounded-lg hover:bg-green-900 whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Issue Token</span>
          </button>
        </div>
      </div>

      {showCreate && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">Issue Enrollment Token</h2>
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
                <label className="block text-xs font-medium text-slate-700 mb-1">Profile Label</label>
                <input
                  type="text"
                  required
                  minLength={MDM_LIMITS.tokenLabelMin}
                  maxLength={MDM_LIMITS.tokenLabelMax}
                  placeholder="Q1 New Hire MacBooks"
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                />
              </div>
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
                <label className="block text-xs font-medium text-slate-700 mb-1">Enrollment Program</label>
                <select
                  value={enrollmentType}
                  onChange={(e) => setEnrollmentType(e.target.value as EnrollmentType)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                >
                  <option value="Zero-Touch ADE">Zero-Touch ADE</option>
                  <option value="Android Enterprise">Android Enterprise</option>
                  <option value="Windows Autopilot">Windows Autopilot</option>
                  <option value="User-Approved BYOD">User-Approved BYOD</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Target Department</label>
                <input
                  type="text"
                  required
                  maxLength={MDM_LIMITS.departmentMax}
                  value={department}
                  onChange={(e) => setDepartment(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Max Device Uses</label>
                <input
                  type="number"
                  min={1}
                  max={10000}
                  value={maxUses}
                  onChange={(e) => setMaxUses(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg"
                />
              </div>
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
                {submitting ? 'Issuing...' : 'Generate Token'}
              </button>
            </div>
          </form>
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {tokens.length === 0 ? (
          <div className="py-16 px-6 text-center space-y-3">
            <p className="text-sm font-semibold text-slate-900">No enrollment tokens issued</p>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Generate an enrollment token for automated out-of-box setup or self-service BYOD onboarding.
            </p>
            <button
              type="button"
              onClick={() => setShowCreate(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-green-800 rounded-lg hover:bg-green-900"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Issue First Token</span>
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-500">
                  <th className="py-2.5 px-4">Token Profile</th>
                  <th className="py-2.5 px-4">Program &amp; Platform</th>
                  <th className="py-2.5 px-4">Token Code</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-4 text-right">Uses</th>
                  <th className="py-2.5 px-4 text-right">Created</th>
                  <th className="py-2.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {tokens.map((token) => (
                  <tr key={token.id} className="h-12 hover:bg-slate-50/70">
                    <td className="py-2.5 px-4">
                      <div className="font-semibold text-slate-900">{token.label}</div>
                      <div className="text-xs text-slate-500">{token.department}</div>
                    </td>
                    <td className="py-2.5 px-4">
                      <div className="text-slate-900">{token.enrollmentType}</div>
                      <div className="text-xs text-slate-500">{token.platform}</div>
                    </td>
                    <td className="py-2.5 px-4 font-mono text-xs text-slate-800 tabular-nums">
                      {token.code}
                    </td>
                    <td className="py-2.5 px-4">
                      <span
                        className={`text-xs font-semibold ${
                          token.status === 'Active' ? 'text-green-700' : 'text-slate-500'
                        }`}
                      >
                        {token.status}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono text-xs text-slate-700 tabular-nums">
                      {token.usedCount} / {token.maxUses}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono text-xs text-slate-500 tabular-nums">
                      {formatTimestamp(token.createdAt)}
                    </td>
                    <td className="py-2.5 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleCopy(token)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
                        >
                          {copiedId === token.id ? (
                            <>
                              <Check className="w-3 h-3 text-green-700" />
                              <span>Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3" />
                              <span>Copy</span>
                            </>
                          )}
                        </button>
                        {token.status === 'Active' && (
                          <button
                            type="button"
                            onClick={() => revokeEnrollmentToken(token)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-red-700 bg-white border border-red-200 rounded-lg hover:bg-red-50"
                          >
                            <Ban className="w-3 h-3" />
                            <span>Revoke</span>
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* External Website & Firebase Connection Reference */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <Globe className="w-5 h-5 text-green-800 mt-0.5 shrink-0" />
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Connect an External Website to This Firebase Backend
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Use the same Firestore database and Google Auth from a custom PWX Global site by adding your site domain under Firebase Console &rarr; Authentication &rarr; Settings &rarr; Authorized domains, then initializing with the explicit database ID below.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleCopySnippet}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            {copiedSnippet ? (
              <>
                <Check className="w-3.5 h-3.5 text-green-700" />
                <span>Copied SDK Snippet</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                <span>Copy SDK Snippet</span>
              </>
            )}
          </button>
        </div>

        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1 text-xs">
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
            <dt className="text-slate-500">Firebase Project ID</dt>
            <dd className="font-mono text-slate-900 mt-1">{firebaseConfig.projectId}</dd>
          </div>
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg">
            <dt className="text-slate-500">Firestore Database ID</dt>
            <dd className="font-mono text-slate-900 mt-1">{databaseId}</dd>
          </div>
        </dl>

        <pre className="p-4 bg-slate-900 text-slate-100 rounded-lg font-mono text-xs overflow-x-auto leading-relaxed">
          <code>{sdkSnippet}</code>
        </pre>
      </section>
    </div>
  );
}
