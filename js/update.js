// Is there a newer version on GitHub? The version in the running extension's manifest is compared
// with the one on the main branch: raising it (npm run release) is what announces an update, so
// pushes in between say nothing. A copy from the Chrome Web Store is updated by Chrome and never asks.

import { feed, fetchJson } from './net.js';
import { hasChrome } from './chrome-api.js';

export const REPO = 'NVB20/new-tab';
export const ZIP_URL = `https://github.com/${REPO}/archive/refs/heads/main.zip`;
export const CHANGES_URL = `https://github.com/${REPO}/commits/main`;
const REMOTE_MANIFEST = `https://raw.githubusercontent.com/${REPO}/main/manifest.json`;
const CHECK_MS = 6 * 3600e3;
const LATER_KEY = 'newtab:update-later';

const manifest = hasChrome ? globalThis.chrome.runtime.getManifest() : null;
export const running = manifest?.version ?? '';
// Chrome adds update_url to the manifest of an extension it installed from the store.
export const canUpdate = !!manifest && !manifest.update_url;

export const isVersion = v => typeof v === 'string' && /^\d{1,5}(\.\d{1,5}){0,3}$/.test(v);

// Whether version a is higher than b (1.10.0 > 1.9.0; 1.1 = 1.1.0).
export function newer(a, b) {
  if (!isVersion(a) || !isVersion(b)) return false;
  const [x, y] = [a, b].map(v => v.split('.').map(Number));
  for (let i = 0; i < 4; i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d) return d > 0;
  }
  return false;
}

// 'ready': the folder already holds newer files, and a reload runs them. 'available': GitHub has a
// version newer than the folder's. 'current': neither.
export function stateOf({ running, disk, latest }) {
  if (newer(latest, newer(disk, running) ? disk : running)) return 'available';
  return newer(disk, running) ? 'ready' : 'current';
}

const ownFile = path => fetch(globalThis.chrome.runtime.getURL(path), { cache: 'no-store' });

// The version in the extension's folder: Chrome serves the files as they are now, while the
// manifest it runs stays the one from the last reload.
async function diskVersion() {
  try {
    return (await (await ownFile('manifest.json')).json()).version;
  } catch {
    return running;
  }
}

// A git clone is updated with git pull: writing over its files would look like local edits to git.
export async function isGitClone() {
  try {
    return (await ownFile('.git/HEAD')).ok;
  } catch {
    return false;
  }
}

// { state, running, latest, at, error }; force asks GitHub now rather than at most every 6 hours.
export async function checkUpdate({ force = false } = {}) {
  const [disk, got] = await Promise.all([
    diskVersion(),
    feed('update:latest', force ? 0 : CHECK_MS, async () => {
      const { version } = await fetchJson(REMOTE_MANIFEST);
      if (!isVersion(version)) throw new Error('no version');
      return version;
    }),
  ]);
  const latest = got.data ?? '';
  const state = stateOf({ running, disk, latest });
  return { state, running, latest: state === 'ready' ? disk : latest, at: got.at, error: got.error };
}

// Later hides the dot until a version newer than this one.
export function putOff(version) {
  try {
    localStorage.setItem(LATER_KEY, version);
  } catch {
    // the dot stays
  }
}

export function isPutOff(version) {
  try {
    return localStorage.getItem(LATER_KEY) === version;
  } catch {
    return false;
  }
}

// The dot on the Preferences button.
export function showBadge(button, { state, latest }) {
  const on = state === 'ready' || (state === 'available' && !isPutOff(latest));
  const text = !on ? 'Preferences' : state === 'ready' ? 'Preferences · Reload to finish the update' : 'Preferences · Update available';
  button.classList.toggle('has-update', on);
  button.title = text;
  button.setAttribute('aria-label', text);
}
