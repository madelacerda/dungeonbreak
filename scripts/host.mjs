// Production-style LAN hosting: builds the client once, then serves client + game server on one port.
import { execSync, spawn } from 'node:child_process';

const port = process.env.PORT ?? '3000';
console.log('Building client…');
execSync('pnpm --filter @dungeonbreak/client build', { stdio: 'inherit' });
const p = spawn('pnpm', ['--filter', '@dungeonbreak/server', 'start'], {
  stdio: 'inherit', shell: process.platform === 'win32', env: { ...process.env, SERVE_CLIENT: '1', PORT: port },
});
p.on('exit', (c) => process.exit(c ?? 0));
process.on('SIGINT', () => p.kill('SIGINT'));
