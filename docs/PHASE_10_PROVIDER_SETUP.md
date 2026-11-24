# Phase 10 configuration status

The application currently reports provider entries as unconnected. Provider credentials alone do not create an authenticated provider connection. OAuth callback endpoints, PKCE/state exchange, refresh/revoke, Gmail/Graph/Calendar/WhatsApp adapters, and provider sandbox validation are not implemented in this phase increment. Do not mark a provider connected manually in the database.

## Environment values

Set secrets through the deployment environment or secret manager. Do not commit real values.

- `ENCRYPTION_KEY`: 32 random bytes encoded as 64 hexadecimal characters. Required to create encrypted outgoing webhook signing secrets.
- `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`: reserved for future Google OAuth adapters.
- `MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET`: reserved for future Microsoft OAuth adapters.
- `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN`: reserved for a future official WhatsApp Business Platform adapter.

Example key generation: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`. Use different keys for development, test, and production, and plan key rotation before production use because existing encrypted values need re-encryption.

## Webhook delivery behavior

Organization administrators can create endpoints through `POST /api/automation/webhooks`. Endpoint URLs must be HTTPS, cannot include URL credentials, and DNS answers are checked against private/reserved ranges at creation and delivery. Each request is signed with HMAC-SHA256 in `X-CRM-Signature`; `X-CRM-Event-Id` and `X-CRM-Timestamp` are also sent. Endpoint signing secrets are encrypted with `ENCRYPTION_KEY` and are shown once at creation.

Delivery currently runs inline in the CRM request path with a five-second timeout and records one attempt. Durable queueing, retry/backoff, replay, endpoint secret rotation, disable/delete controls, robust DNS pinning against rebinding, and response body processing are not implemented. Do not expose this as a production webhook service until those items are completed and a network egress policy is in place.

## Public API

Create a read-only API key in Integrations & Automation. The plaintext key is returned once; only its SHA-256 hash is stored. Current scopes are `contacts:read`, `leads:read`, `deals:read`, and `tasks:read`. Requests use `Authorization: Bearer <key>`. Implemented endpoints and pagination are in [PHASE_10_OPENAPI.yaml](PHASE_10_OPENAPI.yaml). The API currently supports pagination only; filtering, sorting, write scopes, key rotation, and granular API usage retention are not implemented.

## Worker and deployment

Phase 8 documents the current SQLite/`sql.js` process limitation. Workflow executions and webhook deliveries are stored in SQLite, but there is no worker or shared durable queue. Run one backend instance only. Inline webhook network calls also add latency to CRM writes. A production deployment requires a shared database, durable queue/worker, controlled outbound networking, TLS termination, secret management, backups, and load/security review.
