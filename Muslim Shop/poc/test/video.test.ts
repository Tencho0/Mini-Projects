import { env } from 'cloudflare:test';
import { beforeAll, beforeEach, expect, it } from 'vitest';
import { SIZE, harness, seed, seedMedia } from './helpers';

beforeAll(seedMedia);
beforeEach(seed);
const get = (headers: Record<string, string> = {}, method = 'GET') => harness().req('/video/a1', { method, headers });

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
