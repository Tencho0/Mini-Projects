import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { nightly } from '../worker/domain/cleanup';
import { dayStart, eventsKeptFrom, readPeriod, readStats, videoErrors, type Period } from '../worker/domain/stats';
import { NOW, harness, seed } from './helpers';

const db = env.DB, at = (iso: string) => Date.parse(iso) / 1000;
const GOOGLE = { uid: 'uid-admin', email: 'admin@example.com', provider: 'google.com', googleId: '1000' };
beforeEach(async () => { await db.prepare('DELETE FROM event_counts').run(); await seed(); });

let n = 0;
const ev = (name: string, t: number, o: { course?: number | null; source?: string; app?: string; lesson?: number; pct?: number; code?: string } = {}) => db.prepare(
  'INSERT INTO events (name, view_id, course_id, source, app, lesson_id, pct, code, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
).bind(name, `v${++n}`, o.course === undefined ? 1 : o.course, o.source ?? null, o.app ?? 'other', o.lesson ?? null, o.pct ?? 0, o.code ?? null, t);
const person = (t: number) => db.prepare('INSERT INTO customers (email, created_at) VALUES (?, ?)').bind(`p${++n}@example.com`, t);
const order = (o: { course?: number; created: number; paid?: number; cents?: number; refunded?: number; back?: number; test?: boolean }) => db.prepare(
  `INSERT INTO orders (code, course_id, amount_cents, status, terms_version, consents_json, paid_cents, paid_at, refunded_cents, refunded_at, refunded_by, is_test, created_at, expires_at)
   VALUES (?, ?, 1990, ?, 'v', '[]', ?, ?, ?, ?, ?, ?, ?, ?)`,
).bind(String(100_000 + ++n), o.course ?? 1, o.refunded ? 'refunded' : o.paid ? 'paid' : 'awaiting_payment', o.paid ? o.cents ?? 1990 : null, o.paid ?? null,
  o.refunded ? o.back ?? 1990 : null, o.refunded ?? null, o.refunded ? 'admin' : null, o.test ? 1 : 0, o.created, o.created + 14 * 86400);
const dates = (ot: string, to: string, now = NOW): Period => readPeriod({ period: 'dati', ot, do: to }, now).period!;

describe('дните са в София', () => {
  it('полунощ зиме, лете и в двата дни на смяна на часа', () => {
    expect(dayStart('2027-01-15')).toBe(at('2027-01-14T22:00:00Z'));
    expect(dayStart('2027-07-15')).toBe(at('2027-07-14T21:00:00Z'));
    expect(dates('2027-03-28', '2027-03-28')).toEqual({ from: at('2027-03-27T22:00:00Z'), to: at('2027-03-28T21:00:00Z') }); // 23 часа
    expect(dates('2027-10-31', '2027-10-31')).toEqual({ from: at('2027-10-30T21:00:00Z'), to: at('2027-10-31T22:00:00Z') }); // 25 часа
  });
  it('днес, 7 и 30 дни включват днешния ден, и малко след полунощ', () => {
    const now = at('2027-03-29T21:30:00Z'); // 00:30 на 30 март в София
    const p = (period?: string) => readPeriod({ period }, now);
    expect(p('dnes')).toMatchObject({ first: '2027-03-30', last: '2027-03-30', period: { from: at('2027-03-29T21:00:00Z'), to: at('2027-03-30T21:00:00Z') } });
    expect(p('7')).toMatchObject({ first: '2027-03-24', period: { from: at('2027-03-23T22:00:00Z') } }); // през смяната на часа
    expect(p('30')).toMatchObject({ first: '2027-03-01', period: { from: at('2027-02-28T22:00:00Z') } });
    expect(p('nachalo').period).toEqual({ from: 0, to: at('2027-03-30T21:00:00Z') });
    expect(p('глупости').name).toBe('30');
  });
  it('13 месеца назад, и когато такъв ден няма', () => {
    expect(eventsKeptFrom(at('2027-03-15T10:00:00Z'))).toBe(at('2026-02-14T22:00:00Z'));
    expect(eventsKeptFrom(at('2027-03-31T10:00:00Z'))).toBe(at('2026-02-27T22:00:00Z'));
    expect(eventsKeptFrom(at('2027-01-15T10:00:00Z'))).toBe(at('2025-12-14T22:00:00Z'));
  });
});

/** Контролен набор за март 2027 г. Очакваните стойности са сметнати на ръка в самите тестове. */
const MAR_FIRST = at('2027-02-28T22:00:00Z'), MAR_LAST = at('2027-03-31T20:59:59Z'); // първата и последната секунда на март
const control = () => db.batch([
  // Посещения: 2 на началната, 3 на курс А, 1 на курс Б. По едно в секундите точно преди и след март.
  ev('page_viewed', MAR_FIRST, { course: null, source: 'tt-bio' }), ev('page_viewed', MAR_LAST, { course: null }),
  ev('page_viewed', MAR_FIRST, { source: 'tt-bio' }), ev('page_viewed', at('2027-03-28T01:00:00Z'), { source: 'fb-adem' }), ev('page_viewed', MAR_LAST),
  ev('page_viewed', at('2027-03-10T10:00:00Z'), { course: 2, source: 'fb-adem' }),
  ev('page_viewed', MAR_FIRST - 1, { source: 'tt-bio' }), ev('page_viewed', MAR_LAST + 1, { source: 'tt-bio' }),
  ev('free_started', at('2027-03-10T10:00:00Z'), { source: 'tt-bio', lesson: 11 }), ev('free_started', MAR_LAST, { lesson: 11 }), ev('free_started', MAR_LAST + 1, { lesson: 11 }),
  ev('free_progress', at('2027-03-10T10:01:00Z'), { lesson: 11, pct: 25 }),
  ev('free_completed', at('2027-03-10T10:05:00Z'), { lesson: 11 }),
  ev('price_seen', at('2027-03-10T10:06:00Z')), ev('price_seen', at('2027-03-10T10:06:00Z')), ev('price_seen', at('2027-03-11T10:06:00Z')),
  ev('order_clicked', at('2027-03-10T10:07:00Z')), ev('order_clicked', at('2027-03-10T10:07:00Z'), { course: 2 }),
  ev('video_error', at('2027-03-12T10:00:00Z'), { lesson: 11, app: 'tiktok' }), ev('video_error', at('2027-03-13T10:00:00Z'), { lesson: 11, app: 'tiktok' }),
  ev('video_error', at('2027-03-13T10:00:00Z'), { lesson: 11, app: 'facebook' }), ev('video_error', MAR_LAST + 1, { lesson: 11, app: 'facebook' }),
  ev('login_seen', MAR_FIRST, { course: null }), ev('login_seen', at('2027-03-10T10:08:00Z'), { course: null, source: 'tt-bio' }), ev('login_seen', MAR_LAST, { course: null }), ev('login_seen', MAR_LAST + 1, { course: null }),
  ev('order_form_seen', at('2027-03-10T10:09:00Z')), ev('order_form_seen', at('2027-03-10T10:09:00Z'), { course: 2 }),
  ev('section_seen', MAR_FIRST, { code: 'uroci' }), ev('section_seen', MAR_LAST, { code: 'uroci' }), ev('section_seen', at('2027-03-10T10:05:30Z'), { code: 'cena' }),
  ev('faq_opened', at('2027-03-10T10:05:40Z'), { code: 'deca' }), ev('faq_opened', at('2027-03-11T10:05:40Z'), { course: 2, code: 'deca' }),
  person(MAR_FIRST - 1), person(MAR_FIRST), person(MAR_LAST), person(MAR_LAST + 1),
  order({ created: MAR_FIRST, paid: MAR_LAST }),                                                            // А: 19,90 в последната секунда
  order({ created: MAR_FIRST - 1, paid: MAR_FIRST, cents: 1500, refunded: at('2027-04-02T10:00:00Z'), back: 1500 }), // А: заявка от февруари, продажба в март, връщане през април
  order({ created: at('2027-02-10T10:00:00Z'), paid: at('2027-02-11T10:00:00Z'), refunded: at('2027-03-05T10:00:00Z') }), // А: продажба през февруари, връщане в март
  order({ course: 2, created: at('2027-03-20T10:00:00Z'), paid: at('2027-03-21T10:00:00Z'), cents: 2500 }), // Б: 25,00
  order({ course: 2, created: MAR_LAST }), order({ created: MAR_LAST + 1, paid: MAR_LAST + 1 }),
  order({ created: at('2027-03-20T10:00:00Z'), paid: at('2027-03-20T11:00:00Z'), refunded: at('2027-03-20T12:00:00Z'), test: true }),
]);
const LATER = at('2027-05-10T02:00:00Z');
const MARCH = {
  visits: 6, started: 2, completed: 1, priceSeen: 3, clicked: 2, registrations: 2, orders: 3, // А 1 + Б 2
  sales: 3, revenueCents: 1990 + 1500 + 2500, refunds: 1, refundedCents: 1990, beyondEvents: false,
  sources: [{ source: '', visits: 2, started: 1 }, { source: 'tt-bio', visits: 2, started: 1 }, { source: 'fb-adem', visits: 2, started: 0 }],
  errors: [{ app: 'tiktok', n: 2 }, { app: 'facebook', n: 1 }],
  loginSeen: 3, formSeen: 2, courseVisits: 4, progress: [{ pct: 25, n: 1 }, { pct: 50, n: 0 }, { pct: 75, n: 0 }],
  sections: [{ name: 'Списъкът с уроци', n: 2 }, { name: 'Източниците', n: 0 }, { name: 'За вас и за децата', n: 0 }, { name: 'Курсът и цената', n: 1 }, { name: 'Въпросите', n: 0 }],
  questions: [{ name: 'Подходящо ли е за деца?', n: 2 }, { name: 'Откъде са източниците?', n: 0 }, { name: 'Какво става, ако урок закъснее?', n: 0 }, { name: 'Мога ли да гледам от друг телефон?', n: 0 }, { name: 'Как се плаща и кога получавам достъп?', n: 0 }],
};

describe('контролен набор (FR-35, FR-29)', () => {
  beforeEach(control);
  const march = (course: number | null = null) => readStats(db, dates('2027-03-01', '2027-03-31'), course, LATER);

  it('всички курсове: границите, тестовите и върнатите', async () => { expect(await march()).toEqual(MARCH); });
  it('по курс: началната не влиза, а акаунтите остават общи', async () => {
    expect(await march(1)).toMatchObject({ visits: 3, started: 2, completed: 1, priceSeen: 3, clicked: 1, registrations: 2, loginSeen: 3, formSeen: 1, courseVisits: 3, orders: 1, sales: 2, revenueCents: 3490, refunds: 1, refundedCents: 1990 });
    expect(await march(2)).toMatchObject({ visits: 1, started: 0, completed: 0, clicked: 1, registrations: 2, orders: 2, sales: 1, revenueCents: 2500, refunds: 0, refundedCents: 0, errors: [] });
  });
  it('върната продажба остава в своя месец, а връщането е в своя', async () => {
    expect(await readStats(db, dates('2027-02-01', '2027-02-28'), null, LATER)).toMatchObject({ sales: 1, revenueCents: 1990, refunds: 0 });
    expect(await readStats(db, dates('2027-04-01', '2027-04-30'), null, LATER)).toMatchObject({ visits: 1, sales: 1, refunds: 1, refundedCents: 1500 });
  });
  it('готовите дневни бройки дават същите числа като събитията', async () => {
    const all = [null, 1, 2], read = () => Promise.all(all.flatMap((k) => [march(k), readStats(db, dates('2027-03-28', '2027-03-28'), k, LATER), readStats(db, readPeriod({ period: 'nachalo' }, LATER).period!, k, LATER)]));
    const before = await read();
    expect((await nightly(db, at('2027-03-20T02:00:00Z'))).counted).toBeGreaterThan(0); // март е наполовина готов
    expect(await march()).toEqual(MARCH);
    await nightly(db, LATER);
    expect(await db.prepare('SELECT COUNT(*) AS n FROM event_counts').first('n')).toBeGreaterThan(5);
    await db.prepare("DELETE FROM events WHERE name <> 'video_error'").run(); // доказва, че вече се чете само от бройките
    expect(await read()).toEqual(before);
  });
  it('готовите дни не се броят два пъти с новите събития', async () => {
    await nightly(db, LATER);
    await ev('page_viewed', LATER, { source: 'tt-bio' }).run();
    expect((await readStats(db, readPeriod({ period: 'nachalo' }, LATER).period!, null, LATER)).visits).toBe(9); // 8 от набора и едно ново
  });
});

it('грешки с видеото: 24 часа и 7 дни, по урок и приложение', async () => {
  await db.batch([
    ev('video_error', NOW, { lesson: 11, app: 'tiktok' }), ev('video_error', NOW - 86399, { lesson: 11, app: 'tiktok' }), ev('video_error', NOW - 86400, { lesson: 11, app: 'tiktok' }),
    ev('video_error', NOW - 7 * 86400 + 1, { lesson: 11, app: 'facebook' }), ev('video_error', NOW - 7 * 86400, { lesson: 11, app: 'facebook' }), ev('free_started', NOW, { lesson: 11 }),
  ]);
  expect(await videoErrors(db, NOW)).toEqual({ day: 2, week: 4, rows: [
    { lessonId: 11, lesson: 'Първи (мир на него)', course: 'Курс А', app: 'tiktok', day: 2, week: 3 },
    { lessonId: 11, lesson: 'Първи (мир на него)', course: 'Курс А', app: 'facebook', day: 0, week: 1 },
  ] });
  await db.prepare('DELETE FROM events').run();
  expect(await videoErrors(db, NOW)).toEqual({ day: 0, week: 0, rows: [] });
});

describe('страницата „Числа“', () => {
  const open = async () => { const h = harness(); h.state.now = LATER; const c = await h.login(GOOGLE); return async (q = '') => { const r = await h.req(`/admin/statistika${q}`, {}, c); return { status: r.status, html: await r.text() }; }; };
  const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

  it('само за администратора', async () => {
    const h = harness();
    expect((await h.req('/admin/statistika?period=7')).headers.get('Location')).toBe('/vhod?next=%2Fadmin%2Fstatistika%3Fperiod%3D7');
    expect((await h.req('/admin/statistika', {}, await h.login())).status).toBe(403);
  });
  it('числата, „n от m“ и без вграден стил или скрипт', async () => {
    await control();
    const see = await open(), { status, html } = await see('?period=dati&ot=2027-03-01&do=2027-03-31'), t = text(html);
    expect(status).toBe(200);
    for (const part of ['59,90 € 3 продажби', '19,90 € 1 връщане', '40,00 €', 'От 1 март до 31 март', 'Пуснаха безплатния урок 2 2 от 6', 'Изгледаха го докрай 1 1 от 2', 'Видяха цената 3 Натиснаха „Искам курса“ 2 2 от 3',
      'Отвориха входа 3 Създадоха акаунт 2 2 от 3', 'Отвориха формата за поръчка 2 Подадоха заявка 3 Платиха 3 3 от 3', 'Изгледаха 25% 1 1 от 2', 'Отвориха страницата 4', 'Курсът и цената 1 1 от 4', 'Подходящо ли е за деца? 2', 'Без източник 2 1', 'TikTok 2', 'Facebook 1']) expect(t).toContain(part);
    expect(html).not.toMatch(/ style=|<style|<script/);
    expect(html).toContain('width="33.33%"'); // 2 от най-голямото 6
  });
  it('при един курс казва кое е общо и не сравнява акаунтите с него', async () => {
    await control();
    const see = await open(), { html } = await see('?period=dati&ot=2027-03-01&do=2027-03-31&kurs=1'), t = text(html);
    expect(t).toContain('Отварянията на началната страница не влизат тук');
    expect(t).toContain('Отвориха входа 3 общо Създадоха акаунт 2 общо Отвориха формата за поръчка 1 Подадоха заявка 1 1 от 1 Платиха 2');
    expect(html).toMatch(/<option value="1" selected/);
    expect(html).toContain('href="/admin/statistika?period=7&amp;kurs=1"');
  });
  it('празен период и отрицателен остатък', async () => {
    const see = await open(), empty = await see('?period=dati&ot=2027-01-01&do=2027-01-02');
    expect(empty.html).toContain('Още няма данни за този период.'); expect(empty.html).not.toContain('class="fun"');
    await order({ created: 1, paid: at('2027-02-01T10:00:00Z'), refunded: at('2027-03-05T10:00:00Z') }).run();
    expect(text((await see('?period=dati&ot=2027-03-05&do=2027-03-05')).html)).toMatch(/Остава −19,90 €/);
  });
  it('казва, когато акаунтите обхващат повече време от събитията', async () => {
    const see = await open();
    await db.batch([1, 2, 3].map(() => ev('login_seen', LATER, { course: null })));
    const young = (await see('?period=nachalo')).html;
    expect(young).not.toContain('обхващат повече време'); expect(text(young)).toContain('Създадоха акаунт 1 1 от 3');
    await person(at('2026-01-01T10:00:00Z')).run();
    const old = (await see('?period=nachalo')).html;
    expect(old).toContain('обхващат повече време'); expect(text(old)).toContain('Създадоха акаунт 2 Отвориха формата');
  });
  it('грешни дати и непознат курс: обяснение, а не грешка', async () => {
    const see = await open();
    for (const [q, say] of [
      ['?period=dati', 'Изберете и двете дати'], ['?period=dati&ot=2027-02-30&do=2027-03-01', 'Изберете и двете дати'], ['?period=dati&ot=2027-13-45&do=x', 'Изберете и двете дати'],
      ['?period=dati&ot=%22%3E%3Cb%3E&do=2027-03-01', 'Изберете и двете дати'], ['?period=dati&ot=2027-03-02&do=2027-03-01', 'Първата дата е след втората'],
      ['?kurs=999', 'Такъв курс няма'], ['?kurs=1%20OR%201', 'Такъв курс няма'],
    ] as const) {
      const r = await see(q);
      expect([q, r.status]).toEqual([q, 422]); expect(r.html).toContain(say); expect(r.html).not.toContain('Оборот'); expect(r.html).not.toContain('"><b>');
    }
    expect((await see('?period=dati&ot=2000-01-01&do=2099-12-31')).status).toBe(200);
    expect((await see('?period=xyz&kurs=')).status).toBe(200);
  });
});
