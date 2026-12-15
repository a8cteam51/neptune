/** What a build has written about itself, in <site>/.h2bt/. The plugin owns these files: this only reads them. */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { PageState, Progress } from '@shared/types';

const PHASES = ['blueprint', 'foundation', 'build', 'verify', 'kosh', 'done'] as const;

interface RunFile {
  phase?: string;
  design_dir?: string;
  builder?: { name?: string } | null;
  kosh?: { installed?: boolean; status?: string };
}

export function readRun(sitePath: string): RunFile | null {
  try {
    const value = JSON.parse(readFileSync(join(sitePath, '.h2bt', 'run.json'), 'utf8'));
    return value && typeof value === 'object' ? value : null;
  } catch {
    return null; // Not there yet, or caught half-written: the next read gets it.
  }
}

export function readProgress(sitePath: string): Progress {
  const run = readRun(sitePath);
  const phase = PHASES.find((name) => name === run?.phase) ?? 'not-started';
  let blueprint = '';
  try { blueprint = readFileSync(join(sitePath, '.h2bt', 'blueprint.md'), 'utf8'); } catch { /* not written yet */ }
  // The builder's name may be the agent's own ("build-home"), so it is matched loosely to the page it builds.
  const builder = run?.builder?.name ?? '';
  return {
    phase,
    pages: targets(blueprint).map(({ name, status }) => ({
      name, state: status === 'done' ? 'done' : builder === name || builder.endsWith(`-${name}`) ? 'building' : status,
    })),
    kosh: run?.kosh?.status ?? null,
    koshInstalled: run?.kosh?.installed ?? null,
    hasReport: existsSync(join(sitePath, '.h2bt', 'report.md')),
  };
}

const cells = (line: string) => line.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((cell) => cell.trim());

/** The rows of the blueprint's target table: the one whose header has both a Name and a Status column. */
export function targets(blueprint: string): { name: string; status: PageState }[] {
  const lines = blueprint.split('\n');
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].trim().startsWith('|')) continue;
    const header = cells(lines[i]).map((cell) => cell.toLowerCase());
    const [name, status] = [header.indexOf('name'), header.indexOf('status')];
    if (name < 0 || status < 0) continue;
    const rows = [];
    for (let j = i + 2; j < lines.length && lines[j].trim().startsWith('|'); j++) {
      const row = cells(lines[j]);
      const said = (row[status] ?? '').toLowerCase();
      rows.push({
        name: (row[name] ?? '').replace(/[`*]/g, ''),
        status: (/recheck/.test(said) ? 'recheck' : /checked|done|built/.test(said) ? 'done' : /building|progress/.test(said) ? 'building' : 'pending') as PageState,
      });
    }
    return rows.filter((row) => row.name);
  }
  return [];
}
