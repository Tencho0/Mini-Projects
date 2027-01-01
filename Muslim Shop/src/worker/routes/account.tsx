import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { errors, type JWTVerifyGetKey } from 'jose';
import type { App, Ctx, Tools } from '../app';
import { publishedCourses } from '../db/courses';
import { activeRights, progressOf } from '../db/library';
import { myOrders } from '../db/orders';
import { cleanSource } from '../domain/events';
import { EmailConflict, resolveCustomer } from '../domain/customers';
import { myCourses } from '../domain/library';
import { detectApp } from '../lib/embedded';
import { verifyFirebaseToken, type AccountLookup, type AccountState, type FirebaseIdentity, type UnlinkGoogle } from '../lib/firebase-token';
import { nextFromContinue, safeNext } from '../lib/safe-next';
import { COOKIE, createSession, endAllSessions, endSession } from '../lib/session';
import { LoginPage, type LinkKind, type Start } from '../pages/login';
import { Profile } from '../pages/profile';

/** Токен от вход преди повече от 5 минути не прави сесия: така откраднат стар токен е безполезен. */
const LOGIN_MAX_AGE_S = 300;
const LINKS: readonly LinkKind[] = ['verifyEmail', 'verifyAndChangeEmail', 'recoverEmail', 'resetPassword'];

export function accountRoutes(app: App, { render, site, now, readJson, withFree }: Tools, { keys, lookup, unlink }: { keys: JWTVerifyGetKey; lookup: AccountLookup; unlink: UnlinkGoogle }) {
  const login = (c: Ctx, start: Start, link: LinkKind | null, next: string, visit?: { viewId: string; source: string | null }) => render(c,
    <LoginPage site={site(c)} start={start} link={link} next={next} visit={visit} embedded={detectApp(c.req.header('User-Agent')) !== 'other'} open={c.env.REGISTRATION_OPEN === '1'} />);

  app.get('/vhod', (c) => {
    const next = safeNext(c.req.query('next'), new URL(c.req.url).origin);
    const mode = c.req.query('rezhim');
    if (c.get('session') && !mode) return c.redirect(next, 303);
    if (mode === 'parola' || c.get('session')) return login(c, mode === 'registratsia' ? mode : 'parola', null, next);
    const source = cleanSource(c.req.query('s')) ?? cleanSource(new URL(next).searchParams.get('s')); // от курса източникът идва в „next“
    return login(c, mode === 'registratsia' ? mode : 'vhod', null, next, { viewId: crypto.randomUUID(), source });
  });

  // Линковете от писмата на Firebase.
  app.get('/akaunt', (c) => {
    const next = nextFromContinue(c.req.query('continueUrl'), new URL(c.req.url).origin);
    const link = LINKS.find((l) => l === c.req.query('mode'));
    if (!link || !c.req.query('oobCode')) return login(c, 'nevaliden', null, next);
    return login(c, link === 'resetPassword' ? 'nova-parola' : 'potvardi', link, next);
  });

  app.post('/api/sesiya', async (c) => {
    const body = await readJson(c, 6000) as { id_token?: unknown; remember?: unknown } | null;
    if (typeof body?.id_token !== 'string') return c.json({ error: 'invalid' }, 400);

    const t = now();
    let who: FirebaseIdentity;
    try {
      who = await verifyFirebaseToken(body.id_token, c.env.FIREBASE_PROJECT_ID, keys, t);
    } catch (e) {
      // Ключовете на Google не се изтеглиха: проблемът не е във входа на човека.
      const down = e instanceof errors.JWKSTimeout || e instanceof TypeError || (e as { code?: string }).code === 'ERR_JOSE_GENERIC';
      return down ? c.json({ error: 'unavailable' }, 503) : c.json({ error: 'stale' }, 401);
    }
    if (who.authTime < t - LOGIN_MAX_AGE_S) return c.json({ error: 'stale' }, 401);
    if (!who.emailVerified) return c.json({ error: 'unverified' }, 403);
    const invited = (c.env.TEST_EMAILS ?? '').toLowerCase().split(',').map((e) => e.trim()).filter(Boolean);
    if (c.env.REGISTRATION_OPEN !== '1' && !invited.includes(who.email)) return c.json({ error: 'closed' }, 403);

    let account: AccountState;
    try {
      account = await lookup(body.id_token, c.env.FIREBASE_API_KEY);
    } catch {
      return c.json({ error: 'unavailable' }, 503); // без проверка няма вход
    }
    if (account.disabled || who.authTime < account.validSince || !account.emailVerified || account.email !== who.email) return c.json({ error: 'stale' }, 401);

    // Само по номера на Google акаунта. Имейлът не стига: към него може да се свърже чужд Google профил.
    const isAdmin = !!c.env.ADMIN_GOOGLE_ID && who.googleId === c.env.ADMIN_GOOGLE_ID;
    // Който е знаел паролата, може да е свързал своя Google профил. Firebase го пази и след нова парола, а с него може
    // пак да се сменят паролата и имейлът. Затова не го пускаме, а при вход с парола го махаме.
    if (!isAdmin && who.provider === 'google.com' && account.googleEmail !== account.email) return c.json({ error: 'google' }, 403);
    if (who.provider === 'password' && account.googleEmail !== null && account.googleEmail !== account.email) {
      try { await unlink(body.id_token, c.env.FIREBASE_API_KEY); } catch { return c.json({ error: 'unavailable' }, 503); }
    }

    let customer: { id: number; emailChanged: boolean };
    try {
      customer = await resolveCustomer(c.env.DB, who.uid, who.email, t);
    } catch (e) {
      if (e instanceof EmailConflict) return c.json({ error: 'conflict' }, 409);
      throw e;
    }
    // Първоначална настройка: показва номера на поканен човек в пробната среда, за да се запише като тайна.
    if (!c.env.ADMIN_GOOGLE_ID && c.env.STAGE !== 'production' && who.googleId && invited.includes(who.email)) console.log(JSON.stringify({ google_id: who.googleId }));
    const s = await createSession(c.env.DB, {
      customerId: customer.id, isAdmin, remember: body.remember === true,
      validSince: customer.emailChanged ? t : account.validSince, // нов имейл: излизане от всички устройства
      previousId: getCookie(c, COOKIE) ?? null,
    }, t);
    setCookie(c, COOKIE, s.id, { path: '/', secure: true, httpOnly: true, sameSite: 'Lax', maxAge: s.maxAge });
    return c.body(null, 204);
  });

  app.post('/izhod', async (c) => {
    const s = c.get('session');
    const all = (await c.req.parseBody()).all === '1';
    if (s) await (all ? endAllSessions(c.env.DB, s.customerId) : endSession(c.env.DB, s.idHash));
    deleteCookie(c, COOKIE, { path: '/', secure: true });
    return c.redirect('/', 303);
  });

  app.get('/profil', async (c) => {
    const me = c.get('session');
    if (!me) return c.redirect('/vhod?next=%2Fprofil', 303);
    const [orders, course, courses, rights, progress] = await Promise.all([myOrders(c.env.DB, me.customerId, now()), withFree(c),
      publishedCourses(c.env.DB), activeRights(c.env.DB, me.customerId), progressOf(c.env.DB, me.customerId)]);
    const [mine] = myCourses(courses, rights, progress, now());
    return render(c, <Profile site={site(c)} me={me} orders={orders} course={course} mine={mine} now={now()} />);
  });
}
