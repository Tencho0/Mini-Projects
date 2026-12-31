import type { App, Tools } from '../app';
import { courseNames } from '../db/people';
import { readPeriod, readStats } from '../domain/stats';
import { StatsPage } from '../pages/admin-stats';

/** „Числа“. Изборът е изцяло в адреса, затова се отваря и без JavaScript и може да се запази като отметка. */
export function adminStatsRoutes(app: App, { render, now }: Tools) {
  app.get('/admin/statistika', async (c) => {
    const t = now(), kurs = c.req.query('kurs') ?? '';
    const choice = readPeriod({ period: c.req.query('period'), ot: c.req.query('ot'), do: c.req.query('do') }, t);
    const courses = await courseNames(c.env.DB), course = courses.find((k) => String(k.id) === kurs) ?? null;
    const problem = kurs && !course ? 'Такъв курс няма. Изберете от списъка.' : choice.problem;
    const stats = problem || !choice.period ? null : await readStats(c.env.DB, choice.period, course?.id ?? null, t);
    return render(c, <StatsPage now={t} choice={choice} courses={courses} course={course} problem={problem} stats={stats} />, problem ? 422 : 200);
  });
}
