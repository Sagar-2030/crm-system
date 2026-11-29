# Local setup and deployment notes

## Local setup

Requirements: Node.js 18 or newer.

```powershell
npm.cmd ci --prefix backend
npm.cmd ci --prefix frontend
Copy-Item backend/.env.example backend/.env
```

Set `BOOTSTRAP_SECRET` in `backend/.env` to a private random value of at least 32 characters. Generate one with:

```powershell
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
```

Start the API and web app in separate terminals:

```powershell
npm.cmd --prefix backend run dev
npm.cmd --prefix frontend run dev
```

Open `http://localhost:5173`, choose **Set up the first workspace**, and enter the configured bootstrap secret. Setup works only while the database has no users and records a one-time completion marker. Remove or rotate the bootstrap secret after setup. Existing databases migrated from earlier CRM versions already contain users; sign in with an existing account instead.

The optional demo seed creates local sample data only in an empty database and refuses to run when users exist:

```powershell
npm.cmd --prefix backend run seed
```

It requires `SEED_ADMIN_PASSWORD` and `SEED_DEMO_PASSWORD`. It does not clear an existing CRM database.

## Production configuration

The repository currently runs Express with `sql.js` and a persistent SQLite file. It has no PostgreSQL or Redis driver, service configuration, or production container/reverse-proxy definition. Treat this deployment as a single backend instance with durable local storage; it is not ready for horizontal scaling or multi-instance production use.

Configure these values through the deployment environment, never commit secrets:

| Variable | Use |
| --- | --- |
| `NODE_ENV=production` | Enables HTTPS-only `Secure` session and CSRF cookies. |
| `PORT` | API listener port; defaults to `5000`. |
| `SQLITE_DB_PATH` | Persistent database path on durable storage. |
| `CLIENT_ORIGIN` | Comma-separated exact browser origins allowed by CORS. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE` | SMTP server settings for invitation and password reset email delivery. |
| `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM` | SMTP credentials and the sender address used for invitations and password reset links. Store credentials in deployment secrets. |
| `BOOTSTRAP_SECRET` | Random one-time setup secret; remove after bootstrap. |
| `ALLOW_LEGACY_BEARER` | Keep `false`; compatibility mode is prohibited in production. |

Serve the frontend and API over HTTPS on the same site. Configure the reverse proxy to preserve the exact public `Host` and `Origin`, forward HTTPS correctly, limit request sizes, and route `/api` to Express. The app sets HttpOnly, Secure, SameSite=Lax cookies and checks a CSRF header for cookie-authenticated writes. The browser never receives a session bearer token.

For Gmail SMTP, set `SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=465`, `SMTP_SECURE=true`, and use the sending Gmail address for `SMTP_USER` and `SMTP_FROM`. Set `SMTP_PASSWORD` to a Google App Password (not the Gmail account password); Google requires 2-Step Verification to create one. Set `CLIENT_ORIGIN` to the public frontend URL so invitation and password reset links open the deployed app. Restart the backend after setting these values. In local development, the same settings can be placed in `backend/.env`; never commit SMTP credentials.

`GET /api/health` is the basic health check. Express uses Helmet, exact-origin credentialed CORS, bounded JSON bodies, correlation IDs, and rate limits for login, password reset, signup, bootstrap, and invitations. On `SIGINT` or `SIGTERM`, it stops accepting requests and closes the HTTP server.

## Database migration, backup, and rollback

On startup, schema migration version 4 adds organization and membership tables, adds tenant IDs and indexes to CRM entities, adds account identity fields, creates the legacy workspace, maps legacy user roles to workspace roles, copies legacy workspace settings, and assigns existing records to that workspace. When an existing database has not applied version 4, the app first creates a timestamped `.pre-phase8-*.bak` copy beside the SQLite file, then performs the additive migration in a SQLite transaction. It does not delete existing CRM records. Keep a separate stopped-service backup before deploying as well.

For a consistent backup, stop the backend before copying `backend/data/crm.sqlite` (or the path configured by `SQLITE_DB_PATH`). Keep the backup outside the application directory. To restore or roll back, stop the backend, preserve the current file separately, restore the pre-upgrade backup to the configured path, and start the previous application version. Do not attempt to remove migration columns manually.

No PostgreSQL migration has been performed. Before production multi-user deployment, provision PostgreSQL and shared session storage, write and review an ID-preserving importer for every table, add composite tenant foreign keys and tenant indexes, back up SQLite, import in a maintenance window, compare per-tenant row counts and relationships, validate reports and permissions, then switch traffic. Keep SQLite unchanged until that verification succeeds; rollback by restoring the SQLite backup and prior application version.

## Current deployment limitations

- `sql.js` loads SQLite into process memory and writes the database file; multiple backend instances must not share this setup.
- Database-backed sessions persist across restarts of one instance, but there is no safe shared session service for horizontally scaled instances.
- Invitations and resends are emailed through configured SMTP; when SMTP is not configured, the owner/admin interface provides a link to share manually.
- Password reset requests use one-time, hashed tokens that expire after one hour, revoke existing sessions on completion, and require SMTP. Email-verification delivery is not implemented; accounts stay marked unverified.
- There is no platform-wide Super Admin console. The legacy Super Admin is migrated to an organization owner; workspace RBAC is enforced server-side.
- No browser automation or lint script is configured. Run the backend test suite and production frontend build before deployment.
