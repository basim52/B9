# Champions Pitch 3D — Security Specification (Phase 0)

## Collections & Access Control Matrix
1. `users/{userId}` (Private Career Profile)
   - `get`: Only authenticated owner (`request.auth.uid == userId`).
   - `list`: Denied (prevents user enumeration).
   - `create` / `update`: Only authenticated verified owner (`request.auth.uid == userId && request.auth.token.email_verified == true`), with immutable `uid`, strict allowlist of fields, bounded string lengths, bounded numeric ranges (levels 0..5, stats >= 0), and server-timestamp check (`updatedAt == request.time`).
   - `delete`: Owner only.

2. `leaderboard/{userId}` (Global Leaderboard — Zero PII)
   - `get` / `list`: Publicly readable (no PII fields such as email, phone, or photo URL are allowed in the schema; query limit enforced <= 50).
   - `create` / `update`: Only authenticated verified owner (`request.auth.uid == userId && request.auth.token.email_verified == true`), with immutable `uid`, strict hex color validation, bounded string lengths (`managerName <= 40`, `clubName <= 40`), realistic non-negative stat bounds, and server-timestamp check (`updatedAt == request.time`).
   - `delete`: Owner only.

3. Global Catch-All (`/{document=**}`)
   - Explicitly denied (`allow read, write: if false;`).

## Dirty Dozen Attack Payloads Verified Against Rules
1. Unauthenticated write to `users/victim` -> DENIED.
2. Authenticated User A reading `users/userB` -> DENIED.
3. Authenticated User A listing `/users` -> DENIED.
4. Cross-tenant write to `leaderboard/userB` by User A -> DENIED.
5. Ownership hijack updating `uid` field in `users/userA` or `leaderboard/userA` -> DENIED.
6. Field injection adding `isAdmin: true` or `email: "a@b.com"` -> DENIED (`hasOnly`).
7. Oversized payload (`customClubJson` > 2000 chars or `historyJson` > 8000 chars) -> DENIED.
8. Out-of-bounds upgrade level (`speedLevel: 999` or negative `coins: -50`) -> DENIED.
9. Client-spoofed timestamp (`updatedAt` != `request.time`) -> DENIED.
10. Unbounded leaderboard scrape (`request.query.limit > 50`) -> DENIED.
11. Unverified email account writing to `users` or `leaderboard` -> DENIED.
12. Write to arbitrary unknown collection `/admin/config` -> DENIED.
