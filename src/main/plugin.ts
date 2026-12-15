/** The plugins installed in Claude Code, and what html-to-block-theme says about itself. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Answers, Question } from '@shared/types';
import { parseJson, run } from './shell';

export const MARKETPLACE = 'a8cteam51-claude-code-plugins';
export const REPO = 'a8cteam51/claude-code-plugins';
export const PLUGIN = `html-to-block-theme@${MARKETPLACE}`;

interface Plugin { id: string; version: string; enabled: boolean; installPath: string }

export async function plugins(): Promise<Plugin[]> {
  const value = parseJson((await run('claude', ['plugin', 'list', '--json'])).stdout);
  return Array.isArray(value) ? value as Plugin[] : [];
}

/**
 * The model and effort the plugin is written for, read from the installed plugin so that a new version needs no new app:
 * the session runs on the analyzer's model at the builder's effort (the plugin's README, Prerequisites).
 */
export async function sessionModel(): Promise<{ model: string; effort: string }> {
  const found = (await plugins()).find((item) => item.id === PLUGIN);
  const pin = (agent: string, key: string) => {
    try {
      const head = readFileSync(join(found!.installPath, 'agents', `${agent}.md`), 'utf8').split(/^---$/m)[1] ?? '';
      return head.match(new RegExp(`^${key}:\\s*(\\S+)`, 'm'))?.[1];
    } catch {
      return undefined;
    }
  };
  return { model: pin('blueprint-analyzer', 'model') ?? 'claude-fable-5-2', effort: pin('section-builder', 'effort') ?? 'xhigh' };
}

/**
 * The decisions a person can make before a build: the plugin's own settings, those that its html-to-block-theme skill reads.
 * (github_org, say, is for the skill that starts from a Figma file.) `browser` is an app's to set and not the person's.
 * A plugin from before it had settings gives none.
 */
export async function questions(): Promise<Question[]> {
  const path = (await plugins()).find((item) => item.id === PLUGIN)?.installPath;
  if (!path) return [];
  let settings: Record<string, { type?: string; title?: string; description?: string; default?: unknown }>;
  let skill: string;
  try {
    settings = JSON.parse(readFileSync(join(path, '.claude-plugin/plugin.json'), 'utf8')).userConfig ?? {};
    skill = readFileSync(join(path, 'skills/html-to-block-theme/SKILL.md'), 'utf8');
  } catch {
    return [];
  }
  const own = parseJson((await run('claude', ['plugin', 'configure', PLUGIN, '--json'])).stdout) as { inputs?: Record<string, unknown> } | null;
  return Object.entries(settings)
    .filter(([key, setting]) => key !== 'browser' && setting.type === 'string' && skill.includes(`\${user_config.${key}}`))
    .map(([key, setting]) => {
      const usual = String(setting.default ?? '');
      return { key, title: setting.title ?? key, description: setting.description ?? '', usual, value: String(own?.inputs?.[key] || usual) };
    });
}

export const hasKosh = async () => (await plugins()).some((item) => item.id.startsWith('kosh@') && item.enabled);

/** Says what is wrong with an answer before a site is made for it, or null. */
export async function problemWith(answers: Answers): Promise<string | null> {
  const repo = answers.blocks_repo;
  if (repo !== undefined && repo !== 'none') {
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) return 'Write the blocks repository as owner/name, as it is on GitHub.';
    // As the plugin will fetch it, and without a question nobody sees.
    if (!(await run('git', ['-c', 'core.askPass=', 'ls-remote', `https://github.com/${repo}.git`, 'HEAD'], 30000, { GIT_TERMINAL_PROMPT: '0' })).ok) {
      return `The blocks repository ${repo} could not be read on GitHub. Check its name, and that this Mac has access to it.`;
    }
  }
  if (answers.forms_plugin !== undefined && !/^[a-z0-9-]+$/.test(answers.forms_plugin)) return "Write the forms plugin by its short name, as in its WordPress.org address: 'contact-form-7'.";
  return null;
}
