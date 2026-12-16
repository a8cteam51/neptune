// The whole app, hidden, against stand-ins for the claude and studio commands: no real site, session or plugin is touched.
//   npm run check            (pictures go to .userdata/check/)
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { launch, sleep } from './driver.mjs';

const dir = realpathSync(mkdtempSync(join(tmpdir(), 'neptune-')));
const at = (...parts) => join(dir, ...parts);
const pictures = join(import.meta.dirname, '../.userdata/check');
for (const folder of [at('bin'), at('sites'), at('state'), pictures]) mkdirSync(folder, { recursive: true });
const put = (file, text) => { mkdirSync(join(file, '..'), { recursive: true }); writeFileSync(file, text); };
const calls = () => (existsSync(at('state/calls')) ? readFileSync(at('state/calls'), 'utf8').trim().split('\n').map((line) => JSON.parse(line)) : []);

// --- Stand-ins. `state/` is their memory: an empty file there switches something on.
const common = `#!/usr/bin/env node
const fs = require('node:fs'), path = require('node:path');
const args = process.argv.slice(2), S = ${JSON.stringify(at('state'))};
const has = (name) => fs.existsSync(path.join(S, name));
const log = (extra) => fs.appendFileSync(path.join(S, 'calls'), JSON.stringify({ command: path.basename(process.argv[1]), args, ...extra }) + '\\n');
const value = (flag) => args[args.indexOf(flag) + 1];
`;
put(at('bin/claude'), `${common}
const line = args.join(' ');
if (line === '--version') console.log((has('old-claude') ? '2.0.1' : '2.1.400') + ' (Claude Code)');
else if (line === 'auth status') console.log(JSON.stringify({ loggedIn: !has('signed-out'), authMethod: has('api-key') ? 'api_key' : 'claude.ai', subscriptionType: 'max' }));
else if (line === 'plugin list --json') console.log(JSON.stringify(['html-to-block-theme', 'fig-to-html', 'kosh'].filter(has).map((name) => ({ id: name + (name === 'kosh' ? '@kosh' : '@a8cteam51-claude-code-plugins'), version: name === 'html-to-block-theme' && has('old-plugin') ? '0.29.0' : '99.0.0', enabled: true, installPath: ${JSON.stringify(at('plugin'))} }))));
else if (line.startsWith('plugin configure')) console.log(JSON.stringify({ inputs: { github_org: '', blocks_repo: '', forms_plugin: has('own-forms') ? 'wpforms-lite' : '' } }));
else if (line.startsWith('plugin install')) { log(); console.log('Installing', args[2]); fs.writeFileSync(path.join(S, args[2]), ''); }
else if (line.startsWith('mcp get')) process.exit(0);
else session();
function session() {
  log({ cwd: process.cwd(), lang: process.env.LANG, nested: Object.keys(process.env).filter((name) => /^CLAUDE(CODE|_CODE_SESSION|_PID)/.test(name)) });
  const run = path.join(process.cwd(), '.h2bt');
  const say = (state, id) => process.stdout.write('\\x1b]7501;state=' + state + (id ? ':id=' + id : '') + ':app=claude\\x1b\\\\');
  const phase = (name, rows = []) => {
    fs.mkdirSync(run, { recursive: true });
    fs.writeFileSync(path.join(run, 'run.json'), JSON.stringify({ phase: name, design_dir: '', builder: name === 'build' ? { name: 'build-home' } : null, kosh: { installed: true, status: 'testing' } }));
    if (rows.length) fs.writeFileSync(path.join(run, 'blueprint.md'), '# Plan\\n\\n| Slug | Hex |\\n|---|---|\\n| ink | #000 |\\n\\n| # | Name | Becomes | Status |\\n|---|---|---|---|\\n' + rows.map(([n, s], i) => '| ' + (i + 1) + ' | \`' + n + '\` | a \\\\| b | ' + s + ' |').join('\\n') + '\\n');
  };
  process.stdin.setRawMode(true);
  let heard = '', step = 0;
  process.stdout.write('\\x1b]7501;?\\x1b\\\\');
  console.log('Do you trust this folder?\\r');
  process.stdin.on('data', (data) => {
    heard += data;
    if (heard.includes(']7501;?:states=') && step === 0) { step = 1; heard = ''; if (args.includes('--resume')) { say('working'); console.log('Resumed\\r'); } else say('blocked', 'trust'); }
    else if (data.includes('y')) { say('clear', 'trust'); say('working'); console.log('Héllo, building\\r'); phase('build', [['chrome', 'checked'], ['home', 'pending'], ['about', 'pending']]); }
    else if (data.includes('q')) { say('blocked'); }
    else if (data.includes('!')) { say('error'); }
    else if (data.includes('%')) { say('idle'); }
    else if (data.includes('+')) { say('working'); }
    else if (data.includes('d')) { phase('done', [['chrome', 'checked'], ['home', 'checked'], ['about', 'checked']]); fs.writeFileSync(path.join(run, 'report.md'), '# Report'); say('done'); }
  });
}
`);
put(at('bin/studio'), `${common}
const file = path.join(S, 'sites.json');
const sites = has('sites.json') ? JSON.parse(fs.readFileSync(file, 'utf8')) : [];
if (args[0] === '--version') console.log('2.7.0');
else if (args[1] === 'list') { console.log('Deprecated: a notice PHP prints first'); console.log(JSON.stringify(sites, null, 2)); }
else {
  log();
  if (has('studio-fails')) { console.error('Port 8881 is in use.'); process.exit(1); }
  if (args[1] === 'create') { fs.mkdirSync(path.join(value('--path'), 'wp-includes'), { recursive: true }); fs.writeFileSync(path.join(value('--path'), 'wp-includes/version.php'), "<?php $wp_version = '7.2';"); sites.push({ name: value('--name'), path: value('--path'), url: 'http://localhost:8999', running: true }); }
  if (args[1] === 'start') sites.find((site) => site.path === value('--path')).running = true;
  fs.writeFileSync(file, JSON.stringify(sites));
}
`);
put(at('bin/git'), `${common}
if (args[0] === '--version') console.log('git version 2.55.0');
else { log({ prompt: process.env.GIT_TERMINAL_PROMPT }); process.exit(args.join(' ').includes('jane-doe/blocks') ? 0 : 128); }
`);
for (const name of ['claude', 'studio', 'git']) chmodSync(at('bin', name), 0o755);
put(at('plugin/.claude-plugin/plugin.json'), JSON.stringify({ userConfig: {
  github_org: { type: 'string', title: 'Organisation', default: 'a8cteam51' }, blocks_repo: { type: 'string', title: 'Blocks repository', default: 'a8cteam51/blocks' },
  forms_plugin: { type: 'string', title: 'Forms plugin', default: 'jetpack' }, later: { type: 'string', title: 'A later setting', description: 'In its own words.', default: 'as usual' },
  browser: { type: 'string', title: 'Browser skill (leave empty)', default: '' },
} }));
put(at('plugin/skills/html-to-block-theme/SKILL.md'), 'Blocks ${user_config.blocks_repo}, forms ${user_config.forms_plugin}, later ${user_config.later}, browser [${user_config.browser}].');
put(at('plugin/agents/blueprint-analyzer.md'), '---\nname: blueprint-analyzer\nmodel: model-from-plugin\neffort: medium\n---\nmodel: not-this\n');
put(at('plugin/agents/section-builder.md'), '---\nname: section-builder\nmodel: other\neffort: high\n---\n');

// --- Designs
put(at('designs/Northwind Bakery/index.html'), '<h1>Home</h1>');
put(at('designs/Northwind Bakery/about.html'), '<h1>About</h1>');
put(at('designs/Northwind Bakery/css/site.css'), '');
put(at('designs/Northwind Bakery/node_modules/x/demo.html'), '');
put(at('designs/packaged/design/handoff/views.md'), '');
put(at('designs/packaged/design/handoff/source/index.html'), '');
put(at('designs/two/a/index.html'), ''); put(at('designs/two/b/index.html'), '');
put(at('designs/nested/export/index.html'), ''); put(at('designs/nested/export/blog/post.html'), '');
put(at('designs/none/readme.txt'), ''); put(at('designs/Juniper.fig'), ''); put(at('designs/unzipped/canvas.fig'), '');
// A site on an older WordPress, stopped.
put(at('sites/old/wp-includes/version.php'), "<?php $wp_version = '7.1.3';");
put(at('sites/stopped/wp-includes/version.php'), "<?php $wp_version = '7.2.1';");
writeFileSync(at('state/sites.json'), JSON.stringify([{ name: 'Old One', path: at('sites/old'), url: 'http://localhost:8001', running: true }, { name: 'Stopped One', path: at('sites/stopped'), url: 'http://localhost:8002', running: false }]));
writeFileSync(at('state/signed-out'), '');

// The site the stand-in Studio makes: it signs in as Studio does, and frames a page from another origin as the harness does.
const visits = [];
const site8999 = createServer((request, response) => {
  visits.push(request.url);
  const { pathname } = new URL(request.url, 'http://localhost:8999');
  if (pathname === '/away') return response.writeHead(302, { location: 'http://example.com/' }).end();
  if (pathname === '/studio-auto-login') return response.writeHead(302, { 'set-cookie': 'signed=in; path=/; HttpOnly', location: '/wp-admin/' }).end();
  const pages = {
    '/wp-admin/': /signed=in/.test(request.headers.cookie ?? '') ? '<title>Dashboard</title><h1>Signed in</h1>' : '<title>Log In</title>',
    '/_h2bt/viewport.html': '<title>h2bt viewport</title><body style="margin:0;font:40px sans-serif;background:#dfe8f5"><p>The design</p><iframe name="other" src="http://127.0.0.1:8999/menu/"></iframe>',
    '/menu/': `<title>Menu</title><meta name="viewport" content="width=device-width"><button id="open" style="position:absolute;left:20px;top:20px;width:80px;height:40px" onclick="this.textContent=matchMedia('(hover: none)').matches?'touched':'clicked';console.log('opened')">Menu</button><script>window.onbeforeunload=()=>'stay'</script>`,
  };
  response.writeHead(pages[pathname] ? 200 : 404, { 'content-type': 'text/html' }).end(pages[pathname] ?? '<title>Not found</title>');
}).listen(8999);
/** Calls the browser's tools as Claude does: from the file its command names. */
const browserOf = (args) => {
  const file = args[args.indexOf('--mcp-config') + 1];
  const { url, headers } = JSON.parse(readFileSync(file, 'utf8')).mcpServers.neptune;
  const ask = async (method, params, sent = headers) => fetch(url, { method: 'POST', headers: { ...sent, 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
  const use = async (name, given = {}) => { const { result } = await (await ask('tools/call', { name, arguments: given })).json(); return { error: !!result.isError, text: result.content.findLast((part) => part.type === 'text')?.text ?? '', image: result.content.find((part) => part.type === 'image')?.data }; };
  return { file, url, ask, use };
};

// The live site, under a name that is not this Mac's. Only http answers, and its first page sends you to www.
const LIVE = { port: 8998, host: 'www.northwind.test' };
const asked = [];
const liveSite = createServer((request, response) => {
  asked.push(`${request.method} ${request.headers.host}${request.url}`);
  if (request.headers.host !== LIVE.host) return response.writeHead(301, { location: `http://${LIVE.host}${request.url}` }).end();
  if (request.url === '/private') return response.writeHead(403, { 'content-type': 'text/html' }).end('No');
  if (request.url === '/broken') return response.writeHead(500, { 'content-type': 'text/html' }).end('No');
  if (request.url === '/menu.pdf') return response.writeHead(200, { 'content-type': 'application/pdf' }).end('%PDF');
  response.writeHead(200, { 'content-type': 'text/html' }).end('<title>Northwind, live</title><h1>Northwind</h1>');
}).on('upgrade', (request, socket) => { asked.push(`SOCKET ${request.url}`); socket.destroy(); }).listen(LIVE.port);
site8999.on('upgrade', (request, socket) => { visits.push(`SOCKET ${request.url}`); socket.destroy(); });

let passed = 0, failed = 0;
const check = (name, ok, got) => { if (ok) passed++; else failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || got === undefined ? '' : `\n      ${JSON.stringify(got)}`}`); };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const start = () => launch({ port: 9377, args: [join(import.meta.dirname, '..'), `--host-resolver-rules=MAP *.northwind.test 127.0.0.1:${LIVE.port}, MAP northwind.test 127.0.0.1:${LIVE.port}, MAP missing.test ~NOTFOUND`], env: { NEPTUNE_DATA: at('data'), NEPTUNE_PATH: at('bin'), NEPTUNE_SITES: at('sites'), CLAUDECODE: '1', CLAUDE_CODE_SESSION_ID: 'outer' } });
const text = 'return document.body.innerText';

let app = await start();
try {
  // Set-up
  await app.until('the checks', `return document.querySelector('.setup .check')`);
  let said = await app.js(text);
  check('signed out and no plugin are each listed, what is fine is not, and what only Figma needs is not asked for', /2 things to set up first/.test(said) && /not signed in/.test(said) && /Not installed in Claude Code/.test(said) && !/Git\n|Chrome|fig-to-html/.test(said), said);
  check('the command each button runs is on screen before it is pressed', said.includes('claude auth login') && said.includes('claude plugin install html-to-block-theme --marketplace a8cteam51/claude-code-plugins'), said);
  await app.picture(join(pictures, '1-setup.png'));
  await app.picture(join(pictures, '1-setup-dark.png'), { dark: true });
  await app.press('Install');
  await app.until('the plugin fix', `return /Done/.test(document.querySelector('.fix')?.innerText ?? '')`);
  await app.picture(join(pictures, '1-installing.png'));
  await app.picture(join(pictures, '1-installing-dark.png'), { dark: true });
  check('Install runs the plugin install command', same(calls()[0]?.args, ['plugin', 'install', 'html-to-block-theme', '--marketplace', 'a8cteam51/claude-code-plugins']), calls());
  await app.until('the list to follow', `return /1 thing /.test(document.body.innerText)`);
  check('and the list updates by itself', true);
  await app.press('Close');
  rmSync(at('state/signed-out'));
  await app.press('Check again');
  await app.until('ready', `return /This Mac is ready/.test(document.body.innerText)`);
  writeFileSync(at('state/old-plugin'), '');
  const old = (await app.js('return await app.checks()')).find((item) => item.id === 'plugin');
  check("a plugin from before it could take the app's browser is refused, with the update", old.state === 'missing' && /0.29.0 is too old/.test(old.detail) && /plugin update/.test(old.fix.command), old);
  rmSync(at('state/old-plugin'));

  // Folders
  const inspect = (path) => app.js(`return await app.inspectDesign(${JSON.stringify(at('designs', path))})`);
  const bakery = await inspect('Northwind Bakery');
  check('a folder of pages: index first, node_modules left out', same(bakery.design?.pages, ['index.html', 'about.html']) && bakery.design.stylesheets === 1, bakery);
  const packaged = await inspect('packaged');
  check('a handoff package is found below the folder, and named after the project', packaged.design?.isPackage && packaged.design.dir === at('designs/packaged/design/handoff/source') && packaged.design.name === 'packaged', packaged);
  const nested = await inspect('nested');
  check('pages one folder down are found', nested.design?.dir === at('designs/nested/export') && nested.design.pages.length === 2, nested);
  check('two separate designs are not guessed between', /separate folders: a, b/.test((await inspect('two')).error ?? ''), await inspect('two'));
  check('a folder with no HTML, and a file of another kind, are refused', /no HTML/.test((await inspect('none')).error) && /not a Figma file or a folder of HTML/.test((await inspect('none/readme.txt')).error));
  const fig = [(await inspect('Juniper.fig')).design, (await inspect('unzipped')).design];
  check('a .fig is taken, and the folder one was unzipped into', fig[0]?.kind === 'figma' && fig[0].name === 'Juniper' && fig[1]?.kind === 'figma' && bakery.design.kind === 'html', fig);
  check('one page dropped means its folder', (await inspect('Northwind Bakery/about.html')).design?.pages.length === 2);

  // A real drop: the browser is handed a file from disk, as Finder would.
  const dropOn = async (path, where = '.drop') => {
    const box = await app.js(`const r = document.querySelector(${JSON.stringify(where)}).getBoundingClientRect(); return { x: r.x + 50, y: r.y + 20 };`);
    for (const type of ['dragEnter', 'dragOver', 'drop']) await app.send('Input.dispatchDragEvent', { type, ...box, data: { items: [], files: [path], dragOperationsMask: 1 } });
  };
  await app.picture(join(pictures, '2-start.png'));
  await app.picture(join(pictures, '2-start-small.png'), { width: 860, height: 600 });
  const covered = (types) => app.js(`const data = new DataTransfer(); ${types} document.querySelector('.start').dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: data })); await new Promise((done) => setTimeout(done, 100)); const is = !!document.querySelector('.drop-cover'); document.querySelector('.start').dispatchEvent(new DragEvent('dragleave', { bubbles: true })); return is;`);
  check('only a dragged file is offered a place to drop, not dragged text', !(await covered(`data.setData('text/plain', 'words');`)) && await covered(`data.items.add(new File([], 'a.fig'));`));
  await dropOn(at('designs/Northwind Bakery'));
  await app.until('the dropped folder', `return /2 pages, 1 stylesheet, 0 images/.test(document.body.innerText)`);
  check('a folder dropped on the window is taken', true);
  check('the new site is named after it', await app.js(`return document.querySelector('#name').value`) === 'Northwind Bakery');
  await app.picture(join(pictures, '3-chosen.png'));
  await app.picture(join(pictures, '3-chosen-dark.png'), { dark: true });
  await app.picture(join(pictures, '3-chosen-small.png'), { width: 860, height: 600 });
  // What runs off the side of the window, if anything.
  const sideways = `return [...document.querySelectorAll('body *')].filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.right > innerWidth + 0.5; }).map((el) => el.className || el.tagName)`;
  let off = await app.js(sideways);
  check('at 860 by 600, nothing on the start screen runs off the side', off.length === 0 && await app.js(`return document.querySelector('.scroll').scrollWidth <= document.querySelector('.scroll').clientWidth`), off);
  check('and Start stays in sight whatever the form scrolls to', await app.js(`const r = document.querySelector('form .primary').getBoundingClientRect(); return r.bottom <= innerHeight && r.top > 0`));

  const choose = (selector, value) => app.js(`const el = document.querySelector(${JSON.stringify(selector)}); const proto = el.tagName === 'SELECT' ? HTMLSelectElement : el.tagName === 'TEXTAREA' ? HTMLTextAreaElement : HTMLInputElement; Object.getOwnPropertyDescriptor(proto.prototype, 'value').set.call(el, ${JSON.stringify(value)}); el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));`);
  await choose('#site', at('sites/old'));
  await sleep(100);
  check('a site on WordPress 7.1 cannot be built on', await app.js(`return /runs WordPress 7.1.3/.test(document.body.innerText) && document.querySelector('form .primary').disabled`));
  await choose('#site', 'new');

  // The plugin's decisions
  const labels = await app.js(`return [...document.querySelectorAll('.question label')].map((label) => label.innerText)`);
  check('the settings this skill reads are asked, a new one in its own words, and the Figma and browser ones are not', same(labels, ['When the design needs a block WordPress lacks', 'Forms', 'A later setting']), labels);
  await choose('#q-forms_plugin', 'other');
  await app.until('the empty answer', `return document.querySelector('#q-forms_plugin-other')`);
  check('an answer left empty holds the start back', await app.js(`return document.querySelector('form .primary').disabled`));
  await choose('#q-forms_plugin-other', 'gravityforms');
  await choose('#q-blocks_repo', 'other');
  await app.until('the repository field', `return document.querySelector('#q-blocks_repo-other')`);
  await choose('#q-blocks_repo-other', 'jane-doe/missing');
  await app.press('Start the build');
  await app.until('the refusal', `return /jane-doe\\/missing could not be read on GitHub/.test(document.querySelector('.error')?.innerText ?? '')`);
  check('a blocks repository that cannot be read is refused before a site is made, and git asks nobody', !calls().some((call) => call.command === 'studio') && calls().at(-1).prompt === '0', calls());
  await choose('#q-blocks_repo-other', 'jane-doe/blocks');
  await app.picture(join(pictures, '3-questions.png'), { height: 1000 });

  // A start that fails
  writeFileSync(at('state/studio-fails'), '');
  await app.press('Start the build');
  await app.until('the failure', `return /Studio could not make the site. Port 8881 is in use./.test(document.querySelector('.error')?.innerText ?? '')`);
  await app.js(`document.querySelector('.error').scrollIntoView({ block: 'end' })`);
  await app.picture(join(pictures, '3-error.png'));
  check("a site Studio cannot make is reported in Studio's words, and Start comes back", await app.js(`return !document.querySelector('form .primary').disabled`));
  rmSync(at('state/studio-fails'));

  // The build
  await choose('#notes', 'The "Order" button goes\nto the shop; $HOME stays as it is.');
  await app.press('Start the build');
  await app.until('the trust question', `return /Claude needs your answer/.test(document.body.innerText)`);
  check('the question Claude asks first shows as needing an answer', true);
  const session = calls().at(-1);
  const site = at('sites/northwind-bakery');
  const flag = (name) => session.args[session.args.indexOf(name) + 1];
  check('Claude starts in the new site, on the model and effort the plugin names, with auto mode and without Chrome', session.cwd === site && flag('--model') === 'model-from-plugin' && flag('--effort') === 'high' && session.args.includes('--no-chrome') && !session.args.includes('--chrome') && flag('--permission-mode') === 'auto', session);
  check('it may read the design folder, and is given no other folder to work in', same(JSON.parse(flag('--settings')).permissions, { allow: [`Read(/${at('designs/Northwind Bakery')}/**)`, 'mcp__neptune', 'Skill(neptune:browser)'] }) && !session.args.includes('--add-dir'), session.args);
  const given = JSON.parse(flag('--settings')).pluginConfigs;
  check('the answers are given to the plugin for this session', same(given, { 'html-to-block-theme@a8cteam51-claude-code-plugins': { options: { blocks_repo: 'jane-doe/blocks', forms_plugin: 'gravityforms', later: 'as usual', browser: 'neptune:browser' } } }), given);
  check('its first message runs the skill, with the design, the site and the notes as typed', session.args[0].startsWith('/html-to-block-theme:html-to-block-theme ') && session.args[0].includes(at('designs/Northwind Bakery')) && session.args[0].includes(site) && session.args[0].endsWith('\n\nThe "Order" button goes\nto the shop; $HOME stays as it is.'), session.args[0]);
  check('nothing of a Claude session around the app reaches it', same(session.nested, []) && /UTF-8/i.test(session.lang), session);

  // Claude's browser
  const chrome = browserOf(session.args);
  const skill = join(flag('--plugin-dir'), 'skills/browser/SKILL.md');
  check('the skill the setting names is in the plugin the app loads', existsSync(skill) && /^name: browser$/m.test(readFileSync(skill, 'utf8')) && JSON.parse(readFileSync(join(flag('--plugin-dir'), '.claude-plugin/plugin.json'), 'utf8')).name === 'neptune');
  check('only this person can read the way in, and nobody gets in without it', (statSync(chrome.file).mode & 0o777) === 0o600 && (await chrome.ask('tools/list', {}, {})).status === 401 && !session.args.join(' ').includes(chrome.url));
  const { result: hello } = await (await chrome.ask('initialize', { protocolVersion: '2025-06-18' })).json();
  const { result: { tools } } = await (await chrome.ask('tools/list')).json();
  const named = [...readFileSync(skill, 'utf8').matchAll(/mcp__neptune__(\w+)/g)].map((match) => match[1]);
  check('the skill names each tool there is, and no other', hello.protocolVersion === '2025-06-18' && same([...new Set(named)].sort(), tools.map((tool) => tool.name).sort()), [named, tools.map((tool) => tool.name)]);
  let seen = await chrome.use('status');
  check('it is signed in to the site before Claude starts', visits[0]?.startsWith('/studio-auto-login') && /Title: Dashboard/.test(seen.text) && /1600×1000/.test(seen.text), [visits, seen.text]);
  const outside = await Promise.all(['https://example.com/', 'file:///etc/hosts', 'localhost.example.com'].map((url) => chrome.use('navigate', { url })));
  check('it opens nothing but pages on this Mac', outside.every((item) => item.error && /only pages served on this Mac/.test(item.text)), outside);
  seen = await chrome.use('navigate', { url: 'localhost:8999/_h2bt/viewport.html?a=about.html&b=http://localhost:8999/about/&w=390' });
  check('a page loads, with its status', /HTTP status: 200/.test(seen.text), seen);
  seen = [await chrome.use('navigate', { url: 'http://localhost:8999/away' }), await chrome.use('evaluate', { expression: 'location.href = "http://example.com/script"; await new Promise((done) => setTimeout(done, 500)); location.host' }), (await chrome.use('console')).text];
  check('nor does a redirect or a script take it elsewhere', seen[0].error && /leads to http:\/\/example.com/.test(seen[0].text) && seen[1].text === 'localhost:8999' && (seen[2].match(/navigation refused/g) ?? []).length === 2, seen);
  seen = await chrome.use('evaluate', { expression: 'await Promise.resolve(document.title + " " + document.visibilityState + " " + document.hasFocus() + " " + matchMedia("(prefers-color-scheme: light)").matches)' });
  check('a script can wait, and the page is visible, focused and light', seen.text === 'h2bt viewport visible true true', seen);
  check('a script can run in a frame from another origin', (await chrome.use('evaluate', { expression: 'document.title', frame: 'other' })).text === 'Menu');
  seen = await chrome.use('screenshot', { file: join(site, 'shot.png') });
  check('a screenshot comes back, and can be saved in the site', /^1600×1000 px/.test(seen.text) && seen.image?.length > 1000 && existsSync(join(site, 'shot.png')), seen.text);
  symlinkSync(at('outside.png'), join(site, 'link.png'));
  seen = [await chrome.use('screenshot', { file: join(site, 'link.png') }), await chrome.use('screenshot', { file: at('outside.png') }), await chrome.use('screenshot', { file: join(site, '../outside.png') }), await chrome.use('screenshot', { file: join(site, 'run.php') })];
  check('but nowhere else, and as nothing else', seen.every((item) => item.error) && !existsSync(at('outside.png')) && !existsSync(at('sites/outside.png')) && !existsSync(join(site, 'run.php')), seen);
  await chrome.use('emulate', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true, touch: true });
  await chrome.use('navigate', { url: 'http://localhost:8999/menu/' });
  await chrome.use('pointer', { action: 'tap', x: 40, y: 40 });
  seen = await chrome.use('evaluate', { expression: 'innerWidth + " " + document.querySelector("#open").textContent' });
  check('a phone is a phone: its width, and a real tap', seen.text === '390 touched', seen);
  seen = await chrome.use('key', { key: 'Tab' });
  check('a key press moves focus, ring and all', /button#open|focus-visible/.test(seen.text), seen);
  check('what the page logs can be read', /\[log\] opened/.test((await chrome.use('console')).text));
  seen = await chrome.use('pointer', { action: 'jump', x: '1', y: 2 });
  check('a wrong input is refused, in words', seen.error && /must be/.test(seen.text), seen);
  await chrome.use('emulate');
  seen = await chrome.use('navigate', { url: 'http://localhost:8999/_h2bt/viewport.html?a=about.html&b=http://localhost:8999/about/&w=390' });
  check('a page that asks to stay is left all the same', /Title: h2bt viewport/.test(seen.text), seen);
  await app.until('the picture', `return /Design beside the site: about.html, 390 pixels wide/.test(document.querySelector('.browser')?.innerText ?? '') && document.querySelector('.browser img').naturalWidth === 1200`);
  check('the window shows a picture of it, and says what it is', true);
  await app.press('Enlarge');
  await app.until('the larger picture', `return document.querySelector('.sheet.picture[open] img')?.naturalWidth === 1200 && /every 5 seconds/.test(document.querySelector('.sheet.picture').innerText)`);
  await app.picture(join(pictures, '4-picture-larger.png'));
  await app.press('Done');
  check('the picture can be seen larger, and put back', await app.js(`return !document.querySelector('.sheet.picture[open]')`));

  const type = async (key) => { await app.js(`document.querySelector('.xterm-helper-textarea').focus()`); await app.send('Input.insertText', { text: key }); };
  await app.picture(join(pictures, '4-needs-answer.png'));
  await app.picture(join(pictures, '4-needs-answer-dark.png'), { dark: true });
  await app.picture(join(pictures, '4-needs-answer-small.png'), { width: 860, height: 600 });
  await sleep(300);
  const cols = await app.js(`return Number(document.querySelector('.console .term').dataset.cols)`);
  off = await app.js(sideways);
  check('at 860 by 600, the terminal has 80 columns or more beside the picture, and nothing runs off the side', cols >= 80 && off.length === 0, { cols, off });
  const cut = await app.js(`const box = document.querySelector('.console .term').getBoundingClientRect(), rows = document.querySelector('.console .xterm-screen').getBoundingClientRect(); return { width: innerWidth, left: rows.left - box.left, right: rows.right - box.right, bottom: rows.bottom - box.bottom }`);
  check('no line of the terminal is cut off, and its text starts where its heading does', cut.width === 860 && cut.left === 14 && cut.right <= 0 && cut.bottom <= 0, cut);
  check('the terminal itself says it is waiting for an answer, and the window is named for it', await app.js(`return /waiting for your answer/.test(document.querySelector('.console.needs-you > header').innerText) && document.title === 'Northwind Bakery: Claude needs your answer'`));
  await app.press('Answer in the terminal');
  check('one button puts the keyboard in the terminal', await app.js(`return !!document.activeElement?.closest('.console .term')`));
  await type('y');
  await app.until('the build', `return /Building/.test(document.querySelector('h1').innerText) && document.querySelectorAll('.pages li').length === 3`);
  const pages = await app.js(`return [...document.querySelectorAll('.pages li')].map((li) => li.innerText.replace(/\\s+/g, ' ').trim())`);
  check('typing reaches Claude, and the pages come from the blueprint', same(pages, ['Header and footer done', 'home building', 'about']), pages);
  check('accents survive the terminal', (await app.js(`return await app.terminalAttach('build')`)).includes('Héllo'));
  await app.picture(join(pictures, '5-building.png'));
  await app.picture(join(pictures, '5-building-dark.png'), { dark: true });
  await app.picture(join(pictures, '5-building-small.png'), { width: 860, height: 600 });
  await app.picture(join(pictures, '5-building-wide.png'), { width: 1600, height: 1000 });
  check('with room, the picture sits beside the terminal', await app.js(`const [a, b] = ['.browser', '.console'].map((s) => document.querySelector(s).getBoundingClientRect()); return a.left >= b.right - 1 && a.top === b.top`));
  // The divider, with a real mouse: beside each other first, then one above the other.
  const split = async () => {
    // A hidden window draws when it likes, and the terminal is fitted as it draws. A screenshot makes it draw.
    await app.send('Page.captureScreenshot', { format: 'png' }); await sleep(100);
    return app.js(`const at = (s) => document.querySelector(s).getBoundingClientRect(); const [room, picture, line, term, rows] = ['.work', '.browser', '.divider', '.console .term', '.console .xterm-screen'].map(at); return { x: line.x + line.width / 2, y: line.y + line.height / 2, wide: Math.round(picture.width), high: Math.round(picture.height), room: room.width, tall: room.height, whole: rows.bottom <= term.bottom && rows.right <= term.right, cols: Number(document.querySelector('.console .term').dataset.cols), said: Number(document.querySelector('.divider').getAttribute('aria-valuenow')), inTerminal: !!document.activeElement.closest('.term') }`);
  };
  const drag = async (by) => {
    const { x, y } = await split();
    const mouse = (type, part) => app.send('Input.dispatchMouseEvent', { type, x: x + (by.x ?? 0) * part, y: y + (by.y ?? 0) * part, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 });
    await mouse('mousePressed', 0); await mouse('mouseMoved', .5); await mouse('mouseMoved', 1); await mouse('mouseReleased', 1); await sleep(250);
    return split();
  };
  await app.js(`document.querySelector('.console .xterm-helper-textarea').focus()`);
  const before = await split();
  const wider = await drag({ x: -200 });
  check('dragging the line beside the terminal makes the picture wider and the terminal narrower', Math.abs(wider.wide - before.wide - 200) <= 2 && wider.cols < before.cols && wider.whole, { before, wider });
  check('the keyboard stays in the terminal meanwhile', before.inTerminal && wider.inTerminal, wider);
  const most = await drag({ x: -2000 });
  check('the terminal cannot be dragged away', Math.round(most.room - most.wide) === 380 && most.whole, most);
  await app.picture(join(pictures, '5-building-small-terminal.png'), { width: 1600, height: 1000 });
  await app.send('Emulation.setDeviceMetricsOverride', { width: 1240, height: 880, deviceScaleFactor: 0, mobile: false }); await sleep(300);
  const above = await split();
  check('above the terminal, the picture has half the room until the line is moved', Math.abs(above.high - above.tall / 2) <= 2, above);
  const taller = await drag({ y: 150 });
  check('a screen reader hears how the room is shared as drawn', [before, wider, most].every(({ said, wide, room }) => Math.abs(said - wide / room * 100) <= 1) && [above, taller].every(({ said, high, tall }) => Math.abs(said - high / tall * 100) <= 1), { before, wider, most, above, taller });
  check('there the line is dragged down', Math.abs(taller.high - above.high - 150) <= 2 && taller.whole, { above, taller });
  await app.picture(join(pictures, '5-building-taller.png'), { width: 1240, height: 880 });
  await app.js(`const line = document.querySelector('.divider'); line.focus(); for (const key of ['ArrowUp', 'ArrowLeft']) line.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })); document.querySelector('.console .xterm-helper-textarea').focus();`); await sleep(250);
  check('the arrow keys that point along it move it too', Math.abs((await split()).high - taller.high + 24) <= 2, await split());
  check('both places are remembered', await app.js(`return Number(localStorage.getItem('picture-above')) > 60 && Number(localStorage.getItem('picture-beside')) > 60`));
  await app.js(`document.querySelector('.divider').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`); await sleep(250);
  check('a double click puts it back', (await split()).high === above.high && await app.js(`return localStorage.getItem('picture-above') === null`), await split());
  await app.js(`localStorage.removeItem('picture-beside')`);
  const width = await app.js(`return document.querySelector('.console .term').dataset.cols`);
  await type('!');
  await app.until('an error', `return /Claude hit an error/.test(document.querySelector('h1').innerText)`);
  check('an error says so, with the terminal marked as where to read it and as wide as before', await app.js(`return /What it says is below/.test(document.querySelector('.console.error > header').innerText) && document.querySelector('.status.danger button.primary').innerText === 'Go to the terminal' && document.querySelector('.console .term').dataset.cols === ${JSON.stringify(width)} && document.querySelector('.console > header').offsetWidth === document.querySelector('.console').offsetWidth`));
  await app.picture(join(pictures, '5-error.png'));
  await app.picture(join(pictures, '5-error-dark.png'), { dark: true });
  await type('%');
  await app.until('a pause', `return /Claude has paused/.test(document.querySelector('h1').innerText)`);
  check('a pause says so, and nothing turns as if it were working', await app.js(`return !document.querySelector('.build .spinner')`));
  await app.picture(join(pictures, '5-paused.png'));
  await type('+');
  await app.until('work again', `return /Building/.test(document.querySelector('h1').innerText)`);
  await type('q');
  await app.until('a question', `return /needs your answer/.test(document.querySelector('h1').innerText)`);
  check('a question in the middle shows too', true);

  await app.press('Hide');
  check('the picture can be put away', await app.js(`return !document.querySelector('.browser img') && /Show/.test(document.querySelector('.browser').innerText)`));
  await app.js(`window.before = true`);
  await app.send('Page.reload');
  await app.until('the reload', `return !window.before && document.querySelector('.build')`);
  await app.until('the window again', `return document.querySelector('.xterm-rows')?.innerText.includes('building')`);
  await app.until('the picture again', `return document.querySelector('.browser img')`, 3000);
  check('a reloaded window finds the build, its terminal and the picture again', true);

  // Stop, then carry on. Claude Code keeps a conversation once there has been one.
  await app.press('Stop');
  await app.until('the question first', `return /carry on later/.test(document.body.innerText)`);
  await app.press('Stop the build');
  await app.until('the stop', `return /The build has stopped/.test(document.body.innerText)`);
  check('a page that was being built is not said to be building once the build has stopped', await app.js(`return /home not finished/.test(document.querySelector('.pages').innerText.replace(/\\s+/g, ' '))`));
  await app.picture(join(pictures, '6-stopped.png'));
  await app.picture(join(pictures, '6-stopped-dark.png'), { dark: true });
  await app.press('Back to start');
  await app.until('the list', `return /Recent runs/.test(document.body.innerText) && /Stopped while building the pages/.test(document.body.innerText)`);
  check('leaving a build closes its browser', await chrome.ask('ping').then(() => false, () => true));
  check('a stopped build is listed with how far it got', true);
  await app.press('Carry on');
  await app.until('a fresh start', `return /needs your answer/.test(document.body.innerText)`);
  check('with no conversation kept, it starts again on the same site', calls().at(-1).cwd === site && calls().at(-1).args.includes('--session-id') && !calls().at(-1).args.includes('--resume'), calls().at(-1));
  check('with the same answers', same(JSON.parse(calls().at(-1).args[calls().at(-1).args.indexOf('--settings') + 1]).pluginConfigs, given));
  await type('d');
  await app.until('the end', `return /The theme is finished/.test(document.body.innerText) && /Open report/.test(document.body.innerText)`);
  check('the end shows, with the report', true);
  await app.picture(join(pictures, '6-finished.png'));
  await app.picture(join(pictures, '6-finished-dark.png'), { dark: true });
  await app.close();

  // With a conversation kept, after a restart
  check('one entry per site', JSON.parse(readFileSync(at('data/app.json'), 'utf8')).builds.length === 1);
  app = await start();
  await app.until('the list', `return /Northwind Bakery/.test(document.querySelector('.recent')?.innerText ?? '')`);
  check('the build is still listed after a restart', await app.js(`return /Finished/.test(document.querySelector('.recent').innerText)`));
  writeFileSync(at('state/own-forms'), '');
  const next = Object.fromEntries((await app.js('return await app.questions()')).map(({ key, value }) => [key, value]));
  check('the next build starts from the last answers', same(next, { blocks_repo: 'jane-doe/blocks', forms_plugin: 'gravityforms', later: 'as usual' }), next);
  // From Figma
  const route = () => app.js(`return document.querySelector('.routes input:checked').value`);
  await dropOn(at('designs/Juniper.fig'));
  await app.until('the dropped file', `return /Juniper/.test(document.querySelector('.design')?.innerText ?? '')`);
  check('a .fig dropped on the HTML run turns it into a Figma one', await route() === 'fig-to-theme');
  await app.until('the checks', `return /things? to set up|This Mac is ready/.test(document.body.innerText)`);
  said = await app.js(text);
  check('which needs its own plugin as well', /1 thing to set up first/.test(said) && /fig-to-html plugin/.test(said) && await app.js(`return document.querySelector('form .primary').disabled`), said);
  await app.press('Install');
  await app.until('ready for Figma', `return /This Mac is ready/.test(document.body.innerText)`);
  check('Install installs that one', same(calls().at(-1).args.slice(0, 3), ['plugin', 'install', 'fig-to-html']), calls().at(-1));
  await app.press('Close');
  check('it asks what to convert, and the site and the decisions a theme needs', await app.js(`return !!document.querySelector('#frames') && !/PNG/.test(document.querySelector('form').innerText) && !!document.querySelector('#site') && document.querySelectorAll('.question').length === 3`));
  await app.picture(join(pictures, '7-figma-to-theme.png'), { height: 1150 });
  await app.js(`document.querySelector('.routes input[value=fig-to-html]').click()`);
  await app.until('the output', `return /Juniper HTML/.test(document.querySelector('form').innerText)`);
  check('for HTML alone it keeps the file and asks for no site', await app.js(`return !!document.querySelector('#frames') && !document.querySelector('#site') && !document.querySelector('.question')`));
  await app.js(`document.querySelector('.routes input[value=html-to-theme]').click()`);
  await app.until('the change', `return document.querySelector('.drop')`);
  check('the HTML run lets go of a Figma file', true);
  await app.js(`document.querySelector('.routes input[value=fig-to-html]').click()`);
  await dropOn(at('designs/Juniper.fig'), '.recent');
  await app.until('the output again', `return /Juniper HTML/.test(document.querySelector('form')?.innerText ?? '')`);
  check('a design dropped anywhere on the window is taken, not only on the well', true);
  await app.picture(join(pictures, '8-figma-to-html.png'));
  await choose('#frames', 'Homepage, both widths');
  const studioCalls = calls().filter((call) => call.command === 'studio').length;
  // Pages from an earlier run are in the folder already.
  const out = at('designs/Juniper HTML');
  for (const file of ['extract/home/node.json', 'handoff/source/old.html', 'handoff/views.md', 'handoff/annotations.md']) { put(join(out, file), ''); utimesSync(join(out, file), 1e9, 1e9); }
  utimesSync(join(out, 'extract'), 1e9, 1e9);
  const pass = (stage) => app.until(stage, `return document.querySelector('.stages .now')?.innerText === ${JSON.stringify(stage)}`);
  await app.press('Start converting');
  await app.until('the trust question', `return /Claude needs your answer/.test(document.body.innerText)`);
  const convert = calls().at(-1);
  const settings = (call) => JSON.parse(call.args[call.args.indexOf('--settings') + 1]);
  check('it works in the folder for the pages, with no site made and no theme settings', convert.cwd === out && calls().filter((call) => call.command === 'studio').length === studioCalls && !settings(convert).pluginConfigs && same(settings(convert).permissions.allow, ['mcp__neptune', 'Skill(neptune:browser)']), convert);
  check("its first message answers the plugin's questions", convert.args[0].startsWith('/fig-to-html:fig-to-html ') && [at('designs/Juniper.fig'), 'Homepage, both widths', `--out "${out}"`, 'an earlier run', 'PNG exports: none', 'neptune:browser'].every((part) => convert.args[0].includes(part)), convert.args[0]);
  check("an earlier run's pages are not this run's progress", await app.js(`return document.querySelectorAll('.stages .done, .stages .now').length === 0 && document.querySelectorAll('.stages > li').length === 3`));
  seen = [await browserOf(convert.args).use('status'), await browserOf(convert.args).use('screenshot', { file: join(out, 'shot.png') })];
  check('its browser opens with no site to sign in to, and saves pictures in that folder', /URL: about:blank/.test(seen[0].text) && !seen[1].error, seen.map((item) => item.text));
  await type('y');
  put(join(out, 'extract/about/node.json'), ''); await pass('Read the Figma file');
  put(join(out, 'handoff/source/home.html'), ''); await pass('Write the pages');
  put(join(out, 'handoff/views.md'), ''); await pass('Write the design notes');
  check('the stages follow the files', true);
  await app.picture(join(pictures, '9-converting.png'));
  put(join(out, 'handoff/annotations.md'), '');
  await type('d');
  await app.until('the end', `return /The pages are finished/.test(document.body.innerText)`);
  check('the end shows, with the pages to open and no site', await app.js(`return /Open pages/.test(document.body.innerText) && !/Open site|Open editor|Open report/.test(document.body.innerText)`));
  await app.press('Close'); await app.until('the question', `return /Close Claude/.test(document.body.innerText)`); await app.press('Close Claude');
  await app.press('Back to start');
  await app.until('the list', `return /Figma to HTML\\. Finished/.test(document.querySelector('.recent')?.innerText ?? '')`);
  check('it is listed as what it was', true);
  await app.js(`document.querySelector('.design button')?.click()`);
  await sleep(200);
  await app.picture(join(pictures, '11-recent.png'));
  await app.picture(join(pictures, '11-recent-dark.png'), { dark: true });
  rmSync(at('state/html-to-block-theme'));
  await app.press('This Mac is ready');
  await app.press('Check again');
  await app.until('the missing plugin', `return /1 thing to set up/.test(document.body.innerText)`);
  said = await app.js(`return document.querySelector('.mac-sheet').innerText`);
  check('This Mac lists everything the run needs, what is ready and what is optional too, with the command a button runs', ['Needed', 'claude plugin install html-to-block-theme', 'Optional', 'Kosh', 'Ready', 'Claude Code', 'Check again'].every((part) => said.includes(part)), said);
  await app.picture(join(pictures, '12-this-mac.png'));
  const open = await app.js(`return Object.fromEntries([...document.querySelectorAll('.recent li')].map((li) => [li.querySelector('strong').innerText, !li.querySelector('button:last-child').disabled]))`);
  check('a run can be opened when what it needs itself is there, whichever run is chosen', same(open, { Juniper: true, 'Northwind Bakery': false }), open);
  await app.press('Done');
  writeFileSync(at('state/html-to-block-theme'), '');
  await app.press('Check again');
  await app.until('ready again', `return /This Mac is ready/.test(document.body.innerText)`);

  // All the way to a theme, with Kosh, on a site that an earlier build finished.
  writeFileSync(at('state/kosh'), '');
  put(at('sites/old/.h2bt/run.json'), JSON.stringify({ phase: 'done', kosh: { installed: false } })); utimesSync(at('sites/old/.h2bt/run.json'), 1e9, 1e9);
  await app.js(`await app.startBuild({ route: 'fig-to-theme', designDir: ${JSON.stringify(at('designs/Juniper.fig'))}, site: { path: ${JSON.stringify(at('sites/old'))} }, figma: { frames: '' }, notes: 'The menu is sticky.', answers: {}, auto: true })`);
  await app.until('the build', `return document.querySelector('.build')`);
  await app.until('the question', `return /needs your answer/.test(document.querySelector('h1').innerText)`);
  const both = calls().at(-1);
  check("one session runs both, through the app's own skill", both.cwd === at('sites/old') && both.args[0].startsWith('/neptune:figma-to-theme ') && [`--out "${at('sites/old/design')}"`, 'hand-off page', 'The menu is sticky.'].every((part) => both.args[0].includes(part)) && existsSync(join(both.args[both.args.indexOf('--plugin-dir') + 1], 'skills/figma-to-theme/SKILL.md')), both.args[0]);
  check('with the theme settings, and no folder of the design to read, since the plugin reads the file by script', settings(both).pluginConfigs['html-to-block-theme@a8cteam51-claude-code-plugins'].options.browser === 'neptune:browser' && !settings(both).permissions.allow.some((rule) => rule.startsWith('Read(')), settings(both));
  check("an earlier build on the site is not taken for this one's", await app.js(`return document.querySelectorAll('.stages .done, .stages .now').length === 0 && !/finished/.test(document.body.innerText)`));
  const design = (file, words = '') => put(at('sites/old/design', file), words);
  design('handoff/source/home.html'); design('handoff/annotations.md'); await pass('Test the pages');
  design('kosh-findings.md', 'Status: done\n'); await sleep(3500);
  check('the pages being done is not the end', await app.js(`return document.querySelector('.stages .now')?.innerText === 'Test the pages'`));
  await type('y');
  await app.until('the theme', `return document.querySelectorAll('.stages > li.done').length === 6 && document.querySelector('.stages .now .stage').innerText === 'Build the pages'`);
  check('then come the stages of the theme', true);
  await app.picture(join(pictures, '10-both.png'));
  await app.picture(join(pictures, '10-both-small.png'), { width: 860, height: 600 });
  await app.press('Stop'); await app.until('the question', `return /carry on later/.test(document.body.innerText)`);
  await app.js('await app.stopBuild()');
  await app.until('the stop', `return /The build has stopped/.test(document.querySelector('h1').innerText)`); await sleep(200);
  check('the question goes away when the run ends without an answer', await app.js(`return !document.querySelector('dialog[open]')`));
  await app.press('Back to start');
  rmSync(at('state/kosh'));

  // From a live site
  await app.js(`document.querySelector('.routes input[value=url-to-theme]').click()`);
  await app.until('the address', `return document.querySelector('#address')`);
  check('an empty address cannot be sent', await app.js(`return document.querySelector('.address button').disabled`));
  await app.picture(join(pictures, '13-url.png'));
  await app.picture(join(pictures, '13-url-dark.png'), { dark: true });
  await app.picture(join(pictures, '13-url-small.png'), { width: 860, height: 600 });
  off = await app.js(sideways);
  const bar = await app.js(`const [a, b] = ['.routes', '.this-mac'].map((s) => document.querySelector(s).getBoundingClientRect()); return { left: a.left, right: a.right, next: b.left }`);
  check('at 860 by 600 the four runs fit between the window buttons and This Mac', off.length === 0 && bar.left >= 84 && bar.right <= bar.next, { off, bar });
  await app.send('Emulation.setDeviceMetricsOverride', { width: 1240, height: 880, deviceScaleFactor: 0, mobile: false });
  const address = (typed) => app.js(`return await app.inspectAddress(${JSON.stringify(typed)})`);
  const refused = [];
  for (const typed of ['bakery', 'ftp://northwind.test', 'missing.test', 'www.northwind.test/private', 'www.northwind.test/broken', 'www.northwind.test/menu.pdf']) refused.push((await address(typed)).error);
  check('what is no site, does not answer, needs a sign-in, fails or is a file is refused, each in its own words', [/such as example.com/, /such as example.com/, /missing.test did not answer/, /without signing in/, /error \(500\)/, /a file and not a web page/].every((words, i) => words.test(refused[i] ?? '')), refused);
  const private_ = await address('http://jane:secret@www.northwind.test/?key=1#top');
  check('a password, a query and a place on the page are left out of the address', private_.design?.dir === 'http://www.northwind.test/', private_);
  await choose('#address', 'www.northwind.test/private');
  await app.press('Continue');
  await app.until('the refusal', `return /without signing in/.test(document.querySelector('.error')?.innerText ?? '')`);
  await app.picture(join(pictures, '13-url-refused.png'));
  await choose('#address', 'northwind.test');
  await app.js(`document.querySelector('#address').focus()`);
  for (const type of ['keyDown', 'keyUp']) await app.send('Input.dispatchKeyEvent', { type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, ...(type === 'keyDown' ? { text: '\r' } : {}) });
  await app.until('the site', `return /http:\\/\\/www.northwind.test\\//.test(document.querySelector('.design')?.innerText ?? '')`);
  check('Enter sends it, with no http typed, and where it leads is what is rebuilt', await app.js(`return document.querySelector('#name').value === 'northwind.test' && !document.querySelector('.error')`));
  check('it asks for the pages, the fonts and the faults, and what any theme needs', await app.js(`return ['#pages', '#fonts', '#faults', '#site'].every((id) => document.querySelector(id)) && document.querySelectorAll('.question').length === 3 && !document.querySelector('#frames')`));
  await app.picture(join(pictures, '14-url-chosen.png'), { height: 1250 });
  await app.picture(join(pictures, '14-url-chosen-dark.png'), { height: 1250, dark: true });
  await choose('#q-blocks_repo', 'none');
  await app.press('Start the build');
  await app.until('the trust question', `return /Claude needs your answer/.test(document.body.innerText)`);
  const liveRun = calls().at(-1);
  const says = (call, parts) => parts.every((part) => call.args[0].includes(part));
  check('its first message runs the skill on the address, and answers what the guide for live sites asks', liveRun.args[0].startsWith('/html-to-block-theme:html-to-block-theme Rebuild the live site at "http://www.northwind.test/" ') && liveRun.cwd === at('sites/northwind-test') && says(liveRun, ['Views in scope: not chosen yet', 'Production beyond its public pages: not', 'Licensed fonts: do not', 'Script-driven behaviour:', 'Defects of the original: fix', 'new and empty']), liveRun);
  check('no folder to read is named for it', !settings(liveRun).permissions.allow.some((rule) => rule.startsWith('Read(')), settings(liveRun));
  const reader = browserOf(liveRun.args);
  seen = [await reader.use('navigate', { url: 'www.northwind.test' }), await reader.use('navigate', { url: 'http://localhost:8999/menu/' }), await reader.use('navigate', { url: 'http://northwind.test/' }), await reader.use('navigate', { url: 'http://www.northwind.test.example.com/' })];
  check("its browser opens the live site's own pages and this Mac's, and no others", /Title: Northwind, live/.test(seen[0].text) && !seen[1].error && seen[2].error && seen[3].error && /and those of www.northwind.test/.test(seen[3].text), seen.map((item) => item.text));
  await reader.use('navigate', { url: 'http://www.northwind.test/' });
  seen = await reader.use('evaluate', { expression: `const sent = []; for (const method of ['GET', 'POST', 'DELETE']) sent.push(await fetch('/order', { method }).then((r) => r.status, () => 'refused')); navigator.sendBeacon('/order'); for (const to of ['ws://www.northwind.test/chat', 'ws://localhost:8999/own']) new WebSocket(to); await new Promise((done) => setTimeout(done, 300)); sent.join(' ')` });
  check('and it sends them nothing', seen.text === '200 refused refused' && !asked.some((line) => /^(POST|DELETE|SOCKET)/.test(line)) && visits.includes('SOCKET /own'), [seen.text, asked, visits]);
  await type('y');
  await app.until('the build', `return document.querySelector('.stages .now')`);
  const stage = (phase) => put(at('sites/northwind-test/.h2bt/run.json'), JSON.stringify({ phase, source: 'live-site' }));
  stage('blueprint'); await pass("Copy the site's pages");
  await app.picture(join(pictures, '15-copying.png'));
  put(at('sites/northwind-test/.h2bt/analysis/groups.json'), '{}'); await pass('Plan the theme');
  check('copying the site is a stage of its own, before the plan', await app.js(`return document.querySelectorAll('.stages > li.done').length === 1`));
  await app.js('await app.stopBuild()');
  await app.until('the stop', `return /The build has stopped/.test(document.querySelector('h1').innerText)`);
  await app.press('Back to start');
  await app.until('the list', `return /URL to theme\\. Stopped while planning/.test(document.querySelector('.recent')?.innerText ?? '')`);
  await app.press('Carry on');
  await app.until('the question', `return /needs your answer/.test(document.querySelector('h1')?.innerText ?? '')`);
  check('carried on, it starts with the same answers', calls().at(-1).args[0] === liveRun.args[0], calls().at(-1).args[0]);
  await app.js('await app.stopBuild()');
  await app.until('the stop', `return /The build has stopped/.test(document.querySelector('h1').innerText)`);
  await app.js(`await app.startBuild({ route: 'url-to-theme', designDir: 'http://www.northwind.test/', site: { path: ${JSON.stringify(at('sites/stopped'))} }, live: { pages: 'home, about', fonts: 'copy', faults: 'copy' }, notes: 'The shop stays.', answers: {}, auto: true })`);
  await app.until('the question', `return /needs your answer/.test(document.querySelector('h1').innerText)`);
  check("the person's answers and notes are given as they chose them", says(calls().at(-1), ['Views in scope: home, about\n', 'Licensed fonts: copy', 'exactly as it is', 'one I already had']) && calls().at(-1).args[0].endsWith('\n\nThe shop stays.'), calls().at(-1).args[0]);
  await app.js('await app.stopBuild()');
  await app.until('the stop', `return /The build has stopped/.test(document.querySelector('h1').innerText)`);
  writeFileSync(at('state/sites.json'), JSON.stringify(JSON.parse(readFileSync(at('state/sites.json'), 'utf8')).map((item) => (item.path === at('sites/stopped') ? { ...item, running: false } : item))));
  await app.press('Back to start');

  // An existing site that is stopped
  await app.js(`await app.startBuild({ route: 'html-to-theme', designDir: ${JSON.stringify(at('designs/nested/export'))}, site: { path: ${JSON.stringify(at('sites/stopped'))} }, notes: '', answers: {}, auto: false })`);
  await app.until('the build', `return document.querySelector('.build')`);
  check('a stopped site is started first, and without the tick there is no auto mode', calls().some((call) => call.command === 'studio' && call.args[1] === 'start' && call.args.includes(at('sites/stopped'))) && !calls().at(-1).args.includes('--permission-mode'), calls().slice(-2));
  const usual = (await app.js('return await app.questions()')).find(({ key }) => key === 'forms_plugin').value;
  check('with nothing remembered, what the person set in Claude Code comes first', usual === 'wpforms-lite', usual);
  const second = await app.js(`return await app.startBuild({ route: 'html-to-theme', designDir: ${JSON.stringify(at('designs/nested/export'))}, site: { create: 'x' }, notes: '', answers: {}, auto: false }).then(() => 'started', (e) => e.message)`);
  check('a second build is refused while one runs', /already running/.test(second), second);
  // Last, because the page is gone afterwards.
  app.js('window.close()').catch(() => {});
  await sleep(1500);
  check('the app, and so the build, outlives its window', await fetch('http://127.0.0.1:9377/json/version').then(() => true, () => false));
} catch (problem) {
  check('the run', false, problem.message);
  await app.picture(join(pictures, 'failed.png')).catch(() => {});
} finally {
  await app.close();
  site8999.close();
  liveSite.close();
  await sleep(500);
  rmSync(dir, { recursive: true, force: true });
}
console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
