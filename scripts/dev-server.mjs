/**
 * @fileoverview 独立后端本地启动脚本：自动执行本地 D1 迁移并启动 Wrangler API 服务（默认端口 8787）。
 */
import { spawn, spawnSync } from 'node:child_process';

const node = process.execPath;
const wrangler = 'node_modules/wrangler/bin/wrangler.js';

const migration = spawnSync(
  node,
  [wrangler, 'd1', 'migrations', 'apply', 'DB', '--local', '--config', 'wrangler.local.json'],
  { stdio: 'inherit' }
);
if (migration.status) process.exit(migration.status);

const child = spawn(
  node,
  [
    wrangler,
    'dev',
    '--local',
    '--config',
    'wrangler.local.json',
    '--port',
    '8787',
    '--inspector-port',
    '0',
    '--var',
    'LOCAL_DEV:true',
  ],
  { stdio: 'inherit' }
);

function stop() {
  child.kill('SIGTERM');
  setTimeout(() => process.exit(), 100).unref();
}

process.on('SIGINT', stop);
process.on('SIGTERM', stop);
child.on('exit', (code) => {
  process.exitCode = code || 0;
});
