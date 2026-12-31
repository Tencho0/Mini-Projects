import type { Viewer } from '../domain/access';

export const COOKIE = '__Host-s';
const DAY_S = 86400;
export const REMEMBER_S = 30 * DAY_S;
/** Толкова устройства наведнъж. Един токен важи 5 минути и може да се прати много пъти, затова броят има таван. */
export const DEVICES_MAX = 10;
const ADMIN_S = 12 * 3600;

export interface Session extends Viewer { idHash: string; email: string; expiresAt: number; remember: boolean }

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
  const ttl = s.isAdmin ? ADMIN_S : s.remember ? REMEMBER_S : DAY_S;
  await db.batch([
    db.prepare('DELETE FROM sessions WHERE customer_id = ? AND created_at <= ?').bind(s.customerId, s.validSince),
    db.prepare('DELETE FROM sessions WHERE id_hash = ?').bind(s.previousId ? await sha256(s.previousId) : ''),
    // Изтеклите сесии на всички маха нощната задача: тук това би чело цялата таблица при всеки вход.
    db.prepare(`DELETE FROM sessions WHERE customer_id = ?1 AND id_hash NOT IN
                  (SELECT id_hash FROM sessions WHERE customer_id = ?1 ORDER BY created_at DESC LIMIT ${DEVICES_MAX - 1})`).bind(s.customerId),
    db.prepare('INSERT INTO sessions (id_hash, customer_id, is_admin, created_at, expires_at) VALUES (?, ?, ?, ?, ?)')
      .bind(await sha256(id), s.customerId, s.isAdmin ? 1 : 0, now, now + ttl),
    db.prepare('UPDATE customers SET last_login_at = ? WHERE id = ?').bind(now, s.customerId),
  ]);
  return { id, maxAge: s.remember && !s.isAdmin ? ttl : undefined };
}

export async function readSession(db: D1Database, id: string | undefined, now: number): Promise<Session | null> {
  if (!id) return null;
  const r = await db.prepare(
    `SELECT s.id_hash, s.customer_id, s.is_admin, s.created_at, s.expires_at, c.email
       FROM sessions s JOIN customers c ON c.id = s.customer_id
      WHERE s.id_hash = ? AND s.expires_at > ?`,
  ).bind(await sha256(id), now).first<{ id_hash: string; customer_id: number; is_admin: number; created_at: number; expires_at: number; email: string }>();
  return r && {
    idHash: r.id_hash, customerId: r.customer_id, isAdmin: r.is_admin === 1, email: r.email,
    expiresAt: r.expires_at, remember: r.expires_at - r.created_at > DAY_S,
  };
}

export const endSession = (db: D1Database, idHash: string) => db.prepare('DELETE FROM sessions WHERE id_hash = ?').bind(idHash).run();
export const endAllSessions = (db: D1Database, customerId: number) => db.prepare('DELETE FROM sessions WHERE customer_id = ?').bind(customerId).run();
