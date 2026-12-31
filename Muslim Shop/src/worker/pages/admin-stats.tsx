import type { FC } from 'hono/jsx';
import type { CourseName } from '../db/people';
import { PERIODS, dayStart, type Choice, type PeriodName, type Stats } from '../domain/stats';
import { date, price } from '../lib/text';
import { Shell } from '../ui/admin';

const TITLES: Record<PeriodName, string> = { dnes: 'Днес', 7: '7 дни', 30: '30 дни', nachalo: 'От началото', dati: 'Две дати' };
const APPS: Record<string, string> = { tiktok: 'TikTok', facebook: 'Facebook', instagram: 'Instagram', other: 'Друг браузър' };
const SOURCES_MAX = 20;

const num = (n: number) => n.toLocaleString('bg-BG');
const count = (n: number, one: string, many: string) => `${num(n)} ${n === 1 ? one : many}`;
const money = (cents: number) => (cents < 0 ? `−${price(-cents)}` : price(cents));

interface Step { name: string; n: number; of?: number; note?: string }
/** „n от m“ само когато второто число наистина е част от първото. */
function steps(s: Stats, oneCourse: boolean): Step[] {
  return [
    { name: 'Посещения', n: s.visits },
    { name: 'Пуснаха безплатния урок', n: s.started, of: s.visits },
    { name: 'Изгледаха го докрай', n: s.completed, of: s.started },
    { name: 'Видяха цената', n: s.priceSeen }, // вижда се и без гледане, затова не е част от предишната стъпка
    { name: 'Натиснаха „Искам курса“', n: s.clicked, of: s.priceSeen },
    oneCourse ? { name: 'Създадоха акаунт', n: s.registrations, note: 'общо' }
      : { name: 'Създадоха акаунт', n: s.registrations, of: s.beyondEvents ? undefined : s.clicked },
    { name: 'Подадоха заявка', n: s.orders, of: oneCourse ? undefined : s.registrations },
    { name: 'Платиха', n: s.sales, of: s.orders },
  ];
}

const Path: FC<{ s: Stats; course: CourseName | null }> = ({ s, course }) => {
  const list = steps(s, course !== null), max = Math.max(1, ...list.map((x) => x.n));
  return (
    <div class="pan gap"><h2>Докъде стигат хората</h2>
      <p class="muted">Вдясно е колко остават от предишната стъпка.</p>
      {course && <p class="warnb gap">Избран е един курс. Отварянията на началната страница не влизат тук, защото тя е обща за всички курсове. Акаунтите също са общи: един акаунт важи за целия сайт.</p>}
      {s.beyondEvents && <p class="warnb gap">Посещенията и гледанията се пазят 13 месеца, а акаунтите и заявките остават. Затова за този период първите пет числа обхващат по-малко време от останалите.</p>}
      <ol class="fun" role="list">{list.map(({ name, n, of, note }) => (
        <li><span>{name}</span>
          <span class="b">{n > 0 && <svg aria-hidden="true" width={`${(100 * n / max).toFixed(2)}%`} height="20" />}<span>{num(n)}</span></span>
          <span class="o">{note ?? (of && n <= of ? `${num(n)} от ${num(of)}` : '')}</span></li>
      ))}</ol>
    </div>
  );
};

const Sources: FC<{ s: Stats }> = ({ s }) => {
  const rest = s.sources.slice(SOURCES_MAX), sum = (k: 'visits' | 'started') => rest.reduce((t, r) => t + r[k], 0);
  const rows = s.sources.slice(0, SOURCES_MAX).map((r) => ({ ...r, source: r.source || 'Без източник' }));
  if (rest.length) rows.push({ source: `Още ${count(rest.length, 'линк', 'линка')}`, visits: sum('visits'), started: sum('started') });
  return (
    <div class="pan"><h2 id="src-t">Откъде идват</h2>
      {rows.length ? <div class="scr" tabindex={0} role="group" aria-labelledby="src-t"><table>
        <thead><tr><th scope="col">Линк</th><th scope="col">Посещения</th><th scope="col">Пуснаха урока</th></tr></thead>
        <tbody>{rows.map((r) => <tr><td>{r.source}</td><td>{num(r.visits)}</td><td>{num(r.started)}</td></tr>)}</tbody>
      </table></div> : <p class="muted gap">Няма посещения за този период.</p>}
    </div>
  );
};

const Errors: FC<{ s: Stats }> = ({ s }) => (
  <div class="pan"><h2 id="err-t">Къде видеото не тръгна</h2>
    {s.errors.length ? <><p class="muted">Колко пъти безплатното видео е спряло и не е продължило, според приложението.</p>
      <div class="scr" tabindex={0} role="group" aria-labelledby="err-t"><table>
        <thead><tr><th scope="col">Приложение</th><th scope="col">Грешки</th></tr></thead>
        <tbody>{s.errors.map((e) => <tr><td>{APPS[e.app] ?? e.app}</td><td>{num(e.n)}</td></tr>)}</tbody>
      </table></div></> : <p class="muted gap">Няма записани грешки за този период.</p>}
  </div>
);

interface Props { now: number; choice: Choice; courses: CourseName[]; course: CourseName | null; problem: string | null; stats: Stats | null }
export const StatsPage: FC<Props> = ({ now, choice, courses, course, problem, stats: s }) => {
  const { name, first, last } = choice, custom = name === 'dati', kurs = course ? `&kurs=${course.id}` : '';
  // „Две дати“ започва от дните, които вече се виждат.
  const href = (p: PeriodName) => `/admin/statistika?period=${p}${p === 'dati' ? `&ot=${first}&do=${last}` : ''}${kurs}`;
  const day = (d: string) => date(dayStart(d), now);
  const empty = s && [s.visits, s.started, s.completed, s.priceSeen, s.clicked, s.registrations, s.orders, s.sales, s.refunds].every((n) => n === 0);
  const bad = custom && choice.problem ? { 'aria-invalid': 'true' as const, 'aria-describedby': 'problem' } : {};
  return (
    <Shell title="Числа" here="statistika">
      <h1>Числа</h1>
      <div class="per">
        <div class="chips" role="group" aria-label="Период">{PERIODS.map((p) =>
          <a href={href(p)} aria-current={p === name ? 'true' : undefined}>{TITLES[p]}</a>)}</div>
        <form class="find2" id="izbor" method="get" action="/admin/statistika">
          <input type="hidden" name="period" value={name} />
          <div class="f"><label for="kurs">Курс</label><select id="kurs" name="kurs">
            <option value="">Всички курсове</option>
            {courses.map((k) => <option value={String(k.id)} selected={k.id === course?.id}>{k.title}</option>)}
          </select></div>
          {!custom && <button class="btn">Покажи</button>}
        </form>
      </div>
      {custom && <div class="pan gap days">
        <div class="two2">
          <div class="f"><label for="ot">От</label><input type="date" id="ot" name="ot" form="izbor" required value={first} {...bad} /></div>
          <div class="f"><label for="do">До</label><input type="date" id="do" name="do" form="izbor" required value={last} {...bad} /></div>
        </div>
        <button class="btn gap" form="izbor">Покажи</button>
      </div>}
      {problem && <p class="pan gap" role="alert" id="problem">{problem}</p>}
      {s && <>
        <p class="muted gap">{name === 'nachalo' ? 'От началото до днес' : first === last ? day(first) : `От ${day(first)} до ${day(last)}`}{course && `, само „${course.title}“`}</p>
        <div class="kpi">
          <div class="pan"><span class="muted">Оборот</span><strong>{money(s.revenueCents)}</strong><span class="muted">{count(s.sales, 'продажба', 'продажби')}</span></div>
          <div class="pan"><span class="muted">Върнати суми</span><strong>{money(s.refundedCents)}</strong><span class="muted">{count(s.refunds, 'връщане', 'връщания')}</span></div>
          <div class="pan"><span class="muted">Остава</span><strong>{money(s.revenueCents - s.refundedCents)}</strong><span class="muted">Оборот без върнатото</span></div>
        </div>
        {empty ? <p class="pan gap">Още няма данни за този период.</p> : <Path s={s} course={course} />}
        {!empty && <Sources s={s} />}
        {(!empty || s.errors.length > 0) && <Errors s={s} />}
        <div class="pan"><h2>Как да ги четете</h2><div class="read">
          <p>Посещенията са отваряния, а не отделни хора. Гледането е анонимно, затова не се вижда дали точно този зрител е купил. При малки числа един-двама души променят много, затова не бързайте с изводите.</p>
          <p>Продажбата се брои в деня на плащането и остава там, дори сумата после да е върната. Връщането се брои в своя ден. Тестовите заявки не влизат, а изтритите акаунти вече не се броят.</p>
          <p>Посещенията и гледанията се пазят 13 месеца.</p>
        </div></div>
      </>}
    </Shell>
  );
};
