import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

export const BUCKET = 'shop-media';
export const stop = (m) => { console.error(`СПРЯНО: ${m}`); process.exit(1); };

export function wrangler(args, capture = false) {
  return spawnSync(process.execPath, ['node_modules/wrangler/bin/wrangler.js', ...args], {
    encoding: 'utf8', stdio: capture ? 'pipe' : 'inherit',
    env: { ...process.env, WRANGLER_HIDE_BANNER: 'true', WRANGLER_SEND_METRICS: 'false', CI: '1' },
  });
}

/** Преди всяка команда към облака: акаунтът трябва да е записан в конфигурацията. */
export function requireAccount() {
  if (!/"account_id":\s*"[0-9a-f]{32}"/.test(readFileSync('wrangler.jsonc', 'utf8'))) stop('в wrangler.jsonc няма account_id');
}
