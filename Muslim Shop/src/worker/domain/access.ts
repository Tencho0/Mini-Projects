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

export interface VideoAccess extends LessonAccess { videoKey: string | null }

export async function findVideo(db: D1Database, course: string, lesson: string, viewer: Viewer | null): Promise<VideoAccess | null> {
  const r = await db.prepare(
    `SELECT l.video_key, l.is_free, l.status, c.is_published,
            EXISTS (SELECT 1 FROM entitlements e
                     WHERE e.course_id = l.course_id AND e.customer_id = ?3 AND e.revoked_at IS NULL) AS has_right
       FROM lessons l JOIN courses c ON c.id = l.course_id
      WHERE c.slug = ?1 AND l.slug = ?2`,
  ).bind(course, lesson, viewer?.customerId ?? null).first<{
    video_key: string | null; is_free: number; status: string; is_published: number; has_right: number;
  }>();
  return r && {
    videoKey: r.video_key, lessonPublished: r.status === 'published', coursePublished: r.is_published === 1,
    isFree: r.is_free === 1, hasActiveRight: r.has_right === 1,
  };
}
