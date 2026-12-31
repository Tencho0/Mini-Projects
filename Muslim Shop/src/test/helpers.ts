import { env } from 'cloudflare:test';
import { SignJWT, createLocalJWKSet, decodeJwt, exportJWK, generateKeyPair } from 'jose';
import { createApp } from '../worker/app';
import type { Env } from '../worker/env';
import type { AccountState } from '../worker/lib/firebase-token';

export const ORIGIN = 'https://sait.test';
export const NOW = 1_800_000_000; // 15.01.2027
const good = await generateKeyPair('RS256');
export const attacker = await generateKeyPair('RS256');
const keys = createLocalJWKSet({ keys: [{ ...(await exportJWK(good.publicKey)), kid: 'k1', alg: 'RS256' }] });

export interface TokenOptions {
  uid?: string; email?: string; verified?: boolean; provider?: string; googleId?: string;
  aud?: string; iss?: string; iat?: number; exp?: number; authTime?: number | null; key?: CryptoKey;
}
export function token(o: TokenOptions = {}): Promise<string> {
  const iat = o.iat ?? NOW - 5;
  return new SignJWT({
    email: o.email ?? 'ana@example.com', email_verified: o.verified ?? true,
    ...(o.authTime === null ? {} : { auth_time: o.authTime ?? iat }),
    firebase: { sign_in_provider: o.provider ?? 'password', identities: o.googleId ? { 'google.com': [o.googleId] } : {} },
  }).setProtectedHeader({ alg: 'RS256', kid: 'k1' }).setSubject(o.uid ?? 'uid-ana')
    .setIssuer(o.iss ?? 'https://securetoken.google.com/test-project').setAudience(o.aud ?? 'test-project')
    .setIssuedAt(iat).setExpirationTime(o.exp ?? iat + 3600).sign(o.key ?? good.privateKey);
}

/** Приложение с управляем часовник и състояние на акаунта, но с истинските D1 и R2. */
export function harness() {
  const state = { now: NOW, account: { validSince: 0, disabled: false } as Partial<AccountState>, lookupFails: false, unlinked: 0, unlinkFails: false };
  const app = createApp({ keys, now: () => state.now, unlink: async () => { if (state.unlinkFails) throw new Error('down'); state.unlinked++; }, lookup: async (t) => {
    if (state.lookupFails) throw new Error('down');
    return { validSince: 0, disabled: false, email: String(decodeJwt(t).email), emailVerified: true, googleEmail: (decodeJwt(t).firebase as { sign_in_provider: string }).sign_in_provider === 'google.com' ? String(decodeJwt(t).email) : null, ...state.account };
  } });
  const req = (path: string, init: RequestInit = {}, cookie?: string, vars: Partial<Env> = {}) => {
    const headers = new Headers(init.headers);
    if (cookie) headers.set('Cookie', cookie);
    return Promise.resolve(app.request(ORIGIN + path, { redirect: 'manual', ...init, headers }, { ...env, ...vars }));
  };
  const signIn = (idToken: string, o: { remember?: boolean; cookie?: string; headers?: Record<string, string>; vars?: Partial<Env> } = {}) =>
    req('/api/sesiya', {
      method: 'POST', body: JSON.stringify({ id_token: idToken, remember: o.remember ?? false }),
      headers: { 'Content-Type': 'application/json', Origin: ORIGIN, ...o.headers },
    }, o.cookie, o.vars);
  const login = async (o: TokenOptions = {}, remember = false, cookie?: string) => {
    const res = await signIn(await token({ iat: state.now - 5, ...o }), { remember, cookie });
    if (res.status !== 204) throw new Error(`login ${res.status} ${await res.text()}`);
    return res.headers.get('Set-Cookie')!.split(';')[0]!;
  };
  const form = (path: string, data: Record<string, string>, cookie?: string, headers: Record<string, string> = {}) =>
    req(path, { method: 'POST', body: new URLSearchParams(data), headers: { Origin: ORIGIN, 'Sec-Fetch-Site': 'same-origin', ...headers } }, cookie);
  return { state, req, signIn, login, form };
}

const app = createApp({ keys, now: () => NOW, lookup: async () => { throw new Error('тази проба не влиза'); }, unlink: async () => {} });

export const req = (path: string, init: RequestInit = {}, vars: Partial<Env> = {}) =>
  Promise.resolve(app.request(ORIGIN + path, init, { ...env, ...vars }));
export const page = async (path: string, vars: Partial<Env> = {}) => {
  const r = await req(path, {}, vars);
  return { status: r.status, headers: r.headers, html: await r.text() };
};
export const post = (path: string, body: unknown, headers: Record<string, string> = {}, vars: Partial<Env> = {}) =>
  req(path, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body), headers: { 'Content-Type': 'application/json', Origin: ORIGIN, ...headers } }, vars);
export const count = (table: string) => env.DB.prepare(`SELECT COUNT(*) n FROM ${table}`).first<number>('n');

export const SIZE = 100_000;
export async function seedMedia() {
  const bytes = Uint8Array.from({ length: SIZE }, (_, i) => i % 251);
  await Promise.all(['a/01/v1.mp4', 'a/02/v1.mp4', 'b/02/v1.mp4'].map((k) => env.MEDIA.put(k, bytes)));
}

/** Курс А: безплатен, платен, предстоящ. Курс Б: урок със същия адрес като в А. Курс В е скрит. */
export async function seed() {
  const course = env.DB.prepare('INSERT INTO courses (id, slug, title, subtitle, price_cents, is_published) VALUES (?, ?, ?, ?, 1990, ?)');
  const lesson = env.DB.prepare(`INSERT INTO lessons (id, course_id, slug, position, title, is_free, status, due_at, published_at, duration_s, video_key, sources_json)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 600, ?, '[{"type":"quran","ref":"Източник за проба"}]')`);
  await env.DB.batch([
    course.bind(1, 'a', 'Курс А', 'От едно до три', 1), course.bind(2, 'b', 'Курс Б', '', 1), course.bind(3, 'c', 'Скрит', '', 0),
    lesson.bind(11, 1, 'parvi', 1, 'Първи (мир на него)', 1, 'published', null, 'a/01/v1.mp4'),
    lesson.bind(12, 1, 'vtori', 2, 'Втори', 0, 'published', null, 'a/02/v1.mp4'),
    lesson.bind(13, 1, 'treti', 3, 'Трети', 0, 'upcoming', Date.UTC(2027, 2, 15, 12) / 1000, 'a/02/v1.mp4'),
    lesson.bind(21, 2, 'vtori', 1, 'Втори на Б', 0, 'published', null, 'b/02/v1.mp4'),
    lesson.bind(31, 3, 'taen', 1, 'Безплатен в скрит курс', 1, 'published', null, 'a/01/v1.mp4'),
  ]);
}
