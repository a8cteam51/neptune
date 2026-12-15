---
name: figma-to-theme
description: Takes a Figma file to a block theme on a local Studio site in one run, inside the Neptune app. It runs fig-to-html and then html-to-block-theme, with nobody between them. The Neptune app starts it, with what both need. Use it, and not html-to-block-theme:fig-to-block-theme, in a session the app started, because that one works only with a project repository and the app's sites have none.
---

# From a Figma file to a block theme, in Neptune

Two skills do the work: `fig-to-html:fig-to-html` writes the design package, and `html-to-block-theme:html-to-block-theme` builds the theme from it. Each was written to be started by a person. This skill holds only what is between them, so that the person can leave once the frames are agreed.

Follow each skill as it is written. Where one would ask something the first message answers, use that answer. Where one ends by telling the person the next step, take that step in the same turn.

The app has made or chosen the Studio site and started it. There is no project repository: make none, commit nothing, and do not run `studio-repo-clone`.

## 1. Ask everything while the person is here

1. **The theme's preconditions.** Run html-to-block-theme's preconditions on the session and the site, all but the ones about the design, and only as far as they read: what they write (`run.json`, the folders, the new theme) waits for step 3, where they run again. One that fails stops the run now, and not after the conversion. Where one of them, or its *Start or resume*, would ask about this site (an earlier build, templates stored in its database), ask now.
2. **The permissions.** Run html-to-block-theme's trial of everything the unattended run needs (its Phase 1, step 1) as far as it goes without a design or a new theme, and remove what it wrote, so that a permission prompt comes now. Its trial runs again in step 3, and by then nothing in it should ask.
3. **The frames.** Follow fig-to-html's steps 1 and 2, with the first message's answers. Its questions about which frames to convert are the last thing needed from the person.

Then say in one line that nothing more is needed from them, and go on in the same turn.

## 2. The design

Follow the rest of fig-to-html, with `--out "<site>/design"`. With Kosh installed, its tests of the pages are part of this step.

Its report is not the end of the turn. Keep what it says for step 4.

**If its package check still fails, stop** and say what failed. A theme built from a package that does not pass is hours spent on the wrong thing.

## 3. The theme

Follow html-to-block-theme for the site, with `<site>/design/handoff/source` as its design directory. A new theme is named after the site. It runs to its report by its own rules, and with Kosh installed through its tests of the built site. What stops it stops this run.

## 4. The report

One message, at the end. html-to-block-theme's report leads. Add from fig-to-html's, briefly: what was inferred, what the package still lacks, what the design fails that is the designer's to fix, and each typeface with the font file the theme ships for it or what stands in for it.

## After an interruption

What is on disk says where the run is:

| What exists | Take it up at |
|---|---|
| No `<site>/design/handoff/annotations.md` | Step 2. Keep what is in `design/extract/` and `design/handoff/`. With neither there, step 1. |
| That file, and no `.h2bt/run.json` for this design | Run fig-to-html's package check again. With Kosh installed, `<site>/design/kosh-findings.md` must also begin `Status: done`. Both hold: step 3. Otherwise step 2. |
| `.h2bt/run.json` for this design | Step 3: html-to-block-theme resumes its own run from that file. |
