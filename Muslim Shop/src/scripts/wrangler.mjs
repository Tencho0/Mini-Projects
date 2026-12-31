import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

export const stop = (m) => { console.error(`СПРЯНО: ${m}`); process.exit(1); };

/** wrangler.jsonc без коментарите. Низовете се прескачат, за да не се отреже адрес с „//“. */
export const readConfig = () => JSON.parse(readFileSync('wrangler.jsonc', 'utf8').replace(/("(?:[^"\\]|\\.)*")|\/\/.*$/gm, (_, s) => s ?? ''));

/** Къде отива командата: на този компютър, в пробната или в истинската среда. Без посочване не се познава, а се отказва. */
export function target(where, usage) {
  const config = readConfig();
  if (where === '--local') return { name: 'local', bucket: config.r2_buckets[0].bucket_name, flags: ['--local'], config };
  if (where !== 'staging' && where !== 'production') return stop(usage);
  if (!/^[0-9a-f]{32}$/.test(config.account_id ?? '')) stop('в wrangler.jsonc няма account_id');
  const env = config.env?.[where];
  if (!/^[0-9a-f-]{36}$/.test(env?.d1_databases?.[0]?.database_id ?? '')) stop(`средата ${where} още няма база: попълнете database_id в wrangler.jsonc`);
  return { name: where, bucket: env.r2_buckets[0].bucket_name, flags: ['--remote', '--env', where], config: env };
}

export function wrangler(args, capture = false) {
  return spawnSync(process.execPath, ['node_modules/wrangler/bin/wrangler.js', ...args], {
    encoding: 'utf8', stdio: capture ? 'pipe' : 'inherit', maxBuffer: 1e9,
    env: { ...process.env, WRANGLER_HIDE_BANNER: 'true', WRANGLER_SEND_METRICS: 'false', CI: '1' },
  });
}

/** Резултатът от една заявка към базата. */
export function query(flags, sql) {
  const r = wrangler(['d1', 'execute', 'DB', ...flags, '--json', '--command', sql], true);
  if (r.status !== 0) stop(`базата не отговори:\n${r.stdout}${r.stderr}`);
  return JSON.parse(r.stdout)[0].results;
}
