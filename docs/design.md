# Cloudflare-Native PDS Design

## Summary
We will build a Cloudflare-native Personal Data Server (PDS) for the AT Protocol that provides feature parity with the official Bluesky Docker distribution, but intentionally constrains itself to serving a single DID/handle. The service will run on Cloudflare Workers (using TypeScript via Bun for local DX) and rely on Cloudflare primitives for all persistence and background processing:

- **Workers Runtime** for the HTTP API surface (XRPC endpoints) and proxying to other components.
- **Durable Objects** to encapsulate mutable state, enforce per-account serialization, and host longer-lived coordination logic that would otherwise live in Node services.
- **D1** for structured data storage, mirroring the official PDS SQLite schema.
- **R2** for blob storage (images, repo blocks larger than inline limits).
- **Queues & Alarms** for asynchronous work such as subscription propagation, crawl requests, and repo maintenance.
- **Secret Store** for private keys, signing keys, and configuration secrets.

The implementation will reuse as much protocol logic as possible from the `@atproto/*` packages, but we expect to re-implement the server orchestration layer to operate in the constrained Workers environment.

## Goals
- Provide a Cloudflare-native deployment that is operationally simpler than the Docker composition (no VMs to manage).
- Maintain parity with the PDS feature set needed for a single account: repo hosting, federation endpoints, moderation/admin XRPC routes, blob management, and health checks.
- Support custom domains (primary), while remaining deployable on `workers.dev` for testing.
- Deliver developer ergonomics with Bun + TypeScript locally, GitHub Actions CI/CD, and Wrangler-based deploys.

## Non-Goals
- Multi-tenant hosting out of the box (architecture purposely narrows to one DID/handle).
- Migration tooling from an existing self-hosted PDS (future work).
- SMTP/email delivery in the MVP (no invite or password reset emails initially).
- Alternative runtime support (Rust/WASM, Node on other hosts) beyond what Workers requires.

## Architecture Overview
```
Client (ATProto agents / Bluesky) ───► Worker Router (TypeScript)
                                         │
                                         ├─► Durable Object: RepoCoordinator
                                         │        │
                                         │        ├─► D1 (SQLite schema)
                                         │        └─► R2 (blob storage)
                                         │
                                         ├─► Durable Object: Sequencer / Subscription Fan-out
                                         │        └─► Cloudflare Queue (async tasks)
                                         │
                                         ├─► Durable Object: PLC & Federation Tasks
                                         │        └─► External services (PLC, AppView, Report service)
                                         │
                                         └─► Worker Scheduled Events (CRON) for maintenance
```

### Worker entrypoint
- Parses incoming XRPC requests (using `@atproto/xrpc-server`) and routes to handlers.
- Performs auth verification, signature checks, and DID document resolution when required.
- Delegates stateful operations to Durable Objects to maintain ordering guarantees.
- Exposes health endpoints (`/xrpc/_health`, `/tls-check`) for monitoring.

### Durable Objects
1. **RepoCoordinator DO**
   - Owns the single user’s repo mutation pipeline.
   - Enforces sequential writes, interacts with the CAR/batch processing logic, and commits transactions to D1.
   - Manages the user’s signing keys (encrypted at rest via Secret Store references).

2. **Sequencer DO**
   - Streams repo operations to federation subscribers (firehose) and handles subscription states.
   - Pushes async jobs (e.g., PLC rotation, appview notifications) to a Queue for offloaded processing.

3. **Maintenance DOs** (optional separate DOs or combined):
   - Handles background tasks like repo compaction, blob GC, reconciling PLC records.
   - Invoked via worker alarms or queue messages to avoid expensive synchronous work.

### Storage
- **D1**: We will port the official PDS SQLite schema (tables for repos, car blocks, account state, sessions, indices). Migrations will be expressed as SQL files applied via Wrangler migrations.
- **R2**: Stores large CAR blocks/blobs referenced by repo entries. Metadata (e.g., blob CIDs, size) is tracked in D1 for reference counting.
- **Secret Store**: Holds signing keys, admin credentials, PLC rotation keys, and any OAuth client secrets.

### Asynchronous Processing
- Use **Cloudflare Queues** for tasks triggered by repo changes (e.g., notifying AppView, refreshing PLC, scheduling crawlers). Workers consuming the queue can run the same bundle, with routing logic keyed on message type.
- **Alarms / Scheduled Workers**: Periodic tasks (cleanup, cron-based revalidation) leverage Durable Object alarms or Worker `scheduled` events.

### WebSocket Support
- Implement the official `com.atproto.sync.subscribeRepos` streaming endpoint using Workers WebSockets and a dedicated Sequencer DO that broadcasts repo events to connected peers. Include heartbeats and backpressure handling to match the PDS expectations.

### Blob Upload Flow
- Serve a signed URL issuance endpoint from the Worker. Clients obtain signed PUT URLs scoped to R2 buckets, upload blobs directly to R2, then notify the Worker to record metadata in D1. This keeps large uploads off the Worker runtime and preserves CPU budgets.

## API Surface Parity
We aim to support the same XRPC routes the official PDS exposes, grouped by domain:
- `com.atproto.account.*` (create, delete, update) – limited to single account but API-compatible.
- `com.atproto.admin.*` – restricted to local admin; ensure endpoints still exist even if NOP.
- `com.atproto.server.*` – session creation, invite (stub), federation configuration.
- `com.atproto.sync.*` – repo sync, subscribe repos (WebSockets), request crawl.
- `app.bsky.*` – necessary for client interaction (feed, notifications) where relevant.

Given the single-user constraint:
- Handle creation is pre-configured (no invite code management flow in MVP).
- Admin endpoints enforce that the only manageable DID is the hosted one.
- Session management integrates with OAuth login for initial account bootstrap and subsequent session establishment.

## Authentication
- Initial setup requires configuring an OAuth provider (e.g., GitHub, Auth0). The Worker exposes an OAuth callback that, on successful login, provisions the single account if it does not yet exist.
- Ongoing authentication leverages OAuth-issued tokens; no password storage or email-based flows.
- For protocol-level authentication, we issue app passwords/personal access tokens post-OAuth to keep compatibility with Bluesky clients.

## Data Model Adjustments
- Convert the multi-user schema to enforce a single `accounts` row (by DID) but keep indices to ease future expansion.
- Ensure migrations default to `ON CONFLICT` constraints that prevent accidental multi-tenant data.
- Blob references maintain the same schema; GC can assume exclusive ownership.

## External Integrations
- **PLC Directory**: Worker fetches to register/update DID documents; keys stored in Secret Store.
- **AppView API**: Requests proxied from Worker/Queue for feed propagation.
- **Report/Moderation service**: Maintained to keep parity; even if limited, we should send baseline status heartbeats.

## Observability & Ops
- Cloudflare Logs (Logpush) used for request tracing.
- Instrument Durable Objects with structured logs for debugging (consistent prefixes, integrate with Wrangler tail).
- Health check endpoint consumed by GitHub Actions smoke test post-deploy.

## Deployment Pipeline
1. **Local development**: Bun scripts wrap Wrangler (`bun wrangler dev`) and run TypeScript tests (likely via Vitest or Bun test harness).
2. **CI (GitHub Actions)**:
   - Lint & type-check.
   - Run unit/integration tests using Miniflare.
   - Apply D1 migrations in a preview database (wrangler d1 migrations apply --dry-run).
   - Deploy to staging binding (`wrangler deploy --env=staging`) on main merges; manual promotion to production.
3. **Configuration**:
   - `wrangler.toml` captures bindings for D1, R2 bucket, Durable Object classes (multiple DOs for repo, sequencer, maintenance), Queues, Secret Store references, and OAuth credentials.
   - Secrets injected via `wrangler secret put` in CI (using GitHub environment secrets).

## Risks & Mitigations
- **Node-specific dependencies**: Some `@atproto/*` modules assume Node APIs. Mitigation: audit early, use `nodejs_compat` where possible, contribute patches upstream or write shims.
- **D1 SQLite limitations**: Lacks full transaction isolation/PRAGMAs. Mitigation: design RepoCoordinator DO to serialize writes and batch commits; add retry logic for contention.
- **Performance**: Workers have CPU time limits. Repo imports and CAR handling must be chunked/streamed; DO design should minimize heavy synchronous work.
- **Single-user assumption**: Hard-coded constraints may complicate future multi-user support. Document decisions clearly so loosening them later is possible.

## Next Steps
1. Audit `@atproto/pds` internals to catalogue reusable modules vs. Node-specific code.
2. Draft D1 schema migration files and map them to the official SQLite schema.
3. Scaffold the Worker project (wrangler.toml, TypeScript entry, multiple Durable Object classes, test harness).
4. Implement health check endpoint, OAuth bootstrap flow, and minimal repo read path to validate architecture end-to-end.
