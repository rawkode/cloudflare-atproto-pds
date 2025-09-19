import type { DurableObjectState } from '@cloudflare/workers-types';
import type { Env } from '../env';
import type { RepoCommit } from './types';

interface Subscription {
  id: string;
  socket: WebSocket;
  cursor: number;
}

export class SequencerDurableObject {
  private state: DurableObjectState;
  private env: Env;
  private subscriptions = new Map<string, Subscription>();
  private commits: RepoCommit[] = [];
  private currentSeq = 0;

  constructor(state: DurableObjectState, env: Env) {
    this.state = state;
    this.env = env;
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const pathname = url.pathname;

    if (pathname === '/commit') {
      return this.handleCommit(request);
    } else if (pathname === '/subscribe') {
      return this.handleSubscribe(request);
    } else if (pathname === '/status') {
      return this.handleStatus();
    }

    return new Response(
      JSON.stringify({ error: 'NotFound', message: 'Route not found' }),
      { status: 404, headers: { 'Content-Type': 'application/json' } }
    );
  }

  private async handleCommit(request: Request): Promise<Response> {
    const commit = await request.json() as RepoCommit;

    this.commits.push(commit);
    this.currentSeq = commit.seq;

    await this.state.storage.put(`commit-${commit.seq}`, commit);
    await this.state.storage.put('currentSeq', this.currentSeq);

    // Broadcast to all subscribers
    await this.broadcastCommit(commit);

    // Queue async tasks
    await this.queueTasks(commit);

    return new Response(
      JSON.stringify({ success: true, seq: commit.seq }),
      { headers: { 'Content-Type': 'application/json' } }
    );
  }

  private async handleSubscribe(request: Request): Promise<Response> {
    const upgradeHeader = request.headers.get('Upgrade');
    if (upgradeHeader !== 'websocket') {
      return new Response('Expected websocket', { status: 400 });
    }

    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];

    const subscriptionId = crypto.randomUUID();
    const subscription: Subscription = {
      id: subscriptionId,
      socket: server,
      cursor: this.currentSeq,
    };

    this.subscriptions.set(subscriptionId, subscription);
    this.state.acceptWebSocket(server);

    server.addEventListener('message', async (event) => {
      try {
        const message = JSON.parse(event.data as string);
        if (message.type === 'ping') {
          server.send(JSON.stringify({ type: 'pong' }));
        }
      } catch (error) {
        console.error('WebSocket message error:', error);
      }
    });

    server.addEventListener('close', () => {
      this.subscriptions.delete(subscriptionId);
    });

    // Send initial info message
    server.send(JSON.stringify({
      type: 'info',
      message: {
        name: 'CloudflareNativePDS',
        version: '0.0.1',
      },
    }));

    return new Response(null, {
      status: 101,
      webSocket: client,
    });
  }

  private async handleStatus(): Promise<Response> {
    return new Response(
      JSON.stringify({
        currentSeq: this.currentSeq,
        subscriptions: this.subscriptions.size,
        commits: this.commits.length,
      }),
      { headers: { 'Content-Type': 'application/json' } }
    );
  }

  private async broadcastCommit(commit: RepoCommit): Promise<void> {
    const message = {
      seq: commit.seq,
      rebase: false,
      tooBig: false,
      repo: this.env.PDS_HOSTNAME,
      commit: commit.rootCid,
      prev: commit.prevCid,
      rev: commit.rev,
      since: commit.prevCid,
      blocks: new Uint8Array(),
      ops: commit.operations.map(op => ({
        action: op.type,
        path: `${op.collection}/${op.rkey}`,
        cid: op.cid,
      })),
      blobs: [],
      time: new Date(commit.timestamp).toISOString(),
    };

    const frame = {
      $type: '#commit',
      ...message,
    };

    for (const subscription of this.subscriptions.values()) {
      try {
        if (subscription.socket.readyState === WebSocket.OPEN) {
          subscription.socket.send(JSON.stringify(frame));
        }
      } catch (error) {
        console.error(`Failed to send to subscription ${subscription.id}:`, error);
      }
    }
  }

  private async queueTasks(commit: RepoCommit): Promise<void> {
    // Queue notification to AppView
    await this.env.TASK_QUEUE.send({
      type: 'notifyAppView',
      commit: {
        seq: commit.seq,
        rev: commit.rev,
        cid: commit.rootCid,
      },
    });

    // Queue PLC update if needed
    if (commit.operations.some(op => op.collection === 'app.bsky.actor.profile')) {
      await this.env.TASK_QUEUE.send({
        type: 'updatePLC',
        did: this.env.PDS_HOSTNAME,
      });
    }
  }
}