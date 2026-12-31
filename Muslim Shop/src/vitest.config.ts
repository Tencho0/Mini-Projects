import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [cloudflareTest(async () => ({
    main: './worker/index.tsx',
    wrangler: { configPath: './wrangler.jsonc' },
    miniflare: { bindings: {
      TEST_MIGRATIONS: await readD1Migrations('./migrations'),
      FIREBASE_PROJECT_ID: 'test-project', FIREBASE_API_KEY: 'test-key', REGISTRATION_OPEN: '0',
      TEST_EMAILS: 'ana@example.com, boris@example.com,admin@example.com,new@example.com', ADMIN_GOOGLE_ID: '1000',
    } },
  }))],
  // Всеки файл пуска свой Workers процес. Без таван паметта не стига и подготовката на базата понякога увисва над 10 s.
  test: { setupFiles: ['./test/setup.ts'], maxWorkers: 4, hookTimeout: 30_000 },
});
