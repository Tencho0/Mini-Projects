import { Hono, type Context } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import { csrf } from 'hono/csrf';
import { secureHeaders } from 'hono/secure-headers';
import type { JWTVerifyGetKey } from 'jose';
import type { FC, PropsWithChildren } from 'hono/jsx';
import type { Env } from './env';
import { canWatch, findLesson } from './domain/access';
import { EmailConflict, resolveCustomer } from './domain/customers';
import { grantEntitlement, revokeEntitlement } from './domain/entitlements';
import { detectApp } from './lib/embedded';
import { verifyFirebaseToken, type AccountLookup, type AccountState, type FirebaseIdentity } from './lib/firebase-token';
import { safeNext } from './lib/safe-next';
import { COOKIE, createSession, readSession, type Session } from './lib/session';
import { videoResponse } from './lib/video-response';

type App = { Bindings: Env; Variables: { session: Session | null } };
type Ctx = Context<App>;
export interface Deps { keys: JWTVerifyGetKey; lookup: AccountLookup; now?: () => number }

const LOGIN_MAX_AGE_S = 300;

const Page: FC<PropsWithChildren<{ title: string; script?: string }>> = ({ title, script, children }) => (
  <html lang="bg">
    <head>
      <meta charset="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <meta name="robots" content="noindex" />
      <title>{title}</title>
      <link rel="stylesheet" href="/style.css" />
      {script && <script type="module" src={script}></script>}
    </head>
    <body><p class="note">Техническа проба с измислени данни</p><main>{children}</main></body>
  </html>
);

export function createApp({ keys, lookup, now = () => Math.floor(Date.now() / 1000) }: Deps) {
  const app = new Hono<App>();
  const render = (c: Ctx, body: unknown, status: 200 | 403 | 404 = 200) => c.html(`<!doctype html>${body}`, status);

  // Екранът за вход е единственият, който говори с Google.
  const loginPaths = new Set(['/vhod', '/akaunt']);
  const strict = {
    defaultSrc: ["'none'"], scriptSrc: ["'self'"], styleSrc: ["'self'"], imgSrc: ["'self'"], mediaSrc: ["'self'"],
    connectSrc: ["'self'"], formAction: ["'self'"], baseUri: ["'none'"], frameAncestors: ["'none'"],
  };
  const common = { referrerPolicy: 'same-origin', xFrameOptions: 'DENY' } as const;
  app.use(async (c, next) => {
    const login = loginPaths.has(c.req.path);
    const auth = `https://${c.env.FIREBASE_PROJECT_ID}.firebaseapp.com`;
    return secureHeaders({
      ...common,
      crossOriginOpenerPolicy: login ? 'same-origin-allow-popups' : 'same-origin',
      contentSecurityPolicy: login ? {
        ...strict,
        scriptSrc: ["'self'", 'https://apis.google.com'],
        frameSrc: [auth],
        connectSrc: ["'self'", 'https://identitytoolkit.googleapis.com', 'https://securetoken.googleapis.com'],
      } : strict,
    })(c, next);
  });
  app.use(csrf());
  app.use(async (c, next) => {
    c.set('session', await readSession(c.env.DB, getCookie(c, COOKIE), now()));
    await next();
    if (c.get('session')) c.header('Vary', 'Cookie');
  });

  const toLogin = (c: Ctx) => {
    const u = new URL(c.req.url);
    return c.redirect(`/vhod?next=${encodeURIComponent(u.pathname + u.search)}`, 303);
  };

  app.get('/', async (c) => {
    const { results } = await c.env.DB.prepare(
      `SELECT c.title AS course, l.slug, l.title, l.is_free FROM courses c JOIN lessons l ON l.course_id = c.id
        WHERE c.is_published = 1 AND l.status = 'published' ORDER BY c.id, l.position`,
    ).all<{ course: string; slug: string; title: string; is_free: number }>();
    return render(c, <Page title="Проба">
      <h1>Проба на платформата</h1>
      <ul>{results.map((l) => <li><a href={`/urok/${l.slug}`}>{l.course}: {l.title}</a> {l.is_free ? '(безплатен)' : '(платен)'}</li>)}</ul>
      <p>{c.get('session') ? <a href="/moite-kursove">Моите курсове</a> : <a href="/vhod">Вход</a>}</p>
    </Page>);
  });

  const loginPage = (c: Ctx) => {
    const origin = new URL(c.req.url).origin;
    const next = safeNext(c.req.query('next'), origin);
    const mode = c.req.query('rezhim') ?? '';
    if (c.req.path === '/vhod' && c.get('session') && !mode) return c.redirect(next, 303);
    c.header('Cache-Control', 'no-store');
    return render(c, <Page title="Вход" script="/login.js">
      <h1>Вход</h1>
      <div id="login" data-project={c.env.FIREBASE_PROJECT_ID} data-key={c.env.FIREBASE_API_KEY}
        data-next={next} data-mode={mode} data-embedded={detectApp(c.req.header('User-Agent')) === 'other' ? '' : '1'}>
        <noscript>За вход е нужен JavaScript.</noscript>
      </div>
      <p id="msg" role="status" aria-live="polite"></p>
    </Page>);
  };
  app.get('/vhod', loginPage);
  app.get('/akaunt', loginPage); // линковете от писмата на Firebase

  app.post('/api/sesiya', async (c) => {
    // csrf() на Hono не покрива JSON, затова проверката е изрична.
    if (c.req.header('Origin') !== new URL(c.req.url).origin) return c.json({ error: 'origin' }, 403);
    if (!c.req.header('Content-Type')?.startsWith('application/json')) return c.json({ error: 'type' }, 415);
    const body = await c.req.json<{ id_token?: unknown; remember?: unknown }>().catch(() => null);
    if (typeof body?.id_token !== 'string' || body.id_token.length > 5000) return c.json({ error: 'invalid' }, 401);

    const t = now();
    let who: FirebaseIdentity;
    try {
      who = await verifyFirebaseToken(body.id_token, c.env.FIREBASE_PROJECT_ID, keys, t);
    } catch {
      return c.json({ error: 'invalid' }, 401);
    }
    if (who.authTime < t - LOGIN_MAX_AGE_S) return c.json({ error: 'stale' }, 401);
    if (!who.emailVerified) return c.json({ error: 'unverified' }, 403);
    const allowed = (c.env.TEST_EMAILS ?? '').toLowerCase().split(',').map((e) => e.trim()).filter(Boolean);
    if (c.env.REGISTRATION_OPEN !== '1' && !allowed.includes(who.email)) return c.json({ error: 'closed' }, 403);

    let account: AccountState;
    try {
      account = await lookup(body.id_token, c.env.FIREBASE_API_KEY);
    } catch {
      return c.json({ error: 'unavailable' }, 503); // без проверка няма вход
    }
    if (account.disabled || who.authTime < account.validSince || !account.emailVerified || account.email !== who.email) return c.json({ error: 'stale' }, 401);

    let customer: { id: number; emailChanged: boolean };
    try {
      customer = await resolveCustomer(c.env.DB, who.uid, who.email, t);
    } catch (e) {
      if (e instanceof EmailConflict) return c.json({ error: 'conflict' }, 409);
      throw e;
    }
    const isAdmin = !!c.env.ADMIN_GOOGLE_ID && who.googleId === c.env.ADMIN_GOOGLE_ID;
    // Само за пробата: показва номера веднъж в `wrangler tail`, за да се запише като тайна.
    if (!c.env.ADMIN_GOOGLE_ID && who.googleId) console.log(JSON.stringify({ google_id: who.googleId }));
    const s = await createSession(c.env.DB, {
      customerId: customer.id, isAdmin, remember: body.remember === true,
      // Нов имейл: излизане от всички устройства.
      validSince: customer.emailChanged ? t : account.validSince, previousId: getCookie(c, COOKIE) ?? null,
    }, t);
    setCookie(c, COOKIE, s.id, { path: '/', secure: true, httpOnly: true, sameSite: 'Lax', maxAge: s.maxAge });
    return c.body(null, 204);
  });

  app.post('/izhod', async (c) => {
    const s = c.get('session');
    const all = (await c.req.parseBody()).all === '1';
    if (s) {
      await (all
        ? c.env.DB.prepare('DELETE FROM sessions WHERE customer_id = ?').bind(s.customerId)
        : c.env.DB.prepare('DELETE FROM sessions WHERE id_hash = ?').bind(s.idHash)).run();
    }
    deleteCookie(c, COOKIE, { path: '/', secure: true });
    return c.redirect('/', 303);
  });

  app.get('/moite-kursove', async (c) => {
    const s = c.get('session');
    if (!s) return toLogin(c);
    const { results } = await c.env.DB.prepare(
      `SELECT c.title AS course, l.slug, l.title FROM entitlements e
         JOIN courses c ON c.id = e.course_id
         JOIN lessons l ON l.course_id = c.id AND l.status = 'published'
        WHERE e.customer_id = ? AND e.revoked_at IS NULL ORDER BY c.id, l.position`,
    ).bind(s.customerId).all<{ course: string; slug: string; title: string }>();
    c.header('Cache-Control', 'private, no-store');
    return render(c, <Page title="Моите курсове">
      <h1>Моите курсове</h1><p>{s.email}</p>
      {results.length === 0 ? <p>Още нямате курсове.</p>
        : <ul>{results.map((l) => <li><a href={`/urok/${l.slug}`}>{l.course}: {l.title}</a></li>)}</ul>}
      <p><a href="/vhod?rezhim=parola">Смени паролата</a> · <a href="/vhod?rezhim=imeil">Смени имейла</a>{s.isAdmin && <> · <a href="/admin">Администрация</a></>}</p>
      <form method="post" action="/izhod"><button>Изход</button> <button name="all" value="1">Изход от всички устройства</button></form>
    </Page>);
  });

  app.get('/urok/:slug', async (c) => {
    const s = c.get('session');
    const l = await findLesson(c.env.DB, c.req.param('slug'), s);
    if (!l || (!l.coursePublished && !s?.isAdmin)) return render(c, <Page title="Няма такъв урок"><h1>Няма такъв урок</h1></Page>, 404);
    c.header('Cache-Control', 'private, no-store');
    if (!canWatch(s, l)) {
      if (!l.lessonPublished) return render(c, <Page title={l.title}><h1>{l.title}</h1><p>Този урок още не е излязъл.</p></Page>);
      return render(c, <Page title={l.title}><h1>{l.title}</h1><p>Този урок е част от курса.</p>
        {!s && <p><a href={`/vhod?next=/urok/${l.slug}`}>Вход</a></p>}</Page>, 403);
    }
    return render(c, <Page title={l.title} script="/player.js">
      <h1>{l.title}</h1>
      <video id="v" controls playsinline preload="none" src={`/video/${l.slug}`}></video>
      <p id="err" hidden>Връзката прекъсна. <button id="retry">Опитай пак</button></p>
      <button id="copy">Копирай линка</button> <output id="copied"></output>
    </Page>);
  });

  app.get('/video/:slug', async (c) => { // Hono насочва и HEAD насам
    const s = c.get('session');
    const l = await findLesson(c.env.DB, c.req.param('slug'), s);
    if (!l?.videoKey || (!l.coursePublished && !s?.isAdmin)) return c.text('Not found', 404);
    if (!canWatch(s, l)) return c.text('Forbidden', s ? 403 : 401);
    const res = await videoResponse(c.req.raw, c.env.MEDIA, l.videoKey, l.isFree ? 'private, max-age=3600' : 'private, no-store');
    console.log(JSON.stringify({ video: l.slug, range: c.req.header('Range') ?? null, status: res.status, app: detectApp(c.req.header('User-Agent')) }));
    return res;
  });

  app.use('/admin/*', async (c, next) => {
    const s = c.get('session');
    if (!s && c.req.method === 'GET') return toLogin(c);
    if (!s?.isAdmin) return c.text('Forbidden', 403);
    c.header('Cache-Control', 'private, no-store');
    await next();
  });
  app.get('/admin', async (c) => {
    const { results } = await c.env.DB.prepare(
      `SELECT u.id, u.email, c.id AS course_id, c.title,
              EXISTS (SELECT 1 FROM entitlements e WHERE e.customer_id = u.id AND e.course_id = c.id AND e.revoked_at IS NULL) AS has
         FROM customers u CROSS JOIN courses c ORDER BY u.id, c.id LIMIT 200`,
    ).all<{ id: number; email: string; course_id: number; title: string; has: number }>();
    return render(c, <Page title="Администрация"><h1>Права</h1>
      {results.map((r) => <form method="post" action={r.has ? '/admin/revoke' : '/admin/grant'}>
        <input type="hidden" name="customer" value={String(r.id)} /><input type="hidden" name="course" value={String(r.course_id)} />
        {r.email}: {r.title} <button>{r.has ? 'Отнеми' : 'Дай достъп'}</button></form>)}
    </Page>);
  });
  const ids = async (c: Ctx) => {
    const f = await c.req.parseBody();
    const customer = Number(f.customer), course = Number(f.course);
    return Number.isInteger(customer) && Number.isInteger(course) && customer > 0 && course > 0 ? { customer, course } : null;
  };
  app.post('/admin/grant', async (c) => {
    const f = await ids(c);
    if (!f) return c.text('Bad request', 422);
    await grantEntitlement(c.env.DB, { customerId: f.customer, courseId: f.course, origin: 'manual', orderId: null, reason: 'Проба', grantedBy: c.get('session')!.email }, now());
    return c.redirect('/admin', 303);
  });
  app.post('/admin/revoke', async (c) => {
    const f = await ids(c);
    if (!f) return c.text('Bad request', 422);
    await revokeEntitlement(c.env.DB, f.customer, f.course, c.get('session')!.email, 'Проба', now());
    return c.redirect('/admin', 303);
  });

  return app;
}
