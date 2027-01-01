import { env } from 'cloudflare:test';
import { expect, it } from 'vitest';
import data from '../seed/ot-adem-do-yusuf.json';
import { day, seedStatements } from '../scripts/seed-sql.mjs';
import { lessonsText, minutes, price, splitName, date } from '../worker/lib/text';
import { count, page } from './helpers';

const load = (c: unknown) => env.DB.batch((seedStatements as (c: unknown) => string[])(c).map((s) => env.DB.prepare(s)));
const lessons = () => env.DB.prepare('SELECT slug, title, position, status, due_at FROM lessons ORDER BY position').all<Record<string, unknown>>().then((r) => r.results);

it('истинският файл се зарежда и страниците се отварят', async () => {
  await load(data);
  expect(await count('lessons')).toBe(10);
  const [home, course, free] = await Promise.all(['/', '/kursove/ot-adem-do-yusuf', '/kursove/ot-adem-do-yusuf/adem'].map((p) => page(p)));
  expect([home!.status, course!.status, free!.status]).toEqual([200, 200, 200]);
  expect(home!.html).toContain('Един път, десет урока');
  expect(home!.html).toContain('Още четири урока');
  expect(course!.html).toContain('Десет урока от Адем до Юсуф');
  expect(course!.html).toContain('Ибрахим <i class="hon">(мир на него)</i>: огънят');
  expect(course!.html).not.toContain('Идрис');
  expect(course!.html).toContain('а синът на Нух е извън кораба'); // краткото описание в списъка
  expect(free!.html).toContain('Урокът тръгва от шепата пръст');
  expect(free!.html).toContain('<h2>Преразказ</h2>');
  expect(free!.html).toContain('Гласът е синтетичен.');
  const nuh = await page('/kursove/ot-adem-do-yusuf/nuh');
  expect(nuh.html).toContain('За родители: в урока загива синът на Нух.');
  expect((await page('/kursove/ot-adem-do-yusuf/nuh', { STAGE: 'production' })).html).not.toContain('content="noindex"'); // има свой текст
  expect((await page('/kursove/ot-adem-do-yusuf/hud', { STAGE: 'production' })).html).toContain('content="noindex"');
  expect((await page('/sitemap.xml', { STAGE: 'production' })).html).toMatch(/adem<\/loc>.*nuh<\/loc>/);
  expect(nuh.html).not.toContain('Преразказ'); // само за гледащите
  const due = (await lessons()).slice(1).map((l) => new Date(Number(l.due_at) * 1000).toISOString().slice(5, 10));
  expect(due).toEqual(['01-06', '01-11', '01-16', '01-21', '01-26', '01-31', '02-05', '02-10', '02-15']);
});

it('второ пускане не дублира и не връща дати и състояния, сменени от екрана', async () => {
  await load(data);
  await env.DB.prepare("UPDATE lessons SET due_at = 1, status = 'upcoming' WHERE slug IN ('hud', 'adem')").run();
  await env.DB.prepare('UPDATE courses SET sales_open = 1').run();
  const swapped = structuredClone(data);
  [swapped.lessons[8], swapped.lessons[9]] = [swapped.lessons[9]!, swapped.lessons[8]!];
  swapped.lessons[2]!.title = "Худ, д'Артанян"; // апострофът не чупи SQL
  await load(swapped);
  const now = await lessons();
  expect(now.map((l) => l.position)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  expect(now[8]).toMatchObject({ slug: 'yusuf-v-egipet' });
  expect(now[2]).toEqual({ slug: 'hud', title: "Худ, д'Артанян", position: 3, status: 'upcoming', due_at: 1 });
  expect(now[0]).toMatchObject({ slug: 'adem', status: 'upcoming' });
  expect(await env.DB.prepare('SELECT sales_open FROM courses').first('sales_open')).toBe(1);
});

it('урок със сменен адрес остава накрая, но видеото му вече не е безплатно', async () => {
  await load(data);
  const renamed = structuredClone(data);
  renamed.lessons[0]!.slug = 'adam';
  await load(renamed);
  expect(await env.DB.prepare('SELECT slug, position, is_free FROM lessons WHERE position > 10').all().then((r) => r.results)).toEqual([{ slug: 'adem', position: 1001, is_free: 0 }]);
  await load(renamed);
  expect(await count('lessons')).toBe(11);
});

it('излязъл урок без източник или видео не влиза (FR-04)', async () => {
  for (const field of ['sources', 'video_key', 'duration_s'] as const) {
    const bad = structuredClone(data) as { lessons: Record<string, unknown>[] };
    delete bad.lessons[0]![field];
    await expect(load(bad)).rejects.toThrow(/CHECK/);
  }
  expect(await count('courses')).toBe(0);
});

it('дати, цени и думи', () => {
  expect(day('2027-03-15')).toBe(Date.UTC(2027, 2, 15, 12) / 1000);
  for (const bad of ['2027-02-30', '15.03.2027', '2027-3-5']) expect(() => day(bad)).toThrow();
  expect(date(Date.UTC(2027, 2, 15, 12) / 1000, Date.UTC(2026, 11, 31) / 1000)).toBe('15 март 2027\u00a0г.');
  expect(price(1990)).toBe('19,90\u00a0€');
  expect([lessonsText(1), lessonsText(4), lessonsText(12)]).toEqual(['един урок', 'четири урока', '12 урока']);
  expect(minutes(600)).toBe('около 10 минути');
  expect(splitName('Адем (мир на него)')).toEqual({ name: 'Адем', honour: '(мир на него)' });
  expect(splitName('Ибрахим (мир на него): огънят')).toEqual({ name: 'Ибрахим: огънят', honour: '(мир на него)' });
});
