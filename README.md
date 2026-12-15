# Neptune

A Mac app that turns a folder of HTML files into a WordPress block theme.

Neptune is a window around the [html-to-block-theme](https://github.com/a8cteam51/claude-code-plugins/tree/trunk/plugins/html-to-block-theme) plugin for Claude Code. It checks that your Mac has what the plugin needs, takes your folder, makes or picks a local WordPress site, and runs the build in your own Claude Code, in a real terminal you can see and type in.

**This is a prototype.** No full build has been run through it yet.

## What you need

Neptune checks all of this when it opens. Where it can fix something, it shows a button that runs the command in front of you.

- A Mac.
- [Claude Code](https://claude.com/claude-code), signed in. A Claude plan is what it has been tried with; an API key or a cloud provider has not been.
- The html-to-block-theme plugin, 0.30.0 or later, and Studio's tools connected to Claude Code.
- [WordPress Studio](https://developer.wordpress.com/studio/), with its command line turned on in its settings.
- Node.js 22 or later, Python 3 and Git.
- Optional: [Kosh](https://github.com/a8cteam51/kosh), which tests the finished site.

## Use it

1. Drop a folder of HTML files on the window, or choose one. A handoff package (`views.md` beside a `source/` folder) works too.
2. Choose a Studio site, or have a new one made.
3. Answer the questions the plugin leaves to you:
   - **Blocks:** which repository to reuse blocks from when the design needs one WordPress lacks, or none.
   - **Forms:** which plugin the forms use. Only Jetpack forms are built; for any other plugin each form is left as a marked placeholder.
4. Press **Start the build**. If Claude asks whether you trust the site's folder, answer in the terminal.

The sidebar shows how far the build is and says when Claude needs an answer. Above the terminal is a picture of Claude's browser, where it compares the design with the site. It is taken every five seconds, when something has changed. A build can take a few hours. The Mac is kept awake while it runs, but closing a laptop's lid still puts it to sleep.

Closing the window leaves the build running. Quitting stops it, and **Carry on** under Recent builds picks it up again.

By default Claude runs in Claude Code's auto mode, so routine commands do not wait for you. Untick the box to be asked each time.

## Opening a downloaded copy

Neptune is not notarised by Apple, so macOS blocks it the first time. Try to open it once, then go to System Settings → Privacy & Security and press **Open Anyway**.

## What it does with your account

Neptune starts the `claude` command you installed, unchanged, as a Terminal window would. It never asks for, reads or stores your Claude sign-in. Your own Claude Code settings and plugins apply to the build.

It gives Claude permission to read the folder you chose and to use Neptune's browser, and starts it in the site's folder.

## Work on it

```sh
npm install
npm start
npm run check      # the whole app, hidden, against stand-ins for claude and studio
npm run package    # dist/Neptune-<version>-arm64.zip and -x64.zip
```

- `src/main`: the checks, the folder and site handling, the terminal, and the progress read from the site's `.h2bt/` files, which the plugin writes.
- `src/main/browser.ts`, `browser-tools.ts` and `mcp.ts`: Claude's browser, what Claude can do in it, and the local address Claude reaches it at.
- `plugin`: a small Claude Code plugin that Neptune loads for its own sessions. Its one skill tells Claude how to use this browser where the html-to-block-theme guides name Claude in Chrome.
- `src/renderer`: the window.
- `src/shared/types.ts`: what the two say to each other.

The questions are the plugin's own settings (`userConfig` in its `plugin.json`), those its html-to-block-theme skill reads. A setting a later version adds is asked in the plugin's own words until `Questions.tsx` has better ones. The answers are passed for that one session with `--settings`, so nothing is written to the person's Claude Code settings. They start from the last build's answers, then from what the person set with `/plugin configure`, then from the plugin's defaults.

Claude's browser is a page out of sight, always 1600 by 1000, so what Claude measures does not depend on your window. It loads only pages served on this Mac. Claude reaches it over MCP at a `127.0.0.1` address that needs a token, which is new for each build and is in a file only you can read. The html-to-block-theme plugin is told to use it through its `browser` setting, and Claude in Chrome is off for the session.

The model and effort a build runs at are read from the installed plugin, so a new plugin version needs no new Neptune. Claude reports whether it is working or waiting through [OSC 7501](https://code.claude.com/docs/en/terminal-config), which needs Claude Code 2.1.295 or later.

## Known limits

- One build at a time.
- Kosh tests the finished site in a browser of its own, which the picture does not show.
- Stopping a build leaves the plugin's local preview server running until the build is carried on or the Mac restarts.
- There is no automatic update.
