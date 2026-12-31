import type { App, Ctx, Tools } from '../app';
import { adminCourses, emailsWithRight, findLesson } from '../db/admin-courses';
import { delayLetter, newLessonLetter, type Letter } from '../domain/letters';
import { markNotified, missingFor, readChange, saveChange, type Field } from '../domain/lessons';
import { date } from '../lib/text';
import { CoursesPage, openUrl, type Opened } from '../pages/admin-courses';

const DONE: Record<string, string> = {
  zapazen: 'Запазено.',
  izlyaz: 'Урокът излезе и вече се гледа. Проверете датата, на която е излязъл.',
  spryan: 'Урокът вече не се гледа. Проверете до коя дата ще излезе.',
  pisano: 'Записано: имейлът е изпратен.',
};

/** Дата и състояние на урок. Пази ги проверката в adminRoutes, затова се закача след нея. */
export function adminCourseRoutes(app: App, { render, now }: Tools) {
  const idOf = (c: Ctx) => Number(c.req.param('id'));
  const trace = (action: string, lesson: number) => console.log(JSON.stringify({ admin: action, lesson }));

  const show = async (c: Ctx, id: number, extra: Pick<Opened, 'done' | 'refused'> = {}, status: 200 | 409 | 422 = 200) => {
    const courses = await adminCourses(c.env.DB);
    const course = courses.find((k) => k.lessons.some((l) => l.id === id)), lesson = course?.lessons.find((l) => l.id === id);
    if (!course || !lesson) return render(c, <CoursesPage courses={courses} now={now()} />);
    let letter: Letter | null = null;
    if (course.published && course.people > 0 && (lesson.published || lesson.dueAt !== null)) {
      const text = lesson.published
        ? newLessonLetter(course.title, lesson.title, `${new URL(c.req.url).origin}/kursove/${course.slug}/${lesson.slug}`)
        : delayLetter(lesson.title, date(lesson.dueAt!, now()));
      letter = { ...text, emails: await emailsWithRight(c.env.DB, course.id) };
    }
    // Стар адрес в историята не бива да твърди, че урокът се гледа, ако после е спрян.
    const ok = c.req.query('ok'), stale = (ok === 'izlyaz' && !lesson.published) || (ok === 'spryan' && lesson.published);
    return render(c, <CoursesPage courses={courses} now={now()} opened={{ id, letter, ...extra, ...(stale ? { done: undefined } : {}) }} />, status);
  };

  app.get('/admin/kursove', (c) => show(c, Number(c.req.query('urok')), { done: DONE[c.req.query('ok') ?? ''] }));

  app.post('/admin/lessons/:id{[0-9]+}', async (c) => {
    const lesson = await findLesson(c.env.DB, idOf(c));
    if (!lesson) return c.notFound();
    const form = await c.req.parseBody({ all: true }); // all: повторено поле става масив и се отказва
    const refuse = (field: Field, text: string) => {
      const day = lesson.published ? form.published_on : form.due;
      return show(c, lesson.id, { refused: { field, text, status: String(form.status ?? ''), day: typeof day === 'string' ? day : '' } }, 422);
    };
    const change = readChange(form, lesson, now());
    if (!change.ok) return refuse(change.field, change.text);
    const goesLive = change.published && !lesson.published;
    if (goesLive) {
      const missing = await missingFor(lesson, c.env.MEDIA);
      if (missing.length) return refuse('status', `Урокът още не може да излезе: ${missing.join(', ')}. Това се добавя при качването на урока, не от този екран. Нищо не е променено.`);
    }
    await saveChange(c.env.DB, lesson.id, change);
    trace(goesLive ? 'publish' : lesson.published && !change.published ? 'unpublish' : 'lesson_date', lesson.id);
    return c.redirect(openUrl(lesson.id, goesLive ? 'izlyaz' : lesson.published && !change.published ? 'spryan' : 'zapazen'), 303);
  });

  app.post('/admin/lessons/:id{[0-9]+}/notified', async (c) => {
    const lesson = await findLesson(c.env.DB, idOf(c));
    if (!lesson) return c.notFound();
    if (!lesson.published) return show(c, lesson.id, { refused: { field: 'status', text: 'Урокът още не е излязъл, затова няма за какво да се пише.', status: 'upcoming', day: '' } }, 409);
    await markNotified(c.env.DB, lesson.id, now());
    trace('notified', lesson.id);
    return c.redirect(openUrl(lesson.id, 'pisano'), 303);
  });
}
