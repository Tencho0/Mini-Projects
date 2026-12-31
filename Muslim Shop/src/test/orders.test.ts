import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { CONSENTS, ORDER_TTL_S, TERMS_VERSION, createOrder, recordWithdrawal } from '../worker/domain/orders';
import { isCode } from '../worker/domain/order-code';
import { NOW, ORIGIN, count, harness, seed } from './helpers';

beforeEach(async () => { await seed(); await env.DB.prepare('UPDATE courses SET sales_open = 1').run(); });
const FORM = '/kursove/a/zayavka', GOOD = { ime: 'Ана Проба', usl: '1', god: '1' };
const row = <T = Record<string, unknown>>(sql: string, ...v: unknown[]) => env.DB.prepare(sql).bind(...v).first<T>();
const run = (sql: string, ...v: unknown[]) => env.DB.prepare(sql).bind(...v).run();
const text = async (r: Response) => ({ status: r.status, to: r.headers.get('Location'), html: await r.text() });
const right = (customer: number, orderId: number | null = null, course = 1) => run(
  "INSERT INTO entitlements (customer_id, course_id, origin, order_id, reason, granted_by, granted_at) VALUES (?, ?, 'manual', ?, 'проба', 'x', 1)", customer, course, orderId);
const customer = async (email: string) => (await row<{ id: number }>('SELECT id FROM customers WHERE email = ?', email))!.id;

async function ana() {
  const h = harness(), cookie = await h.login(), id = await customer('ana@example.com');
  const get = async (path: string, c = cookie) => text(await h.req(path, {}, c));
  const post = async (data: Record<string, string> = GOOD, path = FORM) => text(await h.form(path, data, cookie));
  const order = async () => { const r = await post(); expect(r.status).toBe(303); return r.to!.split('/').pop()!; };
  return { h, cookie, id, get, post, order };
}

describe('формуляр (FR-14, FR-18)', () => {
  it('без вход води към входа и помни курса, и при изпращане', async () => {
    const h = harness();
    for (const r of [await h.req(FORM), await h.form(FORM, GOOD)]) expect([r.status, r.headers.get('Location')]).toEqual([303, '/vhod?next=%2Fkursove%2Fa%2Fzayavka']);
    expect(await count('orders')).toBe(0);
  });
  it('показва цената и имейла, никоя отметка не е избрана', async () => {
    const { status, html } = await (await ana()).get(FORM);
    expect(status).toBe(200);
    expect(html).toContain('Общо 19,90\u00a0€'); expect(html).toContain('ana@example.com');
    expect(html.match(/type="checkbox"/g)).toHaveLength(2); expect(html).not.toMatch(/<input[^>]* checked/);
    expect(html).toContain('Поръчка със задължение за плащане'); expect(html).toContain('Последният излиза до 15 март');
  });
  it.each([['ime', { ime: '  ' }], ['ime', { ime: 'а'.repeat(101) }], ['usl', { usl: '' }], ['god', { god: '' }]])(
    'сгрешено поле %s: посочва се, останалото се пази, заявка няма', async (field, bad) => {
      const { status, html } = await (await ana()).post({ ...GOOD, ...bad } as Record<string, string>);
      expect(status).toBe(422); expect(await count('orders')).toBe(0);
      expect(html.match(/aria-invalid="true"/g)).toHaveLength(1);
      const input = html.match(new RegExp(`<input[^>]*id="${field}"[^>]*>`))![0];
      expect(input).toContain('aria-invalid="true"'); expect(input).toContain('autofocus'); expect(input).toContain(`${field}-e`);
      expect(html).toMatch(new RegExp(`<span class="er" id="${field}-e">`));
      if (field !== 'ime') expect(html).toContain('value="Ана Проба"');
      expect(html.match(/<input[^>]* checked/g)).toHaveLength(field === 'ime' ? 2 : 1);
    });
  it('името се показва като текст', async () => {
    expect((await (await ana()).post({ ime: '"><script>x</script>' })).html).not.toContain('<script>x');
  });
  it('записва сегашната цена, съгласията с точния текст и срок 14 дни; цената от формуляра не важи', async () => {
    const a = await ana();
    await run('UPDATE courses SET price_cents = 2490 WHERE id = 1');
    const r = await a.post({ ...GOOD, ime: '  Ана \n Проба ', amount_cents: '1', price: '1' });
    const o = (await row('SELECT * FROM orders'))!;
    expect(r.to).toBe(`/zayavka/${o.code}`); expect(isCode(String(o.code))).toBe(true);
    expect(o).toMatchObject({ customer_id: a.id, course_id: 1, amount_cents: 2490, payer_name: 'Ана Проба', status: 'awaiting_payment', terms_version: TERMS_VERSION, created_at: NOW, expires_at: NOW + 14 * 86400, is_test: 0 });
    const kept = JSON.parse(String(o.consents_json)) as { key: string; text: string }[];
    expect(kept.map((x) => x.key)).toEqual(['terms', 'adult']);
    // Пази се точно това, което пише до отметките.
    const labels = [...(await a.get('/kursove/b/zayavka')).html.matchAll(/<label for="(?:usl|god)">(.*?)<\/label>/gs)].map((m) => m[1]!.replace(/<[^>]+>/g, ''));
    expect(kept.map((x) => x.text)).toEqual(labels); expect(labels).toEqual(CONSENTS.map((c) => c.text));
    await run('UPDATE courses SET price_cents = 9900');
    expect((await a.get(r.to!)).html).toContain('Преведете 24,90\u00a0€');
  });
  it('чакаща заявка: води към нея, и при спряна продажба', async () => {
    const a = await ana(), code = await a.order();
    await run('UPDATE courses SET sales_open = 0');
    for (const r of [await a.get(FORM), await a.post(), await a.post({})]) expect([r.status, r.to]).toEqual([303, `/zayavka/${code}`]);
    expect(await count('orders')).toBe(1);
  });
  it('няколко изпращания едновременно: една заявка', async () => {
    const a = await ana();
    const all = await Promise.all(Array.from({ length: 6 }, () => a.post()));
    expect(new Set(all.map((r) => r.to)).size).toBe(1); expect(await count('orders')).toBe(1);
  });
  it('спряна продажба и вече отворен курс: 409 и нищо не се записва', async () => {
    const a = await ana();
    await run('UPDATE courses SET sales_open = 0 WHERE id = 1'); await right(a.id, null, 2);
    for (const r of [await a.get(FORM), await a.post()]) { expect(r.status).toBe(409); expect(r.html).toContain('Поръчките не са отворени'); }
    for (const r of [await a.get('/kursove/b/zayavka'), await a.post(GOOD, '/kursove/b/zayavka')]) { expect(r.status).toBe(409); expect(r.html).toContain('Вече имате този курс'); }
    expect(await count('orders')).toBe(0);
  });
  it('и самият запис отказва, ако продажбата спре или правото дойде след проверката', async () => {
    const a = await ana(), o = { customerId: a.id, courseId: 1, payer: 'Ана' };
    await run('UPDATE courses SET sales_open = 0'); expect(await createOrder(env.DB, o, NOW)).toBeNull();
    await run('UPDATE courses SET sales_open = 1'); await right(a.id); expect(await createOrder(env.DB, o, NOW)).toBeNull();
    expect(await createOrder(env.DB, { ...o, courseId: 3 }, NOW)).toBeNull(); // скрит курс
    expect(await count('orders')).toBe(0);
  });
  it.each([{ IBAN: '' }, { PAYEE_NAME: ' ' }, { IBAN: undefined }])('без данни за превода заявка не се приема, а старата не показва празни полета: %o', async (vars) => {
    const a = await ana(), code = await a.order(), old = console.error; console.error = () => {};
    try {
      const go = async (path: string, init: RequestInit = {}) => text(await a.h.req(path, init, a.cookie, vars as { IBAN: string }));
      const body = () => ({ method: 'POST', body: new URLSearchParams(GOOD), headers: { Origin: ORIGIN } });
      for (const r of [await go('/kursove/b/zayavka'), await go('/kursove/b/zayavka', body())]) { expect(r.status).toBe(409); expect(r.html).toContain('В момента не приемаме заявки'); }
      expect(await count('orders')).toBe(1);
      const page = await go(`/zayavka/${code}`);
      expect(page.html).toContain('още не превеждайте'); expect(page.html).not.toContain('Основание');
    } finally { console.error = old; }
  });
  it('BIC се показва само когато е зададен', async () => {
    const a = await ana(), code = await a.order();
    const see = async (BIC: string) => (await text(await a.h.req(`/zayavka/${code}`, {}, a.cookie, { BIC }))).html;
    expect(await see('TESTBGSF')).toContain('id="bic">TESTBGSF'); expect(await see('')).not.toContain('BIC');
  });
  it('Revolut се показва само с правилен профил, с кода и сумата до него', async () => {
    const a = await ana(), code = await a.order();
    const see = async (path: string, tag?: string) => (await text(await a.h.req(path, {}, a.cookie, { REVOLUT_TAG: tag } as { REVOLUT_TAG: string }))).html;
    const on = await see(`/zayavka/${code}`, '@Proba1');
    expect(on).toContain('href="https://revolut.me/proba1"'); expect(on).toContain(`само кода <b>${code}</b>`); expect(on).toContain('Основание');
    expect(on).toContain('class="qr"'); expect(on).toContain('>@proba1</b>');
    for (const bad of [undefined, '', 'про ба', 'a/../b', 'x"y']) expect(await see(`/zayavka/${code}`, bad)).not.toContain('evolut');
    for (const p of ['/kursove/a', '/usloviya', '/pomosht']) { expect(await see(p, 'proba1')).toContain('Revolut'); expect(await see(p)).not.toContain('evolut'); }
  });
  it('скрит и непознат курс: 404', async () => {
    const a = await ana();
    for (const k of ['c', 'nyama']) { expect((await a.get(`/kursove/${k}/zayavka`)).status).toBe(404); expect((await a.post(GOOD, `/kursove/${k}/zayavka`)).status).toBe(404); }
    expect(await count('orders')).toBe(0);
  });
  it('формуляр от чужд сайт се отказва', async () => {
    const a = await ana();
    expect((await a.h.form(FORM, GOOD, a.cookie, { Origin: 'https://evil.com', 'Sec-Fetch-Site': 'cross-site' })).status).toBe(403);
    expect(await count('orders')).toBe(0);
  });
  it('зает код: опитва с друг (FR-15)', async () => {
    const a = await ana(); await a.h.login({ uid: 'uid-b', email: 'boris@example.com' });
    const codes = ['482919', '482919', '317503'], next = () => codes.shift()!;
    expect(await createOrder(env.DB, { customerId: a.id, courseId: 1, payer: 'Ана' }, NOW, next)).toBe('482919');
    expect(await createOrder(env.DB, { customerId: await customer('boris@example.com'), courseId: 1, payer: 'Борис' }, NOW, next)).toBe('317503');
  });
});

describe('моята заявка (FR-16, FR-17)', () => {
  it('чака: данните за превода и стойностите за копиране', async () => {
    const a = await ana(), code = await a.order(), { status, html } = await a.get(`/zayavka/${code}`);
    expect(status).toBe(200);
    for (const t of ['Преведете 19,90\u00a0€', 'Проба Пробова', 'BG00 TEST 0000 0000 0000 00', 'data-value="BG00TEST00000000000000"', 'data-value="19,90"', `id="osnovanie">${code}<`, 'Важи до 29 януари', 'ana@example.com']) expect(html).toContain(t);
    expect(html).not.toMatch(/ style=|—/);
  });
  it('без вход води към входа, а чужда, непозната и сгрешена заявка е една и съща 404', async () => {
    const a = await ana(), code = await a.order(), boris = await a.h.login({ uid: 'uid-b', email: 'boris@example.com' });
    expect((await text(await a.h.req(`/zayavka/${code}`))).to).toBe(`/vhod?next=%2Fzayavka%2F${code}`);
    const [other, none, bad] = [await a.get(`/zayavka/${code}`, boris), await a.get('/zayavka/000000', boris), await a.get('/zayavka/abc', boris)];
    expect([other.status, none.status, bad.status]).toEqual([404, 404, 404]);
    expect(other.html).toContain('Не намираме такава заявка във вашия акаунт'); expect(other.html).toBe(none.html); expect(other.html).not.toContain(code);
  });
  it('изтекла, но още необработена заявка е отменена навсякъде и не пречи на нова', async () => {
    const a = await ana(), code = await a.order();
    a.h.state.now = NOW + ORDER_TTL_S - 1;
    const c = await a.h.login();
    expect((await a.get(`/zayavka/${code}`, c)).html).toContain('Преведете');
    a.h.state.now++;
    const page = (await a.get(`/zayavka/${code}`, c)).html;
    expect(page).toContain('Заявката е отменена'); expect(page).toContain('Минаха 14 дни'); expect(page).not.toContain('BG00');
    expect((await a.get('/profil', c)).html).toContain('Отменена'); expect((await a.get('/moite-kursove', c)).html).not.toContain('Чакаме плащането');
    const r = await text(await a.h.form(FORM, GOOD, c));
    expect(r.status).toBe(303); expect(r.to).not.toBe(`/zayavka/${code}`);
    expect(await row('SELECT status, cancelled_at FROM orders WHERE code = ?', code)).toEqual({ status: 'cancelled', cancelled_at: NOW + ORDER_TTL_S });
    expect((await a.get(r.to!, c)).html).toContain('Преведете');
  });
  it('платена, спрян достъп, върната сума', async () => {
    const a = await ana(), code = await a.order(), id = (await row<{ id: number }>('SELECT id FROM orders'))!.id, see = async () => (await a.get(`/zayavka/${code}`)).html;
    await run("UPDATE orders SET status = 'paid', paid_at = ?, paid_cents = amount_cents", NOW); await right(a.id, id);
    let html = await see();
    expect(html).toContain('Достъпът е готов'); expect(html).toContain('2 готови урока ви чакат'); expect(html).not.toContain('BG00');
    expect((await a.get('/profil')).html).toContain('Достъпът е готов');
    await run('UPDATE entitlements SET revoked_at = 5');
    html = await see(); expect(html).toContain('Достъпът е спрян'); expect(html).toContain(`посочете кода ${code}`);
    await run("UPDATE orders SET status = 'refunded', refunded_at = 5, refunded_cents = 1500, refunded_by = 'x'");
    html = await see(); expect(html).toContain('Върнахме 15,00\u00a0€'); expect(html).toContain('Достъпът до този курс е спрян');
    await right(a.id); // достъп на друго основание
    html = await see(); expect(html).toContain('Курсът остава отворен за вас'); expect(html).not.toContain('е спрян');
  });
  it('отменена заявка предлага нова само когато се продава', async () => {
    const a = await ana(), code = await a.order(), see = async () => (await a.get(`/zayavka/${code}`)).html;
    await run("UPDATE orders SET status = 'cancelled', cancelled_at = ?", NOW + 5);
    let html = await see(); expect(html).toContain('href="/kursove/a/zayavka"'); expect(html).not.toContain('Минаха 14 дни');
    await run('UPDATE courses SET sales_open = 0');
    html = await see(); expect(html).not.toContain('href="/kursove/a/zayavka"'); expect(html).toContain('Вече сте превели?');
  });
  it('профилът и „Моите курсове“ водят към нея', async () => {
    const a = await ana(), code = await a.order();
    const p = (await a.get('/profil')).html;
    expect(p).toContain(`href="/zayavka/${code}"`); expect(p).toContain('Курсът ви чака'); expect(p).toContain('href="/otkaz">Откажете се от договора тук');
    expect((await a.get('/moite-kursove')).html).toContain(`href="/zayavka/${code}"`);
    a.h.state.now = Date.UTC(2027, 11, 25) / 1000; // срокът е в следващата година: „2028 г.“ вече има точка
    await run('UPDATE orders SET expires_at = ?', a.h.state.now + 10 * 86400);
    const late = (await a.get('/profil', await a.h.login())).html;
    expect(late).toContain('до 4 януари 2028\u00a0г. Ако'); expect(late).not.toContain('г..');
  });
});

describe('страницата на курса помни безплатния урок (FR-22)', () => {
  it('само при право: мястото се пази и продължава, иначе нищо не се праща', async () => {
    const a = await ana();
    expect((await a.get('/kursove/a')).html).not.toMatch(/data-save|data-start/);
    await right(a.id);
    expect((await a.get('/kursove/a')).html).toContain('data-save="/api/progress/a/parvi"');
    await run('INSERT INTO progress VALUES (?, 11, 252, 252, 1)', a.id);
    const html = (await a.get('/kursove/a')).html;
    expect(html).toContain('data-start="252"'); expect(html).toContain('Продължи от 04:12');
    expect((await text(await a.h.req('/kursove/a'))).html).not.toMatch(/data-save|data-start/);
  });
});

describe('отказ от договора (FR-31)', () => {
  const W = { kod: '482919', ime: 'Ана Проба', imeil: 'Ana@example.com' };
  const send = async (h: ReturnType<typeof harness>, data: Record<string, string>) => text(await h.form('/otkaz', data));
  it('връзката е на всяка страница, без вход', async () => {
    const h = harness();
    expect((await text(await h.req('/'))).html).toContain('<a href="/otkaz">Откажете се от договора тук</a>');
    expect((await h.req('/otkaz')).status).toBe(200);
    // Страницата на курса го показва само долу, но задължително го показва (ЗЗП, чл. 52а, ал. 2).
    expect((await text(await h.req('/kursove/a'))).html.match(/href="\/otkaz"/g)).toHaveLength(1);
  });
  it('записва се едва след потвърждение и показва дата и час в София', async () => {
    const h = harness();
    const ask = await send(h, W);
    expect(ask.status).toBe(200); expect(ask.html).toContain('Потвърждавам отказа'); expect(await count('withdrawals')).toBe(0);
    const change = await send(h, { ...W, stapka: 'promeni' });
    expect(change.html).toContain('value="482919"'); expect(await count('withdrawals')).toBe(0);
    const done = await send(h, { ...W, stapka: 'potvardi' });
    expect(done.html).toContain('Получихме отказа ви'); expect(done.html).toContain('15 януари 2027\u00a0г., 10:00 ч.');
    expect(await row('SELECT order_code, name, email, created_at, handled_at FROM withdrawals')).toEqual({ order_code: '482919', name: 'Ана Проба', email: 'Ana@example.com', created_at: NOW, handled_at: null });
  });
  it('съществуваща и непозната заявка изглеждат еднакво, а сгрешен код се приема', async () => {
    const a = await ana(), code = await a.order(), free = code === '482919' ? '317503' : '482919';
    for (const stapka of ['', 'potvardi']) {
      const real = await send(a.h, { ...W, kod: code, stapka }), fake = await send(a.h, { ...W, kod: free, stapka });
      expect(real.status).toBe(200); expect(real.html.replaceAll(code, 'X')).toBe(fake.html.replaceAll(free, 'X'));
    }
    const odd = await send(a.h, { ...W, kod: 'не знам' });
    expect(odd.html).toContain('Кодът не прилича'); expect(odd.html).toContain('Потвърждавам отказа');
    expect((await send(a.h, { ...W, kod: 'не знам', stapka: 'potvardi' })).status).toBe(200);
    await send(a.h, { ...W, kod: 'код 482-919', stapka: 'potvardi', ime: 'Друг' });
    expect((await row('SELECT order_code FROM withdrawals ORDER BY id DESC'))!.order_code).toBe('482919');
    expect(await row('SELECT status FROM orders')).toEqual({ status: 'awaiting_payment' });
  });
  it('липсващи данни: 422 и на втората стъпка', async () => {
    const h = harness();
    for (const bad of [{ kod: '' }, { ime: '' }, { imeil: 'ana' }, { ime: 'а'.repeat(101) }, { kod: '1'.repeat(41) }]) {
      const r = await send(h, { ...W, ...bad, stapka: 'potvardi' });
      expect(r.status).toBe(422); expect(r.html.match(/aria-invalid="true"/g)).toHaveLength(1);
    }
    expect(await count('withdrawals')).toBe(0);
  });
  it('повторно изпращане не прави втори ред и показва първия час', async () => {
    const h = harness(), again = { ...W, stapka: 'potvardi' };
    await Promise.all([send(h, again), send(h, again)]); h.state.now += 7200;
    expect((await send(h, again)).html).toContain('10:00 ч.'); expect(await count('withdrawals')).toBe(1);
    await run('UPDATE withdrawals SET handled_at = 1');
    expect((await send(h, again)).html).toContain('12:00 ч.'); expect(await count('withdrawals')).toBe(2);
  });
  it('най-много 30 за час, после имейл за контакт', async () => {
    const h = harness(), w = (n: number) => ({ code: String(n), name: 'x', email: 'x@example.com' });
    for (let i = 0; i < 30; i++) expect(await recordWithdrawal(env.DB, w(i), NOW - 3599 + i)).not.toBeNull();
    const full = await send(h, { ...W, stapka: 'potvardi' });
    expect(full.status).toBe(429); expect(full.html).toContain(`mailto:${env.CONTACT_EMAIL}`); expect(full.html).toContain('482919'); expect(await count('withdrawals')).toBe(30);
    expect(await recordWithdrawal(env.DB, w(5), NOW)).toBe(NOW - 3599 + 5); // вече приетият си остава приет
    h.state.now = NOW + 1;
    expect((await send(h, { ...W, stapka: 'potvardi' })).status).toBe(200);
  });
  it('повреда в базата: имейл за контакт, без лични данни в лога', async () => {
    const h = harness(), logs: string[] = [], old = console.error;
    console.error = (m: string) => { logs.push(m); };
    await run('ALTER TABLE withdrawals RENAME TO w2');
    try {
      const r = await send(h, { ...W, stapka: 'potvardi' });
      expect(r.status).toBe(503); expect(r.html).toContain('Не успяхме да запишем отказа'); expect(r.html).toContain('482919');
    } finally { console.error = old; await run('ALTER TABLE w2 RENAME TO withdrawals'); }
    expect(logs).toHaveLength(1); expect(logs.join()).not.toMatch(/482919|example\.com|Ана/);
  });
});
