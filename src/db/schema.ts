import { blob, integer, sqliteTable, text, index, primaryKey } from "drizzle-orm/sqlite-core";
import { sql } from "drizzle-orm";

export const accounts = sqliteTable("accounts", {
  did: text("did").primaryKey(),
  handle: text("handle").notNull().unique(),
  email: text("email"),
  status: text("status").notNull().default("active"),
  createdAt: integer("created_at", { mode: "number" })
    .notNull()
    .default(sql`(strftime('%s','now') * 1000)`),
  updatedAt: integer("updated_at", { mode: "number" })
    .notNull()
    .default(sql`(strftime('%s','now') * 1000)`),
  oauthSubject: text("oauth_subject").unique(),
});

export const sessions = sqliteTable("sessions", {
  id: text("id").primaryKey(),
  did: text("did")
    .notNull()
    .references(() => accounts.did, { onDelete: "cascade" }),
  refreshToken: text("refresh_token").notNull(),
  scope: text("scope").notNull(),
  createdAt: integer("created_at", { mode: "number" })
    .notNull()
    .default(sql`(strftime('%s','now') * 1000)`),
  expiresAt: integer("expires_at", { mode: "number" }),
});

export const repoCommits = sqliteTable("repo_commits", {
  seq: integer("seq").primaryKey({ autoIncrement: true }),
  rev: text("rev").notNull().unique(),
  rootCid: text("root_cid").notNull(),
  prevCid: text("prev_cid"),
  eventType: text("event_type").notNull(),
  eventPayload: text("event_payload").notNull(),
  timestamp: integer("timestamp", { mode: "number" })
    .notNull()
    .default(sql`(strftime('%s','now') * 1000)`),
});

export const repoRecords = sqliteTable(
  "repo_records",
  {
    collection: text("collection").notNull(),
    rkey: text("rkey").notNull(),
    cid: text("cid").notNull(),
    recordJson: text("record_json").notNull(),
    commitSeq: integer("commit_seq")
      .notNull()
      .references(() => repoCommits.seq, { onDelete: "cascade" }),
    indexedAt: integer("indexed_at", { mode: "number" })
      .notNull()
      .default(sql`(strftime('%s','now') * 1000)`),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.collection, table.rkey], name: "repo_records_pk" }),
    collectionIdx: index("repo_records_collection_idx").on(
      table.collection,
      table.indexedAt
    ),
  })
);

export const repoBlocks = sqliteTable("repo_blocks", {
  cid: text("cid").primaryKey(),
  byteSize: integer("byte_size", { mode: "number" }).notNull(),
  data: blob("data"),
  r2Key: text("r2_key"),
  createdAt: integer("created_at", { mode: "number" })
    .notNull()
    .default(sql`(strftime('%s','now') * 1000)`),
});

export const blobRefs = sqliteTable("blob_refs", {
  cid: text("cid").primaryKey(),
  mimeType: text("mime_type").notNull(),
  byteSize: integer("byte_size", { mode: "number" }).notNull(),
  r2Key: text("r2_key").notNull(),
  createdAt: integer("created_at", { mode: "number" })
    .notNull()
    .default(sql`(strftime('%s','now') * 1000)`),
  lastAccess: integer("last_access", { mode: "number" }),
});

export const subscriptions = sqliteTable("subscriptions", {
  id: text("id").primaryKey(),
  cursor: integer("cursor", { mode: "number" }).notNull(),
  updatedAt: integer("updated_at", { mode: "number" })
    .notNull()
    .default(sql`(strftime('%s','now') * 1000)`),
});

export const oauthState = sqliteTable(
  "oauth_state",
  {
    state: text("state").primaryKey(),
    codeVerifier: text("code_verifier").notNull(),
    redirectTo: text("redirect_to"),
    createdAt: integer("created_at", { mode: "number" })
      .notNull()
      .default(sql`(strftime('%s','now') * 1000)`),
    expiresAt: integer("expires_at", { mode: "number" }).notNull(),
  },
  (table) => ({
    expiryIdx: index("oauth_state_expires_idx").on(table.expiresAt),
  })
);

export const maintenanceJobs = sqliteTable(
  "maintenance_jobs",
  {
    id: text("id").primaryKey(),
    jobType: text("job_type").notNull(),
    payload: text("payload").notNull(),
    scheduledFor: integer("scheduled_for", { mode: "number" }).notNull(),
    status: text("status").notNull().default("pending"),
    attempts: integer("attempts", { mode: "number" }).notNull().default(0),
    updatedAt: integer("updated_at", { mode: "number" })
      .notNull()
      .default(sql`(strftime('%s','now') * 1000)`),
  },
  (table) => ({
    scheduleIdx: index("maintenance_jobs_schedule_idx").on(
      table.status,
      table.scheduledFor
    ),
  })
);
