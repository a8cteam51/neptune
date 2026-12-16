import { useCallback, useEffect, useState, type DragEvent } from 'react';
import { makesTheme, sourceOf, type Answers, type Check, type Design, type DesignResult, type FixState, type LiveAnswers, type Output, type Question, type RecentBuild, type Route, type Site } from '@shared/types';
import { reason } from './App';
import { count, FixSheet, MacButton, MacSheet, SetupNeeded } from './Checks';
import { Icon, SOURCE_ICON } from './Icons';
import { Questions } from './Questions';

const NEW = 'new';
export const ROUTES: { route: Route; label: string; ask: string; does: string }[] = [
  { route: 'html-to-theme', label: 'HTML to theme', ask: 'Drop a folder of HTML pages', does: 'Claude turns it into a WordPress block theme on a Studio site.' },
  { route: 'url-to-theme', label: 'URL to theme', ask: 'Enter the address of a site', does: 'Claude copies its pages to this Mac, then rebuilds them as a WordPress block theme on a Studio site.' },
  { route: 'fig-to-html', label: 'Figma to HTML', ask: 'Drop a Figma file', does: 'Claude writes HTML pages and design notes from it, in a folder.' },
  { route: 'fig-to-theme', label: 'Figma to theme', ask: 'Drop a Figma file', does: 'Claude writes HTML pages from it, then turns them into a block theme on a Studio site.' },
];
const labelOf = (route: Route) => ROUTES.find((item) => item.route === route)!.label;
const AT: Record<RecentBuild['phase'], string> = {
  'not-started': 'Not started', read: 'Stopped while reading the Figma file', write: 'Stopped while writing the pages', notes: 'Stopped while writing the design notes',
  'test-pages': 'Stopped while testing the pages', copy: "Stopped while copying the site's pages", blueprint: 'Stopped while planning the theme', foundation: 'Stopped while setting up styles', build: 'Stopped while building the pages',
  verify: 'Stopped while comparing with the design', kosh: 'Stopped while testing', done: 'Finished',
};

export function StartScreen({ fix }: { fix: FixState | null }) {
  const [route, setRoute] = useState<Route>('html-to-theme');
  const [checks, setChecks] = useState<Check[] | null>(null);
  const [mac, setMac] = useState(false);
  const [sites, setSites] = useState<Site[]>([]);
  const [recent, setRecent] = useState<RecentBuild[]>([]);
  const [design, setDesign] = useState<Design | null>(null);
  const [frames, setFrames] = useState('');
  const [address, setAddress] = useState('');
  const [finding, setFinding] = useState(false);
  const [live, setLive] = useState<LiveAnswers>({ pages: '', fonts: 'stand-in', faults: 'fix' });
  const [output, setOutput] = useState<Output | null>(null);
  const [site, setSite] = useState(NEW);
  const [siteName, setSiteName] = useState('');
  const [questions, setQuestions] = useState<Question[]>([]);
  const [answers, setAnswers] = useState<Answers>({});
  const [notes, setNotes] = useState('');
  const [auto, setAuto] = useState(true);
  const [over, setOver] = useState(false);
  const [starting, setStarting] = useState<string | null>(null);
  const [error, setError] = useState('');

  const look = useCallback(async () => {
    setChecks(await window.app.checks());
    setSites(await window.app.sites().catch(() => []));
    // Asked again after each check, because updating the plugin can change them. What was answered meanwhile stays.
    const asked = await window.app.questions();
    setQuestions(asked);
    setAnswers((now) => Object.fromEntries(asked.map(({ key, value }) => [key, now[key] ?? value])));
  }, []);
  useEffect(() => { void look(); void window.app.recent().then(setRecent); }, [look]);
  // A fix that worked changes what the checks say.
  useEffect(() => { if (fix && !fix.running && fix.exitCode === 0) void look(); }, [fix, look]);
  const again = () => { setChecks(null); void look(); };

  const take = (result: DesignResult | null) => {
    if (!result) return;
    if (!result.ok) { setError(result.error); return; }
    setError('');
    const { kind, dir, name } = result.design;
    // What was given says what it can become.
    if (kind !== sourceOf(route)) setRoute(kind === 'figma' ? 'fig-to-theme' : 'html-to-theme');
    setDesign(result.design);
    setSiteName(name);
    setOutput(null);
    if (kind === 'figma') void window.app.output(dir).then(setOutput);
  };
  const choose = (next: Route) => {
    setRoute(next);
    setError('');
    if (design && design.kind !== sourceOf(next)) setDesign(null);
  };
  const find = async () => {
    setError('');
    setFinding(true);
    try { take(await window.app.inspectAddress(address)); } catch (problem) { setError(reason(problem)); } finally { setFinding(false); }
  };
  const source = sourceOf(route);
  const figma = source === 'figma';
  const theme = makesTheme(route);
  // A design can be dropped anywhere on the window, and replaces the one chosen.
  const dragging = (event: DragEvent) => { event.preventDefault(); if (!starting && !finding && event.dataTransfer.types.includes('Files')) setOver(true); };
  const drop = async (event: DragEvent) => {
    event.preventDefault();
    setOver(false);
    const file = event.dataTransfer.files[0];
    if (file && !starting && !finding) take(await window.app.inspectDesign(window.app.pathForFile(file)));
  };
  const begin = async (words: string, work: () => Promise<void>) => {
    setError('');
    setStarting(words);
    try { await work(); } catch (problem) { setError(reason(problem)); setStarting(null); void look(); }
  };

  const neededFor = (which: Route) => (checks ?? []).filter((check) => !check.routes || check.routes.includes(which));
  const readyFor = (which: Route) => checks !== null && !neededFor(which).some((check) => check.state === 'missing');
  const ready = readyFor(route);
  const chosen = sites.find((item) => item.path === site);
  const unanswered = questions.some(({ key, usual }) => answers[key] === '' && usual !== '');
  // Why Start is held back, if it is.
  const held = !checks ? 'Checking this Mac…' : !ready ? 'Set up this Mac first.'
    : !theme ? (output ? '' : 'Finding where the pages go…')
      : chosen?.tooOld ? "Choose another site, or update this one's WordPress first."
        : !chosen && !siteName.trim() ? 'Give the new site a name.' : unanswered ? 'Answer each choice for the theme.' : '';
  const canStart = design && !held && !starting && !fix?.running;
  const start = () => begin(!theme ? 'Starting…' : chosen ? 'Starting the site…' : 'Making the site…', () => window.app.startBuild({
    route, designDir: design!.dir, notes, auto, answers: theme ? answers : {},
    site: !theme ? { output: output!.dir } : chosen ? { path: chosen.path } : { create: siteName.trim() },
    ...(figma ? { figma: { frames } } : source === 'url' ? { live } : {}),
  }));
  const { ask, does } = ROUTES.find((item) => item.route === route)!;

  return (
    <div className="start" onDragEnter={dragging} onDragOver={dragging} onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setOver(false); }} onDrop={(event) => void drop(event)}>
      <header className="toolbar">
        <fieldset className="routes" disabled={!!starting || finding}>
          <legend className="unseen">What to make</legend>
          {ROUTES.map((item) => (
            <label key={item.route}><input type="radio" name="route" value={item.route} checked={route === item.route} onChange={() => choose(item.route)} /><span>{item.label}</span></label>
          ))}
        </fieldset>
        <MacButton checks={checks && neededFor(route)} onOpen={() => setMac(true)} />
      </header>

      <form className="body" onSubmit={(event) => { event.preventDefault(); if (canStart) void start(); else if (!design && source === 'url' && address.trim() && !finding) void find(); }}>
        <div className="scroll">
          <div className={`column${design ? '' : ' empty'}`}>
            <h1 className="unseen">Start a run</h1>
            {checks && <SetupNeeded checks={neededFor(route)} fix={fix} onAgain={again} />}

            {design ? (
              <div className="design">
                <Icon name={SOURCE_ICON[design.kind]} className="large" />
                <div className="what">
                  <strong>{design.name}</strong>
                  {design.kind === 'html' && <p>{[count(design.pages.length, 'page'), count(design.stylesheets, 'stylesheet'), count(design.images, 'image')].join(', ')}{design.isPackage ? ', with design notes' : ''}</p>}
                  {design.kind === 'html' && <p className="soft">{design.pages.slice(0, 6).join(', ')}{design.pages.length > 6 ? ` and ${design.pages.length - 6} more` : ''}</p>}
                  <p className="path">{design.shown}</p>
                </div>
                <button type="button" disabled={!!starting} onClick={() => setDesign(null)}>Change</button>
              </div>
            ) : source === 'url' ? (
              <div className="drop typed">
                <Icon name="site" className="large" />
                <h2><label htmlFor="address">{ask}</label></h2>
                <p>{does}</p>
                <div className="address">
                  <input id="address" value={address} disabled={finding} placeholder="example.com" spellCheck={false} autoFocus aria-describedby="address-hint" onChange={(event) => setAddress(event.target.value)} />
                  <button type="submit" disabled={!address.trim() || finding}>{finding ? 'Looking…' : 'Continue'}</button>
                </div>
                <p className="soft" id="address-hint">Use a site you own, or have permission to rebuild.</p>
              </div>
            ) : (
              <div className="drop">
                <Icon name={SOURCE_ICON[source]} className="large" />
                <h2>{ask}</h2>
                <p>{does}</p>
                <button type="button" onClick={() => void window.app.pickDesign(route).then(take)}>{figma ? 'Choose a file…' : 'Choose a folder…'}</button>
                {figma && <p className="soft">In Figma: File → Save local copy</p>}
              </div>
            )}

            {design && figma && (
              <section aria-labelledby="figma-title">
                <h2 id="figma-title">From the Figma file</h2>
                <div className="group">
                  <div className="row">
                    <label htmlFor="frames">What to convert</label>
                    <input id="frames" value={frames} disabled={!!starting} placeholder="Everything marked ready" aria-describedby="frames-hint" onChange={(event) => setFrames(event.target.value)} />
                    <p className="hint" id="frames-hint">Name pages or frames as they are in Figma. In its first few minutes Claude shows what it found and may ask you to choose, so stay until it has.</p>
                  </div>
                  {!theme && output && (
                    <div className="row" role="group" aria-labelledby="output">
                      <span className="label" id="output">Where the pages go</span>
                      <div className="control picked">
                        <span className="path">{output.shown}</span>
                        <button type="button" disabled={!!starting} onClick={() => void window.app.pickFolder('Choose where the folder of pages goes').then((path) => { if (path) void window.app.output(design.dir, path).then(setOutput); })}>Choose…</button>
                      </div>
                      {output.hasPages && <p className="hint">This folder has pages from an earlier run. Claude adds to them.</p>}
                    </div>
                  )}
                </div>
              </section>
            )}

            {design && source === 'url' && (
              <section aria-labelledby="live-title">
                <h2 id="live-title">From the live site</h2>
                <div className="group">
                  <div className="row">
                    <label htmlFor="pages">Pages to rebuild</label>
                    <input id="pages" value={live.pages} disabled={!!starting} placeholder="Let me choose from a list" aria-describedby="pages-hint" onChange={(event) => setLive({ ...live, pages: event.target.value })} />
                    <p className="hint" id="pages-hint">Such as: home, about, the blog and one post. Left empty, Claude lists what the site has and asks you in its first few minutes, so stay until it has.</p>
                  </div>
                  <div className="row">
                    <label htmlFor="fonts">Paid fonts</label>
                    <select id="fonts" value={live.fonts} disabled={!!starting} aria-describedby="fonts-hint" onChange={(event) => setLive({ ...live, fonts: event.target.value as LiveAnswers['fonts'] })}>
                      <option value="stand-in">Use the closest free font</option>
                      <option value="copy">Copy them: I have the licence</option>
                    </select>
                    <p className="hint" id="fonts-hint">Free fonts, such as Google's, are copied either way.</p>
                  </div>
                  <div className="row">
                    <label htmlFor="faults">Faults in the original</label>
                    <select id="faults" value={live.faults} disabled={!!starting} aria-describedby="faults-hint" onChange={(event) => setLive({ ...live, faults: event.target.value as LiveAnswers['faults'] })}>
                      <option value="fix">Fix them</option>
                      <option value="copy">Copy the site exactly</option>
                    </select>
                    <p className="hint" id="faults-hint">Broken markup, styles that clash and gaps in accessibility. The report lists what was fixed.</p>
                  </div>
                </div>
              </section>
            )}

            {design && theme && (
              <section aria-labelledby="site-title">
                <h2 id="site-title">Site</h2>
                <div className="group">
                  <div className="row">
                    <label htmlFor="site">Studio site</label>
                    <select id="site" value={site} disabled={!!starting} onChange={(event) => setSite(event.target.value)}>
                      <option value={NEW}>Make a new site</option>
                      {sites.map((item) => <option key={item.path} value={item.path}>{item.name}{item.build ? ' (has a build)' : ''}</option>)}
                    </select>
                  </div>
                  {!chosen && <div className="row"><label htmlFor="name">Site name</label><input id="name" value={siteName} disabled={!!starting} onChange={(event) => setSiteName(event.target.value)} /></div>}
                </div>
                {chosen?.tooOld && <p className="note attention"><Icon name="alert" />This site runs WordPress {chosen.wordpress}. Update it to 7.2 or later first.</p>}
                {chosen && !chosen.tooOld && <p className="note">The build adds a theme, pages and images to this site, and can replace pages it already has.{chosen.build ? ' It already holds a build: Claude will ask what to do with it.' : ''}</p>}
              </section>
            )}

            {design && theme && questions.length > 0 && (
              <section aria-labelledby="choices-title">
                <h2 id="choices-title">Choices for the theme</h2>
                <div className="group">
                  <Questions questions={questions} answers={answers} disabled={!!starting} onAnswer={(key, value) => setAnswers({ ...answers, [key]: value })} />
                </div>
              </section>
            )}

            {design && (
              <section aria-label="For Claude">
                <div className="group">
                  <div className="row stacked">
                    <label htmlFor="notes">{figma ? 'What the designer or client said that is not in the file' : 'Anything Claude should know'} <span className="soft">(optional)</span></label>
                    <textarea id="notes" rows={3} value={notes} disabled={!!starting} onChange={(event) => setNotes(event.target.value)} />
                  </div>
                  <label className="row tick">
                    <input type="checkbox" checked={auto} disabled={!!starting} onChange={(event) => setAuto(event.target.checked)} />
                    <span>Let Claude work without asking about routine steps<span className="hint">Uses Claude Code's auto mode. Without it, the {theme ? 'build' : 'conversion'} waits for you at each command.</span></span>
                  </label>
                </div>
              </section>
            )}

            {!design && error && <p className="error" role="alert"><Icon name="alert" />{error}</p>}

            {!design && recent.length > 0 && (
              <section className="recent" aria-labelledby="recent-title">
                <h2 id="recent-title">Recent runs</h2>
                <ul className="group">
                  {recent.map((item) => (
                    <li key={item.id} className={item.exists ? '' : 'gone'}>
                      <Icon name={item.exists ? SOURCE_ICON[sourceOf(item.route)] : 'alert'} />
                      <div className="what">
                        <strong>{item.siteName}</strong>
                        <p>{labelOf(item.route)}. {item.exists ? `${AT[item.phase]}.` : `The ${makesTheme(item.route) ? 'site' : 'folder'} is gone: it was moved or deleted.`}
                          {item.exists && checks && !readyFor(item.route) && ` Set up this Mac for ${labelOf(item.route)} first.`}</p>
                      </div>
                      <button type="button" className="plain quiet" aria-label={`Remove ${item.siteName} from the list`} disabled={!!starting} onClick={() => void window.app.forget(item.id).then(window.app.recent).then(setRecent)}>Remove</button>
                      {item.exists && (
                        <button type="button" aria-label={`${item.phase === 'done' ? 'Open' : 'Carry on with'} ${item.siteName}`} disabled={!readyFor(item.route) || !!starting} onClick={() => void begin('Opening…', () => window.app.resumeBuild(item.id))}>
                          {item.phase === 'done' ? 'Open' : 'Carry on'}
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        </div>

        {design && (
          <footer className="bar">
            {error ? <p className="error" role="alert"><Icon name="alert" />{error}</p>
              : <p className="soft" role="status">{held || (starting ? '' : theme ? 'This can take a few hours. Keep the Mac plugged in.' : 'This can take a while. Keep the Mac plugged in.')}</p>}
            <button className="primary" type="submit" disabled={!canStart}>{starting ?? (theme ? 'Start the build' : 'Start converting')}</button>
          </footer>
        )}
      </form>

      {over && <div className="drop-cover" aria-hidden="true"><p>Drop to use this design</p></div>}
      <MacSheet open={mac} run={labelOf(route)} checks={checks && neededFor(route)} fix={fix} onAgain={again} onClose={() => setMac(false)} />
      <FixSheet fix={fix} />
    </div>
  );
}
