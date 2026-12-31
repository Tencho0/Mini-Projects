// node test/browser-order.mjs [папка за снимки]. Заявка, копиране, второ устройство и отказ в истински Chrome (FR-14 до FR-17, FR-31), с празна база и изкуствен Firebase.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { PROJECT, fakeFirebase } from './fake-firebase.mjs';

const PORT = 8796, BASE = `http://localhost:${PORT}`, STORE = '.wrangler/e2e-order', SHOTS = process.argv[2];
const WRANGLER = 'node_modules/wrangler/bin/wrangler.js', PASS = 'edna dulga parola', COURSE = '/kursove/ot-adem-do-yusuf', FORM = `${COURSE}/zayavka`;
const fb = await fakeFirebase();
rmSync(STORE, { recursive: true, force: true });
const must = (args) => { const r = spawnSync(process.execPath, args, { encoding: 'utf8' }); if (r.status !== 0) throw new Error(r.stderr || r.stdout); return r.stdout; };
const sql = (text) => must([WRANGLER, 'd1', 'execute', 'DB', '--local', '--persist-to', STORE, '--json', '--command', text]);
const t = Math.floor(Date.now() / 1000);
must(['scripts/build-client.mjs']);
must([WRANGLER, 'd1', 'migrations', 'apply', 'DB', '--local', '--persist-to', STORE]);
// Готови заявки в другите състояния на clara: платена, спряна, върната, изтекла.
const other = (id, code, status, right) => `INSERT INTO courses (id, slug, title, subtitle, price_cents, is_published, sales_open) VALUES (${id}, 'kurs-${id}', 'Курс ${id}', '', 1990, 1, 1);
  INSERT INTO orders (id, code, course_id, customer_id, payer_name, amount_cents, status, terms_version, consents_json, created_at, expires_at, paid_at, paid_cents, refunded_at, refunded_cents, refunded_by)
  VALUES (${id}, '${code}', ${id}, 9, 'Проба', 1990, '${status}', 'v', '[]', ${t - 20 * 86400}, ${t - 6 * 86400}, 1, 1990, 1, 1990, 'x');${right ? `
  INSERT INTO entitlements (customer_id, course_id, origin, order_id, reason, granted_by, granted_at, revoked_at) VALUES (9, ${id}, 'manual', ${id}, 'проба', 'x', 1, ${right});` : ''}`;
sql(`INSERT INTO courses (id, slug, title, subtitle, price_cents, is_published, sales_open) VALUES (1, 'ot-adem-do-yusuf', 'Историите на пророците, част I', 'От Адем до Юсуф', 1990, 1, 1);
  INSERT INTO lessons (course_id, slug, position, title, is_free, status, due_at, published_at, duration_s, video_key, sources_json) VALUES
  (1, 'adem', 1, 'Адем (мир на него)', 1, 'published', NULL, 1, 600, 'x', '[{"ref":"проба"}]'), (1, 'nuh', 2, 'Нух (мир на него)', 0, 'upcoming', ${t + 40 * 86400}, NULL, NULL, NULL, '[]');
  INSERT INTO customers (id, email, created_at) VALUES (9, 'clara@example.com', 1);
  ${other(2, '100008', 'paid', 'NULL')} ${other(3, '100016', 'paid', '5')} ${other(4, '100024', 'refunded', '5')} ${other(5, '100032', 'awaiting_payment')}`);
const server = spawn(process.execPath, [WRANGLER, 'dev', 'test/e2e-server.ts', '--port', String(PORT), '--persist-to', STORE, '--show-interactive-dev-session=false',
  '--var', `JWKS_B64:${btoa(JSON.stringify(fb.jwks))}`, '--var', `FAKE_FIREBASE:${fb.url}`, '--var', `FIREBASE_PROJECT_ID:${PROJECT}`, '--var', 'REGISTRATION_OPEN:1', '--var', 'ADMIN_GOOGLE_ID:1000',
  '--var', 'PAYEE_NAME:Проба Пробова', '--var', 'IBAN:BG00TEST00000000000000', '--var', 'REVOLUT_TAG:probaprobovapro1', '--var', 'BIC:TESTBGSF'],
{ stdio: ['ignore', 'pipe', 'pipe'] });
let output = '';
for (const s of [server.stdout, server.stderr]) s.on('data', (d) => { output += d; });
const stop = () => { if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(server.pid), '/t', '/f']); else server.kill(); fb.close(); };
for (let i = 0; ; i++) {
  if (await fetch(`${BASE}/vhod`).then((r) => r.ok, () => false)) break;
  if (i > 80) { stop(); throw new Error(`сайтът не тръгна\n${output}`); }
  await new Promise((r) => setTimeout(r, 500));
}

const browser = await chromium.launch({ channel: 'chrome' });
const errors = [];
for (const n of ['ana', 'boris', 'clara', 'dina']) fb.add(`${n}@example.com`, PASS);
async function device(name, options = {}) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, permissions: ['clipboard-read', 'clipboard-write'], ...options });
  await context.route('https://identitytoolkit.googleapis.com/**', fb.answer);
  await context.route('https://apis.google.com/**', () => {});
  if (name) { // бисквитката идва от сървъра, затова работи и без JavaScript
    const user = [...fb.users.values()].find((u) => u.email === `${name}@example.com`);
    const r = await fetch(`${BASE}/api/sesiya`, { method: 'POST', headers: { Origin: BASE, 'Content-Type': 'application/json' }, body: JSON.stringify({ id_token: await fb.token(user) }) });
    assert.equal(r.status, 204);
    const [cookie, value] = r.headers.get('set-cookie').split(';')[0].split('=');
    await context.addCookies([{ name: cookie, value, domain: 'localhost', path: '/', secure: true, httpOnly: true, sameSite: 'Lax' }]);
  }
  const page = await context.newPage();
  page.setDefaultTimeout(12_000);
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (/Content Security Policy|Refused/.test(m.text())) errors.push(m.text()); });
  return page;
}
const path = (page) => new URL(page.url()).pathname;
const heading = (page, text) => page.locator('h1:visible', { hasText: text }).waitFor();
const shot = async (page, name) => { if (SHOTS) { await page.waitForLoadState('load'); mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true }); } };
const focused = (page, id) => page.waitForFunction((x) => document.activeElement.id === x, id);
const clip = (page) => page.evaluate(() => navigator.clipboard.readText());
/** Tab, докато фокусът стигне елемента: без мишка всичко трябва да е достижимо. */
async function tabTo(page, selector) {
  for (let i = 0; i < 60; i++) { await page.keyboard.press('Tab'); if (await page.evaluate((s) => document.activeElement.matches(s), selector)) return; }
  throw new Error(`с Tab не се стига до ${selector}`);
}
const orders = (email) => JSON.parse(sql(`SELECT o.code, o.payer_name FROM orders o JOIN customers c ON c.id = o.customer_id WHERE c.email = '${email}'`))[0].results;
let code;

const tests = {
  async 'от курса през входа до заявката, копиране и второ устройство'() {
    const p = await device();
    await p.goto(BASE + COURSE);
    await p.click('.order >> nth=0'); await p.waitForURL('**/vhod?next=**');
    await p.fill('#im', 'ana@example.com'); await p.fill('#pa', PASS); await p.click('form[data-form=vhod] [data-send]');
    await heading(p, 'Заявка за курса'); assert.equal(path(p), FORM);
    assert.equal(await p.locator('input:checked').count(), 0); await shot(p, 'zayavka');
    await p.click('text=Поръчка със задължение'); await p.locator('#ime-e').waitFor(); await focused(p, 'ime'); await shot(p, 'zayavka-greshki');
    await p.fill('#ime', 'Ана Проба'); await p.check('#usl'); await p.click('text=Поръчка със задължение');
    await focused(p, 'god');
    assert.deepEqual([await p.inputValue('#ime'), await p.isChecked('#usl')], ['Ана Проба', true]);
    await p.check('#god'); await p.dblclick('text=Поръчка със задължение');
    await heading(p, 'Преведете 19,90'); code = path(p).split('/').pop();
    assert.deepEqual(orders('ana@example.com'), [{ code, payer_name: 'Ана Проба' }]);
    for (const [name, want] of [['Основание', code], ['IBAN', 'BG00TEST00000000000000'], ['Сума', '19,90'], ['Получател', 'Проба Пробова']]) {
      await p.click(`[aria-label="Копирай: ${name}"]`);
      await p.waitForFunction((l) => document.querySelector(`[aria-label="Копирай: ${l}"]`).textContent === 'Копирано', name);
      assert.equal(await clip(p), want);
    }
    await shot(p, 'moyata-zayavka');
    const b = await device('ana');
    await b.goto(BASE + FORM); await heading(b, 'Преведете'); assert.equal(path(b), `/zayavka/${code}`);
    await b.goto(`${BASE}/moite-kursove`); await b.click('text=Виж заявката'); await heading(b, 'Преведете');
    await b.goto(`${BASE}/profil`); await shot(b, 'profil'); await b.click('text=Виж данните за превод'); await heading(b, 'Преведете');
    const c = await device('boris'); await c.goto(`${BASE}/zayavka/${code}`); await heading(c, 'Не намираме такава заявка'); await shot(c, 'nyama');
  },
  async 'отказан клипборд: стойността се маркира и пише какво да се направи'() {
    const p = await device('ana'); await p.goto(`${BASE}/zayavka/${code}`);
    await p.evaluate(() => { navigator.clipboard.writeText = () => Promise.reject(new Error('не')); });
    await p.click('[aria-label="Копирай: Основание"]'); await p.locator('#said.say').waitFor();
    assert.equal(await p.evaluate(() => getSelection().toString().trim()), code);
  },
  async 'само с клавиатура: заявка, копиране, отказ'() {
    const p = await device('boris'); await p.goto(BASE + FORM);
    await tabTo(p, '#ime'); await p.keyboard.type('Борис Проба');
    for (const id of ['usl', 'god']) { await tabTo(p, `#${id}`); await p.keyboard.press('Space'); }
    await tabTo(p, '.pay form .btn'); await p.keyboard.press('Enter'); await heading(p, 'Преведете');
    const mine = path(p).split('/').pop();
    await tabTo(p, '[aria-label="Копирай: Основание"]'); await p.keyboard.press('Enter');
    await p.waitForFunction(() => document.getElementById('said').textContent === 'Копирано'); assert.equal(await clip(p), mine);
    await tabTo(p, 'footer a[href="/otkaz"]'); await p.keyboard.press('Enter'); await heading(p, 'Отказ от договора');
    assert.equal(await p.inputValue('#imeil'), 'boris@example.com');
    await tabTo(p, '#kod'); await p.keyboard.type(mine); await tabTo(p, '#ime'); await p.keyboard.type('Борис'); await p.keyboard.press('Enter');
    await heading(p, 'Потвърдете отказа'); await tabTo(p, 'button[value=potvardi]'); await p.keyboard.press('Enter'); await heading(p, 'Получихме отказа ви');
  },
  async 'без JavaScript: грешки, заявка, данни за превода, отказ'() {
    const p = await device('dina', { javaScriptEnabled: false }); await p.goto(BASE + FORM);
    await p.click('text=Поръчка със задължение'); assert.equal(await p.locator('.er:visible').count(), 3);
    await p.fill('#ime', 'Дина'); for (const id of ['usl', 'god']) await p.check(`#${id}`);
    await p.click('text=Поръчка със задължение'); await heading(p, 'Преведете');
    assert.equal(await p.locator('.cp:visible').count(), 0); assert.equal(await p.locator('#iban').textContent(), 'BG00 TEST 0000 0000 0000 00');
    const anon = await device(null, { javaScriptEnabled: false }); await anon.goto(`${BASE}/otkaz`);
    await anon.fill('#kod', 'не знам'); await anon.fill('#ime', 'Дина'); await anon.fill('#imeil', 'dina@example.com'); await anon.click('text=Продължи');
    await heading(anon, 'Потвърдете отказа'); await anon.click('text=Промени данните'); assert.equal(await anon.inputValue('#kod'), 'не знам');
    await anon.click('text=Продължи'); await anon.click('text=Потвърждавам отказа'); await heading(anon, 'Получихме отказа ви');
  },
  async 'подредба при 335 px и при 200% текст: нищо не излиза настрани, бутоните са поне 44 px'() {
    const p = await device('ana', { viewport: { width: 335, height: 740 } }), c = await device('clara', { viewport: { width: 335, height: 740 } }), e = await device('clara', { viewport: { width: 335, height: 740 } });
    const list = [[p, `/zayavka/${code}`, 'chaka'], [p, '/zayavka/000000', 'nyama'], [p, '/profil', 'profil'], [p, '/moite-kursove', 'moite'], [p, '/otkaz', 'otkaz'], [e, FORM, 'forma'], [e, '/kursove/kurs-2/zayavka', 'imate'],
      [c, '/zayavka/100008', 'gotova'], [c, '/zayavka/100016', 'spryana'], [c, '/zayavka/100024', 'varnata'], [c, '/zayavka/100032', 'otmenena']];
    const titles = { gotova: 'Достъпът е готов', spryana: 'Достъпът е спрян', varnata: 'Сумата е върната', otmenena: 'Заявката е отменена', imate: 'Вече имате този курс' };
    const check = async (page, name) => {
      await page.waitForLoadState('load'); // без стиловете няма какво да се мери
      const bad = await page.evaluate(() => {
        const out = [], width = document.documentElement.clientWidth;
        if (document.documentElement.scrollWidth > width) out.push(`страницата е ${document.documentElement.scrollWidth} от ${width}`);
        for (const x of document.querySelectorAll('main *')) { const r = x.getBoundingClientRect(); if (r.width && !x.closest('.skip, [hidden], video') && (r.right > width + 1 || r.left < -1)) out.push(`навън: ${x.tagName}.${x.className} ${x.textContent.slice(0, 20)}`); }
        for (const x of document.querySelectorAll('main .btn, main .cp, main .act, main .ch, main input[type=text], main input[type=email], main summary')) { const r = x.getBoundingClientRect(); if (r.width && !x.closest('[hidden]') && r.height < 43.5) out.push(`ниско ${Math.round(r.height)}: ${x.className} ${x.textContent.slice(0, 20)}`); }
        for (const x of document.querySelectorAll('.tr .v')) if (x.clientWidth < 4 * parseFloat(getComputedStyle(document.documentElement).fontSize)) out.push(`свито: ${x.textContent}`);
        return out.slice(0, 5);
      });
      if (bad.length) { await shot(page, `losho-${name}`); throw new Error(`${name}: ${bad.join(' | ')}`); }
    };
    for (const [page, url, name] of list) {
      await page.goto(BASE + url); if (titles[name]) await heading(page, titles[name]);
      await check(page, name); await shot(page, `335-${name}`);
      await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
      await check(page, `${name}-200`); await shot(page, `200-${name}`);
    }
    // Стъпките, до които се стига само с изпращане.
    await p.goto(`${BASE}/otkaz`); await p.click('text=Продължи'); await check(p, 'otkaz-greshki');
    await p.fill('#kod', 'не знам'); await p.fill('#ime', 'А'.repeat(60)); await p.fill('#imeil', `${'a'.repeat(50)}@example.com`); await p.click('text=Продължи');
    for (const [name, press] of [['potvardi', true], ['prieto', false]]) {
      await check(p, name); await p.evaluate(() => { document.documentElement.style.fontSize = '200%'; }); await check(p, `${name}-200`); await shot(p, `200-${name}`);
      if (press) await p.click('text=Потвърждавам отказа');
    }
    await heading(p, 'Получихме отказа ви');
  },
};

let failed = 0;
for (const [name, run] of Object.entries(tests)) {
  errors.length = 0;
  try { await run(); assert.deepEqual(errors, []); console.log('✓', name); } catch (e) { failed++; console.log(`✗ ${name}\n    ${String(e.message).split('\n').slice(0, 6).join('\n    ')}`); }
  await Promise.all(browser.contexts().map((c) => c.close()));
}
await browser.close();
stop();
process.exit(failed ? 1 : 0);
