import { applyD1Migrations, env } from 'cloudflare:test';
import { beforeAll, beforeEach } from 'vitest';

beforeAll(() => applyD1Migrations(env.DB, env.TEST_MIGRATIONS));

// Изтриваме редовете, вместо reset() на цялото хранилище: reset() понякога увисва над 10 s.
const TABLES = ['sessions', 'progress', 'entitlements', 'orders', 'lessons', 'courses', 'customers', 'withdrawals', 'events', 'event_days', 'event_counts'];
beforeEach(async () => { await env.DB.batch(TABLES.map((t) => env.DB.prepare(`DELETE FROM ${t}`))); });
