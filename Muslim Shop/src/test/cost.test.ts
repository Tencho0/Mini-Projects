import { beforeAll, describe, expect, it } from 'vitest';
import { env } from 'cloudflare:test';
import config from '../wrangler.jsonc?raw';
import { videoResponse } from '../worker/lib/video-response';
import { seedMedia } from './helpers';

// Правилото: нито стотинка. R2 е единствената услуга, която таксува над лимита, вместо да спре.
const REQUESTS_PER_DAY = 100_000; // твърд таван на Workers Free за целия акаунт
const FREE_CLASS_B = 10_000_000;
const MAX_OPS = 2;

beforeAll(seedMedia);

describe('0 €', () => {
  it('дори всички заявки за месеца да са за видео, R2 остава безплатно', () => {
    expect(REQUESTS_PER_DAY * 31 * MAX_OPS).toBeLessThan(FREE_CLASS_B);
  });

  it.each<[string, RequestInit]>([
    ['цял файл', {}], ['HEAD', { method: 'HEAD' }], ['Range', { headers: { Range: 'bytes=0-9' } }], ['416', { headers: { Range: 'bytes=999999999-' } }],
    ['стар If-Range', { headers: { Range: 'bytes=0-9', 'If-Range': '"star"' } }],
  ])(`до ${MAX_OPS} операции: %s`, async (_n, init) => {
    let ops = 0;
    const counted = new Proxy(env.MEDIA, { get: (t, k) => (...a: unknown[]) => { ops++; return (t as any)[k](...a); } });
    await (await videoResponse(new Request('https://x/', init), counted, 'a/01/v1.mp4', 'no-store')).arrayBuffer();
    expect(ops).toBeGreaterThan(0);
    expect(ops).toBeLessThanOrEqual(MAX_OPS);
  });

  it('кодът на Worker само чете от R2', () => {
    const files = import.meta.glob<string>('../worker/**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true });
    expect(Object.keys(files).length).toBeGreaterThan(5);
    for (const [name, code] of Object.entries(files)) {
      expect(code, name).not.toMatch(/\b(MEDIA|bucket)\s*\.\s*(put|list|delete|createMultipartUpload|resumeMultipartUpload)\b/);
    }
  });

  it('конфигурацията ползва само услугите, за които сме проверили лимитите', () => {
    const parsed = JSON.parse(config.replace(/("(?:[^"\\]|\\.)*")|\/\/.*$/gm, (_, s) => s ?? '')) as { env: Record<string, object> };
    const envs = Object.values(parsed.env);
    expect(envs).toHaveLength(2);
    const keys = [parsed, ...envs].flatMap((c) => Object.keys(c));
    const allowed = ['$schema', 'name', 'account_id', 'main', 'compatibility_date', 'workers_dev', 'preview_urls', 'assets', 'd1_databases', 'r2_buckets', 'vars', 'observability', 'triggers', 'env'];
    expect(keys.filter((k) => !allowed.includes(k))).toEqual([]);
  });
});
