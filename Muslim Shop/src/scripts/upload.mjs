// Единственият начин за качване в R2. Отказва, ако хранилището би минало тавана.
// npm run upload -- <файл> <ключ> [--local]
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { BUCKET, requireAccount, stop, wrangler } from './wrangler.mjs';

const CAP = 5e9;        // безплатни са 10 GB; половината е запас
const MAX_FILE = 3e8;   // wrangler качва до 315 MB
// Показателят на Cloudflare закъснява, затова помним и какво сме качили. Файлът се записва в git.
const LEDGER = 'uploads.json';
const [file, key, where] = process.argv.slice(2);

if (!file || !/^[a-z0-9-]+(\/[a-z0-9-]+)*\/[a-z0-9.-]+\.(mp4|pdf)$/.test(key ?? '')) stop('npm run upload -- <файл> <курс>/<урок>/v1.mp4 [--local]');
const local = where === '--local';
const size = statSync(file).size;
const ledger = existsSync(LEDGER) ? JSON.parse(readFileSync(LEDGER, 'utf8')) : {};
if (size > MAX_FILE) stop(`файлът е ${(size / 1e6).toFixed(0)} MB, а таванът е ${MAX_FILE / 1e6} MB`);

if (!local) {
  requireAccount();
  const r = wrangler(['r2', 'bucket', 'info', BUCKET, '--jurisdiction', 'eu', '--json'], true);
  const reported = parseSize(r.stdout);
  if (r.status !== 0 || reported === null) stop(`не мога да прочета колко е заето:\n${r.stdout}${r.stderr}`);
  const used = Math.max(reported, Object.values(ledger).reduce((a, b) => a + b, 0));
  if (used + size > CAP) stop(`заети ${(used / 1e9).toFixed(2)} GB + нов файл биха минали ${CAP / 1e9} GB`);
  console.log(`Заети ${(used / 1e9).toFixed(2)} GB от ${CAP / 1e9} GB`);
}
const type = key.endsWith('.pdf') ? 'application/pdf' : 'video/mp4';
const status = wrangler(['r2', 'object', 'put', `${BUCKET}/${key}`, '--file', file, '--content-type', type, '--jurisdiction', 'eu', local ? '--local' : '--remote']).status ?? 1;
if (status === 0 && !local) writeFileSync(LEDGER, `${JSON.stringify({ ...ledger, [key]: size }, null, 2)}\n`);
process.exit(status);

function parseSize(out) {
  try {
    const m = String(JSON.parse(out).bucket_size).match(/^([\d.]+)\s*([kKMGT]?i?)B?$/);
    if (!m) return null;
    const unit = { '': 1, k: 1e3, M: 1e6, G: 1e9, T: 1e12 }[m[2].replace('i', '').replace('K', 'k')];
    return Number(m[1]) * unit * (m[2].endsWith('i') ? 1.1 : 1);
  } catch { return null; }
}
