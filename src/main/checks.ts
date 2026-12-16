/** What a build needs on this Mac. Every check only reads. */
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { Check, Route } from '@shared/types';
import { MARKETPLACE, plugins, REPO } from './plugin';
import { compareVersions, parseJson, run, shellEnv, which } from './shell';

// The plugin needs 2.1.275; reporting whether Claude is working or waiting needs 2.1.295 (OSC 7501).
const CLAUDE_FLOOR = '2.1.295';
// The first that takes an app's own browser, and the first that says how its tests of the pages stand.
const THEME_PLUGIN = { id: 'plugin', name: 'html-to-block-theme', floor: '0.30.0' } as const;
const FIGMA_PLUGIN = { id: 'fig-plugin', name: 'fig-to-html', floor: '0.7.0' } as const;
// fig-to-html's reader needs 22.15.
const NODE_FLOOR = '22.15.0';

const THEME: Route[] = ['html-to-theme', 'url-to-theme', 'fig-to-theme'];
const FIGMA: Route[] = ['fig-to-html', 'fig-to-theme'];

/** The plugins' versions on GitHub, by name. Empty when they cannot be read. */
async function latestPlugins(): Promise<Record<string, string | undefined>> {
  try {
    const answer = await fetch(`https://raw.githubusercontent.com/${REPO}/HEAD/.claude-plugin/marketplace.json`, { signal: AbortSignal.timeout(6000) });
    const listed = await answer.json() as { plugins: { name: string; version?: string }[] };
    return Object.fromEntries(listed.plugins.map((plugin) => [plugin.name, plugin.version]));
  } catch {
    return {};
  }
}

export async function runChecks(): Promise<Check[]> {
  const claude = await which('claude');
  const latest = latestPlugins();
  const only = async (routes: Route[], check: Promise<Check> | null) => { const found = await check; return found && { ...found, routes }; };
  return (await Promise.all([
    claude ? claudeVersion() : missingClaude(),
    claude ? signIn() : null,
    only(FIGMA, claude ? plugin(FIGMA_PLUGIN, latest) : null),
    only(THEME, claude ? plugin(THEME_PLUGIN, latest) : null),
    only(FIGMA, chrome()),
    only(THEME, studio()),
    only(THEME, claude ? studioMcp() : null),
    only(THEME, appleTool('python', 'Python 3', 'python3')),
    only(THEME, appleTool('git', 'Git', 'git')),
    node(),
    claude ? kosh() : null,
  ])).filter((check) => check !== null);
}

const missingClaude = (): Check => ({
  id: 'claude', label: 'Claude Code', state: 'missing', detail: 'Not found on this Mac.',
  link: { label: 'Get Claude Code', url: 'https://claude.com/claude-code' },
});

async function claudeVersion(): Promise<Check> {
  const version = (await run('claude', ['--version'])).stdout.trim().split(/\s/)[0] ?? '';
  return compareVersions(version, CLAUDE_FLOOR) < 0
    ? { id: 'claude', label: 'Claude Code', state: 'missing', detail: `${version || 'This version'} is too old. Neptune needs ${CLAUDE_FLOOR} or later.`, fix: { label: 'Update', command: 'claude update' } }
    : { id: 'claude', label: 'Claude Code', state: 'ok', detail: version };
}

async function signIn(): Promise<Check> {
  const status = parseJson((await run('claude', ['auth', 'status'])).stdout) as { loggedIn?: boolean; authMethod?: string; subscriptionType?: string } | null;
  const base = { id: 'signin', label: 'Claude account' } as const;
  const fix = { label: 'Sign in', command: 'claude auth login' };
  if (!status?.loggedIn) return { ...base, state: 'missing', detail: 'Claude Code is not signed in.', fix };
  if (status.authMethod !== 'claude.ai') return { ...base, state: 'ok', detail: 'Using an API key, a token or a cloud provider' };
  return { ...base, state: 'ok', detail: status.subscriptionType ? `Signed in, ${status.subscriptionType} plan` : 'Signed in' };
}

async function plugin({ id, name, floor }: typeof THEME_PLUGIN | typeof FIGMA_PLUGIN, listed: ReturnType<typeof latestPlugins>): Promise<Check> {
  const base = { id, label: `${name} plugin` };
  const full = `${name}@${MARKETPLACE}`;
  const [installed, { [name]: latest }] = await Promise.all([plugins(), listed]);
  const found = installed.find((item) => item.id === full);
  if (!found) {
    return { ...base, state: 'missing', detail: 'Not installed in Claude Code.', fix: { label: 'Install', command: `claude plugin install ${name} --marketplace ${REPO}` } };
  }
  if (!found.enabled) return { ...base, state: 'missing', detail: 'Installed, but switched off.', fix: { label: 'Switch on', command: `claude plugin enable ${full}` } };
  const fix = { label: 'Update', command: `claude plugin marketplace update ${MARKETPLACE} && claude plugin update ${full}` };
  if (compareVersions(found.version, floor) < 0) return { ...base, state: 'missing', detail: `${found.version} is too old. Neptune needs ${floor} or later.`, fix };
  if (latest && compareVersions(found.version, latest) < 0) return { ...base, state: 'old', detail: `${found.version} is installed. ${latest} is out.`, fix };
  return { ...base, state: 'ok', detail: found.version };
}

/** fig-to-html draws each frame's picture with one of these, out of sight. It looks only where this does. Claude does not browse with it. */
async function chrome(): Promise<Check> {
  const base = { id: 'chrome', label: 'Chrome, Edge, Brave or Chromium' } as const;
  const apps = ['Google Chrome', 'Chromium', 'Microsoft Edge', 'Brave Browser'];
  const own = (await shellEnv()).CHROME_PATH;
  const found = own && existsSync(own) ? own : apps.find((name) => existsSync(`/Applications/${name}.app/Contents/MacOS/${name}`));
  return found ? { ...base, state: 'ok', detail: found }
    : { ...base, state: 'missing', detail: "Not found in Applications. It draws the Figma frames' pictures.", link: { label: 'Get Chrome', url: 'https://www.google.com/chrome/' } };
}

async function studio(): Promise<Check> {
  const base = { id: 'studio', label: 'WordPress Studio' } as const;
  const link = { label: 'Get Studio', url: 'https://developer.wordpress.com/studio/' };
  if (await which('studio')) return { ...base, state: 'ok', detail: (await run('studio', ['--version'])).stdout.trim().split('\n').at(-1) ?? '' };
  const app = ['/Applications/Studio.app', join(homedir(), 'Applications/Studio.app')].some((path) => existsSync(path));
  return app
    ? { ...base, state: 'missing', detail: "Studio is installed, but its command line is off. Turn it on in Studio's settings, then check again." }
    : { ...base, state: 'missing', detail: 'Not found on this Mac. Install it, then turn on its command line in its settings.', link };
}

async function studioMcp(): Promise<Check> {
  const base = { id: 'studio-mcp', label: 'Studio tools in Claude Code' } as const;
  return (await run('claude', ['mcp', 'get', 'wordpress-studio'], 45000)).ok
    ? { ...base, state: 'ok', detail: 'Connected' }
    : { ...base, state: 'missing', detail: "Claude Code cannot reach Studio's block checker yet.", fix: { label: 'Connect', command: 'claude mcp add --scope user wordpress-studio -- studio mcp' } };
}

// macOS has stand-ins for these in /usr/bin that only offer to install Apple's command line tools: running one opens a dialog.
async function appleTool(id: 'python' | 'git', label: string, command: string): Promise<Check> {
  const path = await which(command);
  const real = path && (!path.startsWith('/usr/bin/') || (await run('/usr/bin/xcode-select', ['-p'])).ok);
  if (!real) return { id, label, state: 'missing', detail: "Part of Apple's command line tools, which are not installed.", fix: { label: 'Install', command: 'xcode-select --install' } };
  const version = (await run(command, ['--version'])).stdout.match(/\d+(\.\d+)+/)?.[0];
  return { id, label, state: 'ok', detail: version ?? 'Installed' };
}

async function node(): Promise<Check> {
  const base = { id: 'node', label: 'Node.js' } as const;
  const link = { label: 'Get Node.js', url: 'https://nodejs.org/' };
  const version = (await which('node')) ? (await run('node', ['--version'])).stdout.trim().replace(/^v/, '') : '';
  if (!version) return { ...base, state: 'missing', detail: 'Not found on this Mac.', link };
  return compareVersions(version, NODE_FLOOR) < 0
    ? { ...base, state: 'missing', detail: `${version} is too old. Version 22.15 or later is needed.`, link }
    : { ...base, state: 'ok', detail: version };
}

async function kosh(): Promise<Check> {
  const base = { id: 'kosh', label: 'Kosh (tests what was built)' } as const;
  const found = (await plugins()).find((item) => item.id.startsWith('kosh@') && item.enabled);
  return found ? { ...base, state: 'ok', detail: found.version }
    : { ...base, state: 'optional', detail: 'Without it the run ends untested.', fix: { label: 'Install', command: 'claude plugin install kosh --marketplace a8cteam51/kosh' } };
}
