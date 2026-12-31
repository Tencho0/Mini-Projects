import { env } from 'cloudflare:test';
import { beforeEach, expect, it } from 'vitest';
import { nightly } from '../worker/domain/cleanup';
import { harness, seed, seedMedia } from './helpers';

beforeEach(async () => { await seed(); await seedMedia(); await env.DB.prepare('UPDATE courses SET sales_open = 1').run(); });
const GOOGLE = { uid: 'uid-admin', email: 'admin@example.com', provider: 'google.com', googleId: '1000' };
const DAY = 86400;
const ORDER = { ime: 'Ана Проба', usl: '1', god: '1', vednaga: '1' };

async function people() {
  const h = harness();
  let ana = await h.login(), admin = await h.login(GOOGLE);
  const html = async (path: string, who = ana) => (await h.req(path, {}, who)).text();
  const watch = async () => { const r = await h.req('/video/a/vtori', { headers: { Range: 'bytes=0-9' } }, ana); await r.arrayBuffer(); return r.status; };
  /** Човекът поръчва, после администраторът намира заявката по кода от банковото извлечение. */
  const order = async () => {
    const code = (await h.form('/kursove/a/zayavka', ORDER, ana)).headers.get('Location')!.split('/').pop()!;
    const found = (await h.req(`/admin/zayavki?q=${code}`, {}, admin)).headers.get('Location')!;
    return { code, id: found.split('/').pop()! };
  };
  const act = async (id: string, what: string, data: Record<string, string>) => (await h.form(`/admin/orders/${id}/${what}`, data, admin)).headers.get('Location');
  const later = async (s: number) => { h.state.now += s; ana = await h.login(); admin = await h.login(GOOGLE); };
  const stats = async () => (await (await h.req('/admin/statistika?period=dnes', {}, admin)).text()).match(/<strong>([^<]+)<\/strong>/g)!.map((s) => s.replace(/<[^>]+>|\u00a0/g, ''));
  return { h, html: (p: string) => html(p, ana), adminHtml: (p: string) => html(p, admin), watch, order, act, later, stats };
}

it('целият път: заявка, плащане, гледане, отказ, връщане, спрян достъп', async () => {
  const p = await people(), { code, id } = await p.order();
  expect(await p.html(`/zayavka/${code}`)).toContain('Преведете 19,90'); expect(await p.watch()).toBe(403);

  expect(await p.act(id, 'paid', { amount: '19,90', day: '2027-01-15', ref: 'ab 12' })).toContain('ok=plateno');
  expect(await p.html(`/zayavka/${code}`)).toContain('Достъпът е готов'); expect(await p.watch()).toBe(206);
  expect(await p.html('/moite-kursove')).toContain('Курс А'); expect(await p.stats()).toEqual(['19,90€', '0,00€', '19,90€']);

  const w = await p.h.form('/otkaz', { kod: code, ime: 'Ана Проба', imeil: 'ana@example.com', stapka: 'potvardi' });
  expect(await w.text()).toContain('Получихме отказа ви'); expect(await p.adminHtml('/admin')).toContain(`/admin/zayavki/${id}`);
  expect(await p.watch()).toBe(206); // отказът сам не спира нищо: решава човек

  expect(await p.act(id, 'refund', { amount: '19,90', day: '2027-01-15', note: 'Отказ' })).toContain('ok=varnato');
  expect(await p.html(`/zayavka/${code}`)).toContain('Сумата е върната'); expect(await p.watch()).toBe(403);
  expect(await p.stats()).toEqual(['19,90€', '19,90€', '0,00€']);
  expect((await p.order()).code).not.toBe(code); // може да поръча отново
});

it('закъснял превод: нощната задача отменя заявката, а плащането пак отваря курса', async () => {
  const p = await people(), { code, id } = await p.order();
  await p.later(16 * DAY);
  expect((await nightly(env.DB, p.h.state.now)).cancelled).toBe(1);
  expect(await p.html(`/zayavka/${code}`)).toContain('Заявката е отменена');
  expect(await p.act(id, 'paid', { amount: '19,90', day: '2027-01-31' })).toContain('ok=plateno');
  expect(await p.watch()).toBe(206);
  await p.later(61 * DAY); // името се трие, а достъпът остава
  expect((await nightly(env.DB, p.h.state.now)).names).toBe(1);
  expect(await p.watch()).toBe(206);
});
