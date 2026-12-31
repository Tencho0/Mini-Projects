import { env } from 'cloudflare:test';
import { beforeEach, expect, it } from 'vitest';
import { salesSql } from '../scripts/sales-sql.mjs';
import { harness, seed } from './helpers';

beforeEach(seed);
const FORM = { ime: 'Ана Проба', usl: '1', god: '1', vednaga: '1' };
const run = (open: boolean, slug?: string) => env.DB.prepare(salesSql(open, slug)).all<{ slug: string }>().then((r) => r.results.map((x) => x.slug));

it('отваря само посочения курс, а спирането е за всички и веднага', async () => {
  const h = harness(), ana = await h.login(), order = async (kurs: string) => (await h.form(`/kursove/${kurs}/zayavka`, FORM, ana)).status;
  expect(await run(true, 'a')).toEqual(['a']); expect([await order('a'), await order('b')]).toEqual([303, 409]);
  await run(true, 'b'); expect((await run(false)).length).toBeGreaterThan(1);
  expect(await order('b')).toBe(409);
  expect((await h.req('/zayavka/' + (await env.DB.prepare('SELECT code FROM orders').first('code')), {}, ana)).status).toBe(200); // подадената остава
});
it('първото отваряне се помни', async () => {
  await run(true, 'a'); await env.DB.prepare("UPDATE courses SET sales_opened_at = 5 WHERE slug = 'a'").run();
  await run(false); await run(true, 'a');
  expect(await env.DB.prepare("SELECT sales_opened_at FROM courses WHERE slug = 'a'").first('sales_opened_at')).toBe(5);
});
it('отваряне без курс и чужд текст в адреса се отказват', () => {
  expect(() => salesSql(true)).toThrow(/посочете/);
  for (const bad of ["a' OR 1=1 --", '', 'А']) expect(() => salesSql(false, bad)).toThrow(/адресът/);
});
