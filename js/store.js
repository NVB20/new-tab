// App state: defaults, validation, persistence and change notification.
// Touches no browser globals at import time (unit-tested in Node).

import { uid, isSafeUrl } from './util.js';
import { parseCoins, cleanMarketItems } from './feeds.js';
import { isDay, PRIORITIES, REPEATS } from './tasks.js';
import { defaultLayout, normalizeLayout, normalizeLayouts } from './layout.js';
import { cleanWatched } from './marvel.js';
import { cleanCountdowns } from './countdown.js';
import { cleanCalendars } from './gcal.js';
import { mergeState, same } from './merge.js';

export const DEFAULT_PREFS = {
  theme: 'dark',
  spacing: 8,
  showAddButton: true,
  compact: false,
  openInNewTab: false,
  accent: '#d97757',
  // style 'flat' shows icon and title straight on the background; 'card' uses color/textColor.
  // icons 'logo' uses each tile's own icon image; 'site' prefers Chrome's favicon for the site.
  tiles: { style: 'flat', icons: 'logo', radius: 10, showTitle: true, color: '#ffffff', textColor: '#202124' },
  // pattern 'ascii' is the animated letter field. An image (the upload when useUpload, else url)
  // covers it while showImage is on; picking a pattern turns showImage off and keeps the image.
  // pattern 'none' is a plain fill: color.light under the light theme, color.dark under the others
  // (text keeps the theme's colour), or the theme's own background when that is ''.
  background: { pattern: 'ascii', motion: true, color: { dark: '', light: '' }, url: '', useUpload: false, showImage: true, blur: 0, dim: 0 },
  // The engines the search bar offers; mode is the one Enter goes to.
  search: { google: true, claude: true, chatgpt: false, gemini: false, mode: 'google' },
  // One username and one token for every GitHub widget. The token is optional (read-only), only
  // adds private repos' commits, issues and PRs, is saved apart from the state (see pickAdapter)
  // and is never exported in backups.
  github: { user: '', token: '' },
  // The Google Calendar widgets' calendars, [{ id, name, color }] (gcal.js), one list for every
  // copy. Their links are kept apart, on this computer only (gcal-links.js).
  gcal: { calendars: [] },
  // The widget copies on the 12 × 12 canvas (see layout.js). null here: defaultState and
  // normalizeState fill it in.
  layout: null,
  // The tabs (group ids) with a layout of their own; every other tab shows `layout`.
  layouts: {},
  sidebar: { enabled: true },
};

// Settings from before Layout mode. Read only to convert a saved state (and produced by the
// Speed Dial 2 importer): each widget's switch and settings, and which side the clock was on.
export const LEGACY_PREFS = {
  columns: 5,
  width: 720,
  search: { enabled: true, row: 0 },
  widgets: {
    enabled: true,
    position: 'left',
    clock: { enabled: true, hour24: true, name: '', greeting: true, face: 'classic', colon: true },
    tasks: { enabled: true },
    notes: { enabled: true },
    claude: { enabled: false },
    markets: { enabled: true, items: ['BTC', 'SOL', 'XRP', 'ETH', 'USD/ILS'] },
    github: { enabled: true, user: '', show: 'both', token: '' },
  },
};

// theme is 'auto' | 'light' | 'dark' | 'blue' | 'github'; these two bring their own accent.
export const THEME_ACCENTS = { blue: '#2563eb', github: '#238636' };
const themeAccent = theme => THEME_ACCENTS[theme] ?? DEFAULT_PREFS.accent;

// The accent follows the theme until the user picks a different one.
export function setTheme(prefs, theme) {
  if (prefs.accent === themeAccent(prefs.theme)) prefs.accent = themeAccent(theme);
  prefs.theme = theme;
}

const KEYS = ['groups', 'tiles', 'activeGroupId', 'tasks', 'taskHistory', 'taskStats', 'notes', 'marvel', 'countdowns', 'prefs', 'onboarding'];

const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const str = (v, fallback = '') => (typeof v === 'string' ? v : fallback);
const time = v => (Number.isFinite(v) ? v : null);

export function defaultState() {
  const home = { id: uid(), title: 'Home' };
  return {
    version: 1,
    groups: [home],
    tiles: [],
    activeGroupId: home.id,
    tasks: [],
    taskHistory: [],   // finished tasks, kept for a week
    taskStats: {},     // { 'YYYY-MM-DD': tasks completed that day }, kept forever
    notes: '',
    // The Marvel widget's progress: the ids (marvel.js) watched, kept when the widget is removed.
    marvel: { watched: [] },
    // The Timers widgets' timers, stopwatches and dates (countdown.js), one list for every copy,
    // kept when the widgets are removed. The background script reads it to ring them.
    countdowns: [],
    // First-run setup (onboarding.js): whether it's done, and the step to resume at.
    onboarding: { done: false, step: 'intro' },
    prefs: { ...structuredClone(DEFAULT_PREFS), layout: defaultLayout(LEGACY_PREFS) },
  };
}

// Values from `over` win when they have the same type as the default;
// nested objects merge, so prefs added in later versions get their default.
// Keys that would reach the object's prototype (from a hand-made backup) are skipped.
const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
export function deepMerge(base, over) {
  const src = isObj(over) ? over : {};
  const out = {};
  for (const k of new Set([...Object.keys(base), ...Object.keys(src)])) {
    if (UNSAFE_KEYS.has(k)) continue;
    const b = base[k];
    const o = src[k];
    if (isObj(b)) out[k] = deepMerge(b, o);
    else if (o !== undefined && (b === undefined || typeof o === typeof b)) out[k] = isObj(o) ? structuredClone(o) : o;
    else out[k] = b;
  }
  return out;
}

export function normalizeState(raw) {
  const s = defaultState();
  if (!isObj(raw)) return s;

  const groups = (Array.isArray(raw.groups) ? raw.groups : [])
    .filter(g => isObj(g) && typeof g.id === 'string')
    .map(g => ({ id: g.id, title: str(g.title, 'Group') }));
  if (groups.length) s.groups = groups;
  const ids = new Set(s.groups.map(g => g.id));

  const tiles = (Array.isArray(raw.tiles) ? raw.tiles : [])
    .filter(t => isObj(t) && (t.kind === 'folder' || (typeof t.url === 'string' && t.url && isSafeUrl(t.url))))
    .map(t => ({
      id: str(t.id) || uid(),
      groupId: ids.has(t.groupId) ? t.groupId : s.groups[0].id,
      title: str(t.title),
      url: t.kind === 'folder' ? '' : t.url,
      icon: str(t.icon),
      ...(t.kind === 'folder' ? { kind: 'folder' } : {}),
      ...(typeof t.folderId === 'string' ? { folderId: t.folderId } : {}),
    }));
  // A tile may only point at an existing folder in its own group; empty folders are dropped.
  const folders = new Map(tiles.filter(t => t.kind === 'folder').map(t => [t.id, t]));
  for (const t of tiles) {
    if (t.folderId && (t.kind === 'folder' || folders.get(t.folderId)?.groupId !== t.groupId)) delete t.folderId;
  }
  const used = new Set(tiles.map(t => t.folderId));
  s.tiles = tiles.filter(t => t.kind !== 'folder' || used.has(t.id));

  s.activeGroupId = ids.has(raw.activeGroupId) ? raw.activeGroupId : s.groups[0].id;
  s.tasks = (Array.isArray(raw.tasks) ? raw.tasks : [])
    .filter(t => isObj(t) && typeof t.text === 'string')
    .map(t => ({
      id: str(t.id) || uid(),
      text: t.text,
      done: !!t.done,
      createdAt: time(t.createdAt),
      doneAt: t.done ? time(t.doneAt) : null,
      due: isDay(t.due) ? t.due : null,
      priority: PRIORITIES.includes(t.priority) ? t.priority : null,
      repeat: REPEATS.includes(t.repeat) && isDay(t.due) ? t.repeat : null,
      subtasks: (Array.isArray(t.subtasks) ? t.subtasks : [])
        .filter(st => isObj(st) && typeof st.text === 'string' && st.text.trim())
        .map(st => ({ id: str(st.id) || uid(), text: st.text, done: !!st.done })),
    }));
  s.taskHistory = (Array.isArray(raw.taskHistory) ? raw.taskHistory : [])
    .filter(t => isObj(t) && typeof t.text === 'string' && Number.isFinite(t.clearedAt))
    .map(t => ({ id: str(t.id) || uid(), text: t.text, createdAt: time(t.createdAt), doneAt: time(t.doneAt), clearedAt: t.clearedAt }));
  s.taskStats = Object.fromEntries(Object.entries(isObj(raw.taskStats) ? raw.taskStats : {})
    .filter(([day, n]) => /^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isInteger(n) && n > 0));
  s.notes = str(raw.notes);
  s.marvel = { watched: cleanWatched(raw.marvel?.watched) };
  s.countdowns = cleanCountdowns(raw.countdowns);
  // A page saved before setup existed was set up by hand, so it counts as done.
  const ob = raw.onboarding;
  s.onboarding = isObj(ob) ? { done: ob.done === true, step: str(ob.step, 'intro') } : { done: true, step: 'done' };
  const rp = isObj(raw.prefs) ? raw.prefs : {};
  s.prefs = deepMerge(DEFAULT_PREFS, rp);
  if (isObj(rp.layout)) {
    s.prefs.layout = normalizeLayout(rp.layout, s);
  } else {
    // A state from before Layout mode: the page it showed becomes the layout.
    const old = deepMerge(LEGACY_PREFS, rp);
    old.widgets.markets.items = legacyMarketItems(rp.widgets?.markets);
    s.prefs.layout = defaultLayout(old);
    const token = rp.widgets?.github?.token;
    if (typeof token === 'string' && !s.prefs.github.token) s.prefs.github.token = token;
  }
  s.prefs.layouts = normalizeLayouts(rp.layouts, s);
  s.prefs.gcal = { calendars: cleanCalendars(rp.gcal?.calendars) };
  // The username was each GitHub copy's own setting (or the old widget's) before they shared one.
  const copies = Array.isArray(rp.layout?.widgets) ? rp.layout.widgets : [];
  const user = [...copies.map(c => c?.settings?.user), rp.widgets?.github?.user].find(u => typeof u === 'string' && u.trim());
  if (user && !s.prefs.github.user.trim()) s.prefs.github.user = user.trim();
  for (const k of ['columns', 'width', 'widgets', 'centerVertically']) delete s.prefs[k];
  delete s.prefs.search.enabled;
  delete s.prefs.search.row;
  return s;
}

// The Markets items of a state from before Layout mode. Older still kept a coins text and a
// USD/ILS switch; those become the item list.
function legacyMarketItems(raw) {
  const m = isObj(raw) ? raw : {};
  const legacy = typeof m.coins === 'string' ? [...parseCoins(m.coins), ...(m.fx === false ? [] : ['USD/ILS'])] : null;
  return cleanMarketItems(m.items) ?? legacy ?? [...LEGACY_PREFS.widgets.markets.items];
}

const TOKEN_KEY = 'newtab:github-token';

// The state as it is saved: everything but the GitHub token, which the adapter keeps apart.
const withoutToken = s => ({ ...s, prefs: { ...s.prefs, github: { ...s.prefs.github, token: '' } } });

export function pickAdapter() {
  const local = {
    get(key) {
      const raw = localStorage.getItem('newtab:' + key);
      return raw == null ? undefined : JSON.parse(raw);
    },
    set(key, value) {
      localStorage.setItem('newtab:' + key, JSON.stringify(value));
    },
  };
  const area = globalThis.chrome?.storage?.local;
  // Outside the extension (the Live Server preview) there's no token store: localStorage there
  // belongs to the whole host and port, which other projects served from it can read. The token
  // lasts until the page reloads.
  if (!area) {
    return {
      get: async key => local.get(key),
      set: async (key, value) => local.set(key, value),
      // fn(key) when another tab saves 'state' or 'wallpaper'.
      watch(fn) {
        addEventListener('storage', e => { if (e.key?.startsWith('newtab:')) fn(e.key.slice(7)); });
      },
    };
  }
  return {
    get: async key => (await area.get(key))[key],
    set: (key, value) => area.set({ [key]: value }),
    // fn(key) when any tab, this one too, saves 'state' or 'wallpaper'; fn('token') when another
    // one saves the token.
    watch(fn) {
      chrome.storage.onChanged.addListener((changes, name) => {
        if (name === 'local') Object.keys(changes).forEach(fn);
      });
      addEventListener('storage', e => { if (e.key === TOKEN_KEY) fn('token'); });
    },
    // The GitHub token, in this extension's own localStorage rather than chrome.storage: the
    // content scripts that run on other sites (content/chat.js, content/site-frame.js) can read
    // chrome.storage.local, but not this page's localStorage. null when none was ever saved here.
    token: {
      get() {
        try {
          return localStorage.getItem(TOKEN_KEY);
        } catch {
          return null;
        }
      },
      set(value) {
        try {
          localStorage.setItem(TOKEN_KEY, value);
        } catch {
          // storage unavailable; the token lasts until the page reloads
        }
      },
    },
    // A copy of the state in localStorage, which reads synchronously, so a new tab can render
    // without waiting for chrome.storage. A failed write removes it rather than leave it stale.
    cached() {
      try {
        return local.get('state');
      } catch {
        return undefined;
      }
    },
    cache(value) {
      try {
        local.set('state', value);
      } catch {
        try {
          localStorage.removeItem('newtab:state');
        } catch {
          // storage unavailable; chrome.storage still has everything
        }
      }
    },
  };
}

// Several new tabs can be open at once, each with the whole state in memory. When one saves, the
// others read what it saved and merge it into theirs (merge.js), and every save first reads and
// merges the same way, so no tab saves over what another one added.
export function createStore(adapter) {
  let state = defaultState();
  let wallpaper = null;   // the uploaded wallpaper; null until it has been read
  let wallpaperRead = null;
  let timer = null;
  let pending = null;
  let loaded = false;
  // The state last in common with storage, as JSON (this tab goes on changing its own): what
  // tells this tab's changes from another's.
  let base = null;
  let lastRaw = null;     // what was last read, if nothing was saved here since: no need to take it again
  let dirty = false;      // something here isn't saved yet
  let writes = 0;
  let held = false;       // the pointer is down (see hold): changes from other tabs wait
  let saveDue = false;    // what waited for it: a save, or a look at what another tab saved
  let pullDue = false;
  // Each open tab stays on its own group. The saved activeGroupId, the one a new tab opens on, is
  // the last one picked: this tab writes its own only when it was picked here.
  let savedGroup = null;
  let seenGroup = null;   // this tab's group when it last saved or loaded
  // The token as last read or written (adapter.token), so a tab writes it only when it changed it
  // here: a tab opened before another one saved a token mustn't put back its own empty one.
  let savedToken = '';
  const subs = new Set();

  // A saved state, validated, with the token put back from where it's kept. A token still inside
  // the state (saved before it moved, or outside the extension) is used if there's none apart,
  // and the state then needs saving again without it.
  function start(raw) {
    lastRaw = raw;
    state = normalizeState(raw);
    dirty = !!state.prefs.github.token;
    const kept = adapter.token?.get() ?? null;
    if (kept !== null) state.prefs.github.token = kept;
    savedToken = kept ?? '';
    seenGroup = savedGroup = state.activeGroupId;
    base = JSON.stringify(toSave());
  }

  // The state as it is saved: without the token, and with the group new tabs open on.
  function toSave() {
    const own = state.activeGroupId !== seenGroup || !state.groups.some(g => g.id === savedGroup);
    return { ...withoutToken(state), activeGroupId: own ? state.activeGroupId : savedGroup };
  }

  const snapshot = keys => Object.fromEntries(keys.map(k => [k, JSON.stringify(state[k])]));

  // remote is set when the change came from another tab: { base, theirs }, the saved states before
  // and after it, or {} for a token.
  function notify(changed, remote = null) {
    for (const sub of subs) {
      if (!sub.keys || sub.keys.some(k => changed.includes(k))) sub.fn(state, changed, remote);
    }
  }

  // The wallpaper, a data URL of up to a few MB, is read once, in the background: the page shows
  // without it and subscribers to 'wallpaper' hear when it's there.
  function readWallpaper() {
    wallpaperRead ??= adapter.get('wallpaper').then(v => str(v), () => '').then(v => {
      if (wallpaper === null) {
        wallpaper = v;
        notify(['wallpaper']);
      }
      return wallpaper;
    });
    return wallpaperRead;
  }

  // Only an uploaded wallpaper that is shown is read without being asked for.
  function readWallpaperIfShown() {
    const b = state.prefs.background;
    if (b.useUpload && b.showImage && wallpaper === null) readWallpaper();
  }

  // Saves this tab's state as it is.
  async function write() {
    const token = state.prefs.github.token;
    if (adapter.token && token !== savedToken) {
      adapter.token.set(token);
      savedToken = token;
    }
    const saved = toSave();
    const before = base;
    const n = ++writes;
    lastRaw = null;
    base = JSON.stringify(saved);
    savedGroup = saved.activeGroupId;
    seenGroup = state.activeGroupId;
    dirty = false;
    adapter.cache?.(saved);
    try {
      await adapter.set('state', saved);
    } catch (err) {
      console.warn('Could not save.', err);
      if (n !== writes) return;
      base = before;   // storage still has the state from before: this tab's changes are still its own
      dirty = true;
    }
  }

  // Reads what's saved and merges it in. False when that has to wait for the pointer.
  async function pull() {
    for (;;) {
      if (held) {
        pullDue = true;
        return false;
      }
      const n = writes;
      let raw;
      try {
        await pending;
        raw = await adapter.get('state');
      } catch {
        return true;
      }
      if (raw === undefined) return true;
      if (n !== writes) continue;   // saved here meanwhile: this may be from before that
      if (held) continue;
      takeIn(raw);
      return true;
    }
  }

  function takeIn(raw) {
    const from = JSON.parse(base);
    if (same(from, raw) || same(lastRaw, raw)) return;   // this tab's own save, mostly
    lastRaw = raw;
    const theirs = normalizeState(raw);
    const inline = theirs.prefs.github.token;
    theirs.prefs.github.token = '';

    const next = dirty ? normalizeState(mergeState(from, toSave(), theirs)) : withoutToken(theirs);
    const kept = adapter.token?.get() ?? null;
    const mine = state.prefs.github.token;
    const changedHere = mine !== savedToken;
    next.prefs.github.token = changedHere ? mine : kept ?? (mine || inline);
    if (kept !== null && !changedHere) savedToken = kept;

    const picked = state.activeGroupId !== seenGroup;
    if (next.groups.some(g => g.id === state.activeGroupId)) next.activeGroupId = state.activeGroupId;
    else next.activeGroupId = theirs.activeGroupId;
    if (!picked || next.activeGroupId !== state.activeGroupId) seenGroup = next.activeGroupId;
    savedGroup = theirs.activeGroupId;
    base = JSON.stringify(theirs);

    // Untouched keys keep their objects. With nothing unsaved here, only what the other tab
    // changed is taken: validating may tidy what this tab still has as typed.
    const prefsToo = next.prefs.github.token !== mine;
    const changed = KEYS.filter(k => !same(state[k], next[k])
      && (dirty || k === 'activeGroupId' || (k === 'prefs' && prefsToo) || !same(from[k], raw[k])));
    for (const k of changed) state[k] = next[k];
    // Unsaved still: what the merge kept from here, or a token to move out of the state.
    if (inline) dirty = true;
    else if (dirty) dirty = !same(toSave(), theirs) || state.prefs.github.token !== savedToken;
    if (dirty) scheduleSave();
    if (!changed.length) return;
    notify(changed, { base: from, theirs });
    if (changed.includes('prefs')) readWallpaperIfShown();
  }

  // Another tab saved a token, or Reset everything cleared it.
  function takeToken() {
    const kept = adapter.token?.get() ?? null;
    if (kept === null || state.prefs.github.token !== savedToken || kept === savedToken) return;
    savedToken = kept;
    state.prefs.github.token = kept;
    notify(['prefs'], {});
  }

  // Another tab's wallpaper, unless this tab hasn't needed one yet.
  async function takeWallpaper() {
    if (wallpaper === null) {
      if (wallpaperRead) await wallpaperRead;
      else return;
    }
    const v = await adapter.get('wallpaper').then(str, () => wallpaper);
    if (v === wallpaper) return;
    wallpaper = v;
    wallpaperRead = Promise.resolve(v);
    notify(['wallpaper']);
  }

  function heard(key) {
    if (key === 'state') {
      if (loaded) pull();
      else pullDue = true;
    } else if (key === 'token') {
      if (loaded) takeToken();
    } else if (key === 'wallpaper') {
      takeWallpaper();
    }
  }

  async function save() {
    if (!await pull()) saveDue = true;
    else if (dirty) await (pending = write());
  }

  function scheduleSave() {
    clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      save();
    }, 200);
  }

  // chrome.storage is the source of truth: whatever it has that the localStorage copy the page
  // started from didn't is merged in, and the copy brought up to date.
  async function verify() {
    const before = base;
    await pull();
    if (base !== before) adapter.cache?.(toSave());
    if (dirty) scheduleSave();
  }

  return {
    // Resolves as soon as the state is known: straight away from the localStorage copy when
    // there is one (chrome.storage is then checked in the background). The wallpaper isn't
    // waited for.
    async load() {
      const cached = adapter.cached?.();
      adapter.watch?.(heard);
      if (cached !== undefined) {
        start(cached);
        loaded = true;
        verify();
      } else {
        try {
          start(await adapter.get('state'));
          adapter.cache?.(toSave());
        } catch (err) {
          console.warn('Saved state unreadable, starting from defaults.', err);
          start(null);
        }
        loaded = true;
        if (dirty) scheduleSave();
        if (pullDue) {
          pullDue = false;
          pull();
        }
      }
      readWallpaperIfShown();
      return state;
    },

    get: () => state,

    // The uploaded wallpaper: null while it hasn't been read (see readWallpaper), else a data
    // URL or ''.
    get wallpaper() {
      return wallpaper;
    },

    // The uploaded wallpaper, read now if it wasn't yet (a backup needs it even when hidden).
    loadWallpaper: () => (wallpaper !== null ? Promise.resolve(wallpaper) : readWallpaper()),

    // Mutate state inside fn; subscribers to the top-level keys that changed are notified.
    // keys: the top-level keys fn changes, when known, so only those are compared (each is
    // serialized before and after; the whole state is costly on every keystroke).
    update(fn, keys = KEYS) {
      const before = snapshot(keys);
      fn(state);
      const after = snapshot(keys);
      const changed = keys.filter(k => before[k] !== after[k]);
      if (!changed.length) return;
      dirty = true;
      scheduleSave();
      notify(changed);
      if (changed.includes('prefs')) readWallpaperIfShown();
    },

    // Replaces everything, in every open tab: saved straight away, without merging.
    // The GitHub token stays unless keepToken is false (Reset everything): a backup carries none,
    // and one written into a file by hand isn't taken.
    replace(next, { keepToken = true } = {}) {
      const token = state.prefs.github.token;
      state = normalizeState(next);
      state.prefs.github.token = keepToken ? token : '';
      if (!keepToken) savedToken = null;   // written even if this tab never had one: another tab may have saved it
      seenGroup = null;   // its group is the one new tabs open on
      clearTimeout(timer);
      timer = null;
      pending = write();
      notify([...KEYS]);
      readWallpaperIfShown();
    },

    // Only an image in a data URL: a backup's wallpaper that's a link would load from that
    // host on every new tab.
    async setWallpaper(dataUrl) {
      const image = typeof dataUrl === 'string' && dataUrl.startsWith('data:image/') ? dataUrl : '';
      await adapter.set('wallpaper', image);
      wallpaper = image;
      wallpaperRead = Promise.resolve(wallpaper);
      notify(['wallpaper']);
    },

    // keys: top-level state keys (plus 'wallpaper') to listen to; omit for every change.
    subscribe(fn, keys) {
      const sub = { fn, keys };
      subs.add(sub);
      return () => subs.delete(sub);
    },

    // While held (a drag, a press), what other tabs save waits, so nothing moves under the pointer.
    hold(on) {
      if (held === on) return;
      held = on;
      if (held) return;
      const [savesNow, pullsNow] = [saveDue, pullDue];
      saveDue = pullDue = false;
      if (savesNow) save();
      else if (pullsNow) pull();
    },

    // Looks at what's saved now: a tab that was frozen may not have heard of it.
    refresh: () => pull(),

    // Saves what isn't saved yet, for a tab about to go: at once, since there may be no time to
    // read and merge first.
    async flush() {
      if (dirty) {
        clearTimeout(timer);
        timer = null;
        saveDue = false;
        pending = write();
      }
      await pending;
    },
  };
}
