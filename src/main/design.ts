/** Works out which folder of pages the person meant by the folder they gave. */
import { existsSync, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, extname, join } from 'node:path';
import type { Design, DesignResult, Output } from '@shared/types';

const SKIP = new Set(['node_modules', '.git', '__MACOSX']);
const IMAGES = new Set(['.png', '.jpg', '.jpeg', '.gif', '.svg', '.webp', '.avif']);
const MOST_FILES = 20000;

/** Files under `dir`, as paths relative to it. Stops at MOST_FILES, so a home folder dropped by mistake does not hang the app. */
function filesUnder(dir: string): string[] {
  const found: string[] = [];
  const queue = [''];
  while (queue.length && found.length < MOST_FILES) {
    const at = queue.shift()!;
    let entries;
    try { entries = readdirSync(join(dir, at), { withFileTypes: true }); } catch { continue; }
    for (const entry of entries) {
      if (SKIP.has(entry.name) || entry.name.startsWith('.')) continue;
      if (entry.isDirectory()) queue.push(join(at, entry.name));
      else found.push(join(at, entry.name));
    }
  }
  return found;
}

const isPage = (file: string) => ['.html', '.htm'].includes(extname(file).toLowerCase());

const shown = (path: string) => (path.startsWith(`${homedir()}/`) ? `~${path.slice(homedir().length)}` : path);

const figma = (path: string): DesignResult => ({
  ok: true, design: { kind: 'figma', picked: path, dir: path, shown: shown(path), name: basename(path).replace(/\.fig$/i, ''), pages: [], stylesheets: 0, images: 0, isPackage: false },
});

/** Where a Figma file's pages go: in a folder of their own, so that nothing is written among the person's other files. */
export function outputFor(design: string, parent = dirname(design)): Output {
  const dir = existsSync(join(parent, 'handoff', 'source')) ? parent : join(parent, `${basename(design).replace(/\.fig$/i, '')} HTML`);
  return { dir, shown: shown(dir), hasPages: existsSync(join(dir, 'handoff', 'source')) };
}

export function inspectDesign(given: string): DesignResult {
  let picked = given;
  try {
    if (!statSync(given).isDirectory()) {
      if (extname(given).toLowerCase() === '.fig') return figma(given);
      if (!isPage(given)) return { ok: false, error: `${basename(given)} is not a Figma file or a folder of HTML files.` };
      picked = dirname(given);
    } else if (existsSync(join(given, 'canvas.fig'))) {
      return figma(given);
    }
  } catch {
    return { ok: false, error: `${basename(given)} could not be read.` };
  }

  const files = filesUnder(picked);
  const pages = files.filter(isPage);
  if (!pages.length) return { ok: false, error: `There are no HTML files in ${basename(picked)}.` };

  // A handoff package keeps its pages in source/, and may sit a folder or two down (handoff/source, design/handoff/source).
  const packages = [...new Set(pages.map((page) => page.split('/')).flatMap((parts) => {
    const at = parts.indexOf('source');
    return at >= 0 && existsSync(join(picked, ...parts.slice(0, at), 'views.md')) ? [parts.slice(0, at + 1).join('/')] : [];
  }))];
  if (packages.length > 1) return { ok: false, error: `${basename(picked)} holds ${packages.length} designs: ${packages.join(', ')}. Drop one of them.` };
  if (packages.length) return found(picked, packages[0], files, true);
  if (basename(picked) === 'source' && existsSync(join(picked, '..', 'views.md'))) return found(picked, '', files, true);

  // Otherwise the pages are where the person said, or all in the one folder below it that has any.
  if (pages.some((page) => !page.includes('/'))) return found(picked, '', files, false);
  const tops = [...new Set(pages.map((page) => dirname(page)))].sort((a, b) => a.length - b.length);
  const home = tops.find((top) => tops.every((other) => other === top || other.startsWith(`${top}/`)));
  if (home) return found(picked, home, files, false);
  return { ok: false, error: `The HTML files in ${basename(picked)} are in separate folders: ${tops.slice(0, 4).join(', ')}${tops.length > 4 ? '…' : ''}. Drop the one to build.` };
}

function found(picked: string, below: string, files: string[], isPackage: boolean): DesignResult {
  const inside = below ? files.filter((file) => file.startsWith(`${below}/`)).map((file) => file.slice(below.length + 1)) : files;
  const dir = join(picked, below);
  // A folder called "source" or "handoff" says nothing: name the design after the first folder above that does.
  let named = dir;
  while (/^(source|src|dist|build|public|handoff|design|html|pages)$/i.test(basename(named)) && dirname(named) !== named) named = dirname(named);
  const design: Design = {
    kind: 'html', picked, dir, isPackage, shown: shown(dir),
    name: basename(named),
    pages: inside.filter(isPage).sort((a, b) => Number(!/^index\./.test(a)) - Number(!/^index\./.test(b)) || a.localeCompare(b)),
    stylesheets: inside.filter((file) => extname(file).toLowerCase() === '.css').length,
    images: inside.filter((file) => IMAGES.has(extname(file).toLowerCase())).length,
  };
  return { ok: true, design };
}
