# @atproto Package Audit

This document captures which parts of the upstream Bluesky PDS stack we can likely reuse in a Cloudflare Worker environment, and which parts are tied to Node-specific dependencies that we must replace.

## Packages expected to be reusable
These packages are authored in TypeScript with minimal Node assumptions. They should bundle in a Worker with `nodejs_compat` (or even without) once their transitive deps are audited:

- `@atproto/lexicon` – lexicon definitions and validators.
- `@atproto/syntax` – DID/handle parsing utilities.
- `@atproto/repo` – repo/car manipulation helpers; mostly pure logic plus `uint8arrays` and `multiformats`.
- `@atproto/crypto` – key generation/signature helpers built on WebCrypto-compatible primitives.
- `@atproto/common` / `@atproto/common-web` – shared utilities already targeting web runtimes.
- `@atproto/xrpc` – client/server codec definitions.
- `@atproto/api` – generated client bindings (usable for integration tests or internal calls).

## Packages that need adaptation or replacement
These packages, surfaced via the official `@atproto/pds` dependency graph (`pds/service/pnpm-lock.yaml`), rely on Node primitives that do not exist in Workers. We should plan to replace their functionality with Worker-native code:

- `@atproto/pds`
  - Depends on `express`, `compression`, `cors`, `http-terminator` for HTTP server orchestration.
  - Uses `better-sqlite3` for local SQLite access (sync, native addon) – incompatible with Workers; we will use Drizzle ORM against D1 instead.
  - Pulls in `pino`/`pino-http` for logging (relies on streams/files); we can replace with structured `console.log` or a lightweight logger.
  - References `ioredis` for background jobs/rate limiting – we will replace with Durable Objects + Queues.
  - Includes `sharp` for image processing (native addon); Workers cannot run this – we should proxy to R2 transforms or pre-process on client.
  - Brings `nodemailer` and templates for SMTP – we are dropping email in MVP.
  - Uses `better-sqlite3`, `glob`, `fs` extensively for migrations and config loading – we will port the schema and configuration to Drizzle migrations.
- `@atproto/aws` – targets AWS SDK (S3/SQS) via Node `crypto`, `fs`. We will not rely on it; R2/Queues cover our needs.
- `@atproto/oauth-provider` (and frontend/ui subpackages)
  - Built around Express, file-system templating with Handlebars, and Node streams. We will implement an OAuth bootstrap flow using Worker-native fetch handlers instead.

## Worker-compatible replacements
- HTTP Server → Worker fetch handler + `@atproto/xrpc-server` (if its API usage can tolerate not having Express). Otherwise, reimplement routing with `@atproto/xrpc` primitives directly.
- Database layer → Drizzle ORM targeting D1 (SQLite). We port schema definitions and transaction boundaries.
- Job queue / locks → Durable Objects (for transactional sequencing) and Cloudflare Queues for async tasks.
- Logging → Cloudflare console + structured log formatter.
- Blob resizing → Client-side or R2 object transformations (if required later).

## Action items
1. Attempt bundling `@atproto/repo`, `@atproto/lexicon`, `@atproto/xrpc` inside a Worker stub to confirm compatibility.
2. Extract the SQLite schema from `@atproto/pds` migrations and remodel it with Drizzle for D1.
3. Outline equivalents for OAuth/session routes without `express`.
