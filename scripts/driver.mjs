// Starts the built app with no window on screen and drives its page over the DevTools protocol.
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..');
export const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

export async function launch({ port, env = {}, binary = join(ROOT, 'node_modules/electron/dist/Electron.app/Contents/MacOS/Electron'), args = [ROOT] }) {
  const full = { ...process.env, NEPTUNE_HIDDEN: '1', ...env };
  delete full.ELECTRON_RUN_AS_NODE;
  const child = spawn(binary, [...args, `--remote-debugging-port=${port}`], { env: full, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (data) => { output += data; });

  let url;
  for (let i = 0; i < 60 && !url; i++) {
    try { url = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((target) => target.type === 'page')?.webSocketDebuggerUrl; } catch { /* not up yet */ }
    if (!url) await sleep(300);
  }
  if (!url) { child.kill('SIGKILL'); throw new Error(`The app's window did not appear.\n${output}`); }
  const socket = new WebSocket(url);
  await new Promise((done, fail) => { socket.onopen = done; socket.onerror = fail; });
  let next = 1;
  const waiting = new Map();
  socket.onmessage = ({ data }) => { const answer = JSON.parse(data); waiting.get(answer.id)?.(answer); waiting.delete(answer.id); };
  const send = (method, params = {}) => new Promise((done, fail) => {
    waiting.set(next, (answer) => (answer.error ? fail(new Error(answer.error.message)) : done(answer.result)));
    socket.send(JSON.stringify({ id: next++, method, params }));
  });
  const js = async (code) => {
    const result = await send('Runtime.evaluate', { expression: `(async () => { ${code} })()`, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
    return result.result.value;
  };
  const until = async (what, code, timeout = 30000) => {
    for (const start = Date.now(); Date.now() - start < timeout; await sleep(200)) { const value = await js(`const found = await (async () => { ${code} })(); return found instanceof Node ? true : found;`); if (value) return value; }
    throw new Error(`Timed out waiting for ${what}. The window says:\n${await js('return document.body.innerText')}\n${output}`);
  };
  const press = (label) => until(`the button "${label}"`, `const b = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === ${JSON.stringify(label)} && !b.disabled); b?.click(); return !!b;`);
  const picture = async (file, { width = 1180, height = 780, dark = false } = {}) => {
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: false });
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' }] });
    await sleep(400);
    writeFileSync(file, Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
  };
  const close = async () => {
    socket.close();
    child.kill('SIGTERM');
    await Promise.race([new Promise((done) => child.once('exit', done)), sleep(6000)]);
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
  };
  return { js, until, press, picture, close, send, pid: child.pid, output: () => output };
}
