/* GitHub integration: token auth, repository/file palette, and batched commits. */
import { Store } from "./util.js";
import { Dialog } from "./dialog.js";
import { Palette } from "./palette.js";
import { Commands } from "./commands.js";
import { toast } from "./toast.js";
import { Docs, isModified } from "./docs.js";
import { App } from "./app.js";
import { Langs } from "./langs.js";
import { fuzzy, hlHtml } from "./fuzzy.js";
import { base64ToUtf8 } from "./share.js";

const API = 'https://api.github.com';
const TOKEN_KEY = 'ghToken';
const CTX_KEY = 'ghRepo';
/** Which repo/file list the `!` palette currently shows. */
let pickerMode = 'repos';

/** Returns the stored personal access token. */
export const token = () => Store.get(TOKEN_KEY, '') || '';
/** Saves (or, with an empty value, clears) the personal access token. */
export function setToken(t) { if (t && t.trim()) Store.set(TOKEN_KEY, t.trim()); else Store.remove(TOKEN_KEY); }
/** Removes the stored personal access token. */
export const clearToken = () => Store.remove(TOKEN_KEY);
/** Returns the selected repository context, if any. */
export const context = () => Store.getJSON(CTX_KEY, null);
/** Saves the selected repository context. */
export const setContext = repo => Store.setJSON(CTX_KEY, repo);
/** True when the user has entered a token. */
export const isAuthed = () => !!token();

/** Builds the HTTP headers for an authenticated GitHub API call. */
function headers() {
  return {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    Authorization: `Bearer ${token()}`
  };
}
/** Calls the GitHub REST API, parses JSON, and throws a readable error on failure. */
async function request(path, { method = 'GET', body } = {}) {
  const res = await fetch(API + path, {
    method,
    headers: headers(),
    body: body == null ? undefined : JSON.stringify(body)
  });
  let data = null;
  try { data = await res.json(); } catch (e) { /* an empty response is fine for PATCH */ }
  if (!res.ok) {
    const msg = (data && (data.message || data.error_description)) || `${res.status} ${res.statusText}`;
    if (res.status === 401) clearToken();
    throw new Error(msg);
  }
  return data;
}
/** URL-encodes each path segment while keeping the slashes intact. */
const encodePath = p => String(p).split('/').map(encodeURIComponent).join('/');

/** Lists repositories visible to the authenticated user, newest first. */
export const listRepos = () => request('/user/repos?per_page=100&sort=updated&affiliation=owner,collaborator,organization_member');
/** Returns all blob paths in the selected repository's current branch. */
export async function repoTree() {
  const ctx = context();
  if (!ctx) throw new Error('Choose a repository first');
  const data = await request(`/repos/${ctx.owner}/${ctx.repo}/git/trees/${encodeURIComponent(ctx.branch)}?recursive=1`);
  if (data.truncated) toast('GitHub truncated the file list for this repository', { type: 'warn' });
  return data.tree.filter(e => e.type === 'blob' && e.path).map(e => e.path);
}
/** Reads one repository file and decodes its Base64 content. */
export async function readFile(path) {
  const ctx = context();
  const data = await request(`/repos/${ctx.owner}/${ctx.repo}/contents/${encodePath(path)}?ref=${encodeURIComponent(ctx.branch)}`);
  return { text: base64ToUtf8(String(data.content || '').replace(/\s/g, '')), sha: data.sha };
}

/** Opens a repository file as a local document tagged with its GitHub origin. */
export async function openFile(path) {
  const ctx = context();
  if (!ctx) throw new Error('Choose a repository first');
  const key = { owner: ctx.owner, repo: ctx.repo, path };
  const existing = Docs.list.find(d => d.gh && d.gh.owner === key.owner && d.gh.repo === key.repo && d.gh.path === key.path && !isModified(d));
  if (existing) { Docs.activate(existing, App.active); return existing; }
  const { text, sha } = await readFile(path);
  const doc = Docs.create({ name: path.split('/').pop(), text, gh: { ...key, branch: ctx.branch, sha } });
  Docs.activate(doc, App.active);
  toast(`Opened ${ctx.full_name || ctx.owner + '/' + ctx.repo}/${path}`, { icon: 'bi-github' });
  return doc;
}

/** Creates one commit containing every changed GitHub document (Git Data API). */
export async function commitFiles(message, changes) {
  const ctx = context();
  if (!ctx) throw new Error('Choose a repository first');
  const entries = [];
  for (const c of changes) {
    const blob = await request(`/repos/${ctx.owner}/${ctx.repo}/git/blobs`, { method: 'POST', body: { content: c.text, encoding: 'utf-8' } });
    entries.push({ path: c.path, mode: '100644', type: 'blob', sha: blob.sha });
  }
  const ref = await request(`/repos/${ctx.owner}/${ctx.repo}/git/ref/heads/${encodeURIComponent(ctx.branch)}`);
  const head = await request(`/repos/${ctx.owner}/${ctx.repo}/git/commits/${ref.object.sha}`);
  const tree = await request(`/repos/${ctx.owner}/${ctx.repo}/git/trees`, { method: 'POST', body: { base_tree: head.tree.sha, tree: entries } });
  const commit = await request(`/repos/${ctx.owner}/${ctx.repo}/git/commits`, { method: 'POST', body: { message, tree: tree.sha, parents: [ref.object.sha] } });
  await request(`/repos/${ctx.owner}/${ctx.repo}/git/refs/heads/${encodeURIComponent(ctx.branch)}`, { method: 'PATCH', body: { sha: commit.sha, force: false } });
  return commit.sha;
}

/** Opens the `!` palette in repository or file mode. */
export function showPicker(mode) {
  pickerMode = mode;
  Palette.show('!');
}

/** Prompts for a PAT, verifies it with /user, and stores it. */
export async function signIn() {
  const entered = await Dialog.prompt('GitHub token', 'Paste a personal access token with repo access (leave empty to clear).', token());
  if (entered == null) return;
  if (!entered.trim()) { clearToken(); toast('GitHub token cleared'); return; }
  setToken(entered);
  try {
    const user = await request('/user');
    toast(`Signed in as ${user.login}`, { icon: 'bi-github' });
  } catch (e) {
    clearToken();
    toast('GitHub sign-in failed: ' + e.message, { type: 'error' });
  }
}
/** Forgets the stored token but keeps the selected repository. */
export function signOut() { clearToken(); toast('GitHub token cleared'); }

/** Commits all changed GitHub files with one user-supplied message. */
export async function commitChanges() {
  const changes = Docs.list.filter(d => d.gh && isModified(d)).map(d => ({ path: d.gh.path, text: d.sessions[0].getValue(), doc: d }));
  if (!changes.length) { toast('No edited GitHub files to commit', { type: 'warn' }); return; }
  const ctx = context();
  if (!ctx) { toast('Choose a repository first', { type: 'warn' }); return; }
  const message = await Dialog.prompt('Commit to GitHub', `Commit ${changes.length} file(s) to ${ctx.full_name || ctx.owner + '/' + ctx.repo} on ${ctx.branch}:`, '');
  if (message == null || !message.trim()) return;
  toast('Committing to GitHub…', { icon: 'bi-hourglass-split' });
  try {
    const sha = await commitFiles(message.trim(), changes);
    changes.forEach(c => { c.doc.gh.sha = sha; Docs.markClean(c.doc); });
    toast(`Committed ${changes.length} file(s) · ${sha.slice(0, 7)}`, { icon: 'bi-github' });
  } catch (e) {
    toast('GitHub commit failed: ' + e.message, { type: 'error' });
  }
}

/** Registers the `!` palette mode that lists repositories and repository files. */
Palette.registerMode('!', {
  mode: 'gh',
  icon: 'bi-github',
  placeholder: 'GitHub: type to filter repos, then files',
  hint: ['<kbd>↑</kbd><kbd>↓</kbd> navigate', '<kbd>Enter</kbd> open', '<kbd>Esc</kbd> close'],
  async items(q) {
    const query = q.trim();
    if (!isAuthed()) return [{ key: 'auth', icon: '<i class="bi bi-key"></i>', html: 'Set a GitHub token to continue', right: '<span class="badge-r">Enter</span>', run: () => Commands.exec('gh.auth') }];

    if (pickerMode === 'repos') {
      const repos = await listRepos();
      const arr = repos.map(r => { const m = fuzzy(query, r.full_name); return m ? { r, m } : null; }).filter(Boolean);
      if (query) arr.sort((a, b) => b.m.score - a.m.score);
      if (!arr.length) return [{ key: 'none', disabled: true, html: 'No repositories match', right: '' }];
      return arr.slice(0, 150).map(({ r, m }) => ({
        key: r.full_name,
        icon: `<i class="bi ${r.private ? 'bi-lock' : 'bi-repo'}"></i>`,
        html: hlHtml(r.full_name, query ? m.idx : []),
        right: `<span>${r.private ? 'private' : 'public'}</span>`,
        run: () => {
          setContext({ owner: r.owner.login, repo: r.name, branch: r.default_branch, default_branch: r.default_branch, full_name: r.full_name });
          toast(`Selected ${r.full_name}`, { icon: 'bi-github' });
          showPicker('files');
        }
      }));
    }

    const ctx = context();
    if (!ctx) return [{ key: 'repo', icon: '<i class="bi bi-repo"></i>', html: 'Choose a repository first', right: '<span class="badge-r">Enter</span>', run: () => showPicker('repos') }];
    const paths = await repoTree();
    const arr = paths.map(p => { const m = fuzzy(query, p); return m ? { p, m } : null; }).filter(Boolean);
    if (query) arr.sort((a, b) => b.m.score - a.m.score);
    if (!arr.length) return [{ key: 'none', disabled: true, html: 'No files match', right: '' }];
    return arr.slice(0, 300).map(({ p, m }) => {
      const lang = Langs.detect(p);
      const edited = Docs.list.some(d => d.gh && d.gh.owner === ctx.owner && d.gh.repo === ctx.repo && d.gh.path === p && isModified(d));
      return {
        key: p,
        icon: `<i class="bi ${Langs.icon(lang)}" style="color:${Langs.color(lang)}"></i>`,
        html: hlHtml(p, query ? m.idx : []),
        right: `${edited ? '<span style="color:var(--accent)">● edited</span>' : ''}<span>${Langs.name(lang)}</span>`,
        run: () => openFile(p).catch(err => toast('GitHub open failed: ' + err.message, { type: 'error' }))
      };
    });
  }
});
