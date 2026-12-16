# Neptune

A Mac app that turns a design, or a live site, into a WordPress block theme. It has four runs:

| Run | Takes | Gives |
|---|---|---|
| **HTML to theme** | A folder of HTML files | A block theme on a local WordPress site |
| **URL to theme** | The address of a live site | A block theme that rebuilds it, on a local WordPress site |
| **Figma to HTML** | A `.fig` file | Responsive HTML pages with design notes, in a folder |
| **Figma to theme** | A `.fig` file | Both, one after the other |

Neptune is a window around two plugins for Claude Code, [html-to-block-theme](https://github.com/a8cteam51/claude-code-plugins/tree/trunk/plugins/html-to-block-theme) and [fig-to-html](https://github.com/a8cteam51/claude-code-plugins/tree/trunk/plugins/fig-to-html). It checks that your Mac has what they need, takes your design, makes or picks a local WordPress site, and does the work in your own Claude Code, in a real terminal you can see and type in.

**This is a prototype.** No run has been taken from start to finish in it yet.

## What you need

Neptune checks what the run you choose needs. Where it can fix something, it shows a button that runs the command in front of you.

- A Mac.
- [Claude Code](https://claude.com/claude-code), signed in. A Claude plan is what it has been tried with; an API key or a cloud provider has not been.
- Node.js 22.15 or later.
- Optional: [Kosh](https://github.com/a8cteam51/kosh), which tests what was built.

For a theme:

- The html-to-block-theme plugin, 0.30.0 or later.
- [WordPress Studio](https://developer.wordpress.com/studio/), with its command line turned on in its settings, and its tools connected to Claude Code.
- Python 3 and Git.

From a Figma file:

- The fig-to-html plugin, 0.7.0 or later. No Figma app or account is needed.
- Chrome, Edge, Brave or Chromium, which the plugin uses out of sight to draw each frame's picture.

## Use it

1. Drop a design on the window: a folder of HTML files, a handoff package (`views.md` beside a `source/` folder), or a `.fig` file (in Figma: File → Save local copy). Neptune picks the run that fits, and you can change it at the top. To rebuild a live site, choose **URL to theme** and enter its address. Use a site you own, or have permission to rebuild.
2. For a live site, say which pages to rebuild, whether you have the licence to copy its paid fonts, and whether to fix the original's faults. With no pages named, Claude lists what the site has and asks you in the first few minutes, so stay until it has. For a Figma file, say which pages or frames to convert. In the first few minutes Claude shows what it found and may ask you to choose, so stay until it has.
3. Choose a Studio site, or have a new one made. Figma to HTML needs none: it puts its pages in a folder beside the file, or where you say.
4. For a theme, answer the questions the plugin leaves to you:
   - **Blocks:** which repository to reuse blocks from when the design needs one WordPress lacks, or none.
   - **Forms:** which plugin the forms use. Only Jetpack forms are built; for any other plugin each form is left as a marked placeholder.
5. Press **Start the build**, or **Start converting** for Figma to HTML. If Claude asks whether you trust the folder it works in, answer in the terminal.

The sidebar shows how far the build is and what to do next, such as answering Claude in the terminal. Above the terminal, or beside it in a wide window, is a picture of Claude's browser, where it compares the design with the site. It is taken every five seconds, when something has changed. Drag the line between the two to resize them, and double-click it to put it back. A build can take a few hours. The Mac is kept awake while it runs, but closing a laptop's lid still puts it to sleep.

Closing the window leaves the build running. Quitting stops it, and **Carry on** under Recent runs picks it up again.

By default Claude runs in Claude Code's auto mode, so routine commands do not wait for you. Turn off **Let Claude work without asking about routine steps** to be asked each time.

## Opening a downloaded copy

Neptune is not notarised by Apple, so macOS blocks it the first time. Try to open it once, then go to System Settings → Privacy & Security and press **Open Anyway**.

## What it does with your account

Neptune starts the `claude` command you installed, unchanged, as a Terminal window would. It never asks for, reads or stores your Claude sign-in. Your own Claude Code settings and plugins apply to the build.

It gives Claude permission to read the folders you chose and to use Neptune's browser, and starts it in the site's folder or, for Figma to HTML, in the one the pages go in.

## Work on it

```sh
npm install
npm start
npm run check      # the whole app, hidden, against stand-ins for claude and studio
npm run package    # dist/Neptune-<version>-arm64.zip and -x64.zip
```

- `src/main`: the checks, the folder and site handling, the terminal, and the progress read from the files the plugins write: the site's `.h2bt/`, and the design package.
- `src/main/browser.ts`, `browser-tools.ts` and `mcp.ts`: Claude's browser, what Claude can do in it, and the local address Claude reaches it at.
- `src/main/address.ts`: the look at a live site's address before a run is made for it.
- `plugin`: a small Claude Code plugin that Neptune loads for its own sessions. `browser` tells Claude how to use this browser where the plugins' guides name another. `figma-to-theme` joins the two plugins for a Figma to theme run. (html-to-block-theme has a skill of its own for that, which works only with a project repository made from our template.)
- `src/renderer`: the window.
- `src/shared/types.ts`: what the two say to each other.

The questions are the plugin's own settings (`userConfig` in its `plugin.json`), those its html-to-block-theme skill reads. A setting a later version adds is asked in the plugin's own words until `Questions.tsx` has better ones. The answers are passed for that one session with `--settings`, so nothing is written to the person's Claude Code settings. They start from the last build's answers, then from what the person set with `/plugin configure`, then from the plugin's defaults.

Claude's browser is a page out of sight, always 1600 by 1000, so what Claude measures does not depend on your window. It loads only pages served on this Mac and, in a URL to theme run, those of the site being rebuilt. In that run it only reads from other computers: a request other than GET, HEAD or OPTIONS is refused, and so is a web socket, so no form is sent and no order placed. Claude reaches it over MCP at a `127.0.0.1` address that needs a token, which is new for each build and is in a file only you can read. The html-to-block-theme plugin is told to use it through its `browser` setting, and Claude in Chrome is off for the session.

In a Figma to theme run the design package is in the site's `design/` folder, beside `wp-content` and not in it, so it is not part of the theme.

The model and effort every run uses are read from the installed html-to-block-theme plugin, so a new plugin version needs no new Neptune. Claude reports whether it is working or waiting through [OSC 7501](https://code.claude.com/docs/en/terminal-config), which needs Claude Code 2.1.295 or later.

In a URL to theme run the plugin copies the site's pages into the Studio site's `.h2bt/mirror/` folder and builds from the copy. The app answers in its first message what the plugin's guide for live sites asks first.

## Known limits

- URL to theme reads only what anyone can open without signing in. A site that turns automated requests away, or draws its pages wholly by script, may not copy well.
- One build at a time.
- Kosh tests the finished site in a browser of its own, which the picture does not show.
- Stopping a build leaves the plugin's local preview server running until the build is carried on or the Mac restarts.
- There is no automatic update.
