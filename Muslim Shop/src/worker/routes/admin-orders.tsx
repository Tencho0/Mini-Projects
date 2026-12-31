import type { App, Ctx, Tools } from '../app';
import { codeByRef, findOrder, findWithdrawal, looksMistyped, lostWithdrawals, LOST_LIMIT, searchOrders, searchWords, today, FILTERS, type AdminOrder } from '../db/admin-orders';
import { isoDay } from '../domain/lessons';
import { ADMIN_NOTE_MAX, NOTE_MAX, cancelOrder, dayTime, dismissWithdrawals, handleWithdrawal, markPaid, markRefunded, readCents, saveNote, undoPaid } from '../domain/payments';
import { videoErrors } from '../domain/stats';
import { price } from '../lib/text';
import { ORDERS, OrdersPage, type List, type Refusal } from '../pages/admin-orders';
import { TodayPage } from '../pages/admin-today';
import type { Notice } from '../ui/admin';

const DONE: Record<string, string> = {
  plateno: 'Готово. Курсът вече е отворен.',
  zapisano: 'Плащането е записано. Човекът вече имаше достъп до курса, затова не е даден втори.',
  varnato: 'Връщането е записано. По-долу се вижда дали човекът още има достъп.',
  otmenena: 'Заявката е отменена.',
  greshka: 'Плащането е махнато и не влиза в „Числа“. По-долу се вижда в какво състояние е заявката и дали човекът още има достъп.',
  belezhka: 'Бележката е запазена.',
  razchisteni: 'Показаните откази с непознат код са отбелязани като обработени.',
  obraboten: 'Отказът е отбелязан като обработен.',
};
/** Стар адрес в историята не бива да твърди, че курсът е отворен, ако после сумата е върната. */
const TRUE_FOR: Record<string, string[]> = { plateno: ['paid'], zapisano: ['paid'], varnato: ['refunded'], otmenena: ['cancelled'], greshka: ['awaiting_payment', 'cancelled'] };
const EARLY_S = 60 * 86400;

/** „Днес“ и „Заявки“: плащане, връщане, отмяна, откази. Пази ги проверката в adminRoutes, затова се закача след нея. */
export function adminOrderRoutes(app: App, { render, now }: Tools) {
  const db = (c: Ctx) => c.env.DB;
  const idOf = (c: Ctx) => Number(c.req.param('id'));
  const me = (c: Ctx) => c.get('session')!.email;
  /** Следа в логовете: кое действие и за кой номер, без код, име и имейл. */
  const trace = (action: string, order: number) => console.log(JSON.stringify({ admin: action, order }));
  const good = (c: Ctx): Notice => { const text = DONE[c.req.query('ok') ?? '']; return text ? { good: true, text } : null; };
  /** Без „\r“: браузърът праща новите редове различно от записаното в базата. */
  const field = (v: unknown) => (typeof v === 'string' ? v.replaceAll('\r\n', '\n').trim() : '');

  const listOf = async (c: Ctx): Promise<List> => {
    const q = (c.req.query('q') ?? '').trim().slice(0, 100), s = c.req.query('s') ?? '', filter = Object.hasOwn(FILTERS, s) ? s : '';
    const words = searchWords(q, now());
    const [found, lost] = await Promise.all([searchOrders(db(c), words, filter, now()), lostWithdrawals(db(c), words)]);
    return { found, lost, q, filter, mistyped: looksMistyped(words) };
  };
  const show = async (c: Ctx, id: number, o: { notice?: Notice; refusal?: Refusal } = {}, status: 200 | 409 | 422 = 200) => {
    const [list, detail] = await Promise.all([listOf(c), findOrder(db(c), id)]);
    if (!detail) return c.notFound();
    const ok = c.req.query('ok') ?? '', stale = TRUE_FOR[ok]?.includes(detail.order.status) === false;
    const notice = o.notice ?? (stale ? null : good(c));
    return render(c, <OrdersPage list={list} now={now()} opened={{ detail, notice, refusal: o.refusal, done: stale ? '' : ok, me: me(c) }} />, status);
  };
  const conflict = (c: Ctx, id: number, text: string, refusal?: Refusal) => show(c, id, { notice: { good: false, text }, refusal }, 409);
  const done = (c: Ctx, id: number, ok: string) => c.redirect(`${ORDERS}/${id}?ok=${ok}`, 303);

  app.get('/admin', async (c) => {
    const [t, errors] = await Promise.all([today(db(c)), videoErrors(db(c), now())]);
    return render(c, <TodayPage today={t} errors={errors} now={now()} />);
  });

  app.get(ORDERS, async (c) => {
    const list = await listOf(c), [only] = list.found.orders;
    // Търсене само по код води направо в заявката.
    if (only && list.found.orders.length === 1 && searchWords(list.q, now()).join() === only.code) return c.redirect(`${ORDERS}/${only.id}`, 303);
    return render(c, <OrdersPage list={list} now={now()} notice={good(c)} />);
  });
  app.get(`${ORDERS}/:id{[0-9]+}`, (c) => show(c, idOf(c)));
  app.get(`${ORDERS}/otkaz/:id{[0-9]+}`, async (c) => {
    const w = await findWithdrawal(db(c), idOf(c));
    if (!w) return c.notFound();
    if (w.orderId !== null) return c.redirect(`${ORDERS}/${w.orderId}`, 303);
    return render(c, <OrdersPage list={await listOf(c)} now={now()} lost={{ w }} />);
  });

  /** Сума, ден и бележка: общото между плащане и връщане. */
  const readMoney = (f: Record<string, unknown>) => {
    const values = { amount: field(f.amount), day: field(f.day), note: field(f.note), ref: field(f.ref) }, errors: Record<string, string> = {};
    const cents = readCents(values.amount), at = dayTime(values.day, now());
    if (!cents) errors.amount = 'Напишете сумата от банката, например 19,90.';
    if (at === null) errors.day = values.day > isoDay(now()) ? 'Тази дата още не е дошла.' : 'Изберете датата от календара.';
    if (values.note.length > NOTE_MAX) errors.note = `Бележката е твърде дълга. Най-много ${NOTE_MAX} знака.`;
    return { values, errors, cents: cents ?? 0, at: at ?? 0 };
  };
  const orderOf = async (c: Ctx): Promise<AdminOrder | null> => (await findOrder(db(c), idOf(c)))?.order ?? null;

  app.post('/admin/orders/:id{[0-9]+}/paid', async (c) => {
    const f = await c.req.parseBody(), o = await orderOf(c);
    if (!o) return c.notFound();
    // Назад няма: платена, върната или останала без акаунт заявка никога не става отново чакаща.
    const payable = o.customerId !== null && (o.status === 'awaiting_payment' || o.status === 'cancelled');
    const { values, errors, cents, at } = readMoney(f);
    // Банките пишат номера ту с интервали, ту с малки букви. Еднаквият вид пази от второ записване на същия превод.
    const ref = values.ref.replace(/\s/g, '').toUpperCase() || null;
    if (!errors.day && at < o.createdAt - EARLY_S) errors.day = 'Датата е много преди заявката. Проверете месеца и годината.';
    if (ref && ref.length > 100) errors.ref = 'Номерът е твърде дълъг. Най-много 100 знака.';
    const refuse = (extra: Partial<Refusal> = {}) => show(c, o.id, { refusal: { form: 'paid', errors, values, ...extra } }, 422);
    if (payable && Object.keys(errors).length) return refuse();
    if (payable && cents !== o.amountCents && f.agreed !== String(cents)) {
      const text = cents < o.amountCents
        ? `Липсват ${price(o.amountCents - cents)}. Не давайте достъп, докато не дойде разликата, и запишете това в бележката.`
        : `Получени са ${price(cents - o.amountCents)} в повече. Дайте достъп, върнете разликата и я запишете в бележката.`;
      return refuse({ warning: { text, cents } });
    }
    const result = payable ? await markPaid(db(c), { orderId: o.id, cents, at, ref, note: values.note, by: me(c) }, now())
      : o.status === 'paid' ? 'already' : o.status === 'refunded' ? 'refunded' : 'deleted';
    if (result === 'missing') return c.notFound();
    if (result === 'already') return conflict(c, o.id, 'Тази заявка вече е отбелязана като платена. Нищо не е записано втори път.');
    if (result === 'refunded') return conflict(c, o.id, 'Сумата по тази заявка вече е върната. За ново плащане човекът подава нова заявка. Нищо не е променено.');
    if (result === 'deleted') return conflict(c, o.id, 'Акаунтът е изтрит и достъп не може да се даде. Върнете парите на платеца. Нищо не е записано.');
    if (result === 'ref') {
      errors.ref = `Този превод вече е записан по заявка ${await codeByRef(db(c), ref!) ?? ''}. Проверете номера.`;
      return refuse();
    }
    trace('paid', o.id);
    return done(c, o.id, result === 'ok' ? 'plateno' : 'zapisano');
  });

  app.post('/admin/orders/:id{[0-9]+}/refund', async (c) => {
    const f = await c.req.parseBody(), o = await orderOf(c);
    if (!o) return c.notFound();
    if (o.status === 'paid') {
      const { values, errors, cents, at } = readMoney(f);
      if (!values.note) errors.note = 'Напишете причината. Тя остава в историята.';
      if (!errors.amount && cents > o.paidCents!) errors.amount = `По заявката са получени ${price(o.paidCents!)}. Върнатата сума не може да е по-голяма.`;
      if (!errors.day && isoDay(at) < isoDay(o.paidAt!)) errors.day = 'Датата е преди плащането. Проверете я.';
      if (Object.keys(errors).length) return show(c, o.id, { refusal: { form: 'refund', errors, values } }, 422);
      if (await markRefunded(db(c), { orderId: o.id, cents, at, note: values.note, by: me(c) }, now()) === 'ok') {
        trace('refund', o.id);
        return done(c, o.id, 'varnato');
      }
    }
    // Състоянието се чете наново: другият прозорец може току-що да го е сменил.
    return conflict(c, o.id, (await orderOf(c))?.status === 'refunded' ? 'Връщането по тази заявка вече е записано. Нищо не е записано втори път.'
      : 'Заявката не е платена и няма какво да се връща. Нищо не е променено.');
  });

  app.post('/admin/orders/:id{[0-9]+}/greshka', async (c) => {
    const f = await c.req.parseBody(), o = await orderOf(c);
    if (!o) return c.notFound();
    if (o.status !== 'paid') return conflict(c, o.id, 'Тази заявка не е отбелязана като платена. Нищо не е променено.');
    if (f.sure !== '1') return show(c, o.id, { refusal: { form: 'undo', errors: { sure: 'Първо проверете в банката и го потвърдете.' }, values: {} } }, 422);
    const note = `Отбелязано по грешка: махнато е плащане от ${isoDay(o.paidAt!)} за ${price(o.paidCents!)}${o.paymentRef ? `, номер ${o.paymentRef}` : ''}.`;
    if (!await undoPaid(db(c), { orderId: o.id, cents: o.paidCents!, at: o.paidAt!, note, by: me(c) }, now())) return conflict(c, o.id, 'Заявката току-що е променена от друг прозорец. Вижте сегашното ѝ състояние. Нищо не е променено.');
    trace('undo', o.id);
    return done(c, o.id, 'greshka');
  });

  app.post('/admin/orders/:id{[0-9]+}/cancel', async (c) => {
    const id = idOf(c), result = await cancelOrder(db(c), id, now());
    if (result === 'missing') return c.notFound();
    if (result === 'not_waiting') return conflict(c, id, 'Отменя се само заявка, която чака плащане. Вижте сегашното ѝ състояние. Нищо не е променено.');
    trace('cancel', id);
    return done(c, id, 'otmenena');
  });

  app.post('/admin/orders/:id{[0-9]+}', async (c) => {
    const id = idOf(c), f = await c.req.parseBody(), note = field(f.note), isTest = f.is_test === '1';
    const refusal = (errors: Record<string, string>): Refusal => ({ form: 'note', errors, values: { note, is_test: isTest ? '1' : '' } });
    if (note.length > ADMIN_NOTE_MAX) return show(c, id, { refusal: refusal({ note: `Бележката е твърде дълга. Най-много ${ADMIN_NOTE_MAX} знака.` }) }, 422);
    const result = await saveNote(db(c), id, { note, was: field(f.was), isTest });
    if (result === 'missing') return c.notFound();
    if (result === 'changed') return conflict(c, id, 'Бележката е променена от друг прозорец. Горе е новата, а вашата е във формуляра. Съберете ги и запазете пак.', refusal({}));
    trace('note', id);
    return done(c, id, 'belezhka');
  });

  app.post('/admin/withdrawals/dismiss', async (c) => {
    const f = await c.req.parseBody(), ids = field(f.ids).split(',').map(Number).filter((n) => Number.isSafeInteger(n) && n > 0).slice(0, LOST_LIMIT);
    if (f.seen !== '1' || !ids.length) return c.redirect(`${ORDERS}?s=otkazi`, 303);
    const n = await dismissWithdrawals(db(c), ids, now());
    console.log(JSON.stringify({ admin: 'dismiss', withdrawals: n }));
    return c.redirect(`${ORDERS}?s=otkazi&ok=razchisteni`, 303);
  });

  app.post('/admin/withdrawals/:id{[0-9]+}/handled', async (c) => {
    const w = await findWithdrawal(db(c), idOf(c)), f = await c.req.parseBody();
    if (!w) return c.notFound();
    const say = async (status: 409 | 422, o: { notice?: Notice; refusal?: Refusal }) => w.orderId !== null ? show(c, w.orderId, o, status)
      : render(c, <OrdersPage list={await listOf(c)} now={now()} lost={{ w, ...o }} />, status);
    if (w.handledAt === null) {
      const errors: Record<string, string> = {};
      if (w.email && f.confirmed !== '1') errors.confirmed = 'Първо потвърдете получаването.';
      if (f.settled !== '1') errors.settled = 'Този бутон не връща пари и не спира достъпа. Ако има платена сума, първо запишете връщането.';
      if (Object.keys(errors).length) return say(422, { refusal: { form: 'handled', id: w.id, errors, values: { confirmed: String(f.confirmed ?? ''), settled: String(f.settled ?? '') } } });
      if (await handleWithdrawal(db(c), w.id, now())) {
        console.log(JSON.stringify({ admin: 'withdrawal', withdrawal: w.id }));
        return w.orderId !== null ? done(c, w.orderId, 'obraboten') : c.redirect(`${ORDERS}?s=otkazi&ok=obraboten`, 303);
      }
    }
    return say(409, { notice: { good: false, text: 'Този отказ вече е отбелязан като обработен. Нищо не е променено.' } });
  });
}
