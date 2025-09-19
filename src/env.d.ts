/// <reference types="@cloudflare/workers-types" />

export interface Env {
  DB: D1Database;
  BLOB_BUCKET: R2Bucket;
  TASK_QUEUE: Queue<any>;
  PDS_HOSTNAME: string;
  OAUTH_PROVIDER: string;
  REPO_COORDINATOR: DurableObjectNamespace;
  SEQUENCER: DurableObjectNamespace;
  MAINTENANCE: DurableObjectNamespace;
}
