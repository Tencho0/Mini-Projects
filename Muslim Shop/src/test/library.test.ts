import { env } from 'cloudflare:test';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { lessonState } from '../worker/domain/library';
import { clock, leftText } from '../worker/ui/library';
import { NOW, ORIGIN, count, harness, seed, seedMedia } from './helpers';

const DAY = 86400;
beforeAll(async () => { await seedMedia(); await env.MEDIA.put('a/knizhka.pdf', '%PDF-проба'); });
beforeEach(seed);

const idOf = (email: string) => env.DB.prepare('SELECT id FROM customers WHERE email = ?').bind(email).first<number>('id');
const grant = (customer: number, course = 1) => env.DB.prepare(
  "INSERT INTO entitlements (customer_id, course_id, origin, reason, granted_by, granted_at) VALUES (?, ?, 'manual', 'проба', 'admin@example.com', 1)").bind(customer, course).run();
const revoke = () => env.DB.prepare('UPDATE entitlements SET revoked_at = 2').run();
const booklet = () => env.DB.prepare("UPDATE courses SET booklet_key = 'a/knizhka.pdf' WHERE id = 1").run();
const row = (lesson: number) => env.DB.prepare('SELECT position_s, furthest_s, updated_at FROM progress WHERE lesson_id = ?').bind(lesson).first();

async function ana(...courses: number[]) {
  const h = harness(), cookie = await h.login(), id = (await idOf('ana@example.com'))!;
  for (const c of courses) await grant(id, c);
  const html = async (path: string) => { const r = await h.req(path, {}, cookie); return { status: r.status, html: await r.text() }; };
  const status = async (path: string) => { const r = await h.req(path, {}, cookie); await r.arrayBuffer(); return r.status; };
  const save = async (path: string, body: unknown = { position_s: 252 }, headers: Record<string, string> = {}, who: string | undefined = cookie) =>
    (await h.req(`/api/progress/${path}`, { method: 'PUT', body: typeof body === 'string' ? body : JSON.stringify(body), headers: { 'Content-Type': 'application/json', Origin: ORIGIN, ...headers } }, who)).status;
  return { h, cookie, id, html, status, save };
}

describe('право само за един курс (FR-20, FR-21)', () => {
  it('правото за А не отваря видео, книжка и прогрес в Б', async () => {
    await env.DB.prepare("UPDATE courses SET booklet_key = 'a/knizhka.pdf'").run();
    const a = await ana(1);
    expect([await a.status('/video/a/vtori'), await a.status('/knizhka/a'), await a.save('a/vtori')]).toEqual([200, 200, 204]);
    expect([await a.status('/video/b/vtori'), await a.status('/knizhka/b'), await a.save('b/vtori')]).toEqual([403, 403, 403]);
    expect(await count('progress')).toBe(1);
    const { html } = await a.html('/moite-kursove');
    expect(html).toContain('/kursove/a/vtori'); expect(html).not.toContain('Курс Б');
  });
  it('отнетото право спира всичко още при следващата заявка', async () => {
    await booklet();
    const a = await ana(1);
    await a.save('a/vtori');
    await revoke();
    expect([await a.status('/video/a/vtori'), await a.status('/knizhka/a'), await a.save('a/vtori', { position_s: 300 }), await a.status('/kursove/a/vtori')]).toEqual([403, 403, 403, 403]);
    expect(await row(12)).toMatchObject({ position_s: 252 });
    expect((await a.html('/moite-kursove')).html).toContain('Още нямате курсове');
    expect((await a.html('/profil')).html).not.toContain('Продължете');
  });
  it('предстоящ урок не се гледа и няма прогрес, дори с право', async () => {
    const a = await ana(1);
    expect([await a.status('/video/a/treti'), await a.save('a/treti')]).toEqual([403, 403]);
    const { status, html } = await a.html('/kursove/a/treti');
    expect(status).toBe(200); expect(html).not.toContain('<video'); expect(html).toContain('Излиза до 15 март');
  });
  it('безплатният урок без право се гледа, но прогрес не се пази', async () => {
    const a = await ana();
    expect([await a.status('/video/a/parvi'), await a.save('a/parvi')]).toEqual([200, 403]);
    expect((await a.html('/kursove/a/parvi')).html).not.toContain('data-save');
    expect(await count('progress')).toBe(0);
  });
  it('скрит курс не се отваря и с право', async () => {
    const a = await ana(3);
    expect([await a.status('/video/c/taen'), await a.status('/knizhka/c'), await a.save('c/taen')]).toEqual([404, 404, 403]);
    expect((await a.html('/moite-kursove')).html).toContain('Още нямате курсове');
  });
});

describe('книжка', () => {
  it('без вход води към входа, а файлът има безопасно име и не се кешира', async () => {
    await booklet();
    const a = await ana(1);
    const anon = await a.h.req('/knizhka/a');
    expect([anon.status, anon.headers.get('Location')]).toEqual([303, '/vhod?next=%2Fknizhka%2Fa']);
    const r = await a.h.req('/knizhka/a', {}, a.cookie);
    expect(await r.text()).toBe('%PDF-проба');
    expect(['Content-Type', 'Cache-Control', 'Content-Disposition'].map((k) => r.headers.get(k)))
      .toEqual(['application/pdf', 'private, no-store', 'attachment; filename="knizhka-a.pdf"']);
  });
  it('404 докато я няма, и когато файлът липсва в R2', async () => {
    const a = await ana(1);
    expect(await a.status('/knizhka/a')).toBe(404);
    expect((await a.html('/moite-kursove')).html).toContain('Книжката е предстояща');
    await env.DB.prepare("UPDATE courses SET booklet_key = 'nyama.pdf'").run();
    expect(await a.status('/knizhka/a')).toBe(404);
    expect(await a.status('/knizhka/nyama')).toBe(404);
  });
  it('R2 се пита само при право, най-много 2 пъти', async () => {
    await booklet();
    const a = await ana(1);
    let ops = 0;
    const MEDIA = new Proxy(env.MEDIA, { get: (t, k) => (...x: unknown[]) => { ops++; return (t as any)[k](...x); } });
    await (await a.h.req('/knizhka/a', {}, a.cookie, { MEDIA })).arrayBuffer();
    expect(ops).toBeGreaterThan(0); expect(ops).toBeLessThanOrEqual(2);
    await revoke(); ops = 0;
    await (await a.h.req('/knizhka/a', {}, a.cookie, { MEDIA })).arrayBuffer();
    expect(ops).toBe(0);
  });
});

describe('прогрес (FR-22)', () => {
  it('пази мястото, а най-далечното не намалява', async () => {
    const a = await ana(1);
    expect([await a.save('a/vtori', { position_s: 252 }), await a.save('a/vtori', { position_s: 100 })]).toEqual([204, 204]);
    expect(await row(12)).toEqual({ position_s: 100, furthest_s: 252, updated_at: NOW });
  });
  it('над края се свива до дължината, а същото място не се записва пак', async () => {
    const a = await ana(1);
    await a.save('a/vtori', { position_s: 999999 });
    expect(await row(12)).toMatchObject({ position_s: 600, furthest_s: 600 });
    a.h.state.now += 60;
    expect(await a.save('a/vtori', { position_s: 600 })).toBe(204);
    expect(await row(12)).toMatchObject({ updated_at: NOW });
  });
  it.each([[{ position_s: -1 }], [{ position_s: 1.5 }], [{ position_s: '5' }], [{ position_s: null }], [{}], [[]], ['null'], ['не е json'], ['{"position_s":1e999}']])('400 за %j', async (body) => {
    const a = await ana(1);
    expect(await a.save('a/vtori', body)).toBe(400);
    expect(await count('progress')).toBe(0);
  });
  it('чужд сайт, грешен тип, без вход и непознат урок', async () => {
    const a = await ana(1);
    expect([
      await a.save('a/vtori', undefined, { Origin: 'https://evil.com' }), await a.save('a/vtori', undefined, { 'Content-Type': 'text/plain' }),
      await a.save('a/vtori', undefined, {}, ''), await a.save('a/nyama'),
    ]).toEqual([400, 400, 401, 403]);
    expect(await count('progress')).toBe(0);
  });
  it('всеки вижда само своя прогрес', async () => {
    const a = await ana(1);
    const boris = await a.h.login({ uid: 'uid-b', email: 'boris@example.com' });
    await grant((await idOf('boris@example.com'))!);
    await a.save('a/vtori', { position_s: 252 });
    const his = await (await a.h.req('/kursove/a/vtori', {}, boris)).text();
    expect(his).toContain('data-save'); expect(his).not.toMatch(/data-start|04:12/);
    expect(await (await a.h.req('/moite-kursove', {}, boris)).text()).not.toContain('04:12');
    await a.save('a/vtori', { position_s: 30 }, {}, boris);
    expect((await a.html('/kursove/a/vtori')).html).toContain('data-start="252"');
  });
  it('администратор без право преглежда, но не трупа прогрес', async () => {
    const a = await ana();
    const admin = await a.h.login({ uid: 'uid-admin', email: 'admin@example.com', provider: 'google.com', googleId: '1000' });
    const html = await (await a.h.req('/kursove/a/vtori', {}, admin)).text();
    expect(html).toContain('<video'); expect(html).not.toContain('data-save');
    expect(await a.save('a/vtori', undefined, {}, admin)).toBe(403);
    await grant((await idOf('admin@example.com'))!);
    expect([await a.save('a/vtori', undefined, {}, admin), await a.save('a/treti', undefined, {}, admin)]).toEqual([204, 403]);
  });
});

describe('състояния на урок', () => {
  const lesson = { published: true, publishedAt: NOW - 14 * DAY, durationS: 600 } as Parameters<typeof lessonState>[0];
  const p = (positionS: number, furthestS = positionS) => ({ positionS, furthestS, updatedAt: 1 });
  it.each([
    ['точно 14 дни е нов', {}, undefined, 'new'], ['секунда по-късно не е', { publishedAt: NOW - 14 * DAY - 1 }, undefined, 'ready'],
    ['отварян не е нов', { publishedAt: NOW }, p(0), 'ready'], ['започнат', {}, p(1), 'started'],
    ['малко под 90%', {}, p(539), 'started'], ['90% е изгледан', {}, p(540), 'watched'], ['изгледан и върнат назад', {}, p(5, 560), 'watched'],
    ['предстоящ', { published: false }, p(600), 'upcoming'],
  ] as const)('%s', (_n, over, progress, expected) => expect(lessonState({ ...lesson, ...over }, progress, NOW)).toBe(expected));
  it('времето е четимо', () => {
    expect([clock(252), clock(5), clock(3725)]).toEqual(['04:12', '00:05', '62:05']);
    expect([leftText(348), leftText(60), leftText(61), leftText(120)]).toEqual(['Остават 5 минути и 48 секунди', 'Остава 1 минута', 'Остават 1 минута и 1 секунда', 'Остават 2 минути']);
  });
});

describe('страници', () => {
  it('без вход „Моите курсове“ води към входа и обратно', async () => {
    const r = await harness().req('/moite-kursove');
    expect([r.status, r.headers.get('Location')]).toEqual([303, '/vhod?next=%2Fmoite-kursove']);
  });
  it('два курса: и двата се виждат, всеки със своя прогрес (FR-13)', async () => {
    const a = await ana(1, 2);
    await a.save('b/vtori', { position_s: 90 }); await a.save('a/parvi', { position_s: 600 });
    const { html } = await a.html('/moite-kursove');
    expect(html).toContain('<h1>Продължете с'); expect(html).toContain('Втори на Б');
    expect(html).toContain('Гледали сте 1 от 2 готови урока. Следващият излиза до 15 март.');
    expect(html).toContain('Гледали сте 0 от 1 готов урок.');
    expect(html.indexOf('<h2>Курс Б')).toBeLessThan(html.indexOf('<h2>Курс А'));
    expect(html).not.toMatch(/ style="|—/);
  });
  it('„Нов“ изчезва, след като урокът е пускан', async () => {
    await env.DB.prepare('UPDATE lessons SET published_at = ? WHERE id = 12').bind(NOW - DAY).run();
    const a = await ana(1);
    expect((await a.html('/moite-kursove')).html).toContain('>Нов<');
    await a.save('a/vtori', { position_s: 0 });
    expect((await a.html('/moite-kursove')).html).not.toContain('>Нов<');
  });
  it('започнат урок продължава, изгледан започва отначало', async () => {
    const a = await ana(1);
    await a.save('a/vtori');
    const mid = (await a.html('/kursove/a/vtori')).html;
    expect(mid).toContain('data-start="252"'); expect(mid).toContain('Продължи от 04:12'); expect(mid).toContain('Урок 2 от 3');
    expect(mid).toContain('Предишен урок: Първи'); expect(mid).toContain('Излиза до 15 март. Ще получите имейл.');
    expect((await a.html('/profil')).html).toMatch(/Продължете с.*Продължи от 04:12/s);
    await a.save('a/vtori', { position_s: 560 }); await a.save('a/vtori', { position_s: 300 });
    // Веднъж догледан остава „Гледан“, но и при второ гледане помни мястото.
    expect((await a.html('/kursove/a/vtori')).html).toContain('data-start="300"');
    await a.save('a/vtori', { position_s: 560 });
    const done = (await a.html('/kursove/a/vtori')).html;
    expect(done).not.toContain('data-start'); expect(done).toContain('Гледай пак');
  });
  it('отдавна изоставен урок не измества следващия', async () => {
    const a = await ana(1);
    await env.DB.prepare("UPDATE lessons SET status = 'published', published_at = 1 WHERE id = 13").run();
    await a.save('a/parvi', { position_s: 20 });
    await env.DB.prepare('UPDATE progress SET updated_at = 1').run();
    await a.save('a/vtori', { position_s: 600 });
    expect((await a.html('/moite-kursove')).html).toMatch(/<h1>Следва\s*Трети/);
    await a.save('a/treti', { position_s: 600 });
    expect((await a.html('/moite-kursove')).html).toContain('Продължете с');
  });
  it('само безплатният е готов: пише кога излиза първият платен', async () => {
    await env.DB.prepare("UPDATE lessons SET status = 'upcoming', due_at = ? WHERE id = 12").bind(Date.UTC(2027, 1, 20, 12) / 1000).run();
    expect((await (await ana(1)).html('/moite-kursove')).html).toContain('Първият урок за вас излиза до 20 февруари');
  });
  it('срок през друга година не завършва с две точки', async () => {
    await env.DB.prepare('UPDATE lessons SET due_at = ? WHERE id = 13').bind(Date.UTC(2028, 2, 15, 12) / 1000).run();
    const a = await ana(1);
    for (const path of ['/moite-kursove', '/profil', '/kursove/a/vtori']) {
      const { html } = await a.html(path);
      expect(html, path).toContain('15 март 2028\u00a0г.'); expect(html, path).not.toContain('г..');
    }
  });
  it('всичко готово е гледано', async () => {
    const a = await ana(1);
    await a.save('a/parvi', { position_s: 600 }); await a.save('a/vtori', { position_s: 600 });
    expect((await a.html('/moite-kursove')).html).toContain('Гледали сте всички готови уроци');
    expect((await a.html('/profil')).html).toContain('Към моите курсове');
  });
  it('без курс: чакаща заявка, а иначе безплатният урок', async () => {
    const a = await ana();
    expect((await a.html('/moite-kursove')).html).toMatch(/Още нямате курсове.*href="\/kursove\/a\/parvi"/s);
    expect((await a.html('/profil')).html).toContain('Започнете с една история');
    await env.DB.prepare(`INSERT INTO orders (code, course_id, customer_id, amount_cents, terms_version, consents_json, created_at, expires_at)
      VALUES ('482919', 1, ?1, 1990, 'v', '[]', ?2, ?2 + 1209600)`).bind(a.id, NOW).run();
    expect((await a.html('/moite-kursove')).html).toMatch(/Чакаме плащането ви.*482919/s);
  });
  it('менюто: човек и администратор', async () => {
    const a = await ana();
    const nav = (html: string) => [...html.slice(html.indexOf('<nav class="m"'), html.indexOf('</nav>')).matchAll(/>([^<>]+)<\/a>/g)].map((m) => m[1]);
    expect(nav((await a.html('/moite-kursove')).html)).toEqual(['Курсове', 'Моите курсове', 'Профил']);
    const admin = await a.h.login({ uid: 'uid-admin', email: 'admin@example.com', provider: 'google.com', googleId: '1000' });
    expect(nav(await (await a.h.req('/moite-kursove', {}, admin)).text())).toEqual(['Моите курсове', 'Профил', 'Администрация']);
  });
  it('безплатният урок за посетител е както преди', async () => {
    const html = await (await harness().req('/kursove/a/parvi')).text();
    expect(html).toContain('без регистрация'); expect(html).toContain('id="cnt"'); expect(html).toContain('data-view=');
    expect(html).not.toMatch(/data-save|data-start|<progress|Предишен урок/);
  });
});
