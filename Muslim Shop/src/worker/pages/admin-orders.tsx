import type { FC, PropsWithChildren } from 'hono/jsx';
import { ORDERS_LIMIT, type AdminOrder, type Found, type OrderDetail, type Withdrawal } from '../db/admin-orders';
import { isoDay } from '../domain/lessons';
import { accessLetter, mailtoOne, mistakeLetter, refundLetter, reminderLetter, withdrawalLetter, type Note } from '../domain/letters';
import { ADMIN_NOTE_MAX, NOTE_MAX, centsText } from '../domain/payments';
import { date, price } from '../lib/text';
import { Shell, type Notice } from '../ui/admin';
import { Icon } from '../ui/parts';

export const ORDERS = '/admin/zayavki';
export const STATE: Record<string, { text: string; tone: string }> = {
  awaiting_payment: { text: 'Чака плащане', tone: 'sw' }, paid: { text: 'Платена', tone: 'sk' },
  cancelled: { text: 'Отменена', tone: 'sm' }, refunded: { text: 'Върната сума', tone: 'sm' },
};
const CHIPS = [['', 'Всички'], ['otkazi', 'Откази'], ['chakat', 'Чакат'], ['plateni', 'Платени'], ['otmeneni', 'Отменени'], ['varnati', 'Върнати']] as const;
const DAY_S = 86400;
export const REMIND_AFTER_S = 3 * DAY_S;

const time = new Intl.DateTimeFormat('bg-BG', { timeZone: 'Europe/Sofia', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
export const clock = (unix: number) => { const p = Object.fromEntries(time.formatToParts(unix * 1000).map((x) => [x.type, x.value])); return `${p.hour}:${p.minute}`; };
const moment = (unix: number, now: number) => `${date(unix, now)} в ${clock(unix)}`;

export interface List { found: Found; lost: { rows: Withdrawal[]; count: number }; q: string; filter: string; mistyped: boolean }
/** Отказан формуляр: въведеното остава, а грешката е до полето си. */
export interface Refusal { form: 'paid' | 'refund' | 'undo' | 'note' | 'handled'; id?: number; errors: Record<string, string>; values: Record<string, string>; /** Сума, различна от заявката: иска потвърждение. */ warning?: { text: string; cents: number } }
export interface Opened { detail: OrderDetail; notice: Notice; refusal?: Refusal; done?: string; me: string }

const query = (l: List) => { const p = new URLSearchParams(); if (l.q) p.set('q', l.q); if (l.filter) p.set('s', l.filter); return p.size ? `?${p}` : ''; };
const who = (by: string | null, me: string) => (by === me ? 'от вас' : by === 'system' ? 'автоматично' : `от ${by}`);

const Err: FC<{ id: string; text: string }> = ({ id, text }) => <span class="er" id={id} role="alert"><Icon name="warning-circle" /><span>{text}</span></span>;
const F: FC<{ id: string; name: string; label: string; value: string; error?: string; hint?: string; type?: string; inputmode?: string; max?: string; long?: boolean; optional?: boolean; limit?: number; focus?: boolean }> =
  ({ id, name, label, value, error, hint, type = 'text', inputmode, max, long, optional, limit, focus }) => {
    const common = {
      id, name, required: !optional, maxlength: limit, autocomplete: 'off', autofocus: focus, 'aria-invalid': error ? 'true' as const : undefined,
      'aria-describedby': [hint && `${id}-h`, error && `${id}-e`].filter(Boolean).join(' ') || undefined,
    };
    return <div class="f"><label for={id}>{label}</label>{hint && <span class="hint" id={`${id}-h`}>{hint}</span>}
      {long ? <textarea {...common}>{value}</textarea> : <input {...common} type={type} value={value} inputmode={inputmode as 'decimal' | undefined} max={max} />}
      {error && <Err id={`${id}-e`} text={error} />}</div>;
  };
const Check: FC<{ id: string; name: string; label: string; value?: string; error?: string; checked?: boolean; optional?: boolean; focus?: boolean }> = ({ id, name, label, value = '1', error, checked, optional, focus }) => (
  <div class="ch"><input type="checkbox" id={id} name={name} value={value} required={!optional} checked={checked} autofocus={focus} aria-invalid={error ? 'true' : 'false'} aria-describedby={error ? `${id}-e` : undefined} />
    <label for={id}>{label}</label>{error && <Err id={`${id}-e`} text={error} />}</div>
);
const Row: FC<PropsWithChildren<{ title: string; note: string; act: string; open?: boolean }>> = ({ title, note, act, open, children }) => (
  <li><details open={open}><summary><span><b>{title}</b><span class="muted">{note}</span></span><span class="act"><span class="o">{act}</span><span class="c">Затвори</span></span></summary>{children}</details></li>
);

const Letter: FC<{ to: string; letter: Note; button?: string }> = ({ to, letter, button = 'Отвори готовия имейл' }) => <>
  <div class="mailbox"><b>{letter.subject}</b>{`\n${letter.body}`}</div>
  <p class="gap"><a class="btn" href={mailtoOne(to, letter)}>{button}</a></p>
  <p class="gap">Ако имейлът не се отвори, копирайте текста и го пратете до <b class="cut">{to}</b>.</p>
</>;

const first = (names: string[], r: Refusal | undefined) => names.find((n) => r?.errors[n]);

const PaidForm: FC<{ o: AdminOrder; now: number; refusal?: Refusal; hasAccess: boolean }> = ({ o, now, refusal: r, hasAccess }) => {
  const v = r?.values, bad = first(['amount', 'day', 'ref', 'note'], r);
  return <div class="pan"><h3>Получихте ли превода?</h3><p>Сверете кода, името и сумата с банката.{o.status === 'cancelled' && ' Заявката е отменена, но закъсняло плащане пак се приема.'}</p>
    {hasAccess && <p class="warnb gap">Човекът вече има достъп до този курс. Ще се запише само плащането.</p>}
    <form method="post" action={`/admin/orders/${o.id}/paid`}>
      <div class="two2">
        <F id="pa" name="amount" label="Получена сума, €" value={v?.amount ?? centsText(o.amountCents)} inputmode="decimal" error={r?.errors.amount} focus={bad === 'amount'} />
        <F id="pd" name="day" label="Дата на превода" type="date" max={isoDay(now)} value={v?.day ?? isoDay(now)} error={r?.errors.day} focus={bad === 'day'} />
      </div>
      {r?.warning && <div class="sumw" role="alert"><p>{r.warning.text}</p>
        <Check id="pg" name="agreed" value={String(r.warning.cents)} label={`Проверих: получени са точно ${price(r.warning.cents)} и искам да ${hasAccess ? 'запиша плащането' : 'отворя курса'}`} focus={!bad} /></div>}
      <F id="pr" name="ref" label="Номер на превода" hint="По желание" value={v?.ref ?? ''} limit={100} optional error={r?.errors.ref} focus={bad === 'ref'} />
      <F id="pn" name="note" label="Бележка" hint="По желание. Вижда се само тук" value={v?.note ?? ''} limit={NOTE_MAX} long optional error={r?.errors.note} focus={bad === 'note'} />
      <button class="btn">{hasAccess ? 'Запиши плащането' : 'Платено, дай достъп'}</button>
    </form></div>;
};

const RefundForm: FC<{ o: AdminOrder; now: number; refusal?: Refusal }> = ({ o, now, refusal: r }) => {
  const v = r?.values, bad = first(['amount', 'day', 'note'], r);
  return <Row title="Връщане на пари" note="Първо върнете сумата от банката" act="Отбележи" open={!!r}>
    <p class="warnb">Тук само се записва. Системата не превежда пари. Достъпът по тази заявка спира веднага. Ако човекът има достъп и на друго основание, той остава и ще го видите тук.</p>
    {o.paidCents! > o.amountCents && <p>Ако връщате само разликата от {price(o.paidCents! - o.amountCents)}, не я записвайте тук, а в бележката. Така достъпът остава.</p>}
    <form method="post" action={`/admin/orders/${o.id}/refund`}>
      <div class="two2">
        <F id="ra" name="amount" label="Върната сума, €" value={v?.amount ?? centsText(o.paidCents!)} inputmode="decimal" error={r?.errors.amount} focus={bad === 'amount'} />
        <F id="rd" name="day" label="Дата" type="date" max={isoDay(now)} value={v?.day ?? isoDay(now)} error={r?.errors.day} focus={bad === 'day'} />
      </div>
      <F id="rn" name="note" label="Причина" value={v?.note ?? ''} limit={NOTE_MAX} long error={r?.errors.note} focus={bad === 'note'} />
      <button class="btn">Запиши връщането</button>
    </form>
  </Row>;
};

/** Един необработен отказ. o: заявката, ако кодът е верен. */
const Refusing: FC<{ w: Withdrawal; o?: AdminOrder; now: number; refusal?: Refusal }> = ({ w, o, now, refusal }) => {
  const r = refusal?.form === 'handled' && refusal.id === w.id ? refusal : undefined, paid = o?.status === 'paid';
  const odd = o?.email && w.email && w.email.toLowerCase() !== o.email;
  return <div class="pan"><h3>Поискан е отказ от договора</h3>
    <p class="warnb gap">Подаден на {moment(w.createdAt, now)} през формата в сайта{w.name && <>, от {w.name}</>}{w.email && <>, <span class="cut">{w.email}</span></>}.</p>
    {odd && <p class="warnb gap"><b>Имейлът е различен от този в заявката.</b> Формата е без вход и всеки може да я попълни. Уверете се, че е същият човек, преди да върнете пари.</p>}
    {o ? <ol class="steps gap" role="list"><li><span>Потвърдете получаването по имейл</span></li>
      {paid ? <><li><span>Върнете сумата от банката</span></li><li><span>Запишете връщането по-долу, за да спре достъпът</span></li></>
        : <li><span>{o.status === 'refunded' ? 'Сумата вече е върната' : o.status === 'cancelled' ? 'Заявката е отменена и няма записано плащане' : 'Няма записано плащане. Проверете в банката и отменете заявката по-долу'}</span></li>}</ol>
      : <p class="gap">Кодът „{w.code}“ не е на никоя заявка. <a class="lk" href={`${ORDERS}?q=${encodeURIComponent(w.email ?? w.name ?? '')}`}>Потърсете човека по имейл</a> или по име. Ако намерите заявката, запишете връщането в нея.</p>}
    {w.email && <Letter to={w.email} letter={withdrawalLetter(w.name, moment(w.createdAt, 0), paid)} button="Отвори потвърждението" />}
    <form method="post" action={`/admin/withdrawals/${w.id}/handled`}>
      {w.email && <Check id={`wa${w.id}`} name="confirmed" label="Потвърдих получаването по имейл" checked={r?.values.confirmed === '1'} error={r?.errors.confirmed} focus={!!r?.errors.confirmed} />}
      <Check id={`wb${w.id}`} name="settled" label="Върнах сумата и записах връщането, или няма какво да се връща" checked={r?.values.settled === '1'} error={r?.errors.settled} focus={!!r?.errors.settled && !r.errors.confirmed} />
      <button class="btn alt">Отбележи като обработен</button>
    </form></div>;
};

const Access: FC<{ d: OrderDetail; me: string; now: number }> = ({ d: { order: o, active, otherPaid }, me, now }) => {
  const person = <a class="lk tap" href={`/admin/potrebiteli/${o.customerId}`}>Виж в „Хора“</a>;
  if (o.customerId === null) return null; // личните данни са изтрити заедно с акаунта
  if (!active) return <p class="gap">Човекът няма достъп до курса.{otherPaid && <> <b>Има обаче друга платена заявка, {otherPaid}.</b> Ако тя е в сила, дайте достъпа от „Хора“.</>} {person}</p>;
  if (active.orderId === o.id) return <p class="gap">Човекът има достъп по тази заявка от {date(active.grantedAt, now)}. {person}</p>;
  return <p class="gap">Човекът има достъп на друго основание: {active.order ? `по заявка ${active.order}` : `без покупка, даден ${who(active.grantedBy, me)}`}. {person}</p>;
};

const One: FC<{ x: Opened; back: string; now: number }> = ({ x: { detail: d, notice, refusal: r, done, me }, back, now }) => {
  const { order: o, own } = d, state = STATE[o.status]!, open = o.status === 'awaiting_payment' || o.status === 'cancelled';
  const pending = d.withdrawals.filter((w) => w.handledAt === null);
  const letter = !o.email ? null : o.status === 'paid' && d.active ? accessLetter(o.payerName, o.course)
    : o.status === 'refunded' ? refundLetter(o.payerName, o.course, price(o.refundedCents!), !!d.active)
      : done === 'greshka' ? mistakeLetter(o.payerName, o.course, o.code, o.status === 'awaiting_payment', !!d.active) : null;
  const fresh = !!letter && (done === 'plateno' || done === 'zapisano' || done === 'varnato' || done === 'greshka');
  const history = [
    { at: o.createdAt, text: 'Подадена заявка' },
    ...(o.cancelledAt === null ? [] : [{ at: o.cancelledAt, text: o.cancelledAt >= o.expiresAt ? 'Отменена, минаха 14 дни без плащане' : 'Отменена' }]),
    ...(o.paidAt === null ? [] : [{ at: o.paidAt, text: `Платени ${price(o.paidCents!)} с банков превод${o.paymentRef ? `, номер ${o.paymentRef}` : ''}` }]),
    ...(own ? [{ at: own.grantedAt, text: `Даден достъп, ${who(own.grantedBy, me)}` }] : []),
    ...(own?.revokedAt ? [{ at: own.revokedAt, text: `Отнет достъп, ${who(own.revokedBy, me)}. Причина: ${own.revokeReason}` }] : []),
    ...(o.refundedAt === null ? [] : [{ at: o.refundedAt, text: `Върнати ${price(o.refundedCents!)}, записано ${who(o.refundedBy, me)}` }]),
    ...d.withdrawals.flatMap((w) => [{ at: w.createdAt, text: 'Поискан отказ от договора' }, ...(w.handledAt === null ? [] : [{ at: w.handledAt, text: 'Отказът е обработен' }])]),
  ].map((h, i) => ({ ...h, i, day: isoDay(h.at) })).sort((a, b) => a.day.localeCompare(b.day) || a.i - b.i); // плащането пази само деня, без час
  const note = r?.form === 'note' ? r : undefined;
  return <>
    <a class="back" href={back}>‹ Всички заявки</a>
    {notice && <p class={notice.good ? 'pan good' : 'pan warnb'} role={notice.good ? 'status' : 'alert'}>{notice.text}</p>}
    {fresh && <div class="pan"><h3>Пишете на човека</h3><Letter to={o.email!} letter={letter} /></div>}
    <div class="pan"><div class="dh"><h2>{o.payerName ?? `Заявка ${o.code}`}</h2><span class={state.tone}>{state.text}</span></div>
      {o.payerName && <p class="muted">Име на платеца</p>}
      <dl class="kv">
        <div><dt>Код</dt><dd class="code">{o.code}</dd></div><div><dt>Сума</dt><dd class="code">{price(o.amountCents)}</dd></div><div><dt>Подадена</dt><dd>{date(o.createdAt, now)}</dd></div>
        {o.paidCents !== null && o.paidCents !== o.amountCents && <div><dt>Получена сума</dt><dd>{price(o.paidCents)}</dd></div>}
        <div class="full"><dt>Имейл</dt><dd>{o.email ? <a class="lk" href={`/admin/potrebiteli/${o.customerId}`}>{o.email}</a> : 'Акаунтът е изтрит'}</dd></div>
      </dl>
      <p class="muted gap">{o.course}{o.isTest && ', тестова заявка'}</p>
      <Access d={d} me={me} now={now} />
      {o.note && <p class="gap keep"><b>Бележка</b>{`\n${o.note}`}</p>}
    </div>
    {pending.map((w) => <Refusing w={w} o={o} now={now} refusal={r} />)}
    {open && (o.customerId === null
      ? <p class="pan warnb">Акаунтът е изтрит, затова по тази заявка вече не може да се даде достъп. Ако дойдат пари, върнете ги на платеца.</p>
      : <PaidForm o={o} now={now} hasAccess={!!d.active} refusal={r?.form === 'paid' ? r : undefined} />)}
    <div class="pan"><h3>Още действия</h3><ul class="set" role="list">
      {o.status === 'paid' && <RefundForm o={o} now={now} refusal={r?.form === 'refund' ? r : undefined} />}
      {o.status === 'paid' && <Row title="Отбелязано по грешка" note="Ако плащането е записано погрешно" act="Поправи" open={r?.form === 'undo'}>
        <p>Маха записаното плащане от {price(o.paidCents!)} и спира достъпа, даден по тази заявка. После отбележете правилната. Ако парите наистина са дошли и сте ги върнали, ползвайте „Връщане на пари“.</p>
        <form method="post" action={`/admin/orders/${o.id}/greshka`}>
          <Check id="us" name="sure" label="Проверих в банката: плащането тук е записано погрешно" error={r?.form === 'undo' ? r.errors.sure : undefined} focus={r?.form === 'undo'} />
          <button class="btn">Махни плащането</button></form></Row>}
      {letter && !fresh && <Row title={o.status === 'paid' ? 'Имейл, че достъпът е готов' : 'Имейл за върнатата сума'} note="Ако още не сте писали" act="Подготви"><Letter to={o.email!} letter={letter} /></Row>}
      {o.status === 'awaiting_payment' && o.email && o.createdAt <= now - REMIND_AFTER_S && <Row title="Напомняне" note="Минаха поне 3 дни без плащане" act="Подготви">
        <p>Изпраща се само веднъж. После го запишете в бележката.</p><Letter to={o.email} letter={reminderLetter(o.payerName, o.course, o.code, price(o.amountCents))} /></Row>}
      <Row title="Бележка" note={o.isTest ? 'Отбелязана е като тестова' : 'Вижда се само тук'} act={o.note || o.isTest ? 'Промени' : 'Добави'} open={!!note}>
        <form method="post" action={`/admin/orders/${o.id}`}>
          <input type="hidden" name="was" value={o.note} />
          <F id="on" name="note" label="Бележка" value={note?.values.note ?? o.note} long optional limit={ADMIN_NOTE_MAX} error={note?.errors.note} focus={!!note?.errors.note} />
          <Check id="ot" name="is_test" label="Тестова заявка, да не се брои в „Числа“" checked={note ? note.values.is_test === '1' : o.isTest} optional />
          <button class="btn">Запази</button></form></Row>
      {o.status === 'awaiting_payment' && <Row title="Отмяна на заявката" note="Ако човекът се е отказал" act="Отмени">
        <p>Заявката може да се отбележи като платена и по-късно, ако парите дойдат.</p>
        <form method="post" action={`/admin/orders/${o.id}/cancel`}><button class="btn">Да, отмени заявката</button></form></Row>}
    </ul></div>
    <div class="pan"><h3>История</h3><ul class="log" role="list">{history.map((h) => <li><span>{date(h.at, now)}</span><b class="cut">{h.text}</b></li>)}</ul></div>
  </>;
};

const Side: FC<{ l: List; openId?: number; lostId?: number; now: number }> = ({ l, openId, lostId, now }) => {
  const total = l.found.counts[l.filter] ?? l.found.counts.n!, tail = query(l);
  // Без търсене сгрешените кодове са само в „Откази“: формата е публична и не бива да избутва заявките.
  const lost = l.filter === 'otkazi' || (l.q && !l.filter) ? l.lost.rows : [];
  const nothing = !l.found.orders.length && !lost.length;
  return <div class="lst">
    {!nothing && <ul role="list">
      {lost.map((w) => <li><a href={`${ORDERS}/otkaz/${w.id}${tail}`} aria-current={lostId === w.id ? 'true' : undefined}>
        <b class="cut">{w.name ?? 'Без име'}</b><span class="r sw">Иска отказ</span><span class="muted cut">Непознат код: {w.code}</span><span class="r muted">{date(w.createdAt, now)}</span></a></li>)}
      {l.found.orders.map((o) => <li><a href={`${ORDERS}/${o.id}${tail}`} aria-current={openId === o.id ? 'true' : undefined}>
        <b class="cut">{o.payerName ?? o.email ?? 'Изтрит акаунт'}</b><span class={`r ${o.pending ? 'sw' : STATE[o.status]!.tone}`}>{o.pending ? 'Иска отказ' : STATE[o.status]!.text}</span>
        <span class="muted">{o.code}, {price(o.amountCents)}{o.isTest && ', тестова'}</span><span class="r muted">{date(o.createdAt, now)}</span></a></li>)}</ul>}
    {nothing && <p class="none">{l.q ? (l.mistyped ? 'Няма такава заявка. В кода има сгрешена цифра: проверете го в банката или опитайте с името на платеца.' : 'Няма такава заявка. Проверете кода или опитайте с името на платеца.')
      : l.filter === 'otkazi' ? 'Няма откази, които чакат.' : l.filter === 'chakat' ? 'Няма чакащи заявки.' : l.filter ? 'Няма такива заявки.' : 'Още няма заявки.'}</p>}
    {l.filter === 'otkazi' && lost.length > 1 && <details class="none"><summary>Разчистване на фалшиви откази</summary>
      <p class="gap">Засяга само {lost.length === l.lost.count ? 'показаните' : 'първите'} {lost.length} с непознат код{lost.length < l.lost.count && ` от общо ${l.lost.count}`}. Отказите по истински заявки остават. Първо прегледайте имената: „не знам“ може да е истински човек.</p>
      <form method="post" action="/admin/withdrawals/dismiss"><input type="hidden" name="ids" value={lost.map((w) => w.id).join(',')} />
        <Check id="wd" name="seen" label="Прегледах ги и никой не е истински" />
        <button class="btn alt">Отбележи {lost.length} като обработени</button></form></details>}
    {total > ORDERS_LIMIT && <p class="muted none">Показани са {ORDERS_LIMIT} от {total}. Останалите ще намерите с търсенето.</p>}
  </div>;
};

export const OrdersPage: FC<{ list: List; now: number; opened?: Opened; lost?: { w: Withdrawal; refusal?: Refusal; notice?: Notice }; notice?: Notice }> = ({ list, now, opened, lost, notice }) => {
  const o = opened?.detail.order, back = `${ORDERS}${query(list)}`;
  const count = (k: string) => (k === 'otkazi' ? list.found.counts.otkazi! + list.lost.count : k ? list.found.counts[k]! : list.found.counts.n!);
  return <Shell here="zayavki" title={o ? `Заявка ${o.code}` : lost ? 'Отказ от договора' : 'Заявки'} open={!!o || !!lost}>
    <div class="hd2"><h1>Заявки</h1>
      <form class="find2" action={ORDERS} role="search">
        <div class="f"><label for="q">Търсене</label><span class="hint" id="q-h">Код, име, имейл, дата или сума</span><input id="q" name="q" type="search" autocomplete="off" value={list.q} aria-describedby="q-h" /></div>
        {list.filter && <input type="hidden" name="s" value={list.filter} />}
        <button class="btn">Търси</button>
      </form>
      <div class="chips" role="group" aria-label="Състояние">{CHIPS.map(([k, name]) => <a href={`${ORDERS}${query({ ...list, filter: k })}`} aria-current={list.filter === k ? 'true' : undefined}>{name} ({count(k)})</a>)}</div>
    </div>
    {notice && <p class="pan good gap" role="status">{notice.text}</p>}
    <div class="md"><Side l={list} openId={o?.id} lostId={lost?.w.id} now={now} />
      <div>{opened ? <One x={opened} back={back} now={now} />
        : lost ? <><a class="back" href={back}>‹ Всички заявки</a>{lost.notice && <p class="pan warnb" role="alert">{lost.notice.text}</p>}
          {lost.w.handledAt === null ? <Refusing w={lost.w} now={now} refusal={lost.refusal} /> : <p class="pan">Отказът с код „{lost.w.code}“ е обработен на {date(lost.w.handledAt, now)}.</p>}</>
          : <p class="pan muted">Изберете заявка от списъка.</p>}</div>
    </div>
  </Shell>;
};
