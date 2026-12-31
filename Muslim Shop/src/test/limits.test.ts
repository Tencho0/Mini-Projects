import { env } from 'cloudflare:test';
import { beforeEach, expect, it } from 'vitest';
import { recordWithdrawal, WITHDRAWALS_PER_HOUR } from '../worker/domain/orders';
import { DEVICES_MAX } from '../worker/lib/session';
import { NOW, count, harness, seed, token } from './helpers';

/** Безплатният план дава 5 милиона прочетени реда на ден. Никоя заявка на непознат не бива да поскъпва с времето. */
beforeEach(seed);
const GOOGLE = { uid: 'uid-admin', email: 'admin@example.com', provider: 'google.com', googleId: '1000' };

/** Брои прочетените редове на всичко, което минава през базата. */
function meter() {
  let rows = 0;
  const add = <T>(r: T) => { for (const x of Array.isArray(r) ? r : [r]) rows += (x as D1Result).meta?.rows_read ?? 0; return r; };
  const wrap = (s: D1PreparedStatement): D1PreparedStatement => new Proxy(s, { get: (t, k) => {
    if (k === 'raw_') return t;
    if (k === 'bind') return (...a: unknown[]) => wrap(t.bind(...a));
    if (k === 'first') return async (col?: string) => { const r = add(await t.all<Record<string, unknown>>()).results[0]; return r ? (col ? r[col] : r) : null; };
    if (k === 'all' || k === 'run') return async () => add(await t[k]());
    return Reflect.get(t, k);
  } });
  const DB = { prepare: (q: string) => wrap(env.DB.prepare(q)), batch: async (l: D1PreparedStatement[]) => add(await env.DB.batch(l.map((s) => (s as unknown as { raw_: D1PreparedStatement }).raw_))) } as unknown as D1Database;
  return { DB, take: () => { const n = rows; rows = 0; return n; } };
}
const many = (sql: string, n: number) => env.DB.prepare(`WITH RECURSIVE k(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM k WHERE i < ${n}) ${sql}`).run();

it('много входове с един токен: устройствата са до 10, най-старите излизат, а цената не расте', async () => {
  const h = harness(), m = meter(), t = await token(), first = await h.login();
  await many("INSERT INTO customers (id, firebase_uid, email, created_at) SELECT 5000 + i, 'u' || i, 'u' || i || '@example.com', 1 FROM k", 500);
  await many("INSERT INTO sessions (id_hash, customer_id, is_admin, created_at, expires_at) SELECT 's' || i, 5000 + i, 0, 1, 2 FROM k", 500); // чужди и изтекли
  for (let i = 0; i < 14; i++) { h.state.now++; expect((await h.signIn(t, { vars: { DB: m.DB } })).status).toBe(204); if (i === 11) m.take(); }
  expect(m.take() / 2).toBeLessThan(60);
  expect(await env.DB.prepare('SELECT COUNT(*) n FROM sessions WHERE customer_id < 5000').first('n')).toBe(DEVICES_MAX);
  expect((await h.req('/profil', {}, first)).status).toBe(303);
});

it('„Профил“ и „Моите курсове“ не четат чуждите заявки', async () => {
  const h = harness(), m = meter(), ana = await h.login();
  await many("INSERT INTO customers (id, firebase_uid, email, created_at) SELECT 5000 + i, 'u' || i, 'u' || i || '@example.com', 1 FROM k", 500);
  await many("INSERT INTO orders (code, course_id, customer_id, amount_cents, terms_version, consents_json, created_at, expires_at) SELECT printf('k%05d', i), 1, 5000 + i, 1990, 'v', '[]', 1, 2 FROM k", 500);
  for (const path of ['/profil', '/moite-kursove']) { await (await h.req(path, {}, ana, { DB: m.DB })).text(); expect(m.take(), path).toBeLessThan(60); }
});

it('страницата на един курс не поскъпва с другите курсове', async () => {
  const h = harness(), m = meter(), read = async () => { const r = await h.req('/kursove/a', {}, undefined, { DB: m.DB }); expect(r.status).toBe(200); await r.text(); return m.take(); };
  const before = await read(); expect(before).toBeGreaterThan(0);
  await many("INSERT INTO courses (id, slug, title, subtitle, price_cents, is_published) SELECT 100 + i, 'kurs-' || i, 'К', '', 1990, 1 FROM k", 20);
  await many("INSERT INTO lessons (course_id, slug, position, title) SELECT 100 + (i % 20) + 1, 'urok-' || i, i, 'У' FROM k", 200);
  expect(await read()).toBe(before);
});

it('отказ: приетият и отказаният четат малко и при хиляди стари', async () => {
  const m = meter(), w = { code: 'не знам', name: 'Ана', email: 'ana@example.com' };
  await many(`INSERT INTO withdrawals (order_code, name, email, created_at) SELECT 'не знам', 'Боклук ' || i, 'x@example.com', ${NOW - 7200} FROM k`, 2000);
  expect(await recordWithdrawal(m.DB, w, NOW)).toBe(NOW); expect(m.take()).toBeLessThan(90);
  await many(`INSERT INTO withdrawals (order_code, name, email, created_at) SELECT 'не знам', 'Боклук ' || i, 'x@example.com', ${NOW} FROM k`, WITHDRAWALS_PER_HOUR);
  m.take(); expect(await recordWithdrawal(m.DB, { ...w, name: 'Друг' }, NOW)).toBeNull();
  expect(m.take()).toBeLessThan(50); // по-малко от 5 милиона дори при 100 000 опита
});

it('купчина фалшиви откази не скрива истинските и се разчиства наведнъж', async () => {
  const h = harness(), ana = await h.login(), admin = await h.login(GOOGLE);
  const me = await env.DB.prepare("SELECT id FROM customers WHERE email = 'ana@example.com'").first('id');
  await env.DB.prepare("INSERT INTO orders (code, course_id, customer_id, amount_cents, terms_version, consents_json, created_at, expires_at) VALUES ('482919', 1, ?, 1990, 'v', '[]', 1, 2)").bind(me).run();
  await many("INSERT INTO withdrawals (order_code, name, email, created_at) SELECT '99999' || i, 'Боклук', 'x@example.com', 5 FROM k", 300);
  await env.DB.batch([
    env.DB.prepare("INSERT INTO withdrawals (order_code, name, email, created_at) VALUES ('не знам', 'Емине Хасанова', 'Emine@example.com', 1)"),
    env.DB.prepare("INSERT INTO withdrawals (order_code, name, email, created_at) VALUES ('482919', 'Ана', 'ana@example.com', 9)"),
  ]);
  const html = async (path: string) => (await h.req(path, {}, admin)).text();
  expect(await html('/admin')).toContain('Ана'); // познатият код е пръв, макар и най-нов
  for (const q of ['емине', 'emine@example.com', 'ХАСАНОВА']) expect(await html(`/admin/zayavki?q=${encodeURIComponent(q)}`), q).toContain('Емине Хасанова');

  const list = await html('/admin/zayavki?s=otkazi'); expect(list).toContain('Откази (302)');
  const ids = list.match(/name="ids" value="([^"]+)"/)![1]!; expect(ids.split(',')).toHaveLength(100);
  const known = await env.DB.prepare("SELECT id FROM withdrawals WHERE order_code = '482919'").first('id');
  const open = () => env.DB.prepare('SELECT COUNT(*) n FROM withdrawals WHERE handled_at IS NULL').first('n');
  await h.form('/admin/withdrawals/dismiss', { ids }, admin); expect(await open()).toBe(302); // без отметка нищо
  expect((await h.form('/admin/withdrawals/dismiss', { ids, seen: '1' }, ana)).status).toBe(403); expect(await open()).toBe(302);
  await h.form('/admin/withdrawals/dismiss', { ids: `${ids.split(',').slice(1).join(',')},${known}`, seen: '1' }, admin);
  expect(await open()).toBe(203); // познатият код остава
  expect(await count('withdrawals')).toBe(302);
});
