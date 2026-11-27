/**
 * @fileoverview 独立后端 Worker 打包构建脚本（仅输出纯 API Worker 与独立 Wrangler 配置，不再耦合前端静态资源）。
 */
import { build } from 'esbuild';
import { mkdir, copyFile, readFile, writeFile } from 'node:fs/promises';

await mkdir('dist/server', { recursive: true });
await mkdir('dist/.openai', { recursive: true });
await build({
  entryPoints: ['server/index.js'],
  outfile: 'dist/server/index.js',
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  minify: true,
  sourcemap: false,
});
await copyFile('.openai/hosting.json', 'dist/.openai/hosting.json');
const config = JSON.parse(await readFile('wrangler.local.json', 'utf8'));
config.name = 'big-screen-astra-pro-server';
config.main = 'index.js';
delete config.assets;
await writeFile('dist/server/wrangler.json', JSON.stringify(config, null, 2));
console.log('Standalone Worker API, D1 schema and R2 config built.');
