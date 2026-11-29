/**
 * dev-all.js — start all three ORION services with ONE command.
 *
 *   npm run dev:all        (or double-click start-all.bat on Windows)
 *
 * Starts, in one terminal, with prefixed logs:
 *   [api]  Node/Express backend  (nodemon, auto-restarts on save)
 *   [ml]   Python FastAPI service (uvicorn on 127.0.0.1:8000)
 *   [web]  React/Vite frontend   (http://localhost:5173)
 *
 * Ctrl+C stops all three. The ml service uses ml-service/.venv when it
 * exists, otherwise the `python` on PATH. Each service still reads its
 * own .env file (backend .env, ml-service/.env) as before.
 */
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const isWin = process.platform === 'win32';
const venvPython = path.join(
  root, 'ml-service', '.venv',
  isWin ? 'Scripts' : 'bin',
  isWin ? 'python.exe' : 'python'
);
if (!fs.existsSync(venvPython)) {
  console.log(
    '[ml] NOTE: ml-service/.venv not found — using system python. ' +
    'If uvicorn is missing, run: cd ml-service && python -m venv .venv && ' +
    (isWin ? '.venv\\Scripts\\activate && ' : '') +
    'pip install -r requirements.txt'
  );
}

const services = [
  {
    name: 'api',
    cmd: 'npx',
    args: ['nodemon', 'server/server.js'],
    cwd: root,
  },
  {
    name: 'ml',
    cmd: (() => {
      return fs.existsSync(venvPython) ? venvPython : (isWin ? 'python' : 'python3');
    })(),
    args: ['-m', 'uvicorn', 'app:app', '--host', '127.0.0.1', '--port', '8000'],
    cwd: path.join(root, 'ml-service'),
  },
  {
    name: 'web',
    cmd: isWin ? 'npm.cmd' : 'npm',
    args: ['--prefix', 'client', 'run', 'dev'],
    cwd: root,
  },
];

const children = [];

function start(service) {
  const child = spawn(service.cmd, service.args, {
    cwd: service.cwd,
    stdio: ['ignore', 'pipe', 'pipe'],
    shell: isWin,
  });
  children.push(child);
  const tag = `[${service.name}]`;
  child.stdout.on('data', (d) => process.stdout.write(`${tag} ${d}`));
  child.stderr.on('data', (d) => process.stderr.write(`${tag} ${d}`));
  child.on('exit', (code, signal) => {
    console.log(`${tag} exited (code ${code}${signal ? `, ${signal}` : ''})`);
  });
  child.on('error', (err) => {
    console.error(`${tag} failed to start: ${err.message}`);
  });
}

console.log('Starting ORION — api + ml + web. Press Ctrl+C to stop all three.\n');
services.forEach(start);

function shutdown() {
  console.log('\nStopping all services…');
  children.forEach((c) => { try { c.kill('SIGINT'); } catch { /* already gone */ } });
  setTimeout(() => process.exit(0), 1000);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
