import type { Env } from '../../env';

export const getBlob = {
  async handler({ params }: any, ctx: { env: Env }) {
    const { did, cid } = params;

    if (typeof did !== 'string' || typeof cid !== 'string') {
      throw new Error('Invalid parameters');
    }

    const object = await ctx.env.BLOB_BUCKET.get(`${did}/${cid}`);

    if (!object) {
      return {
        status: 404,
        body: { error: 'BlobNotFound', message: 'Blob not found' }
      };
    }

    const blob = await object.blob();

    return {
      body: blob,
      headers: {
        'content-type': object.httpMetadata?.contentType || 'application/octet-stream',
      },
    };
  },
};

export const getRepo = {
  async handler({ params }: any, ctx: { env: Env }) {
    const { did, since } = params;

    if (typeof did !== 'string') {
      throw new Error('Invalid parameters');
    }

    return {
      body: new Uint8Array(),
      headers: {
        'content-type': 'application/vnd.ipld.car',
      },
    };
  },
};

export const getHead = {
  async handler({ params }: any, ctx: { env: Env }) {
    const { did } = params;

    if (typeof did !== 'string') {
      throw new Error('Invalid parameters');
    }

    return {
      body: {
        root: 'bafyreie5cvv4h45feadgeuwhbcutmh6t2ceseocckahdoe6uat64zmz454',
      },
    };
  },
};

export const getLatestCommit = {
  async handler({ params }: any, ctx: { env: Env }) {
    const { did } = params;

    if (typeof did !== 'string') {
      throw new Error('Invalid parameters');
    }

    return {
      body: {
        cid: 'bafyreie5cvv4h45feadgeuwhbcutmh6t2ceseocckahdoe6uat64zmz454',
        rev: 'rev-0',
      },
    };
  },
};

export const listBlobs = {
  async handler({ params }: any, ctx: { env: Env }) {
    const { did, since, limit, cursor } = params;

    if (typeof did !== 'string') {
      throw new Error('Invalid parameters');
    }

    return {
      body: {
        cursor: null,
        cids: [],
      },
    };
  },
};

export const requestCrawl = {
  async handler({ input }: any, ctx: { env: Env }) {
    const { hostname } = input.body;

    return {
      body: {},
    };
  },
};

export const subscribeRepos = {
  async handler({ params }: any, ctx: { env: Env }) {
    // This is handled via WebSocket upgrade in the router
    // The actual WebSocket connection is managed by the Sequencer Durable Object
    const sequencerId = ctx.env.SEQUENCER.idFromName('main');
    const sequencer = ctx.env.SEQUENCER.get(sequencerId);

    // Return a marker response that tells the router to upgrade to WebSocket
    return {
      body: { upgrade: 'websocket', durableObject: 'sequencer' },
    };
  },
};