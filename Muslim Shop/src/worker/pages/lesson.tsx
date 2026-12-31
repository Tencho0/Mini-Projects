import type { FC } from 'hono/jsx';
import type { Course, Lesson } from '../db/courses';
import { freeLesson } from '../db/courses';
import { lowerFirst, splitName, upperFirst } from '../lib/text';
import { Layout, type Site } from '../ui/layout';
import { CountNote, Name, Player, Share, Sources, Stuck, about, courseUrl, dueText, image, lessonUrl } from '../ui/parts';

const Next: FC<{ heading: string; course: Course; l: Lesson; note: string; href: string; button: string }> = ({ heading, course, l, note, href, button }) => (
  <aside>
    <h2>{heading}</h2>
    <img src={image(course, l.slug)} alt="" width="1100" height="619" loading="lazy" />
    <div><h3><Name title={l.title} /></h3><p class="muted">{note}</p></div>
    <a class="btn" href={href}>{button}</a>
  </aside>
);

export const LessonPage: FC<{
  site: Site; course: Course; lesson: Lesson; watch: boolean; now: number; viewId: string; source: string | null;
}> = ({ site, course, lesson: l, watch, now, viewId, source }) => {
  const free = freeLesson(course);
  const next = course.lessons.find((x) => x.position > l.position);
  const { name } = splitName(l.title);
  const counted = watch && l.isFree;
  const crumb = course.subtitle || course.title;
  const url = (path: string) => site.origin + path;
  return (
    <Layout site={site} title={l.subtitle ? `${name}: ${lowerFirst(l.subtitle)}` : name} description={l.description || undefined} here="kursove"
      noindex={!counted} scripts={watch ? ['/count.js', '/player.js', '/copy.js'] : []}
      count={counted ? { viewId, courseId: course.id, source } : undefined}
      jsonLd={counted ? [
        { '@type': 'VideoObject', name: l.subtitle ? `${name}: ${lowerFirst(l.subtitle)}` : name, description: l.description || course.description,
          thumbnailUrl: url(image(course, l.slug)), uploadDate: new Date(l.publishedAt! * 1000).toISOString(),
          duration: `PT${l.durationS}S`, contentUrl: url(`/video/${course.slug}/${l.slug}`) },
        { '@type': 'BreadcrumbList', itemListElement: [
          { '@type': 'ListItem', position: 1, name: course.title, item: url(courseUrl(course)) },
          { '@type': 'ListItem', position: 2, name, item: url(lessonUrl(course, l)) },
        ] },
      ] : []}>
      <section class="sky">
        <div class="wrap ph">
          <nav class="crumb" aria-label="Път">
            <a href="/#kursove">Курсове</a><span aria-hidden="true">›</span><a href={courseUrl(course)}>{crumb}</a><span aria-hidden="true">›</span><span aria-current="page">{name}</span>
          </nav>
          {watch
            ? <><Player course={course} lesson={l} label="Пусни урока" note={l.isFree ? `${upperFirst(about(l))}, без регистрация` : upperFirst(about(l))} /><Stuck /></>
            : <div class="player shut"><img src={image(course, l.slug)} alt="" /><div class="c"><div>
                {l.published
                  ? <><b>Този урок е част от курса</b><a class="btn" href={courseUrl(course)}>Виж курса</a></>
                  : <><b>{dueText(l, now)}</b><span>Урокът още се подготвя.</span></>}
              </div></div></div>}
        </div>
      </section>
      <section>
        <div class="wrap les">
          <div>
            <h1><Name title={l.title} />{watch && l.subtitle && `, ${lowerFirst(l.subtitle)}`}</h1>
            {l.published ? <>
              {(l.transcript || l.description) && <><h2>Накратко</h2>
                {(watch && l.transcript ? l.transcript : l.description).split(/\n\s*\n/).map((p) => <p>{p}</p>)}</>}
              <h2>Източници</h2><Sources list={l.sources} />
            </> : <p>Когато излезе, ще го намерите на същата страница.</p>}
            {watch && <Share id="adr" />}
          </div>
          {watch
            ? next && <Next heading="Следващият урок" course={course} l={next} note={next.published ? 'Готов, част от курса' : dueText(next, now)}
                href={courseUrl(course)} button="Виж целия курс" />
            : free && <Next heading="Гледайте сега" course={course} l={free} note="Безплатен, без регистрация" href={lessonUrl(course, free)} button="Гледай безплатния урок" />}
        </div>
      </section>
      {counted && <CountNote />}
    </Layout>
  );
};
