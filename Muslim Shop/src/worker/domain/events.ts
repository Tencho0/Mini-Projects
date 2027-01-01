import type { App } from '../lib/embedded';

/**
 * Над толкова опита за запис на ден спираме. Един опит е до 5 записани реда (събитие, три индекса, брояч),
 * а „Не ме брой“ може да ги изтрие с още толкова. Така събитията не изчерпват 100 000 реда на ден и остава за вход и заявки.
 */
export const DAILY_CAP = 10_000;
/** Подробностите спират на половината таван, за да не изместят посещенията, поръчките и грешките. */
export const DETAIL_CAP = DAILY_CAP / 2;

/** Разделите на страницата на курса, подредени отгоре надолу, и въпросите в нея. */
export const SECTIONS = { uroci: 'Списъкът с уроци', iztochnici: 'Източниците', deca: 'За вас и за децата', cena: 'Курсът и цената', vaprosi: 'Въпросите' } as const;
export const QUESTIONS = {
  iztochnici: 'Откъде са източниците?', deca: 'Подходящо ли е за деца?', zakasnenie: 'Какво става, ако урок закъснее?',
  telefon: 'Мога ли да гледам от друг телефон?', plashtane: 'Как се плаща и кога получавам достъп?',
} as const;
const CODES: Record<string, object> = { section_seen: SECTIONS, faq_opened: QUESTIONS };

const NAMES = ['page_viewed', 'free_started', 'free_progress', 'free_completed', 'price_seen', 'order_clicked', 'video_error', 'login_seen', 'order_form_seen', ...Object.keys(CODES)];
const NO_COURSE = ['page_viewed', 'login_seen'];
const LESSON_NAMES = ['free_started', 'free_progress', 'free_completed', 'video_error'];
const FIELDS = ['name', 'view_id', 'course_id', 'source', 'lesson_id', 'pct', 'code'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export interface Event {
  name: string; viewId: string; courseId: number | null; source: string | null;
  lessonId: number | null; pct: number; code: string | null;
}

/** Източникът идва от линка, тоест от непознат: само [a-z0-9-], до 40 знака. */
export const cleanSource = (s: unknown): string | null =>
  typeof s === 'string' && /^[a-z0-9-]{1,40}$/.test(s) ? s : null;

export const isViewId = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);
const isId = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) > 0;

/** null при непознато събитие, поле или стойност. */
export function parseEvent(body: unknown): Event | null {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return null;
  const b = body as Record<string, unknown>;
  if (Object.keys(b).some((k) => !FIELDS.includes(k))) return null;
  const { name, view_id, course_id = null, lesson_id = null, pct = 0, code = null } = b;
  if (typeof name !== 'string' || !NAMES.includes(name) || !isViewId(view_id)) return null;
  if (course_id === null ? !NO_COURSE.includes(name) : name === 'login_seen' || !isId(course_id)) return null;
  if (LESSON_NAMES.includes(name) ? !isId(lesson_id) : lesson_id !== null) return null;
  if (name === 'free_progress' ? ![25, 50, 75].includes(pct as number) : pct !== 0) return null;
  const codes = CODES[name];
  if (codes) { if (typeof code !== 'string' || !Object.hasOwn(codes, code)) return null; }
  else if (code !== null && (name !== 'video_error' || typeof code !== 'string' || !/^[a-z0-9-]{1,20}$/.test(code))) return null;
  return {
    name, viewId: view_id, courseId: course_id as number | null, source: cleanSource(b.source),
    lessonId: lesson_id as number | null, pct: pct as number, code: code as string | null,
  };
}

/** false, когато дневният таван е стигнат. Повторение и непознат курс или урок не се записват. */
export async function recordEvent(db: D1Database, e: Event, app: App, now: number): Promise<boolean> {
  // Отделен брояч: „Не ме брой“ трие събития и броенето по редове би се заобиколило.
  const slot = await db.prepare(
    `INSERT INTO event_days (day, attempts) VALUES (?1, 1)
     ON CONFLICT (day) DO UPDATE SET attempts = attempts + 1 WHERE attempts < ?2 RETURNING attempts`,
  ).bind(Math.floor(now / 86400), e.name in CODES ? DETAIL_CAP : DAILY_CAP).first();
  if (!slot) return false;
  await db.prepare(
    `INSERT OR IGNORE INTO events (name, view_id, course_id, source, app, lesson_id, pct, code, created_at)
     SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9
      WHERE (?3 IS NULL OR EXISTS (SELECT 1 FROM courses WHERE id = ?3 AND is_published = 1))
        AND (?6 IS NULL OR EXISTS (SELECT 1 FROM lessons WHERE id = ?6 AND course_id = ?3 AND is_free = 1 AND status = 'published'))`,
  ).bind(e.name, e.viewId, e.courseId, e.source, app, e.lessonId, e.pct, e.code, now).run();
  return true;
}

export async function forgetView(db: D1Database, viewId: string): Promise<void> {
  await db.prepare('DELETE FROM events WHERE view_id = ?').bind(viewId).run();
}
