// Превръща курс от seed/*.json в SQL. Без достъп до файлове, за да се пробва и в теста.
const text = (v) => `'${String(v ?? '').replaceAll("'", "''")}'`;
const orNull = (v) => (v == null ? 'NULL' : text(v));
const bit = (v) => (v ? 1 : 0);

/** Дата „2027-03-15“ като обяд UTC: същият ден в София през цялата година. */
export function day(v) {
  if (v == null) return 'NULL';
  const t = Date.parse(`${v}T12:00:00Z`);
  if (!/^\d{4}-\d\d-\d\d$/.test(v) || Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== v) throw new Error(`Невалидна дата: ${v}`);
  return t / 1000;
}

const int = (v, name) => {
  if (!Number.isInteger(v) || v <= 0) throw new Error(`${name} трябва да е цяло положително число`);
  return v;
};
const slug = (v) => {
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(v ?? '')) throw new Error(`Невалиден адрес: ${v}`);
  return text(v);
};

/**
 * Текстовете, цената и видеото идват от файла и при повторно пускане се обновяват.
 * Състоянието и датите на урок, публикуването и продажбата се задават само при първото:
 * после ги сменя администраторът и файлът не ги връща назад.
 */
export function seedStatements(c) {
  const course = `(SELECT id FROM courses WHERE slug = ${slug(c.slug)})`;
  const seen = new Set();
  const out = [
    `INSERT INTO courses (slug, title, subtitle, description, price_cents, is_published, sales_open, complete_due)
     VALUES (${slug(c.slug)}, ${text(c.title)}, ${text(c.subtitle)}, ${text(c.description)}, ${int(c.price_cents, 'price_cents')}, ${bit(c.published)}, ${bit(c.sales_open)}, ${day(c.complete_due)})
     ON CONFLICT (slug) DO UPDATE SET title = excluded.title, subtitle = excluded.subtitle, description = excluded.description,
       price_cents = excluded.price_cents, complete_due = excluded.complete_due`,
    // Освобождава местата, за да може редът на уроците да се сменя.
    `UPDATE lessons SET position = -position WHERE course_id = ${course}`,
  ];
  c.lessons.forEach((l, i) => {
    if (seen.has(l.slug)) throw new Error(`Повторен урок: ${l.slug}`);
    seen.add(l.slug);
    out.push(
      `INSERT INTO lessons (course_id, slug, position, title, subtitle, description, about, transcript, sources_json, sources_note, is_free, status, due_at, published_at, duration_s, video_key)
       VALUES (${course}, ${slug(l.slug)}, ${i + 1}, ${text(l.title)}, ${text(l.subtitle)}, ${text(l.description)}, ${text(l.about)}, ${text(l.transcript)}, ${text(JSON.stringify(l.sources ?? []))}, ${text(l.sources_note)},
         ${bit(l.free)}, ${text(l.status)}, ${day(l.due)}, ${day(l.published)}, ${l.duration_s == null ? 'NULL' : int(l.duration_s, 'duration_s')}, ${orNull(l.video_key)})
       ON CONFLICT (course_id, slug) DO UPDATE SET position = excluded.position, title = excluded.title, subtitle = excluded.subtitle,
         description = excluded.description, about = excluded.about, transcript = excluded.transcript,
         sources_json = excluded.sources_json, sources_note = excluded.sources_note, is_free = excluded.is_free,
         duration_s = excluded.duration_s, video_key = excluded.video_key`,
    );
  });
  // Урок, който липсва във файла, не се трие, защото може да има прогрес. Отива накрая и вече не е безплатен.
  out.push(`UPDATE lessons SET position = 1000 - position, is_free = 0 WHERE course_id = ${course} AND position < 0`);
  return out;
}
