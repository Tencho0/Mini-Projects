import { env } from 'cloudflare:test';
import { createApp } from '../worker/app';
import type { Env } from '../worker/env';

export const ORIGIN = 'https://sait.test';
export const NOW = 1_800_000_000; // 15.01.2027
const app = createApp({ now: () => NOW });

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
