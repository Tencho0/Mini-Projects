export interface Viewer { customerId: number; isAdmin: boolean }

export interface LessonAccess {
  lessonPublished: boolean;
  coursePublished: boolean;
  isFree: boolean;
  hasActiveRight: boolean;
}

/** Единственото място, което решава дали урок се гледа. */
export function canWatch(viewer: Viewer | null, l: LessonAccess): boolean {
  if (viewer?.isAdmin) return true;
  if (!l.lessonPublished || !l.coursePublished) return false;
  return l.isFree || (viewer !== null && l.hasActiveRight);
}

export interface LessonRow extends LessonAccess {
  slug: string;
  title: string;
  videoKey: string | null;
}

export async function findLesson(db: D1Database, slug: string, viewer: Viewer | null): Promise<LessonRow | null> {
  const r = await db.prepare(
    `SELECT l.slug, l.title, l.video_key, l.is_free, l.status, c.is_published,
            EXISTS (SELECT 1 FROM entitlements e
                     WHERE e.course_id = l.course_id AND e.customer_id = ?2 AND e.revoked_at IS NULL) AS has_right
       FROM lessons l JOIN courses c ON c.id = l.course_id
      WHERE l.slug = ?1`,
  ).bind(slug, viewer?.customerId ?? null).first<{
    slug: string; title: string; video_key: string | null;
    is_free: number; status: string; is_published: number; has_right: number;
  }>();
  return r && {
    slug: r.slug, title: r.title, videoKey: r.video_key,
    lessonPublished: r.status === 'published', coursePublished: r.is_published === 1,
    isFree: r.is_free === 1, hasActiveRight: r.has_right === 1,
  };
}
