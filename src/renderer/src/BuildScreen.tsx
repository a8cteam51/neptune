import { useEffect, useState } from 'react';
import { fromFigma, makesTheme, sourceOf, type Activity, type Api, type BrowserPicture, type BuildState, type Progress, type Route } from '@shared/types';
import { Divider, useSplit } from './Divider';
import { Icon, type IconName } from './Icons';
import { Sheet } from './Sheet';
import { ROUTES } from './StartScreen';
import { focusTerminal, TerminalView } from './TerminalView';

const DESIGN: { phase: Progress['phase']; label: string }[] = [
  { phase: 'read', label: 'Read the Figma file' },
  { phase: 'write', label: 'Write the pages' },
  { phase: 'notes', label: 'Write the design notes' },
  { phase: 'test-pages', label: 'Test the pages' },
];
const COPY: typeof DESIGN = [{ phase: 'copy', label: "Copy the site's pages" }];
const THEME: typeof DESIGN = [
  { phase: 'blueprint', label: 'Plan the theme' },
  { phase: 'foundation', label: 'Set up styles' },
  { phase: 'build', label: 'Build the pages' },
  { phase: 'verify', label: 'Compare with the design' },
  { phase: 'kosh', label: 'Test and fix' },
];
const ORDER: Progress['phase'][] = ['not-started', 'read', 'write', 'notes', 'test-pages', 'copy', 'blueprint', 'foundation', 'build', 'verify', 'kosh', 'done'];
const PAGE_WORDS = { pending: '', building: 'building', done: 'done', recheck: 'checking again' };

type Open = Parameters<Api['open']>[0];
interface Status { title: string; tone: string; icon: IconName | 'spinner'; note?: string; next?: { label: string; act(): void } }

function statusOf(activity: Activity, phase: Progress['phase'], route: Route, hasPages: boolean, id: string): Status {
  const theme = makesTheme(route);
  if (activity === 'needs-you') return { title: 'Claude needs your answer', tone: 'attention', icon: 'ask', note: 'Nothing goes on until you answer.', next: { label: 'Answer in the terminal', act: focusTerminal } };
  if (activity === 'error') return { title: 'Claude hit an error', tone: 'danger', icon: 'alert', note: 'Read what it says in the terminal. You can ask it there to try again.', next: { label: 'Go to the terminal', act: focusTerminal } };
  if (phase === 'done' && activity !== 'working') {
    const open: Open = theme ? 'site' : 'pages';
    return {
      title: theme ? 'The theme is finished' : 'The pages are finished', tone: 'good', icon: 'done',
      note: theme ? 'Look the site over, then read the report for anything left to you.' : "Look the pages over. Claude's report is in the terminal.",
      next: theme || hasPages ? { label: theme ? 'Open site' : 'Open pages', act: () => void window.app.open(open) } : undefined,
    };
  }
  if (activity === 'ended') return { title: theme ? 'The build has stopped' : 'The conversion has stopped', tone: 'quiet', icon: 'stopped', note: 'What is done so far is kept.', next: { label: 'Carry on', act: () => void window.app.resumeBuild(id) } };
  if (activity === 'waiting') return { title: 'Claude has paused', tone: 'quiet', icon: 'pause', note: 'If nothing happens for a while, ask it in the terminal to carry on.' };
  if (phase === 'not-started') return { title: 'Getting ready', tone: 'busy', icon: 'spinner', note: activity === 'starting' ? 'If Claude asks something before it starts, answer in the terminal.' : undefined };
  return { title: theme ? 'Building' : 'Converting', tone: 'busy', icon: 'spinner' };
}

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

function started(iso: string): string {
  const at = new Date(iso);
  const time = at.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return at.toDateString() === new Date().toDateString() ? `Started at ${time}.` : `Started ${at.toLocaleDateString([], { month: 'long', day: 'numeric' })} at ${time}.`;
}

const Mark = ({ state, busy }: { state: string; busy: boolean }) =>
  state === 'done' ? <Icon name="done" className="mark" />
    : state === 'recheck' ? <Icon name="again" className="mark" />
      : <span className={`mark ${state}${busy ? ' spinner' : ''}`} aria-hidden="true" />;

export function BuildScreen({ state, picture }: { state: BuildState; picture: BrowserPicture | null }) {
  const { build, activity, progress } = state;
  const [asking, setAsking] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [large, setLarge] = useState(false);
  const split = useSplit();
  const theme = makesTheme(build.route);
  const status = statusOf(activity, progress.phase, build.route, progress.hasPages, build.id);
  const finished = progress.phase === 'done' && activity !== 'working';
  const busy = activity === 'working' || activity === 'starting';
  const at = ORDER.indexOf(progress.phase);
  const stages = [...(fromFigma(build.route) ? DESIGN : []), ...(sourceOf(build.route) === 'url' ? COPY : []), ...(theme ? THEME : [])].filter(({ phase }) => (phase !== 'kosh' && phase !== 'test-pages') || progress.koshInstalled !== false);
  const step = stages.findIndex(({ phase }) => ORDER.indexOf(phase) === at);
  const built = progress.pages.filter((page) => page.state === 'done').length;
  const opens: { what: Open; label: string; icon: IconName }[] = [
    ...(theme ? [{ what: 'site', label: 'Open site', icon: 'site' }, { what: 'editor', label: 'Open editor', icon: 'editor' }] as const : []),
    ...(progress.hasPages ? [{ what: 'pages', label: theme ? 'Open HTML pages' : 'Open pages', icon: 'pages' }] as const : []),
    ...(progress.hasReport ? [{ what: 'report', label: 'Open report', icon: 'report' }] as const : []),
    { what: 'folder', label: 'Show in Finder', icon: 'folder' },
  ];
  const work = theme ? 'build' : 'conversion';

  // A run that ends by itself leaves nothing to ask about.
  useEffect(() => { if (activity === 'ended') setAsking(false); }, [activity]);
  // The window's title is what the Dock's menu and Mission Control show.
  useEffect(() => { document.title = `${build.siteName}: ${status.title}`; return () => { document.title = 'Neptune'; }; }, [build.siteName, status.title]);

  return (
    <div className="build">
      <aside className="side">
        <section className={`status ${status.tone}`}>
          <p className="name">{build.siteName}</p>
          <div className="headline">
            {status.icon === 'spinner' ? <span className="spinner large" aria-hidden="true" /> : <Icon name={status.icon} className="large" />}
            <h1 role="status">{status.title}</h1>
          </div>
          {status.note && <p className="note">{status.note}</p>}
          <p className="meta">
            {ROUTES.find(({ route }) => route === build.route)!.label}.{' '}
            {step >= 0 && !finished && `Step ${step + 1} of ${stages.length}. `}
            {progress.phase === 'build' && progress.pages.length > 0 && `${built} of ${progress.pages.length} pages done. `}
            {started(build.startedAt)}
          </p>
          {status.next && <button type="button" className="primary" onClick={status.next.act}>{status.next.label}</button>}
        </section>

        <div className="side-scroll">
          <section aria-labelledby="stages-title">
            <h2 id="stages-title">Progress</h2>
            <ol className="stages">
              {stages.map((stage) => {
                const place = ORDER.indexOf(stage.phase);
                const now = at > place ? 'done' : at === place ? 'now' : 'next';
                return (
                  <li key={stage.phase} className={now} aria-current={now === 'now' ? 'step' : undefined}>
                    <Mark state={now} busy={now === 'now' && busy} />
                    <span className="stage">{stage.label}{now === 'done' && <span className="unseen"> (done)</span>}</span>
                    {stage.phase === 'build' && progress.pages.length > 0 && (
                      <ul className="pages">
                        {progress.pages.map((page) => (
                          <li key={page.name} className={page.state}>
                            <Mark state={page.state} busy={page.state === 'building' && busy} />
                            <span>{page.name === 'chrome' ? 'Header and footer' : page.name}</span>
                            <span className={page.state === 'done' ? 'unseen' : 'word'}>{page.state === 'building' && activity === 'ended' ? 'not finished' : PAGE_WORDS[page.state]}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                );
              })}
            </ol>
          </section>
          <section aria-labelledby="open-title">
            <h2 id="open-title">Open</h2>
            <ul className="opens">
              {opens.map(({ what, label, icon }) => <li key={what}><button type="button" onClick={() => void window.app.open(what)}><Icon name={icon} />{label}</button></li>)}
            </ul>
          </section>
        </div>

        <footer>
          {activity === 'ended'
            ? <button type="button" onClick={() => void window.app.leaveBuild()}>Back to start</button>
            : <button type="button" onClick={() => setAsking(true)}>{finished ? 'Close' : 'Stop'}</button>}
        </footer>
      </aside>

      <main className={`work${picture && !hidden ? ' with-picture' : ''}`} style={split.style}>
        {picture && (
          <section className="pane browser" aria-labelledby="browser-title">
            <header>
              <h2 id="browser-title">Claude's browser</h2>
              <p className="caption">{looking(picture)}</p>
              {!hidden && <button type="button" className="plain" onClick={() => setLarge(true)}><Icon name="enlarge" />Enlarge</button>}
              <button type="button" className="plain" aria-expanded={!hidden} onClick={() => setHidden(!hidden)}>{hidden ? 'Show' : 'Hide'}</button>
            </header>
            {!hidden && (
              <div className="shot">
                <img src={`data:image/jpeg;base64,${picture.image}`} alt={`Claude's browser: ${looking(picture)}`} onClick={() => setLarge(true)} />
              </div>
            )}
          </section>
        )}
        {picture && !hidden && <Divider {...split} />}
        <section className={`pane console ${activity}`} aria-labelledby="terminal-title">
          <header>
            <h2 id="terminal-title">Claude Code</h2>
            {activity === 'needs-you' && <p className="callout"><Icon name="ask" />Claude is waiting for your answer. Type it below.</p>}
            {activity === 'error' && <p className="callout"><Icon name="alert" />Claude hit an error. What it says is below.</p>}
          </header>
          <TerminalView key={build.id} name="build" label="Claude Code" />
        </section>
      </main>

      <Sheet open={large && !!picture} title="Claude's browser" onClose={() => setLarge(false)} className="picture">
        {picture && <img src={`data:image/jpeg;base64,${picture.image}`} alt={`Claude's browser: ${looking(picture)}`} />}
        <footer>
          <p className="soft">{picture && looking(picture)}. A new picture comes every 5 seconds when the page has changed.</p>
          <button type="button" className="primary" data-default onClick={() => setLarge(false)}>Done</button>
        </footer>
      </Sheet>

      <Sheet open={asking} title={finished ? 'Close Claude?' : theme ? 'Stop the build?' : 'Stop converting?'} onClose={() => setAsking(false)} className="alert">
        <p>{finished ? `The ${theme ? 'theme stays on the site' : 'pages stay in their folder'}. You can open this run again from Recent runs.`
          : `What is done so far is kept${theme ? ' on the site' : ''}. You can carry on later.`}</p>
        <footer>
          <button type="button" onClick={() => setAsking(false)}>Cancel</button>
          <button type="button" className="primary danger" onClick={() => { setAsking(false); void window.app.stopBuild(); }}>{finished ? 'Close Claude' : theme ? 'Stop the build' : 'Stop converting'}</button>
        </footer>
      </Sheet>
    </div>
  );
}
