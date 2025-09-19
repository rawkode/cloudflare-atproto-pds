import type { DurableObjectState } from '@cloudflare/workers-types';
import type { Env } from '../env';
import type { RepoState, RepoOperation, RepoCommit } from './types';
import { getDatabase } from '../worker';
import { repoCommits, repoRecords } from '../db/schema';
import { eq } from 'drizzle-orm';

export class RepoCoordinatorDurableObject {
  private state: DurableObjectState;
  private env: Env;
  private repoState: RepoState | null = null;

  constructor(state: DurableObjectState, env: Env) {
    this.state = state;
    this.env = env;
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const pathname = url.pathname;

    try {
      if (pathname === '/init') {
        return this.handleInit(request);
      } else if (pathname === '/commit') {
        return this.handleCommit(request);
      } else if (pathname === '/getHead') {
        return this.handleGetHead();
      } else if (pathname === '/getRecord') {
        return this.handleGetRecord(request);
      } else if (pathname === '/listRecords') {
        return this.handleListRecords(request);
      }

      return new Response(
        JSON.stringify({ error: 'NotFound', message: 'Route not found' }),
        { status: 404, headers: { 'Content-Type': 'application/json' } }
      );
    } catch (error) {
      console.error('RepoCoordinator error:', error);
      return new Response(
        JSON.stringify({ error: 'InternalServerError', message: 'Internal server error' }),
        { status: 500, headers: { 'Content-Type': 'application/json' } }
      );
    }
  }

  private async handleInit(request: Request): Promise<Response> {
    const { did } = await request.json() as { did: string };

    if (!this.repoState) {
      this.repoState = {
        did,
        head: 'bafyreie5cvv4h45feadgeuwhbcutmh6t2ceseocckahdoe6uat64zmz454',
        commits: [],
        lastSeq: 0,
      };
      await this.state.storage.put('repoState', this.repoState);
    }

    return new Response(
      JSON.stringify({ success: true, did: this.repoState.did }),
      { headers: { 'Content-Type': 'application/json' } }
    );
  }

  private async handleCommit(request: Request): Promise<Response> {
    const { operations } = await request.json() as { operations: RepoOperation[] };

    if (!this.repoState) {
      return new Response(
        JSON.stringify({ error: 'NotInitialized', message: 'Repo not initialized' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const seq = ++this.repoState.lastSeq;
    const rev = `rev-${seq}`;
    const rootCid = this.generateCid();

    const commit: RepoCommit = {
      seq,
      rev,
      rootCid,
      prevCid: this.repoState.head,
      operations,
      timestamp: Date.now(),
    };

    this.repoState.commits.push(commit);
    this.repoState.head = rootCid;

    await this.state.storage.put('repoState', this.repoState);

    // Store in D1
    const db = getDatabase(this.env);
    await db.insert(repoCommits).values({
      seq,
      rev,
      rootCid,
      prevCid: commit.prevCid,
      eventType: 'commit',
      eventPayload: JSON.stringify(operations),
      timestamp: commit.timestamp,
    });

    // Store records
    for (const op of operations) {
      if (op.type === 'create' || op.type === 'update') {
        await db.insert(repoRecords)
          .values({
            collection: op.collection,
            rkey: op.rkey,
            cid: op.cid || this.generateCid(),
            recordJson: JSON.stringify(op.record),
            commitSeq: seq,
          })
          .onConflictDoUpdate({
            target: [repoRecords.collection, repoRecords.rkey],
            set: {
              cid: op.cid || this.generateCid(),
              recordJson: JSON.stringify(op.record),
              commitSeq: seq,
            },
          });
      } else if (op.type === 'delete') {
        await db.delete(repoRecords)
          .where(
            eq(repoRecords.collection, op.collection)
          );
      }
    }

    // Notify sequencer
    await this.notifySequencer(commit);

    return new Response(
      JSON.stringify({ success: true, rev, cid: rootCid }),
      { headers: { 'Content-Type': 'application/json' } }
    );
  }

  private async handleGetHead(): Promise<Response> {
    if (!this.repoState) {
      return new Response(
        JSON.stringify({ error: 'NotInitialized', message: 'Repo not initialized' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    return new Response(
      JSON.stringify({ root: this.repoState.head }),
      { headers: { 'Content-Type': 'application/json' } }
    );
  }

  private async handleGetRecord(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const collection = url.searchParams.get('collection');
    const rkey = url.searchParams.get('rkey');

    if (!collection || !rkey) {
      return new Response(
        JSON.stringify({ error: 'InvalidParams', message: 'Missing collection or rkey' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const db = getDatabase(this.env);
    const records = await db.select()
      .from(repoRecords)
      .where(
        eq(repoRecords.collection, collection)
      )
      .limit(1);

    const record = records[0];
    if (!record) {
      return new Response(
        JSON.stringify({ error: 'NotFound', message: 'Record not found' }),
        { status: 404, headers: { 'Content-Type': 'application/json' } }
      );
    }

    return new Response(
      JSON.stringify({
        uri: `at://${this.repoState?.did}/${collection}/${rkey}`,
        cid: record.cid,
        value: JSON.parse(record.recordJson),
      }),
      { headers: { 'Content-Type': 'application/json' } }
    );
  }

  private async handleListRecords(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const collection = url.searchParams.get('collection');
    const limit = parseInt(url.searchParams.get('limit') || '50');

    if (!collection) {
      return new Response(
        JSON.stringify({ error: 'InvalidParams', message: 'Missing collection' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const db = getDatabase(this.env);
    const records = await db.select()
      .from(repoRecords)
      .where(eq(repoRecords.collection, collection))
      .limit(limit);

    const items = records.map(record => ({
      uri: `at://${this.repoState?.did}/${collection}/${record.rkey}`,
      cid: record.cid,
      value: JSON.parse(record.recordJson),
    }));

    return new Response(
      JSON.stringify({ records: items }),
      { headers: { 'Content-Type': 'application/json' } }
    );
  }

  private async notifySequencer(commit: RepoCommit): Promise<void> {
    const sequencerId = this.env.SEQUENCER.idFromName('main');
    const sequencer = this.env.SEQUENCER.get(sequencerId);

    await sequencer.fetch('https://sequencer/commit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(commit),
    });
  }

  private generateCid(): string {
    // Simplified CID generation - in production, use proper IPLD CID
    return 'bafyrei' + Math.random().toString(36).substring(2, 15);
  }
}