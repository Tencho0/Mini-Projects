import { env } from 'cloudflare:test';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { nightly } from '../worker/domain/cleanup';
import worker from '../worker/index';
import { seed } from './helpers';

const db = env.DB, at = (iso: string) => Date.parse(iso) / 1000, DAY = 86400;
const NOW = at('2027-03-15T02:00:00Z'); // 04:00 в София, часът на нощната задача
const ZERO = { cancelled: 0, names: 0, sessions: 0, counted: 0, events: 0, days: 0 };
beforeEach(async () => {
  await db.prepare('DELETE FROM event_counts').run(); await seed();
  await db.prepare("INSERT INTO customers (id, email, created_at) VALUES (1, 'ana@example.com', 1), (2, 'b@example.com', 1), (3, 'c@example.com', 1)").run();
});
afterEach(() => { vi.restoreAllMocks(); });

const order = (id: number, o: Record<string, unknown>) => {
  const row = { id, code: String(100_000 + id), course_id: 1, customer_id: null, payer_name: 'Ана Примерова', amount_cents: 1990, status: 'awaiting_payment', terms_version: 'v', consents_json: '[]', payment_ref: `R${id}`, admin_note: 'бележка', created_at: 1, expires_at: NOW + DAY, ...o };
  return db.prepare(`INSERT INTO orders (${Object.keys(row).join()}) VALUES (${Object.keys(row).map(() => '?').join()})`).bind(...Object.values(row));
};
const orders = () => db.prepare('SELECT * FROM orders ORDER BY id').all<Record<string, unknown>>().then((r) => r.results);
const paid = { status: 'paid', paid_cents: 1990 }, back = { status: 'refunded', paid_cents: 1990, refunded_cents: 1990, refunded_by: 'admin' };
const twice = async (now = NOW) => { const first = await nightly(db, now), after = JSON.stringify(await orders()); expect(await nightly(db, now)).toEqual(ZERO); expect(JSON.stringify(await orders())).toBe(after); return first; };

it('чакаща заявка важи до края на обещания ден, после се отменя (FR-17)', async () => {
  await db.batch([
    order(1, { customer_id: 1, expires_at: at('2027-03-14T21:59:59Z') }), // последната секунда на 14 март в София
    order(2, { customer_id: 2, expires_at: at('2027-03-14T22:00:00Z') }), // първата на 15 март: денят още тече
    order(3, { ...paid, paid_at: NOW - DAY, expires_at: 2 }), order(4, { ...back, paid_at: NOW - DAY, refunded_at: NOW - 1, expires_at: 2 }),
    order(5, { status: 'cancelled', cancelled_at: NOW - DAY, expires_at: 2 }),
  ]);
  const before = await orders();
  expect(await twice()).toEqual({ ...ZERO, cancelled: 1 });
  expect(await orders()).toEqual([{ ...before[0], status: 'cancelled', cancelled_at: NOW }, ...before.slice(1)]);
  expect((await nightly(db, NOW + DAY)).cancelled).toBe(1);
});

it('името на платеца: 60 дни след плащане, 30 след отмяна, нищо друго от заявката не се променя', async () => {
  const d60 = NOW - 60 * DAY, d30 = NOW - 30 * DAY;
  await db.batch([
    order(1, { ...paid, paid_at: d60 }), order(2, { ...paid, paid_at: d60 + 1 }),
    order(3, { status: 'cancelled', cancelled_at: d30 }), order(4, { status: 'cancelled', cancelled_at: d30 + 1 }),
    order(5, { ...back, paid_at: d60, refunded_at: NOW - DAY }), order(6, { ...back, paid_at: d60 + 1, refunded_at: NOW - DAY }),
    order(7, { ...paid, paid_at: d30, cancelled_at: d60 }), // закъсняло плащане по отменена заявка: важи срокът от плащането
  ]);
  const before = await orders();
  expect(await twice()).toEqual({ ...ZERO, names: 3 });
  expect(await orders()).toEqual(before.map((o) => ([1, 3, 5].includes(o.id as number) ? { ...o, payer_name: null } : o)));
});

it('заявка, отменена през нощта, пази името още 30 дни', async () => {
  await order(1, { expires_at: 2 }).run();
  await nightly(db, NOW);
  expect((await nightly(db, NOW + 30 * DAY - 1)).names).toBe(0);
  expect((await nightly(db, NOW + 30 * DAY)).names).toBe(1);
});

it('сесии, събития и дневни броячи на границата', async () => {
  const keep = at('2026-02-14T22:00:00Z'); // 15 февруари 2026 г. в София
  const event = (t: number) => db.prepare("INSERT INTO events (name, view_id, app, created_at) VALUES ('page_viewed', ?, 'other', ?)").bind(`v${t}`, t);
  await db.batch([
    event(keep - 1), event(keep), event(NOW),
    ...[Math.floor(keep / DAY) - 1, Math.floor(keep / DAY), Math.floor(NOW / DAY)].map((d) => db.prepare('INSERT INTO event_days VALUES (?, 1)').bind(d)),
    ...[NOW, NOW + 1].map((t) => db.prepare('INSERT INTO sessions (id_hash, customer_id, created_at, expires_at) VALUES (?, 1, 1, ?)').bind(`s${t}`, t)),
    db.prepare("INSERT INTO event_counts VALUES (?, 'page_viewed', 1, '', 5)").bind(at('2026-02-13T22:00:00Z')),
    db.prepare("INSERT INTO withdrawals (order_code, name, email, created_at) VALUES ('100001', 'Ана', 'ana@example.com', 1)"),
  ]);
  expect(await twice()).toEqual({ ...ZERO, sessions: 1, counted: 1, events: 1, days: 1 });
  const list = async (sql: string) => (await db.prepare(sql).raw()).flat();
  expect(await list('SELECT created_at FROM events ORDER BY 1')).toEqual([keep, NOW]);
  expect(await list('SELECT day FROM event_days ORDER BY 1')).toEqual([Math.floor(keep / DAY), Math.floor(NOW / DAY)]);
  expect(await list('SELECT expires_at FROM sessions')).toEqual([NOW + 1]);
  expect(await list('SELECT day, n FROM event_counts')).toEqual([keep, 1]);
  expect(await list('SELECT name FROM withdrawals')).toEqual(['Ана']);
  expect(await list('SELECT COUNT(*) FROM customers')).toEqual([3]);
});

it('след много пропуснати нощи дневните бройки наваксват, през празни дни и двете смени на часа', async () => {
  const days = ['2026-10-24T22:30:00Z', '2026-10-25T21:30:00Z', '2026-12-31T22:30:00Z', '2027-03-28T20:30:00Z'], now = at('2027-06-01T02:00:00Z');
  await db.batch(days.map((d) => db.prepare("INSERT INTO events (name, view_id, course_id, app, created_at) VALUES ('page_viewed', ?, 1, 'other', ?)").bind(d, at(d))));
  let nights = 0;
  while ((await nightly(db, now)).counted) nights++;
  expect(nights).toBe(3); // три дни събития са на повече от 40 дни един от друг
  expect((await db.prepare('SELECT day, n FROM event_counts ORDER BY day').raw())).toEqual([
    [at('2026-10-24T21:00:00Z'), 2], [at('2026-12-31T22:00:00Z'), 1], [at('2027-03-27T22:00:00Z'), 1], // 25 октомври е с 25 часа, 28 март с 23
  ]);
});

it('ден се затваря чак след още едно денонощие', async () => {
  const day = at('2027-03-13T22:00:00Z'); // краят на 13 март
  await db.prepare("INSERT INTO events (name, view_id, app, created_at) VALUES ('page_viewed', 'a', 'other', ?)").bind(day - 1).run();
  expect((await nightly(db, day + DAY - 1)).counted).toBe(0);
  expect((await nightly(db, day + DAY)).counted).toBe(1);
});

it('нощното събитие на Worker-а наистина я пуска и записва само бройки', async () => {
  await order(1, { expires_at: 2 }).run();
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  await worker.scheduled({} as never, env as never);
  expect((await orders())[0]!.status).toBe('cancelled');
  expect(JSON.parse(log.mock.calls[0]![0] as string)).toEqual({ nightly: { ...ZERO, cancelled: 1 } });
});
