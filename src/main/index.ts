import { app, BrowserWindow, dialog, ipcMain, Menu, Notification, powerSaveBlocker, shell } from 'electron';
import { randomUUID } from 'node:crypto';
import { existsSync, globSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { Activity, Answers, Api, BrowserPicture, Build, BuildRequest, BuildState, Check, FixState, RecentBuild, TerminalName } from '@shared/types';
import { Browser } from './browser';
import { browserTools } from './browser-tools';
import { runChecks } from './checks';
import { inspectDesign } from './design';
import { serveTools } from './mcp';
import { PLUGIN, problemWith, questions, sessionModel } from './plugin';
import { readProgress } from './progress';
import { refreshShellEnv, shellEnv } from './shell';
import { createSite, findSite, listSites, startSite } from './sites';
import { Terminal } from './terminal';

// For the checks: no window on screen, and its own memory.
const HIDDEN = process.env.NEPTUNE_HIDDEN === '1';
if (process.env.NEPTUNE_DATA) app.setPath('userData', process.env.NEPTUNE_DATA);

let window: BrowserWindow | null = null;
let quitting = false;
let lastChecks: Check[] = [];

// --- What the app remembers

/** `answers` holds only what the person chose over what Claude Code would use, so that a default can still change. */
interface Memory { builds: Build[]; answers: Answers }
const NOTHING: Memory = { builds: [], answers: {} };
const memoryFile = () => join(app.getPath('userData'), 'app.json');
function remembered(): Memory {
  try { return { ...NOTHING, ...JSON.parse(readFileSync(memoryFile(), 'utf8')) }; } catch { return NOTHING; }
}
function remember(change: Partial<Memory>): void {
  mkdirSync(app.getPath('userData'), { recursive: true });
  writeFileSync(memoryFile(), JSON.stringify({ ...remembered(), ...change }, null, 2));
}

const send = (event: string, payload: unknown) => { if (window && !window.isDestroyed()) window.webContents.send(`event:${event}`, payload); };

// --- Claude's browser: one for each build, for as long as the build is open

/** The name Claude sees the tools under, as mcp__neptune__navigate. */
const SERVER = 'neptune';
let browser: { browser: Browser; close(): void } | null = null;
let picture: BrowserPicture | null = null;
const show = (next: BrowserPicture | null) => { picture = next; send('picture', next); };

function closeBrowser(): void {
  browser?.close();
  browser = null;
  show(null);
}

/** Opens it, signed in to the site, and gives what `claude` needs to find it. */
async function openBrowser(record: Build): Promise<{ flags: string[]; allow: string[]; options: Answers }> {
  closeBrowser();
  const page = new Browser('persist:build', show);
  const server = await serveTools(SERVER, browserTools(page, record.sitePath)).catch((error) => { page.dispose(); throw error; });
  browser = { browser: page, close: () => { server.close(); page.dispose(); } };
  // Studio signs in whoever opens this address on this Mac. When it does not, Claude finds the sign-in page and says so.
  await page.navigate(`${record.siteUrl.replace(/\/+$/, '')}/studio-auto-login?redirect_to=${encodeURIComponent('/wp-admin/')}`).catch(() => {});
  // In a file only this person can read, because a command's arguments can be read by every program on the Mac.
  const config = join(app.getPath('userData'), 'browser.json');
  rmSync(config, { force: true });
  writeFileSync(config, JSON.stringify({ mcpServers: { [SERVER]: { type: 'http', url: server.url, headers: { Authorization: `Bearer ${server.token}` }, timeout: 180_000, alwaysLoad: true } } }), { mode: 0o600 });
  return {
    flags: ['--no-chrome', '--mcp-config', config, '--plugin-dir', join(app.getAppPath(), 'plugin')],
    allow: [`mcp__${SERVER}`, 'Skill(neptune:browser)'],
    options: { browser: 'neptune:browser' },
  };
}

// --- The build: one at a time

let build: { record: Build; terminal: Terminal; activity: Activity; timer: NodeJS.Timeout; awake: number; sent: string } | null = null;
let starting = false;

const buildState = (): BuildState | null => build && { build: build.record, activity: build.activity, progress: readProgress(build.record.sitePath) };

function publish(): void {
  const state = buildState();
  const text = JSON.stringify(state);
  if (build) {
    if (build.sent === text) return;
    build.sent = text;
  }
  app.dock?.setBadge(state?.activity === 'needs-you' ? '!' : '');
  send('build', state);
}

function setActivity(activity: Activity): void {
  if (!build || build.activity === activity) return;
  build.activity = activity;
  const finished = activity === 'waiting' && readProgress(build.record.sitePath).phase === 'done';
  if ((activity === 'needs-you' || finished) && !HIDDEN && !window?.isFocused()) {
    const note = new Notification({ title: build.record.siteName, body: finished ? 'The theme is finished.' : 'Claude needs an answer before the build can go on.' });
    note.on('click', showWindow);
    note.show();
  }
  publish();
}

const ACTIVITY: Record<string, Activity> = { working: 'working', blocked: 'needs-you', idle: 'waiting', done: 'waiting', error: 'error' };

async function launch(record: Build, args: string[]): Promise<void> {
  const { model, effort } = await sessionModel();
  const env = await shellEnv();
  const own = await openBrowser(record);
  // The design is read where it is. A rule to read it is enough, and less than --add-dir, which asks about the folder at every
  // start, does not report that it is asking, and lets Claude write there.
  // The answers stand in for the plugin's settings in this session only: the person's own settings are not written to.
  const settings = JSON.stringify({
    permissions: { allow: [`Read(/${record.designDir}/**)`, ...own.allow] },
    pluginConfigs: { [PLUGIN]: { options: { ...record.answers, ...own.options } } },
  });
  const flags = ['--model', model, '--effort', effort, '--settings', settings, ...own.flags, ...(record.auto ? ['--permission-mode', 'auto'] : [])];
  const terminal: Terminal = new Terminal('/usr/bin/env', ['claude', ...args, ...flags], record.sitePath, env, {
    data: (data) => send('terminal', { name: 'build', data }),
    status: (state) => { if (build?.terminal === terminal) setActivity(ACTIVITY[state] ?? build.activity); },
    exit: () => {
      if (build?.terminal !== terminal) return;
      powerSaveBlocker.stop(build.awake);
      clearInterval(build.timer);
      setActivity('ended');
    },
  });
  build = { record, terminal, activity: 'starting', timer: setInterval(publish, 3000), awake: powerSaveBlocker.start('prevent-app-suspension'), sent: '' };
  remember({ builds: [record, ...remembered().builds.filter((item) => item.id !== record.id && item.sitePath !== record.sitePath)].slice(0, 30) });
  publish();
}

function endBuild(): void {
  closeBrowser();
  if (!build) return;
  const { terminal, timer, awake } = build;
  build = null;
  clearInterval(timer);
  if (powerSaveBlocker.isStarted(awake)) powerSaveBlocker.stop(awake);
  terminal.kill();
}

/** One build at a time, and one start at a time: making a site takes a while, and the button could be pressed again. */
async function exclusively(work: () => Promise<void>): Promise<void> {
  if (starting || build?.terminal.alive) throw new Error('A build is already running.');
  starting = true;
  try { endBuild(); await work(); } finally { starting = false; }
}

const firstMessage = (record: Build) => [
  `/html-to-block-theme:html-to-block-theme Build a WordPress block theme from the HTML design in "${record.designDir}" on my Studio site "${record.siteName}", which is at "${record.sitePath}".`,
  record.notes.trim(),
].filter(Boolean).join('\n\n');

async function startBuild(request: BuildRequest): Promise<void> {
  await exclusively(async () => {
    const design = inspectDesign(request.designDir);
    if (!design.ok) throw new Error(design.error);
    const problem = await problemWith(request.answers);
    if (problem) throw new Error(problem);
    const asked = await questions();
    remember({ answers: Object.fromEntries(asked.filter(({ key, value }) => request.answers[key] && request.answers[key] !== value).map(({ key }) => [key, request.answers[key]])) });
    const site = 'create' in request.site ? await createSite(request.site.create) : await findSite(request.site.path);
    await startSite(site);
    const record: Build = {
      id: randomUUID(), designDir: design.design.dir, sitePath: site.path, siteName: site.name, siteUrl: site.url,
      auto: request.auto, notes: request.notes, answers: request.answers, startedAt: new Date().toISOString(),
    };
    await launch(record, [firstMessage(record), '--session-id', record.id]);
  });
}

async function resumeBuild(id: string): Promise<void> {
  await exclusively(async () => {
    const record = remembered().builds.find((item) => item.id === id);
    if (!record) throw new Error('That build is no longer listed.');
    const site = await findSite(record.sitePath);
    await startSite(site);
    const config = (await shellEnv()).CLAUDE_CONFIG_DIR ?? join(homedir(), '.claude');
    if (globSync(join(config, 'projects', '*', `${id}.jsonl`)).length) {
      const finished = readProgress(record.sitePath).phase === 'done';
      await launch({ ...record, siteUrl: site.url }, [...(finished ? [] : ['Carry on with the block theme build from where it stopped.']), '--resume', id]);
    } else {
      // Stopped before its first answer: Claude Code kept no conversation. The plugin picks the work up from its own files.
      const again = { ...record, id: randomUUID(), siteUrl: site.url };
      await launch(again, [firstMessage(again), '--session-id', again.id]);
    }
  });
}

// --- Fixes: the command a check offers, run in a terminal where the person can see it and answer it

let fix: { state: FixState; terminal: Terminal } | null = null;

async function runFix(id: Check['id']): Promise<void> {
  const command = lastChecks.find((check) => check.id === id)?.fix?.command;
  if (!command || fix?.terminal.alive) return;
  const terminal: Terminal = new Terminal('/bin/zsh', ['-c', command], homedir(), await shellEnv(), {
    data: (data) => send('terminal', { name: 'fix', data }),
    status: () => {},
    exit: (exitCode) => {
      if (fix?.terminal !== terminal) return;
      fix.state = { command, running: false, exitCode };
      send('fix', fix.state);
    },
  });
  fix = { terminal, state: { command, running: true, exitCode: null } };
  send('fix', fix.state);
}

const terminalNamed = (name: TerminalName) => (name === 'build' ? build?.terminal : fix?.terminal);

// --- What the window can ask for

const handlers: Omit<Api, 'on' | 'pathForFile'> = {
  async checks() {
    refreshShellEnv();
    return (lastChecks = await runChecks());
  },
  runFix,
  async closeFix() { fix?.terminal.kill(); fix = null; send('fix', null); },
  async pickDesign() {
    const picked = await dialog.showOpenDialog(window!, { properties: ['openDirectory'], buttonLabel: 'Use this folder', message: 'Choose the folder that holds the HTML pages' });
    return picked.canceled ? null : inspectDesign(picked.filePaths[0]);
  },
  async inspectDesign(path) { return inspectDesign(path); },
  sites: listSites,
  async questions() {
    const { answers } = remembered();
    return (await questions()).map((question) => ({ ...question, value: answers[question.key] ?? question.value }));
  },
  async recent() {
    return remembered().builds.map((item): RecentBuild => ({ ...item, phase: readProgress(item.sitePath).phase, exists: existsSync(item.sitePath) }));
  },
  async forget(id) { remember({ builds: remembered().builds.filter((item) => item.id !== id) }); },
  startBuild,
  resumeBuild,
  async stopBuild() { build?.terminal.kill(); },
  async leaveBuild() { if (!build?.terminal.alive) { endBuild(); publish(); } },
  async current() { return { build: buildState(), fix: fix?.state ?? null, picture }; },
  async open(what) {
    if (!build) return;
    const { siteUrl, sitePath } = build.record;
    if (what === 'site') await shell.openExternal(siteUrl);
    if (what === 'editor') await shell.openExternal(`${siteUrl.replace(/\/+$/, '')}/studio-auto-login?redirect_to=${encodeURIComponent('/wp-admin/site-editor.php')}`);
    if (what === 'report') await shell.openPath(join(sitePath, '.h2bt', 'report.md'));
    if (what === 'folder') shell.showItemInFolder(sitePath);
  },
  async openLink(url) { if (/^https?:\/\//.test(url)) await shell.openExternal(url); },
  async terminalAttach(name) { return terminalNamed(name)?.output ?? ''; },
  async terminalInput(name, data) { terminalNamed(name)?.write(data); },
  async terminalResize(name, cols, rows) { terminalNamed(name)?.resize(cols, rows); },
};
for (const [name, handler] of Object.entries(handlers)) {
  ipcMain.handle(`app:${name}`, (_event, ...args) => (handler as (...args: unknown[]) => unknown)(...args));
}

// --- The window

function showWindow(): void {
  if (!window) createWindow();
  if (!HIDDEN) { window!.show(); window!.focus(); }
}

function createWindow(): void {
  window = new BrowserWindow({
    width: 1240, height: 880, minWidth: 860, minHeight: 600, show: false, titleBarStyle: 'hiddenInset', backgroundColor: '#f4f3f0',
    webPreferences: { preload: join(import.meta.dirname, '../preload/index.cjs'), backgroundThrottling: false },
  });
  window.once('ready-to-show', () => { if (!HIDDEN) window?.show(); });
  // Closing the window leaves the build running, as closing any Mac app's window does. Quitting stops it.
  window.on('close', (event) => { if (!quitting) { event.preventDefault(); window?.hide(); } });
  window.on('closed', () => { window = null; });
  window.webContents.setWindowOpenHandler(({ url }) => { void handlers.openLink(url); return { action: 'deny' }; });
  window.webContents.on('will-navigate', (event) => event.preventDefault());
  if (process.env.ELECTRON_RENDERER_URL) void window.loadURL(process.env.ELECTRON_RENDERER_URL);
  else void window.loadFile(join(import.meta.dirname, '../renderer/index.html'));
}

if (!process.env.NEPTUNE_DATA && !app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', showWindow);
app.on('activate', showWindow);
// Without a listener Electron quits here, and takes the build with it. The Dock icon brings a window back.
app.on('window-all-closed', () => {});
app.on('before-quit', (event) => {
  if (build?.terminal.alive && !HIDDEN) {
    const answer = dialog.showMessageBoxSync({
      type: 'question', buttons: ['Keep building', 'Quit and stop'], defaultId: 0, cancelId: 0,
      message: 'Stop the build and quit?', detail: 'What is built so far stays on the site. You can carry on from here next time.',
    });
    if (answer === 0) { event.preventDefault(); return; }
  }
  quitting = true;
  endBuild();
  fix?.terminal.kill();
});

void app.whenReady().then(() => {
  Menu.setApplicationMenu(Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'fileMenu' }, { role: 'editMenu' }, { role: 'viewMenu' }, { role: 'windowMenu' }]));
  createWindow();
});
