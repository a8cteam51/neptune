import type { Check, FixState } from '@shared/types';
import { Icon, type IconName } from './Icons';
import { Sheet } from './Sheet';
import { TerminalView } from './TerminalView';

export const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
// Each state has its own icon shape, and its words are the heading over it.
const STATES: { state: Check['state']; group: string; icon: IconName }[] = [
  { state: 'missing', group: 'Needed', icon: 'alert' },
  { state: 'old', group: 'Updates', icon: 'update' },
  { state: 'optional', group: 'Optional', icon: 'optional' },
  { state: 'ok', group: 'Ready', icon: 'done' },
];
const of = (state: Check['state']) => STATES.find((item) => item.state === state)!;
const missing = (checks: Check[]) => checks.filter((check) => check.state === 'missing');

/** One thing a run needs, with the command its button would run, shown before it runs. */
function CheckRow({ check, busy }: { check: Check; busy: boolean }) {
  const { icon } = of(check.state);
  const open = check.state !== 'ok';
  return (
    <li className={`check ${check.state}`}>
      <Icon name={icon} />
      <div className="what">
        <p><strong>{check.label}</strong></p>
        <p className="detail">{check.detail}</p>
        {open && check.fix && <code className="command">{check.fix.command}</code>}
      </div>
      {open && (check.fix || check.link) && (
        <div className="buttons">
          {check.fix && <button type="button" disabled={busy} onClick={() => void window.app.runFix(check.id)}>{check.fix.label}</button>}
          {check.link && <button type="button" onClick={() => void window.app.openLink(check.link!.url)}>{check.link.label}</button>}
        </div>
      )}
    </li>
  );
}

/** What stops the chosen run from starting, at the top of the start screen. Nothing when nothing does. */
export function SetupNeeded({ checks, fix, onAgain }: { checks: Check[]; fix: FixState | null; onAgain(): void }) {
  const blocking = missing(checks);
  if (!blocking.length) return null;
  return (
    <section className="setup" aria-labelledby="setup-title">
      <header>
        <h2 id="setup-title">{count(blocking.length, 'thing')} to set up first</h2>
        <button type="button" className="plain" onClick={onAgain}>Check again</button>
      </header>
      <ul className="group">{blocking.map((check) => <CheckRow key={check.id} check={check} busy={!!fix?.running} />)}</ul>
    </section>
  );
}

/** The toolbar's word on this Mac, which opens everything. */
export function MacButton({ checks, onOpen }: { checks: Check[] | null; onOpen(): void }) {
  if (!checks) return <button type="button" className="this-mac" disabled><span className="spinner" aria-hidden="true" />Checking this Mac…</button>;
  const blocking = missing(checks).length;
  const updates = checks.filter((check) => check.state === 'old').length;
  const [icon, words, tone]: [IconName, string, string] = blocking ? ['alert', `${count(blocking, 'thing')} to set up`, 'attention']
    : updates ? ['update', `${count(updates, 'update')} for this Mac`, 'accent'] : ['done', 'This Mac is ready', 'good'];
  return <button type="button" className={`this-mac ${tone}`} aria-haspopup="dialog" aria-label={blocking || updates ? `This Mac: ${words}` : undefined} onClick={onOpen}><Icon name={icon} />{words}</button>;
}

/** Everything the chosen run needs or can use, ready or not. */
export function MacSheet({ open, run, checks, fix, onAgain, onClose }: { open: boolean; run: string; checks: Check[] | null; fix: FixState | null; onAgain(): void; onClose(): void }) {
  const blocking = checks ? missing(checks).length : 0;
  return (
    <Sheet open={open} title="This Mac" onClose={onClose} className="mac-sheet">
      <p className="lead" role="status">{!checks ? 'Checking…' : blocking ? `${count(blocking, 'thing')} to set up before ${run} can start.` : `Everything ${run} needs is here.`}</p>
      <div className="sheet-body">
        {checks && STATES.map(({ state, group }) => {
          const items = checks.filter((check) => check.state === state);
          return items.length > 0 && (
            <section key={state}>
              <h3>{group}</h3>
              <ul className="group">{items.map((check) => <CheckRow key={check.id} check={check} busy={!!fix?.running} />)}</ul>
            </section>
          );
        })}
      </div>
      <footer>
        <button type="button" disabled={!checks} onClick={onAgain}>Check again</button>
        <button type="button" className="primary" data-default onClick={onClose}>Done</button>
      </footer>
    </Sheet>
  );
}

/** A check's command, running in a terminal the person can see and type in. */
export function FixSheet({ fix }: { fix: FixState | null }) {
  const close = () => void window.app.closeFix();
  return (
    <Sheet open={!!fix} title="Setting up this Mac" onClose={close} className="fix">
      {fix && (
        <>
          <code className="command">{fix.command}</code>
          <TerminalView key={fix.command} name="fix" label="Set-up command" />
          <footer>
            <p role="status" className={fix.running ? '' : fix.exitCode === 0 ? 'good' : 'attention'}>
              {fix.running ? <><span className="spinner" aria-hidden="true" />Running…</>
                : fix.exitCode === 0 ? <><Icon name="done" />Done</> : <><Icon name="alert" />That did not work. What it said is above.</>}
            </p>
            <button type="button" className={fix.running ? '' : 'primary'} onClick={close}>{fix.running ? 'Cancel' : 'Close'}</button>
          </footer>
        </>
      )}
    </Sheet>
  );
}
