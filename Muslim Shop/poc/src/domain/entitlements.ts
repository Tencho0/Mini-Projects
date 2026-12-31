export interface Grant {
  customerId: number; courseId: number; origin: 'manual' | 'automatic';
  orderId: number | null; reason: string; grantedBy: string;
}

/** Единственият начин да се създаде право. Връща false, ако вече има активно. */
export async function grantEntitlement(db: D1Database, g: Grant, now: number): Promise<boolean> {
  const r = await db.prepare(
    `INSERT INTO entitlements (customer_id, course_id, origin, order_id, reason, granted_by, granted_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (customer_id, course_id) WHERE revoked_at IS NULL DO NOTHING`,
  ).bind(g.customerId, g.courseId, g.origin, g.orderId, g.reason, g.grantedBy, now).run();
  return r.meta.changes > 0;
}

export async function revokeEntitlement(
  db: D1Database, customerId: number, courseId: number, by: string, reason: string, now: number,
): Promise<boolean> {
  const r = await db.prepare(
    `UPDATE entitlements SET revoked_at = ?, revoked_by = ?, revoke_reason = ?
      WHERE customer_id = ? AND course_id = ? AND revoked_at IS NULL`,
  ).bind(now, by, reason, customerId, courseId).run();
  return r.meta.changes > 0;
}
