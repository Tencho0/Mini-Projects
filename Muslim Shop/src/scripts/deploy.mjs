// npm run deploy -- staging | production [--check]
// Единственият път за качване: проверки, тестове, копие на базата, миграции, качване. С --check само проверява и нищо не променя.
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { SECRETS, problems } from './preflight.mjs';
import { query, readConfig, stop, target, wrangler } from './wrangler.mjs';

const [where, mode] = process.argv.slice(2), checkOnly = mode === '--check';
if (!['staging', 'production'].includes(where) || (mode && !checkOnly)) stop('npm run deploy -- staging или production, по желание с --check');
const node = (...args) => spawnSync(process.execPath, args, { stdio: 'inherit' }).status === 0;

const found = problems(readConfig(), where, {
  legalText: readFileSync('worker/pages/legal.tsx', 'utf8') + readFileSync('worker/domain/orders.ts', 'utf8'), // и текстовете на отметките
  seedText: readdirSync('seed').filter((f) => f.endsWith('.json')).map((f) => readFileSync(`seed/${f}`, 'utf8')).join(),
});
if (found.length) stop(`${where} още не може да се качи:\n- ${found.join('\n- ')}`);
if (spawnSync('git', ['status', '--porcelain', '.'], { encoding: 'utf8' }).stdout.trim()) stop('има незаписани промени в git');

if (!node('scripts/build-client.mjs')) stop('скриптовете за вход не се събраха');
if (!node('node_modules/typescript/bin/tsc', '--noEmit')) stop('има грешки в типовете');
if (!node('node_modules/vitest/vitest.mjs', 'run')) stop('тестовете не минават');
if (wrangler(['deploy', '--env', where, '--dry-run']).status !== 0) stop('пробното събиране не мина');
if (checkOnly) { console.log('Всичко е наред. Нищо не е качено.'); process.exit(0); }

const at = target(where);
const secrets = wrangler(['secret', 'list', '--env', where, '--format', 'json'], true);
const missing = SECRETS.filter((s) => !secrets.stdout.includes(`"${s}"`));
if (missing.length) console.warn(`ВНИМАНИЕ: липсват тайни ${missing.join(', ')}. Слагат се с: npx wrangler secret put <име> --env ${where}`);
if (where === 'production') {
  if (missing.length) stop('истинският сайт не се качва без тях');
  const io = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await io.question('Качване на ИСТИНСКИЯ сайт. Напишете production, за да продължите: ');
  io.close();
  if (answer !== 'production') stop('отказано');
}
const hasTables = query(at.flags, "SELECT COUNT(*) AS n FROM sqlite_master WHERE name = 'customers'")[0].n > 0;
if (hasTables && !node('scripts/backup.mjs', where)) stop('без копие на базата не продължаваме');
if (wrangler(['d1', 'migrations', 'apply', 'DB', ...at.flags]).status !== 0) stop('миграцията не мина. Старият сайт работи.');
if (wrangler(['deploy', '--env', where]).status !== 0) stop('качването не мина. Старият сайт работи.');
