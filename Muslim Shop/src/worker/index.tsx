import { createApp } from './app';
import { nightly } from './domain/cleanup';
import type { Env } from './env';
import { googleKeys, lookupAccount, unlinkGoogle } from './lib/firebase-token';

const app = createApp({ keys: googleKeys, lookup: lookupAccount, unlink: unlinkGoogle });
export default {
  fetch: app.fetch,
  async scheduled(_event, env) {
    console.log(JSON.stringify({ nightly: await nightly(env.DB, Math.floor(Date.now() / 1000)) }));
  },
} satisfies ExportedHandler<Env>;
