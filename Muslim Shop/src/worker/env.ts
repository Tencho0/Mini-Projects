export interface Env {
  DB: D1Database;
  MEDIA: R2Bucket;
  STAGE: string;
  CONTACT_EMAIL: string;
  /** Данни за превода. Истинските се слагат като тайни, защото хранилището е публично. */
  PAYEE_NAME: string;
  IBAN: string;
  /** По желание: някои банки го искат при чужд IBAN. */
  BIC?: string;
  /** По желание: Revolut профилът на магазина. Без него се плаща само с банков превод. И той е тайна: води към истински човек. */
  REVOLUT_TAG?: string;
  TIKTOK_URL: string;
  FACEBOOK_URL: string;
  YOUTUBE_URL: string;
  FIREBASE_PROJECT_ID: string;
  FIREBASE_API_KEY: string;
  /** "1" = всеки може да се регистрира. Иначе влизат само адресите в TEST_EMAILS, а „Вход“ не се показва. */
  REGISTRATION_OPEN: string;
  /** Тайна: разрешени тестови адреси, разделени със запетая. */
  TEST_EMAILS?: string;
  /** Тайна: постоянният номер на Google акаунта на администратора. */
  ADMIN_GOOGLE_ID?: string;
}
