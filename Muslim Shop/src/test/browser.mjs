// npm run test:browser, докато върви npm run dev. Ползва инсталирания Chrome.
// Покрива онова, което тестовете на сървъра не виждат: плейъра и „Не ме брой“.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

const BASE = process.argv[2] ?? 'http://127.0.0.1:8787', COURSE = '/kursove/ot-adem-do-yusuf';
const browser = await chromium.launch({ channel: 'chrome', args: ['--autoplay-policy=no-user-gesture-required'] });
// Видеото идва от файла, за да не претоварват десетките прекъсвания локалния сървър. Подаването му се пробва в video.test.ts.
const VIDEO = readFileSync('seed/media/proba.mp4');
function serveVideo(route) {
  const [, from, to] = /bytes=(\d+)-(\d*)/.exec(route.request().headers().range ?? 'bytes=0-');
  const start = Number(from), end = Math.min(to ? Number(to) : Infinity, start + 999_999, VIDEO.length - 1);
  return route.fulfill({ status: 206, body: VIDEO.subarray(start, end + 1), headers: {
    'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes', 'Content-Range': `bytes ${start}-${end}/${VIDEO.length}`,
  } }).catch(() => {});
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function open(path, { events = () => 204 } = {}) {
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  page.setDefaultTimeout(12_000);
  const log = [], errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // Нищо не се записва в базата: отговаряме вместо сървъра.
  await page.route('**/api/**', async (route) => {
    const kind = route.request().url().endsWith('optout') ? 'optout' : 'event', body = route.request().postDataJSON();
    log.push({ kind, ...body });
    const status = await events(kind, body);
    await (status ? route.fulfill({ status }) : route.abort()).catch(() => {});
  });
  await page.route('**/video/**', serveVideo);
  await page.goto(BASE + path);
  return { page, log, errors, names: () => log.map((e) => (e.kind === 'optout' ? 'optout' : e.name + (e.pct ?? ''))) };
}
const time = (page) => page.evaluate(() => document.querySelector('video').currentTime);
const shown = (page, id) => page.evaluate((i) => !document.getElementById(i).hidden, id);

const tests = {
  async 'превъртане без мрежа, после „Опитай пак“ продължава от избраното място (FR-05)'() {
    const { page } = await open(COURSE);
    await page.click('#play');
    await page.waitForFunction(() => document.querySelector('video').currentTime > 0.5);
    const offline = (r) => r.abort();
    await page.route('**/video/**', offline);
    await page.evaluate(() => { const v = document.querySelector('video'); v.currentTime = 52; v.dispatchEvent(new Event('error')); });
    assert.equal(await shown(page, 'broke'), true);
    assert.equal(await shown(page, 'stuck'), true, 'съветът за друг браузър е на страницата на курса');
    await page.unroute('**/video/**', offline);
    await page.click('#retry');
    await page.waitForFunction(() => { const v = document.querySelector('video'); return !v.paused && v.readyState > 2 && v.currentTime > 1; });
    const t = await time(page);
    assert.ok(t >= 50 && t <= 57, `продължи от ${t}`);
  },
  async 'двадесет и пет прекъсвания не спират „Опитай пак“'() {
    const { page } = await open(COURSE);
    await page.click('#play');
    await page.waitForFunction(() => document.querySelector('video').currentTime > 0.3);
    // Грешката и натискането са в една стъпка: иначе видеото понякога тръгва само и скрива бутона, както трябва.
    for (let i = 0; i < 25; i++) {
      await page.evaluate(() => { document.querySelector('video').dispatchEvent(new Event('error')); document.getElementById('retry').click(); });
      await wait(60);
    }
    await page.waitForFunction(() => document.getElementById('broke').hidden && !document.querySelector('video').paused);
  },
  async 'превъртане до края не е гледане, а повторно събитие не се праща'() {
    const { page, names } = await open(COURSE);
    await page.click('#play');
    await page.waitForFunction(() => document.querySelector('video').currentTime > 0.5);
    await page.evaluate(() => { document.querySelector('video').currentTime = 57; });
    await page.waitForFunction(() => document.querySelector('video').ended, null, { timeout: 15000 });
    assert.ok(!names().some((n) => /free_(progress|completed)/.test(n)), names().join());
    assert.equal(names().filter((n) => n === 'free_started').length, 1);
    assert.equal(names().filter((n) => n === 'page_viewed').length, 1);
  },
  async '„Не ме брой“, друга страница и „Назад“: старият номер не се праща пак (FR-34)'() {
    // Без прихващане: то изключва кеша на браузъра, а точно той връща старата страница. Събитията отиват в локалната база.
    const page = await (await browser.newContext()).newPage(), sent = [];
    page.setDefaultTimeout(12_000);
    page.on('request', (r) => { if (r.url().includes('/api/')) sent.push(r.postDataJSON().view_id); });
    await page.goto(BASE + COURSE);
    await page.click('#cnt button');
    await page.waitForFunction(() => document.querySelector('#cnt').textContent.includes('Няма да броим'));
    const id = sent.at(-1), before = sent.length;
    await page.goto(`${BASE}/za-nas`);
    await page.goBack();
    await wait(800);
    assert.ok(sent.length > before, 'след „Назад“ няма ново отваряне');
    assert.ok(!sent.slice(before).includes(id), 'същият номер след отказ');
  },
  async 'отказът тръгва веднага, дори когато събитие още пътува, и може да се повтори при грешка'() {
    let release, fail = true;
    const held = new Promise((r) => { release = r; });
    const { page, names } = await open(COURSE, { events: async (kind) => { if (kind === 'event') { await held; return 204; } return fail ? 0 : 204; } });
    await page.click('#cnt button');
    await wait(300);
    assert.ok(names().includes('optout'), 'отказът чака събитието');
    release();
    await page.waitForFunction(() => document.querySelector('#cnt button')?.textContent === 'Опитай пак');
    fail = false;
    await page.click('#cnt button');
    await page.waitForFunction(() => document.querySelector('#cnt').textContent.includes('Няма да броим'));
  },
  async 'разделите се броят след секунда на екрана, бързото превъртане не, а въпросът само при отваряне'() {
    const { page, log } = await open(COURSE);
    const seen = (n) => log.filter((e) => e.name === n).map((e) => e.code);
    await page.evaluate(() => scrollTo({ top: document.body.scrollHeight, behavior: 'instant' })); // минава през всичко наведнъж
    await wait(1600);
    assert.deepEqual(seen('section_seen'), ['vaprosi']);
    await page.evaluate(() => document.querySelector('[data-sec=uroci]').scrollIntoView({ behavior: 'instant' }));
    await wait(1600);
    assert.deepEqual(seen('section_seen'), ['vaprosi', 'uroci']);
    const q = page.locator('details[data-q=deca] summary');
    await q.click(); await q.click(); await q.click();
    assert.deepEqual(seen('faq_opened'), ['deca']);
  },
  async 'видеото няма опция за сваляне, а адресът му води при урока'() {
    // Без прихващане: и кешът на браузъра не бива да покаже файла.
    const page = await (await browser.newContext()).newPage();
    page.setDefaultTimeout(12_000);
    await page.goto(`${BASE}${COURSE}?s=test`);
    await page.click('#play');
    await page.waitForFunction(() => document.querySelector('video').currentTime > 0.3);
    const [src, list, menu] = await page.evaluate(() => {
      const v = document.querySelector('video');
      return [v.src, v.controlsList.value, v.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))];
    });
    assert.deepEqual([list, menu], ['nodownload', false]);
    await page.goto(src);
    assert.match(new URL(page.url()).pathname, /^\/kursove\/ot-adem-do-yusuf\/./);
  },
  async 'източникът върви към следващата страница, пробните отваряния не пращат нищо'() {
    const a = await open('/?s=tt-bio');
    assert.equal(await a.page.getAttribute('.side .btn', 'href'), `${COURSE}?s=tt-bio`);
    const b = await open('/?s=test');
    await b.page.click('.side .btn');
    await b.page.waitForURL(/s=test/);
    await wait(500);
    assert.deepEqual(b.log, []);
  },
};

// Един след друг: шест страници с видео наведнъж правят резултата случаен на по-слаб компютър.
let failed = 0;
for (const [name, run] of Object.entries(tests)) {
  try { await run(); console.log('✓', name); } catch (e) { failed++; console.log(`✗ ${name}\n    ${String(e.message).split('\n')[0]}`); }
  await Promise.all(browser.contexts().map((c) => c.close()));
}
await browser.close();
process.exit(failed ? 1 : 0);
