// Единственият начин за качване в R2. Отказва, ако хранилището би минало тавана.
// npm run upload -- <файл> <ключ> --local | staging | production
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { confirm, stop, target, wrangler } from './wrangler.mjs';

// Безплатните 10 GB са за целия акаунт. Половината остава запас.
const CAPS = { staging: 5e8, production: 5e9 };
const MAX_FILE = 3e8;   // wrangler качва до 315 MB
// Показателят на Cloudflare закъснява, затова помним и какво сме качили. Файлът се записва в git.
const LEDGER = 'uploads.json';
const [file, key, where] = process.argv.slice(2);
const USAGE = 'npm run upload -- <файл> <курс>/<урок>/v1.mp4 --local, staging или production';

if (!file || !/^[a-z0-9-]+(\/[a-z0-9-]+)*\/[a-z0-9.-]+\.(mp4|pdf)$/.test(key ?? '')) stop(USAGE);
const at = target(where, USAGE), local = at.name === 'local', CAP = CAPS[at.name], BUCKET = at.bucket;
const size = statSync(file).size;
const all = existsSync(LEDGER) ? JSON.parse(readFileSync(LEDGER, 'utf8')) : {}, ledger = all[at.name] ?? {};
if (size > MAX_FILE) stop(`файлът е ${(size / 1e6).toFixed(0)} MB, а таванът е ${MAX_FILE / 1e6} MB`);

if (!local) {
  // Качен файл може вече да се гледа и да е запомнен в браузърите, затова поправеното видео е нова версия.
  if (key in ledger) stop(`${key} вече е качен. Качете го като следваща версия, например v2, и я запишете в seed/`);
  if (at.name === 'production') await confirm(`Качване на ${key} в ИСТИНСКИЯ сайт.`);
  const r = wrangler(['r2', 'bucket', 'info', BUCKET, '--jurisdiction', 'eu', '--json'], true);
  const reported = parseSize(r.stdout);
  if (r.status !== 0 || reported === null) stop(`не мога да прочета колко е заето:\n${r.stdout}${r.stderr}`);
  const used = Math.max(reported, Object.values(ledger).reduce((a, b) => a + b, 0));
  if (used + size > CAP) stop(`заети ${(used / 1e9).toFixed(2)} GB + нов файл биха минали ${CAP / 1e9} GB`);
  console.log(`Заети ${(used / 1e9).toFixed(2)} GB от ${CAP / 1e9} GB`);
}
const type = key.endsWith('.pdf') ? 'application/pdf' : 'video/mp4';
const status = wrangler(['r2', 'object', 'put', `${BUCKET}/${key}`, '--file', file, '--content-type', type, '--jurisdiction', 'eu', local ? '--local' : '--remote']).status ?? 1;
if (status === 0 && !local) writeFileSync(LEDGER, `${JSON.stringify({ ...all, [at.name]: { ...ledger, [key]: size } }, null, 2)}\n`);
process.exit(status);

function parseSize(out) {
  try {
    const m = String(JSON.parse(out).bucket_size).match(/^([\d.]+)\s*([kKMGT]?i?)B?$/);
    if (!m) return null;
    const unit = { '': 1, k: 1e3, M: 1e6, G: 1e9, T: 1e12 }[m[2].replace('i', '').replace('K', 'k')];
    return Number(m[1]) * unit * (m[2].endsWith('i') ? 1.1 : 1);
  } catch { return null; }
}
