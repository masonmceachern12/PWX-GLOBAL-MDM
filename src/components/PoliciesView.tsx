import React, { useState } from 'react';
import { Plus, Trash2, CheckCircle2, PauseCircle, X, Pencil } from 'lucide-react';
import {
  MDM_LIMITS,
  type CompliancePolicy,
  type ManagedDevice,
  type PolicyCategory,
  type PolicyEnforcement,
  type PolicyPlatform,
} from '../types/mdm';
import {
  createPolicy,
  deletePolicy,
  togglePolicyEnabled,
  updatePolicy,
} from '../services/mdmService';

interface PoliciesViewProps {
  policies: CompliancePolicy[];
  devices: ManagedDevice[];
  ownerId: string;
  actorEmail: string;
}

function evaluatePolicy(policy: CompliancePolicy, devices: ManagedDevice[]) {
  const scoped = devices.filter(
    (d) =>
      d.complianceStatus !== 'Wiped' &&
      (policy.platform === 'All' || d.platform === policy.platform)
  );
  if (scoped.length === 0) return { scopedCount: 0, passingCount: 0 };

  const passingCount = scoped.filter((d) => {
    if (policy.category === 'Encryption') return d.diskEncrypted;
    if (policy.category === 'Passcode') return d.passcodeCompliant;
    if (policy.category === 'OS Baseline') return d.complianceStatus !== 'Outdated OS';
    return d.complianceStatus === 'Compliant';
  }).length;

  return { scopedCount: scoped.length, passingCount };
}

export function PoliciesView({
  policies,
  devices,
  ownerId,
  actorEmail,
}: PoliciesViewProps) {
  const [showCreate, setShowCreate] = useState(false);
  const [editingPolicy, setEditingPolicy] = useState<CompliancePolicy | null>(null);
  const [name, setName] = useState('');
  const [category, setCategory] = useState<PolicyCategory>('Encryption');
  const [platform, setPlatform] = useState<PolicyPlatform>('All');
  const [enforcement, setEnforcement] = useState<PolicyEnforcement>('Flag Non-Compliant');
  const [ruleKey, setRuleKey] = useState('disk_encryption_required');
  const [ruleValue, setRuleValue] = useState('true');
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const resetForm = () => {
    setEditingPolicy(null);
    setName('');
    setCategory('Encryption');
    setPlatform('All');
    setEnforcement('Flag Non-Compliant');
    setRuleKey('disk_encryption_required');
    setRuleValue('true');
    setDescription('');
    setError(null);
  };

  const openEdit = (policy: CompliancePolicy) => {
    setEditingPolicy(policy);
    setName(policy.name);
    setCategory(policy.category);
    setPlatform(policy.platform);
    setEnforcement(policy.enforcement);
    setRuleKey(policy.ruleKey);
    setRuleValue(policy.ruleValue);
    setDescription(policy.description);
    setError(null);
    setShowCreate(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const payload = {
        name,
        category,
        platform,
        enforcement,
        description,
        ruleKey,
        ruleValue,
      };
      if (editingPolicy) {
        await updatePolicy(ownerId, actorEmail, editingPolicy, payload);
      } else {
        await createPolicy(ownerId, actorEmail, payload);
      }
      resetForm();
      setShowCreate(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save policy.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggle = async (policy: CompliancePolicy) => {
    setError(null);
    try {
      await togglePolicyEnabled(ownerId, actorEmail, policy);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update policy status.');
    }
  };

  const handleDelete = async (policyId: string) => {
    setError(null);
    try {
      await deletePolicy(policyId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete policy.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Compliance Policies
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Configure encryption, passcode, OS baseline, and restriction rules evaluated across your fleet.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            resetForm();
            setShowCreate(true);
          }}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-green-800 rounded-lg hover:bg-green-900 transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>New Policy</span>
        </button>
      </div>

      {error && !showCreate && (
        <div
          className="px-4 py-2.5 rounded-lg border border-red-200 bg-red-50 text-xs font-medium text-red-800 flex items-center justify-between gap-4"
          role="alert"
        >
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} className="font-semibold">
            Dismiss
          </button>
        </div>
      )}

      {showCreate && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">
              {editingPolicy ? `Edit Policy: ${editingPolicy.name}` : 'Create Compliance Baseline'}
            </h2>
            <button
              type="button"
              onClick={() => {
                setShowCreate(false);
                resetForm();
              }}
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
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <div className="md:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">Policy Name</label>
                <input
                  type="text"
                  required
                  minLength={MDM_LIMITS.policyNameMin}
                  maxLength={MDM_LIMITS.policyNameMax}
                  placeholder="Require FileVault Escrow"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Category</label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as PolicyCategory)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                >
                  <option value="Encryption">Encryption</option>
                  <option value="OS Baseline">OS Baseline</option>
                  <option value="Passcode">Passcode</option>
                  <option value="Network & VPN">Network &amp; VPN</option>
                  <option value="Restrictions">Restrictions</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Target Platform</label>
                <select
                  value={platform}
                  onChange={(e) => setPlatform(e.target.value as PolicyPlatform)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                >
                  <option value="All">All Platforms</option>
                  <option value="macOS">macOS</option>
                  <option value="iOS">iOS</option>
                  <option value="Android">Android</option>
                  <option value="Windows">Windows</option>
                  <option value="Linux">Linux (KDE / Bazzite)</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Rule Key</label>
                <input
                  type="text"
                  required
                  maxLength={MDM_LIMITS.ruleKeyMax}
                  value={ruleKey}
                  onChange={(e) => setRuleKey(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Expected Value</label>
                <input
                  type="text"
                  required
                  maxLength={MDM_LIMITS.ruleValueMax}
                  value={ruleValue}
                  onChange={(e) => setRuleValue(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Enforcement Action</label>
                <select
                  value={enforcement}
                  onChange={(e) => setEnforcement(e.target.value as PolicyEnforcement)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                >
                  <option value="Flag Non-Compliant">Flag Non-Compliant</option>
                  <option value="Notify User">Notify User</option>
                  <option value="Auto-Quarantine">Auto-Quarantine</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Description</label>
              <input
                type="text"
                required
                maxLength={MDM_LIMITS.policyDescMax}
                placeholder="Describe what this baseline enforces across assigned endpoints."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
              />
            </div>

            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={() => {
                  setShowCreate(false);
                  resetForm();
                }}
                className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 text-xs font-semibold text-white bg-green-800 rounded-lg hover:bg-green-900 disabled:opacity-60"
              >
                {submitting ? 'Saving...' : editingPolicy ? 'Save Changes' : 'Create Policy'}
              </button>
            </div>
          </form>
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {policies.length === 0 ? (
          <div className="py-16 px-6 text-center space-y-3">
            <p className="text-sm font-semibold text-slate-900">No compliance policies configured</p>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Create your first baseline policy to enforce disk encryption, minimum OS versions, or passcode rules.
            </p>
            <button
              type="button"
              onClick={() => setShowCreate(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-green-800 rounded-lg hover:bg-green-900"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Create First Policy</span>
            </button>
          </div>
        ) : (
          <div className="divide-y divide-slate-200">
            {policies.map((policy) => {
              const { scopedCount, passingCount } = evaluatePolicy(policy, devices);
              return (
                <div
                  key={policy.id}
                  className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-slate-50/70 transition-colors"
                >
                  <div className="space-y-1 max-w-2xl">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span className="font-semibold text-slate-900 text-sm">{policy.name}</span>
                      <span aria-hidden="true">·</span>
                      <span>{policy.category}</span>
                      <span aria-hidden="true">·</span>
                      <span>Platform: {policy.platform}</span>
                      <span aria-hidden="true">·</span>
                      <span>{policy.enforcement}</span>
                    </div>
                    <p className="text-xs text-slate-600">{policy.description}</p>
                    <p className="font-mono text-xs text-slate-500">
                      {policy.ruleKey} = {policy.ruleValue}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-5 shrink-0">
                    <div className="text-right">
                      <p className="text-xs text-slate-500">Fleet Alignment</p>
                      <p className="text-sm font-semibold text-slate-900 tabular-nums">
                        {scopedCount === 0
                          ? 'No matching endpoints'
                          : `${passingCount} / ${scopedCount} passing`}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => void handleToggle(policy)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap ${
                        policy.enabled
                          ? 'text-green-800 bg-green-50 border-green-200 hover:bg-green-100'
                          : 'text-slate-600 bg-slate-100 border-slate-200 hover:bg-slate-200'
                      }`}
                    >
                      {policy.enabled ? (
                        <>
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Enforced</span>
                        </>
                      ) : (
                        <>
                          <PauseCircle className="w-3.5 h-3.5" />
                          <span>Paused</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => openEdit(policy)}
                      aria-label={`Edit ${policy.name}`}
                      className="p-2 text-slate-400 hover:text-slate-800 hover:bg-slate-100 rounded-lg transition-colors"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleDelete(policy.id)}
                      aria-label={`Delete ${policy.name}`}
                      className="p-2 text-slate-400 hover:text-red-700 hover:bg-red-50 rounded-lg transition-colors"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
