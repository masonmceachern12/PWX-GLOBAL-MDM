# Security Specification — FleetVault MDM

## 1. Data Invariants
1. **Tenant Isolation**: Every document in `devices`, `policies`, `managedApps`, `enrollmentTokens`, and `auditCommands` belongs strictly to a single authenticated, email-verified `ownerId == request.auth.uid` (unless accessed by a verified system admin).
2. **PII Protection**: `users/{userId}` and `devices/{deviceId}` contain PII (`email`, `assigneeEmail`, `ipAddress`). Read and list operations strictly check `ownerId == request.auth.uid` or `isAdmin()`. Blanket `isSignedIn()` reads are forbidden.
3. **Immutable Ownership & Creation Timestamps**: `ownerId` and `createdAt` can never be reassigned after creation. `createdAt == request.time` on creation and `updatedAt == request.time` on mutation.
4. **Immutable Audit Trail**: `auditCommands/{commandId}` are append-only by the verified owner (`create` allowed, `update` and `delete` strictly forbidden to preserve audit integrity).
5. **No Self-Elevated Roles**: Users creating `/users/{userId}` can only assign `role == 'fleet_admin'` and can never elevate roles or mutate `uid`/`createdAt`.
6. **Terminal State Locking**: Once a device reaches `complianceStatus == 'Wiped'`, non-admin mutations to revive or alter it are blocked (`existing().complianceStatus != 'Wiped'`), requiring explicit retirement/deletion or admin override.

## 2. The "Dirty Dozen" Payloads (All Must Return PERMISSION_DENIED)
1. **Identity Spoofing on Device Enroll**: User A submits `devices/dev_1` with `ownerId: "user_B"`.
2. **Unverified Email Write**: User with `email_verified: false` attempts to create a `devices` document.
3. **Shadow Field Injection**: User submits `devices/dev_2` with extra ghost field `isSuperAdmin: true`.
4. **ID Poisoning**: User attempts to write `devices/` with a 200-character or symbol-containing ID (`bad/id!@#`).
5. **Client Timestamp Spoofing**: User creates `policies/pol_1` with a backdated `createdAt` timestamp instead of `request.time`.
6. **Owner Reassignment Update**: User updates `devices/dev_1` attempting to change `ownerId` to another UID.
7. **Audit Log Tampering**: User attempts to `update` or `delete` an existing `auditCommands/cmd_1` entry.
8. **Cross-Tenant List Scraping**: User B queries `devices` without a `where('ownerId', '==', userB)` filter or attempts `get` on User A's `devices/dev_1`.
9. **Value Poisoning**: User updates `devices/dev_1` `storageUsedPct` with `"99%"` (string) or `150` (out of range).
10. **PII Blanket Read**: User B reads `users/user_A` profile document.
11. **Role Escalation**: User A creates `users/user_A` with `role: "superadmin"` or updates `role` field.
12. **Reviving Wiped Device**: User attempts to update a device whose `complianceStatus` is `'Wiped'` back to `'Compliant'`.
