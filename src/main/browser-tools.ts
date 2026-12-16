/** What Claude can do in the browser. The neptune:browser skill (plugin/) says how the plugin's guides map onto these. */
import { lstatSync, realpathSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, isAbsolute, join, sep } from 'node:path';
import type { Browser, Emulation } from './browser';
import type { Tool, ToolResult } from './mcp';

const EVALUATE_LIMIT = 50_000;
const MAX_IMAGE_EDGE = 2000;
const INPUT_TIMEOUT_MS = 10_000;

const text = (value: string): ToolResult => ({ content: [{ type: 'text', text: value }] });
const round = (n: number) => Math.round(n * 100) / 100;

const DESCRIBE_AT = `(x, y) => {
  const el = document.elementFromPoint(x, y);
  if (!el) return 'nothing (the point is outside the page)';
  const cls = typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\\s+/).slice(0, 3).join('.') : '';
  const label = (el.getAttribute('aria-label') || el.textContent || '').trim().replace(/\\s+/g, ' ').slice(0, 60);
  return '<' + el.localName + (el.id ? '#' + el.id : '') + cls + '>' + (label ? ' "' + label + '"' : '') + (el.localName === 'iframe' ? ' (a frame: the event went to the page inside it)' : '');
}`;

const DESCRIBE_FOCUS = `(() => {
  const el = document.activeElement;
  if (!el || el === document.body) return 'nothing (the body)';
  const cls = typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\\s+/).slice(0, 3).join('.') : '';
  const label = (el.getAttribute('aria-label') || el.textContent || el.value || '').trim().replace(/\\s+/g, ' ').slice(0, 60);
  const ring = el.matches(':focus-visible') ? ', :focus-visible matches' : ', :focus-visible does not match';
  return '<' + el.localName + (el.id ? '#' + el.id : '') + cls + '>' + (label ? ' "' + label + '"' : '') + (el.localName === 'iframe' ? ' (a frame)' : ring);
})()`;

const KEYS: Record<string, { code: string; keyCode: number; text?: string }> = {
  Tab: { code: 'Tab', keyCode: 9 },
  Enter: { code: 'Enter', keyCode: 13, text: '\r' },
  Escape: { code: 'Escape', keyCode: 27 },
  Backspace: { code: 'Backspace', keyCode: 8 },
  Delete: { code: 'Delete', keyCode: 46 },
  ' ': { code: 'Space', keyCode: 32, text: ' ' },
  ArrowLeft: { code: 'ArrowLeft', keyCode: 37 },
  ArrowUp: { code: 'ArrowUp', keyCode: 38 },
  ArrowRight: { code: 'ArrowRight', keyCode: 39 },
  ArrowDown: { code: 'ArrowDown', keyCode: 40 },
  Home: { code: 'Home', keyCode: 36 },
  End: { code: 'End', keyCode: 35 },
  PageUp: { code: 'PageUp', keyCode: 33 },
  PageDown: { code: 'PageDown', keyCode: 34 },
};
const KEY_ALIASES: Record<string, string> = { Space: ' ', Esc: 'Escape', Return: 'Enter' };
const MODIFIER_BITS = { Alt: 1, Control: 2, Meta: 4, Shift: 8 } as const;

function keyDefinition(key: string): { key: string; code: string; keyCode: number; text?: string } {
  const name = KEY_ALIASES[key] ?? key;
  const known = KEYS[name];
  if (known) return { key: name, ...known };
  if ([...name].length !== 1) throw new Error(`Unknown key "${key}". Use one of ${Object.keys(KEYS).filter((k) => k !== ' ').join(', ')}, Space, or a single character.`);
  const upper = name.toUpperCase();
  if (/[A-Z]/.test(upper)) return { key: name, code: `Key${upper}`, keyCode: upper.charCodeAt(0), text: name };
  if (/[0-9]/.test(name)) return { key: name, code: `Digit${name}`, keyCode: name.charCodeAt(0), text: name };
  return { key: name, code: '', keyCode: 0, text: name };
}

/** Where a screenshot may be written: a PNG file in the folder Claude works in. */
function pngInside(folder: string, file: string): string {
  if (!isAbsolute(file) || extname(file).toLowerCase() !== '.png') throw new Error('`file` is the full path of a .png file.');
  const parent = realpathSync(dirname(file));
  const root = realpathSync(folder);
  if (parent !== root && !parent.startsWith(root + sep)) throw new Error(`A screenshot can be saved only inside the folder this session works in, ${folder}.`);
  const target = join(parent, basename(file));
  if (lstatSync(target, { throwIfNoEntry: false })?.isSymbolicLink()) throw new Error('That file is a link to another one. Give it a name of its own.');
  return target;
}

const num = (description?: string) => ({ type: 'number', ...(description ? { description } : {}) });
const str = (description: string) => ({ type: 'string', description });
const bool = (description?: string) => ({ type: 'boolean', ...(description ? { description } : {}) });

export function browserTools(browser: Browser, folder: string): Tool[] {
  const input = (method: string, params: object) => browser.send(method, params, undefined, INPUT_TIMEOUT_MS).catch((error: Error) => {
    throw new Error(`The page did not take the input (${error.message}).`);
  });

  return [
    {
      name: 'navigate',
      description: 'Load a page in the browser and wait for its load event (up to 45 seconds). Only addresses on this Mac (localhost, 127.0.0.1) are loaded and, in a run that rebuilds a live site, that site\'s. Returns the final URL after redirects, the page title and the HTTP status of the main document (a 404 page still loads, so read the status). '
        + 'There is one page: this replaces whatever is in it. It loads again when the address is the one already open. '
        + 'Page dialogs never show: alert() does nothing, confirm() returns false, prompt() throws. A page\'s "Leave site?" prompt is skipped without saving.',
      properties: { url: str('Address to load, e.g. http://localhost:8881/about/ or a harness URL.') },
      required: ['url'],
      async run({ url }: { url: string }) {
        // Claude may use this browser without asking, so it opens no file, and nothing on the web but a site being rebuilt.
        const address = /^[a-z][a-z0-9+.-]*:\/\//i.test(url.trim()) ? url.trim() : `http://${url.trim()}`;
        if (!browser.allows(address)) throw new Error(browser.only);
        await browser.navigate(address);
        const now = browser.status();
        return text(`${now.loading ? 'Still loading after 45 s' : 'Loaded'}: ${now.url}\nTitle: ${now.title || '(none)'}\nHTTP status: ${browser.httpStatus ?? 'none (the load failed)'}`);
      },
    },
    {
      name: 'evaluate',
      description: 'Run JavaScript in the page, as in the DevTools console, and return the value of the last expression. Top-level await works (`await h2bt.ready()`), and a returned promise is awaited. '
        + 'A string comes back as it is; any other value as JSON, with DOM nodes named like <button#id.class>. Wrap an object literal in parentheses: `({ a: 1 })`. '
        + `Up to ${EVALUATE_LIMIT.toLocaleString('en')} characters come back; a longer result is cut there and says so: return counts and differences, or write large data to disk with h2bt.sink() in the harness. `
        + 'A call that runs longer than 120 seconds returns an error, though the page may still finish it: split long sweeps. '
        + '`frame` runs it in another frame, chosen by its name or part of its URL: "editor-canvas" for the block editor and Site Editor canvas, or a host and port for a cross-origin frame. '
        + 'A script\'s el.click() or el.focus() does not make :focus-visible match and is not a real pointer sequence: use pointer and key for focus, hover and menu checks.',
      properties: { expression: str('JavaScript to run. The value of the last expression is returned.'), frame: str('Frame name or part of its URL. Default: the top page.') },
      required: ['expression'],
      async run({ expression, frame }: { expression: string; frame?: string }) {
        const out = await browser.evaluate(expression, frame);
        return text(out.length <= EVALUATE_LIMIT ? out : `${out.slice(0, EVALUATE_LIMIT)}\n[Cut: the result is ${out.length.toLocaleString('en')} characters. Return less, or write it to disk with h2bt.sink() in the harness.]`);
      },
    },
    {
      name: 'screenshot',
      description: 'Capture the page as a PNG image. With no arguments: the viewport, at 1 image pixel per CSS pixel. '
        + '`clip` captures a region in CSS pixels of the viewport, the same coordinates as getBoundingClientRect() in the top page and as the pointer tool (for an element inside a frame, add the frame\'s own rect). It may reach beyond the viewport; nothing scrolls. '
        + '`scale` is image pixels per CSS pixel: with `clip`, 2 to 4 makes a sharp zoom. `fullPage` captures the whole document height (elements sized in vh may stretch while it is taken). '
        + `The image's long edge is kept within ${MAX_IMAGE_EDGE}px by lowering the scale, and the reply says when that happened. \`file\` also saves the image, anywhere in the folder this session works in.`,
      properties: {
        clip: { type: 'object', description: 'Region to capture, in viewport CSS pixels.', properties: { x: num(), y: num(), width: num(), height: num() }, required: ['x', 'y', 'width', 'height'] },
        scale: num('Image pixels per CSS pixel, up to 8. Default 1.'),
        fullPage: bool('Capture the whole scrollable page instead of the viewport. Ignored with clip.'),
        file: str('Full path of a .png file, in the folder this session works in, to save the image to as well.'),
      },
      async run({ clip, scale, fullPage, file }: { clip?: { x: number; y: number; width: number; height: number }; scale?: number; fullPage?: boolean; file?: string }) {
        const saveTo = file === undefined ? null : pngInside(folder, file);
        type Metrics = { cssVisualViewport: { pageX: number; pageY: number; clientWidth: number; clientHeight: number }; cssContentSize: { width: number; height: number } };
        const { cssVisualViewport: vp, cssContentSize: content } = await browser.send<Metrics>('Page.getLayoutMetrics');
        const dpr = (await browser.value<number>('devicePixelRatio')) || 1;
        let region: { x: number; y: number; width: number; height: number };
        let beyond = false;
        let what: string;
        if (clip) {
          // The protocol's clip is in document coordinates; the tool's is in viewport coordinates.
          region = { x: clip.x + vp.pageX, y: clip.y + vp.pageY, width: clip.width, height: clip.height };
          beyond = clip.x < 0 || clip.y < 0 || clip.x + clip.width > vp.clientWidth + 1 || clip.y + clip.height > vp.clientHeight + 1;
          what = `the region x=${round(clip.x)} y=${round(clip.y)} ${round(clip.width)}×${round(clip.height)} CSS px of the viewport`;
        } else if (fullPage) {
          region = { x: 0, y: 0, width: content.width, height: content.height };
          beyond = true;
          what = `the whole page, ${round(content.width)}×${round(content.height)} CSS px`;
        } else {
          region = { x: vp.pageX, y: vp.pageY, width: vp.clientWidth, height: vp.clientHeight };
          what = `the viewport, ${round(vp.clientWidth)}×${round(vp.clientHeight)} CSS px at scroll ${round(vp.pageX)},${round(vp.pageY)}`;
        }
        let s = scale ?? 1;
        let note = '';
        const longest = Math.max(region.width, region.height);
        if (longest * s > MAX_IMAGE_EDGE) {
          s = MAX_IMAGE_EDGE / longest;
          note = ` Scaled down from ${scale ?? 1} to ${round(s)} to keep the long edge within ${MAX_IMAGE_EDGE}px; capture a clip for detail.`;
        }
        // The protocol multiplies its scale by the device pixel ratio; the tool's scale is per CSS pixel.
        const shot = await browser.send<{ data: string }>('Page.captureScreenshot', { format: 'png', clip: { ...region, scale: s / dpr }, captureBeyondViewport: beyond }, undefined, 30_000);
        const png = Buffer.from(shot.data, 'base64');
        if (saveTo) writeFileSync(saveTo, png);
        return { content: [
          { type: 'image', data: shot.data, mimeType: 'image/png' },
          { type: 'text', text: `${png.readUInt32BE(16)}×${png.readUInt32BE(20)} px PNG of ${what}, at ${round(s)} image px per CSS px.${note}${saveTo ? ` Saved to ${saveTo}.` : ''}` },
        ] };
      },
    },
    {
      name: 'pointer',
      description: 'Send a real pointer input at a point, in CSS pixels of the viewport (getBoundingClientRect() in the top page). '
        + '"move" moves the mouse there (:hover). "click" moves, then presses and releases the left button: it moves focus as a person\'s click does. '
        + '"tap" is a touch start and end, then a click, for phone menus and touch-only handlers: turn on touch with emulate first. '
        + 'A point inside a frame reaches the page in that frame. Scroll the target into view first and measure again. '
        + 'Returns the element that was at the point and, when the input started a navigation, where the page went.',
      properties: { action: { type: 'string', enum: ['move', 'click', 'tap'] }, x: num('CSS px from the viewport\'s left edge.'), y: num('CSS px from the viewport\'s top edge.') },
      required: ['action', 'x', 'y'],
      async run({ action, x, y }: { action: 'move' | 'click' | 'tap'; x: number; y: number }) {
        const target = await browser.value<string>(`(${DESCRIBE_AT})(${x}, ${y})`).catch(() => 'an element that could not be read');
        const before = browser.status().url;
        if (action === 'tap') {
          await input('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
          await input('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        } else {
          await input('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none', buttons: 0 });
          if (action === 'click') {
            await input('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 });
            await input('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: 1 });
          }
        }
        await browser.settle();
        const after = browser.status();
        const verb = { move: 'Moved the mouse to', click: 'Clicked at', tap: 'Tapped at' }[action];
        const moved = after.url !== before ? ` The page navigated to ${after.url} (HTTP ${browser.httpStatus ?? 'none'})${after.loading ? ', still loading' : ''}.` : '';
        return text(`${verb} (${round(x)}, ${round(y)}) on ${target}.${moved}`);
      },
    },
    {
      name: 'key',
      description: 'Press and release a real key in the page, sent to the focused element: Tab moves focus and makes :focus-visible match, Enter and Space activate, Escape closes. '
        + `Keys: ${Object.keys(KEYS).filter((name) => name !== ' ').join(', ')}, Space, or one character. One key a call: to fill a field, set its value with evaluate. `
        + 'Returns what has focus afterwards and whether :focus-visible matches it.',
      properties: { key: str('Key name, e.g. "Tab", "Enter", "Escape", "ArrowDown", "Space", or one character.'), modifiers: { type: 'array', items: { type: 'string', enum: Object.keys(MODIFIER_BITS) }, description: 'Modifier keys held during the press.' } },
      required: ['key'],
      async run({ key, modifiers }: { key: string; modifiers?: (keyof typeof MODIFIER_BITS)[] }) {
        const def = keyDefinition(key);
        const bits = (modifiers ?? []).reduce((sum, m) => sum | MODIFIER_BITS[m], 0);
        // A shortcut types nothing.
        const typed = def.text !== undefined && !(bits & (MODIFIER_BITS.Control | MODIFIER_BITS.Meta | MODIFIER_BITS.Alt)) ? def.text : undefined;
        const event = { key: def.key, code: def.code, windowsVirtualKeyCode: def.keyCode, nativeVirtualKeyCode: def.keyCode, modifiers: bits };
        await input('Input.dispatchKeyEvent', { ...event, type: typed ? 'keyDown' : 'rawKeyDown', text: typed, unmodifiedText: typed });
        await input('Input.dispatchKeyEvent', { ...event, type: 'keyUp' });
        await browser.settle(100);
        const focus = await browser.value<string>(DESCRIBE_FOCUS).catch(() => 'unknown');
        const combo = [...(modifiers ?? []), def.key === ' ' ? 'Space' : def.key].join('+');
        return text(`Pressed ${combo}. Focus is on ${focus}.`);
      },
    },
    {
      name: 'emulate',
      description: 'Override the device and media the page sees. width and height set the viewport in CSS pixels (390×844 for a phone); deviceScaleFactor the pixel ratio; mobile the mobile viewport (meta viewport, overlay scrollbars); '
        + 'touch turns on touch input and makes (hover: none) and (pointer: coarse) match; colorScheme (light unless set) and reducedMotion set the media features. '
        + 'Fields given replace the current values, fields left out keep theirs, and a call with no fields clears every override. The page is not reloaded: navigate again when it decides its layout on load. The user agent does not change.',
      properties: {
        width: num('Viewport width, CSS px, 100 to 4000.'), height: num('Viewport height, CSS px, 100 to 4000.'), deviceScaleFactor: num('Device pixel ratio, 0.5 to 4.'), mobile: bool(), touch: bool(),
        colorScheme: { type: 'string', enum: ['light', 'dark'] }, reducedMotion: { type: 'string', enum: ['reduce', 'no-preference'] },
      },
      async run(changes: Emulation) {
        const now = await browser.emulate(changes);
        const { viewport } = browser.status();
        return text(`Emulation in effect: ${Object.keys(now).length ? JSON.stringify(now) : 'none (cleared)'}. Viewport ${viewport.width}×${viewport.height} CSS px.`);
      },
    },
    {
      name: 'console',
      description: 'Read what the page reported since the last clear, oldest first: console calls, uncaught errors and unhandled rejections ([uncaught]), browser messages, and failed requests ([http 404] URL, [failed net::…]). '
        + 'Cross-origin frames are included, marked [frame URL]. Each page load is marked [navigated]. clear: true empties the list after reading it.',
      properties: { clear: bool('Empty the list after returning it.') },
      async run({ clear }: { clear?: boolean }) {
        const { entries, dropped } = browser.readConsole(clear);
        return text([entries.length ? `${entries.length} entries since the last clear${dropped ? ` (${dropped} older ones dropped)` : ''}:` : 'No entries since the last clear.', ...entries].join('\n'));
      },
    },
    {
      name: 'status',
      description: 'The browser\'s state: URL, title, whether it is loading, the HTTP status, the viewport, the emulation in effect, and the page\'s frames (name and URL, for evaluate\'s frame).',
      properties: {},
      async run() {
        const now = browser.status();
        const frames = await browser.frames().catch(() => []);
        return text([
          `URL: ${now.url}`, `Title: ${now.title || '(none)'}`, `Loading: ${now.loading ? 'yes' : 'no'}`, `HTTP status: ${browser.httpStatus ?? 'none'}`,
          `Viewport: ${now.viewport.width}×${now.viewport.height} CSS px`, `Emulation: ${Object.keys(browser.emulation).length ? JSON.stringify(browser.emulation) : 'none'}`,
          `Frames: ${frames.map((frame, i) => `\n  ${i === 0 ? 'top' : `${i}.`} ${frame.name ? `name "${frame.name}" ` : ''}${frame.url.slice(0, 160)}`).join('')}`,
        ].join('\n'));
      },
    },
  ];
}
