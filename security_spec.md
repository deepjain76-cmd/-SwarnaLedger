# SwarnaLedger Security Specification (Phase 0 — Payload-First Security TDD)

## 1. Data Invariants
1. **Strict Multi-Tenant Ownership**: Every document in `companies`, `parties`, `items`, `metalRates`, and `vouchers` MUST carry `ownerId == request.auth.uid`. No user may read, list, create, update, or delete another user's business records.
2. **Verified Identity**: All writes require `request.auth != null && request.auth.token.email_verified == true`.
3. **Referential Integrity**: A `voucher` MUST reference an existing `partyId` owned by the same `request.auth.uid` (verified via `getAfter` so atomic creation/updates succeed while orphaned or cross-tenant references are denied).
4. **Immutable Audit Fields**: `ownerId` and `createdAt` can NEVER be changed after creation; `createdAt` on create and `updatedAt` on create/update MUST equal `request.time`.
5. **Bounded Collections & Strict Key Allowlists**: Every `create` verifies `hasAll` + `hasOnly`; every `update` verifies `affectedKeys().hasOnly(...)` and runs `isValid[Entity](incoming())`. Arrays (`stamps <= 30`, `areas <= 50`, `lines <= 50`, `settlements <= 30`) have strict length and first-element type guards.
6. **Path ID Hardening**: All document IDs (`companyId`, `partyId`, `itemId`, `rateId`, `voucherId`) MUST satisfy `^[a-zA-Z0-9_-]{1,128}$`.

## 2. The "Dirty Dozen" Attack Payloads (All Must Yield PERMISSION_DENIED)
1. **Cross-Tenant Read**: User B attempts `get` on `/parties/party_of_user_a`.
2. **Unfiltered List Scraping**: User B queries `collection('vouchers')` without `where('ownerId', '==', uidB)`.
3. **Owner Spoofing on Create**: User A creates `/parties/p1` with `ownerId: 'user_b'`.
4. **Unverified Email Write**: Authenticated user with `email_verified: false` creates `/metalRates/r1`.
5. **Shadow Ghost Field Injection**: User A creates `/items/i1` including undocumented field `isAdmin: true`.
6. **Immutable Owner Reassignment**: User A updates `/parties/p1` changing `ownerId` to `'user_b'`.
7. **Timestamp Forgery**: User A creates `/vouchers/v1` with client-supplied `createdAt` instead of `serverTimestamp()`.
8. **Orphan / Foreign Party Voucher**: User A creates `/vouchers/v1` referencing `partyId` owned by User B or non-existent.
9. **Path ID Poisoning**: User A writes to `/items/invalid$id!with*spaces`.
10. **Oversized String Exhaustion**: User A creates `/parties/p1` with `name` of 500 chars (> 120 maxLength).
11. **Array Overflow Attack**: User A writes `/vouchers/v1` with 60 line items (> 50 max).
12. **Value Type Poisoning on Update**: User A updates `/parties/p1` setting `currentFineGold` to a string `"9999"` instead of a number.
