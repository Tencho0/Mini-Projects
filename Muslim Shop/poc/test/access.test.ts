import { env } from 'cloudflare:test';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { canWatch } from '../src/domain/access';
import { harness, seed, seedMedia } from './helpers';

beforeAll(seedMedia);
beforeEach(seed);
const user = { customerId: 1, isAdmin: false };

describe('canWatch', () => {
  const base = { lessonPublished: true, coursePublished: true, isFree: false, hasActiveRight: false };
  it.each([
    ['безплатен, посетител', null, { isFree: true }, true],
    ['безплатен, с право', user, { isFree: true, hasActiveRight: true }, true],
    ['безплатен, без право', user, { isFree: true }, true],
    ['платен, посетител', null, {}, false],
    ['платен, с право', user, { hasActiveRight: true }, true],
    ['платен, без право', user, {}, false],
    ['предстоящ, посетител', null, { lessonPublished: false, isFree: true }, false],
    ['предстоящ, с право', user, { lessonPublished: false, hasActiveRight: true }, false],
    ['предстоящ, без право', user, { lessonPublished: false }, false],
    ['скрит курс', user, { coursePublished: false, isFree: true, hasActiveRight: true }, false],
    ['администратор преглежда', { customerId: 9, isAdmin: true }, { lessonPublished: false, coursePublished: false }, true],
  ] as const)('%s', (_n, viewer, over, expected) => expect(canWatch(viewer, { ...base, ...over })).toBe(expected));
});

const get = (h: ReturnType<typeof harness>, slug: string, cookie?: string) =>
  h.req(`/video/${slug}`, { headers: { Range: 'bytes=0-9' } }, cookie).then(async (r) => { await r.arrayBuffer(); return r.status; });

describe('видео и права през HTTP', () => {
  it('без вход: само безплатният урок', async () => {
    const h = harness();
    expect(await get(h, 'a1')).toBe(206);
    expect(await get(h, 'a2')).toBe(401);
    expect(await get(h, 'a3')).toBe(401);
    expect(await get(h, 'c1')).toBe(404);
    expect(await get(h, 'nyama')).toBe(404);
  });

  it('администраторът дава и отнема; двата курса са независими', async () => {
    const h = harness();
    const ana = await h.login();
    const admin = await h.login({ uid: 'uid-admin', email: 'admin@example.com', provider: 'google.com', googleId: '1000' });
    const id = (await env.DB.prepare("SELECT id FROM customers WHERE email = 'ana@example.com'").first<number>('id'))!;
    expect(await get(h, 'a2', ana)).toBe(403);
    for (const course of ['1', '2', '1']) expect((await h.form('/admin/grant', { customer: `${id}`, course }, admin)).status).toBe(303);
    expect(await env.DB.prepare('SELECT count(*) n FROM entitlements').first('n')).toBe(2);
    expect([await get(h, 'a2', ana), await get(h, 'b2', ana), await get(h, 'a3', ana)]).toEqual([206, 206, 403]);
    await h.form('/admin/revoke', { customer: `${id}`, course: '1' }, admin);
    expect([await get(h, 'a2', ana), await get(h, 'b2', ana), await get(h, 'a1', ana)]).toEqual([403, 206, 206]);
    expect(await env.DB.prepare('SELECT revoked_by FROM entitlements WHERE course_id = 1').first('revoked_by')).toBe('admin@example.com');
    expect(await get(h, 'a3', admin)).toBe(206);
  });
});
