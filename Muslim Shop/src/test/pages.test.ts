import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { page, req, seed } from './helpers';

beforeEach(seed);
const PAGES = ['/', '/kursove/a', '/kursove/a/parvi', '/za-nas', '/pomosht', '/usloviya', '/poveritelnost'];

describe('всяка публична страница', () => {
  it.each(PAGES)('%s', async (path) => {
    const { status, headers, html } = await page(path);
    expect(status).toBe(200);
    expect(html.startsWith('<!doctype html><html lang="bg">')).toBe(true);
    expect(html.match(/<h1[ >]/g)).toHaveLength(1);
    expect(headers.has('Set-Cookie')).toBe(false);
    expect(headers.get('Cache-Control')).toBe('no-store'); // „Назад“ след „Не ме брой“
    // „За нас“ и „Помощ“ отвсякъде (FR-39)
    for (const link of ['/za-nas', '/pomosht#', '/usloviya', '/poveritelnost']) expect(html).toContain(`href="${link}`);
    // Нищо чуждо (FR-33). Адресът на схемата не се зарежда.
    expect(html.replaceAll('https://schema.org', '').match(/(?:src|href|action|srcset|poster)="(?:https?:)?\/\/(?!sait\.test)/g)).toBeNull();
    expect(headers.get('Content-Security-Policy')).toMatch(/default-src 'none'.*script-src 'self';.*frame-ancestors 'none'/);
    expect(html).not.toMatch(/ style="| on[a-z]+="|<script(?! type="(module" src="\/|application\/ld\+json"))/);
    // Входът и поръчката още не са отворени
    expect(html).not.toMatch(/href="\/(vhod|profil|moite-kursove)|\/zayavka"/);
    expect(html).not.toContain('—');
    const ids = [...html.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('всяка вътрешна връзка и всяка котва съществуват', async () => {
    const pages = new Map(await Promise.all(PAGES.map(async (p) => [p, (await page(p)).html] as const)));
    for (const [from, html] of pages) {
      for (const [, href] of html.matchAll(/<a [^>]*href="([/#][^"]*)"/g)) {
        const u = new URL(href!, `https://x${from}`);
        const target = pages.get(u.pathname) ?? (await page(u.pathname)).html;
        expect(target, `${from} → ${href}`).not.toContain('Няма такава страница');
        if (u.hash) expect(target, `${from} → ${href}`).toContain(` id="${u.hash.slice(1)}"`);
      }
    }
  });
});

describe('начална страница', () => {
  it('втори курс се появява само с данни (FR-36), скритият не', async () => {
    const { html } = await page('/');
    expect(html).toContain('href="/kursove/a"');
    expect(html).toContain('href="/kursove/b"');
    expect(html).not.toContain('/kursove/c');
    expect(html).toContain('href="/kursove/a/parvi"');
  });
  it('без курсове и без безплатен урок', async () => {
    await env.DB.prepare('UPDATE lessons SET is_free = 0').run();
    expect((await page('/')).html).not.toContain('Гледай безплатния урок');
    expect((await page('/kursove/a')).html).toContain('Първият епизод излиза скоро');
    await env.DB.prepare('UPDATE courses SET is_published = 0').run();
    const { status, html } = await page('/');
    expect([status, html.includes('Първият курс излиза скоро')]).toEqual([200, true]);
  });
});

describe('курс и урок', () => {
  it('състоянието пише с думи, броят съвпада, цената се вижда (FR-03)', async () => {
    const { html } = await page('/kursove/a');
    expect(html).toContain('Днес са готови 2 от 3 урока');
    expect(html).toContain('Излиза до 15 март<');
    expect(html).toContain('19,90\u00a0€');
    expect(html).toContain('Поръчките още не са отворени');
  });
  it('минал срок не се показва като обещание', async () => {
    await env.DB.prepare('UPDATE lessons SET due_at = 1700000000 WHERE id = 13').run();
    const { html } = await page('/kursove/a/treti');
    expect(html).toContain('Още се подготвя');
    expect(html).not.toContain('Излиза до');
  });
  it('отворена продажба показва бутона', async () => {
    await env.DB.prepare('UPDATE courses SET sales_open = 1 WHERE id = 1').run();
    const { html } = await page('/kursove/a');
    expect(html).toContain('href="/kursove/a/zayavka"');
    expect(html).not.toContain('Поръчките още не са отворени');
  });
  it('условията: всяка точка от съдържанието води до своето заглавие, а отказът е сред тях', async () => {
    const { html } = await page('/usloviya');
    const links = [...html.matchAll(/<li><a class="lk" href="#([a-z]+)">(.*?)<\/a>/g)];
    expect(links).toHaveLength(13);
    for (const [, id, name] of links) expect(html).toContain(`<h2 id="${id}">${name}</h2>`);
    expect(html).toContain('href="/otkaz">Откажете се от договора тук</a>. Приемаме');
  });
  it('плейър има само който може да гледа', async () => {
    const [free, paid, soon, other, hidden, none] = await Promise.all(
      ['a/parvi', 'a/vtori', 'a/treti', 'b/vtori', 'c/taen', 'a/nyama'].map((p) => page(`/kursove/${p}`)));
    expect([free!.status, paid!.status, soon!.status, other!.status, hidden!.status, none!.status]).toEqual([200, 403, 200, 403, 404, 404]);
    expect(free!.html).toContain('<video controls="" controlslist="nodownload" playsinline="" preload="none"');
    for (const p of [paid, soon, other]) {
      expect(p!.html).not.toContain('<video');
      expect(p!.html).not.toContain('/video/');
      expect(p!.html).toContain('content="noindex"');
    }
    expect(other!.html).toContain('Втори на Б');
    expect(free!.html).toContain('Първи <i class="hon">(мир на него)</i>');
  });
  it('текст от базата не става HTML', async () => {
    const bad = '</script><img src=x onerror=alert(1)>';
    await env.DB.prepare('UPDATE lessons SET title = ?1, description = ?1, transcript = ?1 WHERE id = 11').bind(bad).run();
    await env.DB.prepare('UPDATE courses SET title = ?1, description = ?1 WHERE id = 1').bind(bad).run();
    for (const p of ['/', '/kursove/a', '/kursove/a/parvi']) expect((await page(p)).html).not.toContain('<img src=x');
  });
});

it('докато поръчките са затворени, страниците не обещават вход и покупка', async () => {
  const [help, course] = await Promise.all(['/pomosht', '/kursove/a'].map((p) => page(p)));
  expect(help!.html).toContain('Регистрацията и поръчките още не са отворени');
  expect(course!.html).toContain('Още се подготвя. Историите и източниците');
  await env.DB.prepare("UPDATE courses SET sales_open = 1, booklet_key = 'a/k.pdf'").run();
  const [help2, course2] = await Promise.all(['/pomosht', '/kursove/a'].map((p) => page(p)));
  expect(help2!.html).not.toContain('още не са отворени');
  expect(course2!.html).not.toContain('Още се подготвя. Историите');
});

describe('Google и грешки', () => {
  const live = { STAGE: 'production' };
  it('пробата е скрита от Google навсякъде', async () => {
    for (const p of [...PAGES, '/nyama']) {
      const { headers, html } = await page(p);
      expect([headers.get('X-Robots-Tag'), html.includes('content="noindex"')]).toEqual(['noindex', true]);
    }
    expect((await page('/sitemap.xml')).status).toBe(404);
  });
  it('истинският сайт: само отворените страници', async () => {
    expect((await page('/kursove/a', live)).html).not.toContain('noindex');
    expect((await page('/kursove/a/vtori', live)).html).toContain('noindex');
    const map = (await page('/sitemap.xml', live)).html;
    expect(map).toContain('<loc>https://sait.test/kursove/a/parvi</loc>');
    expect(map).not.toMatch(/vtori|treti|kursove\/c/);
    expect((await page('/robots.txt', live)).html).toContain('Sitemap: https://sait.test/sitemap.xml');
  });
  it('структурираните данни са валиден JSON', async () => {
    const { html } = await page('/kursove/a/parvi');
    const data = [...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/g)].map((m) => JSON.parse(m[1]!));
    expect(data.map((d) => d['@type'])).toEqual(['VideoObject', 'BreadcrumbList']);
    expect(data[0].duration).toBe('PT600S');
  });
  it('каналите се показват само с истински адрес', async () => {
    expect((await page('/')).html).not.toContain('>TikTok<');
    expect((await page('/', { TIKTOK_URL: 'https://www.tiktok.com/@x' })).html).toContain('<a href="https://www.tiktok.com/@x"');
    expect((await page('/', { TIKTOK_URL: 'javascript:alert(1)' })).html).not.toContain('javascript:');
  });
  it('непозната страница е 404, а недостъпна база е 503 с контакт', async () => {
    const none = await page('/nyama');
    expect([none.status, none.html.includes('Няма такава страница')]).toEqual([404, true]);
    const DB = { prepare() { throw new Error('тайна'); }, batch() { throw new Error('тайна'); } } as unknown as D1Database;
    for (const p of ['/', '/kursove/a', '/kursove/a/parvi']) {
      const down = await page(p, { DB });
      expect(down.status).toBe(503);
      expect(down.html).toContain('pomosht@example.com');
      expect(down.html).not.toContain('тайна');
    }
    expect((await req('/video/a/parvi', {}, { DB })).status).toBe(503);
  });
});
