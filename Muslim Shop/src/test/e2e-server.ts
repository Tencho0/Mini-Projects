// Само за test/browser-account.mjs: истинският сайт, но с ключ и отговори от изкуствения Firebase на пробата.
import { createLocalJWKSet } from 'jose';
import { createApp } from '../worker/app';
import type { Env } from '../worker/env';

type TestEnv = Env & { JWKS_B64: string; FAKE_FIREBASE: string };
export default {
  fetch(req: Request, env: TestEnv, ctx: ExecutionContext) {
    const app = createApp({
      keys: createLocalJWKSet(JSON.parse(atob(env.JWKS_B64))),
      lookup: async (idToken) => (await fetch(env.FAKE_FIREBASE, { method: 'POST', body: idToken })).json(),
      unlink: async () => {},
    });
    return app.fetch(req, env, ctx);
  },
};
