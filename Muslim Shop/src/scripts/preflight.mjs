/** Защо средата още не бива да се качва. Празен списък: може. Чиста функция, за да се пробва без облак. */
export function problems(config, where, { legalText, seedText, sales = false }) {
  const env = config.env?.[where], other = config.env?.[where === 'production' ? 'staging' : 'production'];
  if (!env) return [`няма среда ${where}`];
  const v = env.vars ?? {}, db = env.d1_databases?.[0] ?? {}, bucket = env.r2_buckets?.[0] ?? {}, out = [];
  const need = (ok, text) => { if (!ok) out.push(text); };
  need(config.account_id === 'e244e472710dc7df123f9eeffe3e3bb9', 'акаунтът не е „Muslim Shop“');
  need(/^[0-9a-f-]{36}$/.test(db.database_id ?? ''), 'базата още не е създадена (database_id)');
  need(db.database_id !== other?.d1_databases?.[0]?.database_id || !db.database_id, 'двете среди ползват една и съща база');
  need(bucket.bucket_name && bucket.bucket_name !== other?.r2_buckets?.[0]?.bucket_name, 'двете среди ползват едно и също хранилище');
  need(bucket.jurisdiction === 'eu', 'хранилището не е в ЕС');
  need(v.STAGE === where, `STAGE трябва да е ${where}`);
  need(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.CONTACT_EMAIL ?? ''), 'няма имейл за контакт');
  need(v.FIREBASE_PROJECT_ID && v.FIREBASE_API_KEY, 'няма Firebase проект');
  for (const secret of ['PAYEE_NAME', 'IBAN', 'BIC', 'REVOLUT_TAG', 'ADMIN_GOOGLE_ID', 'TEST_EMAILS']) need(!(secret in v), `${secret} не бива да е в този файл: хранилището е публично`);
  if (where === 'production') {
    need(!/@example\./.test(v.CONTACT_EMAIL ?? ''), 'имейлът за контакт е примерен');
    need(v.FIREBASE_PROJECT_ID !== other?.vars?.FIREBASE_PROJECT_ID, 'Firebase проектът е пробният');
    // Решение на собственика от 1.01.2027: сайтът с безплатния урок може да излезе с означени чернови. Регистрацията и продажбите не.
    need((!sales && v.REGISTRATION_OPEN === '0') || !legalText.includes('Чернова'), '„Условия“ и „Поверителност“ още са чернови');
    need(!/примерн/i.test(seedText), 'курсът още е с примерно съдържание');
  }
  return out;
}
export const SECRETS = ['PAYEE_NAME', 'IBAN', 'ADMIN_GOOGLE_ID'];
