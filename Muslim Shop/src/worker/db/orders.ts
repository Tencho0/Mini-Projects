import { orderState, type OrderState } from '../domain/orders';

export interface MyOrder {
  code: string; courseId: number; slug: string; course: string; state: OrderState; amountCents: number; createdAt: number; expiresAt: number;
  cancelledAt: number | null; paidCents: number | null; refundedCents: number | null;
  /** Активно право за курса, по тази заявка или на друго основание. */
  hasRight: boolean;
}
interface Row {
  code: string; course_id: number; slug: string; title: string; status: string; amount_cents: number; created_at: number; expires_at: number;
  cancelled_at: number | null; paid_cents: number | null; refunded_cents: number | null; has_right: number;
}
const MINE = `SELECT o.code, o.course_id, c.slug, c.title, o.status, o.amount_cents, o.created_at, o.expires_at, o.cancelled_at, o.paid_cents, o.refunded_cents,
    EXISTS (SELECT 1 FROM entitlements e WHERE e.customer_id = o.customer_id AND e.course_id = o.course_id AND e.revoked_at IS NULL) AS has_right
  FROM orders o JOIN courses c ON c.id = o.course_id WHERE o.customer_id = ?1`;
const order = (r: Row, now: number): MyOrder => {
  const o = {
    code: r.code, courseId: r.course_id, slug: r.slug, course: r.title, amountCents: r.amount_cents, createdAt: r.created_at, expiresAt: r.expires_at,
    cancelledAt: r.cancelled_at, paidCents: r.paid_cents, refundedCents: r.refunded_cents, hasRight: r.has_right === 1,
  };
  return { ...o, state: orderState(r.status, o, now) };
};

/** Номерът на човека идва от сесията, никога от адреса. */
export async function myOrders(db: D1Database, customerId: number, now: number): Promise<MyOrder[]> {
  const { results } = await db.prepare(`${MINE} ORDER BY o.created_at DESC, o.id DESC`).bind(customerId).all<Row>();
  return results.map((r) => order(r, now));
}

/** null и когато кодът е на друг човек. */
export async function myOrder(db: D1Database, customerId: number, code: string, now: number): Promise<MyOrder | null> {
  const r = await db.prepare(`${MINE} AND o.code = ?2`).bind(customerId, code).first<Row>();
  return r && order(r, now);
}

/** Докъде е човекът с този курс: код на чакащата заявка и има ли вече достъп. */
export async function standing(db: D1Database, customerId: number, courseId: number, now: number): Promise<{ waiting: string | null; hasRight: boolean }> {
  const r = await db.prepare(
    `SELECT (SELECT code FROM orders WHERE customer_id = ?1 AND course_id = ?2 AND status = 'awaiting_payment' AND expires_at > ?3) AS waiting,
            EXISTS (SELECT 1 FROM entitlements WHERE customer_id = ?1 AND course_id = ?2 AND revoked_at IS NULL) AS has_right`,
  ).bind(customerId, courseId, now).first<{ waiting: string | null; has_right: number }>();
  return { waiting: r!.waiting, hasRight: r!.has_right === 1 };
}
