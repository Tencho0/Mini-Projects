import { expect, it } from 'vitest';
import raw from '../wrangler.jsonc?raw';
import { problems } from '../scripts/preflight.mjs';

const config = () => JSON.parse(raw.replace(/("(?:[^"\\]|\\.)*")|\/\/.*$/gm, (_, s) => s ?? ''));
const texts = { legalText: 'Готов текст', seedText: '{}' };
const ID = (n: number) => `${n}2345678-1234-1234-1234-123456789abc`;
function ready() {
  const c = config();
  c.env.staging.d1_databases[0].database_id = ID(1); c.env.production.d1_databases[0].database_id = ID(2);
  Object.assign(c.env.production.vars, { CONTACT_EMAIL: 'pomosht@sait.test', FIREBASE_PROJECT_ID: 'istinski', FIREBASE_API_KEY: 'k' });
  return c;
}
type Config = ReturnType<typeof ready>;

it('попълнената конфигурация минава и за двете среди', () => {
  expect(problems(ready(), 'staging', texts)).toEqual([]);
  expect(problems(ready(), 'production', texts)).toEqual([]);
});
it('днешната конфигурация може и за двете среди', () => {
  expect(problems(config(), 'staging', texts)).toEqual([]);
  expect(problems(config(), 'production', texts)).toEqual([]);
});
it.each<[string, (c: Config) => void, RegExp]>([
  ['чужд акаунт', (c) => { c.account_id = '0'.repeat(32); }, /акаунтът/],
  ['обща база', (c) => { c.env.production.d1_databases[0].database_id = ID(1); }, /една и съща база/],
  ['общо хранилище', (c) => { c.env.production.r2_buckets[0].bucket_name = 'shop-media-staging'; }, /същото? хранилище|едно и също/],
  ['пробен Firebase', (c) => { c.env.production.vars.FIREBASE_PROJECT_ID = 'istorii-proba'; }, /Firebase/],
  ['примерен имейл', (c) => { c.env.production.vars.CONTACT_EMAIL = 'pomosht@example.com'; }, /примерен/],
  ['грешен STAGE', (c) => { c.env.production.vars.STAGE = 'staging'; }, /STAGE/],
  ['Revolut в публичния файл', (c) => { c.env.production.vars.REVOLUT_TAG = 'proba'; }, /REVOLUT_TAG/],
  ['IBAN в публичния файл', (c) => { c.env.production.vars.IBAN = 'BG'; }, /IBAN/],
])('отказва: %s', (_n, breakIt, reason) => {
  const c = ready(); breakIt(c);
  expect(problems(c, 'production', texts).join()).toMatch(reason);
});
it('примерен курс спира истинския сайт, а черновите спират регистрацията и продажбите', () => {
  const draft = { legalText: 'Чернова от', seedText: '{}' }, open = ready();
  open.env.production.vars.REGISTRATION_OPEN = '1';
  expect(problems(ready(), 'production', { ...draft, seedText: 'Примерни източници' }).join()).toMatch(/примерно съдържание/);
  expect(problems(ready(), 'production', draft)).toEqual([]);
  expect(problems(ready(), 'production', { ...draft, sales: true }).join()).toMatch(/чернови/);
  expect(problems(open, 'production', draft).join()).toMatch(/чернови/);
  expect(problems(ready(), 'staging', draft)).toEqual([]);
});
