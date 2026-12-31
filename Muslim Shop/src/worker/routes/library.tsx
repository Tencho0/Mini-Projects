import type { App, Tools } from '../app';
import { publishedCourses } from '../db/courses';
import { activeRights, findBooklet, progressOf, saveProgress } from '../db/library';
import { ordersOf } from '../db/people';
import { canWatch, findVideo } from '../domain/access';
import { myCourses } from '../domain/library';
import { BookletMessage, Library } from '../pages/library';

/** „Моите курсове“, прогрес и книжка. */
export function libraryRoutes(app: App, { render, site, now, readJson, withFree }: Tools) {
  app.get('/moite-kursove', async (c) => {
    const me = c.get('session');
    if (!me) return c.redirect('/vhod?next=%2Fmoite-kursove', 303);
    const [courses, rights, progress] = await Promise.all([publishedCourses(c.env.DB), activeRights(c.env.DB, me.customerId), progressOf(c.env.DB, me.customerId)]);
    const mine = myCourses(courses, rights, progress, now());
    if (mine.length) return render(c, <Library site={site(c)} courses={mine} now={now()} />);
    const [orders, course] = await Promise.all([ordersOf(c.env.DB, me.customerId), withFree(c)]);
    const waiting = orders.find((o) => o.status === 'awaiting_payment' && o.expiresAt > now());
    return render(c, <Library site={site(c)} courses={[]} waiting={waiting} suggestion={course} now={now()} />);
  });

  app.put('/api/progress/:kurs/:urok', async (c) => {
    const me = c.get('session');
    if (!me) return c.json({ error: 'login' }, 401);
    const at = (await readJson(c) as { position_s?: unknown } | null)?.position_s;
    if (typeof at !== 'number' || !Number.isSafeInteger(at) || at < 0) return c.json({ error: 'invalid' }, 400);
    const { kurs, urok } = c.req.param();
    const access = await findVideo(c.env.DB, kurs, urok, me);
    // Администраторът тук е обикновен човек: прогрес има само този, който има право, и само в излязъл урок.
    if (!access?.hasActiveRight || !canWatch({ ...me, isAdmin: false }, access)) return c.json({ error: 'forbidden' }, 403);
    await saveProgress(c.env.DB, me.customerId, kurs, urok, at, now());
    return c.body(null, 204);
  });

  app.get('/knizhka/:kurs', async (c) => {
    const me = c.get('session');
    const slug = c.req.param('kurs');
    if (!me) return c.redirect(`/vhod?next=${encodeURIComponent(c.req.path)}`, 303);
    const booklet = await findBooklet(c.env.DB, slug, me.customerId);
    if (!booklet) return c.notFound();
    if (!booklet.hasRight) return render(c, <BookletMessage site={site(c)} slug={slug} allowed={false} />, 403);
    const file = booklet.key && await c.env.MEDIA.get(booklet.key);
    if (!file) return render(c, <BookletMessage site={site(c)} slug={slug} allowed />, 404);
    return c.body(file.body, 200, {
      'Content-Type': 'application/pdf', 'Content-Length': String(file.size), 'Cache-Control': 'private, no-store',
      'Content-Disposition': `attachment; filename="knizhka-${slug.replace(/[^a-z0-9-]/gi, '')}.pdf"`,
    });
  });
}
