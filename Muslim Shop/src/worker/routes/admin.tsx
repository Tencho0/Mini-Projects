import type { App, Ctx, Tools } from '../app';
import { courseNames, findPerson, ordersOf, rightsOf, searchPeople } from '../db/people';
import { deleteCustomer, isEmail, moveToEmail } from '../domain/customers';
import { grantEntitlement, revokeEntitlement } from '../domain/entitlements';
import { endAllSessions } from '../lib/session';
import { PeoplePage, REASON_MAX, type Refusal } from '../pages/people';
import { Refused, type Notice } from '../ui/admin';

const PEOPLE = '/admin/potrebiteli';
const DONE: Record<string, string> = {
  izhod: 'Всички входове са прекратени.',
  vrazka: 'Старата връзка с Firebase е махната и всички устройства са излезли. Човекът влиза с акаунта, който има сега с този имейл. Курсовете и прогресът му са запазени.',
  imeil: 'Имейлът е сменен и всички устройства са излезли. Пишете на човека да се регистрира с новия адрес. Курсовете и прогресът му ще го чакат. Накрая изтрийте стария му акаунт и от Firebase: с него още може да се влезе, но като нов човек без курсове.',
  iztrit: 'Акаунтът е изтрит.',
  dostap: 'Достъпът е даден.',
  otnet: 'Достъпът е отнет. Причината е записана в историята.',
};

export function adminRoutes(app: App, { render, site, now }: Tools) {
  // Една проверка за всичко под /admin. Нов маршрут не може да я забрави.
  app.use('/admin/*', async (c, next) => {
    const s = c.get('session');
    if (!s && c.req.method === 'GET') {
      const u = new URL(c.req.url);
      return c.redirect(`/vhod?next=${encodeURIComponent(u.pathname + u.search)}`, 303);
    }
    if (!s?.isAdmin) return render(c, <Refused />, 403);
    await next();
  });

  const good = (c: Ctx): Notice => { const text = DONE[c.req.query('ok') ?? '']; return text ? { good: true, text } : null; };
  const people = async (c: Ctx, id: number | null, notice: Notice, status: 200 | 409 | 422 = 200, refused?: Refusal) => {
    const q = (c.req.query('q') ?? '').trim().slice(0, 100);
    const [list, person] = await Promise.all([searchPeople(c.env.DB, q), id === null ? null : findPerson(c.env.DB, id)]);
    if (id === null) return render(c, <PeoplePage site={site(c)} {...list} q={q} now={now()} notice={notice} />);
    if (!person) return c.notFound();
    const [orders, rights, courses] = await Promise.all([ordersOf(c.env.DB, id), rightsOf(c.env.DB, id), courseNames(c.env.DB)]);
    return render(c, <PeoplePage site={site(c)} {...list} q={q} now={now()} detail={{ person, orders, rights, courses, notice, refused, me: c.get('session')!.email }} />, status);
  };
  /** Отказ: същият формуляр остава отворен с написаното. */
  const say = async (c: Ctx, id: number, status: 409 | 422, text: string) => {
    const f = await c.req.parseBody(), read = (k: string) => (typeof f[k] === 'string' ? f[k] : '');
    return people(c, id, { good: false, text }, status, { form: c.req.path.replace(/^.*\/potrebiteli\/\d+\//, ''), email: read('email'), reason: read('reason') });
  };
  const idOf = (c: Ctx) => Number(c.req.param('id'));
  /** Следа в логовете: кое действие и за кой номер, без имейл. */
  const trace = (action: string, customer: number) => console.log(JSON.stringify({ admin: action, customer }));

  app.get(PEOPLE, (c) => people(c, null, good(c)));
  app.get(`${PEOPLE}/:id{[0-9]+}`, (c) => people(c, idOf(c), good(c)));

  app.post(`${PEOPLE}/:id{[0-9]+}/izhod`, async (c) => {
    const id = idOf(c);
    if (!await findPerson(c.env.DB, id)) return c.notFound();
    await endAllSessions(c.env.DB, id);
    trace('logout', id);
    // Ако администраторът прекрати собствените си входове, следващата страница е входът.
    return c.redirect(`${PEOPLE}/${id}?ok=izhod`, 303);
  });

  const reasonOf = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
  const badReason = (s: string) => (!s ? 'Напишете причина. Тя остава в историята.' : s.length > REASON_MAX ? `Причината е твърде дълга. Най-много ${REASON_MAX} знака.` : null);

  app.post(`${PEOPLE}/:id{[0-9]+}/dostap`, async (c) => {
    const id = idOf(c), f = await c.req.parseBody();
    if (!await findPerson(c.env.DB, id)) return c.notFound();
    const course = (await courseNames(c.env.DB)).find((k) => String(k.id) === f.course), reason = reasonOf(f.reason), bad = badReason(reason);
    if (!course) return say(c, id, 422, 'Изберете курс от списъка. Достъп не е даден.');
    if (bad) return say(c, id, 422, bad);
    const given = await grantEntitlement(c.env.DB, { customerId: id, courseId: course.id, origin: 'manual', orderId: null, reason, grantedBy: c.get('session')!.email }, now());
    if (!given) return say(c, id, 409, `Човекът вече има достъп до „${course.title}“. Нищо не е променено.`);
    trace('grant', id);
    return c.redirect(`${PEOPLE}/${id}?ok=dostap`, 303);
  });

  app.post(`${PEOPLE}/:id{[0-9]+}/dostap/:pravo{[0-9]+}/otnemi`, async (c) => {
    const id = idOf(c), reason = reasonOf((await c.req.parseBody()).reason), bad = badReason(reason);
    if (bad) return say(c, id, 422, bad);
    const result = await revokeEntitlement(c.env.DB, { id: Number(c.req.param('pravo')), customerId: id, reason, by: c.get('session')!.email }, now());
    if (result === 'missing') return c.notFound();
    if (result === 'already') return say(c, id, 409, 'Този достъп вече е отнет. Нищо не е променено.');
    trace('revoke', id);
    return c.redirect(`${PEOPLE}/${id}?ok=otnet`, 303);
  });

  app.post(`${PEOPLE}/:id{[0-9]+}/imeil`, async (c) => {
    const id = idOf(c), f = await c.req.parseBody();
    const email = String(f.email ?? '').trim().toLowerCase();
    if (!isEmail(email)) return say(c, id, 422, 'Напишете целия имейл, например ime@example.com.');
    if (f.checked !== '1') return say(c, id, 422, 'Имейлът се сменя едва след проверката и изчакването.');
    const result = await moveToEmail(c.env.DB, id, email);
    if (result === 'missing') return c.notFound();
    if (result === 'same') return say(c, id, 422, 'Това е сегашният имейл и не е свързан с никой вход. Човекът просто влиза или се регистрира с него.');
    if (result === 'taken') return say(c, id, 409, 'С този адрес вече има друг акаунт. Ако е празен и е на същия човек, първо го изтрийте от тази администрация. Във Firebase го оставете: с него човекът ще влезе в стария си профил. После опитайте пак.');
    trace('email', id);
    return c.redirect(`${PEOPLE}/${id}?ok=${result === 'ok' ? 'imeil' : 'vrazka'}`, 303);
  });

  app.post(`${PEOPLE}/:id{[0-9]+}/iztrii`, async (c) => {
    const id = idOf(c), f = await c.req.parseBody();
    const person = await findPerson(c.env.DB, id);
    if (!person) return c.notFound();
    if (String(f.email ?? '').trim().toLowerCase() !== person.email) return say(c, id, 422, 'Това не е имейлът на този човек. Нищо не е изтрито.');
    if (f.firebase !== '1') return say(c, id, 422, 'Акаунтът се трие и на двете места. Нищо не е изтрито.');
    if (person.hasRight && f.rights !== '1') return say(c, id, 409, 'Човекът има достъп до курс. Потвърдете, че ще го загуби. Нищо не е изтрито.');
    await deleteCustomer(c.env.DB, id, now());
    trace('delete', id);
    return c.redirect(`${PEOPLE}?ok=iztrit`, 303);
  });
}
