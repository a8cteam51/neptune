import { useCallback, useEffect, useState, type DragEvent } from 'react';
import { fromFigma, makesTheme, type Answers, type Check, type Design, type DesignResult, type FixState, type Output, type Question, type RecentBuild, type Route, type Site } from '@shared/types';
import { reason } from './App';
import { Checks } from './Checks';
import { Questions } from './Questions';

const NEW = 'new';
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const ROUTES: { route: Route; label: string; title: string }[] = [
  { route: 'html-to-theme', label: 'HTML to theme', title: 'Turn HTML into a block theme' },
  { route: 'fig-to-html', label: 'Figma to HTML', title: 'Turn a Figma file into HTML' },
  { route: 'fig-to-theme', label: 'Figma to theme', title: 'Turn a Figma file into a block theme' },
];
const PHASES: Record<RecentBuild['phase'], string> = {
  'not-started': 'Not started', read: 'Reading the Figma file', write: 'Writing pages', notes: 'Writing the design notes', 'test-pages': 'Testing the pages', blueprint: 'Planning', foundation: 'Setting up styles', build: 'Building pages', verify: 'Comparing', kosh: 'Testing', done: 'Finished',
};

export function StartScreen({ fix }: { fix: FixState | null }) {
  const [route, setRoute] = useState<Route>('html-to-theme');
  const [checks, setChecks] = useState<Check[] | null>(null);
  const [sites, setSites] = useState<Site[]>([]);
  const [recent, setRecent] = useState<RecentBuild[]>([]);
  const [design, setDesign] = useState<Design | null>(null);
  const [frames, setFrames] = useState('');
  const [exports, setExports] = useState('');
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

  const take = (result: DesignResult | null) => {
    if (!result) return;
    if (!result.ok) { setError(result.error); return; }
    setError('');
    const { kind, dir, name } = result.design;
    // What was given says what it can become.
    if ((kind === 'figma') !== fromFigma(route)) setRoute(kind === 'figma' ? 'fig-to-theme' : 'html-to-theme');
    setDesign(result.design);
    setSiteName(name);
    setExports('');
    setOutput(null);
    if (kind === 'figma') void window.app.output(dir).then(setOutput);
  };
  const choose = (next: Route) => {
    setRoute(next);
    setError('');
    if (design && (design.kind === 'figma') !== fromFigma(next)) setDesign(null);
  };
  const figma = fromFigma(route);
  const theme = makesTheme(route);
  const drop = async (event: DragEvent) => {
    event.preventDefault();
    setOver(false);
    const file = event.dataTransfer.files[0];
    if (file) take(await window.app.inspectDesign(window.app.pathForFile(file)));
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
  const canStart = ready && design && !starting && !fix?.running
    && (theme ? (chosen ? !chosen.tooOld : siteName.trim() !== '') && questions.every(({ key, usual }) => answers[key] !== '' || usual === '') : output !== null);
  const start = () => begin(!theme ? 'Starting…' : chosen ? 'Starting the site…' : 'Making the site…', () => window.app.startBuild({
    route, designDir: design!.dir, notes, auto, answers: theme ? answers : {},
    site: !theme ? { output: output!.dir } : chosen ? { path: chosen.path } : { create: siteName.trim() },
    ...(figma ? { figma: { frames, exports } } : {}),
  }));

  return (
    <div className="start">
      <main>
        <h1>{ROUTES.find((item) => item.route === route)!.title}</h1>
        <fieldset className="routes" disabled={!!starting}>
          <legend className="unseen">What to make</legend>
          {ROUTES.map((item) => (
            <label key={item.route}><input type="radio" name="route" value={item.route} checked={route === item.route} onChange={() => choose(item.route)} /><span>{item.label}</span></label>
          ))}
        </fieldset>
        {design ? (
          <div className="design">
            <div>
              <strong>{design.name}</strong>
              {design.kind === 'html' && <p>{[count(design.pages.length, 'page'), count(design.stylesheets, 'stylesheet'), count(design.images, 'image')].join(', ')}{design.isPackage ? ', with design notes' : ''}</p>}
              <p className="path">{design.shown}</p>
              {design.kind === 'html' && <p className="pages">{design.pages.slice(0, 8).join(', ')}{design.pages.length > 8 ? ` and ${design.pages.length - 8} more` : ''}</p>}
            </div>
            <button disabled={!!starting} onClick={() => setDesign(null)}>Change</button>
          </div>
        ) : (
          <div className={`drop${over ? ' over' : ''}`} onDragOver={(event) => { event.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(event) => void drop(event)}>
            <p>{figma ? 'Drop a .fig file here' : 'Drop a folder of HTML files here'}</p>
            <button onClick={() => void window.app.pickDesign(route).then(take)}>{figma ? 'Choose a file…' : 'Choose a folder…'}</button>
            {figma && <small>In Figma: File → Save local copy</small>}
          </div>
        )}

        {design && (
          <form onSubmit={(event) => { event.preventDefault(); if (canStart) void start(); }}>
            {figma && (
              <>
                <label htmlFor="frames">What to convert</label>
                <input id="frames" value={frames} disabled={!!starting} placeholder="Everything marked ready for development" aria-describedby="frames-hint" onChange={(event) => setFrames(event.target.value)} />
                <p className="hint" id="frames-hint">Name pages or frames as they are in Figma. In the first few minutes Claude shows what it found and may ask you to choose.</p>
                <label id="exports">Frames exported from Figma as PNG <span className="quiet">(optional)</span></label>
                <div className="picked" role="group" aria-labelledby="exports">
                  <span className="path">{exports || 'None'}</span>
                  {exports && <button type="button" className="text" disabled={!!starting} onClick={() => setExports('')}>Remove</button>}
                  <button type="button" disabled={!!starting} onClick={() => void window.app.pickFolder('Choose the folder of PNG exports').then((path) => { if (path) setExports(path); })}>Choose…</button>
                </div>
                <p className="hint">At 1x. Claude checks its pages against them. Without them, it draws each frame from the file.</p>
              </>
            )}
            {!theme && output && (
              <>
                <label id="output">Where the pages go</label>
                <div className="picked" role="group" aria-labelledby="output">
                  <span className="path">{output.shown}</span>
                  <button type="button" disabled={!!starting} onClick={() => void window.app.pickFolder('Choose where the folder of pages goes').then((path) => { if (path) void window.app.output(design.dir, path).then(setOutput); })}>Choose…</button>
                </div>
                {output.hasPages && <p className="hint">This folder has pages from an earlier run. Claude adds to them.</p>}
              </>
            )}
            {theme && <><label htmlFor="site">Studio site</label>
            <select id="site" value={site} disabled={!!starting} onChange={(event) => setSite(event.target.value)}>
              <option value={NEW}>Make a new site</option>
              {sites.map((item) => <option key={item.path} value={item.path}>{item.name}{item.build ? ' (has a build)' : ''}</option>)}
            </select>
            {!chosen && <><label htmlFor="name">Site name</label><input id="name" value={siteName} disabled={!!starting} onChange={(event) => setSiteName(event.target.value)} /></>}
            {chosen?.tooOld && <p className="attention hint">This site runs WordPress {chosen.wordpress}. Update it to 7.2 or later first.</p>}
            {chosen && !chosen.tooOld && <p className="hint">The build adds a theme, pages and images to this site, and can replace pages it already has.{chosen.build ? ' It already holds a build: Claude will ask what to do with it.' : ''}</p>}
            <Questions questions={questions} answers={answers} disabled={!!starting} onAnswer={(key, value) => setAnswers({ ...answers, [key]: value })} /></>}
            <label htmlFor="notes">{figma ? 'What the designer or client said that is not in the file' : 'Anything Claude should know'} <span className="quiet">(optional)</span></label>
            <textarea id="notes" rows={3} value={notes} disabled={!!starting} onChange={(event) => setNotes(event.target.value)} />
            <label className="tick"><input type="checkbox" checked={auto} disabled={!!starting} onChange={(event) => setAuto(event.target.checked)} /><span>Let Claude work without asking about routine steps<small>Uses Claude Code's auto mode. Without it, the build waits for you at each command.</small></span></label>
            <div className="row">
              <button className="primary" type="submit" disabled={!canStart}>{starting ?? (theme ? 'Start the build' : 'Start converting')}</button>
              <span className="quiet">{ready ? (theme ? 'This can take a few hours. Keep the Mac plugged in.' : 'This can take a while. Keep the Mac plugged in.') : 'Finish setting up this Mac first.'}</span>
            </div>
          </form>
        )}
        {error && <p className="error" role="alert">{error}</p>}

        {recent.length > 0 && (
          <section className="recent">
            <h2>Recent builds</h2>
            <ul>
              {recent.map((item) => (
                <li key={item.id}>
                  <div><strong>{item.siteName}</strong><p>{item.exists ? PHASES[item.phase] : makesTheme(item.route) ? 'The site is gone' : 'The folder is gone'} ({ROUTES.find(({ route }) => route === item.route)!.label})</p></div>
                  <button className="text" disabled={!!starting} onClick={() => void window.app.forget(item.id).then(window.app.recent).then(setRecent)}>Remove from list</button>
                  {item.exists && <button disabled={!readyFor(item.route) || !!starting} onClick={() => void begin('Opening…', () => window.app.resumeBuild(item.id))}>{item.phase === 'done' ? 'Open' : 'Carry on'}</button>}
                </li>
              ))}
            </ul>
          </section>
        )}
      </main>
      <Checks checks={checks && neededFor(route)} fix={fix} onAgain={() => { setChecks(null); void look(); }} />
    </div>
  );
}
