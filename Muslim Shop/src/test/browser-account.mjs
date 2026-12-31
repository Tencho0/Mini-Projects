// npm run test:account. Пълният път на акаунта в истински Chrome: сам пуска сайта с празна база и изкуствен Firebase.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { PROJECT, fakeFirebase } from './fake-firebase.mjs';

const PORT = 8798, BASE = `http://localhost:${PORT}`, STORE = '.wrangler/e2e', SHOTS = process.argv[2];
const WRANGLER = 'node_modules/wrangler/bin/wrangler.js', PASS = 'edna dulga parola';
const fb = await fakeFirebase();
rmSync(STORE, { recursive: true, force: true });
const must = (args) => { const r = spawnSync(process.execPath, args, { encoding: 'utf8' }); if (r.status !== 0) throw new Error(r.stderr || r.stdout); };
must(['scripts/build-client.mjs']);
must([WRANGLER, 'd1', 'migrations', 'apply', 'DB', '--local', '--persist-to', STORE]);
must([WRANGLER, 'd1', 'execute', 'DB', '--local', '--persist-to', STORE, '--command',
  "INSERT INTO courses (id, slug, title, subtitle, price_cents, is_published) VALUES (1, 'ot-adem-do-yusuf', 'Историите на пророците', 'От Адем до Юсуф', 1990, 1); INSERT INTO lessons (course_id, slug, position, title, is_free, status, published_at, duration_s, video_key, sources_json) VALUES (1, 'adem', 1, 'Адем (мир на него)', 1, 'published', 1, 600, 'x', '[{\"ref\":\"проба\"}]')"]);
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

const browser = await chromium.launch({ channel: 'chrome' });
const errors = [];
async function device(options = {}) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, ...options });
  await context.route('https://identitytoolkit.googleapis.com/**', fb.answer);
  // Не отговаря никога: входът с парола не бива да чака кода на Google.
  await context.route('https://apis.google.com/**', () => {});
  const page = await context.newPage();
  page.setDefaultTimeout(12_000);
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (/Content Security Policy|Refused/.test(m.text())) errors.push(m.text()); });
  // Паролата не бива да се появи в заявка към нас.
  page.on('request', (r) => { if (r.url().startsWith(BASE) && /parola/.test(decodeURIComponent(r.postData() ?? ''))) errors.push(`парола към ${r.url()}`); });
  return page;
}
const at = (page) => { const u = new URL(page.url()); return u.pathname + u.search; };
const see = (page, text) => page.getByText(text, { exact: false }).filter({ visible: true }).first().waitFor();
const heading = async (page, text) => { await page.locator('h1:visible', { hasText: text }).waitFor(); };
async function login(page, email, password = PASS, { remember = false, next = '/profil' } = {}) {
  await page.goto(`${BASE}/vhod?next=${encodeURIComponent(next)}`, { waitUntil: 'domcontentloaded' });
  await page.fill('#im', email); await page.fill('#pa', password);
  if (remember) await page.check('#zap');
  await page.click('form[data-form=vhod] [data-send]');
}
const mailLink = (kind, mode, l = fb.letters.findLast((x) => x.kind === kind)) => {
  return `${BASE}/akaunt?mode=${mode}&oobCode=${l.code}&continueUrl=${encodeURIComponent(l.continueUrl)}`;
};
const alive = async (page) => { await page.goto(`${BASE}/profil`); return at(page) === '/profil'; };
const shot = async (page, name) => { if (SHOTS) { await page.waitForLoadState('load'); mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true }); } };

const tests = {
  async 'регистрация от страницата на курса, писмо в друг браузър, вход и връщане на същия курс'() {
    const a = await device();
    await a.goto(`${BASE}/kursove/ot-adem-do-yusuf`);
    await a.click('nav.m .in');
    await a.click('section:visible a[href="#registratsia"]');
    await a.click('form[data-form=registratsia] [data-send]');
    await see(a, 'Напишете целия имейл');
    assert.equal(await a.evaluate(() => document.activeElement.id), 'rim');
    await a.fill('#rim', 'ana@example.com'); await a.fill('#rpa', 'kratka');
    await a.click('form[data-form=registratsia] [data-send]');
    await see(a, 'Паролата трябва да е поне 10 знака');
    assert.equal(fb.users.size, 0);
    await a.fill('#rpa', PASS);
    await a.click('form[data-form=registratsia] [data-send]');
    await heading(a, 'Проверете пощата си'); await see(a, 'ana@example.com'); await see(a, 'Прати пак след');
    await shot(a, 'pismo');
    // Още непотвърден: входът се отказва и предлага ново писмо.
    const early = await device();
    await login(early, 'ana@example.com'); await see(early, 'Първо потвърдете имейла си');
    await early.click('text=Прати писмото пак'); await heading(early, 'Проверете пощата си');
    assert.equal(fb.letters.length, 2);
    const b = await device(), first = mailLink('VERIFY_EMAIL', 'verifyEmail', fb.letters[0]);
    await b.goto(first);
    assert.equal([...fb.users.values()][0].verified, false, 'само отварянето потвърди имейла');
    await b.click('form[data-form=potvardi] [data-send]'); await heading(b, 'Имейлът е потвърден');
    await b.click('text=Продължи');
    await b.fill('#im', 'ana@example.com'); await b.fill('#pa', PASS); await b.click('form[data-form=vhod] [data-send]');
    await b.waitForURL('**/kursove/ot-adem-do-yusuf');
    await b.goto(first);
    await b.click('form[data-form=potvardi] [data-send]'); await heading(b, 'Линкът вече не работи');
  },
  async 'грешна парола, зает имейл и „Назад“ между екраните'() {
    fb.add('boris@example.com', PASS);
    const p = await device();
    await login(p, 'boris@example.com', 'greshna-parola-1'); await see(p, 'Имейлът или паролата не съвпадат');
    await p.goto(`${BASE}/vhod?rezhim=registratsia`);
    await p.fill('#rim', 'boris@example.com'); await p.fill('#rpa', PASS); await p.click('form[data-form=registratsia] [data-send]');
    await see(p, 'вече има акаунт'); await p.click('text=сменете паролата си');
    await heading(p, 'Забравена парола'); assert.equal(await p.inputValue('#fim'), 'boris@example.com');
    await p.goBack(); await heading(p, 'Регистрация');
    await p.goto(`${BASE}/vhod#nova-parola`); await heading(p, 'Вход');
  },
  async '„Запомни ме“ и изход: бисквитката е защитена, а страницата не вижда токен'() {
    const p = await device();
    await login(p, 'boris@example.com', PASS, { remember: true }); await heading(p, 'Профил');
    const [c, ...rest] = await p.context().cookies();
    assert.deepEqual([rest.length, c.name, c.httpOnly, c.secure, c.sameSite], [0, '__Host-s', true, true, 'Lax']);
    assert.ok(Math.abs(c.expires - Date.now() / 1000 - 30 * 86400) < 60);
    assert.equal(await p.evaluate(async () => localStorage.length + sessionStorage.length + (await indexedDB.databases()).length + document.cookie.length), 0);
    await shot(p, 'profil');
    await p.click('.it >> text=Изход'); await p.waitForURL(`${BASE}/`);
    assert.equal(await alive(p), false); assert.equal(at(p), '/vhod?next=%2Fprofil');
    await login(p, 'boris@example.com'); await heading(p, 'Профил');
    assert.equal((await p.context().cookies())[0].expires, -1);
  },
  async 'забравена парола: новата влиза веднага, старите устройства излизат (FR-10)'() {
    const thief = await device(); await login(thief, 'boris@example.com', PASS, { remember: true }); await heading(thief, 'Профил');
    await new Promise((r) => setTimeout(r, 1100));
    const p = await device();
    await p.goto(`${BASE}/vhod`); await p.click('text=Забравена парола');
    await p.fill('#fim', 'boris@example.com'); await p.click('form[data-form=parola] [data-send]'); await see(p, 'Ако има акаунт');
    const link = mailLink('PASSWORD_RESET', 'resetPassword');
    await p.goto(link); await heading(p, 'Нова парола');
    await p.fill('#npa', 'nova dulga parola'); await p.click('form[data-form=nova-parola] [data-send]');
    await heading(p, 'Още нямате курсове'); // без посочено място входът води в „Моите курсове“
    assert.equal(await alive(thief), false);
    await p.goto(link); await heading(p, 'Линкът вече не работи');
    await p.goto(`${BASE}/vhod?rezhim=parola`); await p.fill('#fim', 'nyama@example.com');
    await p.click('form[data-form=parola] [data-send]'); await see(p, 'Ако има акаунт'); // не издава има ли акаунт
  },
  async 'смяна на парола от профила: това устройство остава, другите излизат (FR-38)'() {
    const other = await device(); await login(other, 'boris@example.com', 'nova dulga parola'); await heading(other, 'Профил');
    const p = await device(); await login(p, 'boris@example.com', 'nova dulga parola', { remember: true }); await heading(p, 'Профил');
    await new Promise((r) => setTimeout(r, 1100));
    await p.click('summary:has-text("Парола")');
    await p.fill('#sp', 'greshna-parola-1'); await p.fill('#np', 'treta dulga parola'); await p.click('form[data-form=parola] [data-send]');
    await see(p, 'Сегашната парола не е вярна');
    await p.fill('#sp', 'nova dulga parola'); await p.click('form[data-form=parola] [data-send]');
    await see(p, 'Паролата е сменена. Другите');
    assert.deepEqual([await alive(p), await alive(other)], [true, false]);
    assert.ok((await p.context().cookies())[0].expires > 0, 'изгуби „Запомни ме“');
  },
  async 'смяна на имейл: чака потвърждение от новия адрес, профилът остава (FR-37)'() {
    const p = await device(); await login(p, 'boris@example.com', 'treta dulga parola'); await heading(p, 'Профил');
    await p.click('summary:has-text("Имейл")');
    await p.fill('#ne', 'boris@example.com'); await p.fill('#sp2', 'treta dulga parola'); await p.click('form[data-form=imeil] [data-send]');
    await see(p, 'Това е сегашният ви имейл');
    await p.fill('#ne', 'boris2@example.com'); await p.click('form[data-form=imeil] [data-send]');
    await see(p, 'Ако адресът не е зает');
    await p.reload(); await see(p, 'boris@example.com');
    const b = await device();
    await b.goto(mailLink('VERIFY_AND_CHANGE_EMAIL', 'verifyAndChangeEmail'));
    await b.click('form[data-form=potvardi] [data-send]'); await heading(b, 'Имейлът е сменен');
    await b.click('text=Продължи'); await b.fill('#im', 'boris2@example.com'); await b.fill('#pa', 'treta dulga parola');
    await b.click('form[data-form=vhod] [data-send]'); await heading(b, 'Още нямате курсове');
    await b.goto(`${BASE}/profil`); await see(b, 'boris2@example.com');
    assert.equal(await alive(p), false);
  },
  async 'TikTok: без бутон за Google, входът с парола работи'() {
    const p = await device({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0) AppleWebKit/605 musical_ly_40 BytedanceWebview' });
    await p.goto(`${BASE}/vhod`); assert.equal(await p.locator('[data-google]').count(), 0);
    await login(p, 'boris2@example.com', 'treta dulga parola'); await heading(p, 'Профил');
  },
  async 'iPhone: вход с парола, докато кодът на Google още се зарежда; „Към съдържанието“ не сменя екрана'() {
    const p = await device({ hasTouch: true, isMobile: true, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' });
    await p.goto(`${BASE}/vhod#registratsia`, { waitUntil: 'domcontentloaded' }); await heading(p, 'Регистрация');
    await p.evaluate(() => document.querySelector('a.skip').click()); await new Promise((r) => setTimeout(r, 200)); await heading(p, 'Регистрация');
    const t = Date.now();
    await login(p, 'boris2@example.com', 'treta dulga parola'); await heading(p, 'Профил');
    assert.ok(Date.now() - t < 6000, `вход за ${Date.now() - t} ms`);
  },
  async 'без JavaScript паролата не може да тръгне никъде'() {
    const p = await device({ javaScriptEnabled: false });
    let posts = 0; p.on('request', (r) => { if (r.method() === 'POST') posts++; });
    await p.goto(`${BASE}/vhod`); await p.locator('noscript .note').first().waitFor();
    await p.fill('#im', 'a@example.com'); await p.fill('#pa', PASS); await p.press('#pa', 'Enter');
    await new Promise((r) => setTimeout(r, 400));
    assert.deepEqual([posts, at(p)], [0, '/vhod']);
  },
  async 'администратор: загубена поща и изтриване от телефон (FR-30, FR-32)'() {
    const admin = fb.add('admin@example.com', PASS, true, '1000');
    const p = await device(); await p.goto(`${BASE}/`);
    const id_token = await fb.token(admin);
    assert.equal(await p.evaluate(async (t) => (await fetch('/api/sesiya', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id_token: t }) })).status, id_token), 204);
    await p.goto(`${BASE}/admin/potrebiteli`); await shot(p, 'admin-spisak');
    await p.fill('#q', 'boris2'); await p.click('text=Търси'); await p.click('.lst a'); await shot(p, 'admin-chovek');
    await p.click('summary:has-text("Смяна на имейла")');
    await p.fill('#en', 'boris3@example.com'); await p.check('#ec'); await p.click('button:has-text("Смени имейла")');
    await see(p, 'Имейлът е сменен и всички'); await see(p, 'Чакаме човекът да се регистрира');
    await p.click('summary:has-text("Изтриване на акаунта")');
    await p.fill('#xe', 'boris3@example.com'); await p.check('#xf'); await p.click('button:has-text("Изтрий завинаги")');
    await see(p, 'Акаунтът е изтрит'); await see(p, 'от 2');
  },
};

let failed = 0;
const only = process.argv[3];
for (const [name, run] of Object.entries(tests)) {
  if (only && !name.includes(only)) continue;
  errors.length = 0;
  try { await run(); assert.deepEqual(errors, []); console.log('✓', name); } catch (e) { failed++; console.log(`✗ ${name}\n    ${String(e.message).split('\n').slice(0, 4).join('\n    ')}`); }
  await Promise.all(browser.contexts().map((c) => c.close()));
}
await browser.close();
stop();
process.exit(failed ? 1 : 0);
