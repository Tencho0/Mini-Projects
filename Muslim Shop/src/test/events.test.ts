import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { DAILY_CAP, DETAIL_CAP, cleanSource } from '../worker/domain/events';
import { watchedSeconds } from '../public/watched.js';
import { NOW, count, page, post, seed } from './helpers';

beforeEach(seed);
const V = '11111111-1111-4111-8111-111111111111', W = '22222222-2222-4222-9222-222222222222';
const viewed = { name: 'page_viewed', view_id: V, course_id: 1, source: 'tt-adem' };
const started = { name: 'free_started', view_id: V, course_id: 1, lesson_id: 11 };

describe('броене (FR-33)', () => {
  it('записва само разрешеното и повторението не се брои', async () => {
    const ua = { 'User-Agent': 'Mozilla/5.0 musical_ly_2022 BytedanceWebview' };
    for (const e of [viewed, viewed, { ...viewed, view_id: W, course_id: null }, started, { ...started, name: 'free_progress', pct: 25 }, { ...started, name: 'free_progress', pct: 50 }, { ...started, name: 'free_progress', pct: 50 }]) {
      expect((await post('/api/events', e, ua)).status).toBe(204);
    }
    expect(await count('events')).toBe(5);
    expect(await env.DB.prepare("SELECT * FROM events WHERE name = 'page_viewed' AND course_id = 1").first()).toEqual({
      id: expect.any(Number), name: 'page_viewed', view_id: V, course_id: 1, source: 'tt-adem', app: 'tiktok', lesson_id: null, pct: 0, code: null, created_at: NOW });
  });

  it.each<[string, unknown]>([
    ['непознато събитие', { ...viewed, name: 'drugo' }], ['непознато поле', { ...viewed, email: 'a@b.bg' }], ['view_id', { ...viewed, view_id: 'x' }],
    ['курс', { ...viewed, course_id: '1' }], ['без курс', { ...started, course_id: null }], ['без урок', { ...started, lesson_id: null }], ['урок при страница', { ...viewed, lesson_id: 11 }],
    ['процент', { ...started, name: 'free_progress', pct: 30 }], ['процент другаде', { ...started, pct: 25 }], ['код', { ...started, name: 'video_error', code: '<b>' }],
    ['масив', [viewed]], ['null', null], ['не е JSON', '{'], ['голямо тяло', { ...viewed, source: 'x'.repeat(2000) }],
  ])('400: %s', async (_n, body) => {
    expect((await post('/api/events', body)).status).toBe(400);
    expect(await count('events')).toBe(0);
  });

  it('разделите и въпросите се броят по веднъж всеки, а входът е без курс', async () => {
    const e = (name: string, code?: string) => post('/api/events', { name, view_id: V, course_id: 1, ...(code && { code }) });
    for (const [n, k] of [['section_seen', 'uroci'], ['section_seen', 'cena'], ['section_seen', 'cena'], ['faq_opened', 'deca'], ['order_form_seen', undefined]] as const) expect((await e(n, k)).status).toBe(204);
    expect((await post('/api/events', { name: 'login_seen', view_id: W })).status).toBe(204);
    expect(await count('events')).toBe(5);
    for (const bad of [await e('section_seen', 'drugo'), await e('section_seen'), await e('faq_opened', 'uroci'), await e('faq_opened', 'constructor'), await e('login_seen'), await e('order_form_seen', 'x')]) expect(bad.status).toBe(400);
    expect(await count('events')).toBe(5);
  });
  it('грешката на видеото остава една за отваряне', async () => {
    for (const code of ['stalled', 'media-4']) await post('/api/events', { ...started, name: 'video_error', code });
    expect(await count('events')).toBe(1);
  });
  it('подробностите спират на половината таван, а посещенията продължават', async () => {
    await env.DB.prepare('INSERT INTO event_days VALUES (?, ?)').bind(Math.floor(NOW / 86400), DETAIL_CAP).run();
    expect((await post('/api/events', { name: 'section_seen', view_id: V, course_id: 1, code: 'cena' })).status).toBe(429);
    expect((await post('/api/events', viewed)).status).toBe(204);
  });
  it('входът и формата за поръчка носят номер, а линковете от писмата не', async () => {
    const main = async (p: string) => /<main id="main"([^>]*)>/.exec((await page(p)).html)![1]!;
    const login = await main('/vhod?next=%2Fkursove%2Fa%2Fzayavka%3Fs%3Dtt-adem');
    expect(login).toMatch(/data-view="[0-9a-f-]{36}"/); expect(login).toContain('data-source="tt-adem" data-event="login_seen"'); expect(login).not.toContain('data-course');
    for (const p of ['/vhod?rezhim=parola', '/akaunt?mode=verifyEmail&oobCode=x']) expect(await main(p)).toBe('');
  });

  it('чужд сайт и друг тип се отказват', async () => {
    expect((await post('/api/events', viewed, { Origin: 'https://evil.test' })).status).toBe(400);
    expect((await post('/api/events', viewed, { 'Content-Type': 'text/plain' })).status).toBe(400);
    expect((await post('/api/events/optout', { view_id: V }, { Origin: 'https://evil.test' })).status).toBe(400);
  });

  it('скрит курс, платен, предстоящ и чужд урок не се записват', async () => {
    for (const e of [{ ...viewed, course_id: 3 }, { ...viewed, course_id: 99 }, { ...started, lesson_id: 12 }, { ...started, lesson_id: 13 }, { ...started, course_id: 2 }]) await post('/api/events', e);
    expect(await count('events')).toBe(0);
  });

  it('пробните посещения не се броят', async () => {
    expect((await post('/api/events', { ...viewed, source: 'test' })).status).toBe(204);
    expect(await count('events')).toBe(0);
  });

  it('над дневния таван спира, а на следващия ден тръгва', async () => {
    const day = Math.floor(NOW / 86400);
    await env.DB.prepare('INSERT INTO event_days VALUES (?, ?)').bind(day, DAILY_CAP - 1).run();
    expect((await post('/api/events', viewed)).status).toBe(204);
    // „Не ме брой“ не освобождава място: иначе таванът се заобикаля
    expect((await post('/api/events/optout', { view_id: V })).status).toBe(204);
    expect((await post('/api/events', viewed)).status).toBe(429);
    await env.DB.prepare('UPDATE event_days SET day = day - 1').run();
    expect((await post('/api/events', viewed)).status).toBe(204);
  });
});

it('„Не ме брой“ трие само това отваряне (FR-34)', async () => {
  for (const e of [viewed, started, { ...viewed, view_id: W }]) await post('/api/events', e);
  expect((await post('/api/events/optout', { view_id: V })).status).toBe(204);
  expect((await env.DB.prepare('SELECT view_id FROM events').all()).results).toEqual([{ view_id: W }]);
  expect((await post('/api/events/optout', { view_id: 'x' })).status).toBe(400);
});

it('страницата носи нов номер при всяко отваряне и почистен източник', async () => {
  const attrs = async (p: string) => /<main id="main"([^>]*)>/.exec((await page(p)).html)![1]!;
  const [a, b, bad, lesson, about] = await Promise.all(['/kursove/a?s=tt-adem&fbclid=1', '/kursove/a?s=tt-adem', '/kursove/a?s=%3Cb%3E', '/kursove/a/parvi?s=yt', '/za-nas?s=yt'].map(attrs));
  expect(a).toMatch(/data-view="[0-9a-f-]{36}" data-course="1" data-source="tt-adem"/);
  expect(a).not.toBe(b);
  expect(bad).not.toContain('data-source');
  expect(lesson).toContain('data-source="yt"');
  expect(about).toBe('');
});
it.each([['tt-bio', 'tt-bio'], ['x'.repeat(41), null], ['TT', null], ['', null], [undefined, null], ['а', null]])('източник %s', (s, out) => expect(cleanSource(s)).toBe(out));

it('изгледаното са различните секунди: превъртане до края не е гледане', () => {
  expect(watchedSeconds([])).toBe(0);
  expect(watchedSeconds([[0, 30], [590, 600]])).toBe(40);
  expect(watchedSeconds([[10, 20], [0, 15], [12, 14]])).toBe(20);
});
