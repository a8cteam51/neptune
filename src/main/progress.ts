/** How far a run is, from what the plugins write: a theme's build in <site>/.h2bt/, a Figma file's pages in their folder. This only reads. */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fromFigma, makesTheme, sourceOf, type Build, type PageState, type Progress } from '@shared/types';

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

/** Where fig-to-html writes: the run's own folder or, for a theme, design/ in the site, which no theme or plugin reads. */
export const designOut = ({ route, sitePath }: Pick<Build, 'route' | 'sitePath'>) => (makesTheme(route) ? join(sitePath, 'design') : sitePath);

export function pagesOf(record: Pick<Build, 'route' | 'sitePath'>): string[] {
  const source = join(designOut(record), 'handoff', 'source');
  try { return readdirSync(source).filter((name) => name.endsWith('.html')).sort((a, b) => Number(b === 'home.html') - Number(a === 'home.html')).map((name) => join(source, name)); } catch { return []; }
}

/** Counts only what was written since the run began: the folder can hold an earlier run's pages, which this one adds to. */
function readDesign(record: Build): Progress['phase'] {
  const out = designOut(record);
  const since = Date.parse(record.startedAt);
  const written = (path: string) => { try { return statSync(path).mtimeMs >= since; } catch { return false; } };
  const findings = join(out, 'kosh-findings.md');
  if (written(findings)) return /^Status:\s*done/i.test(readFileSync(findings, 'utf8')) ? 'done' : 'test-pages';
  if (written(join(out, 'handoff', 'annotations.md'))) return record.kosh ? 'test-pages' : 'done';
  if (written(join(out, 'handoff', 'views.md'))) return 'notes';
  if (pagesOf(record).some(written)) return 'write';
  return written(join(out, 'extract')) ? 'read' : 'not-started';
}

export function readProgress(record: Build): Progress {
  const { sitePath, route } = record;
  const file = (name: string) => join(sitePath, '.h2bt', name);
  // For a theme from a Figma file, a build that was on the site before this run began is not this run's.
  const own = makesTheme(route) && (!fromFigma(route) || (existsSync(file('run.json')) && statSync(file('run.json')).mtimeMs >= Date.parse(record.startedAt)));
  const run = own ? readRun(sitePath) : null;
  const kosh = run?.kosh?.installed ?? record.kosh ?? null;
  let phase: Progress['phase'] = PHASES.find((name) => name === run?.phase) ?? 'not-started';
  if (fromFigma(route) && phase === 'not-started') {
    phase = readDesign(record);
    if (phase === 'done' && makesTheme(route)) phase = kosh ? 'test-pages' : 'notes';
  }
  // The plugin starts planning once it has sorted the pages it copied.
  if (sourceOf(route) === 'url' && phase === 'blueprint' && !existsSync(file('analysis/groups.json'))) phase = 'copy';
  let blueprint = '';
  if (own) try { blueprint = readFileSync(file('blueprint.md'), 'utf8'); } catch { /* not written yet */ }
  // The builder's name may be the agent's own ("build-home"), so it is matched loosely to the page it builds.
  const builder = run?.builder?.name ?? '';
  return {
    phase,
    pages: targets(blueprint).map(({ name, status }) => ({
      name, state: status === 'done' ? 'done' : builder === name || builder.endsWith(`-${name}`) ? 'building' : status,
    })),
    kosh: run?.kosh?.status ?? null,
    koshInstalled: kosh,
    hasReport: own && existsSync(file('report.md')),
    hasPages: fromFigma(route) && pagesOf(record).length > 0,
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
