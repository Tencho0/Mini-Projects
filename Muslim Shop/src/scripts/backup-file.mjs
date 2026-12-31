// Форматът на копието: сол 16 B, вектор 12 B, печат 16 B, после gzip, шифрован с AES-256-GCM. Печатът познава и сгрешена парола, и повреден файл.
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto';
import { createInterface } from 'node:readline/promises';
import { gunzipSync, gzipSync } from 'node:zlib';

const key = (password, salt) => scryptSync(password, salt, 32, { N: 2 ** 16, r: 8, maxmem: 2 ** 27 });

export function lock(text, password) {
  const salt = randomBytes(16), iv = randomBytes(12), c = createCipheriv('aes-256-gcm', key(password, salt), iv);
  const body = Buffer.concat([c.update(gzipSync(text)), c.final()]);
  return Buffer.concat([salt, iv, c.getAuthTag(), body]);
}
export function unlock(file, password) {
  const d = createDecipheriv('aes-256-gcm', key(password, file.subarray(0, 16)), file.subarray(16, 28));
  d.setAuthTag(file.subarray(28, 44));
  return gunzipSync(Buffer.concat([d.update(file.subarray(44)), d.final()])).toString('utf8');
}
export const countsSql = (tables) => `SELECT ${tables.map((t) => `(SELECT COUNT(*) FROM "${t}") AS "${t}"`).join(', ')}`;

export async function password() {
  let p = process.env.BACKUP_PASSWORD;
  if (!p) {
    const io = createInterface({ input: process.stdin, output: process.stdout });
    p = await io.question('Парола за копието: ');
    io.close();
  }
  if (p.length < 12) { console.error('СПРЯНО: паролата за копието трябва да е поне 12 знака'); process.exit(1); }
  return p;
}
