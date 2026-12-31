import { isoDay } from '../domain/lessons';
import { isCode } from '../domain/order-code';
import { dayRange, readCents } from '../domain/payments';

export interface AdminOrder {
  id: number; code: string; customerId: number | null; email: string | null; payerName: string | null;
  courseId: number; course: string; amountCents: number; status: string;
  paymentRef: string | null; paidCents: number | null; paidAt: number | null;
  refundedCents: number | null; refundedAt: number | null; refundedBy: string | null;
  isTest: boolean; note: string; createdAt: number; expiresAt: number; cancelledAt: number | null; pending: boolean;
}
interface Row {
  id: number; code: string; customer_id: number | null; email: string | null; payer_name: string | null; course_id: number; course: string;
  amount_cents: number; status: string; payment_ref: string | null; paid_cents: number | null; paid_at: number | null;
  refunded_cents: number | null; refunded_at: number | null; refunded_by: string | null; is_test: number; admin_note: string | null;
  created_at: number; expires_at: number; cancelled_at: number | null; pending: number;
}
// Без зависима подзаявка: иначе D1 би чел всички откази наново за всяка заявка.
const PENDING = 'o.code IN (SELECT order_code FROM withdrawals WHERE handled_at IS NULL)';
const FROM = 'FROM orders o JOIN courses k ON k.id = o.course_id LEFT JOIN customers c ON c.id = o.customer_id';
const ORDER = `SELECT o.id, o.code, o.customer_id, c.email, o.payer_name, o.course_id, k.title AS course, o.amount_cents, o.status, o.payment_ref,
  o.paid_cents, o.paid_at, o.refunded_cents, o.refunded_at, o.refunded_by, o.is_test, o.admin_note, o.created_at, o.expires_at, o.cancelled_at,
  ${PENDING} AS pending ${FROM}`;
const order = (r: Row): AdminOrder => ({
  id: r.id, code: r.code, customerId: r.customer_id, email: r.email, payerName: r.payer_name, courseId: r.course_id, course: r.course,
  amountCents: r.amount_cents, status: r.status, paymentRef: r.payment_ref, paidCents: r.paid_cents, paidAt: r.paid_at,
  refundedCents: r.refunded_cents, refundedAt: r.refunded_at, refundedBy: r.refunded_by, isTest: r.is_test === 1, note: r.admin_note ?? '',
  createdAt: r.created_at, expiresAt: r.expires_at, cancelledAt: r.cancelled_at, pending: r.pending === 1,
});

/* Търсене */

const MONTHS = ['януари', 'февруари', 'март', 'април', 'май', 'юни', 'юли', 'август', 'септември', 'октомври', 'ноември', 'декември'];
const SKIP = new Set(['код', 'основание', 'eur', 'евро', 'г', 'от', 'на', '№']);
const two = (s: string) => s.padStart(2, '0');

/** „31.12.2026“, „31/12/26“, „2026-12-31“ или „31.12“ (последният такъв ден) → „2026-12-31“. */
function readDay(t: string, now: number): string | null {
  if (/^\d{4}-\d\d-\d\d$/.test(t)) return t;
  const m = /^(\d{1,2})[./-](\d{1,2})(?:[./-](\d{4}|\d{2}))?$/.exec(t);
  if (!m) return null;
  const today = isoDay(now), end = `-${two(m[2]!)}-${two(m[1]!)}`;
  if (m[3]) return (m[3].length === 2 ? `20${m[3]}` : m[3]) + end;
  const year = Number(today.slice(0, 4));
  return (year + end > today ? year - 1 : year) + end;
}

/** Думите от търсенето: всички трябва да съвпаднат. Код, изписан с интервали или тирета, става една дума. */
export function searchWords(query: string, now: number): string[] {
  const q = query.toLowerCase().replace(/€/g, ' ')
    .replace(new RegExp(`(\\d{1,2})\\s+(${MONTHS.join('|')})(?:\\s+(\\d{4}))?`, 'g'), (_, d: string, m: string, y?: string) => `${d}.${MONTHS.indexOf(m) + 1}${y ? `.${y}` : ''}`)
    .trim();
  const bare = q.replace(/код|основание|[№#:]/g, ' ').replace(/[\s.]+$/, '').trim(), digits = bare.replace(/\D/g, '');
  if (/^[\d\s.–-]+$/.test(bare) && digits.length === 6 && !dayRange(readDay(bare, now) ?? '')) return [digits];
  return q.replace(/(?<!\S)(\d{3})[\s–-](\d{3})(?!\S)/g, '$1$2').split(/\s+/)
    .map((w) => w.replace(/^[.,:;„“"'()#№]+|[.,:;„“"'()]+$/g, '')).filter((w) => w && !SKIP.has(w)).slice(0, 8);
}

/** Шест цифри с грешна контролна: почти сигурно сгрешен код. */
export const looksMistyped = (words: string[]) => words.some((w) => /^\d{6}$/.test(w) && !isCode(w));

/** Условието за една дума. „31.12“ може да е и ден, и сума, затова всяко възможно значение се брои. */
function condition(w: string, names: { id: number; name: string }[], now: number): { sql: string; args: (string | number)[] } {
  const parts: string[] = [], args: (string | number)[] = [];
  const add = (sql: string, ...a: (string | number)[]) => { parts.push(sql); args.push(...a); };
  if (/^\d{3,6}$/.test(w)) add('instr(o.code, ?) > 0', w);
  const cents = readCents(w);
  if (cents !== null) add('o.amount_cents = ? OR o.paid_cents = ? OR o.refunded_cents = ?', cents, cents, cents);
  const range = dayRange(readDay(w, now) ?? '');
  if (range) add('(o.created_at >= ? AND o.created_at < ?) OR (o.paid_at >= ? AND o.paid_at < ?)', ...range, ...range);
  if (!parts.length) {
    add('instr(c.email, ?) > 0', w);
    add('o.id IN (SELECT value FROM json_each(?))', JSON.stringify(names.filter((n) => n.name.includes(w)).map((n) => n.id)));
  }
  return { sql: `(${parts.join(' OR ')})`, args };
}

export const ORDERS_LIMIT = 50;
/** Адресът на филтъра → условието му. */
export const FILTERS: Record<string, string> = {
  otkazi: PENDING, chakat: "o.status = 'awaiting_payment'", plateni: "o.status = 'paid'", otmeneni: "o.status = 'cancelled'", varnati: "o.status = 'refunded'",
};
export interface Found { orders: AdminOrder[]; counts: Record<string, number> }

/** Числата до филтрите са за същото търсене. filter празно: всички. */
export async function searchOrders(db: D1Database, words: string[], filter: string, now: number): Promise<Found> {
  // lower() и LIKE в SQLite не разпознават главни и малки букви на кирилица, затова имената се сравняват тук.
  // Имената се трият след срока за пазене, така че списъкът остава кратък.
  const names = words.some((w) => /\p{L}/u.test(w))
    ? (await db.prepare('SELECT id, payer_name FROM orders WHERE payer_name IS NOT NULL').all<{ id: number; payer_name: string }>()).results
      .map((r) => ({ id: r.id, name: r.payer_name.toLowerCase() }))
    : [];
  const all = words.map((w) => condition(w, names, now));
  const where = all.map((x) => x.sql).join(' AND ') || '1', args = all.flatMap((x) => x.args);
  const [list, counts] = await db.batch([
    db.prepare(`${ORDER} WHERE ${where}${FILTERS[filter] ? ` AND ${FILTERS[filter]}` : ''} ORDER BY pending DESC, o.created_at DESC, o.id DESC LIMIT ${ORDERS_LIMIT}`).bind(...args),
    db.prepare(`SELECT COUNT(*) AS n, ${Object.entries(FILTERS).map(([k, sql]) => `COALESCE(SUM(${sql}), 0) AS ${k}`).join(', ')} ${FROM} WHERE ${where}`).bind(...args),
  ]) as unknown as [D1Result<Row>, D1Result<Record<string, number>>];
  return { orders: list.results.map(order), counts: counts.results[0]! };
}

/* Откази */

export interface Withdrawal {
  id: number; code: string; name: string | null; email: string | null; createdAt: number; handledAt: number | null;
  /** null: кодът не е на никоя заявка. */
  orderId: number | null; orderStatus: string | null; paidCents: number | null;
}
interface WRow { id: number; order_code: string; name: string | null; email: string | null; created_at: number; handled_at: number | null; order_id: number | null; status: string | null; paid_cents: number | null }
const WITHDRAWAL = `SELECT w.id, w.order_code, w.name, w.email, w.created_at, w.handled_at, o.id AS order_id, o.status, o.paid_cents
  FROM withdrawals w LEFT JOIN orders o ON o.code = w.order_code`;
const withdrawal = (r: WRow): Withdrawal => ({
  id: r.id, code: r.order_code, name: r.name, email: r.email, createdAt: r.created_at, handledAt: r.handled_at,
  orderId: r.order_id, orderStatus: r.status, paidCents: r.paid_cents,
});

export const findWithdrawal = async (db: D1Database, id: number): Promise<Withdrawal | null> => {
  const r = await db.prepare(`${WITHDRAWAL} WHERE w.id = ?`).bind(id).first<WRow>();
  return r && withdrawal(r);
};

export const LOST_LIMIT = 100;
/** Отказите с код, който не е на никоя заявка, най-новите първи: формата е без вход и кодът може да е сгрешен. */
export async function lostWithdrawals(db: D1Database, words: string[]): Promise<{ rows: Withdrawal[]; count: number }> {
  // Търси се в самата база: форма без вход може да натрупа стотици боклуци и истинският отказ не бива да остане зад тях.
  // lower() в SQLite не разпознава кирилица, затова думата се пробва и с главна буква, и изцяло с главни.
  const args = words.flatMap((w) => [w, w.charAt(0).toUpperCase() + w.slice(1), w.toUpperCase()]);
  const where = words.map((_, i) => `(${[1, 2, 3].map((k) => `instr(w.order_code || ' ' || COALESCE(w.name, ''), ?${3 * i + k}) > 0`).join(' OR ')} OR instr(lower(w.email), ?${3 * i + 1}) > 0)`);
  const cond = ['w.handled_at IS NULL', 'o.id IS NULL', ...where].join(' AND ');
  const [rows, n] = await db.batch([
    db.prepare(`${WITHDRAWAL} WHERE ${cond} ORDER BY w.id DESC LIMIT ${LOST_LIMIT}`).bind(...args),
    db.prepare(`SELECT COUNT(*) AS n FROM withdrawals w LEFT JOIN orders o ON o.code = w.order_code WHERE ${cond}`).bind(...args),
  ]) as unknown as [D1Result<WRow>, D1Result<{ n: number }>];
  return { rows: rows.results.map(withdrawal), count: n.results[0]!.n };
}

/* Една заявка */

export interface OrderRight { orderId: number | null; order: string | null; grantedBy: string; grantedAt: number; revokedBy: string | null; revokedAt: number | null; revokeReason: string | null }
export interface OrderDetail {
  order: AdminOrder; withdrawals: Withdrawal[];
  /** Правото, дадено по тази заявка, ако има такова. */
  own: OrderRight | null;
  /** Сегашното право на човека за курса, на каквото и основание да е. */
  active: OrderRight | null;
  /** Друга платена заявка на същия човек за същия курс. */
  otherPaid: string | null;
}
interface RRow { order_id: number | null; code: string | null; granted_by: string; granted_at: number; revoked_by: string | null; revoked_at: number | null; revoke_reason: string | null }

export async function findOrder(db: D1Database, id: number): Promise<OrderDetail | null> {
  const [orders, rights, withdrawals, others] = await db.batch([
    db.prepare(`${ORDER} WHERE o.id = ?`).bind(id),
    db.prepare(`SELECT e.order_id, x.code, e.granted_by, e.granted_at, e.revoked_by, e.revoked_at, e.revoke_reason
                  FROM orders o JOIN entitlements e ON e.customer_id = o.customer_id AND e.course_id = o.course_id LEFT JOIN orders x ON x.id = e.order_id
                 WHERE o.id = ? ORDER BY e.id DESC`).bind(id),
    db.prepare(`${WITHDRAWAL} WHERE w.order_code = (SELECT code FROM orders WHERE id = ?) ORDER BY w.handled_at IS NOT NULL, w.created_at LIMIT 20`).bind(id),
    db.prepare(`SELECT x.code FROM orders o JOIN orders x ON x.customer_id = o.customer_id AND x.course_id = o.course_id AND x.id <> o.id AND x.status = 'paid'
                 WHERE o.id = ? LIMIT 1`).bind(id),
  ]) as unknown as [D1Result<Row>, D1Result<RRow>, D1Result<WRow>, D1Result<{ code: string }>];
  const row = orders.results[0];
  if (!row) return null;
  const all = rights.results.map((r): OrderRight => ({
    orderId: r.order_id, order: r.code, grantedBy: r.granted_by, grantedAt: r.granted_at, revokedBy: r.revoked_by, revokedAt: r.revoked_at, revokeReason: r.revoke_reason,
  }));
  return {
    order: order(row), withdrawals: withdrawals.results.map(withdrawal), own: all.find((r) => r.orderId === id) ?? null,
    active: all.find((r) => r.revokedAt === null) ?? null, otherPaid: others.results[0]?.code ?? null,
  };
}

/** Коя заявка вече има този номер на превода. */
export const codeByRef = (db: D1Database, ref: string) => db.prepare('SELECT code FROM orders WHERE payment_ref = ?').bind(ref).first<string>('code');

/* „Днес“ */

export interface Today {
  withdrawals: Withdrawal[]; withdrawalCount: number; waiting: number;
  oldest: { id: number; name: string | null; createdAt: number } | null;
}
export const TODAY_LIMIT = 5;
/** Отказите с позната заявка са първи, после най-старите. Тестовите заявки не чакат никого. */
export async function today(db: D1Database): Promise<Today> {
  const [list, n, waiting, oldest] = await db.batch([
    db.prepare(`${WITHDRAWAL} WHERE w.handled_at IS NULL ORDER BY o.id IS NULL, w.created_at, w.id LIMIT ${TODAY_LIMIT}`),
    db.prepare('SELECT COUNT(*) AS n FROM withdrawals WHERE handled_at IS NULL'),
    db.prepare("SELECT COUNT(*) AS n FROM orders WHERE status = 'awaiting_payment' AND is_test = 0"),
    db.prepare("SELECT id, payer_name, created_at FROM orders WHERE status = 'awaiting_payment' AND is_test = 0 ORDER BY created_at LIMIT 1"),
  ]) as unknown as [D1Result<WRow>, D1Result<{ n: number }>, D1Result<{ n: number }>, D1Result<{ id: number; payer_name: string | null; created_at: number }>];
  const o = oldest.results[0];
  return {
    withdrawals: list.results.map(withdrawal), withdrawalCount: n.results[0]!.n, waiting: waiting.results[0]!.n,
    oldest: o ? { id: o.id, name: o.payer_name, createdAt: o.created_at } : null,
  };
}
