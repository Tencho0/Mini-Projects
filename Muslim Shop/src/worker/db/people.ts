export interface Order { id: number; code: string; course: string; amountCents: number; status: string; createdAt: number; expiresAt: number }
export interface Right {
  id: number; courseId: number; course: string; orderId: number | null; order: string | null; reason: string; grantedBy: string; grantedAt: number;
  revokedBy: string | null; revokedAt: number | null; revokeReason: string | null;
}
export interface Person { id: number; email: string; firebaseUid: string | null; createdAt: number; lastLoginAt: number | null; hasRight: boolean }

/** Само заявките на този човек: номерът идва от сесията, никога от адреса. */
export async function ordersOf(db: D1Database, customerId: number): Promise<Order[]> {
  const { results } = await db.prepare(
    `SELECT o.id, o.code, c.title AS course, o.amount_cents, o.status, o.created_at, o.expires_at
       FROM orders o JOIN courses c ON c.id = o.course_id WHERE o.customer_id = ? ORDER BY o.created_at DESC, o.id DESC`,
  ).bind(customerId).all<{ id: number; code: string; course: string; amount_cents: number; status: string; created_at: number; expires_at: number }>();
  return results.map((o) => ({ id: o.id, code: o.code, course: o.course, amountCents: o.amount_cents, status: o.status, createdAt: o.created_at, expiresAt: o.expires_at }));
}

export async function rightsOf(db: D1Database, customerId: number): Promise<Right[]> {
  const { results } = await db.prepare(
    `SELECT e.id, e.course_id, c.title AS course, e.order_id, o.code, e.reason, e.granted_by, e.granted_at, e.revoked_by, e.revoked_at, e.revoke_reason
       FROM entitlements e JOIN courses c ON c.id = e.course_id LEFT JOIN orders o ON o.id = e.order_id WHERE e.customer_id = ? ORDER BY e.granted_at DESC, e.id DESC`,
  ).bind(customerId).all<{
    id: number; course_id: number; course: string; order_id: number | null; code: string | null; reason: string; granted_by: string; granted_at: number;
    revoked_by: string | null; revoked_at: number | null; revoke_reason: string | null;
  }>();
  return results.map((r) => ({
    id: r.id, courseId: r.course_id, course: r.course, orderId: r.order_id, order: r.code, reason: r.reason, grantedBy: r.granted_by, grantedAt: r.granted_at,
    revokedBy: r.revoked_by, revokedAt: r.revoked_at, revokeReason: r.revoke_reason,
  }));
}

export interface CourseName { id: number; title: string; published: boolean }
export async function courseNames(db: D1Database): Promise<CourseName[]> {
  const { results } = await db.prepare('SELECT id, title, is_published FROM courses ORDER BY id').all<{ id: number; title: string; is_published: number }>();
  return results.map((c) => ({ id: c.id, title: c.title, published: c.is_published === 1 }));
}

interface PersonRow { id: number; email: string; firebase_uid: string | null; created_at: number; last_login_at: number | null; has_right: number }
const PERSON = `SELECT c.id, c.email, c.firebase_uid, c.created_at, c.last_login_at,
  EXISTS (SELECT 1 FROM entitlements e WHERE e.customer_id = c.id AND e.revoked_at IS NULL) AS has_right FROM customers c`;
const person = (r: PersonRow): Person => ({
  id: r.id, email: r.email, firebaseUid: r.firebase_uid, createdAt: r.created_at, lastLoginAt: r.last_login_at, hasRight: r.has_right === 1,
});

export const findPerson = async (db: D1Database, id: number): Promise<Person | null> => {
  const r = await db.prepare(`${PERSON} WHERE c.id = ?`).bind(id).first<PersonRow>();
  return r && person(r);
};

export const PEOPLE_LIMIT = 50;
/** Търси по част от имейл или по целия код на заявка. С instr, защото D1 приема LIKE само до 50 байта. */
export async function searchPeople(db: D1Database, query: string): Promise<{ people: Person[]; total: number }> {
  const code = query.replace(/\D/g, '');
  const [found, total] = await db.batch([
    db.prepare(`${PERSON} WHERE instr(c.email, ?1) > 0 OR c.id IN (SELECT customer_id FROM orders WHERE code = ?2)
                ORDER BY c.created_at DESC, c.id DESC LIMIT ${PEOPLE_LIMIT}`).bind(query.toLowerCase(), code),
    db.prepare('SELECT COUNT(*) AS n FROM customers'),
  ]) as unknown as [D1Result<PersonRow>, D1Result<{ n: number }>];
  return { people: found.results.map(person), total: total.results[0]!.n };
}
