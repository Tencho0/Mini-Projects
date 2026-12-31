export interface AdminLesson {
  id: number; courseId: number; slug: string; title: string; isFree: boolean; published: boolean;
  dueAt: number | null; publishedAt: number | null; notifiedAt: number | null;
  durationS: number | null; videoKey: string | null; sources: number;
}
export interface AdminCourse { id: number; slug: string; title: string; published: boolean; priceCents: number; people: number; lessons: AdminLesson[] }

interface LessonRow {
  id: number; course_id: number; slug: string; title: string; is_free: number; status: string; due_at: number | null;
  published_at: number | null; notified_at: number | null; duration_s: number | null; video_key: string | null; sources: number;
}
interface CourseRow { id: number; slug: string; title: string; is_published: number; price_cents: number; people: number }
const LESSON = `SELECT id, course_id, slug, title, is_free, status, due_at, published_at, notified_at, duration_s, video_key,
  json_array_length(sources_json) AS sources FROM lessons`;
const lesson = (r: LessonRow): AdminLesson => ({
  id: r.id, courseId: r.course_id, slug: r.slug, title: r.title, isFree: r.is_free === 1, published: r.status === 'published',
  dueAt: r.due_at, publishedAt: r.published_at, notifiedAt: r.notified_at, durationS: r.duration_s, videoKey: r.video_key, sources: r.sources,
});

/** Всички курсове, и скритите. */
export async function adminCourses(db: D1Database): Promise<AdminCourse[]> {
  const [courses, lessons] = await db.batch([
    db.prepare(`SELECT c.id, c.slug, c.title, c.is_published, c.price_cents,
                       (SELECT COUNT(*) FROM entitlements e WHERE e.course_id = c.id AND e.revoked_at IS NULL) AS people
                  FROM courses c ORDER BY c.id`),
    db.prepare(`${LESSON} ORDER BY course_id, position`),
  ]) as unknown as [D1Result<CourseRow>, D1Result<LessonRow>];
  return courses.results.map((c) => ({
    id: c.id, slug: c.slug, title: c.title, published: c.is_published === 1, priceCents: c.price_cents, people: c.people,
    lessons: lessons.results.filter((l) => l.course_id === c.id).map(lesson),
  }));
}

export const findLesson = async (db: D1Database, id: number): Promise<AdminLesson | null> => {
  const r = await db.prepare(`${LESSON} WHERE id = ?`).bind(id).first<LessonRow>();
  return r && lesson(r);
};

/** Имейлите на хората с активно право за точно този курс. */
export async function emailsWithRight(db: D1Database, courseId: number): Promise<string[]> {
  const { results } = await db.prepare(
    `SELECT c.email FROM entitlements e JOIN customers c ON c.id = e.customer_id
      WHERE e.course_id = ? AND e.revoked_at IS NULL ORDER BY c.id`,
  ).bind(courseId).all<{ email: string }>();
  return results.map((r) => r.email);
}
