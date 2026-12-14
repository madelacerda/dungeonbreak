// Runs the game server (with reload) and the Vite client together. Ctrl+C stops both.
import { spawn } from 'node:child_process';

const procs = [
  ['server', ['--filter', '@dungeonbreak/server', 'dev'], '\x1b[33m'],
  // the e2e run sets DEV_BYPASS_LOCK so it can start while someone is playing on the normal dev server
  ['client', ['--filter', '@dungeonbreak/client', 'dev', ...(process.env.DEV_BYPASS_LOCK ? ['--bypass-lock'] : [])], '\x1b[36m'],
].map(([name, args, color]) => {
  // PORT (if set by a launcher) belongs to the client; the game server uses SERVER_PORT.
  const serverPort = process.env.SERVER_PORT ?? '2567';
  const clientPort = process.env.CLIENT_PORT ?? process.env.PORT ?? '3000';
  const env = name === 'server'
    ? { ...process.env, PORT: serverPort, PUBLIC_PORT: clientPort }
    : { ...process.env, CLIENT_PORT: clientPort, SERVER_PORT: serverPort };
  const p = spawn('pnpm', args, { stdio: ['ignore', 'pipe', 'pipe'], shell: process.platform === 'win32', env });
  const tag = `${color}[${name}]\x1b[0m `;
  const pipe = (s, out) => s.on('data', (d) => out.write(String(d).split('\n').filter(Boolean).map((l) => tag + l).join('\n') + '\n'));
  pipe(p.stdout, process.stdout);
  pipe(p.stderr, process.stderr);
  p.on('exit', (code) => { console.log(`${tag}exited with ${code}`); shutdown(code ?? 0); });
  return p;
});

let stopping = false;
function shutdown(code) {
  if (stopping) return;
  stopping = true;
  for (const p of procs) if (p.exitCode === null) p.kill('SIGTERM');
  setTimeout(() => process.exit(code), 300);
}
process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));
