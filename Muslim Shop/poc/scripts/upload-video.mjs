// Единственият начин за качване в R2. Отказва, ако хранилището би минало тавана.
// npm run upload -- <файл> <ключ> [--local]
import { spawnSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';

const BUCKET = 'istorii-poc-media';
const CAP = 5e9;        // безплатни са 10 GB; половината е запас
const MAX_FILE = 3e8;   // wrangler качва до 315 MB
const [file, key, where] = process.argv.slice(2);
const stop = (m) => { console.error(`СПРЯНО: ${m}`); process.exit(1); };

if (!file || !/^[a-z0-9-]+(\/[a-z0-9-]+)*\/[a-z0-9.-]+\.(mp4|pdf)$/.test(key ?? '')) stop('npm run upload -- <файл> <курс>/<урок>/v1.mp4 [--local]');
const local = where === '--local';
const size = statSync(file).size;
if (size > MAX_FILE) stop(`файлът е ${(size / 1e6).toFixed(0)} MB, а таванът е ${MAX_FILE / 1e6} MB`);

const wrangler = (args, capture) => spawnSync(process.execPath, ['node_modules/wrangler/bin/wrangler.js', ...args], {
  encoding: 'utf8', stdio: capture ? 'pipe' : 'inherit', env: { ...process.env, WRANGLER_HIDE_BANNER: 'true', WRANGLER_SEND_METRICS: 'false' },
});

if (!local) {
  if (!/"account_id":\s*"[0-9a-f]{32}"/.test(readFileSync('wrangler.jsonc', 'utf8'))) stop('в wrangler.jsonc няма account_id');
  const r = wrangler(['r2', 'bucket', 'info', BUCKET, '--jurisdiction', 'eu', '--json'], true);
  const used = parseSize(r.stdout);
  if (r.status !== 0 || used === null) stop(`не мога да прочета колко е заето:\n${r.stdout}${r.stderr}`);
  if (used + size > CAP) stop(`заети ${(used / 1e9).toFixed(2)} GB + нов файл биха минали ${CAP / 1e9} GB`);
  console.log(`Заети ${(used / 1e9).toFixed(2)} GB от ${CAP / 1e9} GB`);
}
const type = key.endsWith('.pdf') ? 'application/pdf' : 'video/mp4';
process.exit(wrangler(['r2', 'object', 'put', `${BUCKET}/${key}`, '--file', file, '--content-type', type, '--jurisdiction', 'eu', local ? '--local' : '--remote']).status ?? 1);

function parseSize(out) {
  try {
    const m = String(JSON.parse(out).bucket_size).match(/^([\d.]+)\s*([kKMGT]?i?)B?$/);
    if (!m) return null;
    const unit = { '': 1, k: 1e3, M: 1e6, G: 1e9, T: 1e12 }[m[2].replace('i', '').replace('K', 'k')];
    return Number(m[1]) * unit * (m[2].endsWith('i') ? 1.1 : 1);
  } catch { return null; }
}
