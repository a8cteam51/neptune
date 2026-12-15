/** What the window and the main process say to each other. */

export interface Check {
  id: 'claude' | 'signin' | 'plugin' | 'studio' | 'studio-mcp' | 'python' | 'git' | 'node' | 'kosh';
  label: string;
  /** `missing` stops a build. `old` and `optional` do not. */
  state: 'ok' | 'missing' | 'old' | 'optional';
  detail: string;
  /** A command the app can run for the person, shown before it runs. */
  fix?: { label: string; command: string };
  link?: { label: string; url: string };
}

export interface Design {
  /** The folder the person gave. */
  picked: string;
  /** The folder that holds the pages, which is what the plugin is given. */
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

export interface BuildRequest {
  designDir: string;
  /** An existing site's folder, or a name for a new one. */
  site: { path: string } | { create: string };
  notes: string;
  answers: Answers;
  /** Claude Code's auto mode: routine commands run without asking. */
  auto: boolean;
}

export interface Build {
  /** Claude Code's session id. */
  id: string;
  designDir: string;
  sitePath: string;
  siteName: string;
  siteUrl: string;
  auto: boolean;
  notes: string;
  answers?: Answers;
  startedAt: string;
}

/** What Claude's terminal says it is doing (OSC 7501), or `starting` before it has said anything. */
export type Activity = 'starting' | 'working' | 'needs-you' | 'waiting' | 'error' | 'ended';

export type PageState = 'pending' | 'building' | 'done' | 'recheck';
export interface Progress {
  phase: 'not-started' | 'blueprint' | 'foundation' | 'build' | 'verify' | 'kosh' | 'done';
  pages: { name: string; state: PageState }[];
  kosh: string | null;
  koshInstalled: boolean | null;
  hasReport: boolean;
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
  pickDesign(): Promise<DesignResult | null>;
  inspectDesign(path: string): Promise<DesignResult>;
  sites(): Promise<Site[]>;
  questions(): Promise<Question[]>;
  recent(): Promise<RecentBuild[]>;
  forget(id: string): Promise<void>;
  startBuild(request: BuildRequest): Promise<void>;
  resumeBuild(id: string): Promise<void>;
  stopBuild(): Promise<void>;
  leaveBuild(): Promise<void>;
  current(): Promise<{ build: BuildState | null; fix: FixState | null; picture: BrowserPicture | null }>;
  open(what: 'site' | 'editor' | 'report' | 'folder'): Promise<void>;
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
  'checks', 'runFix', 'closeFix', 'pickDesign', 'inspectDesign', 'sites', 'questions', 'recent', 'forget',
  'startBuild', 'resumeBuild', 'stopBuild', 'leaveBuild', 'current', 'open', 'openLink',
  'terminalAttach', 'terminalInput', 'terminalResize',
] as const;
