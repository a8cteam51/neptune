/**
 * The person's own shell environment, and commands run in it.
 *
 * An app opened from Finder gets a bare PATH, with no claude, studio or node on it. So the environment is read once from
 * a fresh login shell: what runs here then runs as it would in a new Terminal window, whatever started this app.
 */
import { execFile } from 'node:child_process';
import { homedir, userInfo } from 'node:os';
import { join } from 'node:path';

const MARK = '__NEPTUNE_ENV__';
let cached: Promise<Record<string, string>> | null = null;

export function shellEnv(): Promise<Record<string, string>> {
  return (cached ??= readShellEnv());
}

/** Forget it, so that a tool installed since is found. */
export function refreshShellEnv(): void {
  cached = null;
}

function readShellEnv(): Promise<Record<string, string>> {
  const user = userInfo();
  const bare: Record<string, string> = {
    HOME: homedir(), USER: user.username, LOGNAME: user.username, SHELL: user.shell || '/bin/zsh',
    PATH: '/usr/bin:/bin:/usr/sbin:/sbin', TMPDIR: process.env.TMPDIR ?? '/tmp',
  };
  return new Promise((resolve) => {
    const child = execFile(bare.SHELL, ['-l', '-i', '-c', `printf ${MARK}; /usr/bin/env -0; printf ${MARK}`],
      { env: bare, timeout: 15000, maxBuffer: 8 * 1024 * 1024 }, (_error, stdout) => {
        const env = { ...bare };
        for (const pair of (stdout.split(MARK)[1] ?? '').split('\0')) {
          const at = pair.indexOf('=');
          if (at > 0) env[pair.slice(0, at)] = pair.slice(at + 1);
        }
        // Where the installers put things, in case the shell's start-up files do not say.
        const usual = [join(homedir(), '.local/bin'), '/opt/homebrew/bin', '/usr/local/bin'];
        const path = env.PATH.split(':');
        env.PATH = [process.env.NEPTUNE_PATH, ...path, ...usual.filter((dir) => !path.includes(dir))].filter(Boolean).join(':');
        env.LANG ??= 'en_US.UTF-8';
        for (const name of ['SHLVL', '_', 'PWD', 'OLDPWD']) delete env[name];
        resolve(env);
      });
    child.stdin?.end();
  });
}

export interface Ran { ok: boolean; stdout: string; stderr: string }

/** Runs a command to its end. Never rejects: a command that is missing or fails is `ok: false`. */
export async function run(command: string, args: string[], timeout = 30000, extra: Record<string, string> = {}): Promise<Ran> {
  const env = { ...await shellEnv(), ...extra };
  return new Promise((resolve) => {
    const child = execFile(command, args, { env, cwd: homedir(), timeout, maxBuffer: 32 * 1024 * 1024 }, (error, stdout, stderr) =>
      resolve({ ok: !error, stdout, stderr }));
    child.on('error', () => resolve({ ok: false, stdout: '', stderr: '' }));
    child.stdin?.end();
  });
}

export async function which(command: string): Promise<string | null> {
  const found = await run('/usr/bin/which', [command]);
  return found.ok ? found.stdout.trim().split('\n')[0] : null;
}

/** The first JSON value in a command's output. PHP can print notices above it. */
export function parseJson(text: string): unknown {
  for (const start of [0, ...[...text.matchAll(/^[ \t]*[[{]/gm)].map((match) => match.index)]) {
    try { return JSON.parse(text.slice(start)); } catch { /* try the next line that opens a value */ }
  }
  return null;
}

/** Negative, zero or positive, as `a` is older than, the same as or newer than `b`. Reads the first three numbers. */
export function compareVersions(a: string, b: string): number {
  const parts = (version: string) => version.split('.').slice(0, 3).map((part) => parseInt(part, 10) || 0);
  const [left, right] = [parts(a), parts(b)];
  for (let i = 0; i < 3; i++) {
    const difference = (left[i] ?? 0) - (right[i] ?? 0);
    if (difference) return difference;
  }
  return 0;
}
