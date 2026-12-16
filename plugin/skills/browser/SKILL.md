---
name: browser
description: How to use the Neptune app's own browser in place of Claude in Chrome. Load it before any browser work in this session, in the main conversation and in every subagent: html-to-block-theme's comparison harness, a page of its own, the block editor or the Site Editor, and fig-to-html's checks of the pages it writes.
---

# Neptune's browser

This session runs in the Neptune app, which has a browser of its own: one Chromium page, out of sight, always 1600×1000 CSS pixels. Use its tools wherever a guide names a Claude in Chrome or Chrome DevTools tool. What this skill does not mention, the guides decide, the comparison harness above all.

Use no other browser for the build: not Claude in Chrome, Chrome DevTools, Playwright or `computer`, whichever of them the session has. Kosh is the exception: its tests run in Kosh's own browser, as its skills say.

## Tools

| The guides name | Call | Notes |
|---|---|---|
| `tabs_context_mcp` | `mcp__neptune__status {}` | Not needed before the other tools. It also lists the page's frames, by name and URL. |
| `tabs_create_mcp`, `navigate`; DevTools `new_page` | `mcp__neptune__navigate {url}` | Returns the final URL and the HTTP status. Only `localhost` and `127.0.0.1` addresses load and, when the run rebuilds a live site, that site's own. |
| `tabs_close_mcp` | none | Nothing to close. |
| `javascript_tool`; DevTools `evaluate_script` | `mcp__neptune__evaluate {expression, frame?}` | Top-level `await` works. Results come back whole up to 50,000 characters. One call runs for 120 seconds at most: split long sweeps. |
| `computer` `screenshot` | `mcp__neptune__screenshot {}` | The viewport. `fullPage: true` takes the whole document. |
| `computer` `zoom` | `mcp__neptune__screenshot {clip: {x, y, width, height}, scale}` | A `scale` of 2 to 4 is a sharp zoom. |
| a screenshot kept as a file | `mcp__neptune__screenshot {…, file}` | `file` is the full path of a `.png` in the folder this session works in. |
| `computer` `left_click`; a click by `ref` or `uid` | `mcp__neptune__pointer {action: "click", x, y}` | Scroll the element into view with `evaluate`, then take the point from its `getBoundingClientRect()`. `"move"` hovers, `"tap"` touches. |
| `computer` key presses | `mcp__neptune__key {key, modifiers?}` | One key a call. It returns what has focus and whether `:focus-visible` matches. |
| `resize_window` | none | The harness sets the panes' width. |
| DevTools `emulate` with `390x844x2,mobile,touch` | `mcp__neptune__emulate {width: 390, height: 844, deviceScaleFactor: 2, mobile: true, touch: true}` | Then `navigate`. Leave the block editor or the Site Editor first: WordPress can save the layout it takes at phone width as the user's preference. `emulate {}` clears it: call that before loading the harness again. |
| `read_console_messages` | `mcp__neptune__console {clear?}` | Cross-origin frames included. |
| `read_page`, `find`, `get_page_text`, `form_input`, `browser_batch`, `gif_creator` | none | Read and set the DOM with `evaluate`. |

## fig-to-html's checks

- It loads no file, so serve `<out>/handoff/source/` on `127.0.0.1` and stop the server at the end of the run.
- `emulate {width, height, reducedMotion: "reduce"}` before `navigate` gives a page any width from 100 up, so no iframe is needed for a phone, whatever the guide says of headless browsers. With no `deviceScaleFactor` the page keeps this Mac's own, often 2; a screenshot is 1 image pixel per CSS pixel all the same.
- A picture's long edge is kept within 2000 pixels. Compare a tall page a piece at a time: scroll, then `clip`.
- `page-audit.js` goes to `evaluate` as its `expression`.
- fig-to-html's reader draws the frames' pictures with a browser of its own. That is not this one, and needs nothing from you.
- A run with no Studio site has no wp-admin: what is said below about signing in and the editors does not apply.

## A live site

Only when the first message names a live site to rebuild:

- The site's own pages open here, so that a mirrored page can be compared with the live one, as the live site guide asks: one after the other, at the same width, because there is one page. Only its exact host opens: `www.example.com` is not `example.com`. What a page loads from other hosts still loads.
- Look, and change nothing. A request other than GET, HEAD or OPTIONS to any address off this Mac is refused, and so is a web socket, and the console says so. A link can act as well, such as one that adds to a cart: do not press it, on the live page or on its copy.
- Each load counts as a visit in the site's statistics. Open a live page once, and do everything else on the mirror.

## Steps written for Claude in Chrome

These do not apply here:

- **Tabs.** There is one page. A page of its own is a `navigate` that replaces the harness. To go back, load a fresh harness URL, then run `h2bt.ready()` and `h2bt.prepare()`.
- **Permissions.** There is no extension, and nothing asks the person before a script runs.
- **Signing in.** The app signed this browser in to wp-admin before the session began. If it asks to log in all the same, `navigate` to `<site-url>/studio-auto-login?redirect_to=%2Fwp-admin%2F`. Type no password. Opening WP Admin from Studio signs in a different browser. Being signed in, a page of the site opened on its own has the admin bar, which a visitor does not see: leave it out of what you measure.
- **A hidden tab.** The page always reports itself visible and focused: transitions run, lazy images load and a key press moves focus. So look at the focus ring here with `key` `Tab`, as well as by the static check.
- **Dialogs.** `alert`, `confirm` and `prompt` never show (`confirm` returns false), and a "Leave site?" prompt is skipped without saving. Discard an editor's unsaved changes before leaving all the same.

These still do:

- The harness's own limits: no touch in a pane, a fresh URL to change pages, and loading it from the WordPress origin for hover, for a cookie, or for a page that refuses to be framed.
- In the editor, read `wp.data` in the top page, with no `frame`, and the canvas's document with `frame: "editor-canvas"`.

The page prefers light unless `emulate` sets `colorScheme`, whatever this Mac is set to.

The person sees a picture of this page every few seconds. Do nothing for its sake.
