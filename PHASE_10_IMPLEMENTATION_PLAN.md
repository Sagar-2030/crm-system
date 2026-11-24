# Phase 10 Implementation Plan

## Audit findings

- The app is React/Vite with an Express API and `sql.js` backed SQLite. Database transactions exist, but there is no background worker, durable queue, or multi-process-safe database.
- Phase 8 tenant context is enforced in the model layer and organization roles are available on authenticated requests. Audit events are stored. OAuth, integrations, workflows, outbound webhooks, API keys, and billing/entitlements are absent in source.
- Phase 9 report is missing, so no subscription entitlement implementation can be verified. Do not infer one exists.
- Google/Microsoft/WhatsApp credentials are not present in the application configuration. Provider connections must remain visibly unconfigured until credentials and authorization exist.
- The working tree already contains extensive uncommitted Phase 8 changes (including deletion of the deployment adapter). Preserve all of them.

## Implementation sequence

1. Add additive, tenant-owned persistence for integration connection metadata, workflow definitions/versions/executions, webhook endpoints/deliveries, and hashed developer API keys/usage. Keep secrets out of metadata and audit events.
2. Add organization-role protected APIs for marketplace status, workflow CRUD/activation/history, outbound webhook configuration/delivery history, API key lifecycle, and actual usage analytics. Validate all client supplied fields and use tenant context for every query.
3. Build a durable-in-database workflow execution path for supported CRM events with validated trigger/condition/action schemas, idempotency, bounded actions, loop protection, execution records, and retry controls. Wire only events present in current controllers; explicitly report unconnected event types.
4. Add signed outbound webhook delivery with HTTPS/SSRF checks, timeout/response bounds, idempotency, and bounded retry. Because no worker infrastructure exists, use a single-process scheduler only as a development adapter and document production queue requirement; never claim multi-instance durability.
5. Add a versioned public API with hashed one-time API keys, scopes, tenant association, usage logs, pagination, and route authorization for supported resources.
6. Add an accessible Integrations/Automation settings workspace and API documentation for endpoints that actually exist.
7. Add focused automated backend tests and run the requested build, backend tests, syntax checks, and diff checks. Report provider integrations and production readiness accurately.

## Explicit scope limits

Real Gmail, Outlook, WhatsApp, and calendar provider flows require registered external credentials and provider sandbox verification. Implement the secure adapter/configuration boundary and accurate unconfigured states where credentials are absent; do not fake successful connections. Billing enforcement is deferred to an entitlement adapter with no limits enabled until Phase 9 is verified. No Phase 11 work will be started.
