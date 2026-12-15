/** Studio's sites, through the studio command. */
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { Site } from '@shared/types';
import { readRun } from './progress';
import { compareVersions, parseJson, run, type Ran } from './shell';

/** The plugin's guides are written for this WordPress, and a build stops on an older one. */
const WORDPRESS_FLOOR = '7.2';

export async function listSites(): Promise<Site[]> {
  const list = parseJson((await run('studio', ['site', 'list', '--format=json'])).stdout);
  if (!Array.isArray(list)) throw new Error('Studio did not give its list of sites. Open Studio, then try again.');
  return list.filter((site) => site?.path && existsSync(site.path)).map((site) => {
    const wordpress = wordpressVersion(site.path);
    const built = readRun(site.path);
    return {
      name: String(site.name), path: String(site.path), url: String(site.url ?? ''), running: site.running === true,
      wordpress, tooOld: wordpress !== null && compareVersions(wordpress, WORDPRESS_FLOOR) < 0,
      build: built?.phase ? { phase: built.phase, designDir: built.design_dir ?? '' } : null,
    };
  });
}

function wordpressVersion(path: string): string | null {
  try {
    return readFileSync(join(path, 'wp-includes/version.php'), 'utf8').match(/\$wp_version\s*=\s*'([^']+)'/)?.[1] ?? null;
  } catch {
    return null;
  }
}

export const siteSlug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'new-site';

/** Makes an empty site in ~/Studio, where Studio puts its own. A folder that is already there is never reused. */
export async function createSite(name: string, root = process.env.NEPTUNE_SITES ?? join(homedir(), 'Studio')): Promise<Site> {
  let path = join(root, siteSlug(name));
  for (let n = 2; existsSync(path); n++) path = join(root, `${siteSlug(name)}-${n}`);
  const made = await run('studio', ['site', 'create', '--name', name, '--path', path, '--skip-browser', '--skip-log-details'], 600000);
  if (!made.ok) throw new Error(`Studio could not make the site. ${lastWords(made)}`);
  return findSite(path);
}

export async function findSite(path: string): Promise<Site> {
  const site = (await listSites()).find((item) => item.path === path);
  if (!site) throw new Error(`Studio has no site in ${path}.`);
  return site;
}

export async function startSite(site: Site): Promise<void> {
  if (site.running) return;
  const started = await run('studio', ['site', 'start', '--path', site.path, '--skip-browser', '--skip-log-details'], 180000);
  if (!started.ok) throw new Error(`Studio could not start the site. ${lastWords(started)}`);
}

/** What went wrong is the last line of a command's error output or, failing that, of its output. */
function lastWords({ stdout, stderr }: Ran): string {
  const last = (text: string) => text.split('\n').map((line) => line.trim()).filter(Boolean).at(-1);
  return last(stderr) ?? last(stdout) ?? '';
}
