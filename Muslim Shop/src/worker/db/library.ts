/** Докъде е стигнал човекът в един урок. */
export interface Progress { positionS: number; furthestS: number; updatedAt: number }

/** Курсовете с активно право, първо последно дадените. Номерът на човека идва от сесията, никога от адреса. */
export async function activeRights(db: D1Database, customerId: number): Promise<number[]> {
  const { results } = await db.prepare(
    'SELECT course_id FROM entitlements WHERE customer_id = ? AND revoked_at IS NULL ORDER BY granted_at DESC, id DESC',
  ).bind(customerId).all<{ course_id: number }>();
  return results.map((r) => r.course_id);
}

export async function progressOf(db: D1Database, customerId: number): Promise<Map<number, Progress>> {
  const { results } = await db.prepare('SELECT lesson_id, position_s, furthest_s, updated_at FROM progress WHERE customer_id = ?')
    .bind(customerId).all<{ lesson_id: number; position_s: number; furthest_s: number; updated_at: number }>();
  return new Map(results.map((r) => [r.lesson_id, { positionS: r.position_s, furthestS: r.furthest_s, updatedAt: r.updated_at }]));
}

/** Най-много един записан ред, а при същото място нито един: безплатният план има дневен лимит на записите. */
export async function saveProgress(db: D1Database, customerId: number, course: string, lesson: string, positionS: number, now: number): Promise<void> {
  await db.prepare(
    `INSERT INTO progress (customer_id, lesson_id, position_s, furthest_s, updated_at)
     SELECT ?1, l.id, MIN(?4, l.duration_s), MIN(?4, l.duration_s), ?5
       FROM lessons l JOIN courses c ON c.id = l.course_id WHERE c.slug = ?2 AND l.slug = ?3
     ON CONFLICT (customer_id, lesson_id) DO UPDATE
        SET position_s = excluded.position_s, furthest_s = MAX(furthest_s, excluded.furthest_s), updated_at = excluded.updated_at
      WHERE position_s <> excluded.position_s`,
  ).bind(customerId, course, lesson, positionS, now).run();
}

export async function findBooklet(db: D1Database, course: string, customerId: number): Promise<{ key: string | null; title: string; hasRight: boolean } | null> {
  const r = await db.prepare(
    `SELECT c.booklet_key, c.title,
            EXISTS (SELECT 1 FROM entitlements e WHERE e.course_id = c.id AND e.customer_id = ?2 AND e.revoked_at IS NULL) AS has_right
       FROM courses c WHERE c.slug = ?1 AND c.is_published = 1`,
  ).bind(course, customerId).first<{ booklet_key: string | null; title: string; has_right: number }>();
  return r && { key: r.booklet_key, title: r.title, hasRight: r.has_right === 1 };
}
