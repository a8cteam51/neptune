import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';

/** The same width as in styles.css, where the picture moves from above the terminal to beside it. */
const WIDE = matchMedia('(min-width: 1348px)');
const watchWidth = (changed: () => void) => { WIDE.addEventListener('change', changed); return () => WIDE.removeEventListener('change', changed); };

/** The least each side keeps, in pixels: the terminal has to have room for a question. */
const LEAST = { above: { picture: 160, terminal: 180 }, beside: { picture: 320, terminal: 380 } };

type Place = keyof typeof LEAST;
const saved = (place: Place) => Number(localStorage.getItem(`picture-${place}`)) || null;

/** How much of the room the picture gets, in percent, kept apart for each of its two places. Null is the usual split, which styles.css sets. */
export function useSplit() {
  const place: Place = useSyncExternalStore(watchWidth, () => WIDE.matches) ? 'beside' : 'above';
  const [shares, setShares] = useState({ above: saved('above'), beside: saved('beside') });
  const set = (share: number | null) => {
    setShares((now) => ({ ...now, [place]: share }));
    if (share === null) localStorage.removeItem(`picture-${place}`); else localStorage.setItem(`picture-${place}`, String(share));
  };
  const share = shares[place];
  return { place, set, style: (share === null ? {} : { '--picture': `${share}%` }) as CSSProperties };
}

/** The line between the picture and the terminal: drag it, or move it with the arrow keys. A double click puts it back. */
export function Divider({ place, set }: ReturnType<typeof useSplit>) {
  const ref = useRef<HTMLDivElement>(null);
  const [drawn, setDrawn] = useState(50);
  const [grip, setGrip] = useState<number | null>(null);
  const beside = place === 'beside';

  const measure = (line: HTMLElement) => {
    const room = line.parentElement!.getBoundingClientRect();
    const picture = line.parentElement!.querySelector('.browser')!.getBoundingClientRect();
    return beside ? { room: room.width, picture: picture.width } : { room: room.height, picture: picture.height };
  };
  // What is drawn, and not what was asked for: the limits in styles.css have the last word.
  useEffect(() => {
    const look = () => { const { room, picture } = measure(ref.current!); setDrawn(Math.round(picture / room * 100)); };
    const observer = new ResizeObserver(look);
    observer.observe(ref.current!.parentElement!.querySelector('.browser')!);
    observer.observe(ref.current!.parentElement!);
    return () => observer.disconnect();
  }, [place]);
  const give = (line: HTMLElement, pixels: number) => {
    const { room } = measure(line);
    const { picture, terminal } = LEAST[place];
    set(Math.round(Math.max(picture, Math.min(room - terminal, pixels)) / room * 1000) / 10);
  };
  const at = (event: PointerEvent) => beside ? -event.clientX : event.clientY;

  const down = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    setGrip(measure(event.currentTarget).picture - at(event));
  };
  const move = (event: PointerEvent<HTMLDivElement>) => { if (grip !== null) give(event.currentTarget, at(event) + grip); };
  const key = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowUp: -24, ArrowDown: 24, ArrowLeft: 24, ArrowRight: -24 }[event.key];
    if (!step || beside !== /Left|Right/.test(event.key)) return;
    event.preventDefault();
    give(event.currentTarget, measure(event.currentTarget).picture + step);
  };

  return (
    <div ref={ref} className={`divider${grip === null ? '' : ' held'}`} role="separator" tabIndex={0} aria-label="Size of the picture and the terminal" title="Drag to resize. Double-click to reset."
      aria-orientation={beside ? 'vertical' : 'horizontal'} aria-valuemin={0} aria-valuemax={100} aria-valuenow={drawn}
      // The keyboard stays in the terminal while the line is dragged.
      onMouseDown={(event) => event.preventDefault()}
      onPointerDown={down} onPointerMove={move} onLostPointerCapture={() => setGrip(null)} onDoubleClick={() => set(null)} onKeyDown={key} />
  );
}
