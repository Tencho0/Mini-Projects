export interface Env {
  DB: D1Database;
  MEDIA: R2Bucket;
  FIREBASE_PROJECT_ID: string;
  FIREBASE_API_KEY: string;
  REGISTRATION_OPEN: string;
  /** Тайна: разрешени тестови адреси, разделени със запетая. */
  TEST_EMAILS?: string;
  /** Тайна: постоянният номер на Google акаунта на администратора. */
  ADMIN_GOOGLE_ID?: string;
}
