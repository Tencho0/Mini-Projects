// Събира client/ в public/auth/. Общият код на Firebase е в отделен файл, който се зарежда само при нужда.
import { rmSync } from 'node:fs';
import { build } from 'esbuild';

rmSync('public/auth', { recursive: true, force: true });
const { metafile } = await build({
  entryPoints: ['client/login.ts', 'client/profile.ts'], outdir: 'public/auth', chunkNames: 'c-[hash]',
  bundle: true, splitting: true, minify: true, format: 'esm', target: 'es2022', legalComments: 'none', metafile: true,
});
for (const [file, { bytes }] of Object.entries(metafile.outputs)) console.log(`${file}  ${Math.round(bytes / 1024)} KB`);
