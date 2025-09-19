import type { Env } from '../../env';
import { getDatabase } from '../../worker';

export const describeServer = {
  async handler({}, ctx: { env: Env }) {
    return {
      body: {
        did: `did:plc:${ctx.env.PDS_HOSTNAME}`,
        availableUserDomains: [ctx.env.PDS_HOSTNAME],
        inviteCodeRequired: false,
        phoneVerificationRequired: false,
        links: {
          privacyPolicy: null,
          termsOfService: null,
        },
        contact: {
          email: null,
        },
      },
    };
  },
};

export const getServiceAuth = {
  async handler({ params }: any, ctx: { env: Env }) {
    const { aud, lxm, exp } = params;

    if (typeof aud !== 'string') {
      throw new Error('Invalid audience');
    }

    return {
      body: {
        token: 'dummy-service-auth-token',
      },
    };
  },
};

export const createSession = {
  async handler({ input }: any, ctx: { env: Env }) {
    const { identifier, password } = input.body;

    const db = getDatabase(ctx.env);

    return {
      body: {
        did: `did:plc:${ctx.env.PDS_HOSTNAME}`,
        didDoc: null,
        handle: identifier,
        email: null,
        emailConfirmed: false,
        emailAuthFactor: false,
        active: true,
        status: 'active',
        accessJwt: 'dummy-access-jwt',
        refreshJwt: 'dummy-refresh-jwt',
      },
    };
  },
};

export const refreshSession = {
  async handler({ input }: any, ctx: { env: Env }) {
    return {
      body: {
        did: `did:plc:${ctx.env.PDS_HOSTNAME}`,
        didDoc: null,
        handle: ctx.env.PDS_HOSTNAME,
        email: null,
        emailConfirmed: false,
        emailAuthFactor: false,
        active: true,
        status: 'active',
        accessJwt: 'dummy-new-access-jwt',
        refreshJwt: 'dummy-new-refresh-jwt',
      },
    };
  },
};

export const deleteSession = {
  async handler({}, ctx: { env: Env }) {
    return {
      body: {},
    };
  },
};

export const getSession = {
  async handler({}, ctx: { env: Env }) {
    return {
      body: {
        did: `did:plc:${ctx.env.PDS_HOSTNAME}`,
        didDoc: null,
        handle: ctx.env.PDS_HOSTNAME,
        email: null,
        emailConfirmed: false,
        emailAuthFactor: false,
        active: true,
        status: 'active',
      },
    };
  },
};