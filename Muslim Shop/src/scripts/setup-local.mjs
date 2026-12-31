// Подготвя локалната база и пробно видео. Нищо не отива в облака.
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { stop, target, wrangler } from './wrangler.mjs';

const VIDEO = 'seed/media/proba.mp4';
mkdirSync('seed/media', { recursive: true });
if (!existsSync('.dev.vars')) copyFileSync('.dev.vars.example', '.dev.vars'); // тук се пишат имейлите, които могат да влизат
if (!existsSync(VIDEO)) {
  // 60 секунди цветна таблица с тон: колкото за пускане и превъртане.
  const r = spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=1280x720:r=25:d=60', '-f', 'lavfi', '-i', 'sine=f=220:d=60',
    '-c:v', 'libx264', '-preset', 'veryfast', '-b:v', '800k', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-movflags', '+faststart', VIDEO], { stdio: 'inherit' });
  if (r.status !== 0) stop('ffmpeg не направи пробното видео');
}
const run = (args) => { if (wrangler(args).status !== 0) stop(args.slice(0, 3).join(' ')); };
run(['d1', 'migrations', 'apply', 'DB', '--local']);
if (spawnSync(process.execPath, ['scripts/seed.mjs', '--local'], { stdio: 'inherit' }).status !== 0) stop('seed');
for (const n of ['01', '02', '03']) {
  run(['r2', 'object', 'put', `${target('--local').bucket}/ot-adem-do-yusuf/${n}/v1.mp4`, '--file', VIDEO, '--content-type', 'video/mp4', '--jurisdiction', 'eu', '--local']);
}
