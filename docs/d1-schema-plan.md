# D1 Schema Plan (Drizzle ORM)

The goal is to mirror the data model of the upstream PDS while simplifying where the single-user constraint allows. We will express the schema with Drizzle ORM (`drizzle-orm/sqlite-core`) and run migrations through Wrangler.

## Core tables

### `accounts`
Holds the single hosted account plus any future metadata.

| Column            | Type              | Notes |
|------------------|-------------------|-------|
| `did`             | TEXT PRIMARY KEY  | PLC DID for the hosted user. |
| `handle`          | TEXT UNIQUE       | Fully qualified handle (`alice.example.com`). |
| `email`           | TEXT NULL         | Optional contact email. |
| `status`          | TEXT              | Enum: `active`, `suspended`, etc. |
| `created_at`      | INTEGER           | Unix ms. |
| `updated_at`      | INTEGER           | Unix ms. |
| `oauth_subject`   | TEXT UNIQUE NULL  | Identifier returned by OAuth provider that bootstraps the account. |

### `sessions`
Protocol sessions for app passwords / refresh tokens (no password hash stored).

| Column            | Type             | Notes |
|------------------|------------------|-------|
| `id`              | TEXT PRIMARY KEY | Session DID or UUID. |
| `did`             | TEXT             | FK → `accounts.did`. |
| `refresh_token`   | TEXT             | Random secret (hashed with bcrypt/argon). |
| `scope`           | TEXT             | `app.bsky.*` scopes, comma separated. |
| `created_at`      | INTEGER          | Unix ms. |
| `expires_at`      | INTEGER NULL     | Optional expiry. |

### `repo_commits`
Append-only log of commits emitted by the repo.

| Column        | Type            | Notes |
|---------------|-----------------|-------|
| `seq`         | INTEGER PRIMARY KEY AUTOINCREMENT | Global cursor used for `subscribeRepos`.
| `rev`         | TEXT UNIQUE      | ATProto rev string. |
| `root_cid`    | TEXT             | CAR root CID. |
| `prev_cid`    | TEXT NULL        | Previous root CID. |
| `event_type`  | TEXT             | `commit`, `handle`, `migrate`, etc. |
| `event_data`  | TEXT             | JSON payload for event. |
| `timestamp`   | INTEGER          | Unix ms. |

### `repo_records`
Materialized view of the latest state for each record path.

| Column        | Type            | Notes |
|---------------|-----------------|-------|
| `collection`  | TEXT            | NSID (`app.bsky.feed.post`). |
| `rkey`        | TEXT            | Record key. |
| `cid`         | TEXT            | CID of stored record. |
| `record_json` | TEXT            | Canonical JSON string (for quick reads). |
| `commit_seq`  | INTEGER         | FK → `repo_commits.seq`. |
| `indexed_at`  | INTEGER         | Unix ms. |
| PRIMARY KEY (`collection`, `rkey`) |

### `repo_blocks`
Stores CAR blocks when they fit in D1 (<128 KB). For larger blocks we only keep metadata and fetch from R2.

| Column        | Type            | Notes |
|---------------|-----------------|-------|
| `cid`         | TEXT PRIMARY KEY | Block CID. |
| `byte_size`   | INTEGER          | Size in bytes. |
| `data`        | BLOB NULL        | Optional raw block (when kept inline). |
| `r2_key`      | TEXT NULL        | If offloaded, key referencing R2 object. |
| `created_at`  | INTEGER          | Unix ms. |

### `blob_refs`
Metadata for user-uploaded binary blobs (images, etc.).

| Column        | Type            | Notes |
|---------------|-----------------|-------|
| `cid`         | TEXT PRIMARY KEY | Blob CID. |
| `mime_type`   | TEXT             | Content type. |
| `byte_size`   | INTEGER          | Size. |
| `r2_key`      | TEXT             | R2 object key. |
| `created_at`  | INTEGER          | Unix ms. |
| `last_access` | INTEGER NULL     | For GC heuristics. |

### `subscriptions`
Tracks downstream consumers (e.g., AppView) for resume cursors.

| Column        | Type            | Notes |
|---------------|-----------------|-------|
| `id`          | TEXT PRIMARY KEY | Consumer identifier (`appview`, `relay`, etc.). |
| `cursor`      | INTEGER          | Last seen commit seq. |
| `updated_at`  | INTEGER          | Unix ms. |

## Auxiliary tables

- `oauth_state` – short-lived state/nonces for OAuth login flows (`state`, `code_verifier`, expiry).
- `invitations` – optional table for invite codes if we later add email or manual provisioning.
- `maintenance_jobs` – queue of pending maintenance tasks (if not handled purely via Durable Object memory).
- `app_passes` – hashed app-passwords issued after OAuth login (alternatively merged into `sessions`).

## Drizzle implementation notes

- Use `sqliteTable` to define each table and enums via `text().$type<'active' | 'suspended'>()`.
- Define foreign keys despite D1 not enforcing them yet; Drizzle allows `references(() => accounts.did)` for self-documentation.
- For `repo_commits.seq` we rely on AUTOINCREMENT to make subscribe cursors monotonic.
- Create indexes on `repo_commits(timestamp)`, `repo_records(collection, indexed_at)` for efficient queries.
- Migrations produced via `drizzle-kit generate:sqlite` (configured to output into `drizzle/migrations`).
- Store the Drizzle schema in `src/db/schema.ts` to share types across Worker/DO implementations.

## Open follow-ups

- Verify the exact column set used by `@atproto/pds` for repo sequencing (e.g., `blocks` vs `substates`). Adjust once we extract upstream SQL.
- Confirm whether any event streams require additional tables (e.g., background indexers). Add as needed when we stub the sequencer DO.
- Validate D1 limits for blob inlining; we may choose to never inline and keep everything in R2 for simplicity.
