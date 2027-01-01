import type { FC } from 'hono/jsx';
import type { Course, Lesson } from '../db/courses';
import { freeLesson } from '../db/courses';
import type { MyCourse } from '../domain/library';
import { QUESTIONS } from '../domain/events';
import { revolut } from '../domain/orders';
import type { Env } from '../env';
import { lessonsText, price, splitName, upperFirst } from '../lib/text';
import { Layout, OurChannel, type Site } from '../ui/layout';
import { stepButton } from '../ui/library';
import { CountNote, Cover, Icon, Name, Player, Share, Sources, Stuck, about, courseUrl, dueText, image, lessonUrl } from '../ui/parts';

const Order: FC<{ course: Course; env: Env; owned: boolean }> = ({ course, env, owned }) => owned
  ? <a class="btn" href="/moite-kursove">Към моите курсове</a>
  : course.salesOpen
  ? <a class="btn order" href={`${courseUrl(course)}/zayavka`}>Искам курса</a>
  : <p class="note">Поръчките още не са отворени. Новините са в <OurChannel env={env} />.</p>;

const Item: FC<{ course: Course; l: Lesson; now: number; owned: boolean }> = ({ course, l, now, owned }) => {
  const watch = l.published && (l.isFree || owned);
  const body = <>
    <span><b><Name title={l.title} /></b>{l.subtitle && <><span>{l.subtitle}</span><br /></>}
      <span class="s">{watch ? <><u>Гледай сега</u>{l.isFree && ', безплатен'}</> : l.published ? 'Готов, част от курса' : dueText(l, now)}</span></span>
    <img src={image(course, `${l.slug}-s`)} alt="" width="132" height="84" loading="lazy" />
    {l.description && <span class="d">{l.description}</span>}
  </>;
  return <li class={l.published ? 'out' : ''}>{watch ? <a class="pic" href={lessonUrl(course, l)}>{body}</a> : <div class="pic r">{body}</div>}</li>;
};

const Q: FC<{ q: keyof typeof QUESTIONS; open?: boolean; children?: unknown }> = ({ q, open, children }) => (
  <details open={open} data-q={q}><summary>{QUESTIONS[q]}<Icon name="caret-right" /></summary><p class="muted">{children}</p></details>
);

export const CoursePage: FC<{ site: Site; course: Course; now: number; viewId: string; source: string | null; /** Само при право върху курса. */ mine?: MyCourse }> = ({ site, course: c, now, viewId, source, mine }) => {
  const free = freeLesson(c), owned = mine !== undefined, my = mine?.lessons.find((l) => l.id === free?.id);
  const total = c.lessons.length, how = revolut(site.env) ? 'с банков превод или през Revolut' : 'с банков превод';
  const ready = c.lessons.filter((l) => l.published).length;
  const cost = price(c.priceCents);
  return (
    <Layout site={site} title={c.subtitle ? `${c.title}: ${c.subtitle}` : c.title} description={c.description} here="kursove"
      scripts={['/count.js', '/player.js', '/copy.js']} count={{ viewId, courseId: c.id, source }}
      jsonLd={[{ '@type': 'BreadcrumbList', itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Начало', item: `${site.origin}/` },
        { '@type': 'ListItem', position: 2, name: c.title, item: site.origin + courseUrl(c) },
      ] }]}>
      <section class="sky">
        <div class="wrap ph g">
          <div><h1>{c.title}</h1>
            <p>{upperFirst(lessonsText(total))}{c.subtitle && ` ${c.subtitle.charAt(0).toLowerCase()}${c.subtitle.slice(1)}`}. {free ? 'Гледайте безплатния още сега, без регистрация.' : 'Първият епизод излиза скоро.'}</p></div>
          {free
            ? <div><Player course={c} lesson={free} label={my?.startS ? stepButton(my) : 'Пусни безплатния урок'} resumeS={my?.startS} note={`${splitName(free.title).name}, ${about(free)}`} /><Stuck /></div>
            : <div class="player shut"><img src={image(c, 'cover')} alt="" /><div class="c"><b>Първият епизод излиза скоро</b></div></div>}
        </div>
      </section>
      <section data-sec="uroci">
        <div class="wrap plan">
          <div class="stick">
            <h2>Един път, {lessonsText(total)}</h2>
            <p class="muted">{ready === total ? 'Всички уроци са готови.'
              : `${ready === 1 ? 'Днес е готов' : 'Днес са готови'} ${ready} от ${total} урока. Останалите излизат до датите в списъка.`}</p>
            {owned ? <p class="ok">Имате достъп до целия курс.</p> : <p class="price"><b>{cost}</b> еднократно</p>}
            <Order course={c} env={site.env} owned={owned} />
          </div>
          <ol class="way day" role="list">{c.lessons.map((l) => <Item course={c} l={l} now={now} owned={owned} />)}</ol>
        </div>
      </section>
      {free && (
        <section class="sky" data-sec="iztochnici">
          <div class="wrap two">
            <img src="/img/quran-stand.webp" alt="Отворен Коран на дървена поставка" loading="lazy" width="1100" height="678" />
            <div><h2>Можете да проверите всичко сами</h2>
              <p class="muted">Това са част от източниците на безплатния урок. Такъв списък има под всеки.</p>
              <Sources list={free.sources.slice(0, 5)} />
              {free.sources.length > 5 && <p class="all"><a class="lk tap" href={`${lessonUrl(c, free)}#iztochnici`}>Виж всички {free.sources.length} източника</a></p>}</div>
          </div>
        </section>
      )}
      <section data-sec="deca">
        <div class="wrap two">
          <div><h2>За вас и за децата ви</h2>
            <p class="muted">Всеки урок е около 8 минути и може да се гледа заедно. {c.bookletReady ? 'Книжката за принтиране помага да си поговорите после.' : 'Подготвяме и книжка за принтиране, за да си поговорите после.'}</p></div>
          <img src="/img/family.webp" alt="Баща и дъщеря четат заедно" loading="lazy" width="1100" height="767" />
        </div>
      </section>
      <section class="sky" id="poruchka" data-sec="cena">
        <div class="wrap offer">
          <div class="book"><Cover course={c} /></div>
          <div class="buy">
            <h2>Курсът и книжката</h2>
            <ul class="incl" role="list">
              <li><b>{total} анимирани {total === 1 ? 'урок' : 'урока'}</b><span>Около 8 минути всеки. На телефон, таблет или компютър</span></li>
              <li><b>PDF книжка</b><span>{!c.bookletReady && 'Още се подготвя. '}Историите и източниците за четене заедно с децата</span></li>
              <li><b>Без абонамент</b><span>Плащате веднъж, {how}</span></li>
            </ul>
            {owned ? <p class="ok">Имате достъп до целия курс.</p> : <p class="price"><b>{cost}</b></p>}
            {c.salesOpen && !owned && <ol class="steps" role="list">
              <li>Влизате с имейл</li><li>Плащате {cost} {how}</li>
              <li>Получавате достъп, обикновено до 24{'\u00a0'}часа, след като преводът пристигне</li>
            </ol>}
            <Order course={c} env={site.env} owned={owned} />
          </div>
        </div>
      </section>
      <section data-sec="vaprosi">
        <div class="wrap faq">
          <h2>Въпроси</h2>
          <div>
            <Q q="iztochnici" open>Под всеки урок пише откъде идва разказът, за да можете да проверите сами.</Q>
            <Q q="deca">Пуснете безплатния урок и преценете. С по-малки деца е най-добре да гледате заедно.</Q>
            <Q q="zakasnenie">Пишем на всички купили причината и новия срок.</Q>
            <Q q="telefon">{c.salesOpen ? 'Да. Влизате със своя имейл и продължавате оттам, докъдето сте стигнали.' : 'Безплатният урок се гледа от всяко устройство. Когато отворим поръчките, в курса ще влизате със своя имейл от телефон, таблет или компютър.'}</Q>
            <Q q="plashtane">{c.salesOpen ? `${upperFirst(how)}. Отваряме курса, щом потвърдим плащането.` : `Поръчките още не са отворени. Ще се плаща ${how}, а курсът ще се отваря, щом потвърдим плащането.`}</Q>
            <Share id="adr" />
          </div>
        </div>
      </section>
      <CountNote />
    </Layout>
  );
};
