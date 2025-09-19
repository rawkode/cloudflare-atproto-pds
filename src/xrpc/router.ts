import type { Env } from '../env';

type XrpcHandler = {
  handler: (params: any, ctx: any) => Promise<any>;
};

type XrpcMethod = {
  type: 'query' | 'procedure' | 'subscription';
  handler: (params: any, ctx: any) => Promise<any>;
};

export class XrpcRouter {
  private routes = new Map<string, XrpcMethod>();

  register(id: string, method: XrpcMethod) {
    this.routes.set(id, method);
  }

  registerQuery(id: string, handler: XrpcHandler) {
    this.register(id, { type: 'query', ...handler });
  }

  registerProcedure(id: string, handler: XrpcHandler) {
    this.register(id, { type: 'procedure', ...handler });
  }

  registerSubscription(id: string, handler: XrpcHandler) {
    this.register(id, { type: 'subscription', ...handler });
  }

  async handleRequest(request: Request, env: Env): Promise<Response | null> {
    const url = new URL(request.url);
    const pathname = url.pathname;

    if (!pathname.startsWith('/xrpc/')) {
      return null;
    }

    const methodId = pathname.slice(6);
    const method = this.routes.get(methodId);

    if (!method) {
      return new Response(
        JSON.stringify({
          error: 'MethodNotImplemented',
          message: `XRPC method not implemented: ${methodId}`
        }),
        {
          status: 501,
          headers: { 'Content-Type': 'application/json' },
        }
      );
    }

    try {
      const ctx = this.createContext(env);

      if (method.type === 'query' && request.method === 'GET') {
        const params = Object.fromEntries(url.searchParams);
        const result = await method.handler({ params, auth: null }, ctx);
        return new Response(JSON.stringify(result.body), {
          status: 200,
          headers: {
            'Content-Type': result.headers?.['content-type'] || 'application/json',
            ...result.headers
          },
        });
      } else if (method.type === 'procedure' && request.method === 'POST') {
        const body = await request.json();
        const result = await method.handler({ input: { body }, auth: null }, ctx);
        return new Response(JSON.stringify(result.body), {
          status: 200,
          headers: {
            'Content-Type': result.headers?.['content-type'] || 'application/json',
            ...result.headers
          },
        });
      } else if (method.type === 'subscription') {
        if (request.headers.get('upgrade') !== 'websocket') {
          return new Response('WebSocket upgrade required', { status: 426 });
        }

        const result = await method.handler({ params: Object.fromEntries(url.searchParams), auth: null }, ctx);

        if (result.body?.upgrade === 'websocket' && result.body?.durableObject === 'sequencer') {
          // Forward WebSocket upgrade to Sequencer Durable Object
          const sequencerId = env.SEQUENCER.idFromName('main');
          const sequencer = env.SEQUENCER.get(sequencerId);
          return sequencer.fetch('https://sequencer/subscribe', request);
        }

        return new Response('WebSocket subscriptions not configured', {
          status: 501,
        });
      }

      return new Response(
        JSON.stringify({
          error: 'MethodNotAllowed',
          message: 'Invalid method for this endpoint'
        }),
        {
          status: 405,
          headers: { 'Content-Type': 'application/json' },
        }
      );
    } catch (error) {
      console.error('XRPC error:', error);
      return new Response(
        JSON.stringify({
          error: 'InternalServerError',
          message: 'Internal server error'
        }),
        {
          status: 500,
          headers: { 'Content-Type': 'application/json' },
        }
      );
    }
  }

  private createContext(env: Env) {
    return {
      env,
    };
  }
}