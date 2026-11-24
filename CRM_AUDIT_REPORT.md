# CRM Audit Report

**Audit date:** 21 November 2026  
**Scope:** Read-only inspection of the current working tree, public competitor materials, production build, backend syntax, and local HTTP health.  
**Change boundary:** No application source, styles, backend behavior, or schemas were changed for this audit. This report is the only file added.

## 1. Executive summary

The repository contains a working React/Vite and Express CRM prototype with a persistent local SQLite file, JWT authentication, three application roles, lead/customer/task workflows, an opportunity pipeline, reports, CSV transfer, global search, task notifications, and light/dark appearance. The current interface is cohesive and more complete than a dashboard-only mockup. Existing interactions use the API for record writes and most of the main views have useful filters, detail pages, or empty states.

The main architectural boundary is that this is a **single-workspace lead-and-contact CRM**, not yet a multi-tenant commercial CRM with separate Company, Deal, Activity, or Calendar entities. Leads also carry opportunity value, probability, close date, and pipeline stage. Contacts carry a free-text organization. Calls, emails, and meetings are mostly logged as activity entries or represented by task types. That works for the current prototype, but it limits relationships, reporting, and future integrations.

Three decisions should precede a public production launch:

1. Public signup grants the first account `superadmin` and later accounts `agent`; it has no invite or email-ownership verification flow. The first-user check and insert are separate operations, so simultaneous first registrations can race.
2. User and record access is organized around one global workspace. This does not provide tenant isolation if the product is intended to host separate customer organizations.
3. The checked-in working tree has no Vercel deployment manifest or API adapter, while the current storage implementation reads a SQLite database into process memory and writes a local file. This is suitable for local development, but is not a durable, multi-instance serverless storage strategy.

The app builds successfully. The backend JavaScript files pass syntax checks. The running API health endpoint responds `ok`, and Vite serves the nested `/tasks` route with HTTP 200. No Playwright/Puppeteer package or browser tool is available, and there is no lint or automated test script, so this audit did not verify every workflow in a real browser.

## 2. Repository and architecture overview

### Frontend

- React 18 with Vite; client routing uses React Router 6 in `frontend/src/App.jsx`.
- `frontend/src/main.jsx` mounts `BrowserRouter`, `AuthProvider`, and `ToastProvider`.
- Protected application routes render `Layout`, which contains the sidebar, `WorkspaceToolbar`, and nested route outlet. Reports are lazy-loaded.
- Shared UI primitives in `frontend/src/components/ui.jsx` include `Modal`, `Field`, `Alert`, `Empty`, `Pager`, and `StageBadge`.
- API requests use a shared Axios instance in `frontend/src/api.js`. A request interceptor attaches the bearer token; a 401 response clears local storage and redirects to sign-in.
- Auth session state is held in React context. The JWT is stored in `localStorage` as `crm_token`.
- Charts use Recharts and icons use Lucide. State management is mostly page-local React state; there is no larger server-state/cache library.
- Styling is plain CSS in one large `frontend/src/index.css` file. The code includes responsive breakpoints, theme variables, and many page-specific classes.

### Backend and API

- Node.js CommonJS Express application in `backend/server.js`; controllers, route registration, middleware, shared helpers, and config are under `backend/src/`.
- Helmet, JSON body size limit, CORS/origin checks, centralized error handling, and rate limits on login and signup are present.
- JWT middleware reloads the user from storage for each protected request and checks account status and `tokenVersion`. Role checks are enforced on the server, not only in React.
- Main route groups: `/api/auth`, `/api/users`, `/api/leads`, `/api/contacts`, `/api/tasks`, `/api/dashboard`, `/api/reports`, and `/api/settings`.
- Production and dev scripts exist for the backend; the frontend has `dev`, `build`, and `preview`. There is no lint/test script in either package manifest.

### Database and data model

The repository currently uses `sql.js` (SQLite compiled to WebAssembly), not MongoDB/Mongoose. The current schema in `backend/src/config/db.js` creates these tables:

| Table | Purpose / relationships |
| --- | --- |
| `users` | Accounts, roles, password hashes, token version, active state, team profile and sales target |
| `leads` | Prospect/company text, source, stage, estimated deal value, probability, close date, owner and creator |
| `contacts` | Customer/prospect/partner profiles; organization is text; optional lead link, owner, LTV and MRR |
| `tasks` | Follow-up, meeting, call or email task; linked to a lead and assigned user |
| `activities` | Lead timeline entries |
| `contact_activities` | Contact timeline entries |
| `purchases` | Manually entered contact purchases |
| `workspace_settings` | One workspace identity and reporting preference record |

There are no dedicated `workspaces`, `companies`, `deals`, or calendar-event tables. Foreign keys exist for primary relationships and indexes cover common owner/stage/lead/contact references. Email, phone, notes, and free-text organization searches are not backed by dedicated search indexes.

The custom persistence layer in `backend/src/models/sqlModel.js` presents a small Mongoose-like API over SQLite. It imports the database into process memory and exports/writes the complete database file on each write query. There is no visible schema migration/version framework or transaction wrapper around multi-record controller workflows.

### Routes, auth and access control

| Frontend route | Access / page |
| --- | --- |
| `/login` | Public sign-in and signup |
| `/` | Authenticated dashboard |
| `/leads`, `/leads/:id` | Leads list and lead detail |
| `/contacts`, `/contacts/:id` | Customers/contacts list and contact detail |
| `/pipeline` | Lead-backed Kanban/table pipeline |
| `/tasks` | Task list and calendar view |
| `/reports` | Manager/superadmin reports |
| `/users` | Manager/superadmin user management |
| `/settings` | Profile, password and manager workspace settings |

`/companies`, `/deals`, `/activities`, and a standalone `/calendar` route do not exist. The task page provides the calendar view.

Backend access uses `superadmin`, `manager`, and `agent`. Leads are globally visible to managers and scoped to assigned agent for agents. Contacts are globally visible to managers and scoped to records created by the agent or linked to the agent’s leads. Tasks are scoped by assignment for agents. Reports and user management require manager-or-higher access. This is user/record scoping within one CRM, not workspace/tenant scoping.

### Deployment configuration

- `frontend/vite.config.js` proxies `/api` to port 5000 during local development and configures output chunking.
- The documented local setup uses `backend/data/crm.sqlite` and two dev servers.
- At audit time, there is no `vercel.json` in the working tree and no `api/` handler file. Git status reports `D vercel.json` and `D api/[...path].js` relative to HEAD.
- There is no Docker/Compose, CI workflow, deployment adapter, production SPA rewrite configuration, or hosted-database setup in the enumerated repository files.
- `.gitignore` excludes environment files, `.vercel`, `.vite`, build output, and SQLite files.

## 3. Existing feature inventory

| Area | Verified implementation |
| --- | --- |
| Authentication | Login by username/email; public Gmail-only signup; bcrypt hashing; JWT; change password; login/signup rate limits |
| Dashboard | API-backed lead/customer/contact counts, booked revenue, MRR, retention, pipeline/weighted forecast, conversion, tasks, meetings, activity feed, recent customers, six-month revenue chart |
| Leads | Search, stage/source/priority/owner filters, pagination, sort, CSV import/export, detail edit, assignment, stage change, conversion, activities and related tasks |
| Contacts/customers | Search, category/status/owner filters, sort, pagination, CSV import/export, create/edit/delete, profile, tags/notes, linked lead, contact activity, manual purchase history |
| Pipeline | Lead-backed drag/drop stage changes with optimistic rollback, table view, stage count/value summary |
| Tasks | Search, status/overdue filters, paginated list, create, status update, manager delete, date-filtered month calendar |
| Search and notifications | `Ctrl+K` workspace search across accessible leads, contacts, tasks and manager-visible users; overdue/upcoming task alert popover |
| Reports | Manager-only date filters, source/stage/monthly/customer/revenue and team-target reports, CSV team export, print/save PDF |
| Settings | User name, password, company/workspace fields, currency and timezone |
| User management | Create accounts, role assignment within permissions, sales target, enable/disable |
| Appearance | Sidebar collapse, light/dark toggle, responsive navigation treatment, saved local preferences |

## 4. Module-by-module audit

### Dashboard

**Existing:** A responsive overview uses `/api/dashboard` data for KPI summaries, pipeline stage distribution, weighted forecast, upcoming follow-ups and meetings, recent activity, and recent customers. The revenue chart is based on converted leads, not sample chart data. Initial loading skeleton and API error/retry state are present.

**Quality:** Strong hierarchy and coherent panel style. Header, compact KPI presentation, chart, pipeline, task summaries, activity and customer panels provide useful entry points.

**Gaps / risks:** Metrics depend on data semantics that are tied to the current lead-as-deal model. “Customer retention” and revenue are calculated from available status/conversion fields, not a full renewal or accounting ledger. No previous-period comparison is shown for most metrics; no drill-down filters or dashboard personalization. The chart and KPIs have not been visually checked at mobile/tablet sizes.

**Recommendation:** After entity and metric definitions are agreed, make every KPI drill into a filtered source list; add date range and role scope to the dashboard contract; document metric formulas.

### Contacts and customers

**Existing:** One list combines contacts and customer records. It supports search, category/status/owner filters, sorting, pagination, create/edit/delete, and CSV import/export. Detail view shows profile, organization text, owner, tags, internal notes, linked lead, communication entries and manual purchases.

**Quality:** Useful detail page and meaningful empty/error messages; filters are practical. The list is a dense table and must horizontally scroll for its many fields on narrow screens.

**Gaps / risks:** No separate organizations/companies, no contacts bulk selection/actions, no saved views, configurable columns, attachments, linked deals, associated tasks, or last-contacted field. Detail page has interaction/purchase forms but no clear edit-profile action; edit is initiated from the list. The customer import workflow is present and routes to a backend import handler.

**Recommendation:** Define Person and Organization separately, then show associated leads/deals/tasks and last activity on a 360-degree profile. Add saved filters, configurable columns, safe bulk operations, and explicit record edit actions.

### Companies

**Existing:** Not a standalone module. `organization` is a string on leads and contacts; settings store the CRM workspace’s company identity.

**Quality / integration:** Organization can be searched and shown in tables/details but has no company ID, company route, owners, relationships or company timeline.

**Recommendation:** Add an Organization entity and relationship keys only after a migration plan; preserve current organization text by mapping distinct names and resolving duplicates.

### Leads

**Existing:** Paginated list, search, stage/source/priority/owner filters, sorting, CSV import/export, detail edit, assignment, stage changes, conversion to customer, task creation, and timeline entries. The backend validates key enumerations, email, probability, monetary value, IDs and role-based access.

**Quality:** Good end-to-end prospect workflow, list/detail split, visible score and conversion action. Imports include row-level errors and duplicate-email checks.

**Gaps / risks:** No list bulk assignment/delete, saved views, last activity/follow-up columns, or company/contact association picker. Lead score is a fixed heuristic calculated from field presence, source, stage, deal value and close date; it is not a learned propensity model. The pipeline board endpoint caps records at 500, so the board and lead/contact/task selection lists can omit later records.

**Recommendation:** Keep score provenance explicit; add activity-based follow-up indicators and saved filters; replace the 500-record convenience endpoint with bounded board filtering/pagination.

### Deals and sales pipeline

**Existing:** There is no Deal model or deal route. Leads carry `dealValue`, `probability`, `expectedCloseDate`, priority and stages. The pipeline page displays those lead records, supports drag/drop with API persistence/rollback, stage selection, a table view and stage value summaries.

**Quality:** The Kanban interaction is tangible and the table view helps scan opportunity fields.

**Gaps / risks:** Prospect and qualified opportunity lifecycles are conflated. `Converted` and `Lost` are both lead stages; a converted lead remains a converted lead and appears in the pipeline board. No independent deal title, multi-pipeline configuration, linked person/company, product, close reason, stage duration, next activity priority, deal detail page, or stage history chart is modeled.

**Recommendation:** Treat the current lead-based pipeline as a prototype. Design a Deal/Opportunity entity linked to a person, organization, lead and activities; distinguish open stages from won/lost outcomes; migrate values without dropping existing lead records.

### Activities and tasks

**Existing:** Lead and contact timelines accept notes/calls/emails/meetings. Tasks are searchable, assigned, due-dated, prioritized, status-tracked, and optionally linked to leads. A month calendar view uses server-side date filters. Notifications cover overdue and next-seven-day tasks.

**Quality:** Action flows are direct and API-backed. Alert/error states and task empty states exist.

**Gaps / risks:** “Email” and “Meeting” are log/task types; there is no sending, invitation, calendar sync, attendee, start/end time, recurrence, reminder configuration, or integration. Tasks can link only to leads, not contacts, companies or deals. Manager update API supports more fields than the task list UI exposes; there is no general task edit form. Calendar cells display task chips but do not open task details or support drag-rescheduling.

**Recommendation:** Model Activity once with type, due/start/end, owner, completion and polymorphic associations. Add accessible task detail/edit and calendar actions; integrate external calendars only after identity and sync behavior is specified.

### Reports and analytics

**Existing:** Manager-only reports use date filters and API-backed source conversion, stage counts/value, lead/customer/revenue monthly aggregations and per-user leads/conversions/revenue/targets/tasks. Team CSV export and print are available.

**Quality:** Charts use Recharts and data is not hardcoded. Report access is protected in Express and in React.

**Gaps / risks:** No report builder, saved report, export of all report tables, activity completion report, configurable date presets, or drill-through. “Won/lost” reporting maps to `Converted`/`Lost` lead stages. No e2e evidence that selected dates, access scoping, and each chart agree with underlying records.

**Recommendation:** Establish deal and activity definitions first; then add named date presets, consistent drill-through, export for each report, and formula tests for revenue/conversion.

### Settings and user management

**Existing:** Profile name and password update; manager workspace name/site/support contact/currency/timezone; user creation, target, role and active status. Theme and sidebar preferences persist in local storage.

**Quality:** Role-specific controls are reflected in the page and backed by API authorization. Password input has strength/match hints.

**Gaps / risks:** No invitation, verification, reset-password workflow, MFA, session listing, audit log, granular permission sets or organization membership management. Workspace settings are a single global row. A manager can create agents, while superadmin can create the other defined roles.

**Recommendation:** Add invite/accept and ownership flows before exposing registration broadly; then define workspace membership, permission policies and audit events.

### Login and signup

**Existing:** Separate sign-in/sign-up modes, password visibility, frontend and backend `@gmail.com` validation for signup, minimum eight-character signup password, automatic sign-in, JWT session storage, bcrypt hashes and route guards.

**Quality:** Branded, responsive screen with visible validation/error feedback.

**Gaps / risks:** Gmail syntax does not verify mailbox ownership. First registration is elevated to superadmin by checking the total user count; subsequent public signups join the same global database as agents. Count and insert are not atomic. Tokens are in `localStorage`, so any successful same-origin script injection could access them. There is no account invite, email confirmation, recovery flow, MFA, or signup policy switch in settings.

**Recommendation:** Before a public launch, replace first-user bootstrap with a one-time setup/invite process; verify email or use trusted invites; make workspace membership explicit; review token storage and session lifecycle.

## 5. Competitor comparison matrix

This comparison uses public product pages and official help documentation, not private or authenticated competitor interfaces.

| Dimension | HubSpot CRM | Salesforce Sales Cloud | Pipedrive CRM | Current CRM, gap and recommendation |
| --- | --- | --- | --- | --- |
| Navigation | CRM object areas and reusable record views; object index pages support table/board view selection and saved views. [Docs](https://knowledge.hubspot.com/records/view-and-filter-records?x=0) | Sales Console brings accounts, contacts, leads and opportunities into tab/subtab navigation with workspace, highlights and related lists. [Docs](https://help.salesforce.com/s/articleView?id=sf.console_lex_sales_intro.htm&language=en_US&type=5) | Dedicated sales navigation exposes leads, deals, activities and insights. [Docs](https://support.pipedrive.com/en/article/activities) | Sidebar groups the existing modules; toolbar has global search, create and task alerts. No company/deal/activity destination, help center or workspace switcher. Define nav from the real entity model and role access. |
| Dashboard | Product framing is a connected customer platform spanning CRM workflows. [Product](https://www.hubspot.com/products/crm) | Sales Cloud describes shared customer context and coordinated sales work across the cycle. [Product](https://www.salesforce.com/sales/) | Insights has configurable filters, visual builder and table view across sales reports. [Docs](https://support.pipedrive.com/en/article/insights-feature) | Useful live KPIs, activity and task panels; report charts exist separately. Missing configurable dashboard, thorough drill-through, and consistency tests for metric definitions. |
| Contacts / companies | CRM records and saved views organize contact/company records; mobile docs describe cached contact, company and deal records. [Views](https://knowledge.hubspot.com/records/view-and-filter-records?x=0) [Mobile](https://knowledge.hubspot.com/records/access-records-offline-in-the-hubspot-mobile-app?k=EAIaIQobChMI5fTM-cmj9QIVVcmUCR07wQYrEAAYASAAEgIw-PD_D) | Contact Intelligence View combines filtering, aggregate activity indicators and contact actions. [Docs](https://help.salesforce.com/s/articleView?id=sales.contacts_intelligence_view.htm&language=en_US&type=5) | Contacts timeline combines people/organizations, open deals, email conversations, notes and activity history. [Docs](https://support.pipedrive.com/en/article/contacts-timeline) | Contact detail has useful notes, purchases and timeline, but organization is a string and no company record exists. Add Organization relationships and an activity/association overview. |
| Leads | HubSpot record lists/views support filters and actions on visible records. [Docs](https://knowledge.hubspot.com/records/view-and-filter-records?x=0) | Sales Console makes leads accessible alongside accounts, contacts and opportunities. [Docs](https://help.salesforce.com/s/articleView?id=sf.console_lex_sales_intro.htm&language=en_US&type=5) | Leads Inbox supports filters/search and conversion of qualified leads to deals. [Docs](https://support.pipedrive.com/en/article/leads-vs-deals) | Lead CRUD, CSV, assignment and conversion exist. No distinct deal conversion record, saved views or bulk list actions. Keep the prospect-to-opportunity transition explicit. |
| Pipeline / deals | CRM object records can be organized in views; exact workflow varies by product tier. [Docs](https://knowledge.hubspot.com/records/view-and-filter-records?x=0) | Opportunity records and configurable stages/paths support guided sales processes and stage-duration reporting. [Path docs](https://help.salesforce.com/s/articleView?id=sales.path_considerations_leads_opportunities_accounts.htm&language=en_US&type=5) | Kanban pipeline emphasizes stage movement, upcoming activities, card fields, sorting and filtering. [Pipeline](https://support.pipedrive.com/en/article/pipeline-view) [Cards](https://support.pipedrive.com/en/article/deal-card-customization-sorting) | Drag/drop, table mode, owner, value and close date work on leads. No Deal entity, multiple pipelines, next activity ranking, filters/sorts on board or won/lost records distinct from leads. Model deal lifecycle before expanding the pipeline UI. |
| Deal / contact detail and activity timeline | CRM record pages are part of the connected platform; public docs describe records and associations. [Product](https://www.hubspot.com/products/crm) | Record workspace and related lists; activity timeline presents tasks, events and emails on supported records. [Console](https://help.salesforce.com/s/articleView?id=sf.console_lex_sales_intro.htm&language=en_US&type=5) [Activities](https://help.salesforce.com/s/articleView?id=sales.activities.htm&language=en_US&type=5) | Deal detail includes linked contacts, history, stage progress, activities and notes. [Docs](https://support.pipedrive.com/en/article/deal-detail-view) | Lead/contact detail pages show notes and events but the data model splits lead and contact activity; no deal detail, files, emails or unified association history. Consolidate activity and linked-record context after model work. |
| Reporting | Saved views and object organization support recurring record workflows. [Docs](https://knowledge.hubspot.com/records/view-and-filter-records?x=0) | Salesforce reports and dashboards sit within the Sales Console toolset; official docs describe interactive dashboard filters/drill actions. [Components](https://help.salesforce.com/s/articleView?id=sf.lightning_page_components.htm&language=en_US&type=5) | Insights offers filters, visual builder, table review and linked-item reporting. [Docs](https://support.pipedrive.com/en/article/insights-feature) | Several manager reports and export/print are implemented. No reusable report builder, saved reports or activity-completion/lead-source drill-through across real deal entities. |
| Search | Index pages and CRM search support navigation among records; feature availability depends on product. [Views](https://knowledge.hubspot.com/records/view-and-filter-records?x=0) | Tabs, search and list views provide multiple record-finding paths. [Docs](https://help.salesforce.com/s/articleView?id=xcloud.basics_viewing_data.htm&language=en_US&type=5) | Search spans deals, leads, contacts, activities, organizations and files; results can be filtered by item type. [Docs](https://support.pipedrive.com/en/article/search-finding-what-you-need) | Ctrl+K search covers leads, contacts, tasks and manager-visible users. Companies, deal entity, timeline notes, purchases and files are absent. Extend only as the entity model grows. |
| Forms / bulk actions | Record index actions and saved views are documented; view and bulk behavior is subscription-dependent. [Docs](https://knowledge.hubspot.com/records/view-and-filter-records?x=0) | Console record highlights, related lists and tabs support contextual work. [Docs](https://help.salesforce.com/s/articleView?id=sf.console_lex_sales_intro.htm&language=en_US&type=5) | List views support adding, editing, filtering, sorting, deleting and bulk editing. [Docs](https://support.pipedrive.com/en/article/list-view) | Native forms, inline edits, confirmation dialogs, imports and exports exist. No bulk selection/operations; shared modal lacks focus trapping/restore; form field layout is dense on some pages. |
| Responsive experience | Mobile CRM app documents offline read-only access to recently viewed records. [Docs](https://knowledge.hubspot.com/records/access-records-offline-in-the-hubspot-mobile-app?k=EAIaIQobChMI5fTM-cmj9QIVVcmUCR07wQYrEAAYASAAEgIw-PD_D) | Official mobile Sales experience supports contacts, leads, opportunities and activity timeline. [Docs](https://help.salesforce.com/s/articleView?id=sf.sales_mobile_app.htm&language=en_US&type=5) | Official mobile app supports lead creation, filtering, detail and activity. [Docs](https://support.pipedrive.com/en/article/leads-on-mobile-app?category=mobile-apps) | CSS breakpoints and horizontal table/board scrolling are present, but there is no native mobile/offline behavior and no real-device/browser evidence in this audit. Test key workflows at phone/tablet widths before release. |

## 6. UI/UX audit

### Strengths

- Strong, consistent charcoal/navy sidebar, purple primary actions, restrained status colors, and shared surface/border styling.
- Navigation includes collapsible sidebar, grouped links, current-page highlighting, quick-create menu, breadcrumbs, global search shortcut, notifications and theme switch.
- Dashboard, lead detail, contact detail, and search include loading, error, or empty messaging; dashboard uses skeletons.
- Most forms use labels and native required/type constraints; key delete actions confirm before removal.
- Responsive CSS changes sidebar behavior, dashboard columns, topbar and login layout at defined breakpoints.
- Import/export and pipeline movements report failures through API errors; pipeline stage writes roll back optimistic UI on rejection.

### Issues and opportunities

- **Design tokens:** CSS has a small color/radius variable set, but spacing, typography, shadows and component heights are mostly hard-coded. A consistent 8px rhythm is not enforceable.
- **Typography:** `Inter` is named in the CSS stack but is not bundled/loaded in the repository; rendering uses a system fallback if Inter is unavailable. Some dashboard/auth secondary text is 8–10px, which is small for dense, high-contrast work.
- **Visual density:** contacts/leads/reports tables expose many columns and require horizontal scrolling; no column chooser, responsive card alternative or bulk selection exists.
- **Hierarchy:** many content sections use cards; standard page headers and toolbar patterns are not centralized across all pages. Dashboard is notably more designed than secondary CRUD pages.
- **Status colors:** pipeline and task semantic colors are clear but stage colors span several hues; consolidate around neutral stage treatment plus meaningful positive/negative status.
- **Loading states:** Dashboard has a skeleton; detail views have loading text. List views often initially render an empty state before the first request completes. Reports/users have no consistent page skeleton.
- **Dialogs/accessibility:** Shared modal exposes `role="dialog"` and `aria-modal`, but no visible focus trap, focus return, Escape handling or title-to-dialog `aria-labelledby`. Icon controls often have labels, but form errors are not consistently associated with inputs.
- **Responsive verification:** CSS includes breakpoints around 520, 860, 900 and 1160 pixels, but no screenshot or interactive test was possible. The horizontal seven-column pipeline and wide tables may require side-scrolling on mobile by design.
- **Calendar:** Month display is real task data, but task chips are display-only; users cannot open/edit/reschedule an item directly from a day cell.
- **Utility affordances:** There is no Help link or contextual product guidance; no keyboard shortcut reference beyond the search hint.

## 7. Technical audit

### Verified positively

- Frontend production build completed successfully with Vite. Largest generated chunk is the charts chunk at approximately 408 kB uncompressed, below the configured 700 kB warning threshold.
- `node --check` passed on the server and all backend controllers inspected.
- Local `GET /api/health` returned `{ "status": "ok" }`; Vite returned HTTP 200 for `/tasks`.
- Backend uses parameterized SQL bindings, password hashes, foreign keys, server-side role gates, record-level lead/contact/task scoping, centralized errors, Helmet, and bounded JSON payload size.
- Lead, contact and task controllers validate important enums, emails, numeric bounds and IDs. Search terms are regex-escaped.

### Findings

1. **Public signup / bootstrap policy:** first-account role is decided by `User.countDocuments()` then a separate insert. No email verification or invite proof exists. This is not a safe public SaaS bootstrap flow.
2. **No tenant boundaries:** the schema has no workspace foreign key on users or records. Managers see global tables; an account is not isolated by customer organization.
3. **Storage/deployment mismatch risk:** sql.js keeps the DB in process memory and serializes it to one local file on writes. This can lose or fork data on ephemeral/multi-instance hosts and rewrites the entire DB per mutation. No Vercel handler/config or production storage adapter is present in the worktree.
4. **No transaction boundary:** conversion and delete operations touch multiple models through separate writes. A failure between writes can leave partially updated lead/contact/task/activity state.
5. **No migration framework:** startup uses `CREATE TABLE IF NOT EXISTS`; there is no migration history or schema upgrade path. Production schema changes need tested, reversible migrations and backups.
6. **Bounded board cap:** `/api/leads/board` hard-limits to 500 rows and is reused by pipeline and related-record selectors. Larger workspaces silently see a partial set.
7. **Validation consistency:** the controllers do meaningful validation, but field-length and cross-field constraints are not uniformly declared at the storage layer. Several records have only controller-level checks; no shared schema/contract test suite is present.
8. **API docs drift:** README’s public/protected-route description lists login as the sole unauthenticated route, but signup is also public. The API overview omits signup and some implemented import/profile actions.
9. **Test/lint gap:** no Playwright, Puppeteer, Jest, Vitest or ESLint package was resolvable; package scripts have no lint/test command. No automated route/permission/CRUD regression suite is checked in.
10. **Session storage:** bearer JWT is held in `localStorage`. This is simple for the prototype but increases token exposure if a same-origin script injection occurs. No refresh-token rotation, MFA, email verification, session view or audit log is provided.
11. **Scalability / query cost:** dashboard/report endpoints compute multiple aggregates; free-text search scans and regex-filters common fields; the board loads up to 500 populated leads. Query plans/load limits are not benchmarked.
12. **Build/deploy coverage:** build succeeds, but this does not prove deep-link refresh, API routing, persistent storage, CORS/proxy handling or deployment in a production host. Only Vite dev routing was smoke-checked.

### Dependency review

Frontend runtime dependencies (`axios`, React, React DOM, React Router, Lucide, Recharts) are used by source imports. Backend dependencies (Express, CORS, Helmet, rate limiter, JWT, bcryptjs, dotenv, sql.js) are used by the current server/storage/auth paths. No obvious unused top-level dependency was confirmed from source inspection. No lint, test, browser automation or database migration dependency exists.

## 8. Priority list

Priority definitions assume the stated direction is a commercial, internet-accessible product. Items tagged **conditional** become blockers if the app remains local/internal only.

### P0 — Resolve before public production deployment

- **P0: Replace open superadmin bootstrap.** Disable public signup by default or require a one-time setup token/invitation; make bootstrap atomic; verify email ownership if email signup remains.
- **P0: Decide tenancy.** If multiple customer businesses share a deployment, add workspace ownership and enforce it in every list/detail/search/report path before launch. If it is a single-company CRM, restrict signup to admin-created invites and document that boundary.
- **P0 (conditional): Production persistence and routing.** Select durable shared storage, implement backups and deployment routing/fallbacks, and verify restart/instance behavior. Current local-file sql.js design and missing Vercel configuration do not establish a production persistence guarantee.

### P1 — High priority for reliable team workflows

- Add a versioned database migration plan, transaction handling for conversion/deletion and rollback/backup recovery.
- Model Organizations and Deals as records and give activities/task records explicit associations; migrate lead data without losing current customer history.
- Remove silent 500-board truncation; add server-side board filters, limits/pagination and counts.
- Close authentication gaps: invitation/verification/recovery, clear account ownership, password policy consistency and session lifecycle.
- Add API contract/integration tests for role matrix, record scopes, conversions, imports, reporting formulas and error cases.
- Add proper loading states, accessible modal focus behavior and mobile/tablet browser verification.

### P2 — Improve operational efficiency and reporting

- Saved views/filters, custom columns, bulk selection and bulk owner/status actions.
- Link tasks and interactions to contacts, organizations and deals; expose next/overdue activity priority in pipeline cards.
- Expand reports with deal conversion, activity completion, closed/won/lost and reusable date presets; enable consistent drill-through and exports.
- Add user audit history, workspace preferences, role policy management and contextual help.

### P3 — Visual polish after interaction and model work

- Establish full spacing/type/elevation tokens and a bundled font strategy.
- Increase minimum text sizes and tune table density/column priority.
- Replace blanket card usage with purposeful list/panel hierarchy; standardize page headers, forms and empty-state patterns.
- Refine mobile pipeline/calendar interaction and validate color contrast and dark theme for all states.

## 9. Recommended design system

Do not begin by changing page-specific colors. First define and document:

- **Tokens:** semantic background/surface/text/muted/border/primary/success/warning/danger colors for light and dark themes; spacing scale; typography scale; radii; shadows; focus rings; table heights.
- **Typography:** bundle a licensed font or explicitly adopt the system stack; set readable body/label/helper minimums and numeric styles for money/metrics.
- **Shared components:** `AppShell`, `PageHeader`, `Toolbar`, `DataTable`, `FilterBar`, `FormField`, `Modal/Drawer`, `StatusBadge`, `Toast`, `Skeleton`, `EmptyState`, and accessible pagination.
- **Interaction rules:** loading/empty/error/success states; keyboard/focus behavior; confirmations; unsaved edits; optimistic update and rollback behavior.
- **Responsive rules:** navigation at phone/tablet/desktop, prioritized table fields, pipeline column strategy, calendar day interactions and no accidental clipped controls.
- **Data language:** consistent names for lead, customer, company, deal, activity, task, won/lost, revenue and conversion after product/data-model decisions are made.

## 10. Recommended implementation roadmap

### Phase 2 — Design system and application shell (next, after approval)

1. Confirm single-workspace versus multi-tenant product boundary, signup policy, and terminology for Lead/Deal/Customer/Organization.
2. Create tokens and component specs from the existing visual direction; define accessibility and responsive acceptance rules.
3. Refactor shared shell/navigation, breadcrumbs, quick create, help/profile area and empty/loading/error/toast components without changing API contracts.
4. Standardize page headers, filter bars, data tables, forms and dialogs; add focus management and keyboard behavior.
5. Validate shell and shared components on desktop/tablet/phone with a real browser and capture before/after views.

### Later phases

6. Plan reversible schema migrations, transactions, tenant scoping (if needed), Organizations, Deals and unified activity associations.
7. Build customer/contact and lead/deal workflows on the finalized entities, including saved views, bulk actions and import/export.
8. Improve pipeline and task/calendar around stage history, next activities and deal-linked work.
9. Rebuild dashboard/report contracts with documented metrics and drill-through.
10. Add automated API/UI/security regression coverage, run responsive/accessibility checks, and verify persistence plus deep-link routing on the chosen production host.

**Approval gate:** Phase 2 has not started. Wait for explicit approval before making redesign changes.

## 11. QA and audit limitations

- Frontend `npm run build`: **passed**.
- Backend syntax checks (`node --check` on server and inspected controllers): **passed**.
- Running API `/api/health`: **passed**, returned `ok`.
- Vite nested route `/tasks`: **HTTP 200**. This tests the dev server fallback only, not production hosting.
- Lint: **not run**; no lint script/dependency is available.
- Playwright/Puppeteer: **unavailable**; no screenshots or private UI inspection were performed.
- CRUD/auth/permission scenarios: **not run end-to-end**. The README contains a manual test checklist, but it is not evidence that those cases pass.
- No destructive commands, seed run, data migration or database writes were performed for this audit.

### Working-tree note

At audit time, `git status` shows many pre-existing modified files, two deleted deployment/API files (`vercel.json` and `api/[...path].js`), and an untracked `backend/src/models/sqlModel.js`. The report describes the current working tree, not a clean committed revision. Those changes were not made during this audit; review them against the intended branch before treating the repository state as a release candidate.

