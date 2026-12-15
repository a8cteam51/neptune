/** A real terminal: a command in a pseudo-terminal, what it has printed so far, and what it says it is doing. */
import { spawn, type IPty } from 'node-pty';

const KEEP = 2 * 1024 * 1024;
const STATUS = /\x1b\]7501;([^\x07\x1b]*)(?:\x07|\x1b\\)/g;

export interface TerminalEvents {
  data(chunk: string): void;
  /** The program's own word: idle, working, done, blocked or error. */
  status(state: string): void;
  exit(code: number): void;
}

export class Terminal {
  private readonly pty: IPty;
  private printed: string[] = [];
  private size = 0;
  private unread = '';
  private readonly records = new Map<string, string>();
  alive = true;

  constructor(file: string, args: string[], cwd: string, env: Record<string, string>, private readonly events: TerminalEvents) {
    this.pty = spawn(file, args, { name: 'xterm-256color', cols: 110, rows: 34, cwd, env: { ...env, TERM: 'xterm-256color', COLORTERM: 'truecolor' } });
    this.pty.onData((data) => {
      this.readStatus(data);
      this.printed.push(data);
      this.size += data.length;
      while (this.size > KEEP && this.printed.length > 1) this.size -= this.printed.shift()!.length;
      events.data(data);
    });
    this.pty.onExit(({ exitCode }) => { this.alive = false; events.exit(exitCode); });
  }

  get output(): string { return this.printed.join(''); }
  write(data: string): void { if (this.alive) this.pty.write(data); }
  resize(cols: number, rows: number): void { if (this.alive && cols > 1 && rows > 1) this.pty.resize(cols, rows); }
  kill(): void { if (this.alive) this.pty.kill('SIGHUP'); }

  // OSC 7501, the Program Status Protocol. Claude Code asks whether the terminal knows it, and reports only if it answers.
  private readStatus(data: string): void {
    const text = this.unread + data;
    let end = 0;
    for (const match of text.matchAll(STATUS)) {
      end = match.index + match[0].length;
      if (match[1].startsWith('?')) {
        this.write('\x1b]7501;?:states=idle,working,done,blocked,error:kinds=permission,question,auth\x1b\\');
        continue;
      }
      const fields = new Map(match[1].split(':').map((field) => [field.slice(0, field.indexOf('=')), field.slice(field.indexOf('=') + 1)]));
      const id = fields.get('id') ?? '';
      const state = fields.get('state') ?? '';
      if (state === 'clear') this.records.delete(id); else this.records.set(id, state);
      // A start-up question (does the person trust this folder?) comes as a record of its own, before the session's.
      const now = this.records.get('') ?? ([...this.records.values()].includes('blocked') ? 'blocked' : '');
      if (now) this.events.status(now);
    }
    // A report can be cut in two between reads.
    const open = text.lastIndexOf('\x1b');
    this.unread = open >= end && text.length - open < 4096 && '\x1b]7501;'.startsWith(text.slice(open, open + 7)) ? text.slice(open) : '';
  }
}
