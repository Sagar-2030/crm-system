# Phase 5 Implementation Report

## Summary

Phase 5 adds persistent deal management alongside the existing lead and contact workflows. Deals are separate records linked directly to contacts, users, pipelines, and pipeline stages. No Company entity was added because the existing CRM has no Company model.

The existing lead board remains available at `/lead-pipeline`. `/pipeline` now opens the deal Kanban board, and `/deals` opens the deal list.

## Database and migration

- Added `pipelines`, `pipeline_stages`, `deals`, `deal_stage_history`, and `deal_activities` tables to the existing SQLite schema.
- Added nullable `tasks.deal` with `ON DELETE SET NULL` and an index. Existing tasks are retained.
- Added a version column to deals for optimistic stage updates.
- Added idempotent migration records in `schema_migrations` for `deals_and_pipelines` and `deal_optimistic_version`.
- Initialized a deterministic default Sales pipeline with New, Contacted, Qualified, Proposal, Negotiation, Won, and Lost stages.
- Added foreign keys for deal contacts, owners, pipelines, stages, creators, stage history, and activities. Deal history and activities cascade with deal deletion; linked tasks are retained and unlinked.
- Added transaction support for deal creation, stage changes and their audit entries, pipeline creation, stage configuration, and deal deletion.
- Updated the shared SQL model adapter to honor model field aliases on database reads and writes.

Frequently used queries have indexes for deal owner, pipeline and stage, contact, stage history, deal activities, and tasks linked to deals.

## API

All endpoints below require authentication unless identified as manager-only.

| Endpoint | Access | Purpose |
| --- | --- | --- |
| `GET /api/pipelines` | Authenticated | List pipelines and ordered stages |
| `POST /api/pipelines` | Manager | Create a pipeline with standard stages |
| `POST /api/pipelines/:id/stages` | Manager | Add a stage while keeping Won and Lost at the end |
| `PATCH /api/pipelines/:id/stages/configuration` | Manager | Atomically configure stage names, probabilities, colors, and order |
| `PATCH /api/pipelines/:id/stages/order` | Manager | Reorder stages |
| `PATCH /api/pipelines/:id/stages/:stageId` | Manager | Update an individual stage |
| `GET /api/deals` | Authenticated | Search, filter, sort, and paginate deals |
| `POST /api/deals` | Authenticated | Create a deal |
| `GET /api/deals/board` | Authenticated | Load a pipeline board with stage totals and next activities |
| `GET /api/deals/:id` | Deal owner or manager | Load deal profile, activities, history, and accessible tasks |
| `PATCH /api/deals/:id` | Deal owner or manager | Update deal fields and manager-controlled ownership |
| `PATCH /api/deals/:id/stage` | Deal owner or manager | Persist a stage transition with concurrency checking and audit history |
| `POST /api/deals/:id/activities` | Deal owner or manager | Add a note, call, email, or meeting log |
| `DELETE /api/deals/:id` | Manager | Delete a deal while preserving and unlinking its tasks |
| `POST /api/deals/bulk/delete` | Manager | Delete up to 100 selected deals |
| `GET /api/deals/analytics` | Manager | Return date-filtered deal forecast and performance data |
| `POST /api/tasks` and `GET /api/tasks?deal=:id` | Authenticated | Create and list deal-linked follow-up tasks |

Deal listing supports search, pipeline, stage, status, owner, currency, expected-close range, sorting, and pagination.

## Pipeline and Kanban

- The board shows stage probability, deal count, and amounts grouped by currency.
- Deal cards show contact, amount, owner, close date, weighted forecast for open deals, and the next accessible task when available.
- Dragging a card calls the stage API. The UI updates optimistically and rolls that deal back if the request fails. The API uses a version check to reject stale concurrent updates.
- Won and Lost remain terminal outcomes for agents; managers can correct or reopen closed deals.
- Managers can create pipelines, add open stages, and configure stage order, probability, and color. Won and Lost stages remain after open stages.
- Mobile layouts use a horizontally navigable board and a stage selector on each deal card. Deal details also provide a stage selector.

## Deal profiles and activities

The deal profile shows deal value, status, stage, contact, owner, close date, overview fields, description, notes and interaction timeline, tasks, and stage history. Notes, calls, emails, and meetings are persistent deal activities. Follow-ups and reminders use the existing task system with a deal relationship.

The initial history entry records the stage a deal was created in. Later stage transitions record previous stage, new stage, user, and timestamp. No earlier transitions are invented for lead or contact records that predate deals.

## Forecasting and analytics

- Weighted open value is `amount × probability / 100`.
- Open, Won, and Lost amounts are grouped by currency; no cross-currency sum or conversion is performed.
- Won revenue only includes records whose status is Won. Forecast values are labeled separately from actual Won value.
- Analytics include stage value and count, Won versus Lost outcomes, win rate (`Won / (Won + Lost)`), average deal size, average Won deal size, sales-cycle duration where timestamps exist, expected closing by month, deals closing in 30 days, and owner performance.
- Report date filters use expected close dates.

## Security and validation

- Agents can access and update deals they own. Managers and superadmins can access all deals.
- Deal ownership defaults to the acting agent. Only managers can assign another owner or leave a deal unassigned.
- Deal contacts must exist and be accessible to the acting user. Pipeline and stage references are checked server-side, including that a stage belongs to the selected pipeline.
- Amount, probability, currency shape, date, priority, stage outcome, lost reason, and activity input are validated by the API.
- Only managers can delete deals, bulk delete, create pipelines, or configure stages. Only managers can move an already closed deal to a different outcome.
- Deal stage changes use parameterized SQL and optimistic version matching. The deal update, stage history, and stage activity record are committed together.

## Files added or updated for Phase 5

- Backend: `server.js`, `src/config/db.js`, `src/controllers/dealController.js`, `src/controllers/pipelineController.js`, `src/controllers/taskController.js`, `src/models/Deal.js`, `DealActivity.js`, `DealStageHistory.js`, `Pipeline.js`, `PipelineStage.js`, `Task.js`, `sqlModel.js`, `src/routes/deals.js`, and `src/routes/pipelines.js`.
- Backend integration coverage: `tests/deals-api.test.js`.
- Frontend: `src/App.jsx`, `src/components/Layout.jsx`, `WorkspaceToolbar.jsx`, `src/components/reports/DealAnalytics.jsx`, `src/pages/Deals.jsx`, `DealPipeline.jsx`, `DealDetail.jsx`, `Deals.css`, `Reports.jsx`, `Dashboard.jsx`, `Tasks.jsx`, `src/dealBoardState.js`, and `src/dealBoardState.test.js`.

## Verification

- `node --test backend/tests/deals-api.test.js` — passed, 8 integration subtests. The suite starts from a temporary pre-Phase-5 SQLite database and covers migration/data preservation, create/edit/list, contact association, stage transitions and history, stale update rejection, task links, board totals, notes, forecasting by currency, pipeline configuration, invalid relationships, authorization, and deletion behavior.
- `node --test frontend/src/dealBoardState.test.js` — passed, 2 tests for optimistic moves and failed-update rollback without clobbering a concurrent move.
- `npm run build` in `frontend` — passed with Vite production build.
- `node --check` for changed backend JavaScript files and `git diff --check` — passed.
- Playwright, `@playwright/test`, and Puppeteer are unavailable in the workspace, so browser-driven layout and drag gesture testing could not be run.

## Known limits

- Currency values are stored and reported separately. The API validates a three-letter code but does not perform exchange-rate conversion or accounting reconciliation.
- No Company entity exists; deals link directly to contacts.
- Historical stage transitions before a deal is created in Phase 5 are unavailable by design.
- Stage and pipeline deletion are not exposed, which preserves existing deal and history references.
- Responsive behavior is implemented in the layouts and styles, but no browser screenshot or real-device visual check was possible without a browser test dependency.

Phase 6 has not been started.
