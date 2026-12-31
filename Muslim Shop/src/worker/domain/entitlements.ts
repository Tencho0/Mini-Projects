export interface Grant {
  customerId: number; courseId: number; origin: 'manual' | 'automatic';
  orderId: number | null; reason: string; grantedBy: string;
}

/** Права се създават само в този файл. Връща false, ако вече има активно: така двойно натискане не дава две. */
export async function grantEntitlement(db: D1Database, g: Grant, now: number): Promise<boolean> {
  const r = await db.prepare(
    `INSERT INTO entitlements (customer_id, course_id, origin, order_id, reason, granted_by, granted_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (customer_id, course_id) WHERE revoked_at IS NULL DO NOTHING`,
  ).bind(g.customerId, g.courseId, g.origin, g.orderId, g.reason, g.grantedBy, now).run();
  return r.meta.changes > 0;
}

/**
 * Право по платена заявка, за DB.batch в domain/payments.ts. Стои ПРЕДИ смяната на състоянието:
 * човекът и курсът идват от самата заявка, а второ натискане вече не я намира неплатена.
 */
export const grantForOrder = (db: D1Database, g: { orderId: number; reason: string; grantedBy: string }, now: number): D1PreparedStatement => db.prepare(
  `INSERT INTO entitlements (customer_id, course_id, origin, order_id, reason, granted_by, granted_at)
   SELECT customer_id, course_id, 'manual', id, ?2, ?3, ?4 FROM orders
    WHERE id = ?1 AND status IN ('awaiting_payment', 'cancelled') AND customer_id IS NOT NULL
   ON CONFLICT (customer_id, course_id) WHERE revoked_at IS NULL DO NOTHING`,
).bind(g.orderId, g.reason, g.grantedBy, now);

/** Отнема само правото, дадено по тази заявка. Подарък или друга заявка остават. Също стои преди смяната на състоянието. */
export const revokeByOrder = (db: D1Database, r: { orderId: number; reason: string; by: string }, now: number): D1PreparedStatement => db.prepare(
  `UPDATE entitlements SET revoked_at = ?2, revoked_by = ?3, revoke_reason = ?4
    WHERE order_id = ?1 AND revoked_at IS NULL AND EXISTS (SELECT 1 FROM orders WHERE id = ?1 AND status = 'paid')`,
).bind(r.orderId, now, r.by, r.reason);

/** Редът остава за историята. Правото трябва да е на този човек: и двата номера идват от адреса. */
export async function revokeEntitlement(
  db: D1Database, r: { id: number; customerId: number; reason: string; by: string }, now: number,
): Promise<'ok' | 'missing' | 'already'> {
  const done = await db.prepare(
    `UPDATE entitlements SET revoked_at = ?, revoked_by = ?, revoke_reason = ?
      WHERE id = ? AND customer_id = ? AND revoked_at IS NULL`,
  ).bind(now, r.by, r.reason, r.id, r.customerId).run();
  if (done.meta.changes > 0) return 'ok';
  return await db.prepare('SELECT 1 FROM entitlements WHERE id = ? AND customer_id = ?').bind(r.id, r.customerId).first() ? 'already' : 'missing';
}
