// node test/browser-progress.mjs [папка за снимки]. Запис на мястото и продължаване в истински Chrome (FR-22), с празна база и изкуствен Firebase.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { PROJECT, fakeFirebase } from './fake-firebase.mjs';

const PORT = 8797, BASE = `http://localhost:${PORT}`, STORE = '.wrangler/e2e-progress', SHOTS = process.argv[2];
const WRANGLER = 'node_modules/wrangler/bin/wrangler.js', PASS = 'edna dulga parola', COURSE = 'ot-adem-do-yusuf';
const fb = await fakeFirebase();
rmSync(STORE, { recursive: true, force: true });
const must = (args) => { const r = spawnSync(process.execPath, args, { encoding: 'utf8' }); if (r.status !== 0) throw new Error(r.stderr || r.stdout); };
const sql = (text) => must([WRANGLER, 'd1', 'execute', 'DB', '--local', '--persist-to', STORE, '--command', text]);
const t = Math.floor(Date.now() / 1000);
must(['scripts/build-client.mjs']);
must([WRANGLER, 'd1', 'migrations', 'apply', 'DB', '--local', '--persist-to', STORE]);
const lesson = (course, n, slug, title, free, out) => `(${course}, '${slug}', ${n}, '${title} (мир на него)', ${free}, ${out ? `'published', NULL, ${t - 86400}, 60, 'proba.mp4'` : `'upcoming', ${t + 40 * 86400}, NULL, NULL, NULL`}, '[{"ref":"проба"}]')`;
sql(`INSERT INTO courses (id, slug, title, subtitle, price_cents, is_published, booklet_key) VALUES (1, '${COURSE}', 'Историите на пророците', 'От Адем до Юсуф', 1990, 1, 'k.pdf'), (2, 'vtori-kurs', 'Втори курс', '', 1990, 1, NULL);
  INSERT INTO lessons (course_id, slug, position, title, is_free, status, due_at, published_at, duration_s, video_key, sources_json) VALUES
  ${[lesson(1, 1, 'adem', 'Адем', 1, true), lesson(1, 2, 'idris', 'Идрис', 0, true), lesson(1, 3, 'nuh', 'Нух', 0, true), lesson(1, 4, 'hud', 'Худ', 0, false), lesson(2, 1, 'parvi', 'Салих', 0, true)].join()};
  INSERT INTO customers (id, email, created_at) VALUES (1, 'ana@example.com', 1), (2, 'dve@example.com', 1), (3, 'bez@example.com', 1);
  INSERT INTO entitlements (customer_id, course_id, origin, reason, granted_by, granted_at) VALUES (1, 1, 'manual', 'проба', 'x', 1), (2, 1, 'manual', 'проба', 'x', 1), (2, 2, 'manual', 'проба', 'x', 1);`);
must([WRANGLER, 'r2', 'object', 'put', 'shop-media-local/proba.mp4', '--file', 'seed/media/proba.mp4', '--content-type', 'video/mp4', '--jurisdiction', 'eu', '--local', '--persist-to', STORE]);
const server = spawn(process.execPath, [WRANGLER, 'dev', 'test/e2e-server.ts', '--port', String(PORT), '--persist-to', STORE, '--show-interactive-dev-session=false',
  '--var', `JWKS_B64:${btoa(JSON.stringify(fb.jwks))}`, '--var', `FAKE_FIREBASE:${fb.url}`, '--var', `FIREBASE_PROJECT_ID:${PROJECT}`, '--var', 'REGISTRATION_OPEN:1', '--var', 'ADMIN_GOOGLE_ID:1000'],
{ stdio: ['ignore', 'pipe', 'pipe'] });
let output = '';
for (const s of [server.stdout, server.stderr]) s.on('data', (d) => { output += d; });
const stop = () => { if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(server.pid), '/t', '/f']); else server.kill(); fb.close(); };
for (let i = 0; ; i++) {
  if (await fetch(`${BASE}/vhod`).then((r) => r.ok, () => false)) break;
  if (i > 80) { stop(); throw new Error(`сайтът не тръгна\n${output}`); }
  await new Promise((r) => setTimeout(r, 500));
}

const browser = await chromium.launch({ channel: 'chrome', args: ['--autoplay-policy=no-user-gesture-required'] });
const errors = [], URL_NUH = `${BASE}/kursove/${COURSE}/nuh`;
const users = new Map(['ana', 'dve', 'bez'].map((n) => [n, fb.add(`${n}@example.com`, PASS)]));
users.set('admin', fb.add('admin@example.com', PASS, true, '1000'));
/** Ново устройство: отделни бисквитки. saves събира записите на мястото. */
async function device(name, width = 390) {
  const context = await browser.newContext({ viewport: { width, height: 844 } });
  const page = await context.newPage(), saves = [];
  page.setDefaultTimeout(12_000);
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (/Content Security Policy|Refused/.test(m.text())) errors.push(m.text()); });
  page.on('request', (r) => { if (r.url().includes('/api/progress/')) saves.push(r.postDataJSON().position_s); });
  if (name) {
    await page.goto(`${BASE}/pomosht`);
    const id_token = await fb.token(users.get(name));
    assert.equal(await page.evaluate(async (tok) => (await fetch('/api/sesiya', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id_token: tok }) })).status, id_token), 204);
  }
  return { page, saves };
}
const time = (page) => page.evaluate(() => document.querySelector('video').currentTime);
const plays = (page, from) => page.waitForFunction((f) => { const v = document.querySelector('video'); return !v.paused && v.readyState > 2 && v.currentTime > f; }, from);
const saved = (page) => page.waitForResponse((r) => r.url().includes('/api/progress/') && r.status() === 204);
const seek = (page, s) => page.evaluate((x) => { document.querySelector('video').currentTime = x; }, s);
const pause = (page) => page.evaluate(() => document.querySelector('video').pause());

const tests = {
  async 'пауза записва мястото, а друго устройство продължава оттам (FR-22)'() {
    const a = await device('ana'); await a.page.goto(URL_NUH);
    await a.page.click('#play'); await plays(a.page, 0.3);
    await seek(a.page, 25); await plays(a.page, 25.3);
    const done = saved(a.page); await pause(a.page); await done;
    const at = a.saves.at(-1);
    assert.ok(at >= 25 && at <= 30, `записа ${a.saves}`);
    const b = await device('ana'); await b.page.goto(`${BASE}/moite-kursove`);
    await b.page.click(`text=Продължи от 00:${at}`); await b.page.waitForURL(URL_NUH);
    await b.page.click('#play'); await plays(b.page, 1);
    const now = await time(b.page);
    assert.ok(now >= at && now < at + 5, `продължи от ${now}, а записаното е ${at}`);
  },
  async 'само отваряне и скриване не записва нищо'() {
    const { page, saves } = await device('ana'); await page.goto(URL_NUH);
    await page.evaluate(() => { Object.defineProperty(document, 'hidden', { value: true }); document.dispatchEvent(new Event('visibilitychange')); });
    await new Promise((r) => setTimeout(r, 400));
    assert.deepEqual(saves, []);
  },
  async 'скриване на страницата записва, а същото място не се праща пак'() {
    const { page, saves } = await device('ana'); await page.goto(`${BASE}/kursove/${COURSE}/idris`);
    await page.click('#play'); await plays(page, 0.3); await seek(page, 12); await plays(page, 12.2);
    const n = saves.length;
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { value: true });
      document.dispatchEvent(new Event('visibilitychange')); document.dispatchEvent(new Event('visibilitychange'));
    });
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(saves.length, n + 1, saves.join());
  },
  async 'записва и на 30 секунди гледане, не по-често'() {
    const { page, saves } = await device('ana'); await page.goto(`${BASE}/kursove/${COURSE}/adem`);
    await page.click('#play'); await plays(page, 0.3);
    await new Promise((r) => setTimeout(r, 32_000));
    assert.ok(saves.length >= 1 && saves.length <= 2, saves.join());
    assert.ok(saves.at(-1) >= 20, saves.join());
  },
  async 'прекъсване преди началото пази записаното място'() {
    const { page } = await device('ana');
    const off = (r) => r.abort(); await page.route('**/video/**', off);
    await page.goto(URL_NUH); const from = Number(await page.getAttribute('#player', 'data-start'));
    assert.ok(from >= 25);
    await page.click('#play'); await page.locator('#broke').waitFor();
    await page.unroute('**/video/**', off); await page.click('#retry'); await plays(page, 1);
    const now = await time(page); assert.ok(now >= from && now < from + 5, `${now}`);
  },
  async 'изгледан урок започва отначало'() {
    const { page } = await device('ana'); await page.goto(URL_NUH);
    await page.click('#play'); await plays(page, 1); await seek(page, 57);
    const done = saved(page); await page.waitForFunction(() => document.querySelector('video').ended); await done;
    await page.reload(); await page.getByText('Гледай пак').waitFor();
    await page.click('#play'); await plays(page, 0.2); assert.ok(await time(page) < 5);
  },
  async 'браузър, който пренебрегва първото превъртане (Safari), пак стига до мястото и не го презаписва'() {
    const { page, saves } = await device('ana'); await page.goto(`${BASE}/kursove/${COURSE}/idris`);
    const from = Number(await page.getAttribute('#player', 'data-start')); assert.ok(from >= 10);
    await page.evaluate(() => {
      const real = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'currentTime'); let skip = 2;
      Object.defineProperty(document.querySelector('video'), 'currentTime', { get() { return real.get.call(this); }, set(x) { if (skip-- <= 0) real.set.call(this, x); } });
    });
    await page.click('#play'); await plays(page, from - 1); await pause(page); await new Promise((r) => setTimeout(r, 300));
    assert.ok(saves.every((s) => s >= from - 1), `записа ${saves}, а мястото беше ${from}`);
  },
  async 'изтекъл вход: страницата обяснява, вместо да твърди, че връзката е прекъснала'() {
    const { page } = await device('ana'); await page.goto(URL_NUH);
    await page.context().clearCookies();
    await page.click('#play'); await page.locator('#broke').waitFor(); await page.click('#retry');
    await page.getByText('Този урок е част от курса').waitFor();
    const b = await device('ana'); await b.page.goto(URL_NUH); await b.page.click('#play'); await plays(b.page, 1);
    await b.page.context().clearCookies(); await pause(b.page);
    await b.page.getByText('Този урок е част от курса').waitFor();
  },
  async 'посетител: безплатният урок тръгва и не пипа прогреса'() {
    const { page, saves } = await device(null); await page.goto(`${BASE}/kursove/${COURSE}/adem`);
    await page.click('#play'); await plays(page, 0.5); await pause(page);
    await new Promise((r) => setTimeout(r, 300));
    assert.deepEqual(saves, []); assert.equal(await page.locator('#cnt').isVisible(), true);
  },
  async 'екраните се побират на 335 px и при текст 200%, а целите за пръст са поне 44 px'() {
    const wrong = [];
    for (const [who, path, name] of [['ana', '/moite-kursove', 'moite'], ['dve', '/moite-kursove', 'dva-kursa'], ['bez', '/moite-kursove', 'prazno'], ['admin', '/moite-kursove', 'admin'],
      ['ana', '/profil', 'profil'], ['ana', `/kursove/${COURSE}/idris`, 'urok'], ['ana', `/kursove/${COURSE}/hud`, 'predstoyasht'], ['bez', `/knizhka/${COURSE}`, 'knizhka']]) {
      for (const [width, zoom] of [[335, 1], [335, 2], [1280, 1]]) {
        const { page } = await device(who, width); await page.goto(BASE + path);
        if (zoom > 1) await page.addStyleTag({ content: 'html{font-size:200%}' }).catch(() => page.evaluate(() => { document.documentElement.style.fontSize = '200%'; }));
        const r = await page.evaluate(() => ({
          over: document.documentElement.scrollWidth - innerWidth,
          small: [...document.querySelectorAll('header a, main a, main button')].filter((e) => e.checkVisibility() && !e.closest('p:not(.gap2,.prev,.acts)') && e.getBoundingClientRect().height < 44).map((e) => `${e.textContent.trim()} ${Math.round(e.getBoundingClientRect().height)}`),
        }));
        if (r.over > 0) wrong.push(`${name} ${width}/${zoom}: излиза с ${r.over}px`);
        if (zoom === 1 && r.small.length) wrong.push(`${name} ${width}: ${r.small.join('; ')}`);
        if (SHOTS) { mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: `${SHOTS}/${name}-${width}-${zoom}.png`, fullPage: true }); }
        await page.context().close();
      }
    }
    errors.length = 0; // CSP отказва стила за увеличението, това е от пробата
    assert.deepEqual(wrong, []);
  },
};

let failed = 0;
for (const [name, run] of Object.entries(tests)) {
  errors.length = 0;
  try { await run(); assert.deepEqual(errors, []); console.log('✓', name); } catch (e) { failed++; console.log(`✗ ${name}\n    ${String(e.message).split('\n').slice(0, 40).join('\n    ')}`); }
  await Promise.all(browser.contexts().map((c) => c.close()));
}
await browser.close();
stop();
process.exit(failed ? 1 : 0);
