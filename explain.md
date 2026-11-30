# How “GitHub → Commit Changes…” works

This document explains the implementation behind the `gh` branch feature:

> One commit message commits **all** edited GitHub files to the selected branch.

The important idea is that GitHub files are opened as ordinary editor documents,
but each document carries extra `gh` metadata (repo, path, branch). The commit
command collects every document that has both that metadata and unsaved changes,
then uses the **Git Data API** to create a single commit containing all of them.

---

## 1. Entry point: from `main.js` to the command

`src/main.js` only boots the app:

```js
import { boot } from "./editor/boot.js";
boot();
```

`boot.js` imports `register-commands.js`, which now also imports the GitHub
commands. The menu command is registered in
`src/editor/commands/github-commands.js`:

```js
cmd('gh.commit', 'GitHub', 'Commit Changes…', '', commitChanges);
```

`CONFIG.MENUS.GitHub` lists that id, so the menu item appears automatically:

```js
GitHub: ['gh.auth', 'gh.repo', 'gh.file', 'gh.commit', '-', 'gh.signOut']
```

When the menu item is clicked, `Commands.exec('gh.commit')` calls `commitChanges()`
from `src/editor/github.js`.

---

## 2. Tagging a document with its GitHub origin

Opening a file from GitHub goes through `openFile()`:

```js
const { text, sha } = await readFile(path);
const doc = Docs.create({
  name: path.split('/').pop(),
  text,
  gh: { ...key, branch: ctx.branch, sha }
});
Docs.activate(doc, App.active);
```

`key` is `{ owner, repo, path }`. `Docs.create()` stores that object on the
document as `doc.gh`:

```js
const doc = { id, name: o.name, lang, handle: o.handle || null,
              gh: o.gh || null, /* ... */ };
```

`Persist.save()` / `Persist.restore()` include `gh` in the session data, so even
after a page reload the editor still knows which repository and path a tab came
from.

---

## 3. Collecting the edited files

The commit command does not ask you to pick files. It derives the file list from
the open tabs:

```js
const changes = Docs.list
  .filter(d => d.gh && isModified(d))
  .map(d => ({
    path: d.gh.path,
    text: d.sessions[0].getValue(),
    doc: d
  }));
```

- `d.gh` means “this tab came from GitHub”.
- `isModified(d)` checks the Ace undo manager’s clean/dirty state.
- `text` is the current editor content, not the content originally downloaded.

If nothing matches, it shows a warning and stops. It also asks for the commit
message once, for the whole batch:

```js
const message = await Dialog.prompt(
  'Commit to GitHub',
  `Commit ${changes.length} file(s) to ${ctx.full_name} on ${ctx.branch}:`,
  ''
);
```

The branch comes from the repository context saved when you picked the repo in
the `!` palette:

```js
setContext({
  owner: r.owner.login,
  repo: r.name,
  branch: r.default_branch,
  default_branch: r.default_branch,
  full_name: r.full_name
});
```

---

## 4. Why the Git Data API is used

Naively calling the Contents API once per file would create **one commit per
file**. To get one commit with many files, the code uses GitHub’s Git Data API:

```js
export async function commitFiles(message, changes) {
  const ctx = context();

  // 1. Upload every changed file as a Git blob.
  const entries = [];
  for (const c of changes) {
    const blob = await request(`/repos/${ctx.owner}/${ctx.repo}/git/blobs`, {
      method: 'POST',
      body: { content: c.text, encoding: 'utf-8' }
    });
    entries.push({ path: c.path, mode: '100644', type: 'blob', sha: blob.sha });
  }

  // 2. Find the current branch tip and its tree.
  const ref = await request(`/repos/${ctx.owner}/${ctx.repo}/git/ref/heads/${ctx.branch}`);
  const head = await request(`/repos/${ctx.owner}/${ctx.repo}/git/commits/${ref.object.sha}`);

  // 3. Build a new tree from the old tree plus the new blobs.
  const tree = await request(`/repos/${ctx.owner}/${ctx.repo}/git/trees`, {
    method: 'POST',
    body: { base_tree: head.tree.sha, tree: entries }
  });

  // 4. Create one commit pointing at the new tree and old commit as parent.
  const commit = await request(`/repos/${ctx.owner}/${ctx.repo}/git/commits`, {
    method: 'POST',
    body: { message, tree: tree.sha, parents: [ref.object.sha] }
  });

  // 5. Move the branch to the new commit (fast-forward only).
  await request(`/repos/${ctx.owner}/${ctx.repo}/git/refs/heads/${ctx.branch}`, {
    method: 'PATCH',
    body: { sha: commit.sha, force: false }
  });

  return commit.sha;
}
```

In order, the API calls are:

1. `POST /git/blobs` — once per edited file; returns a blob SHA.
2. `GET /git/ref/heads/<branch>` — current commit SHA of the branch.
3. `GET /git/commits/<sha>` — the current tree SHA.
4. `POST /git/trees` — new tree using `base_tree` + the changed blobs.
5. `POST /git/commits` — one commit with the typed message and the old commit as parent.
6. `PATCH /git/refs/heads/<branch>` — move the branch pointer to the new commit.

`force: false` is deliberate: if someone else pushed to the branch while you were
editing, GitHub rejects the ref update instead of overwriting their work.

---

## 5. Finishing up

After the API succeeds, the local documents are marked clean so they no longer
count as unsaved changes:

```js
const sha = await commitFiles(message.trim(), changes);
changes.forEach(c => {
  c.doc.gh.sha = sha;
  Docs.markClean(c.doc);
});
toast(`Committed ${changes.length} file(s) · ${sha.slice(0, 7)}`, { icon: 'bi-github' });
```

`Docs.markClean()` also schedules persistence, so the cleared dirty flag is
saved to local storage.

---

## 6. Supporting pieces

- **Auth:** `signIn()` stores a PAT with `Store.set('ghToken', ...)`, verifies it
  with `GET /user`, and clears it if GitHub returns `401`.
- **Repo/file picking:** `Palette.registerMode('!')` adds an async palette mode.
  Typing `!` lists repos; selecting one stores the context and reopens the palette
  in file mode. Files are fuzzy-filtered with the existing `fuzzy()` helper.
- **Reading files:** `readFile()` uses `GET /contents/<path>?ref=<branch>` and
  decodes GitHub’s Base64 content with the existing `base64ToUtf8()` from
  `share.js`.
- **Bundle:** `app.js` is regenerated from `src/` with esbuild, because
  `index.html` loads the prebuilt classic-script bundle.

---

## Short version

1. Open repo files → each tab gets a `gh = { owner, repo, path, branch }` tag.
2. Edit locally → Ace marks those tabs dirty.
3. **GitHub → Commit Changes…** → collect all dirty `gh` tabs, ask for one message.
4. Upload blobs, build one tree, create one commit, fast-forward the branch.
5. Mark the tabs clean and show the short commit SHA.
