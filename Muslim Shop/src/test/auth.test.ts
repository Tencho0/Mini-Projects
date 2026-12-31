import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { lookupAccount, unlinkGoogle } from '../worker/lib/firebase-token';
import { resolveCustomer } from '../worker/domain/customers';
import { safeNext } from '../worker/lib/safe-next';
import { NOW, ORIGIN, attacker, harness, seed, token } from './helpers';

beforeEach(seed);
const DAY = 86400;
const alive = async (h: ReturnType<typeof harness>, cookie: string) => (await h.req('/profil', {}, cookie)).status === 200;

describe('токен', () => {
  it.each([
    ['чужд подпис', { key: attacker.privateKey }, 401], ['друг проект (aud)', { aud: 'other' }, 401],
    ['друг издател', { iss: 'https://securetoken.google.com/other' }, 401], ['изтекъл', { iat: NOW - 600, exp: NOW - 60, authTime: NOW - 5 }, 401], ['издаден преди повече от час', { iat: NOW - 7200, exp: NOW + 60, authTime: NOW - 5 }, 401], ['друг начин на вход', { provider: 'anonymous' }, 401],
    ['от бъдещето', { iat: NOW + 30, authTime: NOW - 5 }, 401], ['вход в бъдещето', { authTime: NOW + 30 }, 401], ['без auth_time', { authTime: null }, 401],
    ['вход преди 6 минути', { authTime: NOW - 360 }, 401], ['празен sub', { uid: '' }, 401],
    ['непотвърден имейл', { verified: false }, 403], ['затворена регистрация', { email: 'chuzhd@example.com' }, 403],
  ] as const)('%s', async (_n, o, status) => {
    const res = await harness().signIn(await token(o));
    expect(res.status).toBe(status);
    expect(res.headers.get('Set-Cookie')).toBeNull();
    expect(await env.DB.prepare('SELECT count(*) n FROM customers').first('n')).toBe(0);
  });
  it('допуска часовник с до 5 секунди разлика', async () => {
    expect((await harness().signIn(await token({ iat: NOW + 3 }))).status).toBe(204);
  });
  it('имейлът в токена вече не е имейлът на акаунта', async () => {
    const h = harness(); h.state.account = { email: 'new@example.com' };
    expect((await h.signIn(await token())).status).toBe(401);
  });
  it('alg=none', async () => {
    const b = (o: object) => btoa(JSON.stringify(o)).replace(/=+$/, '');
    const t = `${b({ alg: 'none' })}.${b({ sub: 'x', email: 'ana@example.com', email_verified: true, aud: 'test-project', iss: 'https://securetoken.google.com/test-project', iat: NOW, exp: NOW + 99, auth_time: NOW })}.`;
    expect((await harness().signIn(t)).status).toBe(401);
  });
  it('чужд Origin, липсващ Origin и друг Content-Type', async () => {
    const h = harness(), t = await token();
    expect((await h.signIn(t, { headers: { Origin: 'https://evil.com' } })).status).toBe(400);
    expect((await h.signIn(t, { headers: { Origin: '' } })).status).toBe(400);
    expect((await h.signIn(t, { headers: { 'Content-Type': 'text/plain' } })).status).not.toBe(204);
  });
  it('при недостъпен Firebase и при спрян акаунт няма вход', async () => {
    const h = harness();
    h.state.lookupFails = true;
    expect((await h.signIn(await token())).status).toBe(503);
    h.state.lookupFails = false; h.state.account = { validSince: 0, disabled: true };
    expect((await h.signIn(await token())).status).toBe(401);
  });
});

describe('сесия', () => {
  it('бисквитката е защитена и в базата е само hash', async () => {
    const h = harness();
    const res = await h.signIn(await token(), { remember: true });
    const c = res.headers.get('Set-Cookie')!;
    for (const part of ['__Host-s=', 'HttpOnly', 'Secure', 'SameSite=Lax', 'Path=/', `Max-Age=${30 * DAY}`]) expect(c).toContain(part);
    const raw = c.split(';')[0]!.split('=')[1]!;
    expect(await env.DB.prepare('SELECT id_hash FROM sessions').first('id_hash')).not.toBe(raw);
  });
  it('30 дни със „Запомни ме“, 24 часа без нея', async () => {
    const h = harness();
    const long = await h.login({}, true), short = await h.login();
    h.state.now = NOW + DAY - 10; expect(await alive(h, short)).toBe(true);
    h.state.now = NOW + DAY + 1; expect([await alive(h, short), await alive(h, long)]).toEqual([false, true]);
    h.state.now = NOW + 30 * DAY - 10; expect(await alive(h, long)).toBe(true);
    h.state.now = NOW + 30 * DAY + 1; expect(await alive(h, long)).toBe(false);
  });
  it('вход след смяна на парола спира старите устройства и стар токен', async () => {
    const h = harness();
    const thief = await h.login({}, true);
    const oldToken = await token({ iat: NOW + 95 });
    h.state.now = NOW + 100; h.state.account = { validSince: NOW + 98, disabled: false };
    expect((await h.signIn(oldToken)).status).toBe(401);
    h.state.now = NOW + 110;
    const owner = await h.login();
    expect([await alive(h, thief), await alive(h, owner)]).toEqual([false, true]);
  });
  it('сесия от същата секунда като смяната на парола също пада', async () => {
    const h = harness();
    const thief = await h.login();
    h.state.now = NOW + 10; h.state.account = { validSince: NOW };
    await h.login();
    expect(await alive(h, thief)).toBe(false);
  });
  it('„Изход от всички устройства“ и обикновен изход', async () => {
    const h = harness();
    const [a, b, c] = [await h.login({}, true), await h.login({}, true), await h.login()];
    await h.form('/izhod', {}, a);
    expect([await alive(h, a), await alive(h, b)]).toEqual([false, true]);
    await h.form('/izhod', { all: '1' }, b);
    expect([await alive(h, b), await alive(h, c)]).toEqual([false, false]);
  });
  it('нов вход сменя предишната сесия на устройството', async () => {
    const h = harness();
    const first = await h.login();
    await h.login({}, false, first);
    expect(await alive(h, first)).toBe(false);
  });
});

describe('профил и смяна на имейл', () => {
  const row = () => env.DB.prepare('SELECT id, firebase_uid, email FROM customers').all().then((r) => r.results);
  it('същият uid с нов потвърден имейл запазва профила', async () => {
    const h = harness();
    const old = await h.login({}, true); const [before] = await row();
    await h.login({ email: 'new@example.com' });
    expect(await alive(h, old)).toBe(false); // смяната на имейл излиза от другите устройства
    expect(await row()).toEqual([{ ...before, email: 'new@example.com' }]);
  });
  it('друг uid със същия имейл НЕ получава профила', async () => {
    const h = harness();
    await h.login();
    expect((await h.signIn(await token({ uid: 'uid-drug' }))).status).toBe(409);
  });
  it('друг uid се свързва само след ръчно действие на администратора', async () => {
    const h = harness();
    await h.login(); await env.DB.prepare("UPDATE customers SET email = 'new@example.com', firebase_uid = NULL").run();
    await h.login({ uid: 'uid-nov', email: 'new@example.com' });
    expect(await row()).toMatchObject([{ firebase_uid: 'uid-nov', email: 'new@example.com' }]);
  });
  it('два едновременни входа след ръчна смяна успяват', async () => {
    const h = harness();
    await h.login(); await env.DB.prepare("UPDATE customers SET email = 'new@example.com', firebase_uid = NULL").run();
    const t = await token({ uid: 'uid-nov', email: 'new@example.com' });
    expect((await Promise.all([h.signIn(t), h.signIn(t)])).map((r) => r.status)).toEqual([204, 204]);
  });
  it('новият имейл е зает от друг профил', async () => {
    const h = harness();
    await h.login(); await h.login({ uid: 'uid-boris', email: 'boris@example.com' });
    expect((await h.signIn(await token({ email: 'boris@example.com' }))).status).toBe(409);
  });
});

describe('администратор', () => {
  it.each([
    ['правилният Google акаунт', { provider: 'google.com', googleId: '1000' }, 200],
    ['същият имейл с парола', { provider: 'password', googleId: '1000' }, 403],
    ['същият имейл със свързан чужд Google', { provider: 'google.com', googleId: '6666' }, 403],
  ] as const)('%s', async (_n, o, status) => {
    const h = harness();
    const c = await h.login({ uid: 'uid-admin', email: 'admin@example.com', ...o });
    expect((await h.req('/admin/potrebiteli', {}, c)).status).toBe(status);
    expect((await h.form('/admin/potrebiteli/999/izhod', {}, c)).status).toBe(status === 200 ? 404 : 403);
  });
  it('без настроен ADMIN_GOOGLE_ID няма администратор', async () => {
    const h = harness();
    const res = await h.signIn(await token({ email: 'admin@example.com', provider: 'google.com' }), { vars: { ADMIN_GOOGLE_ID: '' } });
    const c = res.headers.get('Set-Cookie')!.split(';')[0]!;
    expect((await h.req('/admin', {}, c)).status).toBe(403);
  });
  it('сесията е до 12 часа, а без сесия има вход', async () => {
    const h = harness();
    const c = await h.login({ uid: 'uid-admin', email: 'admin@example.com', provider: 'google.com', googleId: '1000' }, true);
    h.state.now = NOW + 12 * 3600 + 1;
    const res = await h.req('/admin', {}, c);
    expect([res.status, res.headers.get('Location')]).toEqual([303, '/vhod?next=%2Fadmin']);
    expect((await h.form('/admin/potrebiteli/1/izhod', {})).status).toBe(403);
  });
  it('формуляр от чужд сайт се отказва', async () => {
    const h = harness();
    const c = await h.login({ uid: 'uid-admin', email: 'admin@example.com', provider: 'google.com', googleId: '1000' });
    expect((await h.form('/admin/potrebiteli/1/izhod', {}, c, { Origin: 'https://evil.com', 'Sec-Fetch-Site': 'cross-site' })).status).toBe(403);
  });
});

describe('екран за вход', () => {
  it.each(['/\\evil.com', '/\t/evil.com', '//evil.com', 'https://evil.com', 'javascript:alert(1)', 'https://sait.test@evil.com', 'http://sait.test/x'])(
    'next=%j остава в сайта', (n) => expect(new URL(safeNext(n, ORIGIN)).origin + new URL(safeNext(n, ORIGIN)).pathname).toBe(`${ORIGIN}/moite-kursove`));
  it('next пази адрес в сайта', () => {
    expect(safeNext('/kursove/a/vtori?x=1', ORIGIN)).toBe(`${ORIGIN}/kursove/a/vtori?x=1`);
    expect(new URL(safeNext('/.//evil.com', ORIGIN)).origin).toBe(ORIGIN);
  });
  it('Google е скрит в TikTok и CSP е отворен само за входа', async () => {
    const h = harness();
    const tt = await (await h.req('/vhod', { headers: { 'User-Agent': 'Mozilla/5.0 (iPhone) musical_ly_40 BytedanceWebview' } })).text();
    expect(tt).not.toContain('data-google');
    expect(tt).toContain('отворете страницата в Chrome или Safari');
    const login = await h.req('/vhod'), lesson = await h.req('/kursove/a/parvi');
    expect(await login.text()).toContain('data-google');
    expect(login.headers.get('Cross-Origin-Opener-Policy')).toBe('same-origin-allow-popups');
    expect(login.headers.get('Content-Security-Policy')).toContain('https://test-project.firebaseapp.com');
    expect(lesson.headers.get('Content-Security-Policy')).not.toMatch(/https:/);
    expect(lesson.headers.get('Referrer-Policy')).toBe('same-origin');
  });
});

describe('чужд Google профил, свързан към акаунта (FR-38)', () => {
  it('не влиза, дори с потвърдения имейл на собственика в токена', async () => {
    const h = harness();
    h.state.account = { googleEmail: 'kradets@example.com' };
    const res = await h.signIn(await token({ provider: 'google.com', googleId: '6666' }));
    expect([res.status, await res.json()]).toEqual([403, { error: 'google' }]);
    expect(h.state.unlinked).toBe(0);
    // Собственикът влиза с парола: чуждият профил се маха, иначе с него пак може да се смени паролата.
    h.state.unlinkFails = true;
    expect((await h.signIn(await token())).status).toBe(503);
    h.state.unlinkFails = false;
    expect([(await h.signIn(await token())).status, h.state.unlinked]).toEqual([204, 1]);
    h.state.account = { googleEmail: 'ana@example.com' };
    expect([(await h.signIn(await token())).status, h.state.unlinked]).toEqual([204, 1]);
  });
  it('администраторът влиза с Google и когато имейлът на акаунта му е друг', async () => {
    const h = harness(); h.state.account = { googleEmail: 'lichen@example.com' };
    const c = await h.login({ uid: 'uid-admin', email: 'admin@example.com', provider: 'google.com', googleId: '1000' });
    expect((await h.req('/admin/potrebiteli', {}, c)).status).toBe(200);
  });
  it('акаунт, който по-рано е чакал потвърждение във Firebase, не влиза', async () => {
    const h = harness(); h.state.account = { emailVerified: false };
    expect((await h.signIn(await token())).status).toBe(401);
  });
});

describe('връзка с Firebase', () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  const reply = (body: unknown, status = 200) => vi.stubGlobal('fetch', async () => new Response(JSON.stringify(body), { status }));
  it('чете състоянието на акаунта от отговора', async () => {
    reply({ users: [{ validSince: '123', disabled: true, email: ' Ana@Example.com', emailVerified: true, providerUserInfo: [{ providerId: 'password', email: 'ana@example.com' }, { providerId: 'google.com', email: 'Drug@example.com' }] }] });
    expect(await lookupAccount('t', 'k')).toEqual({ validSince: 123, disabled: true, email: 'ana@example.com', emailVerified: true, googleEmail: 'drug@example.com' });
    reply({ users: [{ email: 'a@b.bg' }] });
    expect(await lookupAccount('t', 'k')).toEqual({ validSince: 0, disabled: false, email: 'a@b.bg', emailVerified: false, googleEmail: null });
  });
  it('маха само Google профила', async () => {
    let sent: unknown;
    vi.stubGlobal('fetch', async (_u: string, i: RequestInit) => { sent = JSON.parse(String(i.body)); return new Response('{}'); });
    await unlinkGoogle('t', 'k');
    expect(sent).toEqual({ idToken: 't', deleteProvider: ['google.com'] });
    reply({}, 400); await expect(unlinkGoogle('t', 'k')).rejects.toThrow();
  });
  it('грешка или празен отговор не минава за вход', async () => {
    reply({ error: {} }, 400); await expect(lookupAccount('t', 'k')).rejects.toThrow();
    reply({}); await expect(lookupAccount('t', 'k')).rejects.toThrow();
  });
  it('недостъпните ключове на Google са временен проблем, а не изтекъл вход', async () => {
    const { createApp } = await import('../worker/app');
    const app = createApp({ keys: async () => { throw new TypeError('fetch failed'); }, now: () => NOW, lookup: async () => { throw new Error(); }, unlink: async () => {} });
    const res = await app.request(`${ORIGIN}/api/sesiya`, { method: 'POST', body: JSON.stringify({ id_token: await token() }), headers: { 'Content-Type': 'application/json', Origin: ORIGIN } }, env);
    expect([res.status, await res.json()]).toEqual([503, { error: 'unavailable' }]);
  });
  it('два едновременни входа след смяна на имейл са на един и същи човек', async () => {
    const { id } = await resolveCustomer(env.DB, 'uid-ana', 'ana@example.com', NOW);
    const all = await Promise.all([1, 2, 3, 4].map(() => resolveCustomer(env.DB, 'uid-ana', 'new@example.com', NOW)));
    expect(all.map((r) => r.id)).toEqual([id, id, id, id]);
  });
});
