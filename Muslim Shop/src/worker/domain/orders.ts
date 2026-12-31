import type { Env } from '../env';
import { isEmail } from './customers';
import { newCode, readCode } from './order-code';

export const ORDER_TTL_S = 14 * 86400;
export const NAME_MAX = 100;

/** Версията на текста в pages/legal.tsx. Сменя се заедно с него и с текстовете долу. */
export const TERMS_VERSION = 'чернова 2026-12-31, втора';
/** Отметките, както ги вижда човекът: същият текст се пази в заявката. Чернова до отговора на юриста.
 * Няма отметка за ранен достъп: без нея отказът до 14 дни важи и след гледане, и се връща цялата сума. */
export const CONSENTS = [
  { key: 'terms', field: 'usl', text: 'Прочетох и приемам условията', error: 'За да продължите, трябва да приемете условията.' },
  { key: 'adult', field: 'god', text: 'Навършил(а) съм 18 години', error: 'Поръчката се прави от пълнолетен човек.' },
] as const;

export type OrderState = 'waiting' | 'ready' | 'stopped' | 'cancelled' | 'refunded';
/** Какво вижда човекът. Изтекла заявка е отменена и преди нощната задача, а платена без активно право е със спрян достъп. */
export function orderState(status: string, o: { expiresAt: number; hasRight: boolean }, now: number): OrderState {
  if (status === 'awaiting_payment') return o.expiresAt > now ? 'waiting' : 'cancelled';
  if (status === 'paid') return o.hasRight ? 'ready' : 'stopped';
  return status === 'refunded' ? 'refunded' : 'cancelled';
}

/** Истинските данни са тайни и може да липсват в нова среда. Тогава заявка не се приема: човекът не би знаел къде да преведе. */
export function payee(env: Env): { name: string; iban: string; bic: string } | null {
  const name = (env.PAYEE_NAME ?? '').trim(), iban = (env.IBAN ?? '').replace(/\s/g, '');
  return name && iban ? { name, iban, bic: (env.BIC ?? '').trim() } : null;
}

/** Адресът за плащане през Revolut. Сгрешен профил се пропуска: парите биха отишли при непознат. */
export function revolut(env: Env): string | null {
  const tag = (env.REVOLUT_TAG ?? '').trim().replace(/^@/, '').toLowerCase();
  return /^[a-z0-9]{3,20}$/.test(tag) ? `https://revolut.me/${tag}` : null;
}

type Form = Record<string, unknown>;
const line = (v: unknown) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '');
/** Грешките са по името на полето. Празен обект: всичко е наред. */
export type Errors = Record<string, string>;
const nameError = (name: string, empty: string) => (!name ? empty : name.length > NAME_MAX ? `Името е твърде дълго. Най-много ${NAME_MAX} знака.` : null);

export interface OrderForm { payer: string; checked: string[]; errors: Errors }
export function readOrder(f: Form): OrderForm {
  const payer = line(f.ime), errors: Errors = {}, bad = nameError(payer, 'Напишете името на човека, който ще направи превода.');
  if (bad) errors.ime = bad;
  for (const c of CONSENTS) if (f[c.field] !== '1') errors[c.field] = c.error;
  return { payer, checked: CONSENTS.filter((c) => f[c.field] === '1').map((c) => c.field), errors };
}

/**
 * Връща кода на чакащата заявка: новата или вече съществуваща. null, ако курсът не се продава или човекът вече има достъп.
 * Цената, продажбата и правото се проверяват в самия запис, затова две натискания или два прозореца дават една заявка.
 */
export async function createOrder(db: D1Database, o: { customerId: number; courseId: number; payer: string }, now: number, code = newCode): Promise<string | null> {
  const consents = JSON.stringify(CONSENTS.map(({ key, text }) => ({ key, text })));
  for (let i = 0; i < 5; i++) { // зает код: опитваме с друг
    const r = await db.batch<{ code: string }>([
      // Изтекла заявка, до която нощната задача още не е стигнала, не бива да пречи на нова.
      db.prepare("UPDATE orders SET status = 'cancelled', cancelled_at = ?3 WHERE customer_id = ?1 AND course_id = ?2 AND status = 'awaiting_payment' AND expires_at <= ?3")
        .bind(o.customerId, o.courseId, now),
      db.prepare(
        `INSERT INTO orders (code, course_id, customer_id, payer_name, amount_cents, terms_version, consents_json, created_at, expires_at)
         SELECT ?1, c.id, ?2, ?4, c.price_cents, ?5, ?6, ?7, ?8 FROM courses c
          WHERE c.id = ?3 AND c.is_published = 1 AND c.sales_open = 1
            AND NOT EXISTS (SELECT 1 FROM entitlements e WHERE e.customer_id = ?2 AND e.course_id = c.id AND e.revoked_at IS NULL)
         ON CONFLICT DO NOTHING`,
      ).bind(code(), o.customerId, o.courseId, o.payer, TERMS_VERSION, consents, now, now + ORDER_TTL_S),
      db.prepare("SELECT code FROM orders WHERE customer_id = ? AND course_id = ? AND status = 'awaiting_payment'").bind(o.customerId, o.courseId),
    ]);
    const mine = r[2]!.results[0];
    if (mine) return mine.code;
  }
  return null;
}

const CODE_MAX = 40;
export interface WithdrawalForm { code: string; name: string; email: string; errors: Errors }
export function readWithdrawal(f: Form): WithdrawalForm {
  const raw = line(f.kod), name = line(f.ime), email = line(f.imeil), errors: Errors = {};
  if (!raw) errors.kod = 'Напишете кода на заявката. Ако не го знаете, напишете „не знам“.';
  else if (raw.length > CODE_MAX) errors.kod = `Кодът е твърде дълъг. Най-много ${CODE_MAX} знака.`;
  const bad = nameError(name, 'Напишете името си.');
  if (bad) errors.ime = bad;
  if (!isEmail(email)) errors.imeil = 'Напишете целия имейл, например ime@example.com.';
  return { code: readCode(raw) ?? raw, name, email, errors };
}

export const WITHDRAWALS_PER_HOUR = 30;
/**
 * Приема отказа и при непознат код. Връща кога е получен или null, когато за последния час вече има твърде много.
 * Същият отказ втори път (двойно натискане, презареждане) връща първия час. Страницата е публична, затова всяко
 * изпращане чете най-много около 40 реда, и отказаното: иначе само тя би изчерпила дневния лимит за четене.
 */
export async function recordWithdrawal(db: D1Database, w: { code: string; name: string; email: string }, now: number): Promise<number | null> {
  const same = `SELECT created_at FROM (SELECT * FROM withdrawals WHERE order_code = ?1 AND handled_at IS NULL ORDER BY id DESC LIMIT 10)
                 WHERE name = ?2 AND lower(email) = lower(?3)`;
  const r = await db.batch<{ created_at: number }>([
    db.prepare(`INSERT INTO withdrawals (order_code, name, email, created_at) SELECT ?1, ?2, ?3, ?4
                 WHERE COALESCE((SELECT created_at FROM withdrawals ORDER BY id DESC LIMIT 1 OFFSET ${WITHDRAWALS_PER_HOUR - 1}), 0) <= ?4 - 3600
                   AND NOT EXISTS (${same})`).bind(w.code, w.name, w.email, now),
    db.prepare(same).bind(w.code, w.name, w.email),
  ]);
  return r[1]!.results[0]?.created_at ?? null;
}
