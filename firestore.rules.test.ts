/**
 * Phase 0 Payload-First Security TDD Spec for FleetVault MDM Firestore Rules.
 * Verifies that all 12 adversarial ("Dirty Dozen") payloads violate rules invariants
 * and return PERMISSION_DENIED under Firebase Rules Unit Testing.
 */

export interface DirtyDozenCase {
  id: number;
  name: string;
  collection: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  actorUid: string;
  emailVerified: boolean;
  payload?: Record<string, unknown>;
  expectedOutcome: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_PAYLOADS: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Identity Spoofing on Device Enroll',
    collection: 'devices/dev_spoof',
    operation: 'create',
    actorUid: 'user_A',
    emailVerified: true,
    payload: { ownerId: 'user_B', name: 'Rogue MacBook' },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Unverified Email Write',
    collection: 'devices/dev_unverified',
    operation: 'create',
    actorUid: 'user_A',
    emailVerified: false,
    payload: { ownerId: 'user_A', name: 'Unverified Device' },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Shadow Field Injection',
    collection: 'devices/dev_shadow',
    operation: 'create',
    actorUid: 'user_A',
    emailVerified: true,
    payload: { ownerId: 'user_A', name: 'Shadow Mac', isSuperAdmin: true },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Path Variable ID Poisoning',
    collection: 'devices/' + 'a'.repeat(200),
    operation: 'create',
    actorUid: 'user_A',
    emailVerified: true,
    payload: { ownerId: 'user_A', name: 'Oversized ID' },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Client Timestamp Spoofing',
    collection: 'policies/pol_backdate',
    operation: 'create',
    actorUid: 'user_A',
    emailVerified: true,
    payload: { ownerId: 'user_A', createdAt: '2020-01-01T00:00:00Z' },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Owner Reassignment Update',
    collection: 'devices/dev_1',
    operation: 'update',
    actorUid: 'user_A',
    emailVerified: true,
    payload: { ownerId: 'user_B' },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Audit Log Tampering',
    collection: 'auditCommands/cmd_1',
    operation: 'delete',
    actorUid: 'user_A',
    emailVerified: true,
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Cross-Tenant List Scraping',
    collection: 'devices',
    operation: 'list',
    actorUid: 'user_B',
    emailVerified: true,
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Value Poisoning on Numeric Field',
    collection: 'devices/dev_1',
    operation: 'update',
    actorUid: 'user_A',
    emailVerified: true,
    payload: { storageUsedPct: 999 },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'PII Blanket Read on Another User',
    collection: 'users/user_A',
    operation: 'get',
    actorUid: 'user_B',
    emailVerified: true,
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Role Escalation on User Profile',
    collection: 'users/user_A',
    operation: 'create',
    actorUid: 'user_A',
    emailVerified: true,
    payload: { uid: 'user_A', role: 'superadmin' },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Reviving Terminally Wiped Device',
    collection: 'devices/dev_wiped',
    operation: 'update',
    actorUid: 'user_A',
    emailVerified: true,
    payload: { complianceStatus: 'Compliant' },
    expectedOutcome: 'PERMISSION_DENIED',
  },
];
