// npm run seed -- --local | --remote
// Зарежда всички курсове от seed/. Повторното пускане обновява, не дублира.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { seedStatements } from './seed-sql.mjs';
import { requireAccount, stop, wrangler } from './wrangler.mjs';

const where = process.argv[2];
if (where !== '--local' && where !== '--remote') stop('npm run seed -- --local или --remote');
if (where === '--remote') requireAccount();

const sql = readdirSync('seed').filter((f) => f.endsWith('.json')).flatMap((f) => {
  const course = JSON.parse(readFileSync(`seed/${f}`, 'utf8'));
  const images = ['cover', ...course.lessons.flatMap((l) => [l.slug, `${l.slug}-s`])];
  const missing = images.filter((i) => !existsSync(`public/img/${course.slug}/${i}.webp`));
  if (missing.length) stop(`${f}: липсват снимки ${missing.join(', ')} в public/img/${course.slug}/`);
  return seedStatements(course);
});
mkdirSync('.wrangler', { recursive: true });
writeFileSync('.wrangler/seed.sql', sql.map((s) => `${s};\n`).join(''));
if (wrangler(['d1', 'execute', 'DB', where, '--yes', '--file', '.wrangler/seed.sql']).status !== 0) stop('зареждането не мина');

const left = wrangler(['d1', 'execute', 'DB', where, '--json', '--command', 'SELECT slug FROM lessons WHERE position >= 1000'], true);
if (left.status !== 0) stop('не мога да проверя за останали уроци');
const names = JSON.parse(left.stdout)[0].results.map((r) => r.slug);
if (names.length) console.warn(`ВНИМАНИЕ: уроци в базата, които ги няма във файла (сменен адрес?): ${names.join(', ')}. Още се виждат в курса.`);
