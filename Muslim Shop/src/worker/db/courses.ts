export interface Source { ref: string; note?: string }
export interface Lesson {
  id: number; slug: string; position: number; title: string; subtitle: string; description: string; about: string; transcript: string;
  sources: Source[]; sourcesNote: string; isFree: boolean; published: boolean; dueAt: number | null; publishedAt: number | null; durationS: number | null;
}
export interface Course {
  id: number; slug: string; title: string; subtitle: string; description: string; priceCents: number; salesOpen: boolean; bookletReady: boolean; lessons: Lesson[];
}
interface CourseRow { id: number; slug: string; title: string; subtitle: string; description: string; price_cents: number; sales_open: number; booklet_key: string | null }
interface LessonRow {
  id: number; course_id: number; slug: string; position: number; title: string; subtitle: string; description: string; about: string; transcript: string;
  sources_json: string; sources_note: string; is_free: number; status: string; due_at: number | null; published_at: number | null; duration_s: number | null;
}

/** Публикуваните курсове с уроците им, или само курсът с този адрес. */
export async function publishedCourses(db: D1Database, slug: string | null = null): Promise<Course[]> {
  // Две отделни условия: „?1 IS NULL OR slug = ?1“ не ползва индекса и всяка страница би чела и всички други курсове.
  const one = slug === null ? '' : 'AND c.slug = ?1', args = slug === null ? [] : [slug];
  const [courses, lessons] = await db.batch([
    db.prepare(`SELECT c.id, c.slug, c.title, c.subtitle, c.description, c.price_cents, c.sales_open, c.booklet_key
                  FROM courses c WHERE c.is_published = 1 ${one} ORDER BY c.id`).bind(...args),
    db.prepare(`SELECT l.id, l.course_id, l.slug, l.position, l.title, l.subtitle, l.description, l.about, l.transcript,
                       l.sources_json, l.sources_note, l.is_free, l.status, l.due_at, l.published_at, l.duration_s
                  FROM lessons l JOIN courses c ON c.id = l.course_id
                 WHERE c.is_published = 1 ${one} ORDER BY l.course_id, l.position`).bind(...args),
  ]) as unknown as [D1Result<CourseRow>, D1Result<LessonRow>];
  return courses.results.map((c) => ({
    id: c.id, slug: c.slug, title: c.title, subtitle: c.subtitle, description: c.description,
    priceCents: c.price_cents, salesOpen: c.sales_open === 1, bookletReady: c.booklet_key !== null,
    lessons: lessons.results.filter((l) => l.course_id === c.id).map((l) => ({
      id: l.id, slug: l.slug, position: l.position, title: l.title, subtitle: l.subtitle, description: l.description,
      about: l.about, transcript: l.transcript, sources: JSON.parse(l.sources_json) as Source[], sourcesNote: l.sources_note, isFree: l.is_free === 1,
      published: l.status === 'published', dueAt: l.due_at, publishedAt: l.published_at, durationS: l.duration_s,
    })),
  }));
}

export const freeLesson = (c: Course) => c.lessons.find((l) => l.isFree && l.published);
