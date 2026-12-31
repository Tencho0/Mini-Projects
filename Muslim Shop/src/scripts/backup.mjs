// npm run backup -- --local | staging | production
// Копие на базата, компресирано и шифровано с парола, в backups/ (извън git). Без паролата копието е безполезно: пазете я отделно от него.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { countsSql, lock, password } from './backup-file.mjs';
import { query, stop, target, wrangler } from './wrangler.mjs';

const at = target(process.argv[2], 'npm run backup -- --local, staging или production');
const secret = await password();
const dir = mkdtempSync(join(tmpdir(), 'shop-'));
// При всеки изход, и при отказ: нешифрованото копие не остава на диска.
process.on('exit', () => rmSync(dir, { recursive: true, force: true }));
{
  const tables = query(at.flags, "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' ORDER BY name").map((r) => r.name);
  if (!tables.length) stop('базата е празна, няма какво да се копира');
  const count = () => JSON.stringify(query(at.flags, countsSql(tables))[0]);
  const before = count();
  const file = join(dir, 'shop.sql');
  if (wrangler(['d1', 'export', 'DB', ...at.flags, '--skip-confirmation', '--output', file], true).status !== 0) stop('извличането не мина');
  if (count() !== before) stop('някой е писал в базата по време на копирането. Пуснете командата пак.');
  mkdirSync('backups', { recursive: true });
  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
  const out = `backups/${at.name}-${stamp}.bak`;
  writeFileSync(out, lock(`-- ${before}\n${readFileSync(file, 'utf8')}`, secret));
  console.log(`Готово: ${out}\nРедове: ${before}\nПроверете го с: npm run restore -- ${out} --check`);
}
