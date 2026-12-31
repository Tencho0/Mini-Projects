import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { searchWords } from '../worker/db/admin-orders';
import { newCode } from '../worker/domain/order-code';
import { dayRange, markPaid, readCents } from '../worker/domain/payments';
import { NOW, count, harness, seed, seedMedia } from './helpers';

beforeEach(async () => { await seed(); await seedMedia(); });
const GOOGLE = { uid: 'uid-admin', email: 'admin@example.com', provider: 'google.com', googleId: '1000' };
const DAY = 86400;
const idOf = async (email: string) => (await env.DB.prepare('SELECT id FROM customers WHERE email = ?').bind(email).first<number>('id'))!;
const rowOf = async (id: number) => (await env.DB.prepare('SELECT * FROM orders WHERE id = ?').bind(id).first<Record<string, unknown>>())!;
const rights = async () => (await env.DB.prepare('SELECT * FROM entitlements ORDER BY id').all<Record<string, unknown>>()).results;
interface New { id?: number; code?: string; customer: number | null; course?: number; name?: string | null; amount?: number; status?: string; created?: number; test?: number }
/** Заявката се записва направо: формулярът на купувача се проверява другаде. */
async function put(o: New): Promise<number> {
  const at = o.created ?? NOW - DAY, paid = o.status === 'paid' || o.status === 'refunded';
  const r = await env.DB.prepare(`INSERT INTO orders (id, code, course_id, customer_id, payer_name, amount_cents, status, terms_version, consents_json, created_at, expires_at, cancelled_at, paid_at, paid_cents, is_test)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'v', '[]', ?, ?, ?, ?, ?, ?)`).bind(o.id ?? null, o.code ?? newCode(), o.course ?? 1, o.customer, o.name === undefined ? 'Емине Хасанова' : o.name, o.amount ?? 1990,
    o.status ?? 'awaiting_payment', at, at + 14 * DAY, o.status === 'cancelled' ? at + 14 * DAY : null, paid ? at : null, paid ? (o.amount ?? 1990) : null, o.test ?? 0).run();
  return r.meta.last_row_id;
}
const withdraw = async (code: string, o: { name?: string; email?: string; at?: number } = {}) => (await env.DB.prepare('INSERT INTO withdrawals (order_code, name, email, created_at) VALUES (?, ?, ?, ?)')
  .bind(code, o.name ?? 'Емине Хасанова', o.email ?? 'ana@example.com', o.at ?? NOW - 3600).run()).meta.last_row_id;

const PAID = { amount: '19,90', day: '2027-01-15' }, BACK = { amount: '19,90', day: '2027-01-15', note: 'Поискан отказ' };
async function two() {
  const h = harness(), ana = await h.login(), admin = await h.login(GOOGLE), id = await idOf('ana@example.com');
  const watch = async (course = 'a') => { const r = await h.req(`/video/${course}/vtori`, { headers: { Range: 'bytes=0-9' } }, ana); await r.arrayBuffer(); return r.status; };
  const act = (order: number, what: string, data: Record<string, string> = {}) => h.form(`/admin/orders/${order}${what && `/${what}`}`, data, admin);
  const see = async (path: string) => { const r = await h.req(path, {}, admin); return { status: r.status, to: r.headers.get('Location'), html: await r.text() }; };
  return { h, ana, admin, id, watch, act, see };
}

describe('достъп до администрацията (FR-30)', () => {
  it('всеки маршрут отказва без сесия и на обикновен човек и нищо не се променя', async () => {
    const { h, ana, id } = await two();
    const o = await put({ customer: id }), p = await put({ customer: id, course: 2, status: 'paid' }), w = await withdraw('482919');
    for (const path of ['/admin', '/admin/zayavki', '/admin/zayavki?q=482919', `/admin/zayavki/${o}`, `/admin/zayavki/otkaz/${w}`]) {
      const r = await h.req(path);
      expect([r.status, r.headers.get('Location')], path).toEqual([303, `/vhod?next=${encodeURIComponent(path)}`]);
      expect((await h.req(path, {}, ana)).status, path).toBe(403);
    }
    for (const [path, data] of [[`orders/${o}/paid`, PAID], [`orders/${p}/refund`, BACK], [`orders/${o}/cancel`, {}], [`orders/${o}`, { note: 'x', was: '' }], [`withdrawals/${w}/handled`, { confirmed: '1', settled: '1' }]] as [string, Record<string, string>][]) {
      expect((await h.form(`/admin/${path}`, data)).status, path).toBe(403);
      expect((await h.form(`/admin/${path}`, data, ana)).status, path).toBe(403);
    }
    expect([(await rowOf(o)).status, (await rowOf(o)).admin_note, (await rowOf(p)).status, await count('entitlements')]).toEqual(['awaiting_payment', null, 'paid', 0]);
    expect(await env.DB.prepare('SELECT handled_at FROM withdrawals').first('handled_at')).toBeNull();
  });
  it('формуляр от чужд сайт се отказва', async () => {
    const { h, admin, id } = await two(), o = await put({ customer: id });
    expect((await h.form(`/admin/orders/${o}/paid`, PAID, admin, { Origin: 'https://evil.com', 'Sec-Fetch-Site': 'cross-site' })).status).toBe(403);
    expect((await rowOf(o)).status).toBe('awaiting_payment');
  });
});

it('пълен път: чака, платена, гледане, върната сума, отказано видео (FR-19, FR-24)', async () => {
  const { id, watch, act, see } = await two(), o = await put({ customer: id, code: '482919' });
  expect(await watch()).toBe(403);
  const r = await act(o, 'paid', { ...PAID, ref: ' bank 001 ', note: 'Дойде в 10 ч.' });
  expect([r.status, r.headers.get('Location')]).toEqual([303, `/admin/zayavki/${o}?ok=plateno`]);
  expect(await rowOf(o)).toMatchObject({ status: 'paid', paid_cents: 1990, paid_at: NOW, payment_method: 'bank', payment_ref: 'BANK001', admin_note: 'Дойде в 10 ч.' });
  expect(await rights()).toMatchObject([{ customer_id: id, course_id: 1, order_id: o, origin: 'manual', reason: 'Банков превод', granted_by: 'admin@example.com', granted_at: NOW, revoked_at: null }]);
  expect([await watch(), await watch('b')]).toEqual([206, 403]);
  const paid = (await see(`/admin/zayavki/${o}?ok=plateno`)).html;
  expect(paid).toContain('Готово. Курсът вече е отворен.'); expect(paid).toContain('Здравейте, Емине!');
  expect(paid).toMatch(/href="mailto:ana@example\.com\?subject=[^"]+&amp;body=[^"]+"/); expect(paid).not.toContain('bcc=');
  const back = await act(o, 'refund', { ...BACK, amount: '19.90' });
  expect(back.headers.get('Location')).toBe(`/admin/zayavki/${o}?ok=varnato`);
  expect(await rowOf(o)).toMatchObject({ status: 'refunded', refunded_cents: 1990, refunded_at: NOW, refunded_by: 'admin@example.com', admin_note: 'Дойде в 10 ч.\nВръщане: Поискан отказ' });
  expect(await rights()).toMatchObject([{ revoked_at: NOW, revoked_by: 'admin@example.com', revoke_reason: 'Върната сума. Поискан отказ' }]);
  expect(await watch()).toBe(403);
  const html = (await see(`/admin/zayavki/${o}?ok=varnato`)).html;
  expect((await see(`/admin/zayavki/${o}?ok=plateno`)).html).not.toContain('Курсът вече е отворен');
  expect(html).toContain('Върнахме ви сумата'); expect(html).toContain('е спрян. Акаунтът ви остава'); expect(html).toContain('Човекът няма достъп до курса.');
});

describe('двойно изпращане', () => {
  it('три едновременни „Платено“ дават едно плащане и едно право', async () => {
    const { id, act } = await two(), o = await put({ customer: id });
    const all = await Promise.all(['Първа', 'Втора', 'Трета'].map((note) => act(o, 'paid', { ...PAID, note, ref: 'R1' })));
    expect(all.map((r) => r.status).sort()).toEqual([303, 409, 409]);
    expect((await rowOf(o)).admin_note).toMatch(/^(Първа|Втора|Трета)$/); expect(await count('entitlements')).toBe(1);
  });
  it('старо „Платено“ не връща вече отнето право', async () => {
    const { h, admin, id, act, watch } = await two(), o = await put({ customer: id });
    await act(o, 'paid', PAID);
    await h.form(`/admin/potrebiteli/${id}/dostap/${(await rights())[0]!.id}/otnemi`, { reason: 'Споделен' }, admin);
    const again = await act(o, 'paid', PAID);
    expect(again.status).toBe(409); expect(await again.text()).toContain('вече е отбелязана като платена');
    // Направо, без проверката в маршрута: така изглежда и второто от две едновременни натискания.
    expect(await markPaid(env.DB, { orderId: o, cents: 1990, at: NOW, ref: null, note: '', by: 'admin@example.com' }, NOW)).toBe('already');
    expect([await count('entitlements'), await watch()]).toEqual([1, 403]);
  });
  it('три едновременни връщания записват едно', async () => {
    const { id, act } = await two(), o = await put({ customer: id });
    await act(o, 'paid', PAID);
    const all = await Promise.all(['Едно', 'Две', 'Три'].map((note) => act(o, 'refund', { ...BACK, note })));
    expect(all.map((r) => r.status).sort()).toEqual([303, 409, 409]);
    expect(String((await rowOf(o)).admin_note).split('\n')).toHaveLength(1);
    expect((await act(o, 'paid', PAID)).status).toBe(409); expect(await count('entitlements')).toBe(1);
  });
  it('„Платено“ и „Отмени“ едновременно: няма отменена заявка с право по нея', async () => {
    const { id, act } = await two(), o = await put({ customer: id });
    await Promise.all([act(o, 'cancel'), act(o, 'paid', PAID)]);
    expect([(await rowOf(o)).status, await count('entitlements')]).toEqual(['paid', 1]);
  });
});

describe('връщането отнема само правото от тази заявка', () => {
  it('подаръкът остава, а плащането при него не дава второ право', async () => {
    const { h, admin, id, act, watch, see } = await two(), o = await put({ customer: id });
    await h.form(`/admin/potrebiteli/${id}/dostap`, { course: '1', reason: 'Подарък' }, admin);
    expect((await act(o, 'paid', PAID)).headers.get('Location')).toBe(`/admin/zayavki/${o}?ok=zapisano`);
    expect([(await rowOf(o)).status, await count('entitlements')]).toEqual(['paid', 1]);
    expect((await see(`/admin/zayavki/${o}?ok=zapisano`)).html).toContain('вече имаше достъп');
    await act(o, 'refund', BACK);
    expect([(await rowOf(o)).status, await watch()]).toEqual(['refunded', 206]);
    const html = (await see(`/admin/zayavki/${o}?ok=varnato`)).html;
    expect(html).toContain('достъп на друго основание: без покупка, даден от вас'); expect(html).toContain('Достъпът ви до „Курс А“ остава.');
  });
  it('правото от друга заявка и от друг курс остава', async () => {
    const { id, act, watch, see } = await two();
    const first = await put({ customer: id, code: '317503' }), b = await put({ customer: id, course: 2 });
    await act(first, 'paid', PAID); await act(b, 'paid', PAID);
    const second = await put({ customer: id }); await act(second, 'paid', PAID);
    await act(second, 'refund', BACK);
    expect([await watch(), await watch('b')]).toEqual([206, 206]);
    expect((await see(`/admin/zayavki/${second}`)).html).toContain('на друго основание: по заявка 317503');
  });
  it('казва, ако остава друга платена заявка без достъп', async () => {
    const { id, act, see } = await two(), first = await put({ customer: id });
    await act(first, 'paid', PAID);
    const second = await put({ customer: id, code: '317503' }); await act(second, 'paid', PAID);
    await act(first, 'refund', BACK);
    expect((await see(`/admin/zayavki/${first}`)).html).toContain('друга платена заявка, 317503');
  });
});

it('закъсняло плащане по отменена заявка (FR-17)', async () => {
  const { id, act, watch } = await two(), o = await put({ customer: id, status: 'cancelled', created: NOW - 20 * DAY });
  expect((await act(o, 'refund', BACK)).status).toBe(409);
  expect((await act(o, 'paid', { ...PAID, day: '2027-01-14' })).status).toBe(303);
  expect(await rowOf(o)).toMatchObject({ status: 'paid', paid_at: Date.UTC(2027, 0, 14, 12) / 1000 }); expect(await watch()).toBe(206);
});

it('изтрит акаунт: плащане се отказва, а връщане по стара платена заявка се записва', async () => {
  const { act, see } = await two(), o = await put({ customer: null, status: 'cancelled', name: null }), p = await put({ customer: null, status: 'paid', name: null });
  const r = await act(o, 'paid', PAID);
  expect(r.status).toBe(409); expect(await r.text()).toContain('Акаунтът е изтрит');
  expect([(await rowOf(o)).status, await count('entitlements')]).toEqual(['cancelled', 0]);
  expect((await see(`/admin/zayavki/${o}`)).html).not.toContain(`/admin/orders/${o}/paid`);
  expect((await act(p, 'refund', BACK)).status).toBe(303);
});

describe('грешен вход', () => {
  it.each([[{ amount: '' }], [{ amount: '0' }], [{ amount: 'двайсет' }], [{ amount: '-19,90' }], [{ day: '' }], [{ day: '2027-02-30' }], [{ day: '2027-01-16' }], [{ day: '2026-01-15' }], [{ note: 'x'.repeat(501) }]])('плащане %j', async (bad) => {
    const { id, act } = await two(), o = await put({ customer: id }), r = await act(o, 'paid', { ...PAID, note: 'Моята бележка', ...bad });
    expect(r.status).toBe(422); expect(await r.text()).toContain('aria-invalid="true"');
    expect([(await rowOf(o)).status, await count('entitlements')]).toEqual(['awaiting_payment', 0]);
  });
  it.each([[{ note: ' ' }], [{ amount: '19,91' }], [{ amount: '0,00' }], [{ day: '2027-01-13' }], [{ day: '2027-01-16' }]])('връщане %j', async (bad) => {
    const { id, act, watch } = await two(), o = await put({ customer: id });
    await act(o, 'paid', { ...PAID, day: '2027-01-14' });
    expect((await act(o, 'refund', { ...BACK, ...bad })).status).toBe(422);
    expect([(await rowOf(o)).status, await watch()]).toEqual(['paid', 206]);
  });
  it.each([['15', 'Липсват 4,90\u00a0€. Не давайте достъп', 1500], ['25,00', 'Получени са 5,10\u00a0€ в повече', 2500]])('сума %s иска потвърждение точно за нея', async (amount, text, cents) => {
    const { id, act } = await two(), o = await put({ customer: id }), r = await act(o, 'paid', { ...PAID, amount });
    expect(r.status).toBe(422); expect(await r.text()).toContain(text);
    expect((await act(o, 'paid', { ...PAID, amount, agreed: '1800' })).status).toBe(422);
    expect((await act(o, 'paid', { ...PAID, amount, agreed: String(cents) })).status).toBe(303);
    expect((await rowOf(o)).paid_cents).toBe(cents);
  });
  it('един превод не се записва по две заявки', async () => {
    const { id, act } = await two(), a = await put({ customer: id, code: '482919' }), b = await put({ customer: id, course: 2 });
    await act(a, 'paid', { ...PAID, ref: 'AB 12' });
    const r = await act(b, 'paid', { ...PAID, ref: 'ab12' });
    expect(r.status).toBe(422); expect(await r.text()).toContain('вече е записан по заявка 482919');
    expect([(await rowOf(b)).status, await count('entitlements')]).toEqual(['awaiting_payment', 1]);
  });
  it('липсваща заявка е 404', async () => {
    const { act, see } = await two();
    for (const [what, data] of [['paid', PAID], ['refund', BACK], ['cancel', {}], ['', { note: 'x' }]] as [string, Record<string, string>][]) expect((await act(999, what, data)).status, what).toBe(404);
    expect((await see('/admin/zayavki/999')).status).toBe(404); expect((await see('/admin/zayavki/otkaz/999')).status).toBe(404);
  });
});

it('отменя се само чакаща заявка', async () => {
  const { id, act } = await two(), o = await put({ customer: id });
  expect((await act(o, 'cancel')).status).toBe(303); expect(await rowOf(o)).toMatchObject({ status: 'cancelled', cancelled_at: NOW });
  expect((await act(o, 'cancel')).status).toBe(409);
  await act(o, 'paid', PAID); expect((await act(o, 'cancel')).status).toBe(409); expect((await rowOf(o)).status).toBe('paid');
});

it('бележка и тестова заявка (FR-29), без да се губи написаното от друг прозорец', async () => {
  const { id, act, see } = await two(), o = await put({ customer: id });
  expect((await act(o, '', { note: 'Ред 1\r\nРед 2 <b>', was: '', is_test: '1' })).status).toBe(303);
  expect(await rowOf(o)).toMatchObject({ admin_note: 'Ред 1\nРед 2 <b>', is_test: 1 });
  expect((await see(`/admin/zayavki/${o}`)).html).toContain('Ред 2 &lt;b&gt;');
  const stale = await act(o, '', { note: 'Друго', was: '' });
  expect(stale.status).toBe(409); expect(await stale.text()).toContain('>Друго</textarea>');
  expect((await act(o, '', { note: '', was: 'Ред 1\r\nРед 2 <b>' })).status).toBe(303);
  expect(await rowOf(o)).toMatchObject({ admin_note: null, is_test: 0 });
});

describe('откази (FR-31)', () => {
  it('по позната заявка: първи в „Днес“ и в списъка, иска и двете потвърждения', async () => {
    const { h, admin, id, see } = await two(), o = await put({ customer: id, code: '482919', status: 'paid', created: NOW - 5 * DAY });
    await put({ customer: id, name: 'Нова Заявка' });
    const w = await withdraw('482919', { email: 'drug@example.com' });
    const home = (await see('/admin')).html;
    expect(home).toMatch(/Отказ от договора: Емине Хасанова.*днес в 09:00.*върнете 19,90.*1 заявка чака/s);
    const list = (await see('/admin/zayavki')).html;
    expect(list.indexOf('Иска отказ')).toBeLessThan(list.indexOf('Нова Заявка')); expect(list).toContain('Откази (1)');
    expect((await see(`/admin/zayavki/${o}`)).html).toContain('Имейлът е различен от този в заявката');
    const path = `/admin/withdrawals/${w}/handled`;
    expect((await h.form(path, { confirmed: '1' }, admin)).status).toBe(422);
    expect((await h.form(path, { settled: '1' }, admin)).status).toBe(422);
    const all = await Promise.all([1, 2].map(() => h.form(path, { confirmed: '1', settled: '1' }, admin)));
    expect(all.map((r) => r.status).sort()).toEqual([303, 409]);
    expect((await see('/admin')).html).not.toContain('Отказ от договора');
    expect((await h.form('/admin/withdrawals/999/handled', { confirmed: '1', settled: '1' }, admin)).status).toBe(404);
  });
  it('с непознат код: вижда се, намира се и се обработва', async () => {
    const { h, admin, see } = await two(), w = await withdraw('не знам', { name: 'Мехмед <i>', email: 'M@example.com' });
    expect((await see('/admin')).html).toContain(`/admin/zayavki/otkaz/${w}`);
    for (const path of ['/admin/zayavki?s=otkazi', `/admin/zayavki?q=${encodeURIComponent('МЕХМЕД')}`]) expect((await see(path)).html, path).toContain('Мехмед &lt;i&gt;');
    expect((await see(`/admin/zayavki/otkaz/${w}`)).html).toContain('не е на никоя заявка');
    expect((await h.form(`/admin/withdrawals/${w}/handled`, { confirmed: '1', settled: '1' }, admin)).headers.get('Location')).toBe('/admin/zayavki?s=otkazi&ok=obraboten');
    expect((await see('/admin/zayavki?s=otkazi')).html).toContain('Няма откази, които чакат.');
  });
});

describe('„Днес“', () => {
  it('без работа го казва честно, а тестовите заявки не чакат', async () => {
    const { id, see } = await two(); await put({ customer: id, test: 1 });
    const r = await see('/admin');
    expect(r.status).toBe(200); expect(r.html).toContain('Нищо не ви чака днес.'); expect(r.html).toContain('15 януари');
  });
  it('брои чакащите и казва от кога е най-старата', async () => {
    const { id, see } = await two();
    await put({ customer: id, name: 'Росица Петрова', created: NOW - 4 * DAY }); await put({ customer: id, course: 2, name: 'Друг' });
    const { html } = await see('/admin');
    expect(html).toContain('2 заявки чакат плащане'); expect(html).toContain('Най-старата е подадена преди 4 дни.'); expect(html).toContain('напомняне: Росица Петрова');
  });
  it('показва видеото, което не тръгва', async () => {
    const { see } = await two();
    const e = env.DB.prepare("INSERT INTO events (name, view_id, course_id, app, lesson_id, created_at) VALUES ('video_error', ?, 1, 'tiktok', 11, ?)");
    await env.DB.batch([e.bind('a', NOW - 60), e.bind('b', NOW - 120), e.bind('c', NOW - 3 * DAY)]);
    const { html } = await see('/admin');
    expect(html).toContain('Видеото на „Първи“ не е тръгнало 2 пъти'); expect(html).toContain('все в TikTok');
  });
});

describe('търсене (FR-28)', () => {
  async function many() {
    const t = await two();
    const boris = (await env.DB.prepare("INSERT INTO customers (email, created_at) VALUES ('boris19@example.com', 1) RETURNING id").first<number>('id'))!;
    const ids = {
      emine: await put({ customer: t.id, code: '482919', name: 'Емине Хасанова', created: Date.UTC(2026, 11, 31, 21, 30) / 1000 }), // 23:30 в София
      boris: await put({ customer: boris, code: '317503', name: 'Борис ЩЪРКОВ', amount: 2500, created: Date.UTC(2026, 11, 31, 22, 30) / 1000 }), // 00:30 на 1 януари
      gone: await put({ customer: null, code: '604280', name: null, status: 'cancelled', created: NOW - 60 * DAY }),
    };
    const find = async (q: string, s = '') => {
      const r = await t.see(`/admin/zayavki?q=${encodeURIComponent(q)}&s=${s}`);
      if (r.status === 303) return [Number(r.to!.split('/').pop())];
      return Object.values(ids).filter((id) => new RegExp(`href="/admin/zayavki/${id}["?]`).test(r.html));
    };
    return { ...t, ids, find };
  }
  it('по код, както и да е написан', async () => {
    const { find, ids } = await many();
    for (const q of ['482919', '482-919', '482 919', 'код 482 919', 'КОД: 482919.', '48 29 19', '№482919', 'Емине 482 919']) expect(await find(q), q).toEqual([ids.emine]);
    expect(await find('482918')).toEqual([]);
  });
  it('по име в произволен регистър, имейл, дата в София и сума', async () => {
    const { find, ids } = await many();
    for (const q of ['емине', 'ЕМИНЕ ХАСАНОВА', 'хасанова емине', 'ANA@example.com', '31.12.2026', '31.12.2026 г.', '31/12/26', '2026-12-31', '31 декември 2026', '31 Декември', 'емине, 19,90', '19,90 € емине']) expect(await find(q), q).toEqual([ids.emine]);
    for (const q of ['щърков', 'ЩЪРКОВ', 'boris19@example.com', '1.1.2027', '25', '25,00', '25.00 €']) expect(await find(q), q).toEqual([ids.boris]);
    expect(await find('19,90')).toEqual([ids.emine, ids.gone]);
    expect(await find('')).toEqual(Object.values(ids));
    for (const q of ['%', '_', "' OR 1=1 --", 'емине 25,00', 'ж'.repeat(100)]) expect(await find(q), q).toEqual([]);
  });
  it('по деня и сумата на самия превод', async () => {
    const { find, ids, act } = await many();
    await act(ids.boris, 'paid', { amount: '30', day: '2027-01-10', agreed: '3000' });
    expect(await find('10.01.2027')).toEqual([ids.boris]); expect(await find('30,00')).toEqual([ids.boris]);
  });
  it('филтрите и числата до тях', async () => {
    const { find, ids, see } = await many();
    expect(await find('', 'chakat')).toEqual([ids.emine, ids.boris]); expect(await find('', 'otmeneni')).toEqual([ids.gone]);
    expect(await find('', 'constructor')).toEqual(Object.values(ids));
    const { html } = await see('/admin/zayavki');
    for (const t of ['Всички (3)', 'Откази (0)', 'Чакат (2)', 'Платени (0)', 'Отменени (1)']) expect(html).toContain(t);
    expect((await see('/admin/zayavki?q=482918')).html).toContain('сгрешена цифра');
  });
  it('над 50 заявки казва колко не се виждат, а търсенето ги намира', async () => {
    const { id, see } = await two();
    for (let i = 0; i < 52; i++) await put({ customer: id, status: 'cancelled', created: NOW - i * 60, name: i === 51 ? 'Най-стара' : 'Проба' });
    const { html } = await see('/admin/zayavki');
    expect(html).toContain('Показани са 50 от 52'); expect(html).not.toContain('Най-стара'); expect((await see(`/admin/zayavki?q=${encodeURIComponent('най-стара')}`)).html).toContain('Най-стара');
  });
  it('думи, суми и дни', () => {
    expect(searchWords('12.10.26', NOW)).toEqual(['12.10.26']); // дата, а не код от 6 цифри
    expect([readCents('19,9'), readCents('19'), readCents('1 990,00 €'), readCents('1.2.3'), readCents('')]).toEqual([1990, 1900, 199000, null, null]);
    const [from, to] = dayRange('2027-03-28')!; // смяна на часа
    expect([to - from, dayRange('2027-02-30')]).toEqual([23 * 3600, null]);
  });
});

it('кодът в страницата на човека води към заявката', async () => {
  const { id, act, see } = await two(), o = await put({ customer: id, code: '482919' });
  await act(o, 'paid', PAID);
  expect((await see(`/admin/potrebiteli/${id}`)).html.match(new RegExp(`href="/admin/zayavki/${o}">482919<`, 'g'))).toHaveLength(2);
});

describe('отбелязано по грешка', () => {
  const SURE = { sure: '1' };
  it('маха плащането и достъпа, заявката пак чака, а номерът на превода е свободен за правилната', async () => {
    const { id, act, watch } = await two(), wrong = await put({ customer: id }), right = await put({ customer: await idOf('admin@example.com') });
    await act(wrong, 'paid', { ...PAID, ref: 'AB12' }); expect(await watch()).toBe(206);
    expect((await act(wrong, 'greshka')).status).toBe(422); expect(await watch()).toBe(206); // без потвърждение нищо
    expect((await act(wrong, 'greshka', SURE)).headers.get('Location')).toContain('ok=greshka');
    expect(await rowOf(wrong)).toMatchObject({ status: 'awaiting_payment', cancelled_at: null, paid_at: null, paid_cents: null, payment_ref: null, refunded_at: null });
    expect(String((await rowOf(wrong)).admin_note)).toContain('19,90\u00a0€, номер AB12');
    expect(await watch()).toBe(403); expect((await rights())[0]).toMatchObject({ revoke_reason: 'Плащането е отбелязано по грешка' });
    expect((await act(right, 'paid', { ...PAID, ref: 'AB12' })).status).toBe(303);
    expect((await act(wrong, 'greshka', SURE)).status).toBe(409); // втори път няма какво да се маха
    await act(wrong, 'paid', PAID); expect(await watch()).toBe(206); // после истинското плащане пак отваря
  });
  it('изтекъл срок или друга чакаща заявка: става отменена', async () => {
    const { id, act } = await two(), old = await put({ customer: id, status: 'paid', created: NOW - 20 * DAY });
    expect((await act(old, 'greshka', SURE)).status).toBe(303); expect(await rowOf(old)).toMatchObject({ status: 'cancelled', cancelled_at: NOW });
    const paid = await put({ customer: id, status: 'paid' }), other = await put({ customer: id });
    expect((await act(paid, 'greshka', SURE)).status).toBe(303);
    expect([(await rowOf(paid)).status, (await rowOf(other)).status]).toEqual(['cancelled', 'awaiting_payment']);
  });
  it('подарен достъп остава, а чакаща и върната заявка не се пипат', async () => {
    const { id, act, watch } = await two();
    await env.DB.prepare("INSERT INTO entitlements (customer_id, course_id, origin, reason, granted_by, granted_at) VALUES (?, 1, 'manual', 'подарък', 'x', 1)").bind(id).run();
    const o = await put({ customer: id }); expect((await act(o, 'greshka', SURE)).status).toBe(409);
    await act(o, 'paid', PAID); await act(o, 'greshka', SURE); expect(await watch()).toBe(206);
    await act(o, 'paid', PAID); await act(o, 'refund', BACK);
    expect((await act(o, 'greshka', SURE)).status).toBe(409); expect((await rowOf(o)).status).toBe('refunded');
  });
});
