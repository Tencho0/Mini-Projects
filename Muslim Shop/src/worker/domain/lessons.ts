import type { AdminLesson } from '../db/admin-courses';

const sofia = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Sofia', year: 'numeric', month: '2-digit', day: '2-digit' });
/** Денят в София като „2027-03-15“, както го иска полето за дата. */
export const isoDay = (unix: number) => {
  const p = Object.fromEntries(sofia.formatToParts(unix * 1000).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
};
/** Обяд UTC: същият ден в София през цялата година, както в scripts/seed-sql.mjs. */
function noon(day: string): number | null {
  const t = Date.parse(`${day}T12:00:00Z`);
  return /^20\d\d-\d\d-\d\d$/.test(day) && !Number.isNaN(t) && new Date(t).toISOString().startsWith(day) ? t / 1000 : null;
}

export type Field = 'status' | 'date';
export type Change = { ok: true; published: boolean; dueAt: number | null; publishedAt: number | null } | { ok: false; field: Field; text: string };
const no = (field: Field, text: string): Change => ({ ok: false, field, text });

// Датата има различно име според смисъла си: така стара страница не може да запише обещан срок като ден на излизане.
const FIELDS = ['status', 'due', 'published_on', 'was'];

/** Какво да се запише от формуляра. Всяко друго поле е отказ, а не мълчаливо пропускане. */
export function readChange(form: Record<string, unknown>, l: AdminLesson, now: number): Change {
  if (Object.entries(form).some(([k, v]) => !FIELDS.includes(k) || typeof v !== 'string')) return no('status', 'Оттук се сменят само датата и състоянието на урока. Нищо не е променено.');
  const { status, due, published_on: on } = form as Record<string, string | undefined>;
  if (status !== 'upcoming' && status !== 'published') return no('status', 'Изберете „Предстоящ“ или „Излязъл“.');
  if (form.was !== undefined && form.was !== (l.published ? 'published' : 'upcoming')) return no('status', 'Междувременно състоянието на урока е сменено, може би в друг прозорец. Нищо не е променено. Прегледайте го и опитайте пак.');
  const published = status === 'published', today = isoDay(now);
  let { dueAt, publishedAt } = l;

  if (due) {
    dueAt = noon(due);
    if (dueAt === null) return no('date', 'Изберете дата от календара.');
    if (!published && due < today) return no('date', 'Тази дата вече мина. Изберете нова.');
  } else if (due === '' && !published) return no('date', 'Изберете до коя дата ще излезе урокът.');

  if (on !== undefined) {
    const t = noon(on);
    if (t === null) return no('date', 'Изберете дата от календара.');
    if (on > today) return no('date', 'Излязъл урок не може да е с бъдеща дата.');
    if (publishedAt === null || on !== isoDay(publishedAt)) publishedAt = Math.min(t, now);
  }
  // При връщане на „Предстоящ“ и ново пускане първата дата остава: иначе старият урок пак би бил „Нов“.
  if (published) publishedAt ??= now;
  return { ok: true, published, dueAt, publishedAt };
}

/** Защо урокът не може да излезе. Празен списък: може. */
export async function missingFor(l: AdminLesson, media: R2Bucket): Promise<string[]> {
  const file = l.videoKey ? await media.head(l.videoKey) : null;
  return [
    ...(file?.size ? [] : ['видеото му не е качено']),
    ...(l.durationS ? [] : ['не е записано колко е дълъг']),
    ...(l.sources > 0 ? [] : ['няма нито един източник']),
  ];
}

export async function saveChange(db: D1Database, id: number, c: Extract<Change, { ok: true }>): Promise<void> {
  await db.prepare('UPDATE lessons SET status = ?, due_at = ?, published_at = ? WHERE id = ?')
    .bind(c.published ? 'published' : 'upcoming', c.dueAt, c.publishedAt, id).run();
}

/** Второ натискане не мести първата дата. */
export async function markNotified(db: D1Database, id: number, now: number): Promise<void> {
  await db.prepare('UPDATE lessons SET notified_at = COALESCE(notified_at, ?) WHERE id = ?').bind(now, id).run();
}
