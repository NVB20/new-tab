// Thin wrappers over the Chrome extension APIs. Outside an extension (plain browser tab)
// every call degrades to an empty result or a normal web navigation.

import { HANDOFF_KEY, CHAT_PAGES, addHandoff, chatUrl } from './ask.js';

const c = globalThis.chrome;

export const hasChrome = !!c?.runtime?.id;
const can = {
  bookmarks: hasChrome && !!c.bookmarks,
  history: hasChrome && !!c.history,
  sessions: hasChrome && !!c.sessions,
  tabs: hasChrome && !!c.tabs,
  search: hasChrome && !!c.search,
};

const isOwnPage = url => !url || url.startsWith(location.origin) || url.startsWith('chrome://newtab');

export function faviconUrl(pageUrl, size = 32) {
  if (!hasChrome || !pageUrl) return '';
  const u = new URL(c.runtime.getURL('/_favicon/'));
  u.searchParams.set('pageUrl', pageUrl);
  u.searchParams.set('size', String(size));
  return u.href;
}

export async function openUrl(url, { newTab = false } = {}) {
  try {
    if (can.tabs) {
      if (newTab) await c.tabs.create({ url });
      else await c.tabs.update({ url });
    } else if (newTab) {
      window.open(url, '_blank', 'noopener');
    } else {
      location.href = url;
    }
  } catch (err) {
    console.warn('Could not open', url, err);
  }
}

export async function closeCurrentTab() {
  if (!can.tabs) return;
  const tab = await c.tabs.getCurrent();
  if (tab) await c.tabs.remove(tab.id);
}

export async function bookmarksSearch(query) {
  if (!can.bookmarks || !query) return [];
  const found = await c.bookmarks.search(query);
  return found.filter(b => b.url);
}

export async function bookmarksTree() {
  return can.bookmarks ? c.bookmarks.getTree() : [];
}

// fn() whenever a bookmark or folder is added, removed, renamed or moved.
export function onBookmarksChange(fn) {
  if (!can.bookmarks) return;
  for (const event of ['onCreated', 'onRemoved', 'onChanged', 'onMoved', 'onChildrenReordered', 'onImportEnded']) c.bookmarks[event]?.addListener(() => fn());
}

// fn() whenever the recently closed tabs and windows change.
export function onClosedChange(fn) {
  if (can.sessions) c.sessions.onChanged?.addListener(() => fn());
}

export async function historySearch(text, maxResults = 20, startTime = 0) {
  if (!can.history) return [];
  const items = await c.history.search({ text, maxResults, startTime });
  return items.filter(h => !isOwnPage(h.url));
}

export async function openTabs() {
  if (!can.tabs) return [];
  const [all, current] = await Promise.all([c.tabs.query({}), c.tabs.getCurrent()]);
  return all.filter(t => t.id !== current?.id && !isOwnPage(t.url));
}

export async function focusTab(tab) {
  await c.tabs.update(tab.id, { active: true });
  await c.windows.update(tab.windowId, { focused: true });
  await closeCurrentTab();
}

export async function recentlyClosed(maxResults = 10) {
  if (!can.sessions) return [];
  const sessions = await c.sessions.getRecentlyClosed({ maxResults: Math.min(25, maxResults + 5) });
  return sessions
    .map(s => {
      if (s.tab) return { sessionId: s.tab.sessionId, title: s.tab.title || s.tab.url, url: s.tab.url, time: s.lastModified };
      if (s.window) {
        const n = s.window.tabs?.length ?? 0;
        return { sessionId: s.window.sessionId, title: `Window with ${n} tab${n === 1 ? '' : 's'}`, url: s.window.tabs?.[0]?.url ?? '', time: s.lastModified, isWindow: true };
      }
      return null;
    })
    .filter(s => s && (s.isWindow || !isOwnPage(s.url)))
    .slice(0, maxResults);
}

export async function restoreSession(sessionId) {
  await c.sessions.restore(sessionId);
  await closeCurrentTab();
}

// Opens a new chat with `engine` ('claude' | 'chatgpt' | 'gemini') and runs `text` in it: the
// message waits in extension storage and content/chat.js types it in and sends it. Only an id goes
// in the address.
export async function askChat(engine, text, { newTab = false } = {}) {
  if (hasChrome && c.storage) {
    const id = crypto.randomUUID();
    const now = Date.now();
    const list = (await c.storage.local.get(HANDOFF_KEY))[HANDOFF_KEY];
    await c.storage.local.set({ [HANDOFF_KEY]: addHandoff(list, { id, engine, text, at: now }, now) });
    await openUrl(chatUrl(engine, id), { newTab });
    return;
  }
  // Outside the extension nothing runs on the chat site, so the message goes to the clipboard.
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    // no clipboard access; the chat still opens
  }
  await openUrl(CHAT_PAGES[engine], { newTab });
}

// Messages still waiting for a chat site (Reset everything).
export async function clearChatHandoffs() {
  if (hasChrome && c.storage) await c.storage.local.remove(HANDOFF_KEY);
}

export async function webSearch(text, { newTab = false } = {}) {
  if (can.search) {
    await c.search.query({ text, disposition: newTab ? 'NEW_TAB' : 'CURRENT_TAB' });
    return;
  }
  await openUrl('https://www.google.com/search?q=' + encodeURIComponent(text), { newTab });
}

// ---- Website widget: access to a site, the header rules that let it show in a frame, and the
// page a frame is on ----

export const canFrameSites = hasChrome && !!c.permissions && !!c.declarativeNetRequest;
export const extensionId = hasChrome ? c.runtime.id : '';
// The extension, still running with the permissions it had before the Website widget: Chrome reads
// new files on every new tab, but a new manifest only when the extension is reloaded.
export const framingNeedsReload = hasChrome && !canFrameSites;
// A reload leaves Chrome's own page in the open new tabs; background.js puts this one back.
export async function reloadExtension() {
  await c.storage.local.set({ reloaded: true }).catch(() => {});   // reload all the same
  c.runtime.reload();
}

export async function hasSiteAccess(pattern) {
  return canFrameSites && c.permissions.contains({ origins: [pattern] });
}

// Chrome's prompt. It needs the click that asked for it, so call it before awaiting anything else.
export async function requestSiteAccess(pattern) {
  if (!canFrameSites) return false;
  try {
    return await c.permissions.request({ origins: [pattern] });
  } catch (err) {
    console.warn('Could not ask for access to', pattern, err);
    return false;
  }
}

// fn() runs when the extension gains or loses access to any site (here, in another tab, or in
// chrome://extensions). Returns a function that stops it.
export function onSiteAccessChange(fn) {
  if (!canFrameSites) return () => {};
  const listener = () => fn();
  c.permissions.onAdded.addListener(listener);
  c.permissions.onRemoved.addListener(listener);
  return () => {
    c.permissions.onAdded.removeListener(listener);
    c.permissions.onRemoved.removeListener(listener);
  };
}

// Gives back the access to a site (a pattern as for requestSiteAccess), once no widget shows it.
export async function releaseSiteAccess(pattern) {
  if (!canFrameSites) return;
  try {
    await c.permissions.remove({ origins: [pattern] });
  } catch (err) {
    console.warn('Could not give back access to', pattern, err);
  }
}

// This page's tab id, or null outside a tab.
export async function currentTabId() {
  return can.tabs ? (await c.tabs.getCurrent())?.id ?? null : null;
}

// Every session rule Chrome holds (the Website widgets' header rules, each scoped to one tab, and
// the Economic calendar's, see sessionRuleReady).
export async function frameRulesNow() {
  if (!canFrameSites) return [];
  return c.declarativeNetRequest.getSessionRules();
}

// Replaces the session rules with ids `remove` (a tab's own) by `rules`, in one step.
export async function setFrameRules(rules, remove) {
  if (!canFrameSites) return;
  await c.declarativeNetRequest.updateSessionRules({ removeRuleIds: remove, addRules: rules });
}

// The header rules used to be dynamic rules 1…maxId, which held in every tab. Any left (or
// written by a tab still running the old files) go.
export async function dropSharedFrameRules(maxId) {
  if (!canFrameSites) return;
  const old = (await c.declarativeNetRequest.getDynamicRules()).filter(r => r.id <= maxId).map(r => r.id);
  if (old.length) await c.declarativeNetRequest.updateDynamicRules({ removeRuleIds: old });
}

// ---- Economic calendar: a request header rule for the extension's own requests ----

const canSetHeaders = hasChrome && !!c.declarativeNetRequest;
const ready = new Map();   // rule name → the promise of it being in place, once per page

// Puts a session rule in place unless Chrome holds it already (it lasts until the browser closes,
// across every tab): isOurs(rule) recognises it, make(extensionId, id) writes it with the lowest
// id no rule holds. Two tabs may pick the same id at once; Chrome refuses the later, which looks
// again. Resolves false outside the extension or when it couldn't, and is tried again next time.
export function sessionRuleReady(name, isOurs, make) {
  if (!canSetHeaders) return Promise.resolve(false);
  if (!ready.has(name)) {
    ready.set(name, (async () => {
      for (let tries = 3; tries > 0; tries--) {
        const rules = await c.declarativeNetRequest.getSessionRules();
        if (rules.some(isOurs)) return true;
        const taken = new Set(rules.map(r => r.id));
        let id = 1;
        while (taken.has(id)) id++;
        try {
          await c.declarativeNetRequest.updateSessionRules({ addRules: [make(c.runtime.id, id)] });
          return true;
        } catch {
          // another tab took that id just now
        }
      }
      return false;
    })().catch(() => false).then(ok => {
      if (!ok) ready.delete(name);
      return ok;
    }));
  }
  return ready.get(name);
}

// Whether Chrome has granted the manifest's access to a host, e.g. 'https://example.com/*'. A
// host added to the manifest is granted only once the extension is reloaded.
export async function hasHostAccess(pattern) {
  if (!hasChrome || !c.permissions) return false;
  try {
    return await c.permissions.contains({ origins: [pattern] });
  } catch {
    return false;
  }
}

// content/site-frame.js, which tells a Website widget the page its frame is on, runs on the
// widgets' sites only (`matches`, see framePatterns): registered, kept across restarts, updated
// when the sites change and removed when there are none. Nothing is written when it matches.
export async function syncFrameScript(matches) {
  if (!canFrameSites || !c.scripting) return;
  const id = 'site-frame';
  const key = list => JSON.stringify([...list].sort());
  try {
    const [current] = await c.scripting.getRegisteredContentScripts({ ids: [id] });
    if (current ? key(current.matches) === key(matches) : !matches.length) return;
    if (!matches.length) {
      await c.scripting.unregisterContentScripts({ ids: [id] });
      return;
    }
    const script = { id, matches, js: ['content/site-frame.js'], allFrames: true, runAt: 'document_start' };
    await (current ? c.scripting.updateContentScripts([script]) : c.scripting.registerContentScripts([script]));
  } catch (err) {
    console.warn('Could not register the Website frame script', err);   // another tab may have just done it
  }
}
