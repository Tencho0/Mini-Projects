import { Hono, type Context } from 'hono';
import { getCookie } from 'hono/cookie';
import { csrf } from 'hono/csrf';
import { HTTPException } from 'hono/http-exception';
import { routePath } from 'hono/route';
import { secureHeaders } from 'hono/secure-headers';
import type { JWTVerifyGetKey } from 'jose';
import { freeLesson, publishedCourses, type Course } from './db/courses';
import { activeRights, progressOf } from './db/library';
import { canWatch, findVideo } from './domain/access';
import { cleanSource, forgetView, isViewId, parseEvent, recordEvent } from './domain/events';
import { withProgress } from './domain/library';
import type { Env } from './env';
import { detectApp } from './lib/embedded';
import type { AccountLookup, UnlinkGoogle } from './lib/firebase-token';
import { COOKIE, readSession, type Session } from './lib/session';
import { videoResponse } from './lib/video-response';
import { About } from './pages/about';
import { CoursePage } from './pages/course';
import { Help } from './pages/help';
import { Home } from './pages/home';
import { LessonPage } from './pages/lesson';
import { Privacy, Terms } from './pages/legal';
import { NotFound, Trouble } from './pages/problem';
import { accountRoutes } from './routes/account';
import { adminRoutes } from './routes/admin';
import { adminCourseRoutes } from './routes/admin-courses';
import { adminOrderRoutes } from './routes/admin-orders';
import { adminStatsRoutes } from './routes/admin-stats';
import { libraryRoutes } from './routes/library';
import { ordersRoutes } from './routes/orders';
import { isPublic, type Site } from './ui/layout';

type Types = { Bindings: Env; Variables: { session: Session | null } };
export type App = Hono<Types>;
export type Ctx = Context<Types>;
export interface Deps { keys: JWTVerifyGetKey; lookup: AccountLookup; unlink: UnlinkGoogle; now?: () => number }
type Status = 200 | 403 | 404 | 409 | 422 | 503;
/** Общото, което ползват маршрутите в routes/. */
export interface Tools {
  render: (c: Ctx, body: unknown, status?: Status) => Response | Promise<Response>;
  site: (c: Ctx) => Site;
  now: () => number;
  readJson: (c: Ctx, max?: number) => Promise<unknown>;
  withFree: (c: Ctx) => Promise<Course | undefined>;
}

// Само тук страниците говорят с Google: входът (и с прозореца на Google) и смяната на имейл и парола в профила.
const LOGIN_PATHS = new Set(['/vhod', '/akaunt']);
const FIREBASE_API = ['https://identitytoolkit.googleapis.com', 'https://securetoken.googleapis.com'];

export function createApp({ keys, lookup, unlink, now = () => Math.floor(Date.now() / 1000) }: Deps) {
  const app: App = new Hono<Types>();

  const site = (c: Ctx): Site => {
    const u = new URL(c.req.url);
    const s = c.get('session');
    return { origin: u.origin, path: u.pathname, env: c.env, user: s ? { isAdmin: s.isAdmin } : null };
  };
  const render = (c: Ctx, body: unknown, status: Status = 200) => {
    // no-store: при „Назад“ браузърът иска нова страница, иначе старият номер би се броил пак след „Не ме брой“.
    c.header('Cache-Control', 'no-store');
    return c.html(`<!doctype html>${body}`, status);
  };
  const visit = (c: Ctx) => ({ viewId: crypto.randomUUID(), source: cleanSource(c.req.query('s')) });

  const strict = {
    defaultSrc: ["'none'"], scriptSrc: ["'self'"], styleSrc: ["'self'"], imgSrc: ["'self'"], fontSrc: ["'self'"], mediaSrc: ["'self'"],
    connectSrc: ["'self'"], formAction: ["'self'"], baseUri: ["'none'"], frameAncestors: ["'none'"],
  };
  app.use(async (c, next) => {
    const login = LOGIN_PATHS.has(c.req.path);
    return secureHeaders({
      referrerPolicy: 'same-origin', // no-referrer прави Origin празен и спира събитията и формулярите
      xFrameOptions: 'DENY',
      crossOriginOpenerPolicy: login ? 'same-origin-allow-popups' : 'same-origin', // иначе прозорецът на Google губи връзка със страницата
      contentSecurityPolicy: login ? {
        ...strict,
        scriptSrc: ["'self'", 'https://apis.google.com'],
        frameSrc: [`https://${c.env.FIREBASE_PROJECT_ID}.firebaseapp.com`],
        connectSrc: ["'self'", ...FIREBASE_API],
        formAction: ["'none'"], // паролата никога не се изпраща като формуляр до нас
      } : c.req.path === '/profil' ? { ...strict, connectSrc: ["'self'", ...FIREBASE_API] } : strict,
    })(c, next);
  });
  app.use(csrf());
  app.use(async (c, next) => {
    // Събитията нарочно не знаят дали човекът е влязъл.
    c.set('session', c.req.path.startsWith('/api/events') ? null : await readSession(c.env.DB, getCookie(c, COOKIE), now()));
    await next();
  });
  app.use(async (c, next) => {
    await next();
    if (!isPublic(c.env)) c.header('X-Robots-Tag', 'noindex');
  });

  app.get('/', async (c) =>
    render(c, <Home site={site(c)} courses={await publishedCourses(c.env.DB)} now={now()} {...visit(c)} />));

  app.get('/kursove/:kurs', async (c) => {
    const [course] = await publishedCourses(c.env.DB, c.req.param('kurs'));
    if (!course) return c.notFound();
    const me = c.get('session');
    const owned = me !== null && (await activeRights(c.env.DB, me.customerId)).includes(course.id);
    const mine = owned ? withProgress(course, await progressOf(c.env.DB, me.customerId), now()) : undefined;
    return render(c, <CoursePage mine={mine} site={site(c)} course={course} now={now()} {...visit(c)} />);
  });

  app.get('/kursove/:kurs/:urok', async (c, next) => {
    const { kurs, urok } = c.req.param();
    if (urok === 'zayavka') return next(); // запазен адрес: routes/orders.tsx
    const viewer = c.get('session');
    const [[course], access] = await Promise.all([publishedCourses(c.env.DB, kurs), findVideo(c.env.DB, kurs, urok, viewer)]);
    const lesson = course?.lessons.find((l) => l.slug === urok);
    if (!course || !lesson || !access) return c.notFound();
    const watch = canWatch(viewer, access);
    const mine = viewer && access.hasActiveRight ? withProgress(course, await progressOf(c.env.DB, viewer.customerId), now()) : undefined;
    return render(c, <LessonPage site={site(c)} course={course} lesson={lesson} watch={watch} mine={mine} now={now()} {...visit(c)} />,
      watch || !lesson.published || lesson.about ? 200 : 403); // с описание страницата е за всички, само видеото не е
  });

  app.get('/video/:kurs/:urok', async (c) => { // Hono насочва и HEAD насам
    const { kurs, urok } = c.req.param();
    const viewer = c.get('session');
    const v = await findVideo(c.env.DB, kurs, urok, viewer);
    if (!v?.videoKey || !v.coursePublished) return c.text('Not found', 404);
    if (!canWatch(viewer, v)) return c.text('Forbidden', viewer ? 403 : 401);
    // Отворен направо в раздел, файлът се показва с бутон за сваляне. Затова човекът отива при урока.
    if (c.req.header('Sec-Fetch-Dest') === 'document') return c.redirect(`/kursove/${kurs}/${urok}`);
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
  const readJson = async (c: Ctx, max = 1000): Promise<unknown> => {
    if (c.req.header('Origin') !== new URL(c.req.url).origin) return null;
    if (!c.req.header('Content-Type')?.startsWith('application/json')) return null;
    if (Number(c.req.header('Content-Length') ?? 0) > max) return null;
    const text = await c.req.text();
    if (text.length > max) return null;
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

  const tools: Tools = { render, site, now, readJson, withFree };
  accountRoutes(app, tools, { keys, lookup, unlink });
  libraryRoutes(app, tools);
  ordersRoutes(app, tools);
  adminRoutes(app, tools);
  adminCourseRoutes(app, tools);
  adminOrderRoutes(app, tools);
  adminStatsRoutes(app, tools);

  app.get('/robots.txt', (c) => c.text(isPublic(c.env)
    ? `User-agent: *\nDisallow: /api/\nSitemap: ${new URL(c.req.url).origin}/sitemap.xml\n`
    : 'User-agent: *\nDisallow:\n')); // пробата се пази с noindex, а той се чете само ако страницата е позволена
  app.get('/sitemap.xml', async (c) => {
    if (!isPublic(c.env)) return c.notFound();
    const paths = ['/', '/za-nas', '/pomosht', '/usloviya', '/poveritelnost'];
    for (const course of await publishedCourses(c.env.DB)) {
      paths.push(`/kursove/${course.slug}`, ...course.lessons.filter((l) => l.about || (l.isFree && l.published)).map((l) => `/kursove/${course.slug}/${l.slug}`));
    }
    const { origin } = new URL(c.req.url);
    return c.body(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${paths.map((p) => `<url><loc>${origin}${p}</loc></url>`).join('')}</urlset>`,
      200, { 'Content-Type': 'application/xml; charset=utf-8' });
  });

  app.notFound((c) => render(c, <NotFound site={site(c)} />, 404));
  app.onError((e, c) => {
    if (e instanceof HTTPException && e.status < 500) return c.text('Forbidden', e.status); // формуляр от чужд сайт
    // Без адрес, параметри и текст на грешката: в тях може да има лични данни.
    console.error(JSON.stringify({ error: e.name, route: routePath(c), method: c.req.method }));
    if (c.req.path.startsWith('/api/') || c.req.path.startsWith('/video/')) return c.text('Unavailable', 503);
    return render(c, <Trouble site={site(c)} />, 503);
  });
  return app;
}
