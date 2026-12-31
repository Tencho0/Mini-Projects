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
    if (byEmail?.id === byUid.id) return { id: byUid.id, emailChanged: true }; // друг вход на същия човек ни е изпреварил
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

export const isEmail = (s: string) => s.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);

/**
 * Загубена поща: след ръчна проверка администраторът сменя имейла. Правата, заявките и прогресът остават на същия ред,
 * а firebase_uid се изпразва, за да се свърже с акаунта, с който човекът се регистрира от новия адрес.
 * Със сегашния имейл само маха връзката: акаунтът във Firebase е бил изтрит и човекът се е регистрирал отново.
 */
export async function moveToEmail(db: D1Database, id: number, email: string): Promise<'ok' | 'relinked' | 'missing' | 'taken' | 'same'> {
  const row = await db.prepare('SELECT email, firebase_uid FROM customers WHERE id = ?').bind(id).first<{ email: string; firebase_uid: string | null }>();
  if (!row) return 'missing';
  if (row.email === email && row.firebase_uid === null) return 'same';
  const [moved] = await db.batch([
    db.prepare('UPDATE OR IGNORE customers SET email = ?, firebase_uid = NULL WHERE id = ?').bind(email, id),
    db.prepare('DELETE FROM sessions WHERE customer_id = ?1 AND EXISTS (SELECT 1 FROM customers WHERE id = ?1 AND email = ?2)').bind(id, email),
  ]);
  return moved!.meta.changes === 0 ? 'taken' : row.email === email ? 'relinked' : 'ok';
}

/** Маха личните данни. Права, сесии и прогрес падат с реда. Остават кодът, сумата и датите на заявките. */
export async function deleteCustomer(db: D1Database, id: number, now: number): Promise<void> {
  await db.batch([
    db.prepare(`UPDATE withdrawals SET name = NULL, email = NULL
                 WHERE order_code IN (SELECT code FROM orders WHERE customer_id = ?1)
                    OR lower(email) = (SELECT email FROM customers WHERE id = ?1)`).bind(id),
    db.prepare("UPDATE orders SET status = 'cancelled', cancelled_at = ?2 WHERE customer_id = ?1 AND status = 'awaiting_payment'").bind(id, now),
    db.prepare('UPDATE orders SET payer_name = NULL, admin_note = NULL WHERE customer_id = ?').bind(id),
    db.prepare('DELETE FROM customers WHERE id = ?').bind(id),
  ]);
}
