import { useCallback, useEffect, useState, type DragEvent } from 'react';
import type { Answers, Check, Design, DesignResult, FixState, Question, RecentBuild, Site } from '@shared/types';
import { reason } from './App';
import { Checks } from './Checks';
import { Questions } from './Questions';

const NEW = 'new';
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const PHASES: Record<RecentBuild['phase'], string> = {
  'not-started': 'Not started', blueprint: 'Planning', foundation: 'Setting up styles', build: 'Building pages', verify: 'Comparing', kosh: 'Testing', done: 'Finished',
};

export function StartScreen({ fix }: { fix: FixState | null }) {
  const [checks, setChecks] = useState<Check[] | null>(null);
  const [sites, setSites] = useState<Site[]>([]);
  const [recent, setRecent] = useState<RecentBuild[]>([]);
  const [design, setDesign] = useState<Design | null>(null);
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
    setDesign(result.design);
    setSiteName(result.design.name);
  };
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

  const ready = checks !== null && !checks.some((check) => check.state === 'missing' || check.state === 'confirm');
  const chosen = sites.find((item) => item.path === site);
  const canStart = ready && design && !starting && !fix?.running && (chosen ? !chosen.tooOld : siteName.trim() !== '') && questions.every(({ key, usual }) => answers[key] !== '' || usual === '');
  const start = () => begin(chosen ? 'Starting the site…' : 'Making the site…', () =>
    window.app.startBuild({ designDir: design!.dir, site: chosen ? { path: chosen.path } : { create: siteName.trim() }, notes, answers, auto }));

  return (
    <div className="start">
      <main>
        <h1>Turn HTML into a block theme</h1>
        {design ? (
          <div className="design">
            <div>
              <strong>{design.name}</strong>
              <p>{[count(design.pages.length, 'page'), count(design.stylesheets, 'stylesheet'), count(design.images, 'image')].join(', ')}{design.isPackage ? ', with design notes' : ''}</p>
              <p className="path">{design.shown}</p>
              <p className="pages">{design.pages.slice(0, 8).join(', ')}{design.pages.length > 8 ? ` and ${design.pages.length - 8} more` : ''}</p>
            </div>
            <button disabled={!!starting} onClick={() => setDesign(null)}>Change</button>
          </div>
        ) : (
          <div className={`drop${over ? ' over' : ''}`} onDragOver={(event) => { event.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(event) => void drop(event)}>
            <p>Drop a folder of HTML files here</p>
            <button onClick={() => void window.app.pickDesign().then(take)}>Choose a folder…</button>
          </div>
        )}

        {design && (
          <form onSubmit={(event) => { event.preventDefault(); if (canStart) void start(); }}>
            <label htmlFor="site">Studio site</label>
            <select id="site" value={site} disabled={!!starting} onChange={(event) => setSite(event.target.value)}>
              <option value={NEW}>Make a new site</option>
              {sites.map((item) => <option key={item.path} value={item.path}>{item.name}{item.build ? ' (has a build)' : ''}</option>)}
            </select>
            {!chosen && <><label htmlFor="name">Site name</label><input id="name" value={siteName} disabled={!!starting} onChange={(event) => setSiteName(event.target.value)} /></>}
            {chosen?.tooOld && <p className="attention hint">This site runs WordPress {chosen.wordpress}. Update it to 7.2 or later first.</p>}
            {chosen && !chosen.tooOld && <p className="hint">The build adds a theme, pages and images to this site, and can replace pages it already has.{chosen.build ? ' It already holds a build: Claude will ask what to do with it.' : ''}</p>}
            <Questions questions={questions} answers={answers} disabled={!!starting} onAnswer={(key, value) => setAnswers({ ...answers, [key]: value })} />
            <label htmlFor="notes">Anything Claude should know <span className="quiet">(optional)</span></label>
            <textarea id="notes" rows={3} value={notes} disabled={!!starting} onChange={(event) => setNotes(event.target.value)} />
            <label className="tick"><input type="checkbox" checked={auto} disabled={!!starting} onChange={(event) => setAuto(event.target.checked)} /><span>Let Claude work without asking about routine steps<small>Uses Claude Code's auto mode. Without it, the build waits for you at each command.</small></span></label>
            <div className="row">
              <button className="primary" type="submit" disabled={!canStart}>{starting ?? 'Start the build'}</button>
              <span className="quiet">{ready ? 'This can take a few hours. Keep Chrome open and the Mac plugged in.' : 'Finish setting up this Mac first.'}</span>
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
                  <div><strong>{item.siteName}</strong><p>{item.exists ? PHASES[item.phase] : 'The site is gone'}</p></div>
                  <button className="text" disabled={!!starting} onClick={() => void window.app.forget(item.id).then(window.app.recent).then(setRecent)}>Remove from list</button>
                  {item.exists && <button disabled={!ready || !!starting} onClick={() => void begin('Opening…', () => window.app.resumeBuild(item.id))}>{item.phase === 'done' ? 'Open' : 'Carry on'}</button>}
                </li>
              ))}
            </ul>
          </section>
        )}
      </main>
      <Checks checks={checks} fix={fix} onAgain={() => { setChecks(null); void look(); }} onConfirm={(done) => void window.app.confirmExtension(done).then(look)} />
    </div>
  );
}
