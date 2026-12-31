import type { FC } from 'hono/jsx';
import type { AdminCourse, AdminLesson } from '../db/admin-courses';
import { groups, mailto, type Letter } from '../domain/letters';
import { isoDay, type Field } from '../domain/lessons';
import { date, price, splitName } from '../lib/text';
import { Shell } from '../ui/admin';
import { Fold } from '../ui/form';
import { Icon } from '../ui/parts';

/** Отвореният урок: само за него се четат адресите за имейла и се показва резултатът от последното действие. */
export interface Opened {
  id: number; letter: Letter | null; done?: string;
  refused?: { field: Field; text: string; status: string; day: string };
}

const people = (n: number) => (n === 1 ? '1 човек' : `${n} души`);
export const openUrl = (id: number, ok = '') => `/admin/kursove?urok=${id}${ok && `&ok=${ok}`}#urok-${id}`;

const Mail: FC<{ letter: Letter; id: number }> = ({ letter, id }) => {
  const all = groups(letter.emails);
  return <>
    <div class="mailbox"><b>{letter.subject}</b>{`\n${letter.body}`}</div>
    {all.length > 1 && <p class="gap">Хората са повече, затова имейлът се праща на {all.length} пъти, всеки път до други адреси.</p>}
    <p class="gap" id={`bcc-${id}-h`}>Ако имейлът не се отвори, копирайте текста и адресите. Сложете адресите в полето „Скрито копие“ (Bcc). Така никой не вижда кой друг го получава.</p>
    {all.map((bcc, i) => <div class="gap">
      <a class="btn" href={mailto(letter, bcc)}>{all.length > 1 ? `Отвори имейл ${i + 1} от ${all.length}` : 'Отвори готовия имейл'}</a>
      <div class="f gap"><label for={`bcc-${id}-${i}`}>Адреси за скрито копие ({people(bcc.length)})</label>
        <textarea id={`bcc-${id}-${i}`} readonly aria-describedby={`bcc-${id}-h`}>{bcc.join(', ')}</textarea></div>
    </div>)}
  </>;
};

const State: FC<{ l: AdminLesson; now: number }> = ({ l, now }) => {
  if (l.published) return <span><span class="sk">Излязъл</span>{l.isFree && ', безплатен'}</span>;
  if (l.dueAt === null) return <span class="muted">Без дата</span>;
  return isoDay(l.dueAt) < isoDay(now) ? <span class="sw">Срокът беше {date(l.dueAt, now)}</span> : <span class="muted">До {date(l.dueAt, now)}</span>;
};

const LessonRow: FC<{ c: AdminCourse; l: AdminLesson; n: number; now: number; opened?: Opened }> = ({ c, l, n, now, opened }) => {
  const { name } = splitName(l.title);
  const no = opened?.refused, letter = opened?.letter;
  const at = l.published ? l.publishedAt : l.dueAt;
  const day = no ? no.day : at === null ? '' : isoDay(at);
  const status = no ? no.status : l.published ? 'published' : 'upcoming';
  const sid = `st-${l.id}`, did = `dt-${l.id}`, err = `er-${l.id}`;
  const described = (field: Field, hint?: string) => [hint, no?.field === field && err].filter(Boolean).join(' ') || undefined;
  const Err: FC = () => <span class="er" id={err} role="alert"><Icon name="warning-circle" /><span>{no!.text}</span></span>;
  return (
    <li class="les2"><details id={`urok-${l.id}`} open={!!opened}>
      <summary><span class="n">{n}</span><span><b>{name}</b><State l={l} now={now} /></span><span class="act"><span class="o">Промени</span><span class="c">Затвори</span></span></summary>
      {opened?.done && <p class="good" role="status">{opened.done}</p>}
      {l.published && l.notifiedAt !== null && <div class="warnb note2"><b>Имейл до купилите</b>Отбелязан като изпратен на {date(l.notifiedAt, now)}.
        {letter && <details><summary>Покажи имейла пак</summary><Mail letter={letter} id={l.id} /></details>}</div>}
      {l.published && l.notifiedAt === null && c.published && c.people > 0 && <div class="warnb note2">
        <b>Имейл до купилите: още не е изпратен</b>{people(c.people)} с достъп, адресите са в скрито копие.
        {letter ? <Mail letter={letter} id={l.id} /> : <p><a class="btn" href={openUrl(l.id)}>Подготви имейла</a></p>}
        <form method="post" action={`/admin/lessons/${l.id}/notified`}>
          <p class="hint">Ако урокът е излязъл, преди тези хора да получат достъп, имейл не е нужен. Само го отбележете.</p>
          <button class="btn alt">Отбележи като изпратен</button>
        </form>
      </div>}
      <form method="post" action={`/admin/lessons/${l.id}`}><input type="hidden" name="was" value={l.published ? 'published' : 'upcoming'} />
        <div class="f"><label for={sid}>Състояние</label>
          <span class="hint" id={`${sid}-h`}>{l.published ? 'Ако го върнете на „Предстоящ“, спира да се гледа веднага.'
            : `„Излязъл“ отваря урока веднага за ${l.isFree ? 'всички' : 'всички купили'}.`}</span>
          <select id={sid} name="status" aria-describedby={described('status', `${sid}-h`)} aria-invalid={no?.field === 'status' ? 'true' : undefined} autofocus={no?.field === 'status'}>
            <option value="upcoming" selected={status === 'upcoming'}>Предстоящ</option>
            <option value="published" selected={status === 'published'}>Излязъл</option>
          </select>
          {no?.field === 'status' && <Err />}
        </div>
        <div class="f"><label for={did}>{l.published ? 'Излязъл на' : 'Излиза до'}</label>
          {!l.published && <span class="hint" id={`${did}-h`}>Датата е обещание. Ако я отложите, пишете на купилите.</span>}
          <input type="date" id={did} name={l.published ? 'published_on' : 'due'} value={day} required={at !== null} max={l.published ? isoDay(now) : undefined}
            aria-describedby={described('date', l.published ? undefined : `${did}-h`)} aria-invalid={no?.field === 'date' ? 'true' : undefined} autofocus={no?.field === 'date'} />
          {no?.field === 'date' && <Err />}
        </div>
        <button class="btn">Запази</button>
      </form>
      {c.published && <p><a class="lk" href={`/kursove/${c.slug}/${l.slug}`}>Преглед на страницата</a></p>}
      {!l.published && l.dueAt !== null && c.published && c.people > 0 && (letter
        ? <ul class="set" role="list"><Fold title="Отлагате урока?" note="Имейл до купилите с причината" open="Подготви">
          <p>Отворете имейла, преди да смените датата, и попълнете местата в скоби.</p><Mail letter={letter} id={l.id} /></Fold></ul>
        : <p><a class="lk" href={openUrl(l.id)}>Отлагате урока? Подгответе имейл до купилите</a></p>)}
    </details></li>
  );
};

const CourseBox: FC<{ c: AdminCourse; now: number; opened?: Opened }> = ({ c, now, opened }) => {
  const due = c.lessons.filter((l) => !l.published && l.dueAt !== null).map((l) => l.dueAt!);
  return <section aria-labelledby={`kurs-${c.id}`} class="gap">
    <div class="pan"><div class="dh"><h2 id={`kurs-${c.id}`}>{c.title}</h2><span class={c.published ? 'sk' : 'sm'}>{c.published ? 'Публикуван' : 'Скрит'}</span></div>
      <dl class="kv">
        <div><dt>Излезли уроци</dt><dd>{c.lessons.filter((l) => l.published).length} от {c.lessons.length}</dd></div>
        {due.length > 0 && <div><dt>Последният излиза до</dt><dd>{date(Math.max(...due), now)}</dd></div>}
        <div><dt>Цена</dt><dd>{price(c.priceCents)}</dd></div>
        <div><dt>Хора с достъп</dt><dd>{c.people}</dd></div>
      </dl></div>
    <div class="pan"><h3>Уроци</h3><p class="muted">Оттук се сменят датата и състоянието на урок.</p>
      {c.lessons.length ? <ul class="set" role="list">{c.lessons.map((l, i) => <LessonRow c={c} l={l} n={i + 1} now={now} opened={opened?.id === l.id ? opened : undefined} />)}</ul>
        : <p>Още няма уроци.</p>}</div>
  </section>;
};

export const CoursesPage: FC<{ courses: AdminCourse[]; now: number; opened?: Opened }> = ({ courses, now, opened }) => (
  <Shell here="kursove" title="Курсове"><h1>Курсове</h1>
    {courses.length ? courses.map((c) => <CourseBox c={c} now={now} opened={opened} />) : <p class="pan gap">Още няма курсове.</p>}
  </Shell>
);
