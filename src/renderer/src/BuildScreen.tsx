import { useState } from 'react';
import { fromFigma, makesTheme, type Activity, type BrowserPicture, type BuildState, type Progress, type Route } from '@shared/types';
import { TerminalView } from './TerminalView';

const DESIGN: { phase: Progress['phase']; label: string }[] = [
  { phase: 'read', label: 'Read the Figma file' },
  { phase: 'write', label: 'Write the pages' },
  { phase: 'notes', label: 'Write the design notes' },
  { phase: 'test-pages', label: 'Test the pages' },
];
const THEME: typeof DESIGN = [
  { phase: 'blueprint', label: 'Plan the theme' },
  { phase: 'foundation', label: 'Set up styles' },
  { phase: 'build', label: 'Build the pages' },
  { phase: 'verify', label: 'Compare with the design' },
  { phase: 'kosh', label: 'Test and fix' },
];
const ORDER: Progress['phase'][] = ['not-started', 'read', 'write', 'notes', 'test-pages', 'blueprint', 'foundation', 'build', 'verify', 'kosh', 'done'];
const PAGE_WORDS = { pending: '', building: 'building', done: 'done', recheck: 'checking again' };

function headline(activity: Activity, phase: Progress['phase'], route: Route): { text: string; tone: string } {
  if (activity === 'needs-you') return { text: 'Claude needs your answer', tone: 'attention' };
  if (activity === 'error') return { text: 'Claude hit an error', tone: 'attention' };
  if (phase === 'done' && activity !== 'working') return { text: makesTheme(route) ? 'The theme is finished' : 'The pages are finished', tone: 'good' };
  if (activity === 'ended') return { text: makesTheme(route) ? 'The build has stopped' : 'The conversion has stopped', tone: 'quiet' };
  if (activity === 'waiting') return { text: 'Claude has paused', tone: 'quiet' };
  return { text: phase === 'not-started' ? 'Getting ready' : makesTheme(route) ? 'Building' : 'Converting', tone: 'busy' };
}

const NOTES: Partial<Record<Activity, string>> = {
  starting: 'If Claude asks something before it starts, answer in the terminal.',
  'needs-you': 'Answer in the terminal.',
  waiting: 'If nothing happens for a while, ask it in the terminal to carry on.',
  ended: 'What is done so far is kept.',
};

/** What the picture is of, in a person's words. */
function looking({ url, title }: BrowserPicture): string {
  const { pathname, searchParams } = new URL(url);
  if (pathname.endsWith('/_h2bt/viewport.html')) {
    const page = [searchParams.get('a'), searchParams.get('b')].find((side) => side && !/^https?:/.test(side))?.replace(/^\//, '');
    const width = searchParams.get('w');
    return `Design beside the site${page ? `: ${page}` : ''}${width ? `, ${width} pixels wide` : ''}`;
  }
  return title || url;
}

export function BuildScreen({ state, picture }: { state: BuildState; picture: BrowserPicture | null }) {
  const { build, activity, progress } = state;
  const [asking, setAsking] = useState(false);
  const [hidden, setHidden] = useState(false);
  const { text, tone } = headline(activity, progress.phase, build.route);
  const theme = makesTheme(build.route);
  const finished = progress.phase === 'done' && activity !== 'working';
  const at = ORDER.indexOf(progress.phase);
  const stages = [...(fromFigma(build.route) ? DESIGN : []), ...(theme ? THEME : [])].filter(({ phase }) => (phase !== 'kosh' && phase !== 'test-pages') || progress.koshInstalled !== false);
  const note = finished ? (theme ? 'Open the site to look it over, then read the report for anything left to you.' : "Open the pages to look them over. Claude's report is in the terminal.") : NOTES[activity];

  return (
    <div className="build">
      <aside>
        <header>
          <p className="name">{build.siteName}</p>
          <h1 className={tone} role="status">{text}</h1>
          {note && <p className="note">{note}</p>}
        </header>
        <ol className="stages">
          {stages.map((stage) => {
            const place = ORDER.indexOf(stage.phase);
            const status = at > place ? 'done' : at === place ? 'now' : 'next';
            return (
              <li key={stage.phase} className={status} aria-current={status === 'now' ? 'step' : undefined}>
                <span className="stage">{stage.label}{status === 'done' && <span className="unseen"> (done)</span>}</span>
                {stage.phase === 'build' && progress.pages.length > 0 && (
                  <ul className="pages">
                    {progress.pages.map((page) => (
                      <li key={page.name} className={page.state}><span>{page.name === 'chrome' ? 'Header and footer' : page.name}</span><span>{PAGE_WORDS[page.state]}</span></li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ol>
        <div className="actions">
          {theme && <button onClick={() => void window.app.open('site')}>Open site</button>}
          {theme && <button onClick={() => void window.app.open('editor')}>Open editor</button>}
          {progress.hasPages && <button onClick={() => void window.app.open('pages')}>{theme ? 'Open HTML pages' : 'Open pages'}</button>}
          {progress.hasReport && <button onClick={() => void window.app.open('report')}>Open report</button>}
          <button onClick={() => void window.app.open('folder')}>Show in Finder</button>
        </div>
        <footer>
          {activity === 'ended' ? (
            <>
              {!finished && <button className="primary" onClick={() => void window.app.resumeBuild(build.id)}>Carry on</button>}
              <button onClick={() => void window.app.leaveBuild()}>Back to start</button>
            </>
          ) : asking ? (
            <>
              <p>{finished ? 'Close Claude and go back?' : `Stop the ${theme ? 'build' : 'conversion'}? You can carry on later.`}</p>
              <button className="primary" onClick={() => { setAsking(false); void window.app.stopBuild(); }}>{finished ? 'Close' : 'Stop'}</button>
              <button onClick={() => setAsking(false)}>Cancel</button>
            </>
          ) : (
            <button onClick={() => setAsking(true)}>{finished ? 'Close' : 'Stop'}</button>
          )}
        </footer>
      </aside>
      <main>
        {picture && (
          <section className="browser" aria-label="Claude's browser">
            <header>
              <p><strong>Claude's browser</strong> <span>{looking(picture)}</span></p>
              <button className="text" aria-expanded={!hidden} onClick={() => setHidden(!hidden)}>{hidden ? 'Show' : 'Hide'}</button>
            </header>
            {!hidden && <img src={`data:image/jpeg;base64,${picture.image}`} alt={`Claude's browser: ${looking(picture)}`} />}
          </section>
        )}
        <TerminalView key={build.id} name="build" label="Claude Code" />
      </main>
    </div>
  );
}
