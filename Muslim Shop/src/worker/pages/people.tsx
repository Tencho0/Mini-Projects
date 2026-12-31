import type { FC } from 'hono/jsx';
import type { CourseName, Order, Person, Right } from '../db/people';
import { mailtoOne } from '../domain/letters';
import { date, price } from '../lib/text';
import { BRAND, type Site } from '../ui/layout';
import { Fold } from '../ui/form';
import { Shell, type Notice } from '../ui/admin';
import { ORDERS, STATE } from './admin-orders';

/** Отказаният формуляр: краят на адреса му и написаното в него. */
export interface Refusal { form: string; email: string; reason: string }
/** me: имейлът на влезлия администратор. */
export interface Detail { person: Person; orders: Order[]; rights: Right[]; courses: CourseName[]; notice: Notice; refused?: Refusal; me: string }
export const REASON_MAX = 500;

const Access: FC<{ p: Person }> = ({ p }) => <span class={p.hasRight ? 'sk' : 'sm'}>{p.hasRight ? 'Има достъп' : 'Без достъп'}</span>;

const Reason: FC<{ id: string; value?: string }> = ({ id, value }) => (
  <div class="f"><label for={id}>Причина</label><textarea id={id} name="reason" required maxlength={REASON_MAX}>{value}</textarea></div>
);

const One: FC<{ site: Site; d: Detail; q: string; now: number }> = ({ site, d: { person: p, orders, rights, courses, notice, refused, me }, q, now }) => {
  const back = (form: string) => (refused?.form === form ? refused : undefined);
  const active = rights.filter((r) => r.revokedAt === null);
  const free = courses.filter((c) => !active.some((r) => r.courseId === c.id));
  const by = (who: string | null) => (who === me ? 'от вас' : who === 'system' ? 'автоматично' : `от ${who}`);
  const how = (r: Right) => (r.order ? `По заявка ${r.order}` : 'Без покупка');
  const history = rights.flatMap((r) => [
    ...(r.revokedAt === null ? [] : [{ at: r.revokedAt, text: `Отнет достъп до „${r.course}“, ${by(r.revokedBy)}. Причина: ${r.revokeReason}` }]),
    { at: r.grantedAt, text: `Даден достъп до „${r.course}“, ${by(r.grantedBy)}. ${how(r)}. Причина: ${r.reason}` },
  ]).concat({ at: p.createdAt, text: 'Създаден акаунт' }).sort((a, b) => b.at - a.at);
  const act = (what: string) => `/admin/potrebiteli/${p.id}/${what}`;
  const waiting = orders.filter((o) => o.status === 'awaiting_payment');
  const letter = `Здравейте!\nПолучихме искане да сменим имейла на акаунта ви в „${BRAND}“. Ако не сте вие, отговорете ни до 3 дни.`;
  return <>
    <a class="back" href={`/admin/potrebiteli${q ? `?q=${encodeURIComponent(q)}` : ''}`}>‹ Всички хора</a>
    {notice && <p class={notice.good ? 'pan good' : 'pan warnb'} role={notice.good ? 'status' : 'alert'} tabindex={-1} autofocus={!notice.good}>{notice.text}</p>}
    <div class="pan"><div class="dh"><h2>{p.email}</h2><Access p={p} /></div>
      <dl class="kv">
        <div><dt>Регистрация</dt><dd>{date(p.createdAt, now)}</dd></div>
        <div><dt>Последен вход</dt><dd>{p.lastLoginAt ? date(p.lastLoginAt, now) : 'Няма'}</dd></div>
        <div class="full"><dt>Номер във Firebase</dt><dd>{p.firebaseUid ?? 'Няма'}</dd></div>
      </dl>
      {p.firebaseUid === null && <p class="warnb gap">Няма свързан вход. Чакаме човекът да се регистрира или да влезе с този имейл.</p>}
    </div>
    <div class="pan"><h3>Заявки</h3>
      {orders.length ? <ul class="log" role="list">{orders.map((o) => <li><span>{date(o.createdAt, now)}</span><b><a class="lk" href={`${ORDERS}/${o.id}`}>{o.code}</a>, {o.course}, {price(o.amountCents)}: {STATE[o.status]?.text}</b></li>)}</ul> : <p>Няма заявки.</p>}
    </div>
    <div class="pan"><h3>Достъп</h3>
      {active.map((r) => <div class="gap">
        <p class="cut"><b>{r.course}</b><br />{r.orderId ? <>По заявка <a class="lk" href={`${ORDERS}/${r.orderId}`}>{r.order}</a></> : 'Без покупка'}, даден {by(r.grantedBy)} на {date(r.grantedAt, now)}. Причина: {r.reason}</p>
        <ul class="set" role="list"><Fold title="Отнемане на достъпа" note={r.order ? 'Заявката остава платена' : 'Само за този курс'} open="Отнеми" shown={!!back(`dostap/${r.id}/otnemi`)}>
          <p>Човекът спира да вижда курса веднага. Историята се пази.</p>
          <form method="post" action={act(`dostap/${r.id}/otnemi`)}><Reason id={`rr${r.id}`} value={back(`dostap/${r.id}/otnemi`)?.reason} /><button class="btn">Отнеми достъпа</button></form>
        </Fold></ul>
      </div>)}
      {!active.length && <p>Няма достъп до курсове.</p>}
    </div>
    <div class="pan"><h3>Още действия</h3>
      <ul class="set" role="list">
        {free.length > 0 && <Fold title="Достъп без покупка" note="Например подарък или помощ" open="Дай достъп" shown={!!back('dostap')}>
          <form method="post" action={act('dostap')}>
            <div class="f"><label for="gc">Курс</label><select id="gc" name="course" required>
              {free.length > 1 && <option value="">Изберете курс</option>}
              {free.map((c) => <option value={String(c.id)}>{c.title}{!c.published && ' (още е скрит)'}</option>)}</select></div>
            <Reason id="gr" value={back('dostap')?.reason} /><button class="btn">Дай достъп</button>
          </form>
        </Fold>}
        <Fold title="Изход от всички устройства" note="При съмнение за чужд достъп" open="Прекрати">
          <p>Човекът влиза отново с паролата си. Курсовете остават.</p>
          <form method="post" action={act('izhod')}><button class="btn">Прекрати всички входове</button></form>
        </Fold>
        <Fold title="Смяна на имейла" note="Няма достъп до старата си поща или входът му отказва" open="Смени" shown={!!back('imeil')}>
          <p class="warnb">Първо сверете кода и час или номер на превода. После пишете на стария адрес и изчакайте 3 дни.</p>
          <div class="mailbox"><b>Искане за смяна на имейла</b>{`\n${letter}`}</div>
          <p class="gap"><a class="btn alt" href={mailtoOne(p.email, { subject: 'Искане за смяна на имейла', body: letter })}>Пиши на стария адрес</a></p>
          {p.firebaseUid !== null && <p>Запишете си номера на стария акаунт във Firebase: <b class="uid">{p.firebaseUid}</b>. След смяната го изтрийте оттам. Номерът вече няма да се вижда тук.</p>}
          <p>Ако при вход му пише „Имейлът е свързан с друг акаунт“, напишете сегашния му имейл. Махаме само връзката със стария вход.</p>
          <form method="post" action={act('imeil')}>
            <div class="f"><label for="en">Нов имейл</label><input id="en" name="email" type="email" required autocomplete="off" value={back('imeil')?.email} /></div>
            <div class="ch"><input type="checkbox" id="ec" name="checked" value="1" required /><label for="ec">Сверих данните и минаха 3 дни без възражение</label></div>
            <button class="btn">Смени имейла</button>
          </form>
        </Fold>
        <Fold title="Изтриване на акаунта" note="По искане на човека" open="Изтрий" shown={!!back('iztrii')}>
          <p class="warnb">Изтрива имейла, прогреса и входа. Остава само нужното за счетоводството. Не може да се отмени.</p>
          {waiting.length > 0 && <p><b>{waiting.length === 1 ? 'Чакащата заявка' : 'Чакащите заявки'} {waiting.map((o) => o.code).join(', ')} ще {waiting.length === 1 ? 'бъде отменена' : 'бъдат отменени'}.</b></p>}
          <p>Първо го изтрийте от <a class="lk" href={`https://console.firebase.google.com/project/${site.env.FIREBASE_PROJECT_ID}/authentication/users`} rel="noopener">Firebase</a>. {p.firebaseUid === null
            ? 'Тук няма номер на свързан акаунт, затова там може и да няма какво да триете. Проверете по имейла, стария и новия.'
            : <>Търсете по номера <b class="uid">{p.firebaseUid}</b>, а не по имейла: там имейлът може да е друг.</>} Ако акаунтът остане там, човекът може да влезе пак и да се появи отново.</p>
          <form method="post" action={act('iztrii')}>
            <div class="f"><label for="xe">За потвърждение напишете имейла на човека</label><input id="xe" name="email" type="email" required autocomplete="off" value={back('iztrii')?.email} /></div>
            <div class="ch"><input type="checkbox" id="xf" name="firebase" value="1" required /><label for="xf">Във Firebase акаунта вече го няма или нарочно го оставям</label></div>
            {p.hasRight && <div class="ch"><input type="checkbox" id="xr" name="rights" value="1" required /><label for="xr">Знам, че губи достъпа до купените курсове</label></div>}
            <button class="btn">Изтрий завинаги</button>
          </form>
        </Fold>
      </ul>
    </div>
    <div class="pan"><h3>История на достъпа</h3>
      <ul class="log" role="list">{history.map((h) => <li><span>{date(h.at, now)}</span><b>{h.text}</b></li>)}</ul>
    </div>
  </>;
};

export const PeoplePage: FC<{ site: Site; people: Person[]; total: number; q: string; now: number; detail?: Detail; notice?: Notice }> = ({ site, people, total, q, now, detail, notice }) => (
  <Shell here="potrebiteli" title={detail ? detail.person.email : 'Хора'} open={!!detail}>
    <div class="hd2"><h1>Хора</h1>
      <form class="find2" action="/admin/potrebiteli" role="search">
        <div class="f"><label for="q">Имейл или код на заявка</label><input id="q" name="q" type="search" autocomplete="off" value={q} /></div>
        <button class="btn">Търси</button>
      </form>
    </div>
    {notice && <p class="pan good gap" role="status">{notice.text}</p>}
    <div class="md">
      <div class="lst">
        {people.length ? <ul role="list">{people.map((p) => (
          <li><a href={`/admin/potrebiteli/${p.id}${q ? `?q=${encodeURIComponent(q)}` : ''}`} aria-current={detail?.person.id === p.id ? 'true' : undefined}>
            <b class="cut">{p.email}</b><span class="r"><Access p={p} /></span><span class="muted">От {date(p.createdAt, now)}</span></a></li>))}</ul>
          : <p class="none">{q ? 'Няма такъв човек. Може да се е регистрирал с друг имейл.' : 'Още няма регистрирани хора.'}</p>}
        {people.length > 0 && <p class="muted none">Показани са {people.length} от {total}. Търсенето минава през всички.</p>}
      </div>
      <div>{detail ? <One site={site} d={detail} q={q} now={now} /> : <p class="pan muted">Изберете човек от списъка.</p>}</div>
    </div>
  </Shell>
);
