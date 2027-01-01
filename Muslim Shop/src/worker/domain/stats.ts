import { QUESTIONS, SECTIONS } from './events';
import { isoDay } from './lessons';

const DAY_S = 86400;

/** Денят n дни по-късно, като „2027-03-15“. Смята по календара, затова смяната на часа не пречи. */
export const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_S * 1000).toISOString().slice(0, 10);

/** Полунощ в София като Unix секунди. Часът се сменя в 3 или 4 ч. през нощта, затова полунощ е винаги точно една. */
export function dayStart(day: string): number {
  const summer = Date.parse(`${day}T00:00:00Z`) / 1000 - 3 * 3600;
  return isoDay(summer) === day ? summer : summer + 3600;
}
export const nextDayStart = (unix: number) => dayStart(addDays(isoDay(unix), 1));

const KEEP_MONTHS = 13;
/** Събитията отпреди този момент се трият: същият ден преди 13 месеца или последният ден на по-къс месец. */
export function eventsKeptFrom(now: number): number {
  const [y, m, d] = isoDay(now).split('-').map(Number) as [number, number, number];
  const lastDay = new Date(Date.UTC(y, m - KEEP_MONTHS, 0)).getUTCDate();
  return dayStart(new Date(Date.UTC(y, m - 1 - KEEP_MONTHS, Math.min(d, lastDay))).toISOString().slice(0, 10));
}

export interface VideoErrors {
  day: number;   // последните 24 часа
  week: number;  // последните 7 дни, заедно с горните
  rows: { lessonId: number; lesson: string; course: string; app: string; day: number; week: number }[];
}

/** Грешките с безплатното видео, по урок и приложение. Най-честите са първи. */
export async function videoErrors(db: D1Database, now: number): Promise<VideoErrors> {
  const { results: rows } = await db.prepare(
    `SELECT e.lesson_id AS lessonId, l.title AS lesson, c.title AS course, e.app, COALESCE(SUM(e.created_at > ?2), 0) AS day, COUNT(*) AS week
       FROM events e JOIN lessons l ON l.id = e.lesson_id JOIN courses c ON c.id = l.course_id
      WHERE e.name = 'video_error' AND e.created_at > ?1 AND e.created_at <= ?3
      GROUP BY e.lesson_id, e.app ORDER BY week DESC, e.lesson_id, e.app`,
  ).bind(now - 7 * DAY_S, now - DAY_S, now).all<VideoErrors['rows'][number]>();
  return { day: rows.reduce((s, r) => s + r.day, 0), week: rows.reduce((s, r) => s + r.week, 0), rows };
}

export const PERIODS = ['dnes', '7', '30', 'nachalo', 'dati'] as const;
export type PeriodName = (typeof PERIODS)[number];
/** Цели дни в София: от началото на първия до края на последния. from = 0 значи от самото начало. */
export interface Period { from: number; to: number }
export interface Choice { name: PeriodName; first: string; last: string; period: Period | null; problem: string | null }

const isDay = (s: string) => /^20\d\d-\d\d-\d\d$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && addDays(s, 0) === s;

/** Периодът от адреса. Непознат период става 30 дни, а грешните дати връщат какво да се поправи. */
export function readPeriod(q: { period?: string; ot?: string; do?: string }, now: number): Choice {
  const name = PERIODS.find((p) => p === q.period) ?? '30', today = isoDay(now);
  if (name !== 'dati') {
    const first = addDays(today, name === 'dnes' ? 0 : name === '7' ? -6 : -29);
    return { name, first, last: today, problem: null, period: { from: name === 'nachalo' ? 0 : dayStart(first), to: dayStart(addDays(today, 1)) } };
  }
  const first = q.ot ?? '', last = q.do ?? '';
  const problem = !isDay(first) || !isDay(last) ? 'Изберете и двете дати от календара.'
    : first > last ? 'Първата дата е след втората. Разменете ги и опитайте пак.' : null;
  return { name, first, last, problem, period: problem ? null : { from: dayStart(first), to: dayStart(addDays(last, 1)) } };
}

/** Събитията, които влизат в дневните бройки. Източникът се пази само за първите две: другаде не се показва. */
export const COUNTED = "'page_viewed','free_started','free_completed','price_seen','order_clicked','free_progress','section_seen','faq_opened','login_seen','order_form_seen'";
/** „free_progress:25“, „section_seen:cena“: подробността влиза в името, за да стига една таблица с бройки. */
export const KEY = `CASE WHEN name = 'free_progress' THEN name || ':' || pct WHEN name IN ('section_seen','faq_opened') THEN name || ':' || code ELSE name END`;
export const BY_SOURCE = "'page_viewed','free_started'";

/** Оттук нататък дните още нямат готови бройки и се броят направо от събитията. */
export async function countedUntil(db: D1Database): Promise<number> {
  const day = await db.prepare('SELECT MAX(day) AS day FROM event_counts').first<number | null>('day');
  return day === null ? 0 : nextDayStart(day);
}

export interface Stats {
  visits: number; started: number; completed: number; priceSeen: number; clicked: number;
  registrations: number; orders: number; sales: number; revenueCents: number; refunds: number; refundedCents: number;
  /** Има акаунти или заявки от дни, чиито събития вече са изтрити: двете не се сравняват. */
  beyondEvents: boolean;
  sources: { source: string; visits: number; started: number }[];
  errors: { app: string; n: number }[];
  loginSeen: number; formSeen: number;
  /** Отваряния само на страницата на курс, без началната. */
  courseVisits: number;
  /** Колко отваряния са стигнали до 25, 50 и 75% от безплатния урок. */
  progress: { pct: number; n: number }[];
  sections: { name: string; n: number }[];
  questions: { name: string; n: number }[];
}

/** Числата за период. courseId = null значи всички курсове. Регистрациите винаги са общи. */
export async function readStats(db: D1Database, { from, to }: Period, courseId: number | null, now: number): Promise<Stats> {
  const live = Math.min(to, Math.max(from, await countedUntil(db)));
  const [events, money, errors] = await db.batch([
    db.prepare(
      `SELECT name, source, home, SUM(n) AS n FROM (
         SELECT name, source, course_id = 0 AS home, n FROM event_counts WHERE day >= ?1 AND day < ?2 AND (?4 IS NULL OR course_id = ?4 OR name = 'login_seen')
         UNION ALL
         SELECT ${KEY}, COALESCE(source, ''), course_id IS NULL, COUNT(*) FROM events
          WHERE created_at >= ?2 AND created_at < ?3 AND name IN (${COUNTED}) AND (?4 IS NULL OR course_id = ?4 OR name = 'login_seen') GROUP BY 1, 2, 3)
       GROUP BY name, source, home`).bind(from, live, to, courseId),
    db.prepare(
      `WITH o AS (SELECT * FROM orders WHERE is_test = 0 AND (?3 IS NULL OR course_id = ?3))
       SELECT (SELECT COUNT(*) FROM customers WHERE created_at >= ?1 AND created_at < ?2) AS registrations,
         (SELECT COUNT(*) FROM o WHERE created_at >= ?1 AND created_at < ?2) AS orders,
         (SELECT COUNT(*) FROM o WHERE paid_at >= ?1 AND paid_at < ?2) AS sales,
         (SELECT COALESCE(SUM(paid_cents), 0) FROM o WHERE paid_at >= ?1 AND paid_at < ?2) AS revenueCents,
         (SELECT COUNT(*) FROM o WHERE refunded_at >= ?1 AND refunded_at < ?2) AS refunds,
         (SELECT COALESCE(SUM(refunded_cents), 0) FROM o WHERE refunded_at >= ?1 AND refunded_at < ?2) AS refundedCents,
         EXISTS (SELECT 1 FROM customers WHERE created_at >= ?1 AND created_at < MIN(?2, ?4))
           OR EXISTS (SELECT 1 FROM o WHERE created_at >= ?1 AND created_at < MIN(?2, ?4)) AS beyond`).bind(from, to, courseId, eventsKeptFrom(now)),
    db.prepare(
      `SELECT app, COUNT(*) AS n FROM events WHERE name = 'video_error' AND created_at >= ?1 AND created_at < ?2 AND (?3 IS NULL OR course_id = ?3)
        GROUP BY app ORDER BY n DESC, app`).bind(from, to, courseId),
  ]) as unknown as [D1Result<{ name: string; source: string; home: number; n: number }>, D1Result<Pick<Stats, 'registrations' | 'orders' | 'sales' | 'revenueCents' | 'refunds' | 'refundedCents'> & { beyond: number }>, D1Result<{ app: string; n: number }>];

  const total = (name: string) => events.results.reduce((s, r) => s + (r.name === name ? r.n : 0), 0);
  const sources = new Map<string, { source: string; visits: number; started: number }>();
  for (const { name, source, n } of events.results) {
    if (name !== 'page_viewed' && name !== 'free_started') continue;
    const s = sources.get(source) ?? { source, visits: 0, started: 0 };
    s[name === 'page_viewed' ? 'visits' : 'started'] += n;
    sources.set(source, s);
  }
  const { beyond, ...rest } = money.results[0]!;
  return {
    ...rest, beyondEvents: beyond === 1, errors: errors.results,
    visits: total('page_viewed'), started: total('free_started'), completed: total('free_completed'), priceSeen: total('price_seen'), clicked: total('order_clicked'),
    loginSeen: total('login_seen'), formSeen: total('order_form_seen'),
    courseVisits: events.results.reduce((s, r) => s + (r.name === 'page_viewed' && !r.home ? r.n : 0), 0),
    progress: [25, 50, 75].map((pct) => ({ pct, n: total(`free_progress:${pct}`) })),
    sections: Object.entries(SECTIONS).map(([k, name]) => ({ name, n: total(`section_seen:${k}`) })),
    questions: Object.entries(QUESTIONS).map(([k, name]) => ({ name, n: total(`faq_opened:${k}`) })).sort((a, b) => b.n - a.n),
    sources: [...sources.values()].sort((a, b) => b.visits - a.visits || b.started - a.started || (a.source < b.source ? -1 : 1)),
  };
}
