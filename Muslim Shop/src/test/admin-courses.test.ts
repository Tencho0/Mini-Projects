import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { groups, mailto } from '../worker/domain/letters';
import { NOW, ORIGIN, harness, seed, seedMedia } from './helpers';

beforeEach(async () => { await seed(); await seedMedia(); });
const GOOGLE = { uid: 'uid-admin', email: 'admin@example.com', provider: 'google.com', googleId: '1000' };
const noon = (d: string) => Date.parse(`${d}T12:00:00Z`) / 1000;
const lesson = (id: number) => env.DB.prepare('SELECT status, due_at, published_at, notified_at FROM lessons WHERE id = ?').bind(id).first<{ status: string; due_at: number | null; published_at: number | null; notified_at: number | null }>();
const everything = async () => JSON.stringify(await env.DB.batch(['courses', 'lessons'].map((t) => env.DB.prepare(`SELECT * FROM ${t} ORDER BY id`))).then((r) => r.map((x) => x.results)));
const admin = async () => { const h = harness(); return { h, c: await h.login(GOOGLE) }; };
/** Хора с право за курс; отнетите са с revoked. */
const buyers = (course: number, emails: string[], revoked = false) => env.DB.batch(emails.flatMap((e) => [
  env.DB.prepare('INSERT OR IGNORE INTO customers (email, created_at) VALUES (?, 1)').bind(e),
  env.DB.prepare(`INSERT INTO entitlements (customer_id, course_id, origin, reason, granted_by, granted_at, revoked_at)
    SELECT id, ?, 'manual', 'проба', 'admin@example.com', 1, ? FROM customers WHERE email = ?`).bind(course, revoked ? 2 : null, e),
]));
const unescape = (s: string) => s.replaceAll('&amp;', '&').replaceAll('&quot;', '"').replaceAll('&#39;', "'");
const mails = (html: string) => [...html.matchAll(/href="(mailto:[^"]*)"/g)].map((m) => new URL(unescape(m[1]!)));

describe('достъп до екрана', () => {
  it('без сесия и като обикновен човек: отказ и нищо не се променя (FR-30)', async () => {
    const h = harness(), ana = await h.login(), before = await everything();
    expect((await h.req('/admin/kursove')).headers.get('Location')).toBe('/vhod?next=%2Fadmin%2Fkursove');
    expect((await h.req('/admin/kursove', {}, ana)).status).toBe(403);
    for (const [path, data] of [['/admin/lessons/13', { status: 'published' }], ['/admin/lessons/11/notified', {}]] as const) {
      expect((await h.form(path, data)).status).toBe(403);
      expect((await h.form(path, data, ana)).status).toBe(403);
    }
    expect(await everything()).toBe(before);
  });
  it('формуляр от чужд сайт се отказва', async () => {
    const { h, c } = await admin();
    expect((await h.form('/admin/lessons/13', { status: 'published' }, c, { Origin: 'https://evil.com', 'Sec-Fetch-Site': 'cross-site' })).status).toBe(403);
    expect((await lesson(13))!.status).toBe('upcoming');
  });
  it('показва и двата курса и скрития, с отделен брой хора', async () => {
    const { h, c } = await admin();
    await buyers(1, ['x1@example.com', 'x2@example.com']); await buyers(2, ['x1@example.com']);
    const html = await (await h.req('/admin/kursove', {}, c)).text();
    expect([...html.matchAll(/Хора с достъп<\/dt><dd>(\d+)/g)].map((m) => m[1])).toEqual(['2', '1', '0']);
    expect(html).toContain('До 15 март'); expect(html).toContain('Скрит');
    expect(html).toMatch(/href="\/admin\/kursove" aria-current="page"/);
    expect(html).not.toContain('x1@example.com'); // адресите се четат само за отворения урок
    expect(html).not.toMatch(/ style=|<script/);
  });
});

describe('дата и състояние (FR-25)', () => {
  it('новата дата се вижда веднага и не пипа другите уроци', async () => {
    const { h, c } = await admin();
    const r = await h.form('/admin/lessons/13', { status: 'upcoming', due: '2027-04-01' }, c);
    expect([r.status, r.headers.get('Location')]).toEqual([303, '/admin/kursove?urok=13&ok=zapazen#urok-13']);
    expect(await lesson(13)).toMatchObject({ status: 'upcoming', due_at: noon('2027-04-01'), published_at: 1 });
    expect(await (await h.req('/kursove/a')).text()).toContain('1 април');
    expect(await lesson(12)).toMatchObject({ status: 'published', due_at: null });
  });
  it.each([
    ['цена', { price_cents: '1' }], ['заглавие', { title: 'Друго' }], ['видео', { video_key: 'b/02/v1.mp4' }],
    ['безплатен', { is_free: '1' }], ['дата на имейла', { notified_at: '1' }], ['празно непознато поле', { nyakakvo: '' }],
  ])('друго поле се отхвърля, дори с вярна дата: %s', async (_n, extra) => {
    const { h, c } = await admin(), before = await everything();
    const r = await h.form('/admin/lessons/13', { status: 'upcoming', due: '2027-04-01', ...extra } as Record<string, string>, c);
    expect(r.status).toBe(422);
    expect(await r.text()).toContain('Оттук се сменят само датата и състоянието');
    expect(await everything()).toBe(before);
  });
  it.each([
    ['без състояние', { due: '2027-04-01' }], ['непознато състояние', { status: 'hidden', due: '2027-04-01' }], ['празна дата', { status: 'upcoming', due: '' }],
    ['несъществуващ ден', { status: 'upcoming', due: '2027-02-30' }], ['друг формат', { status: 'upcoming', due: '1.4.2027' }], ['минала дата', { status: 'upcoming', due: '2027-01-14' }],
    ['излязъл в бъдещето', { status: 'published', published_on: '2027-01-16' }], ['излязъл без дата', { status: 'published', published_on: '' }],
  ])('грешен вход: %s', async (_n, data) => {
    const { h, c } = await admin(), before = await everything();
    const id = 'published_on' in data ? 12 : 13;
    const r = await h.form(`/admin/lessons/${id}`, data as Record<string, string>, c), html = await r.text();
    expect(r.status).toBe(422);
    expect(html).toMatch(new RegExp(`id="er-${id}" role="alert"`)); expect(html.match(/autofocus/g)).toHaveLength(1);
    expect(await everything()).toBe(before);
  });
  it('повторено поле и друг вид заявка се отказват', async () => {
    const { h, c } = await admin(), before = await everything();
    const send = (body: string, type: string) => h.req('/admin/lessons/13', { method: 'POST', body, headers: { Origin: ORIGIN, 'Content-Type': type } }, c);
    expect((await send('status=upcoming&due=2027-04-01&due=2027-05-01', 'application/x-www-form-urlencoded')).status).toBe(422);
    expect((await send('{"status":"published"}', 'application/json')).status).toBe(422);
    expect(await everything()).toBe(before);
  });
  it('липсващ урок е 404', async () => {
    const { h, c } = await admin();
    expect((await h.form('/admin/lessons/999', { status: 'upcoming' }, c)).status).toBe(404);
    expect((await h.form('/admin/lessons/999/notified', {}, c)).status).toBe(404);
  });
  it('датата на излизане се поправя, а същият ден не мести часа', async () => {
    const { h, c } = await admin();
    await env.DB.prepare('UPDATE lessons SET published_at = ? WHERE id = 12').bind(NOW - 86400 + 7).run();
    await h.form('/admin/lessons/12', { status: 'published', published_on: '2027-01-14' }, c);
    expect((await lesson(12))!.published_at).toBe(NOW - 86400 + 7);
    await h.form('/admin/lessons/12', { status: 'published', published_on: '2027-01-10' }, c);
    expect((await lesson(12))!.published_at).toBe(noon('2027-01-10'));
    await h.form('/admin/lessons/12', { status: 'published', published_on: '2027-01-15' }, c);
    expect((await lesson(12))!.published_at).toBeLessThanOrEqual(NOW);
  });
});

describe('публикуване (FR-26)', () => {
  const fresh = () => env.DB.prepare('UPDATE lessons SET published_at = NULL WHERE id = 13').run();
  const publish = { status: 'published', due: '2027-03-15' };
  it('с видео, източник и продължителност урокът излиза и купилият го гледа', async () => {
    await fresh();
    const { h, c } = await admin(), ana = await h.login();
    await buyers(1, ['ana@example.com']);
    const watch = async () => { const r = await h.req('/video/a/treti', { headers: { Range: 'bytes=0-9' } }, ana); await r.arrayBuffer(); return r.status; };
    expect(await watch()).toBe(403);
    expect((await h.form('/admin/lessons/13', publish, c)).headers.get('Location')).toContain('ok=izlyaz');
    expect(await lesson(13)).toMatchObject({ status: 'published', published_at: NOW, due_at: noon('2027-03-15') });
    expect(await watch()).toBe(206);
  });
  it.each([
    ['файлът липсва в хранилището', "video_key = 'a/03/nyama.mp4'", 'видеото му не е качено'], ['няма записано видео', 'video_key = NULL', 'видеото му не е качено'],
    ['няма източник', "sources_json = '[]'", 'няма нито един източник'], ['няма продължителност', 'duration_s = NULL', 'не е записано колко е дълъг'],
    ['продължителност нула', 'duration_s = 0', 'не е записано колко е дълъг'],
  ])('отказ: %s', async (_n, set, reason) => {
    await env.DB.prepare(`UPDATE lessons SET ${set} WHERE id = 13`).run();
    const { h, c } = await admin(), before = await everything();
    const r = await h.form('/admin/lessons/13', publish, c), html = await r.text();
    expect(r.status).toBe(422); expect(html).toContain(reason);
    expect(html.match(/видеото му не е качено|няма нито един източник|не е записано колко/g)).toHaveLength(1);
    expect(await everything()).toBe(before);
  });
  it('урок без обещана дата също може да излезе', async () => {
    await env.DB.prepare('UPDATE lessons SET due_at = NULL, published_at = NULL WHERE id = 13').run();
    const { h, c } = await admin();
    expect((await h.form('/admin/lessons/13', { status: 'published', due: '' }, c)).status).toBe(303);
    expect(await lesson(13)).toMatchObject({ status: 'published', published_at: NOW, due_at: null });
  });
  it('обратно на „Предстоящ“ спира гледането; ново пускане и двойно натискане пазят първата дата', async () => {
    await fresh();
    const { h, c } = await admin(), ana = await h.login();
    await buyers(1, ['ana@example.com']);
    await h.form('/admin/lessons/13', publish, c); await h.form('/admin/lessons/13', publish, c);
    await h.form('/admin/lessons/13', { status: 'upcoming', published_on: '2027-01-15' }, c);
    expect((await h.req('/video/a/treti', {}, ana)).status).toBe(403);
    h.state.now = NOW + 5000;
    await h.form('/admin/lessons/13', publish, c);
    expect(await lesson(13)).toMatchObject({ status: 'published', published_at: NOW });
  });
});

describe('имейл за нов урок (FR-27)', () => {
  const many = Array.from({ length: 26 }, (_, i) => `kupil${i}@example.com`);
  it('адресите са само в скрито копие, по най-много 25, само с активно право за този курс', async () => {
    await buyers(1, many); await buyers(1, ['otnet@example.com'], true); await buyers(2, ['drug@example.com']);
    const { h, c } = await admin();
    const html = await (await h.req('/admin/kursove?urok=12', {}, c)).text(), links = mails(html);
    expect(links.map((u) => u.searchParams.get('bcc')!.split(',').length)).toEqual([25, 1]);
    expect(links.flatMap((u) => u.searchParams.get('bcc')!.split(','))).toEqual(many);
    for (const u of links) {
      expect(u.pathname).toBe(''); expect([...u.searchParams.keys()].sort()).toEqual(['bcc', 'body', 'subject']);
      expect(u.searchParams.get('subject') + u.searchParams.get('body')!).not.toContain('@');
      expect(u.searchParams.get('body')).toContain(`${ORIGIN}/kursove/a/vtori`);
    }
    expect(html).not.toMatch(/otnet@|drug@/);
    const areas = [...html.matchAll(/<textarea[^>]*>([^<]*)<\/textarea>/g)].flatMap((m) => m[1]!.split(', '));
    expect(areas).toEqual(many);
  });
  it('необичаен адрес не добавя други полета към имейла', () => {
    const u = new URL(mailto({ subject: 'a&b', body: 'x\ny', emails: [] }, ['a&cc=z@example.com', 'b+1@example.com']));
    expect([...u.searchParams.keys()]).toEqual(['subject', 'body', 'bcc']);
    expect(u.searchParams.get('bcc')).toBe('a&cc=z@example.com,b+1@example.com');
    expect(u.searchParams.get('body')).toBe('x\r\ny');
    expect([groups([]), groups(many.slice(1)).length]).toEqual([[], 1]);
  });
  it('няма имейл за скрит курс и за курс без хора', async () => {
    const { h, c } = await admin();
    await buyers(3, ['x@example.com']);
    for (const id of [31, 12]) expect(mails(await (await h.req(`/admin/kursove?urok=${id}`, {}, c)).text())).toEqual([]);
  });
  it('„Изпратен“ записва датата веднъж и само за този урок', async () => {
    await buyers(1, ['x@example.com']);
    const { h, c } = await admin();
    expect((await h.form('/admin/lessons/12/notified', {}, c)).headers.get('Location')).toBe('/admin/kursove?urok=12&ok=pisano#urok-12');
    h.state.now = NOW + 90; await h.form('/admin/lessons/12/notified', {}, c);
    expect([(await lesson(12))!.notified_at, (await lesson(11))!.notified_at]).toEqual([NOW, null]);
    const html = await (await h.req('/admin/kursove?urok=12', {}, c)).text();
    expect(html).toContain('Отбелязан като изпратен на 15 януари');
    // Писмото остава достъпно, но сгънато: отбелязаното по грешка не се губи.
    expect(html).toContain('<summary>Покажи имейла пак</summary>'); expect(mails(html)).toHaveLength(1);
    expect(html).not.toContain('/admin/lessons/12/notified');
  });
  it('за предстоящ урок не може да се отбележи изпратен имейл', async () => {
    const { h, c } = await admin();
    expect((await h.form('/admin/lessons/13/notified', {}, c)).status).toBe(409);
    expect((await lesson(13))!.notified_at).toBeNull();
  });
  it('при отлагане имейлът казва стария срок', async () => {
    await buyers(1, ['x@example.com']);
    const { h, c } = await admin();
    const [u] = mails(await (await h.req('/admin/kursove?urok=13', {}, c)).text());
    expect(u!.searchParams.get('body')).toContain('вместо до 15 март'); expect(u!.searchParams.get('bcc')).toBe('x@example.com');
  });
});

describe('два прозореца и полунощ', () => {
  it('стар прозорец не връща излязъл урок на „Предстоящ“', async () => {
    const { h, c } = await admin();
    const old = { status: 'upcoming', due: '2027-04-01', was: 'upcoming' };
    expect((await h.form('/admin/lessons/12', old, c)).status).toBe(422);
    expect((await lesson(12))!.status).toBe('published');
    expect((await h.form('/admin/lessons/13', old, c)).status).toBe(303);
  });
  it('„днес“ е денят в София, а не в UTC', async () => {
    const { h, c } = await admin();
    h.state.now = Date.UTC(2027, 0, 15, 22, 30) / 1000; // в София вече е 16 януари, 00:30
    const cookie = await h.login(GOOGLE);
    expect((await h.form('/admin/lessons/13', { status: 'upcoming', due: '2027-01-15' }, cookie)).status).toBe(422);
    expect((await h.form('/admin/lessons/13', { status: 'upcoming', due: '2027-01-16' }, cookie)).status).toBe(303);
    expect(c).not.toBe(cookie);
  });
  it('резултатът от стар адрес не твърди, че спрян урок се гледа', async () => {
    const { h, c } = await admin();
    const get = async (id: number, ok: string) => (await h.req(`/admin/kursove?urok=${id}&ok=${ok}`, {}, c)).text();
    expect(await get(12, 'izlyaz')).toContain('Урокът излезе'); expect(await get(13, 'izlyaz')).not.toContain('Урокът излезе');
  });
});
