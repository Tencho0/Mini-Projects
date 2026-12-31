import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { nextFromContinue } from '../worker/lib/safe-next';
import { NOW, ORIGIN, count, harness, seed, seedMedia, token } from './helpers';

beforeEach(seed);
const GOOGLE = { uid: 'uid-admin', email: 'admin@example.com', provider: 'google.com', googleId: '1000' };
const idOf = (email: string) => env.DB.prepare('SELECT id FROM customers WHERE email = ?').bind(email).first<number>('id');
const order = (customer: number, code: string, status = 'awaiting_payment') => env.DB.prepare(
  `INSERT INTO orders (code, course_id, customer_id, payer_name, amount_cents, status, terms_version, consents_json, admin_note, created_at, expires_at, paid_at, paid_cents)
   VALUES (?1, 1, ?2, 'Ана Проба', 1990, ?3, 'v', '[]', 'бележка', ?4, ?4 + 1209600, ?4, 1990)`).bind(code, customer, status, NOW).run();
const right = (customer: number, course = 1) => env.DB.prepare(
  "INSERT INTO entitlements (customer_id, course_id, origin, reason, granted_by, granted_at) VALUES (?, ?, 'manual', 'проба', 'admin@example.com', 1)").bind(customer, course).run();
/** Администратор и обикновен човек, и двамата влезли. */
async function two() {
  const h = harness();
  const ana = await h.login({}, true), admin = await h.login(GOOGLE);
  const id = (await idOf('ana@example.com'))!;
  const person = `/admin/potrebiteli/${id}`;
  return { h, ana, admin, id, person };
}
const text = async (r: Response) => ({ status: r.status, html: await r.text() });

describe('профил (FR-12)', () => {
  it('без сесия води към входа и връща обратно', async () => {
    const r = await harness().req('/profil');
    expect([r.status, r.headers.get('Location')]).toEqual([303, '/vhod?next=%2Fprofil']);
  });
  it('показва само собствения имейл и собствените заявки', async () => {
    const h = harness();
    const ana = await h.login(); const boris = await h.login({ uid: 'uid-b', email: 'boris@example.com' });
    await order((await idOf('ana@example.com'))!, '482919'); await order((await idOf('boris@example.com'))!, '317503');
    const a = await text(await h.req('/profil?id=2&email=boris@example.com', {}, ana)), b = await text(await h.req('/profil', {}, boris));
    expect(a.html).toContain('482919'); expect(a.html).not.toMatch(/317503|boris/);
    expect(b.html).toContain('317503'); expect(b.html).not.toMatch(/482919|ana@/);
  });
  it('казва докога трае входът и не се пази в кеша', async () => {
    const h = harness();
    const r = await h.req('/profil', {}, await h.login({}, true));
    expect(r.headers.get('Cache-Control')).toBe('no-store');
    expect(await r.text()).toContain('Оставате влезли до 14 февруари');
    expect(await (await h.req('/profil', {}, await h.login())).text()).toContain('най-късно след 24 часа');
  });
  it('говори само с Firebase, без Google прозорец', async () => {
    const h = harness();
    const csp = (await h.req('/profil', {}, await h.login())).headers.get('Content-Security-Policy')!;
    expect(csp).toContain('https://identitytoolkit.googleapis.com');
    expect(csp).toContain("script-src 'self';"); expect(csp).not.toContain('apis.google.com');
  });
  it('имейлът се показва като текст, а не като HTML', async () => {
    const h = harness();
    const c = await h.login();
    await env.DB.prepare(`UPDATE customers SET email = '"><script>x</script>@example.com'`).run();
    expect((await text(await h.req('/profil', {}, c))).html).not.toContain('<script>x');
  });
});

describe('паролата никога не стига до нашия сървър (NFR-08)', () => {
  it('без скрипт бутоните не работят, а CSP спира изпращането от /vhod', async () => {
    const h = harness();
    for (const path of ['/vhod', '/vhod?rezhim=registratsia', '/akaunt?mode=resetPassword&oobCode=x']) {
      const r = await h.req(path), html = await r.text();
      expect(r.headers.get('Content-Security-Policy')).toContain("form-action 'none'");
      const sends = html.match(/<button[^>]*data-send[^>]*>/g)!;
      expect(sends.length).toBeGreaterThan(0);
      for (const b of sends) expect(b).toContain('disabled');
    }
    const forms = (await text(await h.req('/profil', {}, await h.login()))).html.match(/<form.*?<\/form>/gs)!.filter((f) => f.includes('type="password"'));
    expect(forms).toHaveLength(2);
    for (const f of forms) { expect(f).not.toContain('action='); expect(f).toMatch(/data-send[^>]*disabled/); }
  });
});

describe('екран за вход', () => {
  const visible = (html: string) => /<section data-s="([^"]+)"(?! hidden)/.exec(html)?.[1];
  it.each([
    ['/vhod', 'vhod'], ['/vhod?rezhim=parola', 'parola'], ['/vhod?rezhim=registratsia', 'registratsia'], ['/vhod?rezhim=drugo', 'vhod'],
    ['/akaunt?mode=verifyEmail&oobCode=x', 'potvardi'], ['/akaunt?mode=recoverEmail&oobCode=x', 'potvardi'], ['/akaunt?mode=resetPassword&oobCode=x', 'nova-parola'],
    ['/akaunt', 'nevaliden'], ['/akaunt?mode=drugo&oobCode=x', 'nevaliden'], ['/akaunt?mode=verifyEmail', 'nevaliden'],
  ])('%s отваря „%s“', async (path, start) => {
    const { status, html } = await text(await harness().req(path));
    expect([status, visible(html)]).toEqual([200, start]);
    expect(html.match(/<section data-s="[^"]+"(?! hidden)/g)).toHaveLength(1);
  });
  it('влязъл човек отива напред, освен ако сменя парола', async () => {
    const h = harness(); const c = await h.login();
    expect((await h.req('/vhod?next=/kursove/a', {}, c)).headers.get('Location')).toBe(`${ORIGIN}/kursove/a`);
    expect((await h.req('/vhod?next=//evil.com', {}, c)).headers.get('Location')).toBe(`${ORIGIN}/moite-kursove`);
    expect((await h.req('/vhod?rezhim=parola', {}, c)).status).toBe(200);
  });
  it('линкът от писмото помни курса, но не излиза от сайта', () => {
    const wrap = (n: string, o = ORIGIN) => `${o}/vhod?next=${encodeURIComponent(n)}`;
    expect(nextFromContinue(wrap(`${ORIGIN}/kursove/a`), ORIGIN)).toBe(`${ORIGIN}/kursove/a`);
    for (const bad of [wrap('https://evil.com'), wrap('/\\evil.com'), wrap('/kursove/a', 'https://evil.com'), 'нещо', null]) {
      expect(new URL(nextFromContinue(bad, ORIGIN)).pathname).toBe('/moite-kursove');
      expect(new URL(nextFromContinue(bad, ORIGIN)).origin).toBe(ORIGIN);
    }
  });
  it('„Вход“ и „Регистрирайте се“ се появяват едва когато регистрацията е отворена', async () => {
    const h = harness();
    const shut = [await text(await h.req('/')), await text(await h.req('/vhod'))];
    expect(shut[0]!.html).not.toContain('href="/vhod'); expect(shut[1]!.html).not.toContain('Регистрирайте се');
    const open = { REGISTRATION_OPEN: '1' };
    expect((await text(await h.req('/kursove/a', {}, undefined, open))).html).toContain('/vhod?next=%2Fkursove%2Fa');
    expect((await text(await h.req('/vhod', {}, undefined, open))).html).toContain('Регистрирайте се');
    expect((await h.signIn(await token({ email: 'nepoznat@example.com' }), { vars: open })).status).toBe(204);
  });
  it('влезлият вижда „Профил“, а само администраторът „Администрация“', async () => {
    const { h, ana, admin } = await two();
    const a = (await text(await h.req('/', {}, ana))).html, b = (await text(await h.req('/', {}, admin))).html;
    expect(a).toContain('href="/profil"'); expect(a).not.toContain('href="/admin"'); expect(b).toContain('href="/admin"');
  });
});

describe('гледане след вход', () => {
  it('платеният урок се отваря само с право за точно този курс', async () => {
    await seedMedia();
    const { h, ana, admin, id } = await two();
    const get = async (course: string, c?: string) => { const r = await h.req(`/video/${course}/vtori`, { headers: { Range: 'bytes=0-9' } }, c); await r.arrayBuffer(); return r.status; };
    expect([await get('a'), await get('a', ana), await get('a', admin)]).toEqual([401, 403, 206]);
    await right(id, 1);
    expect([await get('a', ana), await get('b', ana)]).toEqual([206, 403]);
    await env.DB.prepare('UPDATE entitlements SET revoked_at = 1').run();
    expect(await get('a', ana)).toBe(403);
  });
  it('събитията не знаят кой е влязъл', async () => {
    const h = harness(); const c = await h.login();
    const view_id = crypto.randomUUID();
    const r = await h.req('/api/events', { method: 'POST', headers: { Origin: ORIGIN, 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'page_viewed', view_id, course_id: 1, source: null }) }, c);
    expect(r.status).toBe(204);
    const row = await env.DB.prepare('SELECT * FROM events').first();
    expect(Object.keys(row!).sort()).toEqual(['app', 'code', 'course_id', 'created_at', 'id', 'lesson_id', 'name', 'pct', 'source', 'view_id']);
  });
});

describe('страницата на курса за човек с право', () => {
  it('не предлага покупка и отваря готовите уроци, но само в неговия курс', async () => {
    await env.DB.prepare('UPDATE courses SET sales_open = 1').run();
    const { h, ana, id } = await two();
    const get = async (course: string) => (await text(await h.req(`/kursove/${course}`, {}, ana))).html;
    expect(await get('a')).toContain('/kursove/a/zayavka');
    await right(id, 1);
    const mine = await get('a'), other = await get('b');
    expect(mine).not.toContain('/zayavka'); expect(mine).toContain('href="/kursove/a/vtori"'); expect(mine).not.toContain('href="/kursove/a/treti"');
    expect(other).toContain('/kursove/b/zayavka'); expect(other).not.toContain('href="/kursove/b/vtori"');
  });
});

describe('администрация: хора', () => {
  it('всеки маршрут отказва без администраторска сесия (FR-30)', async () => {
    const { h, ana, person } = await two();
    for (const path of ['/admin', '/admin/potrebiteli', person, '/admin/nyama-takova']) {
      expect((await h.req(path)).headers.get('Location'), path).toMatch(/^\/vhod\?next=%2Fadmin/);
      expect((await h.req(path, {}, ana)).status, path).toBe(403);
    }
    for (const what of ['izhod', 'imeil', 'iztrii']) {
      const data = { email: 'new@example.com', checked: '1', firebase: '1', rights: '1' };
      expect((await h.form(`${person}/${what}`, data)).status, what).toBe(403);
      expect((await h.form(`${person}/${what}`, data, ana)).status, what).toBe(403);
    }
    expect(await count('customers')).toBe(2);
    expect((await h.req('/profil', {}, ana)).status).toBe(200);
  });
  it('търси по имейл и по код, а специалните знаци не са шаблон', async () => {
    const { h, admin, id } = await two();
    await order(id, '482919');
    const find = async (q: string) => { const { html } = await text(await h.req(`/admin/potrebiteli?q=${encodeURIComponent(q)}`, {}, admin)); return ['ana@example.com', 'admin@example.com'].filter((e) => html.includes(`>${e}<`)); };
    expect(await find('ANA')).toEqual(['ana@example.com']);
    expect(await find('482 919')).toEqual(['ana@example.com']);
    expect(await find('')).toEqual(['ana@example.com', 'admin@example.com']);
    expect(await find('%')).toEqual([]); expect(await find('a_a')).toEqual([]);
  });
  it('прекратява входовете на човека, но не и чуждите', async () => {
    const { h, ana, admin, person } = await two();
    expect((await h.form(`${person}/izhod`, {}, admin)).status).toBe(303);
    expect([(await h.req('/profil', {}, ana)).status, (await h.req('/profil', {}, admin)).status]).toEqual([303, 200]);
  });

  it('загубена поща: новият адрес получава стария профил, а старият достъп спира', async () => {
    const { h, ana, admin, id, person } = await two();
    await right(id); await order(id, '482919');
    expect((await h.form(`${person}/imeil`, { email: 'New@Example.com ', checked: '1' }, admin)).status).toBe(303);
    expect((await h.req('/profil', {}, ana)).status).toBe(303);
    const now = await h.login({ uid: 'uid-nov', email: 'new@example.com' });
    expect((await text(await h.req('/profil', {}, now))).html).toContain('482919');
    expect(await idOf('new@example.com')).toBe(id);
    // Старият Firebase акаунт вече е обикновен нов човек, без права.
    await h.login();
    expect(await idOf('ana@example.com')).not.toBe(id);
    expect(await env.DB.prepare('SELECT COUNT(*) n FROM entitlements WHERE customer_id <> ?').bind(id).first('n')).toBe(0);
  });
  it('отказан формуляр остава отворен с написаното, а останалите са затворени', async () => {
    const { h, admin, person } = await two();
    const { html } = await text(await h.form(`${person}/iztrii`, { email: 'greshen@example.com', firebase: '1' }, admin));
    expect(html).toContain('value="greshen@example.com"'); expect(html.match(/<details open/g)).toHaveLength(1);
    expect(html).toMatch(/role="alert" tabindex="-1" autofocus/);
  });
  it('изтрит само във Firebase и регистриран пак: сегашният имейл маха старата връзка, а профилът остава', async () => {
    const { h, ana, admin, id, person } = await two();
    await right(id);
    const again = { uid: 'uid-vtori', email: 'ana@example.com' };
    await expect(h.login(again)).rejects.toThrow('409');
    expect((await h.form(`${person}/imeil`, { email: 'ana@example.com', checked: '1' }, admin)).headers.get('Location')).toContain('ok=vrazka');
    expect((await h.req('/profil', {}, ana)).status).toBe(303);
    // Втори път няма какво да се маха.
    expect((await h.form(`${person}/imeil`, { email: 'ana@example.com', checked: '1' }, admin)).status).toBe(422);
    await h.login(again);
    expect(await idOf('ana@example.com')).toBe(id);
    await expect(h.login()).rejects.toThrow('409'); // старият вход вече не е на този профил
  });
  it.each([
    ['без проверка', { email: 'new@example.com' }, 422], ['грешен адрес', { email: 'new', checked: '1' }, 422],
    ['зает адрес', { email: 'admin@example.com', checked: '1' }, 409],
  ])('смяна на имейл, %s: отказ и нищо не се променя', async (_n, data, status) => {
    const { h, ana, admin, person } = await two();
    expect((await h.form(`${person}/imeil`, data as Record<string, string>, admin)).status).toBe(status);
    expect((await h.req('/profil', {}, ana)).status).toBe(200);
    expect(await env.DB.prepare("SELECT firebase_uid FROM customers WHERE email = 'ana@example.com'").first('firebase_uid')).toBe('uid-ana');
  });

  it('изтриване: личните данни ги няма, счетоводното остава (FR-32)', async () => {
    const { h, ana, admin, id, person } = await two();
    await order(id, '482919', 'paid'); await order(id, '604280'); await right(id);
    await env.DB.batch([
      env.DB.prepare('INSERT INTO progress VALUES (?, 11, 5, 5, 1)').bind(id),
      env.DB.prepare("INSERT INTO withdrawals (order_code, name, email, created_at) VALUES ('482919', 'Ана', 'drug@example.com', 1), ('000000', 'Ана', 'Ana@example.com', 1), ('111111', 'Борис', 'boris@example.com', 1)"),
    ]);
    const data = { email: 'ana@example.com', firebase: '1', rights: '1' };
    for (const [bad, status] of [[{ ...data, email: 'boris@example.com' }, 422], [{ ...data, firebase: '' }, 422], [{ ...data, rights: '' }, 409]] as const) {
      expect((await h.form(`${person}/iztrii`, bad, admin)).status).toBe(status);
    }
    expect(await idOf('ana@example.com')).toBe(id);
    expect((await h.form(`${person}/iztrii`, data, admin)).headers.get('Location')).toBe('/admin/potrebiteli?ok=iztrit');
    expect((await h.req('/profil', {}, ana)).status).toBe(303);
    expect([await idOf('ana@example.com'), await count('entitlements'), await count('progress')]).toEqual([null, 0, 0]);
    const { results } = await env.DB.prepare('SELECT code, status, customer_id, payer_name, admin_note, amount_cents FROM orders ORDER BY code').all();
    expect(results).toEqual([
      { code: '482919', status: 'paid', customer_id: null, payer_name: null, admin_note: null, amount_cents: 1990 },
      { code: '604280', status: 'cancelled', customer_id: null, payer_name: null, admin_note: null, amount_cents: 1990 },
    ]);
    const w = await env.DB.prepare('SELECT name, email FROM withdrawals ORDER BY id').all();
    expect(w.results).toEqual([{ name: null, email: null }, { name: null, email: null }, { name: 'Борис', email: 'boris@example.com' }]);
  });
  it('липсващ човек е 404', async () => {
    const { h, admin } = await two();
    expect((await h.req('/admin/potrebiteli/999999', {}, admin)).status).toBe(404);
    expect((await h.form('/admin/potrebiteli/999999/iztrii', { email: 'x@example.com' }, admin)).status).toBe(404);
    expect((await h.form('/admin/potrebiteli/999999/imeil', { email: 'x@example.com', checked: '1' }, admin)).status).toBe(404);
  });
});
