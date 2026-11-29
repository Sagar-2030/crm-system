# Customer Relationship Management System

A full-stack CRM built with React, Express, SQLite, bcrypt password hashing, and Recharts.

## Phase 8 workspace security

The app supports isolated organizations, organization memberships, invitations, workspace switching, and server-enforced owner/admin/sales roles. Browser authentication uses HttpOnly cookies and CSRF protection. SQLite stores tenant IDs on CRM records and persists sessions for a single backend instance.

The repository is not ready for multi-instance production deployment. Password reset uses configured SMTP; email verification delivery is not implemented. See DEPLOYMENT.md for the verified scope and limitations.

## Features

- Dashboard, leads, contacts, deals, tasks, calendar, pipeline, reports, and CSV workflows
- Workspace profile, member and invitation management, role changes, and account security settings
- Owner, Admin, Sales Manager, Sales Representative, and read-only Viewer roles enforced by the API

## Setup

Requirements: Node.js 18 or newer.

Install dependencies and copy the environment template:

    npm.cmd ci --prefix backend
    npm.cmd ci --prefix frontend
    Copy-Item backend/.env.example backend/.env

Set BOOTSTRAP_SECRET in backend/.env to a private random value of at least 32 characters. Generate one with:

    node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"

Start the backend and frontend in separate terminals:

    npm.cmd --prefix backend run dev
    npm.cmd --prefix frontend run dev

Open http://localhost:5173 and choose Set up the first workspace. This one-time setup is available only while the database has no users. Remove or rotate BOOTSTRAP_SECRET after setup. Existing installations should sign in with an existing account; migration version 4 creates a legacy workspace and assigns existing CRM records to it.

Optional demo data may be seeded only into an empty database. The seed command refuses to run if users already exist and does not clear records. Configure SEED_ADMIN_PASSWORD and SEED_DEMO_PASSWORD before running:

    npm.cmd --prefix backend run seed

To test invitations locally, you do not need to configure email: invite a member from **User management**, then copy the link shown and send it to them yourself. The link opens account creation with the invitation token already filled in.

To send invitations and password reset links automatically, configure Gmail SMTP in `backend/.env`: `SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=465`, `SMTP_SECURE=true`, `SMTP_USER` (your sending Gmail address), `SMTP_PASSWORD` (a Google App Password), and `SMTP_FROM` (the same Gmail address). Keep `CLIENT_ORIGIN=http://localhost:5173` for local testing and restart the backend. Google App Passwords require 2-Step Verification. Never commit your `.env` or App Password. Password reset links expire after one hour and can only be used once.

The demo seed admin can sign in as `admin@gmail.com` or with username `admin`; the password is the value of `SEED_ADMIN_PASSWORD`. Existing seeded admin records are updated to the Gmail address on startup if it is not already used by another account. The Vite development server proxies /api to http://localhost:5000. SQLite is stored in backend/data/crm.sqlite by default. See DEPLOYMENT.md for backup, migration, rollback, and production constraints.

## Workspace role matrix

| Capability | Owner | Admin | Sales Manager | Sales Representative | Viewer |
| --- | --- | --- | --- | --- | --- |
| Access active workspace records | All | All | All | Assigned/owned records | Read-only permitted views |
| Create and update CRM records | Yes | Yes | Yes | Yes, within record rules | No |
| Delete or bulk manage records | Yes | Yes | Yes | No | No |
| View reports and team analytics | Yes | Yes | Yes | No | No |
| Manage invitations and members | Yes | Yes | No | No | No |
| Grant Owner/Admin roles | Yes | No | No | No | No |
| Change workspace profile/status | Yes | Profile only | No | No | No |

These roles apply within a workspace. There is no platform-wide Super Admin console in this phase. The API enforces membership, role, and record access; hidden frontend controls are not the security boundary.

## API overview

Browser sign-in uses HttpOnly cookies. Unsafe cookie-authenticated requests require the X-CSRF-Token header. Legacy bearer authentication is disabled by default and must remain disabled in production.

- Authentication: login, email-based password reset, invitation-based signup, one-time bootstrap, current user, logout, logout-all, password change, account deactivation
- Organizations: list/create workspaces, switch current workspace, update profile/status, list members, invite/resend/revoke/accept/reject invitations, update roles, and remove members
- CRM: leads, contacts, deals, pipelines, tasks, dashboard, reports, and workspace settings
## Project structure

```
crm-system/
Ã¢â€Å“Ã¢â€â‚¬Ã¢â€â‚¬ backend/
Ã¢â€â€š   Ã¢â€Å“Ã¢â€â‚¬Ã¢â€â‚¬ server.js
Ã¢â€â€š   Ã¢â€â€Ã¢â€â‚¬Ã¢â€â‚¬ src/
Ã¢â€â€š       Ã¢â€Å“Ã¢â€â‚¬Ã¢â€â‚¬ config/        db connection, shared constants (roles, stages, sources)
Ã¢â€â€š       Ã¢â€Å“Ã¢â€â‚¬Ã¢â€â‚¬ models/        User, Lead, Contact, Task, Activity
Ã¢â€â€š       Ã¢â€Å“Ã¢â€â‚¬Ã¢â€â‚¬ middleware/    auth (JWT + roles), error handling
Ã¢â€â€š       Ã¢â€Å“Ã¢â€â‚¬Ã¢â€â‚¬ controllers/   auth, user, lead, contact, task, dashboard, report
Ã¢â€â€š       Ã¢â€Å“Ã¢â€â‚¬Ã¢â€â‚¬ routes/
Ã¢â€â€š       Ã¢â€Å“Ã¢â€â‚¬Ã¢â€â‚¬ utils/         helpers (validation, record-level access, pagination)
Ã¢â€â€š       Ã¢â€â€Ã¢â€â‚¬Ã¢â€â‚¬ seed.js        demo data
Ã¢â€â€Ã¢â€â‚¬Ã¢â€â‚¬ frontend/
    Ã¢â€â€Ã¢â€â‚¬Ã¢â€â‚¬ src/
        Ã¢â€Å“Ã¢â€â‚¬Ã¢â€â‚¬ pages/         Login, Dashboard, Leads, LeadDetail, Contacts, Pipeline, Tasks, Reports, Users
        Ã¢â€Å“Ã¢â€â‚¬Ã¢â€â‚¬ components/    Layout, shared UI
        Ã¢â€Å“Ã¢â€â‚¬Ã¢â€â‚¬ AuthContext.jsx
        Ã¢â€â€Ã¢â€â‚¬Ã¢â€â‚¬ api.js         axios instance, constants, formatters
```

## Testing checklist (from the synopsis, Chapter 14)

Run these manually with the seeded accounts, or with Postman, and record the observed results for your report.

1. Login with valid credentials creates a session; a wrong password is rejected (401).
2. Calling a protected API without a token returns 401.
3. An agent calling `POST /api/users` or `GET /api/reports/overview` gets 403.
4. An agent opening another agent's lead (`GET /api/leads/:id`) gets 403.
5. Manager creates a lead, assigns it to an agent, and creates a follow-up task.
6. Lead search and stage/source filters return matching records.
7. Agent logs a note and moves the lead from New to Contacted; the activity timeline shows both entries.
8. Invalid data (bad email, unknown stage, missing title) returns a 400 with a clear message.
9. Dashboard counts match the stored leads and tasks; the report totals match the dashboard.
10. Check the layout at desktop and phone widths.

## Differences from the synopsis

- **bcryptjs** is used instead of native `bcrypt`. It uses the same algorithm and needs no compilation, which avoids install problems on Windows.
- **Plain CSS** is used instead of Tailwind/SCSS to keep the setup to `npm install` and `npm run dev`.
- **Nodemailer and Socket.IO** are not included. The synopsis lists them as optional, so they are left as future enhancements.
- A **Lost** stage is included alongside the four stages in the synopsis (the synopsis allows this in section 7.3).
- The **conversion rate** on the dashboard is Converted ÃƒÂ· (Converted + Lost), shown as "Ã¢â‚¬â€" until at least one lead has a final outcome.

## Before deploying

- Review [DEPLOYMENT.md](DEPLOYMENT.md) for bootstrap, backup, rollback, and production limits.
- Serve over HTTPS and restrict CLIENT_ORIGIN to the exact frontend origin.
- Keep ALLOW_LEGACY_BEARER disabled in production.
- SQLite sessions persist for one backend instance; configure shared PostgreSQL/session infrastructure before horizontal scaling.
- Password reset email requires configured SMTP; email-verification delivery is not implemented yet.
