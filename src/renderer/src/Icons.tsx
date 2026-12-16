/** The window's few symbols: 16 by 16, drawn with one stroke weight in the text's colour. Each is beside words that say the same. */
const PATHS = {
  folder: 'M2 4.5A1.5 1.5 0 0 1 3.5 3h3l1.5 1.5h4.5A1.5 1.5 0 0 1 14 6v5.5a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 11.5z',
  file: 'M4 1.75h5l3.5 3.5v8a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V2.75a1 1 0 0 1 1-1zM9 1.75v3.5h3.5',
  done: 'M8 1.75a6.25 6.25 0 1 1 0 12.5 6.25 6.25 0 0 1 0-12.5zM5.4 8.2l1.8 1.8 3.4-4',
  alert: 'M8 2.25l6.25 11H1.75zM8 6.5v3M8 11.25v.01',
  ask: 'M2.5 4A1.5 1.5 0 0 1 4 2.5h8A1.5 1.5 0 0 1 13.5 4v5.5A1.5 1.5 0 0 1 12 11H7.5l-3 2.5V11a2 2 0 0 1-2-2zM6.6 5.4a1.45 1.45 0 1 1 2 1.35c-.35.15-.6.45-.6.85v.15M8 9.1v.01',
  pause: 'M8 1.75a6.25 6.25 0 1 1 0 12.5 6.25 6.25 0 0 1 0-12.5zM6.5 5.75v4.5M9.5 5.75v4.5',
  stopped: 'M8 1.75a6.25 6.25 0 1 1 0 12.5 6.25 6.25 0 0 1 0-12.5zM6 6h4v4H6z',
  update: 'M8 1.75a6.25 6.25 0 1 1 0 12.5 6.25 6.25 0 0 1 0-12.5zM8 11V5.5M5.75 7.75L8 5.5l2.25 2.25',
  optional: 'M8 1.75a6.25 6.25 0 1 1 0 12.5 6.25 6.25 0 0 1 0-12.5zM8 5.25v5.5M5.25 8h5.5',
  again: 'M13 8a5 5 0 1 1-1.46-3.54M13 2.5v2.75h-2.75',
  site: 'M8 1.75a6.25 6.25 0 1 1 0 12.5 6.25 6.25 0 0 1 0-12.5zM1.75 8h12.5M8 1.75C9.8 3.45 10.6 5.55 10.6 8S9.8 12.55 8 14.25M8 1.75C6.2 3.45 5.4 5.55 5.4 8s.8 4.55 2.6 6.25',
  editor: 'M10.5 2.25l3.25 3.25-8 8H2.5v-3.25zM9 3.75l3.25 3.25',
  report: 'M4 1.75h8a1 1 0 0 1 1 1v10.5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V2.75a1 1 0 0 1 1-1zM5.5 5.25h5M5.5 8h5M5.5 10.75h3',
  pages: 'M6 4h6.5a1 1 0 0 1 1 1v8.25a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM2.75 11.5V2.75a1 1 0 0 1 1-1h6.5',
  enlarge: 'M9.75 2.5h3.75v3.75M6.25 13.5H2.5V9.75M13.5 2.5L9.25 6.75M2.5 13.5l4.25-4.25',
} as const;

export type IconName = keyof typeof PATHS;
/** What a run starts from. */
export const SOURCE_ICON = { html: 'folder', url: 'site', figma: 'file' } as const;

export function Icon({ name, className }: { name: IconName; className?: string }) {
  return (
    <svg className={`icon ${className ?? ''}`} viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false">
      <path d={PATHS[name]} />
    </svg>
  );
}
