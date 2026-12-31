import type { FC } from 'hono/jsx';
import type { Today, Withdrawal } from '../db/admin-orders';
import { isoDay } from '../domain/lessons';
import type { VideoErrors } from '../domain/stats';
import { date, price, splitName } from '../lib/text';
import { Shell } from '../ui/admin';
import { openUrl } from './admin-courses';
import { ORDERS, REMIND_AFTER_S, clock } from './admin-orders';

const DAY_S = 86400;
const APPS: Record<string, string> = { tiktok: 'TikTok', instagram: 'Instagram', facebook: 'Facebook' };
const daysAgo = (unix: number, now: number) => Math.round((Date.parse(isoDay(now)) - Date.parse(isoDay(unix))) / (DAY_S * 1000));
const received = (unix: number, now: number) => { const n = daysAgo(unix, now); return `${n === 0 ? 'днес' : n === 1 ? 'вчера' : `на ${date(unix, now)}`} в ${clock(unix)}`; };
const age = (n: number) => (n === 0 ? 'днес' : n === 1 ? 'вчера' : `преди ${n} дни`);

const todo = (w: Withdrawal) => w.orderId === null ? `Кодът „${w.code}“ не е на никоя заявка. Потвърдете получаването и потърсете човека.`
  : w.orderStatus === 'paid' ? `Потвърдете получаването и върнете ${price(w.paidCents!)}.`
    : w.orderStatus === 'refunded' ? 'Сумата вече е върната. Остава да го отбележите като обработен.' : 'По заявката няма записано плащане. Потвърдете получаването.';

/** Грешките през последните 24 часа, събрани по урок. */
function broken(e: VideoErrors) {
  const lessons = new Map<number, { id: number; title: string; n: number; apps: string[] }>();
  for (const r of e.rows) {
    if (!r.day) continue;
    const l = lessons.get(r.lessonId) ?? { id: r.lessonId, title: splitName(r.lesson).name, n: 0, apps: [] };
    l.n += r.day; l.apps.push(r.app);
    lessons.set(r.lessonId, l);
  }
  return [...lessons.values()].sort((a, b) => b.n - a.n);
}

export const TodayPage: FC<{ today: Today; errors: VideoErrors; now: number }> = ({ today: t, errors, now }) => {
  const videos = broken(errors), more = t.withdrawalCount - t.withdrawals.length;
  const old = t.oldest && now - t.oldest.createdAt >= REMIND_AFTER_S;
  return <Shell here="" title="Днес"><h1>Днес</h1><p class="muted">{date(now, now)}</p>
    <div class="pan gap"><h2>Дойде превод?</h2>
      <form class="find2 gap" action={ORDERS} role="search"><div class="f"><label for="q">Код от основанието</label><input id="q" name="q" inputmode="numeric" autocomplete="off" required /></div><button class="btn">Намери заявката</button></form>
      <p class="hint gap">Без код? <a class="lk" href={ORDERS}>Търсете по име, имейл, дата или сума</a></p></div>
    <h2 class="gap">Чака ви</h2>
    {t.withdrawalCount + t.waiting + videos.length === 0 ? <p class="pan gap">Нищо не ви чака днес.</p> : <ul class="todo" role="list">
      {t.withdrawals.map((w) => <li class="hot"><div><b class="cut">Отказ от договора: {w.name ?? 'без име'}</b><span class="muted cut">Получен {received(w.createdAt, now)}. {todo(w)}</span></div>
        <a class="btn" href={w.orderId === null ? `${ORDERS}/otkaz/${w.id}` : `${ORDERS}/${w.orderId}`}>{w.orderId === null ? 'Отвори отказа' : 'Отвори заявката'}</a></li>)}
      {more > 0 && <li class="hot"><div><b>Още откази: {more}</b><span class="muted">Показани са най-старите.</span></div><a class="btn alt" href={`${ORDERS}?s=otkazi`}>Виж всички</a></li>}
      {t.oldest && <li><div><b>{t.waiting === 1 ? '1 заявка чака' : `${t.waiting} заявки чакат`} плащане</b>
        <span class="muted cut">{t.waiting === 1 ? 'Подадена е' : 'Най-старата е подадена'} {age(daysAgo(t.oldest.createdAt, now))}.{old && ` Ако още не сте писали, може да пратите едно напомняне${t.oldest.name ? `: ${t.oldest.name}` : ''}.`}</span></div>
        <a class="btn alt" href={t.waiting === 1 || old ? `${ORDERS}/${t.oldest.id}?s=chakat` : `${ORDERS}?s=chakat`}>{t.waiting === 1 ? 'Виж заявката' : old ? 'Виж най-старата' : 'Виж заявките'}</a></li>}
      {videos.map((v) => <li><div><b>Видеото на „{v.title}“ не е тръгнало {v.n === 1 ? '1 път' : `${v.n} пъти`}</b>
        <span class="muted">През последните 24 часа{v.apps.length === 1 && APPS[v.apps[0]!] ? `, ${v.n === 1 ? '' : 'все '}в ${APPS[v.apps[0]!]}` : ''}.</span></div><a class="btn alt" href={openUrl(v.id)}>Виж урока</a></li>)}
    </ul>}
  </Shell>;
};
