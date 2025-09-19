import type { Env } from '../../env';
import { getDatabase, getAccount } from '../../worker';
import { accounts } from '../../db/schema';
import { eq } from 'drizzle-orm';

export const createAccount = {
  async handler({ input }: any, ctx: { env: Env }) {
    const { handle, email, password, inviteCode, verificationCode, recoveryKey, plcOp } = input.body;

    const db = getDatabase(ctx.env);
    const existingAccount = await getAccount(ctx.env);

    if (existingAccount) {
      return {
        status: 400,
        body: { error: 'AccountAlreadyExists', message: 'This PDS already has an account' }
      };
    }

    const did = `did:plc:${handle}`;

    await db.insert(accounts).values({
      did,
      handle,
      email,
      status: 'active',
    });

    return {
      body: {
        did,
        didDoc: null,
        handle,
        accessJwt: 'dummy-access-jwt',
        refreshJwt: 'dummy-refresh-jwt',
      },
    };
  },
};

export const deleteAccount = {
  async handler({ input }: any, ctx: { env: Env }) {
    const db = getDatabase(ctx.env);
    const account = await getAccount(ctx.env);

    if (!account) {
      return {
        status: 404,
        body: { error: 'AccountNotFound', message: 'Account not found' }
      };
    }

    await db.delete(accounts).where(eq(accounts.did, account.did));

    return {
      body: {},
    };
  },
};

export const updateEmail = {
  async handler({ input }: any, ctx: { env: Env }) {
    const { email } = input.body;

    const db = getDatabase(ctx.env);
    const account = await getAccount(ctx.env);

    if (!account) {
      return {
        status: 404,
        body: { error: 'AccountNotFound', message: 'Account not found' }
      };
    }

    await db.update(accounts)
      .set({ email })
      .where(eq(accounts.did, account.did));

    return {
      body: {},
    };
  },
};

export const requestPasswordReset = {
  async handler({ input }: any, ctx: { env: Env }) {
    return {
      body: {},
    };
  },
};

export const resetPassword = {
  async handler({ input }: any, ctx: { env: Env }) {
    return {
      body: {},
    };
  },
};

export const createAppPassword = {
  async handler({ input }: any, ctx: { env: Env }) {
    const { name, privileged } = input.body;

    return {
      body: {
        name,
        password: 'app-password-' + Date.now(),
        createdAt: new Date().toISOString(),
        privileged: privileged || false,
      },
    };
  },
};

export const listAppPasswords = {
  async handler({}, ctx: { env: Env }) {
    return {
      body: {
        passwords: [],
      },
    };
  },
};

export const revokeAppPassword = {
  async handler({ input }: any, ctx: { env: Env }) {
    return {
      body: {},
    };
  },
};