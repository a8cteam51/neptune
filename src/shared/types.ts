/** What the window and the main process say to each other. */

/** What a run starts from, and what it ends with. */
export type Route = 'html-to-theme' | 'url-to-theme' | 'fig-to-html' | 'fig-to-theme';
export const sourceOf = (route: Route): Design['kind'] => (route === 'html-to-theme' ? 'html' : route === 'url-to-theme' ? 'url' : 'figma');
export const fromFigma = (route: Route) => sourceOf(route) === 'figma';
export const makesTheme = (route: Route) => route !== 'fig-to-html';

export interface Check {
  id: 'claude' | 'signin' | 'plugin' | 'fig-plugin' | 'chrome' | 'studio' | 'studio-mcp' | 'python' | 'git' | 'node' | 'kosh';
  label: string;
  /** The runs that need it. Absent when all do. */
  routes?: Route[];
  /** `missing` stops a build. `old` and `optional` do not. */
  state: 'ok' | 'missing' | 'old' | 'optional';
  detail: string;
  /** A command the app can run for the person, shown before it runs. */
  fix?: { label: string; command: string };
  link?: { label: string; url: string };
}

export interface Design {
  kind: 'html' | 'url' | 'figma';
  /** What the person gave. */
  picked: string;
  /** What the plugin is given: the folder that holds the pages, a live site's address or, for Figma, the .fig file or the folder it was unzipped into. */
  dir: string;
  /** `dir` as a person would write it, with ~ for their home folder. */
  shown: string;
  name: string;
  pages: string[];
  stylesheets: number;
  images: number;
  /** True for a handoff package (views.md beside source/). */
  isPackage: boolean;
}
export type DesignResult = { ok: true; design: Design } | { ok: false; error: string };

export interface Site {
  name: string;
  path: string;
  url: string;
  running: boolean;
  wordpress: string | null;
  tooOld: boolean;
  /** The phase of a build already on this site, if there is one, and the design it was for. */
  build: { phase: string; designDir: string } | null;
}

/** A decision the plugin leaves to the person, and the answer it would take now. */
export interface Question {
  key: string;
  title: string;
  description: string;
  /** The plugin's own default. */
  usual: string;
  value: string;
}
export type Answers = Record<string, string>;

/** What a Figma file leaves to the person. */
export interface FigmaAnswers {
  /** The pages or frames to convert, as the person names them. Empty for everything on the file's hand-off page. */
  frames: string;
}

/** What a live site leaves to the person. */
export interface LiveAnswers {
  /** The pages to rebuild, as the person names them. Empty to choose from the list Claude makes. */
  pages: string;
  /** Whether the theme may ship the site's paid fonts. */
  fonts: 'stand-in' | 'copy';
  faults: 'fix' | 'copy';
}

/** Where the pages of a Figma file go when no site is made from them. */
export interface Output {
  dir: string;
  shown: string;
  /** True when it holds pages from an earlier run, which a new one adds to. */
  hasPages: boolean;
}

export interface BuildRequest {
  route: Route;
  designDir: string;
  /** An existing site's folder, a name for a new one or, with no theme to build, the folder the pages go in. */
  site: { path: string } | { create: string } | { output: string };
  figma?: FigmaAnswers;
  live?: LiveAnswers;
  notes: string;
  answers: Answers;
  /** Claude Code's auto mode: routine commands run without asking. */
  auto: boolean;
}

export interface Build {
  /** Claude Code's session id. */
  id: string;
  route: Route;
  designDir: string;
  /** The folder Claude works in: the site's or, with no theme to build, the one the pages go in. */
  sitePath: string;
  siteName: string;
  /** Empty when there is no site. */
  siteUrl: string;
  figma?: FigmaAnswers;
  live?: LiveAnswers & { newSite: boolean };
  /** Whether Kosh was there to test the pages when the run started. */
  kosh?: boolean;
  auto: boolean;
  notes: string;
  answers?: Answers;
  startedAt: string;
}

/** What Claude's terminal says it is doing (OSC 7501), or `starting` before it has said anything. */
export type Activity = 'starting' | 'working' | 'needs-you' | 'waiting' | 'error' | 'ended';

export type PageState = 'pending' | 'building' | 'done' | 'recheck';
export interface Progress {
  /** The first four are for a Figma file, `copy` is for a live site, the rest are for a theme. */
  phase: 'not-started' | 'read' | 'write' | 'notes' | 'test-pages' | 'copy' | 'blueprint' | 'foundation' | 'build' | 'verify' | 'kosh' | 'done';
  pages: { name: string; state: PageState }[];
  kosh: string | null;
  koshInstalled: boolean | null;
  hasReport: boolean;
  /** True once a Figma file has given a page to look at. */
  hasPages: boolean;
}

export interface BuildState {
  build: Build;
  activity: Activity;
  progress: Progress;
}

/** What Claude's browser shows: a JPEG in base64, taken every few seconds when it has changed. */
export interface BrowserPicture {
  image: string;
  url: string;
  title: string;
}

export interface RecentBuild extends Build {
  phase: Progress['phase'];
  /** False when the site's folder is gone. */
  exists: boolean;
}

export interface FixState {
  command: string;
  running: boolean;
  exitCode: number | null;
}

export type TerminalName = 'build' | 'fix';

export interface Api {
  checks(): Promise<Check[]>;
  runFix(id: Check['id']): Promise<void>;
  closeFix(): Promise<void>;
  pickDesign(route: Route): Promise<DesignResult | null>;
  pickFolder(message: string): Promise<string | null>;
  /** The folder for a Figma file's pages: beside the file, or in the folder given. */
  output(design: string, parent?: string): Promise<Output>;
  inspectDesign(path: string): Promise<DesignResult>;
  inspectAddress(typed: string): Promise<DesignResult>;
  sites(): Promise<Site[]>;
  questions(): Promise<Question[]>;
  recent(): Promise<RecentBuild[]>;
  forget(id: string): Promise<void>;
  startBuild(request: BuildRequest): Promise<void>;
  resumeBuild(id: string): Promise<void>;
  stopBuild(): Promise<void>;
  leaveBuild(): Promise<void>;
  current(): Promise<{ build: BuildState | null; fix: FixState | null; picture: BrowserPicture | null }>;
  open(what: 'site' | 'editor' | 'pages' | 'report' | 'folder'): Promise<void>;
  openLink(url: string): Promise<void>;
  terminalAttach(name: TerminalName): Promise<string>;
  terminalInput(name: TerminalName, data: string): Promise<void>;
  terminalResize(name: TerminalName, cols: number, rows: number): Promise<void>;
  pathForFile(file: File): string;
  on(event: 'build', handler: (state: BuildState | null) => void): () => void;
  on(event: 'fix', handler: (state: FixState | null) => void): () => void;
  on(event: 'picture', handler: (picture: BrowserPicture | null) => void): () => void;
  on(event: 'terminal', handler: (chunk: { name: TerminalName; data: string }) => void): () => void;
}

export const METHODS = [
  'checks', 'runFix', 'closeFix', 'pickDesign', 'pickFolder', 'output', 'inspectDesign', 'inspectAddress', 'sites', 'questions', 'recent', 'forget',
  'startBuild', 'resumeBuild', 'stopBuild', 'leaveBuild', 'current', 'open', 'openLink',
  'terminalAttach', 'terminalInput', 'terminalResize',
] as const;
