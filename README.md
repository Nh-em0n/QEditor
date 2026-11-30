## QEditor

![screenshot_QEditor](https://i.imgur.com/pps33U9.png)

[QEditor](https://nh-em0n.github.io/QEditor/) a Sublime like web text editor — written in pure vanilla JS

A keyboard-driven, multi-pane code editor that runs in the browser. It uses **plain
JavaScript ES modules** — no framework, no TypeScript, no CSS utility build step.

### Run it

**Just double-click `index.html`.** No server, install, or internet connection is
needed: `app.js` is a prebuilt classic-script bundle of the ES modules, and all
Ace / Bootstrap / icon assets are vendored in `vendor/`.

### Share code through the URL

Append a Base64-encoded UTF-8 code fragment to the page URL, e.g.
`index.html#SGVsbG8sIHdvcmxkIQ==`. On load the editor decodes the fragment and
opens the code in a new tab named `Shared code.txt`. Changing the fragment in the
address bar opens the new code too. Use **File → Copy Code Link** (or the command
palette) to create such a link from the active document; encoding/decoding lives in
`src/editor/share.js` (`utf8ToBase64` / `base64ToUtf8`).

### GitHub editing

Use the **GitHub** menu (or the command palette) to authenticate with a personal
access token, pick one of your repositories, and open any file from it. Edits stay
local until you choose **GitHub → Commit Changes…**, which asks for one commit
message and commits every edited GitHub file together to the selected branch.
The token and selected repository are remembered in local storage; the token is
cleared automatically if GitHub rejects it.

There are no npm files. `src/` is the readable ES-module source; `app.js` is the
prebuilt bundle the page loads. If you edit `src/`, regenerate `app.js` with esbuild:

```bash
esbuild src/main.js --bundle --format=iife --target=es2020 --outfile=app.js --legal-comments=none
```

### Project structure

```
index.html                 static UI shell, local vendor scripts, loads app.js
app.js                     generated double-click bundle (rebuild command above)
vendor/                    local Bootstrap, Bootstrap Icons and Ace libraries
src/main.js                ES-module entry point: calls boot()
src/editor/
  config.js                constants, Ace setup, themes/fonts/languages data
  util.js  state.js        DOM/storage helpers, persisted settings
  commands.js              command registry
  commands/*.js            command definitions grouped by feature
  keys.js                  keybinding + chord manager
  boot.js                  wires the shell, restores the session, starts the app
  app.js  docs.js          active pane state, documents, sessions, tab lifecycle
  files.js  folders.js     file I/O and the open-folder explorer
  share.js                Base64 URL code links and fragment loading
  github.js               GitHub token auth, repo/file palette, batched commits
  commands/github-commands.js  GitHub command definitions
  persist.js               hot-exit session persistence
  panes.js  minimap.js     Ace panes and the canvas minimap
  find.js  ops.js          find/replace and multi-cursor editing operations
  ui.js  layout.js         chrome, fonts, panes-as-CSS-grid layouts
  tabs.js  sidebar.js  status.js  menus.js  settings.js  picker.js
  palette.js  fuzzy.js     command palette, file/line/symbol search
  dialog.js  toast.js  sheet.js  langs.js  themes.js  samples.js
  editor.css               all editor styles
```

Every function and method carries a one-line JSDoc comment describing its purpose.
