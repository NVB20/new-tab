// Update now: writes the newest version over the extension's own folder, which the user picks and
// lets Chrome write to. Every file comes from one commit and is checked against its git hash, and
// nothing is written until all of them are here. Loaded only by Preferences → Updates, and not
// meant for a Chrome Web Store build: the store bans extensions that download their own code.

import { REPO, isVersion, newer, running } from './update.js';
import { fetchJson } from './net.js';

const API = `https://api.github.com/repos/${REPO}`;
const RAW = `https://raw.githubusercontent.com/${REPO}`;
const AT_ONCE = 8;
const FILE_TIMEOUT_MS = 30e3;
const PROBE = 'update-check.txt';
// Only for working on the extension; the page never loads them.
const SKIP = /^(\.|test\/|promo\/|docs\/|scripts\/)/;

// An error whose message is meant for the user.
export class UpdateError extends Error {
  name = 'UpdateError';
}

// The files to install from GitHub's list of a commit's files: [{ path, sha }], manifest.json last,
// so an update that stops half-way still counts as the old version and can be run again.
export function filesToInstall(tree) {
  const files = tree
    .filter(f => f.type === 'blob' && f.mode !== '120000' && !SKIP.test(f.path))
    .map(({ path, sha }) => ({ path, sha }));
  const last = f => Number(f.path === 'manifest.json');
  return files.sort((a, b) => last(a) - last(b));
}

// The hash git (and GitHub's list) gives a file with these bytes.
export async function gitHash(bytes) {
  const head = new TextEncoder().encode(`blob ${bytes.length}\0`);
  const all = new Uint8Array(head.length + bytes.length);
  all.set(head);
  all.set(bytes, head.length);
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-1', all));
  return [...hash].map(b => b.toString(16).padStart(2, '0')).join('');
}

// ---- the folder ----

async function fileIn(folder, path, create = false) {
  const parts = path.split('/');
  const name = parts.pop();
  let dir = folder;
  for (const part of parts) dir = await dir.getDirectoryHandle(part, { create });
  return dir.getFileHandle(name, { create });
}

// A file's bytes, or null when there is no such file.
async function read(folder, path) {
  try {
    const file = await (await fileIn(folder, path)).getFile();
    return new Uint8Array(await file.arrayBuffer());
  } catch (err) {
    if (err.name === 'NotFoundError') return null;
    throw err;
  }
}

async function write(folder, path, bytes) {
  const out = await (await fileIn(folder, path, true)).createWritable();
  await out.write(bytes);
  await out.close();
}

// Whether this is the very folder Chrome runs the extension from, not another copy of it: a file
// written here has to be one the extension can read.
async function isOwnFolder(folder) {
  const token = crypto.randomUUID();
  await write(folder, PROBE, new TextEncoder().encode(token));
  try {
    const res = await fetch(chrome.runtime.getURL(PROBE), { cache: 'no-store' });
    return res.ok && await res.text() === token;
  } catch {
    return false;
  } finally {
    await folder.removeEntry(PROBE).catch(() => {});
  }
}

// ---- the folder picked last time ----

function db() {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('newtab-update', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('folder');
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
}

async function folderStore(mode, use) {
  const base = await db();
  try {
    return await new Promise((resolve, reject) => {
      const tx = base.transaction('folder', mode);
      const request = use(tx.objectStore('folder'));
      tx.oncomplete = () => resolve(request.result);
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    base.close();
  }
}

const savedFolder = () => folderStore('readonly', s => s.get('own')).catch(() => null);
const saveFolder = folder => folderStore('readwrite', s => s.put(folder, 'own')).catch(() => {});
const forgetFolder = () => folderStore('readwrite', s => s.delete('own')).catch(() => {});

const NOT_ALLOWED = 'Chrome wasn’t allowed to change the folder, so nothing was updated.';

// The extension's folder, ready to write to: last time's, else the one picked now. null when the
// picker is closed.
async function ownFolder() {
  const saved = await savedFolder();
  if (saved) {
    const answer = await saved.requestPermission({ mode: 'readwrite' }).catch(() => 'gone');
    if (answer === 'denied' || answer === 'prompt') throw new UpdateError(NOT_ALLOWED);
    if (answer === 'granted' && await isOwnFolder(saved).catch(() => false)) return saved;
    // Moved or deleted since: pick it again, with a new click (this one may be used up).
    await forgetFolder();
    throw new UpdateError('The folder used last time isn’t there any more. Press Update now to choose it again.');
  }
  let folder;
  try {
    folder = await showDirectoryPicker({ id: 'newtab-update', mode: 'readwrite' });
  } catch (err) {
    if (err.name === 'AbortError') return null;
    throw err;
  }
  if (!await read(folder, 'manifest.json') || !await isOwnFolder(folder)) {
    throw new UpdateError(`“${folder.name}” isn’t the folder this extension runs from. Choose the one with manifest.json in it that you loaded into Chrome.`);
  }
  await saveFolder(folder);
  return folder;
}

// ---- the update ----

async function download(commit, { path, sha }) {
  const url = `${RAW}/${commit}/${path.split('/').map(encodeURIComponent).join('/')}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(FILE_TIMEOUT_MS), credentials: 'omit' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (await gitHash(bytes) !== sha) throw new Error(`${path} arrived damaged`);
  return bytes;
}

// fn over the items, AT_ONCE at a time, results in order.
async function mapSome(items, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  }));
  return out;
}

// The files that differ from the folder's: [{ path, bytes, before }].
async function fetchChanges(folder) {
  const { sha: commit } = await fetchJson(`${API}/commits/main`);
  const { tree, truncated } = await fetchJson(`${API}/git/trees/${commit}?recursive=1`);
  if (truncated) throw new Error('GitHub’s file list is incomplete');
  const files = filesToInstall(tree);
  if (files.at(-1)?.path !== 'manifest.json') throw new Error('no manifest.json');
  const changes = (await mapSome(files, async file => {
    const before = await read(folder, file.path);
    if (before && await gitHash(before) === file.sha) return null;
    return { path: file.path, before, bytes: await download(commit, file) };
  })).filter(Boolean);
  const manifest = changes.find(c => c.path === 'manifest.json');
  const { version } = manifest ? JSON.parse(new TextDecoder().decode(manifest.bytes)) : {};
  if (!isVersion(version) || !newer(version, running)) throw new UpdateError('GitHub doesn’t have a newer version right now. Nothing was changed.');
  return changes;
}

// Writes the changes, or puts everything back when one can't be written.
export async function install(folder, changes) {
  const done = [];
  try {
    for (const change of changes) {
      done.push(change);
      await write(folder, change.path, change.bytes);
    }
  } catch (err) {
    for (const { path, before } of done.reverse()) {
      if (before) await write(folder, path, before).catch(() => {});
    }
    throw err;
  }
}

// Has to start from a click (Chrome's folder picker and its prompt need one). Resolves to true once
// the folder holds the new version, false when the picker was closed. onStep(text) hears how it's going.
export async function updateNow(onStep = () => {}) {
  if (typeof showDirectoryPicker !== 'function') throw new UpdateError('This browser can’t update the folder by itself.');
  const folder = await ownFolder();
  if (!folder) return false;
  if (await folder.getDirectoryHandle('.git').then(() => true, () => false)) {
    throw new UpdateError('This folder is a git clone: run git pull in it instead.');
  }
  onStep('Downloading…');
  const changes = await fetchChanges(folder);
  onStep('Installing…');
  await install(folder, changes);
  return true;
}
