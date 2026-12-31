// npm run restore -- <копие> --check               пробно възстановяване на този компютър, във временна база
// npm run restore -- <копие> staging | production  само в празна база: нищо съществуващо не се презаписва
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { countsSql, password, unlock } from './backup-file.mjs';
import { query, stop, target, wrangler } from './wrangler.mjs';

const [file, where] = process.argv.slice(2);
const usage = 'npm run restore -- <копие> --check, staging или production';
if (!file) stop(usage);
const dir = mkdtempSync(join(tmpdir(), 'shop-'));
process.on('exit', () => rmSync(dir, { recursive: true, force: true })); // и при отказ
const flags = where === '--check' ? ['--local', '--persist-to', join(dir, 'state')] : target(where === '--local' ? '' : where, usage).flags;
{
  let sql;
  try { sql = unlock(readFileSync(file), await password()); } catch { stop('грешна парола или повреден файл'); }
  const expected = JSON.parse(sql.slice(3, sql.indexOf('\n')));
  const [{ n }] = query(flags, "SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'");
  if (n > 0) stop('базата не е празна. Създайте нова, възстановете в нея и сменете database_id.');
  const path = join(dir, 'shop.sql');
  writeFileSync(path, sql);
  if (wrangler(['d1', 'execute', 'DB', ...flags, '--yes', '--file', path], true).status !== 0) stop('възстановяването не мина');
  const [actual] = query(flags, countsSql(Object.keys(expected)));
  const wrong = Object.keys(expected).filter((t) => actual[t] !== expected[t]);
  if (wrong.length) stop(`различен брой редове: ${wrong.map((t) => `${t} ${actual[t]} вместо ${expected[t]}`).join(', ')}`);
  if (query(flags, 'PRAGMA foreign_key_check').length) stop('има редове, които сочат към липсващи');
  console.log(`Възстановено и сверено: ${JSON.stringify(actual)}`);
}
