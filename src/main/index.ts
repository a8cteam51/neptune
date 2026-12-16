import { app, BrowserWindow, dialog, ipcMain, Menu, nativeTheme, Notification, powerSaveBlocker, shell } from 'electron';
import { randomUUID } from 'node:crypto';
import { existsSync, globSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fromFigma, makesTheme, sourceOf, type Activity, type Answers, type Api, type BrowserPicture, type Build, type BuildRequest, type BuildState, type Check, type FixState, type RecentBuild, type TerminalName } from '@shared/types';
import { inspectAddress } from './address';
import { Browser } from './browser';
import { browserTools } from './browser-tools';
import { runChecks } from './checks';
import { inspectDesign, outputFor } from './design';
import { serveTools } from './mcp';
import { hasKosh, PLUGIN, problemWith, questions, sessionModel } from './plugin';
import { designOut, pagesOf, readProgress } from './progress';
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
  try {
    const memory: Memory = { ...NOTHING, ...JSON.parse(readFileSync(memoryFile(), 'utf8')) };
    // A build from before there was a choice of route was from HTML.
    return { ...memory, builds: memory.builds.map((item) => ({ ...item, route: item.route ?? 'html-to-theme' })) };
  } catch {
    return NOTHING;
  }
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

/** Opens it, signed in to the site if there is one, and gives what `claude` needs to find it. */
async function openBrowser(record: Build): Promise<{ flags: string[]; allow: string[]; options: Answers }> {
  closeBrowser();
  const page = new Browser('persist:build', show, sourceOf(record.route) === 'url' ? record.designDir : undefined);
  const server = await serveTools(SERVER, browserTools(page, record.sitePath)).catch((error) => { page.dispose(); throw error; });
  browser = { browser: page, close: () => { server.close(); page.dispose(); } };
  // Studio signs in whoever opens this address on this Mac. When it does not, Claude finds the sign-in page and says so.
  if (record.siteUrl) await page.navigate(`${record.siteUrl.replace(/\/+$/, '')}/studio-auto-login?redirect_to=${encodeURIComponent('/wp-admin/')}`).catch(() => {});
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

const buildState = (): BuildState | null => build && { build: build.record, activity: build.activity, progress: readProgress(build.record) };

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
  const finished = activity === 'waiting' && readProgress(build.record).phase === 'done';
  if ((activity === 'needs-you' || finished) && !HIDDEN && !window?.isFocused()) {
    const note = new Notification({ title: build.record.siteName, body: finished ? (makesTheme(build.record.route) ? 'The theme is finished.' : 'The pages are finished.') : 'Claude needs an answer before the build can go on.' });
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
  // A folder Claude reads from. A .fig is read by the plugin's own script, and a live site is copied into the Studio site's folder.
  const folders = [record.designDir].filter((path) => sourceOf(record.route) !== 'url' && !/\.fig$/i.test(path));
  // The design is read where it is. A rule to read it is enough, and less than --add-dir, which asks about the folder at every
  // start, does not report that it is asking, and lets Claude write there.
  // The answers stand in for the plugin's settings in this session only: the person's own settings are not written to.
  const settings = JSON.stringify({
    permissions: { allow: [...folders.map((path) => `Read(/${path}/**)`), ...own.allow] },
    ...(makesTheme(record.route) ? { pluginConfigs: { [PLUGIN]: { options: { ...record.answers, ...own.options } } } } : {}),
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

/** Answers, in order, what fig-to-html asks at its start, so that it asks only about the frames it finds. */
const figmaMessage = (record: Build) => {
  const out = designOut(record);
  return [
    makesTheme(record.route)
      ? `/neptune:figma-to-theme Build a WordPress block theme from the Figma file "${record.designDir}" on my Studio site "${record.siteName}", which is at "${record.sitePath}".`
      : `/fig-to-html:fig-to-html Convert the Figma file "${record.designDir}" to HTML.`,
    [
      `- What to convert: ${record.figma?.frames.trim() || "everything on the file's hand-off page. Show me the list first."}`,
      '- 1:1 PNG exports: none. Draw the pictures from the file.',
      `- Where the package goes: --out "${out}"${pagesOf(record).length ? ', which holds a package from an earlier run. Add to it.' : '. There is no earlier package.'}`,
      `- What was said outside the file: ${record.notes.trim() || 'nothing.'}`,
    ].join('\n'),
    'This session has its own browser. Use it for every check in a browser but Kosh\'s: load the skill neptune:browser before the first one.',
  ].join('\n\n');
};

/** Answers what html-to-block-theme's guide for live sites asks before it copies one (its § What to ask, and when). */
const liveMessage = (record: Build) => {
  const { pages, fonts, faults, newSite } = record.live!;
  return [
    `/html-to-block-theme:html-to-block-theme Rebuild the live site at "${record.designDir}" as a WordPress block theme on my Studio site "${record.siteName}", which is at "${record.sitePath}".`,
    [
      'My answers to what you ask about a live site:',
      `- Views in scope: ${pages.trim() || 'not chosen yet. Before the mirror is made, list the distinct views the site has and let me choose.'}`,
      '- Production beyond its public pages: not to be read.',
      `- Licensed fonts: ${fonts === 'copy' ? 'copy them into the theme. I have the licence for that.' : 'do not put them in the theme. Use the closest free font for each, and name both in the report. A font whose licence allows it can be copied.'}`,
      "- Script-driven behaviour: what happens in the page alone (menus, sliders, accordions) is in scope. What needs the site's server or depends on the visitor (accounts, a cart, a search service) is not, unless I say so below, so there is no application code to place.",
      `- Defects of the original: ${faults === 'copy' ? 'copy the site exactly as it is.' : 'fix them.'}`,
      `- The build site: ${newSite ? 'new and empty, not a copy of production.' : 'one I already had. If it looks like a copy of the live site, ask me before the mirror is made.'}`,
    ].join('\n'),
    record.notes.trim(),
  ].filter(Boolean).join('\n\n');
};

const firstMessage = (record: Build) => fromFigma(record.route) ? figmaMessage(record) : sourceOf(record.route) === 'url' ? liveMessage(record) : [
  `/html-to-block-theme:html-to-block-theme Build a WordPress block theme from the HTML design in "${record.designDir}" on my Studio site "${record.siteName}", which is at "${record.sitePath}".`,
  record.notes.trim(),
].filter(Boolean).join('\n\n');

async function startBuild(request: BuildRequest): Promise<void> {
  await exclusively(async () => {
    const { route, figma } = request;
    const design = sourceOf(route) === 'url' ? await inspectAddress(request.designDir) : inspectDesign(request.designDir);
    if (!design.ok) throw new Error(design.error);
    const live = request.live && { ...request.live, newSite: 'create' in request.site };
    const { dir: designDir, name } = design.design;
    const shared = { id: randomUUID(), route, designDir, figma, live, auto: request.auto, notes: request.notes, kosh: await hasKosh(), startedAt: new Date().toISOString() };
    if ('output' in request.site) {
      const sitePath = request.site.output;
      mkdirSync(sitePath, { recursive: true });
      const record: Build = { ...shared, sitePath, siteName: name, siteUrl: '' };
      await launch(record, [firstMessage(record), '--session-id', record.id]);
      return;
    }
    const problem = await problemWith(request.answers);
    if (problem) throw new Error(problem);
    const asked = await questions();
    remember({ answers: Object.fromEntries(asked.filter(({ key, value }) => request.answers[key] && request.answers[key] !== value).map(({ key }) => [key, request.answers[key]])) });
    const site = 'create' in request.site ? await createSite(request.site.create) : await findSite(request.site.path);
    await startSite(site);
    const record: Build = { ...shared, sitePath: site.path, siteName: site.name, siteUrl: site.url, answers: request.answers };
    await launch(record, [firstMessage(record), '--session-id', record.id]);
  });
}

async function resumeBuild(id: string): Promise<void> {
  await exclusively(async () => {
    const record = remembered().builds.find((item) => item.id === id);
    if (!record) throw new Error('That build is no longer listed.');
    let siteUrl = '';
    if (makesTheme(record.route)) {
      const site = await findSite(record.sitePath);
      await startSite(site);
      siteUrl = site.url;
    }
    const config = (await shellEnv()).CLAUDE_CONFIG_DIR ?? join(homedir(), '.claude');
    if (globSync(join(config, 'projects', '*', `${id}.jsonl`)).length) {
      const finished = readProgress(record).phase === 'done';
      await launch({ ...record, siteUrl }, [...(finished ? [] : [makesTheme(record.route) ? 'Carry on with the block theme build from where it stopped.' : 'Carry on with the conversion from where it stopped.']), '--resume', id]);
    } else {
      // Stopped before its first answer: Claude Code kept no conversation. The plugin picks the work up from its own files.
      const again = { ...record, id: randomUUID(), siteUrl };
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
  async pickDesign(route) {
    const picked = await dialog.showOpenDialog(window!, fromFigma(route)
      ? { properties: ['openFile', 'openDirectory'], filters: [{ name: 'Figma files', extensions: ['fig'] }], message: 'Choose a .fig file, or the folder one was unzipped into' }
      : { properties: ['openDirectory'], buttonLabel: 'Use this folder', message: 'Choose the folder that holds the HTML pages' });
    return picked.canceled ? null : inspectDesign(picked.filePaths[0]);
  },
  async pickFolder(message) {
    const picked = await dialog.showOpenDialog(window!, { properties: ['openDirectory', 'createDirectory'], buttonLabel: 'Use this folder', message });
    return picked.canceled ? null : picked.filePaths[0];
  },
  async output(design, parent) { return outputFor(design, parent); },
  async inspectDesign(path) { return inspectDesign(path); },
  inspectAddress,
  sites: listSites,
  async questions() {
    const { answers } = remembered();
    return (await questions()).map((question) => ({ ...question, value: answers[question.key] ?? question.value }));
  },
  async recent() {
    return remembered().builds.map((item): RecentBuild => ({ ...item, phase: readProgress(item).phase, exists: existsSync(item.sitePath) }));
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
    if (what === 'pages') await shell.openPath(pagesOf(build.record)[0] ?? '');
    if (!siteUrl) { if (what === 'folder') await shell.openPath(sitePath); return; }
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
    // The window's buttons sit in the middle of the window's 52-pixel toolbar, and what shows before the page has drawn is its background.
    width: 1240, height: 880, minWidth: 860, minHeight: 600, show: false, titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 20, y: 19 },
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#1e1e1e' : '#f5f5f7',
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
