import { Hono, type Context } from 'hono';
import { routePath } from 'hono/route';
import { secureHeaders } from 'hono/secure-headers';
import { freeLesson, publishedCourses } from './db/courses';
import { canWatch, findVideo } from './domain/access';
import { cleanSource, forgetView, isViewId, parseEvent, recordEvent } from './domain/events';
import type { Env } from './env';
import { detectApp } from './lib/embedded';
import { videoResponse } from './lib/video-response';
import { About } from './pages/about';
import { CoursePage } from './pages/course';
import { Help } from './pages/help';
import { Home } from './pages/home';
import { LessonPage } from './pages/lesson';
import { Privacy, Terms } from './pages/legal';
import { NotFound, Trouble } from './pages/problem';
import { isPublic, type Site } from './ui/layout';

type App = { Bindings: Env };
type Ctx = Context<App>;

export function createApp({ now = () => Math.floor(Date.now() / 1000) }: { now?: () => number } = {}) {
  const app = new Hono<App>();

  const site = (c: Ctx): Site => {
    const u = new URL(c.req.url);
    return { origin: u.origin, path: u.pathname, env: c.env };
  };
  const render = (c: Ctx, body: unknown, status: 200 | 403 | 404 | 503 = 200) => {
    // no-store: при „Назад“ браузърът иска нова страница, иначе старият номер би се броил пак след „Не ме брой“.
    c.header('Cache-Control', 'no-store');
    return c.html(`<!doctype html>${body}`, status);
  };
  const visit = (c: Ctx) => ({ viewId: crypto.randomUUID(), source: cleanSource(c.req.query('s')) });

  app.use(secureHeaders({
    referrerPolicy: 'same-origin', // no-referrer прави Origin празен и спира събитията и формулярите
    xFrameOptions: 'DENY',
    contentSecurityPolicy: {
      defaultSrc: ["'none'"], scriptSrc: ["'self'"], styleSrc: ["'self'"], imgSrc: ["'self'"], fontSrc: ["'self'"], mediaSrc: ["'self'"],
      connectSrc: ["'self'"], formAction: ["'self'"], baseUri: ["'none'"], frameAncestors: ["'none'"],
    },
  }));
  app.use(async (c, next) => {
    await next();
    if (!isPublic(c.env)) c.header('X-Robots-Tag', 'noindex');
  });

  app.get('/', async (c) =>
    render(c, <Home site={site(c)} courses={await publishedCourses(c.env.DB)} now={now()} {...visit(c)} />));

  app.get('/kursove/:kurs', async (c) => {
    const [course] = await publishedCourses(c.env.DB, c.req.param('kurs'));
    if (!course) return c.notFound();
    return render(c, <CoursePage site={site(c)} course={course} now={now()} {...visit(c)} />);
  });

  app.get('/kursove/:kurs/:urok', async (c) => {
    const { kurs, urok } = c.req.param();
    const viewer = null; // акаунтите идват в етап 3
    const [[course], access] = await Promise.all([publishedCourses(c.env.DB, kurs), findVideo(c.env.DB, kurs, urok, viewer)]);
    const lesson = course?.lessons.find((l) => l.slug === urok);
    if (!course || !lesson || !access) return c.notFound();
    const watch = canWatch(viewer, access);
    return render(c, <LessonPage site={site(c)} course={course} lesson={lesson} watch={watch} now={now()} {...visit(c)} />,
      watch || !lesson.published ? 200 : 403);
  });

  app.get('/video/:kurs/:urok', async (c) => { // Hono насочва и HEAD насам
    const { kurs, urok } = c.req.param();
    const viewer = null;
    const v = await findVideo(c.env.DB, kurs, urok, viewer);
    if (!v?.videoKey || !v.coursePublished) return c.text('Not found', 404);
    if (!canWatch(viewer, v)) return c.text('Unauthorized', 401);
    return videoResponse(c.req.raw, c.env.MEDIA, v.videoKey, v.isFree ? 'private, max-age=3600' : 'private, no-store');
  });

  const withFree = async (c: Ctx) => {
    const all = await publishedCourses(c.env.DB);
    return all.find(freeLesson) ?? all[0];
  };
  app.get('/za-nas', async (c) => render(c, <About site={site(c)} course={await withFree(c)} />));
  app.get('/pomosht', async (c) => render(c, <Help site={site(c)} course={await withFree(c)} />));
  app.get('/usloviya', (c) => render(c, <Terms site={site(c)} />));
  app.get('/poveritelnost', (c) => render(c, <Privacy site={site(c)} />));

  // JSON маршрутите сами искат своя сайт и тип: csrf() на Hono пази само формулярите.
  const readJson = async (c: Ctx): Promise<unknown> => {
    if (c.req.header('Origin') !== new URL(c.req.url).origin) return null;
    if (!c.req.header('Content-Type')?.startsWith('application/json')) return null;
    if (Number(c.req.header('Content-Length') ?? 0) > 1000) return null;
    const text = await c.req.text();
    if (text.length > 1000) return null;
    try { return JSON.parse(text); } catch { return null; }
  };
  app.post('/api/events', async (c) => {
    const e = parseEvent(await readJson(c));
    if (!e) return c.json({ error: 'invalid' }, 400);
    if (e.source === 'test') return c.body(null, 204);
    const ok = await recordEvent(c.env.DB, e, detectApp(c.req.header('User-Agent')), now());
    return ok ? c.body(null, 204) : c.json({ error: 'limit' }, 429);
  });
  app.post('/api/events/optout', async (c) => {
    const id = (await readJson(c) as { view_id?: unknown } | null)?.view_id;
    if (!isViewId(id)) return c.json({ error: 'invalid' }, 400);
    await forgetView(c.env.DB, id);
    return c.body(null, 204);
  });

  app.get('/robots.txt', (c) => c.text(isPublic(c.env)
    ? `User-agent: *\nDisallow: /api/\nSitemap: ${new URL(c.req.url).origin}/sitemap.xml\n`
    : 'User-agent: *\nDisallow:\n')); // пробата се пази с noindex, а той се чете само ако страницата е позволена
  app.get('/sitemap.xml', async (c) => {
    if (!isPublic(c.env)) return c.notFound();
    const paths = ['/', '/za-nas', '/pomosht', '/usloviya', '/poveritelnost'];
    for (const course of await publishedCourses(c.env.DB)) {
      paths.push(`/kursove/${course.slug}`, ...course.lessons.filter((l) => l.isFree && l.published).map((l) => `/kursove/${course.slug}/${l.slug}`));
    }
    const { origin } = new URL(c.req.url);
    return c.body(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${paths.map((p) => `<url><loc>${origin}${p}</loc></url>`).join('')}</urlset>`,
      200, { 'Content-Type': 'application/xml; charset=utf-8' });
  });

  app.notFound((c) => render(c, <NotFound site={site(c)} />, 404));
  app.onError((e, c) => {
    // Без адрес, параметри и текст на грешката: в тях може да има лични данни.
    console.error(JSON.stringify({ error: e.name, route: routePath(c), method: c.req.method }));
    if (c.req.path.startsWith('/api/') || c.req.path.startsWith('/video/')) return c.text('Unavailable', 503);
    return render(c, <Trouble site={site(c)} />, 503);
  });
  return app;
}
