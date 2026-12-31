import type { Viewer } from '../domain/access';

export const COOKIE = '__Host-s';
export const REMEMBER_S = 30 * 86400;
const SHORT_S = 86400;
const ADMIN_S = 12 * 3600;

export interface Session extends Viewer { idHash: string; email: string }

export async function sha256(text: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export interface NewSession {
  customerId: number; isAdmin: boolean; remember: boolean;
  /** Сесии, създадени до този момент включително, вече не важат. */
  validSince: number;
  previousId: string | null;
}

export async function createSession(db: D1Database, s: NewSession, now: number): Promise<{ id: string; maxAge?: number }> {
  const id = [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, '0')).join('');
  const ttl = s.isAdmin ? ADMIN_S : s.remember ? REMEMBER_S : SHORT_S;
  await db.batch([
    db.prepare('DELETE FROM sessions WHERE customer_id = ? AND created_at <= ?').bind(s.customerId, s.validSince),
    db.prepare('DELETE FROM sessions WHERE id_hash = ?').bind(s.previousId ? await sha256(s.previousId) : ''),
    db.prepare('INSERT INTO sessions (id_hash, customer_id, is_admin, created_at, expires_at) VALUES (?, ?, ?, ?, ?)')
      .bind(await sha256(id), s.customerId, s.isAdmin ? 1 : 0, now, now + ttl),
  ]);
  return { id, maxAge: s.remember && !s.isAdmin ? ttl : undefined };
}

export async function readSession(db: D1Database, id: string | undefined, now: number): Promise<Session | null> {
  if (!id) return null;
  const r = await db.prepare(
    `SELECT s.id_hash, s.customer_id, s.is_admin, c.email
       FROM sessions s JOIN customers c ON c.id = s.customer_id
      WHERE s.id_hash = ? AND s.expires_at > ?`,
  ).bind(await sha256(id), now).first<{ id_hash: string; customer_id: number; is_admin: number; email: string }>();
  return r && { idHash: r.id_hash, customerId: r.customer_id, isAdmin: r.is_admin === 1, email: r.email };
}
