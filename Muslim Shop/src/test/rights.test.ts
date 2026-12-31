import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { grantEntitlement } from '../worker/domain/entitlements';
import { NOW, count, harness, seed, seedMedia } from './helpers';

beforeEach(async () => { await seed(); await seedMedia(); });
const GOOGLE = { uid: 'uid-admin', email: 'admin@example.com', provider: 'google.com', googleId: '1000' };
const idOf = (email: string) => env.DB.prepare('SELECT id FROM customers WHERE email = ?').bind(email).first<number>('id');
const rights = () => env.DB.prepare('SELECT * FROM entitlements ORDER BY id').all<Record<string, unknown>>().then((r) => r.results);
async function two() {
  const h = harness(), ana = await h.login(), admin = await h.login(GOOGLE);
  const id = (await idOf('ana@example.com'))!, person = `/admin/potrebiteli/${id}`;
  const watch = async (course: string) => { const r = await h.req(`/video/${course}/vtori`, { headers: { Range: 'bytes=0-9' } }, ana); await r.arrayBuffer(); return r.status; };
  const give = (course: string, reason = 'Подарък') => h.form(`${person}/dostap`, { course, reason }, admin);
  const take = (right: unknown, reason = 'Грешка') => h.form(`${person}/dostap/${right}/otnemi`, { reason }, admin);
  const see = async () => (await h.req(person, {}, admin)).text();
  return { h, ana, admin, id, person, watch, give, take, see };
}

it('само администраторът дава и отнема достъп', async () => {
  const { h, ana, person, give } = await two();
  const data = { course: '1', reason: 'Подарък' };
  expect((await h.form(`${person}/dostap`, data)).status).toBe(403);
  expect((await h.form(`${person}/dostap`, data, ana)).status).toBe(403);
  expect(await count('entitlements')).toBe(0);
  await give('1');
  const [r] = await rights();
  expect((await h.form(`${person}/dostap/${r!.id}/otnemi`, { reason: 'x' })).status).toBe(403);
  expect((await h.form(`${person}/dostap/${r!.id}/otnemi`, { reason: 'x' }, ana)).status).toBe(403);
  expect((await rights())[0]!.revoked_at).toBeNull();
});

it('двата курса се дават и отнемат поотделно (FR-20)', async () => {
  const { watch, give, take, see } = await two();
  expect([await watch('a'), await watch('b')]).toEqual([403, 403]);
  expect((await give('1')).status).toBe(303);
  expect([await watch('a'), await watch('b')]).toEqual([206, 403]);
  await give('2');
  expect([await watch('a'), await watch('b')]).toEqual([206, 206]);
  const [a] = await rights();
  expect((await take(a!.id)).headers.get('Location')).toMatch(/\?ok=otnet$/);
  expect([await watch('a'), await watch('b')]).toEqual([403, 206]);
  expect(await see()).toMatch(/<option value="1">Курс А<\/option>/);
});

it('историята пази кой, кога, защо и по коя заявка, и след отнемане (FR-23)', async () => {
  const { h, id, give, take, see } = await two();
  await give('1', '  Помощ за <b>Ана</b>  ');
  h.state.now = NOW + 3600;
  await take((await rights())[0]!.id, 'Дадено по грешка');
  await env.DB.prepare(`INSERT INTO orders (id, code, course_id, customer_id, amount_cents, status, terms_version, consents_json, created_at, expires_at, paid_at, paid_cents)
    VALUES (7, '482919', 1, ?, 1990, 'paid', 'v', '[]', 1, 2, 1, 1990)`).bind(id).run();
  expect(await grantEntitlement(env.DB, { customerId: id, courseId: 1, origin: 'manual', orderId: 7, reason: 'Банков превод', grantedBy: 'drug@example.com' }, NOW + 3601)).toBe(true);
  expect(await rights()).toMatchObject([
    { course_id: 1, origin: 'manual', order_id: null, reason: 'Помощ за <b>Ана</b>', granted_by: 'admin@example.com', granted_at: NOW, revoked_by: 'admin@example.com', revoked_at: NOW + 3600, revoke_reason: 'Дадено по грешка' },
    { order_id: 7, revoked_at: null },
  ]);
  const html = await see(), log = html.slice(html.indexOf('История на достъпа'));
  const order = ['По заявка 482919', 'Отнет достъп до „Курс А“, от вас. Причина: Дадено по грешка', 'Без покупка. Причина: Помощ за &lt;b&gt;Ана', 'Създаден акаунт'].map((t) => log.indexOf(t));
  expect(order.every((n) => n > 0)).toBe(true); expect([...order].sort((a, b) => a - b)).toEqual(order);
  expect(log).toContain('от drug@example.com. По заявка 482919'); expect(log).toContain('15 януари');
});

it('двойно изпращане не дава две права, дори едновременно', async () => {
  const { give } = await two();
  const all = await Promise.all([give('1'), give('1'), give('1')]);
  expect(all.map((r) => r.status).sort()).toEqual([303, 409, 409]);
  expect(await count('entitlements')).toBe(1);
});

it('след отнемане може да се даде ново право, а старото остава', async () => {
  const { give, take, watch } = await two();
  await give('1'); await take((await rights())[0]!.id);
  expect((await give('1')).status).toBe(303);
  expect([await count('entitlements'), await watch('a')]).toEqual([2, 206]);
});

describe('грешен вход: нищо не се записва', () => {
  it.each([['1', ''], ['1', '   '], ['1', 'x'.repeat(501)], ['', 'Подарък'], ['99', 'Подарък'], ['1 OR 1=1', 'Подарък']])('даване: курс „%s“', async (course, reason) => {
    const { give } = await two();
    expect((await give(course, reason)).status).toBe(422);
    expect(await count('entitlements')).toBe(0);
  });
  it('отнемане без причина, повторно, чуждо и липсващо', async () => {
    const { h, admin, give, take } = await two();
    await give('1');
    const id = (await rights())[0]!.id;
    expect((await take(id, ' ')).status).toBe(422);
    // Правото е на Ана, а адресът е на друг човек.
    expect((await h.form(`/admin/potrebiteli/${await idOf('admin@example.com')}/dostap/${id}/otnemi`, { reason: 'x' }, admin)).status).toBe(404);
    expect((await rights())[0]!.revoked_at).toBeNull();
    expect((await take(id, 'Първа')).status).toBe(303);
    expect((await take(id, 'Втора')).status).toBe(409);
    expect((await rights())[0]!.revoke_reason).toBe('Първа');
    expect((await take(9999)).status).toBe(404);
  });
  it('несъществуващ човек е 404', async () => {
    const { h, admin } = await two();
    expect((await h.form('/admin/potrebiteli/9999/dostap', { course: '1', reason: 'x' }, admin)).status).toBe(404);
    expect(await count('entitlements')).toBe(0);
  });
});

it('правата се създават само от grantEntitlement', () => {
  const files = import.meta.glob<string>('../worker/**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true });
  const makers = Object.entries(files).filter(([, code]) => /INTO\s+entitlements/i.test(code)).map(([name]) => name);
  expect(makers).toEqual(['../worker/domain/entitlements.ts']);
});

describe('хора: търсене и номер във Firebase', () => {
  it('дълго търсене работи, празното показва всички, а „%“ е обикновен знак', async () => {
    const { h, admin } = await two();
    const long = `${'a'.repeat(64)}@${'b'.repeat(60)}.example.com`;
    await env.DB.prepare('INSERT INTO customers (email, created_at) VALUES (?, 1)').bind(long).run();
    const find = async (q: string) => {
      const r = await h.req(`/admin/potrebiteli?q=${encodeURIComponent(q)}`, {}, admin), html = await r.text();
      return [r.status, ...['ana@example.com', 'admin@example.com', long].filter((e) => html.includes(`>${e}<`))];
    };
    expect(await find(long.slice(0, 100).toUpperCase())).toEqual([200, long]);
    expect(await find('ж'.repeat(100))).toEqual([200]);
    expect(await find('%')).toEqual([200]); expect(await find('_')).toEqual([200]);
    expect(await find('')).toEqual([200, 'ana@example.com', 'admin@example.com', long]);
  });
  it('при изтриване Firebase се търси по номера, а не по имейла', async () => {
    const { h, admin, person, see } = await two();
    expect(await see()).toMatch(/Търсете по номера <b class="uid">uid-ana<\/b>/);
    const moved = await h.form(`${person}/imeil`, { email: 'new@example.com', checked: '1' }, admin);
    const done = await (await h.req(moved.headers.get('Location')!, {}, admin)).text();
    expect(done).toContain('изтрийте стария му акаунт и от Firebase');
    expect(done).toContain('Тук няма номер на свързан акаунт'); expect(done).not.toContain('uid-ana');
  });
});
