// npm run sales -- stop | open  --local | staging | production  [адрес на курса]
// Спира или отваря новите заявки. Действа веднага, без ново качване. Подадените заявки, достъпът и гледането не се променят.
import { readFileSync, readdirSync } from 'node:fs';
import { SECRETS, problems } from './preflight.mjs';
import { salesSql } from './sales-sql.mjs';
import { confirm, query, readConfig, stop, target, wrangler } from './wrangler.mjs';

const usage = 'npm run sales -- stop production, или npm run sales -- open production <адрес на курса>';
const [what, where, slug] = process.argv.slice(2), open = what === 'open';
if (!open && what !== 'stop') stop(usage);
const at = target(where, usage);
let sql;
try { sql = salesSql(open, slug); } catch (e) { stop(e.message); }

if (open && at.name === 'production') {
  const read = (path) => readFileSync(path, 'utf8');
  const found = problems(readConfig(), 'production', {
    legalText: read('worker/pages/legal.tsx') + read('worker/domain/orders.ts'),
    seedText: readdirSync('seed').filter((f) => f.endsWith('.json')).map((f) => read(`seed/${f}`)).join(),
    sales: true,
  });
  const secrets = wrangler(['secret', 'list', '--env', 'production', '--format', 'json'], true).stdout;
  found.push(...SECRETS.filter((s) => !secrets.includes(`"${s}"`)).map((s) => `липсва тайна ${s}`));
  if (found.length) stop(`продажбите още не може да се отворят:\n- ${found.join('\n- ')}`);
  await confirm(`Отваряне на ИСТИНСКИ продажби за ${slug}.`);
}

const rows = query(at.flags, sql);
if (!rows.length) stop(`няма такъв курс в ${at.name}. Нищо не е променено.`);
for (const r of rows) console.log(`${r.slug}: заявките са ${r.sales_open ? 'ОТВОРЕНИ' : 'СПРЕНИ'}${r.sales_open && !r.is_published ? ', но курсът е скрит и няма да се вижда' : ''}`);
