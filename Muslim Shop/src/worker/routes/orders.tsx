import type { App, Ctx, Tools } from '../app';
import { publishedCourses } from '../db/courses';
import { myOrder, standing } from '../db/orders';
import { cleanSource } from '../domain/events';
import { createOrder, payee, readOrder, readWithdrawal, recordWithdrawal } from '../domain/orders';
import { isCode } from '../domain/order-code';
import { AlreadyYours, NoOrder, OrderFormPage, OrderPage, SalesClosed } from '../pages/orders';
import { WithdrawalConfirm, WithdrawalDone, WithdrawalFailed, WithdrawalPage } from '../pages/withdrawal';

/** Заявка, състоянието ѝ и отказ от договора. */
export function ordersRoutes(app: App, { render, site, now }: Tools) {
  const toLogin = (c: Ctx) => {
    const s = cleanSource(c.req.query('s'));
    return c.redirect(`/vhod?next=${encodeURIComponent(c.req.path + (s ? `?s=${s}` : ''))}`, 303);
  };
  const toOrder = (c: Ctx, code: string) => c.redirect(`/zayavka/${code}`, 303);

  /** Който може да поръча, получава курса. Всички останали получават готов отговор. */
  async function open(c: Ctx, kurs: string) {
    const [course] = await publishedCourses(c.env.DB, kurs);
    if (!course) return { stop: await c.notFound() };
    const me = c.get('session');
    if (!me) return { stop: toLogin(c) };
    const { waiting, hasRight } = await standing(c.env.DB, me.customerId, course.id, now());
    if (waiting) return { stop: toOrder(c, waiting) };
    if (hasRight) return { stop: await render(c, <AlreadyYours site={site(c)} />, 409) };
    const ready = payee(c.env) !== null;
    if (course.salesOpen && !ready) console.error(JSON.stringify({ error: 'missing PAYEE_NAME or IBAN' }));
    if (!course.salesOpen || !ready) return { stop: await render(c, <SalesClosed site={site(c)} course={course} />, 409) };
    return { course, me };
  }

  app.get('/kursove/:kurs/zayavka', async (c) => {
    const { stop, course, me } = await open(c, c.req.param('kurs'));
    return stop ?? render(c, <OrderFormPage site={site(c)} course={course} email={me.email} now={now()} visit={{ viewId: crypto.randomUUID(), source: cleanSource(c.req.query('s')) }} />);
  });
  app.post('/kursove/:kurs/zayavka', async (c) => {
    const { stop, course, me } = await open(c, c.req.param('kurs'));
    if (stop) return stop;
    const form = readOrder(await c.req.parseBody());
    if (Object.keys(form.errors).length) return render(c, <OrderFormPage site={site(c)} course={course} email={me.email} now={now()} form={form} />, 422);
    const code = await createOrder(c.env.DB, { customerId: me.customerId, courseId: course.id, payer: form.payer }, now());
    if (code) return toOrder(c, code);
    // Междувременно продажбата е спряла или човекът е получил достъп.
    const again = await open(c, c.req.param('kurs'));
    if (again.stop) return again.stop;
    throw new Error('order');
  });

  app.get('/zayavka/:code', async (c) => {
    const me = c.get('session');
    if (!me) return toLogin(c);
    const order = await myOrder(c.env.DB, me.customerId, c.req.param('code'), now());
    if (!order) return render(c, <NoOrder site={site(c)} />, 404);
    const [course] = await publishedCourses(c.env.DB, order.slug);
    return render(c, <OrderPage site={site(c)} order={order} course={course} email={me.email} now={now()} />);
  });

  app.get('/otkaz', (c) => render(c, <WithdrawalPage site={site(c)} form={{ code: '', name: '', email: c.get('session')?.email ?? '', errors: {} }} />));
  app.post('/otkaz', async (c) => {
    const f = await c.req.parseBody(), form = readWithdrawal(f);
    if (Object.keys(form.errors).length) return render(c, <WithdrawalPage site={site(c)} form={form} />, 422);
    if (f.stapka === 'promeni') return render(c, <WithdrawalPage site={site(c)} form={form} />);
    // Проверява се само дали кодът е верен като число. Дали има такава заявка не се казва.
    if (f.stapka !== 'potvardi') return render(c, <WithdrawalConfirm site={site(c)} form={form} odd={!isCode(form.code)} />);
    let at: number | null;
    try {
      at = await recordWithdrawal(c.env.DB, form, now());
    } catch (e) {
      console.error(JSON.stringify({ error: (e as Error).name, route: '/otkaz', method: 'POST' }));
      return render(c, <WithdrawalFailed site={site(c)} form={form} />, 503);
    }
    if (at !== null) return render(c, <WithdrawalDone site={site(c)} form={form} at={at} />);
    c.header('Cache-Control', 'no-store');
    return c.html(`<!doctype html>${<WithdrawalFailed site={site(c)} form={form} />}`, 429);
  });
}
