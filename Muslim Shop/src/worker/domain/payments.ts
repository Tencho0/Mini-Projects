import { grantForOrder, revokeByOrder } from './entitlements';
import { isoDay } from './lessons';
import { addDays, dayStart } from './stats';

/**
 * Плащане, връщане и отмяна. Записват се на ръка: системата не превежда пари.
 * Дали преходът е позволен, решава самият SQL. Така двойно натискане и два отворени прозореца не правят нищо втори път.
 */
export const NOTE_MAX = 500;
/** Бележката на заявката събира и бележките към плащането и връщането, затова е по-дълга. */
export const ADMIN_NOTE_MAX = 2000;

/** „19,90“, „19.90 €“, „1 990“ → центове. */
export function readCents(text: string): number | null {
  const m = /^(\d{1,5})(?:[.,](\d{1,2}))?$/.exec(text.replace(/€|eur|\s/gi, ''));
  return m ? Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0')) : null;
}
export const centsText = (cents: number) => `${Math.floor(cents / 100)},${String(cents % 100).padStart(2, '0')}`;

const isDay = (day: string) => {
  const t = Date.parse(`${day}T12:00:00Z`);
  return /^20\d\d-\d\d-\d\d$/.test(day) && !Number.isNaN(t) && new Date(t).toISOString().startsWith(day);
};
/** Обяд UTC е същият ден в София през цялата година. Днешният ден не се записва в бъдещето. */
export const dayTime = (day: string, now: number): number | null =>
  isDay(day) && day <= isoDay(now) ? Math.min(Date.parse(`${day}T12:00:00Z`) / 1000, now) : null;

/** [начало, край) на деня в София. null, ако няма такъв ден. */
export function dayRange(day: string): [number, number] | null {
  return isDay(day) ? [dayStart(day), dayStart(addDays(day, 1))] : null;
}

const status = (db: D1Database, id: number) => db.prepare('SELECT status, customer_id FROM orders WHERE id = ?')
  .bind(id).first<{ status: string; customer_id: number | null }>();
const ADD_NOTE = "CASE WHEN ?2 = '' THEN admin_note ELSE COALESCE(admin_note || char(10), '') || ?2 END";

export interface Payment { orderId: number; cents: number; at: number; ref: string | null; note: string; by: string }
/** recorded: плащането е записано, но човекът вече е имал достъп и ново право не е създадено. */
export async function markPaid(db: D1Database, p: Payment, now: number): Promise<'ok' | 'recorded' | 'already' | 'refunded' | 'deleted' | 'ref' | 'missing'> {
  let done: D1Result[];
  try {
    done = await db.batch([
      grantForOrder(db, { orderId: p.orderId, reason: 'Банков превод', grantedBy: p.by }, now), // преди смяната на състоянието: то е и условието
      db.prepare(`UPDATE orders SET status = 'paid', payment_method = 'bank', paid_cents = ?3, paid_at = ?4, payment_ref = ?5, admin_note = ${ADD_NOTE}
                   WHERE id = ?1 AND status IN ('awaiting_payment', 'cancelled') AND customer_id IS NOT NULL`)
        .bind(p.orderId, p.note, p.cents, p.at, p.ref),
    ]);
  } catch (e) {
    if (String(e).includes('orders.payment_ref')) return 'ref'; // целият batch е отменен, и правото
    throw e;
  }
  if (done[1]!.meta.changes > 0) return done[0]!.meta.changes > 0 ? 'ok' : 'recorded';
  const o = await status(db, p.orderId);
  return !o ? 'missing' : o.status === 'paid' ? 'already' : o.status === 'refunded' ? 'refunded' : 'deleted';
}

export interface Refund { orderId: number; cents: number; at: number; note: string; by: string }
export async function markRefunded(db: D1Database, r: Refund, now: number): Promise<'ok' | 'already' | 'unpaid' | 'missing'> {
  const [, done] = await db.batch([
    revokeByOrder(db, { orderId: r.orderId, reason: `Върната сума. ${r.note}`, by: r.by }, now), // пак преди смяната на състоянието
    db.prepare(`UPDATE orders SET status = 'refunded', refunded_cents = ?3, refunded_at = ?4, refunded_by = ?5, admin_note = ${ADD_NOTE}
                 WHERE id = ?1 AND status = 'paid'`).bind(r.orderId, `Връщане: ${r.note}`, r.cents, r.at, r.by),
  ]);
  if (done!.meta.changes > 0) return 'ok';
  const o = await status(db, r.orderId);
  return !o ? 'missing' : o.status === 'refunded' ? 'already' : 'unpaid';
}

/**
 * Плащане, отбелязано по грешка. Маха се, все едно не е било записвано: не е връщане и не влиза в „Числа“.
 * Заявката пак чака, ако срокът ѝ тече и човекът няма друга чакаща за същия курс. Иначе е отменена, а закъснял превод пак се приема.
 */
export async function undoPaid(db: D1Database, u: { orderId: number; cents: number; at: number; note: string; by: string }, now: number): Promise<boolean> {
  const [, done] = await db.batch([
    revokeByOrder(db, { orderId: u.orderId, reason: 'Плащането е отбелязано по грешка', by: u.by }, now), // пак преди смяната на състоянието
    db.prepare(`UPDATE orders SET (status, cancelled_at) = (SELECT CASE WHEN waits THEN 'awaiting_payment' ELSE 'cancelled' END, CASE WHEN waits THEN NULL ELSE COALESCE(orders.cancelled_at, ?3) END
                    FROM (SELECT orders.expires_at > ?3 AND orders.customer_id IS NOT NULL AND NOT EXISTS
                      (SELECT 1 FROM orders x WHERE x.customer_id = orders.customer_id AND x.course_id = orders.course_id AND x.status = 'awaiting_payment') AS waits)),
                  payment_method = NULL, payment_ref = NULL, paid_cents = NULL, paid_at = NULL, admin_note = ${ADD_NOTE}
                 WHERE id = ?1 AND status = 'paid' AND paid_cents = ?4 AND paid_at = ?5`).bind(u.orderId, u.note, now, u.cents, u.at),
  ]);
  return done!.meta.changes > 0;
}

export async function cancelOrder(db: D1Database, id: number, now: number): Promise<'ok' | 'not_waiting' | 'missing'> {
  const r = await db.prepare("UPDATE orders SET status = 'cancelled', cancelled_at = ? WHERE id = ? AND status = 'awaiting_payment'").bind(now, id).run();
  if (r.meta.changes > 0) return 'ok';
  return await status(db, id) ? 'not_waiting' : 'missing';
}

/** was: бележката, която администраторът е виждал. Ако междувременно е добавено нещо от друг прозорец, не го изтриваме. */
export async function saveNote(db: D1Database, id: number, n: { note: string; was: string; isTest: boolean }): Promise<'ok' | 'changed' | 'missing'> {
  const r = await db.prepare("UPDATE orders SET admin_note = NULLIF(?, ''), is_test = ? WHERE id = ? AND COALESCE(admin_note, '') = ?")
    .bind(n.note, n.isTest ? 1 : 0, id, n.was).run();
  if (r.meta.changes > 0) return 'ok';
  return await status(db, id) ? 'changed' : 'missing';
}

/** Наведнъж само откази без позната заявка: истинският код никога не се отбелязва така. */
export async function dismissWithdrawals(db: D1Database, ids: number[], now: number): Promise<number> {
  return (await db.prepare(`UPDATE withdrawals SET handled_at = ?1 WHERE id IN (SELECT value FROM json_each(?2)) AND handled_at IS NULL
                              AND NOT EXISTS (SELECT 1 FROM orders WHERE code = order_code)`).bind(now, JSON.stringify(ids)).run()).meta.changes;
}

export async function handleWithdrawal(db: D1Database, id: number, now: number): Promise<boolean> {
  return (await db.prepare('UPDATE withdrawals SET handled_at = ? WHERE id = ? AND handled_at IS NULL').bind(now, id).run()).meta.changes > 0;
}
