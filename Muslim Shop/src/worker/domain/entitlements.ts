export interface Grant {
  customerId: number; courseId: number; origin: 'manual' | 'automatic';
  orderId: number | null; reason: string; grantedBy: string;
}

/** Единственият начин да се създаде право. Връща false, ако вече има активно: така двойно натискане не дава две. */
export async function grantEntitlement(db: D1Database, g: Grant, now: number): Promise<boolean> {
  const r = await db.prepare(
    `INSERT INTO entitlements (customer_id, course_id, origin, order_id, reason, granted_by, granted_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (customer_id, course_id) WHERE revoked_at IS NULL DO NOTHING`,
  ).bind(g.customerId, g.courseId, g.origin, g.orderId, g.reason, g.grantedBy, now).run();
  return r.meta.changes > 0;
}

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
