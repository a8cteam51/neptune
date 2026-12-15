import { FitAddon } from '@xterm/addon-fit';
import { WebLinksAddon } from '@xterm/addon-web-links';
import { Terminal } from '@xterm/xterm';
import { useEffect, useRef } from 'react';
import type { TerminalName } from '@shared/types';

/** Puts the keyboard in the build's terminal, where Claude asks its questions. */
export const focusTerminal = () => document.querySelector<HTMLElement>('.console .xterm-helper-textarea')?.focus();

export function TerminalView({ name, label }: { name: TerminalName; label: string }) {
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const terminal = new Terminal({
      fontFamily: 'ui-monospace, "SF Mono", Menlo, monospace', fontSize: 12, lineHeight: 1.2, scrollback: 10000, macOptionIsMeta: true,
      theme: { background: '#17181a', foreground: '#e6e4df', cursor: '#e6e4df', selectionBackground: '#4a5568' },
    });
    const fit = new FitAddon();
    terminal.loadAddon(fit);
    terminal.loadAddon(new WebLinksAddon((_event, url) => void window.app.openLink(url)));
    terminal.open(box.current!);

    // What was printed before this view opened is drawn first. A program's questions to the terminal are among it and were
    // answered, or given up on, long ago: until it is drawn, nothing the terminal says goes back.
    let live = false;
    let gone = false;
    const early: string[] = [];
    const typed = terminal.onData((data) => { if (live) void window.app.terminalInput(name, data); });
    const off = window.app.on('terminal', (chunk) => {
      if (chunk.name !== name) return;
      if (live) terminal.write(chunk.data); else early.push(chunk.data);
    });
    void window.app.terminalAttach(name).then((printed) => {
      if (gone) return;
      // Chunks that came while asking are already in what was printed.
      early.length = 0;
      terminal.write(printed, () => {
        live = true;
        early.splice(0).forEach((data) => terminal.write(data));
      });
      terminal.focus();
    });

    // Its width in columns is on the page for the checks: Claude Code needs about 80.
    // Claude Code draws its screen again at each new size, so it hears of one when the dragging pauses.
    let settling: ReturnType<typeof setTimeout>;
    const resized = terminal.onResize(({ cols, rows }) => {
      if (box.current) box.current.dataset.cols = String(cols);
      clearTimeout(settling);
      settling = setTimeout(() => void window.app.terminalResize(name, cols, rows), 100);
    });
    const observer = new ResizeObserver(() => { if (box.current?.offsetWidth) fit.fit(); });
    observer.observe(box.current!);
    return () => { gone = true; clearTimeout(settling); observer.disconnect(); off(); typed.dispose(); resized.dispose(); terminal.dispose(); };
  }, [name]);

  return <div className="term" ref={box} role="group" aria-label={label} />;
}
