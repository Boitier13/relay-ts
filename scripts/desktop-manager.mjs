/** Desktop supervisor for the local Windows install. No administrator rights or autostart. */
import { fork, spawn } from 'node:child_process';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { appendFileSync, createWriteStream, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { Buffer } from 'node:buffer';
import console from 'node:console';
import { setTimeout } from 'node:timers';
import { createServer, connect } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import process from 'node:process';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const controlDir = join(root, 'data', 'desktop');
const tokenFile = join(controlDir, 'control-token');
const hash = createHash('sha256').update(root.toLowerCase()).digest('hex').slice(0, 20);
const pipe = process.platform === 'win32' ? `\\\\.\\pipe\\blr-${hash}` : join(controlDir, 'control.sock');
const delay = (ms) => new Promise((ok) => setTimeout(ok, ms));
const messages = {
  started: 'BLR a démarré la retransmission. Vérifiez la réception dans YouTube Studio.',
  source_interrupted: 'Le live TikTok est interrompu ou terminé. BLR essaie de se reconnecter.',
  source_resumed: 'La source TikTok est de nouveau disponible.',
  output_interrupted: 'La sortie vers YouTube est interrompue. Vérifiez BLR et YouTube Studio.',
  output_resumed: 'La sortie vers YouTube a redémarré. Vérifiez YouTube Studio.',
  recording_interrupted: 'L’enregistrement local est interrompu. Vérifiez BLR.',
  recording_resumed: 'L’enregistrement local a repris.',
  recording_error: 'L’enregistrement local a rencontré une erreur. Vérifiez BLR.',
  stopped: 'La retransmission BLR est arrêtée. Vérifiez aussi YouTube Studio.',
  error: 'La retransmission a rencontré une erreur. Ouvrez BLR pour vérifier.',
};

function notify(alert) {
  const text = messages[alert];
  if (!text || process.platform !== 'win32') return;
  // The script uses fixed text from the allowlist only, never live data or keys.
  const encoded = Buffer.from(text, 'utf8').toString('base64');
  const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', join(root, 'scripts', 'windows-notify.ps1'), encoded], { windowsHide: true, stdio: 'ignore' });
  child.on('error', (error) => { appendFileSync(join(root, 'logs', 'blr-background.log'), `Notification indisponible : ${error.message}\n`); });
  child.on('exit', (code) => { if (code) appendFileSync(join(root, 'logs', 'blr-background.log'), `Notification Windows non affichée (code ${code}).\n`); });
}

function request(command) {
  return new Promise((resolveResult) => {
    let token;
    try { token = readFileSync(tokenFile, 'utf8').trim(); } catch { return resolveResult(null); }
    const socket = connect(pipe);
    let response = '';
    socket.setTimeout(35000);
    socket.on('connect', () => socket.write(JSON.stringify({ token, command }) + '\n'));
    socket.on('data', (chunk) => { response += chunk; });
    socket.on('end', () => { try { resolveResult(JSON.parse(response)); } catch { resolveResult(null); } });
    socket.on('error', () => resolveResult(null));
    socket.on('timeout', () => { socket.destroy(); resolveResult(null); });
  });
}

async function daemon() {
  mkdirSync(controlDir, { recursive: true, mode: 0o700 });
  mkdirSync(join(root, 'logs'), { recursive: true });
  const log = createWriteStream(join(root, 'logs', 'blr-background.log'), { flags: 'a' });
  const token = randomBytes(32).toString('hex');
  let child;
  let state = 'starting';
  let stopping = false;
  const server = createServer((socket) => {
    let data = '';
    socket.setTimeout(35000, () => socket.destroy());
    socket.on('error', () => {});
    socket.on('data', (chunk) => {
      data += chunk;
      if (data.length > 1024) return socket.destroy();
      if (!data.includes('\n')) return;
      try {
        const msg = JSON.parse(data.split('\n')[0]);
        const supplied = Buffer.from(String(msg.token));
        const expected = Buffer.from(token);
        if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) return socket.end('{"error":"unauthorized"}');
        if (msg.command === 'status') return socket.end(JSON.stringify({ state }));
        if (msg.command !== 'stop') return socket.end('{"error":"unknown"}');
        if (state === 'starting') return socket.end('{"error":"starting"}');
        if (!child || !child.connected) return socket.end('{"error":"not-running"}');
        if (!stopping) { stopping = true; state = 'stopping'; child.send('blr-shutdown'); }
        child.once('exit', () => socket.end('{"stopped":true}'));
      } catch { socket.end('{"error":"invalid"}'); }
    });
  });
  server.on('error', (err) => { console.error(`BLR ne peut pas démarrer : ${err.message}`); process.exitCode = 1; });
  server.listen(pipe, () => {
    writeFileSync(tokenFile, token, { mode: 0o600 });
    child = fork(join(root, 'dist', 'main.js'), [], {
      cwd: root,
      env: { ...process.env, SERVER_HOST: '127.0.0.1', BLR_DESKTOP_MANAGER: '1' },
      silent: true,
      windowsHide: true,
    });
    child.stdout.pipe(log); child.stderr.pipe(log);
    child.on('message', (message) => {
      if (message?.type === 'ready') state = 'ready';
      else if (message?.type === 'alert') notify(message.alert);
    });
    child.on('error', (error) => { log.write(`Desktop: ${error.message}\n`); });
    child.on('exit', (code) => {
      if (!stopping) notify('error');
      log.write(`\nBLR arrêté (code ${code}).\n`);
      setTimeout(() => { server.close(); log.end(); }, 300);
    });
  });
}

async function start() {
  const existing = await request('status');
  if (existing?.state === 'ready') return true;
  if (!existing) {
    const child = spawn(process.execPath, [fileURLToPath(import.meta.url), 'daemon'], { cwd: root, detached: true, windowsHide: true, stdio: 'ignore' });
    child.unref();
  }
  for (let i = 0; i < 120; i++) {
    await delay(1000);
    const status = await request('status');
    if (status?.state === 'ready') return true;
  }
  return false;
}

if (process.argv[2] === 'daemon') await daemon();
else if (process.argv[2] === 'start') {
  if (!(await start())) { console.error('BLR ne répond pas. Voir logs/blr-background.log.'); process.exitCode = 1; }
} else if (process.argv[2] === 'stop') {
  const status = await request('status');
  if (!status) { console.error('BLR en arrière-plan est introuvable.'); process.exitCode = 1; }
  else if (!(await request('stop'))?.stopped) { console.error('BLR ne s’est pas arrêté.'); process.exitCode = 1; }
} else { console.error('Utilisation : desktop-manager.mjs start ou stop'); process.exitCode = 2; }
