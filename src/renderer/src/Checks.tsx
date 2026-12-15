import { useState } from 'react';
import type { Check, FixState } from '@shared/types';
import { TerminalView } from './TerminalView';

const WORDS = { ok: 'Ready', missing: 'Needed', old: 'Update', optional: 'Optional', confirm: 'Check' };

export function Checks({ checks, fix, onAgain, onConfirm }: { checks: Check[] | null; fix: FixState | null; onAgain(): void; onConfirm(done: boolean): void }) {
  const [all, setAll] = useState(false);
  if (!checks) return <section className="checks"><h2>This Mac</h2><p className="quiet">Checking…</p></section>;

  const open = checks.filter((check) => check.state !== 'ok');
  const blocked = open.filter((check) => check.state === 'missing' || check.state === 'confirm').length;
  const shown = all ? checks : open;
  return (
    <section className="checks">
      <h2>This Mac</h2>
      <p className={blocked ? 'attention' : 'good'} role="status">{blocked ? `${blocked} ${blocked === 1 ? 'thing' : 'things'} to set up first` : 'Ready to build'}</p>
      <ul>
        {shown.map((check) => (
          <li key={check.id} className={check.state}>
            <div className="line"><strong>{check.label}</strong><span className="state">{WORDS[check.state]}</span></div>
            <p>{check.detail}</p>
            {(check.fix || check.link || check.id === 'chrome-extension') && check.state !== 'ok' && (
              <div className="row">
                {check.fix && <button disabled={fix?.running} title={check.fix.command} onClick={() => void window.app.runFix(check.id)}>{check.fix.label}</button>}
                {check.link && <button onClick={() => void window.app.openLink(check.link!.url)}>{check.link.label}</button>}
                {check.state === 'confirm' && <button onClick={() => onConfirm(true)}>I've done this</button>}
              </div>
            )}
            {check.id === 'chrome-extension' && check.state === 'ok' && <button className="text" onClick={() => onConfirm(false)}>Not set up after all</button>}
          </li>
        ))}
      </ul>
      {fix && (
        <div className="fix">
          <p><code>{fix.command}</code></p>
          <TerminalView key={fix.command} name="fix" label="Set-up command" />
          <div className="row">
            <span className="quiet">{fix.running ? 'Running…' : fix.exitCode === 0 ? 'Done' : 'That did not work. What it said is above.'}</span>
            <button onClick={() => void window.app.closeFix()}>{fix.running ? 'Cancel' : 'Close'}</button>
          </div>
        </div>
      )}
      <div className="row">
        <button className="text" onClick={onAgain}>Check again</button>
        <button className="text" aria-expanded={all} onClick={() => setAll(!all)}>{all ? 'Show less' : 'Show everything'}</button>
      </div>
    </section>
  );
}
