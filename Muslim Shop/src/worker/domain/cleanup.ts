import { isoDay } from './lessons';
import { BY_SOURCE, COUNTED, KEY, addDays, countedUntil, dayStart, eventsKeptFrom, nextDayStart } from './stats';

const DAY_S = 86400;
/** Едно изтрито събитие може да е до три записани реда, а D1 дава 100 000 на ден и за заявките. Останалото чака следващата нощ. */
const DELETE_MAX = 10_000;
/** Толкова дни наведнъж, за да стигне времето за процесора. Наваксва следващата нощ, а дотогава „Числа“ брои на живо. */
const COUNT_DAYS_MAX = 40;

/** Нощната задача: отменя изтекли заявки и маха стари лични данни. Връща колко реда е променила за всяко правило. */
export async function nightly(db: D1Database, now: number): Promise<Record<string, number>> {
  const today = dayStart(isoDay(now));
  // Личните данни са първи и отделно: грешка при събитията не бива да ги спре.
  const [cancelled, names, sessions] = await db.batch([
    // Човекът вижда „Преведете сумата до 15 март“, затова 15 март важи целият.
    db.prepare("UPDATE orders SET status = 'cancelled', cancelled_at = ?1 WHERE status = 'awaiting_payment' AND expires_at < ?2").bind(now, today),
    // Върната заявка е била платена, затова и за нея срокът тече от плащането. Сумите, датите и номерът на превода остават.
    db.prepare(`UPDATE orders SET payer_name = NULL WHERE payer_name IS NOT NULL
      AND ((status IN ('paid','refunded') AND paid_at <= ?1) OR (status = 'cancelled' AND cancelled_at <= ?2))`).bind(now - 60 * DAY_S, now - 30 * DAY_S),
    db.prepare('DELETE FROM sessions WHERE expires_at <= ?').bind(now),
  ]);

  const keep = eventsKeptFrom(now);
  const counted = await countDays(db, now, keep);
  const [events, , days] = await db.batch([
    db.prepare('DELETE FROM events WHERE id IN (SELECT id FROM events WHERE created_at < ?1 ORDER BY created_at LIMIT ?2)').bind(keep, DELETE_MAX),
    db.prepare('DELETE FROM event_counts WHERE day < ?').bind(keep),
    db.prepare('DELETE FROM event_days WHERE day < ?').bind(Math.floor(keep / DAY_S)),
  ]);
  const n = (r: D1Result | undefined) => r!.meta.changes;
  return { cancelled: n(cancelled), names: n(names), sessions: n(sessions), counted, events: n(events), days: n(days) };
}

/** Дневните бройки за „Числа“. Един ден се затваря чак след още едно денонощие: дотогава „Не ме брой“ намалява и тях. */
async function countDays(db: D1Database, now: number, keep: number): Promise<number> {
  const first = await db.prepare('SELECT MIN(created_at) AS t FROM events WHERE created_at >= ?')
    .bind(Math.max(keep, await countedUntil(db))).first<number | null>('t');
  if (first === null) return 0;
  const days: [number, number][] = [];
  for (let day = isoDay(first); days.length < COUNT_DAYS_MAX; day = addDays(day, 1)) {
    const start = dayStart(day), end = nextDayStart(start);
    if (end > now - DAY_S) break;
    days.push([start, end]);
  }
  if (!days.length) return 0;
  // CROSS JOIN: първо дните, после събитията през индекса по време.
  const r = await db.prepare(
    `INSERT INTO event_counts (day, name, course_id, source, n)
     SELECT d.value ->> 0, ${KEY}, COALESCE(e.course_id, 0), CASE WHEN e.name IN (${BY_SOURCE}) THEN COALESCE(e.source, '') ELSE '' END, COUNT(*)
       FROM json_each(?1) d CROSS JOIN events e
      WHERE e.created_at >= d.value ->> 0 AND e.created_at < d.value ->> 1 AND e.name IN (${COUNTED})
      GROUP BY 1, 2, 3, 4
     ON CONFLICT DO UPDATE SET n = excluded.n`,
  ).bind(JSON.stringify(days)).run();
  return r.meta.changes;
}
