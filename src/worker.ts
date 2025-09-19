import type { Env } from "./env";
import { drizzle } from "drizzle-orm/d1";
import { accounts } from "./db/schema";
import { XrpcRouter } from "./xrpc/router";
import * as serverHandlers from "./xrpc/handlers/server";
import * as syncHandlers from "./xrpc/handlers/sync";
import * as accountHandlers from "./xrpc/handlers/account";

const HEALTH_PATH = "/xrpc/_health";
const TLS_CHECK_PATH = "/tls-check";

const router = new XrpcRouter();

// Register server endpoints
router.registerQuery("com.atproto.server.describeServer", serverHandlers.describeServer);
router.registerQuery("com.atproto.server.getServiceAuth", serverHandlers.getServiceAuth);
router.registerProcedure("com.atproto.server.createSession", serverHandlers.createSession);
router.registerProcedure("com.atproto.server.refreshSession", serverHandlers.refreshSession);
router.registerProcedure("com.atproto.server.deleteSession", serverHandlers.deleteSession);
router.registerQuery("com.atproto.server.getSession", serverHandlers.getSession);

// Register account endpoints
router.registerProcedure("com.atproto.account.create", accountHandlers.createAccount);
router.registerProcedure("com.atproto.account.delete", accountHandlers.deleteAccount);
router.registerProcedure("com.atproto.server.updateEmail", accountHandlers.updateEmail);
router.registerProcedure("com.atproto.server.requestPasswordReset", accountHandlers.requestPasswordReset);
router.registerProcedure("com.atproto.server.resetPassword", accountHandlers.resetPassword);
router.registerProcedure("com.atproto.server.createAppPassword", accountHandlers.createAppPassword);
router.registerQuery("com.atproto.server.listAppPasswords", accountHandlers.listAppPasswords);
router.registerProcedure("com.atproto.server.revokeAppPassword", accountHandlers.revokeAppPassword);

// Register sync endpoints
router.registerQuery("com.atproto.sync.getBlob", syncHandlers.getBlob);
router.registerQuery("com.atproto.sync.getRepo", syncHandlers.getRepo);
router.registerQuery("com.atproto.sync.getHead", syncHandlers.getHead);
router.registerQuery("com.atproto.sync.getLatestCommit", syncHandlers.getLatestCommit);
router.registerQuery("com.atproto.sync.listBlobs", syncHandlers.listBlobs);
router.registerProcedure("com.atproto.sync.requestCrawl", syncHandlers.requestCrawl);
router.registerSubscription("com.atproto.sync.subscribeRepos", syncHandlers.subscribeRepos);

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === HEALTH_PATH) {
      return handleHealthCheck(env);
    }

    if (url.pathname === TLS_CHECK_PATH) {
      return handleTlsCheck(env);
    }

    // Handle XRPC requests
    const xrpcResponse = await router.handleRequest(request, env);
    if (xrpcResponse) {
      return xrpcResponse;
    }

    return new Response(
      JSON.stringify({ error: "NotImplemented", message: "route not implemented" }),
      {
        status: 501,
        headers: { "Content-Type": "application/json" },
      }
    );
  },

  async queue(batch: MessageBatch<any>, env: Env, ctx: ExecutionContext) {
    // TODO: handle async jobs triggered by Repo/Sequencer DOs.
    for (const message of batch.messages) {
      console.log("queue message received", { id: message.id, body: message.body });
      message.ack();
    }
  },

  async scheduled(event: ScheduledEvent, env: Env, ctx: ExecutionContext) {
    // TODO: dispatch maintenance tasks via Durable Objects.
    console.log("scheduled event", { cron: event.cron });
  },
};

function handleHealthCheck(env: Env): Response {
  return Response.json({
    status: "ok",
    hostname: env.PDS_HOSTNAME,
    version: "0.0.1", // TODO: wire package version automatically.
  });
}

function handleTlsCheck(env: Env): Response {
  return Response.json({ success: Boolean(env.PDS_HOSTNAME) });
}

export { RepoCoordinatorDurableObject } from "./repo/coordinator";
export { SequencerDurableObject } from "./repo/sequencer";

export class MaintenanceDurableObject {
  constructor(private readonly state: DurableObjectState, private readonly env: Env) {}

  async fetch(request: Request) {
    const url = new URL(request.url);
    const pathname = url.pathname;

    if (pathname === '/gc') {
      return this.handleGarbageCollection();
    } else if (pathname === '/compact') {
      return this.handleCompaction();
    }

    return new Response(
      JSON.stringify({ error: "NotImplemented", message: "maintenance" }),
      {
        status: 501,
        headers: { "Content-Type": "application/json" },
      }
    );
  }

  private async handleGarbageCollection(): Promise<Response> {
    // TODO: Implement blob garbage collection
    return new Response(
      JSON.stringify({ success: true, message: "GC scheduled" }),
      { headers: { "Content-Type": "application/json" } }
    );
  }

  private async handleCompaction(): Promise<Response> {
    // TODO: Implement repo compaction
    return new Response(
      JSON.stringify({ success: true, message: "Compaction scheduled" }),
      { headers: { "Content-Type": "application/json" } }
    );
  }
}

export function getDatabase(env: Env) {
  return drizzle(env.DB);
}

export async function getAccount(env: Env) {
  const db = getDatabase(env);
  const result = await db.select().from(accounts).limit(1);
  return result[0] ?? null;
}
