import { env } from 'cloudflare:test';
import { beforeAll, beforeEach, expect, it } from 'vitest';
import { SIZE, req, seed, seedMedia } from './helpers';

beforeAll(seedMedia);
beforeEach(seed);
const get = (headers: Record<string, string> = {}, method = 'GET') => req('/video/a/parvi', { method, headers });

it.each([
  ['bytes=0-1', 0, 1], ['bytes=1000-1999', 1000, 1999], [`bytes=${SIZE - 10}-`, SIZE - 10, SIZE - 1],
  ['bytes=-500', SIZE - 500, SIZE - 1], [`bytes=0-${SIZE * 2}`, 0, SIZE - 1], [`bytes=-${SIZE * 2}`, 0, SIZE - 1],
])('206 за %s', async (range, from, to) => {
  const r = await get({ Range: range });
  expect([r.status, r.headers.get('Content-Range'), r.headers.get('Content-Length')]).toEqual([206, `bytes ${from}-${to}/${SIZE}`, `${to - from + 1}`]);
  const body = new Uint8Array(await r.arrayBuffer());
  expect([body.length, body[0], body.at(-1)]).toEqual([to - from + 1, from % 251, to % 251]);
});
it.each([`bytes=${SIZE}-`, 'bytes=-0', 'bytes=5-2'])('416 за %s', async (range) => {
  const r = await get({ Range: range });
  expect([r.status, r.headers.get('Content-Range')]).toEqual([416, `bytes */${SIZE}`]);
});
it.each<Record<string, string>>([{}, { Range: 'bytes=0-1,5-6' }, { Range: 'items=0-1' }])('200 целият файл за %j', async (h) => {
  const r = await get(h);
  expect([r.status, (await r.arrayBuffer()).byteLength, r.headers.get('Accept-Ranges')]).toEqual([200, SIZE, 'bytes']);
});
it('HEAD', async () => {
  const r = await get({}, 'HEAD');
  expect([r.status, r.headers.get('Content-Length'), (await r.arrayBuffer()).byteLength]).toEqual([200, `${SIZE}`, 0]);
});
it('If-Range: съвпада 206, сменен файл 200', async () => {
  const etag = (await env.MEDIA.head('a/01/v1.mp4'))!.httpEtag;
  const same = await get({ Range: 'bytes=0-9', 'If-Range': etag }); await same.arrayBuffer();
  const other = await get({ Range: 'bytes=0-9', 'If-Range': '"star"' }); await other.arrayBuffer();
  expect([same.status, other.status]).toEqual([206, 200]);
});

it('без вход: само безплатният излязъл урок от публикуван курс', async () => {
  const status = async (p: string) => { const r = await req(p, { headers: { Range: 'bytes=0-9' } }); await r.arrayBuffer(); return r.status; };
  expect(await Promise.all(['/video/a/parvi', '/video/a/vtori', '/video/a/treti', '/video/b/vtori', '/video/c/taen', '/video/a/nyama', '/video/nyama/parvi'].map(status)))
    .toEqual([206, 401, 401, 401, 404, 404, 404]);
});
it('отворен направо в раздел, адресът води при урока, а плейърът получава видеото', async () => {
  const tab = await req('/video/a/parvi', { headers: { 'Sec-Fetch-Dest': 'document' }, redirect: 'manual' });
  const player = await get({ 'Sec-Fetch-Dest': 'video', Range: 'bytes=0-9' }); await player.arrayBuffer();
  expect([tab.status, tab.headers.get('Location')]).toEqual([302, '/kursove/a/parvi']);
  expect([player.status, player.headers.get('Vary')]).toEqual([206, 'Sec-Fetch-Dest']);
  expect((await req('/video/a/vtori', { headers: { 'Sec-Fetch-Dest': 'document' }, redirect: 'manual' })).status).toBe(401);
});
it('„безплатен“ се мести от урок на урок (FR-02)', async () => {
  await env.DB.batch([env.DB.prepare('UPDATE lessons SET is_free = (id = 12) WHERE course_id = 1')]);
  const [one, two] = await Promise.all([req('/video/a/parvi'), req('/video/a/vtori')]);
  await Promise.all([one.arrayBuffer(), two.arrayBuffer()]);
  expect([one.status, two.status]).toEqual([401, 200]);
  expect(await (await req('/kursove/a')).text()).toContain('src="/video/a/vtori"');
});
