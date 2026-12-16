/** The browser Claude compares pages in: a page nobody else touches, of one size, and now and then a picture of it for the window. */
import { BaseWindow, WebContentsView, type WebContents } from 'electron';
import type { BrowserPicture } from '@shared/types';

/** Device and media overrides in effect. Width and height are always set together when either is. */
export type Emulation = {
  width?: number;
  height?: number;
  deviceScaleFactor?: number;
  mobile?: boolean;
  touch?: boolean;
  colorScheme?: 'light' | 'dark';
  reducedMotion?: 'reduce' | 'no-preference';
};

export type FrameInfo = { frameId: string; name: string; url: string; sessionId?: string };

const LOAD_TIMEOUT_MS = 45_000;
/** One size whatever the window's, so that a measurement or a screenshot does not depend on how the person has it. */
const SIZE = { width: 1600, height: 1000 };
const PICTURE_MS = 5000;
const MAX_CONSOLE_ENTRIES = 1000;
const MAX_ENTRY_CHARS = 2000;

export function isLoopback(url: string): boolean {
  try {
    const { protocol, hostname } = new URL(url);
    return /^https?:$/.test(protocol) && (hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]' || hostname.endsWith('.localhost'));
  } catch {
    return false;
  }
}

const pause = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  let timer: NodeJS.Timeout;
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(message)), ms); }),
  ]).finally(() => clearTimeout(timer));
}

/** Serialises a page value in the page, so DOM nodes, errors and repeated objects are named, not dropped as {}. */
const SERIALISE = `function () {
  const seen = new WeakSet();
  const node = (n) => n.nodeType === 1
    ? '<' + n.localName + (n.id ? '#' + n.id : '') + (typeof n.className === 'string' && n.className.trim() ? '.' + n.className.trim().split(/\\s+/).join('.') : '') + '>'
    : n.nodeName;
  return JSON.stringify(this, function (key, value) {
    if (typeof value === 'bigint') return value + 'n';
    if (typeof value === 'function') return '[function ' + (value.name || 'anonymous') + ']';
    if (typeof value === 'symbol') return value.toString();
    if (typeof Node !== 'undefined' && value instanceof Node) return node(value);
    if (typeof Window !== 'undefined' && value instanceof Window) return '[window]';
    if (value instanceof Error) return value.name + ': ' + value.message;
    if (value && typeof value === 'object') {
      if (seen.has(value)) return '[seen above]';
      seen.add(value);
    }
    return value;
  });
}`;

type RemoteObject = { type: string; subtype?: string; value?: unknown; unserializableValue?: string; description?: string; objectId?: string; preview?: { subtype?: string; overflow: boolean; properties: { name: string; value?: string }[] } };
type ExceptionDetails = { text: string; url?: string; lineNumber?: number; exception?: RemoteObject };

function argText(arg: RemoteObject): string {
  if (arg.type === 'string') return String(arg.value);
  if (arg.unserializableValue) return arg.unserializableValue;
  if (arg.value !== undefined) return JSON.stringify(arg.value);
  if (arg.preview) {
    const array = arg.preview.subtype === 'array';
    const items = arg.preview.properties.map((p) => (array ? p.value : `${p.name}: ${p.value}`));
    if (arg.preview.overflow) items.push('…');
    return array ? `[${items.join(', ')}]` : `{${items.join(', ')}}`;
  }
  return arg.description ?? arg.type;
}

function exceptionText(d: ExceptionDetails): string {
  const description = d.exception?.description ?? (d.exception?.value !== undefined ? String(d.exception.value) : '');
  return [d.text, description.split('\n')[0]].filter(Boolean).join(' ');
}

/** Driven over the DevTools protocol. Focus emulation keeps the page drawing and taking input as if it were the focused window. */
export class Browser {
  /** HTTP status of the last main-document response, or null when there was none (about:blank, an error page). */
  httpStatus: number | null = null;
  emulation: Emulation = {};

  private readonly view: WebContentsView;
  private readonly wc: WebContents;
  /** A window that is never shown. A view hidden with setVisible(false) stops drawing; one in a window that is not on screen goes on. */
  private readonly window = new BaseWindow({ show: false, focusable: false, skipTaskbar: true, hasShadow: false, enableLargerThanScreen: true, ...SIZE });
  private readonly ready: Promise<void>;
  private disposed = false;
  private detachReason: string | null = null;
  private entries: string[] = [];
  private dropped = 0;
  /** sessionId → each attached child target (a cross-origin frame, a worker) and its URL. */
  private children = new Map<string, { targetId: string; url: string }>();
  /** `${sessionId}|${frameId}` → the frame's main-world execution context. */
  private contexts = new Map<string, number>();
  private requests = new Map<string, string>();
  private picture = '';
  private refused = '';
  private readonly timer = setInterval(() => void this.takePicture(), PICTURE_MS);

  /** `live` is the address of a site being rebuilt: its pages can be looked at as well, and nothing can be sent to it. */
  constructor(partition: string, private readonly onPicture: (picture: BrowserPicture) => void, private readonly live?: string) {
    this.view = new WebContentsView({
      webPreferences: {
        partition,
        sandbox: true,
        contextIsolation: true,
        // alert/confirm/prompt would put a dialog on the person's screen and stop every tool until answered.
        disableDialogs: true,
        backgroundThrottling: false,
      },
    });
    this.wc = this.view.webContents;
    this.wc.setAudioMuted(true);
    this.view.setBackgroundColor('#ffffff');
    this.window.contentView.addChildView(this.view);
    this.view.setBounds({ x: 0, y: 0, ...SIZE });

    // Nothing a page does may put a window or a question on the person's screen.
    const { session } = this.wc;
    session.setPermissionRequestHandler((_wc, _permission, answer) => answer(false));
    session.removeAllListeners('will-download');
    session.on('will-download', (event, item) => { event.preventDefault(); this.log(`[download refused] ${item.getURL()}`); });
    // A live site is only read: a form or a script on it must not place an order or write to somebody. Kept off when there is none.
    session.webRequest.onBeforeRequest(live ? ({ method, url }, answer) => {
      // A web socket opens as a GET and then sends what it likes.
      const socket = /^wss?:/i.test(url);
      const cancel = (socket || !/^(GET|HEAD|OPTIONS)$/i.test(method)) && !isLoopback(url.replace(/^ws/i, 'http'));
      if (cancel) this.log(`[${socket ? 'web socket' : method} refused] ${url}`);
      answer({ cancel });
    } : null);
    // A page's "Leave site?" prompt is skipped: the page unloads and nothing is saved.
    this.wc.on('will-prevent-unload', (event) => event.preventDefault());
    // A page that asks for a window of its own opens here instead.
    this.wc.setWindowOpenHandler(({ url }) => {
      if (this.allows(url)) setImmediate(() => void this.navigate(url).catch(() => {}));
      return { action: 'deny' };
    });
    // Claude uses this browser without asking, so a link, a script or a redirect cannot take it elsewhere either.
    // What a page shows inside itself, such as a video from elsewhere, still loads.
    const stay = (event: { url: string; isMainFrame: boolean; preventDefault(): void }) => {
      if (!event.isMainFrame || this.allows(event.url)) return;
      event.preventDefault();
      this.refused = event.url;
      this.log(`[navigation refused] ${event.url}`);
    };
    this.wc.on('will-navigate', stay);
    this.wc.on('will-redirect', stay);
    this.wc.on('did-navigate', (_event, url, code) => {
      this.httpStatus = code > 0 ? code : null;
      this.log(`[navigated] ${url}${code > 0 ? ` (HTTP ${code})` : ''}`);
    });
    this.wc.on('render-process-gone', (_event, details) => this.log(`[crashed] the page's renderer stopped (${details.reason}); navigate to load a page again`));
    this.ready = this.attach();
    this.ready.catch(() => {});
  }

  /** Whether Claude may open this address: a page on this Mac, or one of the site being rebuilt. */
  allows(url: string): boolean {
    return isLoopback(url) || (!!this.live && /^https?:/i.test(url) && URL.canParse(url) && new URL(url).host === new URL(this.live).host);
  }

  get only(): string {
    return `This browser loads only pages served on this Mac, at localhost or 127.0.0.1${this.live ? `, and those of ${new URL(this.live).host}` : ''}.`;
  }

  private async attach(): Promise<void> {
    // A WebContents that never navigated has no renderer: Page.enable would wait for ever.
    await this.wc.loadURL('about:blank');
    const dbg = this.wc.debugger;
    dbg.attach('1.3');
    dbg.on('message', (_event, method, params, sessionId) => this.collect(method, params, sessionId || undefined));
    dbg.on('detach', (_event, reason) => { this.detachReason = reason; });
    for (const method of ['Page.enable', 'Runtime.enable', 'Log.enable', 'Network.enable']) await this.send(method);
    // Cross-origin frames run in their own process: their console and network come from child sessions.
    await this.send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: false, flatten: true });
    // Without this a hidden or unfocused view drops clicks, keys and touches, runs no animation
    // frames, and never draws the Site Editor canvas.
    await this.send('Emulation.setFocusEmulationEnabled', { enabled: true });
    await this.setMedia({});
  }

  /** Sends a DevTools protocol command to the page, or to a child target's session. */
  async send<T = any>(method: string, params: object = {}, sessionId?: string, timeoutMs = 30_000): Promise<T> {
    if (this.disposed) throw new Error('The browser has been closed.');
    if (this.detachReason) throw new Error(`The browser's debugger detached (${this.detachReason}). Restart the app.`);
    return withTimeout(this.wc.debugger.sendCommand(method, params, sessionId), timeoutMs, `${method} got no answer within ${timeoutMs / 1000} s; the page may be busy.`);
  }

  /** Resolves once the page has loaded, or after 45 s with the page still loading (status() says so). */
  async navigate(url: string): Promise<void> {
    await this.ready;
    this.refused = '';
    const loading = this.wc.loadURL(url);
    loading.catch(() => {});
    try {
      await withTimeout(loading, LOAD_TIMEOUT_MS, 'still loading');
      // The load event comes a moment before the view stops loading; status() should not say "loading" after it.
      if (this.wc.isLoading()) await this.stopped(5000);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      // ERR_ABORTED: a script redirect or another navigation replaced this one, which is not a failure.
      // Electron names it in `code` or `errno` (-3); the message does not always carry the name.
      const { code, errno } = (error ?? {}) as { code?: string; errno?: number };
      if (this.refused) throw new Error(`That address leads to ${this.refused}, so it was not opened. ${this.only}`);
      if (message === 'still loading' || code === 'ERR_ABORTED' || errno === -3 || /ERR_ABORTED|\(-3\) loading/.test(message)) return;
      throw new Error(message.replace(/^Error invoking remote method.*?: /, ''));
    }
  }

  /** Waits a moment for an input's effects, and for a navigation it started to finish (up to 20 s). */
  async settle(ms = 250): Promise<void> {
    await pause(ms);
    if (!this.disposed && this.wc.isLoading()) await this.stopped(20_000);
  }

  private stopped(timeoutMs: number): Promise<void> {
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer);
        if (!this.wc.isDestroyed()) this.wc.off('did-stop-loading', done);
        resolve();
      };
      const timer = setTimeout(done, timeoutMs);
      this.wc.on('did-stop-loading', done);
    });
  }

  status(): { url: string; title: string; loading: boolean; viewport: { width: number; height: number } } {
    const viewport = { width: this.emulation.width ?? SIZE.width, height: this.emulation.height ?? SIZE.height };
    return this.wc.isDestroyed() ? { url: '', title: '', loading: false, viewport } : { url: this.wc.getURL(), title: this.wc.getTitle(), loading: this.wc.isLoading(), viewport };
  }

  /**
   * Applies device and media overrides. Fields given replace the current ones, fields left out
   * keep theirs, and an empty object clears every override.
   */
  async emulate(changes: Emulation): Promise<Emulation> {
    await this.ready;
    const given = Object.fromEntries(Object.entries(changes).filter(([, v]) => v !== undefined)) as Emulation;
    const next: Emulation = Object.keys(given).length ? { ...this.emulation, ...given } : {};
    if (next.width !== undefined || next.height !== undefined || next.deviceScaleFactor !== undefined || next.mobile !== undefined) {
      next.width ??= SIZE.width;
      next.height ??= SIZE.height;
      await this.send('Emulation.setDeviceMetricsOverride', { width: next.width, height: next.height, deviceScaleFactor: next.deviceScaleFactor ?? 0, mobile: next.mobile ?? false });
    } else {
      await this.send('Emulation.clearDeviceMetricsOverride');
    }
    await this.send('Emulation.setTouchEmulationEnabled', next.touch ? { enabled: true, maxTouchPoints: 5 } : { enabled: false });
    await this.setMedia(next);
    this.emulation = next;
    return next;
  }

  /** Shows the person that something is happening. It copies what is already drawn, so it changes nothing Claude measures. */
  private async takePicture(): Promise<void> {
    const { url, title } = this.status();
    if (!url || url === 'about:blank') return;
    const drawn = await this.wc.capturePage().catch(() => null);
    if (!drawn || drawn.isEmpty() || this.disposed) return;
    const image = drawn.resize({ width: 1200 }).toJPEG(70).toString('base64');
    if (image === this.picture) return;
    this.picture = image;
    this.onPicture({ image, url, title });
  }

  /** Light unless asked otherwise: the page must not follow how this Mac is set. */
  private setMedia({ colorScheme, reducedMotion }: Emulation): Promise<unknown> {
    return this.send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-color-scheme', value: colorScheme ?? 'light' }, { name: 'prefers-reduced-motion', value: reducedMotion ?? '' }],
    });
  }

  /** Every frame in the page, cross-origin ones included, in document order. */
  async frames(): Promise<FrameInfo[]> {
    await this.ready;
    const found = new Map<string, FrameInfo>();
    type Node = { frame: { id: string; name?: string; url: string; urlFragment?: string }; childFrames?: Node[] };
    const walk = (node: Node, sessionId?: string) => {
      found.set(node.frame.id, { frameId: node.frame.id, name: node.frame.name ?? '', url: node.frame.url + (node.frame.urlFragment ?? ''), sessionId });
      for (const child of node.childFrames ?? []) walk(child, sessionId);
    };
    walk((await this.send<{ frameTree: Node }>('Page.getFrameTree')).frameTree);
    for (const sessionId of this.children.keys()) {
      const tree = await this.send<{ frameTree: Node }>('Page.getFrameTree', {}, sessionId, 5000).catch(() => null);
      if (tree) walk(tree.frameTree, sessionId);
    }
    return [...found.values()];
  }

  /**
   * Runs an expression the way the DevTools console does (top-level await works) and returns its
   * result as text: a string as it is, anything else as JSON. Throws what the page threw.
   */
  async evaluate(expression: string, frame?: string, timeoutMs = 120_000): Promise<string> {
    await this.ready;
    let sessionId: string | undefined;
    let contextId: number | undefined;
    if (frame) {
      const frames = await this.frames();
      const match = frames.find((f) => f.name === frame) ?? frames.find((f) => f.url.includes(frame));
      if (!match) {
        const list = frames.map((f) => `${f.name ? `name "${f.name}" ` : ''}${f.url.slice(0, 120)}`).join('; ');
        throw new Error(`No frame has the name "${frame}" or a URL containing it. Frames: ${list}`);
      }
      sessionId = match.sessionId;
      contextId = this.contexts.get(`${sessionId ?? ''}|${match.frameId}`);
      // A cross-origin frame's own session runs in that frame by default.
      if (contextId === undefined && !sessionId) throw new Error(`The frame ${match.url.slice(0, 120)} has no script context yet (still loading?). Try again.`);
    }
    const r = await this.send<{ result: RemoteObject; exceptionDetails?: ExceptionDetails }>(
      'Runtime.evaluate',
      { expression, contextId, awaitPromise: true, replMode: true, userGesture: true, objectGroup: 'evaluate' },
      sessionId,
      timeoutMs,
    );
    try {
      if (r.exceptionDetails) throw new Error(`The page threw: ${exceptionText(r.exceptionDetails)}`);
      const result = r.result;
      if (result.type === 'undefined') return 'undefined';
      if (result.type === 'string') return String(result.value);
      if (result.unserializableValue) return result.unserializableValue;
      if (!result.objectId) return JSON.stringify(result.value ?? null);
      const s = await this.send<{ result: RemoteObject; exceptionDetails?: ExceptionDetails }>(
        'Runtime.callFunctionOn',
        { objectId: result.objectId, functionDeclaration: SERIALISE, returnByValue: true },
        sessionId,
        timeoutMs,
      );
      return !s.exceptionDetails && typeof s.result.value === 'string' ? s.result.value : (result.description ?? result.type);
    } finally {
      this.send('Runtime.releaseObjectGroup', { objectGroup: 'evaluate' }, sessionId).catch(() => {});
    }
  }

  /** A JSON-safe value from the top frame, for the tools' own measurements. */
  async value<T = unknown>(expression: string): Promise<T> {
    await this.ready;
    const r = await this.send<{ result: RemoteObject; exceptionDetails?: ExceptionDetails }>('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(`The page threw: ${exceptionText(r.exceptionDetails)}`);
    return r.result.value as T;
  }

  /** Console lines, errors and failed responses since the last clear, oldest first. */
  readConsole(clear = false): { entries: string[]; dropped: number } {
    const out = { entries: this.entries, dropped: this.dropped };
    if (clear) {
      this.entries = [];
      this.dropped = 0;
    }
    return out;
  }

  private log(line: string): void {
    this.entries.push(line.length > MAX_ENTRY_CHARS ? `${line.slice(0, MAX_ENTRY_CHARS)}…` : line);
    if (this.entries.length > MAX_CONSOLE_ENTRIES) {
      this.entries.shift();
      this.dropped++;
    }
  }

  private collect(method: string, params: any, sessionId?: string): void {
    const where = sessionId ? `[frame ${this.children.get(sessionId)?.url || sessionId}] ` : '';
    const key = (frameId: string) => `${sessionId ?? ''}|${frameId}`;
    switch (method) {
      case 'Runtime.consoleAPICalled': {
        const frame = params.stackTrace?.callFrames?.[0];
        const at = frame?.url ? `  (${frame.url}:${frame.lineNumber + 1})` : '';
        this.log(`${where}[${params.type}] ${(params.args as RemoteObject[]).map(argText).join(' ')}${at}`);
        break;
      }
      case 'Runtime.exceptionThrown': {
        const d = params.exceptionDetails as ExceptionDetails;
        this.log(`${where}[uncaught] ${exceptionText(d)}${d.url ? `  (${d.url}:${(d.lineNumber ?? 0) + 1})` : ''}`);
        break;
      }
      case 'Log.entryAdded': {
        const e = params.entry;
        // Network entries repeat what the Network events report with the status; verbose ones are
        // noise, and so is the security warning an unpackaged Electron logs in every page.
        if (e.source === 'network' || e.level === 'verbose' || /^Electron Security Warning/.test(e.text)) break;
        this.log(`${where}[${e.source} ${e.level}] ${e.text}${e.url ? `  (${e.url})` : ''}`);
        break;
      }
      case 'Network.requestWillBeSent':
        this.requests.set(`${sessionId ?? ''}|${params.requestId}`, params.request.url);
        break;
      case 'Network.loadingFinished':
        this.requests.delete(`${sessionId ?? ''}|${params.requestId}`);
        break;
      case 'Network.responseReceived':
        if (params.response.status >= 400) this.log(`${where}[http ${params.response.status}] ${params.response.url} (${params.type})`);
        break;
      case 'Network.loadingFailed': {
        const id = `${sessionId ?? ''}|${params.requestId}`;
        const url = this.requests.get(id);
        this.requests.delete(id);
        if (params.canceled) break;
        const reason = params.blockedReason ?? params.corsErrorStatus?.corsError;
        this.log(`${where}[failed ${params.errorText}${reason ? `, ${reason}` : ''}] ${url ?? '(unknown URL)'} (${params.type})`);
        break;
      }
      case 'Page.frameNavigated': {
        // A frame's target attaches before its first navigation, with no URL yet. Its root frame
        // has the target's id (and a parentId, since it is a frame in the parent page).
        const child = sessionId ? this.children.get(sessionId) : undefined;
        if (child && params.frame.id === child.targetId) child.url = params.frame.url;
        break;
      }
      case 'Target.attachedToTarget': {
        const child = params.sessionId as string;
        this.children.set(child, { targetId: params.targetInfo.targetId, url: params.targetInfo.url });
        for (const m of ['Page.enable', 'Runtime.enable', 'Log.enable', 'Network.enable']) this.send(m, {}, child, 5000).catch(() => {});
        this.send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: false, flatten: true }, child, 5000).catch(() => {});
        break;
      }
      case 'Target.detachedFromTarget':
        this.children.delete(params.sessionId);
        for (const k of this.contexts.keys()) if (k.startsWith(`${params.sessionId}|`)) this.contexts.delete(k);
        break;
      case 'Runtime.executionContextCreated': {
        const aux = params.context.auxData;
        if (aux?.isDefault && aux.frameId) this.contexts.set(key(aux.frameId), params.context.id);
        break;
      }
      case 'Runtime.executionContextDestroyed':
        for (const [k, id] of this.contexts) if (id === params.executionContextId && k.startsWith(`${sessionId ?? ''}|`)) this.contexts.delete(k);
        break;
      case 'Runtime.executionContextsCleared':
        for (const k of this.contexts.keys()) if (k.startsWith(`${sessionId ?? ''}|`)) this.contexts.delete(k);
        break;
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    clearInterval(this.timer);
    if (!this.wc.isDestroyed()) {
      try { if (this.wc.debugger.isAttached()) this.wc.debugger.detach(); } catch { /* already detached */ }
      this.wc.close();
    }
    if (!this.window.isDestroyed()) this.window.destroy();
  }
}
