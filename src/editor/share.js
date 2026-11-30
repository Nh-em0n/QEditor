/* Share code through the URL fragment: UTF-8 <-> Base64 and automatic loading. */
import { Docs } from "./docs.js";
import { App } from "./app.js";
import { toast } from "./toast.js";

/** Name used for the tab opened from a shared code URL. */
const SHARED_NAME = 'Shared code.txt';
/** Last fragment already handled, so hashchange does not reopen the same code twice. */
let loadedHash = null;

/** Encodes a UTF-8 string as Base64, in chunks so large files stay memory-safe. */
export function utf8ToBase64(str) {
  const utf8Bytes = new TextEncoder().encode(str);
  let binaryString = '';
  const chunkSize = 0x8000; // Process chunks of 32KB to avoid memory issues
  for (let i = 0; i < utf8Bytes.length; i += chunkSize) {
    const chunk = utf8Bytes.subarray(i, i + chunkSize);
    binaryString += String.fromCharCode.apply(null, chunk);
  }
  return btoa(binaryString);
}

/** Decodes a Base64 string back into a UTF-8 string. */
export function base64ToUtf8(str) {
  const binaryString = atob(str);
  const bytes = new Uint8Array(binaryString.length);
  for (let i = 0; i < binaryString.length; i++) bytes[i] = binaryString.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

/** Returns the code stored in a URL fragment (`base-url#encoded-code-value`), or null. */
export function codeFromHash(hash = location.hash) {
  const raw = String(hash || '').replace(/^#/, '');
  if (!raw) return null;
  let encoded = raw;
  try { encoded = decodeURIComponent(raw); } catch (e) { /* malformed escapes: use the raw fragment */ }
  try { return base64ToUtf8(encoded); } catch (e) { return null; }
}

/** Builds a shareable URL whose fragment contains the Base64-encoded code. */
export function linkForCode(text) {
  return location.href.split('#')[0] + '#' + utf8ToBase64(text);
}

/** Copies text to the clipboard, falling back to a hidden textarea on file:// pages. */
export async function copyText(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(text); return true; }
  } catch (e) { /* fall through to the legacy copy path */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch (e) { return false; }
}

/** Opens code from the current URL fragment in a new tab. */
export function openCodeFromHash() {
  const hash = location.hash;
  if (!hash || hash === loadedHash) return false;
  loadedHash = hash;
  const text = codeFromHash(hash);
  if (text == null) return false;
  const existing = Docs.list.find(d => d.name === SHARED_NAME && d.sessions[0].getValue() === text);
  const doc = existing || Docs.create({ name: SHARED_NAME, text });
  Docs.activate(doc, App.active);
  toast('Loaded code from URL', { icon: 'bi-link-45deg' });
  return true;
}

/** Loads code on startup and whenever the URL fragment changes. */
export function initHashCode() {
  openCodeFromHash();
  window.addEventListener('hashchange', () => openCodeFromHash());
}
