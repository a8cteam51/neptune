// The whole app, hidden, against stand-ins for the claude and studio commands: no real site, session or plugin is touched.
//   npm run check            (pictures go to .userdata/check/)
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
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
else if (line === 'plugin list --json') console.log(JSON.stringify(has('plugin') ? [{ id: 'html-to-block-theme@a8cteam51-claude-code-plugins', version: '99.0.0', enabled: true, installPath: ${JSON.stringify(at('plugin'))} }] : []));
else if (line.startsWith('plugin configure')) console.log(JSON.stringify({ inputs: { github_org: '', blocks_repo: '', forms_plugin: has('own-forms') ? 'wpforms-lite' : '' } }));
else if (line.startsWith('plugin install')) { log(); console.log('Installing', args[2]); fs.writeFileSync(path.join(S, 'plugin'), ''); }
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
put(at('designs/none/readme.txt'), ''); put(at('designs/site.fig'), '');
// A site on an older WordPress, stopped.
put(at('sites/old/wp-includes/version.php'), "<?php $wp_version = '7.1.3';");
put(at('sites/stopped/wp-includes/version.php'), "<?php $wp_version = '7.2.1';");
writeFileSync(at('state/sites.json'), JSON.stringify([{ name: 'Old One', path: at('sites/old'), url: 'http://localhost:8001', running: true }, { name: 'Stopped One', path: at('sites/stopped'), url: 'http://localhost:8002', running: false }]));
writeFileSync(at('state/signed-out'), '');

let passed = 0, failed = 0;
const check = (name, ok, got) => { if (ok) passed++; else failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || got === undefined ? '' : `\n      ${JSON.stringify(got)}`}`); };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const start = () => launch({ port: 9377, env: { NEPTUNE_DATA: at('data'), NEPTUNE_PATH: at('bin'), NEPTUNE_SITES: at('sites'), CLAUDECODE: '1', CLAUDE_CODE_SESSION_ID: 'outer' } });
const text = 'return document.body.innerText';

let app = await start();
try {
  // Set-up
  await app.until('the checks', `return document.querySelector('.checks li')`);
  let said = await app.js(text);
  check('signed out, no plugin and an unconfirmed extension are each listed, and what is fine is not', /3 things to set up first/.test(said) && /not signed in/.test(said) && /Not installed in Claude Code/.test(said) && !/Google Chrome\n/.test(said), said);
  await app.picture(join(pictures, '1-setup.png'));
  await app.press('Install');
  await app.until('the plugin fix', `return /Done/.test(document.querySelector('.fix')?.innerText ?? '')`);
  check('Install runs the plugin install command', same(calls()[0]?.args, ['plugin', 'install', 'html-to-block-theme', '--marketplace', 'a8cteam51/claude-code-plugins']), calls());
  await app.until('the list to follow', `return /2 things/.test(document.body.innerText)`);
  check('and the list updates by itself', true);
  rmSync(at('state/signed-out'));
  await app.press("I've done this");
  await app.until('ready', `return /Ready to build/.test(document.body.innerText)`);
  writeFileSync(at('state/api-key'), '');
  check('an API key sign-in is refused, with the reason', /needs a Claude plan/.test((await app.js('return await app.checks()')).find((item) => item.id === 'signin').detail));
  rmSync(at('state/api-key'));
  await app.press('Close');

  // Folders
  const inspect = (path) => app.js(`return await app.inspectDesign(${JSON.stringify(at('designs', path))})`);
  const bakery = await inspect('Northwind Bakery');
  check('a folder of pages: index first, node_modules left out', same(bakery.design?.pages, ['index.html', 'about.html']) && bakery.design.stylesheets === 1, bakery);
  const packaged = await inspect('packaged');
  check('a handoff package is found below the folder, and named after the project', packaged.design?.isPackage && packaged.design.dir === at('designs/packaged/design/handoff/source') && packaged.design.name === 'packaged', packaged);
  const nested = await inspect('nested');
  check('pages one folder down are found', nested.design?.dir === at('designs/nested/export') && nested.design.pages.length === 2, nested);
  check('two separate designs are not guessed between', /separate folders: a, b/.test((await inspect('two')).error ?? ''), await inspect('two'));
  check('a folder with no HTML, and a .fig file, are refused', /no HTML/.test((await inspect('none')).error) && /not a folder of HTML/.test((await inspect('site.fig')).error));
  check('one page dropped means its folder', (await inspect('Northwind Bakery/about.html')).design?.pages.length === 2);

  // A real drop: the browser is handed a file from disk, as Finder would.
  const box = await app.js(`const r = document.querySelector('.drop').getBoundingClientRect(); return { x: r.x + 50, y: r.y + 50 };`);
  const data = { items: [], files: [at('designs/Northwind Bakery')], dragOperationsMask: 1 };
  await app.picture(join(pictures, '2-start.png'));
  for (const type of ['dragEnter', 'dragOver', 'drop']) await app.send('Input.dispatchDragEvent', { type, ...box, data });
  await app.until('the dropped folder', `return /2 pages, 1 stylesheet, 0 images/.test(document.body.innerText)`);
  check('a folder dropped on the window is taken', true);
  check('the new site is named after it', await app.js(`return document.querySelector('#name').value`) === 'Northwind Bakery');
  await app.picture(join(pictures, '3-chosen.png'));
  await app.picture(join(pictures, '3-chosen-dark.png'), { dark: true });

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
  check('Claude starts in the new site, on the model and effort the plugin names, with Chrome and auto mode', session.cwd === site && flag('--model') === 'model-from-plugin' && flag('--effort') === 'high' && session.args.includes('--chrome') && flag('--permission-mode') === 'auto', session);
  check('it may read the design folder, and is given no other folder to work in', same(JSON.parse(flag('--settings')).permissions, { allow: [`Read(/${at('designs/Northwind Bakery')}/**)`] }) && !session.args.includes('--add-dir'), session.args);
  const given = JSON.parse(flag('--settings')).pluginConfigs;
  check('the answers are given to the plugin for this session', same(given, { 'html-to-block-theme@a8cteam51-claude-code-plugins': { options: { blocks_repo: 'jane-doe/blocks', forms_plugin: 'gravityforms', later: 'as usual' } } }), given);
  check('its first message runs the skill, with the design, the site and the notes as typed', session.args[0].startsWith('/html-to-block-theme:html-to-block-theme ') && session.args[0].includes(at('designs/Northwind Bakery')) && session.args[0].includes(site) && session.args[0].endsWith('\n\nThe "Order" button goes\nto the shop; $HOME stays as it is.'), session.args[0]);
  check('nothing of a Claude session around the app reaches it', same(session.nested, []) && /UTF-8/i.test(session.lang), session);

  const type = async (key) => { await app.js(`document.querySelector('.xterm-helper-textarea').focus()`); await app.send('Input.insertText', { text: key }); };
  await app.picture(join(pictures, '4-needs-answer.png'));
  await type('y');
  await app.until('the build', `return /Building/.test(document.querySelector('h1').innerText) && document.querySelectorAll('.pages li').length === 3`);
  const pages = await app.js(`return [...document.querySelectorAll('.pages li')].map((li) => li.innerText.replace(/\\s+/g, ' ').trim())`);
  check('typing reaches Claude, and the pages come from the blueprint', same(pages, ['Header and footer done', 'home building', 'about']), pages);
  check('accents survive the terminal', (await app.js(`return await app.terminalAttach('build')`)).includes('Héllo'));
  await app.picture(join(pictures, '5-building.png'));
  await type('q');
  await app.until('a question', `return /needs your answer/.test(document.querySelector('h1').innerText)`);
  check('a question in the middle shows too', true);

  await app.js(`location.reload()`).catch(() => {});
  await app.until('the window again', `return document.querySelector('.xterm-rows')?.innerText.includes('building')`);
  check('a reloaded window finds the build and its terminal again', true);

  // Stop, then carry on. Claude Code keeps a conversation once there has been one.
  await app.press('Stop');
  await app.until('the question first', `return /carry on later/.test(document.body.innerText)`);
  await app.press('Stop');
  await app.until('the stop', `return /The build has stopped/.test(document.body.innerText)`);
  await app.press('Back to start');
  await app.until('the list', `return /Recent builds/.test(document.body.innerText) && /Building pages/.test(document.body.innerText)`);
  check('a stopped build is listed with how far it got', true);
  await app.press('Carry on');
  await app.until('a fresh start', `return /needs your answer/.test(document.body.innerText)`);
  check('with no conversation kept, it starts again on the same site', calls().at(-1).cwd === site && calls().at(-1).args.includes('--session-id') && !calls().at(-1).args.includes('--resume'), calls().at(-1));
  check('with the same answers', same(JSON.parse(calls().at(-1).args[calls().at(-1).args.indexOf('--settings') + 1]).pluginConfigs, given));
  await type('d');
  await app.until('the end', `return /The theme is finished/.test(document.body.innerText) && /Open report/.test(document.body.innerText)`);
  check('the end shows, with the report', true);
  await app.picture(join(pictures, '6-finished.png'));
  await app.close();

  // With a conversation kept, after a restart
  check('one entry per site', JSON.parse(readFileSync(at('data/app.json'), 'utf8')).builds.length === 1);
  app = await start();
  await app.until('the list', `return /Northwind Bakery/.test(document.querySelector('.recent')?.innerText ?? '')`);
  check('the build is still listed after a restart', await app.js(`return /Finished/.test(document.querySelector('.recent').innerText)`));
  writeFileSync(at('state/own-forms'), '');
  const next = Object.fromEntries((await app.js('return await app.questions()')).map(({ key, value }) => [key, value]));
  check('the next build starts from the last answers', same(next, { blocks_repo: 'jane-doe/blocks', forms_plugin: 'gravityforms', later: 'as usual' }), next);
  // An existing site that is stopped
  await app.js(`await app.startBuild({ designDir: ${JSON.stringify(at('designs/nested/export'))}, site: { path: ${JSON.stringify(at('sites/stopped'))} }, notes: '', answers: {}, auto: false })`);
  await app.until('the build', `return document.querySelector('.build')`);
  check('a stopped site is started first, and without the tick there is no auto mode', calls().some((call) => call.command === 'studio' && call.args[1] === 'start' && call.args.includes(at('sites/stopped'))) && !calls().at(-1).args.includes('--permission-mode'), calls().slice(-2));
  const usual = (await app.js('return await app.questions()')).find(({ key }) => key === 'forms_plugin').value;
  check('with nothing remembered, what the person set in Claude Code comes first', usual === 'wpforms-lite', usual);
  const second = await app.js(`return await app.startBuild({ designDir: ${JSON.stringify(at('designs/nested/export'))}, site: { create: 'x' }, notes: '', answers: {}, auto: false }).then(() => 'started', (e) => e.message)`);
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
  await sleep(500);
  rmSync(dir, { recursive: true, force: true });
}
console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
