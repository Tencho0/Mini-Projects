export class EmailConflict extends Error {}

/**
 * Намира или създава профил по проверен Firebase токен.
 * Същият uid с нов потвърден имейл (verifyBeforeUpdateEmail) обновява реда.
 * Имейл, който е на ред с друг uid, НЕ се свързва автоматично.
 */
export async function resolveCustomer(db: D1Database, uid: string, email: string, now: number): Promise<{ id: number; emailChanged: boolean }> {
  const byUid = await db.prepare('SELECT id, email FROM customers WHERE firebase_uid = ?')
    .bind(uid).first<{ id: number; email: string }>();
  if (byUid?.email === email) return { id: byUid.id, emailChanged: false };

  const byEmail = await db.prepare('SELECT id, firebase_uid FROM customers WHERE email = ?')
    .bind(email).first<{ id: number; firebase_uid: string | null }>();

  if (byUid) {
    if (byEmail) throw new EmailConflict();
    const moved = await db.prepare('UPDATE OR IGNORE customers SET email = ? WHERE id = ?').bind(email, byUid.id).run();
    if (moved.meta.changes === 0) throw new EmailConflict(); // друг го е заел междувременно
    return { id: byUid.id, emailChanged: true };
  }
  if (byEmail) {
    // firebase_uid IS NULL: администраторът е потвърдил смяната на ръка.
    await db.prepare('UPDATE customers SET firebase_uid = ? WHERE id = ? AND firebase_uid IS NULL')
      .bind(uid, byEmail.id).run();
  } else {
    await db.prepare('INSERT INTO customers (firebase_uid, email, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING')
      .bind(uid, email, now).run();
  }
  // Прочитаме резултата: така два едновременни входа на един човек успяват и двата.
  const created = await db.prepare('SELECT id FROM customers WHERE firebase_uid = ?').bind(uid).first<{ id: number }>();
  if (!created) throw new EmailConflict();
  return { id: created.id, emailChanged: false };
}
