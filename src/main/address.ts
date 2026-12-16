/** Checks the address of a live site before a run is made for it. */
import { net } from 'electron';
import type { DesignResult } from '@shared/types';

const NOT_ONE = "Write the site's address, such as example.com.";
const no = (error: string): DesignResult => ({ ok: false, error });

interface Answer { status: number; type: string; url: string }

/**
 * Asks for the page as Chromium does, so that a proxy or a certificate this Mac trusts works here as in a browser. Null when
 * nothing answers. Not net.fetch, which does not say where a redirect led.
 */
const get = (from: URL) => new Promise<Answer | null>((done) => {
  let url = from.href;
  const request = net.request({ url, credentials: 'omit' });
  const end = (answer: Answer | null) => { clearTimeout(timer); done(answer); request.abort(); };
  const timer = setTimeout(() => end(null), 20_000);
  request.on('redirect', (_status, _method, next) => { url = next; });
  request.on('response', (response) => {
    response.on('error', () => {});
    end({ status: response.statusCode, type: String(response.headers['content-type'] ?? ''), url });
  });
  request.on('error', () => end(null));
  request.end();
});

export async function inspectAddress(typed: string): Promise<DesignResult> {
  const given = typed.trim();
  const scheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(given);
  let url: URL;
  try { url = new URL(scheme ? given : `https://${given}`); } catch { return no(NOT_ONE); }
  if (!/^https?:$/.test(url.protocol) || !/^(localhost|\[.+\]|.+\..+)$/.test(url.hostname)) return no(NOT_ONE);
  // A sign-in, a search and a place on the page are no part of where the site is.
  url = new URL(url.pathname, url.origin);

  let answer = await get(url);
  if (!answer && !scheme) {
    url.protocol = 'http:';
    answer = await get(url);
  }
  if (!answer) return no(`${url.host} did not answer. Check the address, and that this Mac is online.`);
  if (answer.status === 401 || answer.status === 403) return no(`${url.host} would not show the page (${answer.status}). Neptune can rebuild only what anyone can open without signing in.`);
  if (answer.status >= 400) return no(`${url.host} answered with an error (${answer.status}). Check the address.`);
  if (!/html/i.test(answer.type)) return no('That address is a file and not a web page.');

  // Where it ended up: the plugin copies pages of one host, and a site often sends example.com to www.example.com.
  const end = new URL(answer.url);
  const address = new URL(end.pathname, end.origin).href;
  return {
    ok: true,
    design: { kind: 'url', picked: given, dir: address, shown: address, name: end.hostname.replace(/^www\./, ''), pages: [], stylesheets: 0, images: 0, isPackage: false },
  };
}
