import type { FC, PropsWithChildren } from 'hono/jsx';
import { NAME_MAX, type WithdrawalForm } from '../domain/orders';
import { date } from '../lib/text';
import { Field, firstBad } from '../ui/form';
import { Layout, type Site } from '../ui/layout';

interface Props { site: Site; form: WithdrawalForm }
const Shell: FC<PropsWithChildren<{ site: Site; title: string }>> = ({ site, title, children }) => (
  <Layout site={site} title={title} noindex scripts={['/once.js']}><div class="wrap legal wd"><h1>{title}</h1>{children}</div></Layout>
);
const Data: FC<{ form: WithdrawalForm; at?: string }> = ({ form, at }) => (
  <dl class="tr">
    {at && <div><dt>Получен на</dt><dd class="v">{at}</dd></div>}
    <div><dt>Код на заявката</dt><dd class="v">{form.code}</dd></div>
    <div><dt>Име</dt><dd class="v">{form.name}</dd></div><div><dt>Имейл</dt><dd class="v">{form.email}</dd></div>
  </dl>
);
/** Данните вървят със страницата, защото нищо не се записва преди потвърждаването. */
const Keep: FC<{ form: WithdrawalForm }> = ({ form }) => <>
  <input type="hidden" name="kod" value={form.code} /><input type="hidden" name="ime" value={form.name} /><input type="hidden" name="imeil" value={form.email} />
</>;

export const WithdrawalPage: FC<Props> = ({ site, form }) => {
  const { errors } = form, focus = firstBad(errors, ['kod', 'ime', 'imeil']);
  return (
    <Shell site={site} title="Отказ от договора">
      <p>Попълнете кода на заявката, името и имейла си. Не е нужно да влизате в акаунта си или да посочвате причина. На следващата стъпка ще потвърдите.</p>
      <form method="post" action="/otkaz" novalidate data-once>
        <Field id="kod" label="Код на заявката" type="text" autocomplete="off" max={40} value={form.code} error={errors.kod} bad={!!errors.kod} focus={focus === 'kod'}
          hint="Шестте цифри, които писахте в основанието за превода. Ще ги намерите и в „Профил“. Ако не ги знаете, напишете „не знам“." />
        <Field id="ime" label="Име" type="text" autocomplete="name" max={NAME_MAX} value={form.name} error={errors.ime} bad={!!errors.ime} focus={focus === 'ime'} />
        <Field id="imeil" label="Имейл" type="email" autocomplete="email" max={254} value={form.email} error={errors.imeil} bad={!!errors.imeil} focus={focus === 'imeil'}
          hint="Най-добре този, с който сте поръчали. На него ще ви отговорим." />
        <button class="btn">Продължи</button>
      </form>
    </Shell>
  );
};

export const WithdrawalConfirm: FC<Props & { odd: boolean }> = ({ site, form, odd }) => (
  <Shell site={site} title="Потвърдете отказа">
    <p>Отказвам се от договора за курса по тази заявка:</p>
    <Data form={form} />
    {odd && <p class="note">Кодът не прилича на код от нашите заявки. Проверете го, ако можете. Отказът се приема и така, ще ви намерим по името и имейла.</p>}
    <form method="post" action="/otkaz" data-once><Keep form={form} />
      <div class="acts"><button class="btn" name="stapka" value="potvardi">Потвърждавам отказа</button><button class="btn alt" name="stapka" value="promeni">Промени данните</button></div>
    </form>
  </Shell>
);

const clock = new Intl.DateTimeFormat('bg-BG', { timeZone: 'Europe/Sofia', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
/** Годината се пише винаги: човекът пази този текст. */
const moment = (unix: number) => {
  const p = Object.fromEntries(clock.formatToParts(unix * 1000).map((x) => [x.type, x.value]));
  return `${date(unix, 0)}, ${p.hour}:${p.minute} ч. българско време`;
};
export const WithdrawalDone: FC<Props & { at: number }> = ({ site, form, at }) => (
  <Shell site={site} title="Получихме отказа ви">
    <p>Ще го прегледаме и ще ви пишем на <b class="any">{form.email}</b>. Запазете тази страница или я снимайте.</p>
    <Data form={form} at={moment(at)} />
    <p class="gap2">Ако до два работни дни нямате отговор, пишете ни на <a class="lk" href={`mailto:${site.env.CONTACT_EMAIL}`}>{site.env.CONTACT_EMAIL}</a>.</p>
  </Shell>
);

export const WithdrawalFailed: FC<Props> = ({ site, form }) => {
  const mail = site.env.CONTACT_EMAIL;
  const body = `Отказвам се от договора за курса.\r\nКод на заявката: ${form.code}\r\nИме: ${form.name}\r\nИмейл: ${form.email}`;
  return (
    <Shell site={site} title="Не успяхме да запишем отказа">
      <p>Пишете ни на <a class="lk" href={`mailto:${mail}`}>{mail}</a>. Приемаме отказ и по имейл.</p>
      <Data form={form} />
      <form method="post" action="/otkaz" data-once><Keep form={form} />
        <div class="acts"><a class="btn" href={`mailto:${mail}?subject=${encodeURIComponent('Отказ от договора')}&body=${encodeURIComponent(body)}`}>Напиши имейл</a>
          <button class="btn alt" name="stapka" value="potvardi">Опитай пак</button></div>
      </form>
    </Shell>
  );
};
