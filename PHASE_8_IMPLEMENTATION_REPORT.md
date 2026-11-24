# Phase 8 — Enterprise Multi-Tenant SaaS Architecture

## 1. Architecture before and after

**Before:** The CRM used a single SQLite database with global user roles and workspace settings. Authentication was bearer-token based, and CRM records had no organization boundary.

**After:** The application has organization and membership records, organization context attached to each authenticated request, database-backed cookie sessions, invitation-based membership, organization-aware frontend state, and tenant-scoped CRM/report models. The database remains SQLite using `sql.js`; this implementation does not claim horizontal-scale production readiness.

The work was kept incremental: existing records are mapped to a legacy organization, while CRM features from earlier phases remain in place. The migration and deployment limits are detailed below.

## 2. Organization and membership models

Added `organizations`, `organization_memberships`, and `organization_invitations` models. Organizations contain a generated slug, contact/profile fields, timezone, currency, status, and timestamps. Memberships associate a user with an organization and role; users can have multiple memberships. Organization operations include create, switch, profile/status update, member listing, role changes, removal, and invitation lifecycle operations.

Organization owners cannot remove or demote the last owner. Admins cannot grant or change owner/admin roles. Suspended workspaces block ordinary use, while owners retain the recovery, logout, and workspace-switch paths needed to restore access.

## 3. Authentication changes

Browser authentication now uses opaque 256-bit random session tokens in an HttpOnly `crm_session` cookie. Only a SHA-256 hash is stored in `auth_sessions`; session lifetime is eight hours. A separate CSRF token is stored hashed and sent using the `crm_csrf` cookie plus `X-CSRF-Token` header on unsafe requests. Cookies use `SameSite=Lax`, `Path=/`, and `Secure` in production.

Login, logout, logout-all, profile update, password change, and self-deactivation are implemented. Passwords continue to use bcrypt hashes. Password changes increment the user's token version, revoke prior sessions, and rotate the current session. Browser tokens are no longer stored in local storage. Invitation-only registration is supported.

Email verification delivery and password-reset flows are **not implemented**. The user identity has an email-verification status field, but there is no verification email sender or reset-token workflow.

## 4. RBAC permission matrix

Authorization is enforced by backend middleware and record scopes. Frontend write controls are also hidden for viewers; this is a usability measure, not the security boundary.

| Capability | Owner | Admin | Sales Manager | Sales Representative | Viewer |
|---|---:|---:|---:|---:|---:|
| Read organization-wide CRM data and analytics | Yes | Yes | Yes | No; scoped records | No; scoped records |
| Create and update CRM records | Yes | Yes | Yes | Yes, within accessible records | No |
| Change lead/deal stages and log activity | Yes | Yes | Yes | Yes, within accessible records | No |
| Delete leads, deals, and tasks; delete contacts within scope | Yes | Yes | Yes | Contacts only, within scope | No |
| Manage pipeline stages | Yes | Yes | Yes | No | No |
| View workspace members | Yes | Yes | Yes | No | No |
| Invite/manage memberships | Yes | Limited; cannot grant owner/admin | No | No | No |
| Change workspace profile | Yes | Yes | No | No | No |
| Suspend or reactivate workspace | Yes | No | No | No | No |

Sales representatives and viewers are scoped to assigned leads/deals/tasks; contact visibility follows the user's created contacts and contacts linked to accessible leads. There is no platform-wide Super Admin console or platform role. Legacy `superadmin` accounts are migrated to organization owners.

## 5. Tenant isolation implementation

`AsyncLocalStorage` carries the authenticated organization context through request handlers. The shared SQL model layer adds the active `organization_id` constraint to model reads, counts, aggregates, updates, deletes, and writes. It rejects tenant-model operations without a tenant context and does not accept a tenant ID from ordinary client payloads. The workspace switch route validates active membership and rotates the session. `X-Organization-Id` is only accepted for the opt-in legacy bearer path, which is disabled by default and prohibited in production.

Tenant IDs were added to leads, contacts, tasks, activities, contact activities, purchases, pipelines, pipeline stages, deals, deal history, deal activities, saved reports, and workspace settings. Relationship helpers validate same-organization assignees, leads, contacts, deals, and pipeline stages. Raw SQL report and deal paths were reviewed and scoped explicitly. Search, pagination, analytics, bulk operations, and client-side CSV exports use tenant-scoped reads.

## 6. Database migration status

Verified database: SQLite via `sql.js`. Migration version 4 adds identity fields and organization membership/session/audit tables, creates the legacy workspace for existing users, maps old roles, copies legacy workspace settings, backfills organization IDs, and adds tenant indexes. It preserves existing record IDs and data. An existing database without migration 4 receives a timestamped `.pre-phase8-*.bak` copy before schema mutation; migration 4 then runs in a transaction.

The migration has been exercised against a fixture containing existing CRM data, and tests confirm records/settings survive and the pre-migration copy is readable. PostgreSQL evaluation concluded that the repository has no PostgreSQL driver or production service configuration; no PostgreSQL migration was performed. SQLite's historical tables do not yet have composite tenant foreign keys or `NOT NULL` tenant constraints, so application/model-layer enforcement remains important.

## 7. Shared session implementation

Session rows are persistent in `auth_sessions`, with token hashes, CSRF hashes, user/org references, expiry, revocation, and token-version checks. Login and workspace changes create/rotate sessions. Logout revokes the current session; logout-all and password changes invalidate all applicable sessions. Membership role changes revoke the affected user's sessions, and membership removal revokes their sessions for that workspace.

This is durable database-backed session storage, but it is **not validated as a multi-instance shared store**. Since the current SQLite adapter loads the database into process memory and writes the file from that process, run one backend instance only. PostgreSQL or a dedicated shared session service is required before horizontal scaling.

## 8. Signup and bootstrap security

Public unrestricted signup has been removed. Signup requires an invitation matching the account email. First-workspace setup requires `BOOTSTRAP_SECRET` of at least 32 characters, an empty user database, and an unused database marker; the marker closes bootstrap after the first owner is created. The bootstrap secret is environment-configured, not committed, and should be removed after setup. Organization creation grants the creator owner membership.

No platform Super Admin is created. Invitations are random, single-use, expire after seven days, and are stored as hashes. Resending rotates the token and invalidates the old one. With no mail service configured, the secret invitation URL is returned to the workspace manager to copy and deliver manually.

## 9. Audit logging

The application inserts `audit_events` with organization, actor, action, target, timestamp, request correlation ID, and non-secret metadata; ordinary users have no audit update/delete endpoint. Events cover login success/failure, logout, bootstrap/account changes, organization creation/switch/settings, invitation and membership operations, and saved-report changes/previews. Passwords, session tokens, and invitation tokens are not included.

There is no audit-log browsing/export UI. CSV downloads assembled by the leads/contacts/deals pages are not individually logged; report preview events are logged. Audit export monitoring remains follow-up work.

## 10. Security tests and exact results

Last run: `node --test backend/tests` — **18 passed, 0 failed, 0 skipped**. The suites include bootstrap one-time behavior, migration/data preservation and backup, invitation token hashing/rotation/consumption/revocation, RBAC and owner safeguards, cookie/CSRF/session rotation and revocation, suspended-workspace recovery, password-change invalidation, session expiry, cross-tenant CRM/report/search/relationship/assignment checks, and existing Phase 5/7 deal/report behavior.

`npm.cmd run build` in `frontend` — **passed** (Vite production build; 2,255 modules transformed). Backend JavaScript syntax check (`node --check` over all backend `.js` files) — **passed**. `git diff --check` — **passed** (Git emitted only configured LF/CRLF conversion notices).

No lint script or lint dependency is configured. No Playwright/Cypress browser runner or browser-test script is configured, so lint and browser tests were **not run**. Password reset and email verification behavior is not covered because those flows do not exist yet.

## 11. Deployment configuration

`backend/.env.example` documents environment-based configuration without real secrets. Set a strong `BOOTSTRAP_SECRET`, a production `CLIENT_ORIGIN`, `NODE_ENV=production`, and `SQLITE_DB_PATH` as needed. The server uses Helmet, credentialed exact-origin CORS, a 100 KB JSON body limit, correlation IDs, and rate limits for login, signup, bootstrap, and invitations. `GET /api/health` is available. SIGINT/SIGTERM close the HTTP server gracefully.

Run locally with `npm --prefix backend start` and `npm --prefix frontend run dev`; build with `npm --prefix frontend run build`. For a consistent SQLite backup, stop the backend and copy the configured DB file to storage outside the app directory. Restore by stopping the service, preserving the current DB, restoring the backup, and restarting the previous application version. The repository does not define or verify an HTTPS reverse proxy, container topology, automated backup schedule, PostgreSQL service, or shared session service.

## 12. Known limitations

- SQLite plus `sql.js` is suitable only for a single backend process here; no production multi-instance safety claim is made.
- Password reset and email verification are not implemented. Invitation delivery is manual because there is no mail provider integration.
- No platform Super Admin functionality or management console exists.
- No automatic per-action audit record is emitted for the CSV downloads generated in the frontend.
- Tenant foreign keys are not composite and historical tenant IDs are not database-enforced `NOT NULL` constraints.
- There are no background jobs in this repository; tenant context propagation for future workers has not been implemented or validated.
- No end-to-end browser, lint, deployment, load, or multi-instance tests were run.
- This phase is a functional single-instance SaaS architecture foundation, not a production-readiness certification.

## 13. Migration and rollback instructions

1. Stop the backend and create a separate copy of the current SQLite database outside the application directory.
2. Deploy the Phase 8 code and configure the environment variables. Existing databases without migration 4 also receive an automatic timestamped backup before migration starts.
3. Start the backend and verify startup, `/api/health`, migration version 4, existing tenant row counts, and a sign-in using an existing account. Existing accounts are assigned to the migrated legacy workspace; old browser bearer tokens are no longer the normal browser session.
4. To roll back, stop the backend, preserve the migrated database separately, restore the pre-migration SQLite backup to the configured path, and run the previous application version. There is no destructive in-place down migration; do not manually remove columns.
5. A future PostgreSQL move must use a separately reviewed ID-preserving importer, per-table counts and relationship checks, a maintenance window, and a tested rollback before changing traffic. SQLite remains the rollback source until that migration is verified.

## 14. Production-readiness assessment

Implemented: organization isolation foundation, memberships and invitations, server-side RBAC, persistent cookie sessions, CSRF protection, secure bootstrap, audit events, additive SQLite migration with backup, health check, security middleware, deployment guidance, and automated API/migration tests.

Not verified or not implemented: multi-instance shared database/session deployment, PostgreSQL migration, email delivery/reset/verification, platform Super Admin tooling, full export audit coverage, browser tests, and production infrastructure. **Do not deploy this build as a horizontally scaled production SaaS service yet.**
