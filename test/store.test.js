import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_PREFS, THEME_ACCENTS, deepMerge, normalizeState, createStore, setTheme } from '../js/store.js';

function memoryAdapter(initial = {}) {
  const data = { ...initial };
  return {
    data,
    async get(key) { return data[key]; },
    async set(key, value) { data[key] = value; },
  };
}

const settle = () => new Promise(resolve => setTimeout(resolve));

test('deepMerge keeps defaults for missing keys', () => {
  const out = deepMerge({ a: 1, b: { c: 2, d: 3 } }, { b: { c: 9 } });
  assert.deepEqual(out, { a: 1, b: { c: 9, d: 3 } });
});

test('deepMerge ignores a primitive where an object is expected', () => {
  const out = deepMerge({ b: { c: 2 } }, { b: 'oops' });
  assert.deepEqual(out, { b: { c: 2 } });
});

test('deepMerge does not mutate its inputs', () => {
  const base = { b: { c: 2 } };
  deepMerge(base, { b: { c: 3 } });
  assert.equal(base.b.c, 2);
});

const copies = s => Object.fromEntries(s.prefs.layout.widgets.map(c => [c.type, c]));

test('normalizeState(null) returns a usable default state', () => {
  const s = normalizeState(null);
  assert.equal(s.groups.length, 1);
  assert.equal(s.activeGroupId, s.groups[0].id);
  assert.deepEqual(s.tiles, []);
  const { layout, ...rest } = s.prefs;
  const { layout: nil, ...defaults } = DEFAULT_PREFS;
  assert.deepEqual(rest, defaults);
  assert.deepEqual(layout.widgets.map(c => c.type), ['clock', 'tasks', 'notes', 'markets', 'github', 'search', 'tiles']);
});

test('normalizeState keeps each tab’s own layout, for groups that exist', () => {
  assert.deepEqual(normalizeState(null).prefs.layouts, {});
  const s = normalizeState({
    groups: [{ id: 'g1', title: 'Home' }, { id: 'g2', title: 'Marvel' }],
    prefs: { layout: { widgets: [] }, layouts: { g2: { widgets: [{ id: 'm', type: 'marvel', x: 0, y: 0, w: 12, h: 12, settings: { show: 'films' } }] }, gone: { widgets: [] } } },
  });
  assert.deepEqual(Object.keys(s.prefs.layouts), ['g2']);
  assert.deepEqual(s.prefs.layouts.g2.widgets, [{ id: 'm', type: 'marvel', x: 0, y: 0, w: 12, h: 12, settings: { show: 'films', hideWatched: false } }]);
  assert.deepEqual(normalizeState({ prefs: { layouts: [1, 2] } }).prefs.layouts, {});
});

test('normalizeState keeps the Marvel progress: known ids once, in the list’s order', () => {
  assert.deepEqual(normalizeState(null).marvel, { watched: [] });
  assert.deepEqual(normalizeState({ marvel: { watched: ['endgame', 'junk', 'iron-man', 'endgame'] } }).marvel, { watched: ['iron-man', 'endgame'] });
  assert.deepEqual(normalizeState({ marvel: 'nope' }).marvel, { watched: [] });
});

test('normalizeState keeps the countdowns, valid ones only', () => {
  assert.deepEqual(normalizeState(null).countdowns, []);
  const timer = { id: 't', kind: 'timer', name: 'Tea', duration: 180e3, endsAt: 5, left: null, seen: null };
  const s = normalizeState({ countdowns: [timer, { id: 'x', kind: 'date', date: 'soon' }, 'junk'] });
  assert.deepEqual(s.countdowns, [timer]);
  assert.deepEqual(normalizeState({ countdowns: { t: timer } }).countdowns, []);
});

test('a saved state from before Layout mode converts to the same page, and loses the old keys', () => {
  const s = normalizeState({ prefs: {
    columns: 7,
    width: 900,
    centerVertically: false,
    search: { enabled: true, row: 1, google: true, claude: false, chatgpt: true, gemini: false, mode: 'chatgpt' },
    widgets: {
      enabled: true,
      position: 'right',
      clock: { enabled: true, name: 'Niv', face: 'dot' },
      notes: { enabled: false },
      markets: { enabled: true, coins: 'btc, doge', fx: false },
      github: { enabled: true, user: 'octo', show: 'issues', token: 'ghp_x' },
    },
  } });
  const c = copies(s);
  assert.deepEqual([c.clock.x, c.clock.settings.name, c.clock.settings.face, c.clock.settings.hour24], [9, 'Niv', 'dot', true]);
  assert.equal(c.notes, undefined);
  assert.deepEqual(c.markets.settings.items, ['BTC', 'DOGE']);
  assert.deepEqual(c.github.settings.parts, ['heatmap', 'pulls', 'issues']);
  assert.equal(c.github.settings.order.length, 7);
  assert.equal(s.prefs.github.user, 'octo');
  assert.deepEqual(c.tiles.settings, { group: null, columns: 7 });
  assert.deepEqual([c.search.x, c.search.y, c.search.w, c.search.h], [3, 0, 6, 1]);
  assert.deepEqual([c.tiles.y, c.tiles.h], [1, 11]);
  assert.equal(s.prefs.github.token, 'ghp_x');
  assert.deepEqual(s.prefs.search, { google: true, claude: false, chatgpt: true, gemini: false, mode: 'chatgpt' });
  for (const k of ['columns', 'width', 'widgets', 'centerVertically']) assert.equal(k in s.prefs, false, k);
});

test('a saved layout is kept and validated; notes and tasks are untouched', () => {
  const layout = { widgets: [{ id: 'k', type: 'notes', x: 0, y: 0, w: 2, h: 2, settings: {} }, { id: 'z', type: 'zzz' }] };
  const s = normalizeState({ notes: 'hello', tasks: [{ id: 't', text: 'a' }], prefs: { layout, github: { token: 'keep' } } });
  assert.deepEqual(s.prefs.layout.widgets.map(c => c.id), ['k']);
  assert.equal(s.notes, 'hello');
  assert.equal(s.tasks[0].text, 'a');
  assert.equal(s.prefs.github.token, 'keep');
});

test('normalizeState reassigns orphan tiles and drops tiles without url', () => {
  const s = normalizeState({
    groups: [{ id: 'g1', title: 'Home' }],
    tiles: [
      { id: 't1', groupId: 'missing', title: 'A', url: 'https://a.com' },
      { id: 't2', groupId: 'g1', title: 'B' },
    ],
    activeGroupId: 'nope',
  });
  assert.equal(s.tiles.length, 1);
  assert.equal(s.tiles[0].groupId, 'g1');
  assert.equal(s.activeGroupId, 'g1');
});

test('normalizeState merges saved prefs over defaults', () => {
  const s = normalizeState({ prefs: { spacing: 12, columns: 7, widgets: { clock: { name: 'Niv' } } } });
  assert.equal(s.prefs.spacing, 12);
  assert.equal(copies(s).tiles.settings.columns, 7);
  assert.equal(copies(s).clock.settings.name, 'Niv');
  assert.equal(copies(s).clock.settings.hour24, true);
  assert.equal(s.prefs.accent, DEFAULT_PREFS.accent);
});

test('a GitHub copy’s own username becomes the one every copy shares', () => {
  const layout = users => ({ widgets: users.map((user, i) => ({ id: `g${i}`, type: 'github', x: i * 3, y: 0, w: 3, h: 3, settings: { user, parts: ['heatmap'] } })) });
  const s = normalizeState({ prefs: { layout: layout(['', ' octo ', 'other']) } });
  assert.equal(s.prefs.github.user, 'octo');
  assert.ok(s.prefs.layout.widgets.every(c => !('user' in c.settings)));
  assert.equal(normalizeState({ prefs: { layout: layout(['octo']), github: { user: 'mine' } } }).prefs.github.user, 'mine');
  assert.equal(normalizeState({ prefs: { layout: layout(['']) } }).prefs.github.user, '');
});

test('older saved prefs get the ASCII background and flat tiles by default', () => {
  const s = normalizeState({ prefs: { background: { blur: 4 }, tiles: { color: '#ffffff' } } });
  assert.equal(s.prefs.background.pattern, 'ascii');
  assert.equal(s.prefs.background.motion, true);
  assert.equal(s.prefs.background.blur, 4);
  assert.deepEqual(s.prefs.background.color, { dark: '', light: '' });
  assert.equal(s.prefs.tiles.style, 'flat');
  assert.equal(s.prefs.tiles.icons, 'logo');
  const c = copies(s);
  assert.deepEqual(c.markets.settings.items, ['BTC', 'SOL', 'XRP', 'ETH', 'USD/ILS']);
  assert.equal(c.clock.settings.face, 'classic');
  assert.equal(c.clock.settings.colon, true);
  assert.equal(s.prefs.github.user, '');
  assert.equal(s.prefs.tiles.color, '#ffffff');
});

test('Markets coins and USD/ILS switch from older versions become the item list', () => {
  const items = markets => copies(normalizeState({ prefs: { widgets: { markets } } })).markets?.settings.items;
  assert.deepEqual(items({ coins: 'btc, doge', fx: true }), ['BTC', 'DOGE', 'USD/ILS']);
  assert.equal(items({ coins: 'ETH', fx: false, enabled: false }), undefined);
  assert.deepEqual(items({ items: ['eur/ils', 'BTC', 'bad!'], coins: 'SOL' }), ['EUR/ILS', 'BTC']);
  assert.deepEqual(items({ items: [] }), []);
  assert.deepEqual(items({ items: 'BTC' }), ['BTC', 'SOL', 'XRP', 'ETH', 'USD/ILS']);
});

test('the old GitHub Show choice becomes the parts of the copy', () => {
  const parts = github => copies(normalizeState({ prefs: { widgets: { github } } })).github.settings.parts;
  assert.deepEqual(parts({ user: 'octo' }), ['heatmap', 'pulls', 'issues', 'commits']);
  assert.deepEqual(parts({ show: 'issues' }), ['heatmap', 'pulls', 'issues']);
  assert.deepEqual(parts({ show: 'commits' }), ['heatmap', 'pulls', 'commits']);
  assert.deepEqual(parts({ show: 'everything' }), ['heatmap', 'pulls', 'issues', 'commits']);
});

test('the old switch that hid every widget leaves only the tiles', () => {
  const s = normalizeState({ prefs: { widgets: { enabled: false, tasks: { enabled: true }, markets: { enabled: true } } } });
  assert.deepEqual(s.prefs.layout.widgets.map(c => c.type), ['search', 'tiles']);
});

test('each widget\'s own switch decides whether it has a copy', () => {
  const c = copies(normalizeState({ prefs: { widgets: { enabled: true, notes: { enabled: false } } } }));
  assert.equal(c.notes, undefined);
  assert.ok(c.clock);
});

test('saved backgrounds from before showImage keep showing their image', () => {
  const bg = normalizeState({ prefs: { background: { url: 'https://x/a.jpg' } } }).prefs.background;
  assert.equal(bg.showImage, true);
  assert.equal(bg.url, 'https://x/a.jpg');
});

test('normalizeState keeps task timestamps, history and daily counts, dropping junk', () => {
  const s = normalizeState({
    tasks: [{ id: 't', text: 'a', done: true, createdAt: 5, doneAt: 9 }, { id: 'u', text: 'old task' }],
    taskHistory: [{ id: 'h', text: 'x', createdAt: 1, doneAt: 2, clearedAt: 3 }, { text: 'no times' }, 'junk'],
    taskStats: { '2026-10-16': 4, '2026-10-15': -1, nonsense: 2, '2026-10-14': 'x' },
  });
  assert.deepEqual(s.tasks, [
    { id: 't', text: 'a', done: true, createdAt: 5, doneAt: 9, due: null, priority: null, repeat: null, subtasks: [] },
    { id: 'u', text: 'old task', done: false, createdAt: null, doneAt: null, due: null, priority: null, repeat: null, subtasks: [] },
  ]);
  assert.deepEqual(s.taskHistory, [{ id: 'h', text: 'x', createdAt: 1, doneAt: 2, clearedAt: 3 }]);
  assert.deepEqual(s.taskStats, { '2026-10-16': 4 });
  assert.deepEqual(normalizeState(null).taskStats, {});
  assert.deepEqual(normalizeState(null).taskHistory, []);
});

test('normalizeState keeps valid due dates and priorities and drops invalid ones', () => {
  const s = normalizeState({
    tasks: [
      { id: 'a', text: 'a', due: '2026-10-20', priority: 'high' },
      { id: 'b', text: 'b', due: 'tomorrow', priority: 'urgent' },
      { id: 'c', text: 'c', due: 20261020, priority: 1 },
    ],
  });
  assert.deepEqual(s.tasks.map(t => [t.due, t.priority]), [['2026-10-20', 'high'], [null, null], [null, null]]);
});

test('normalizeState keeps repeats that have a date and cleans subtasks', () => {
  const s = normalizeState({
    tasks: [
      { id: 'a', text: 'a', due: '2026-10-20', repeat: 'weekly', subtasks: [{ id: 's1', text: 'one', done: true }, { text: 'two' }, { text: '  ' }, { text: 3 }, 'junk'] },
      { id: 'b', text: 'b', repeat: 'daily' },
      { id: 'c', text: 'c', due: '2026-10-20', repeat: 'hourly', subtasks: 'nope' },
    ],
  });
  assert.deepEqual(s.tasks.map(t => t.repeat), ['weekly', null, null]);
  assert.deepEqual(s.tasks[0].subtasks.map(st => [st.text, st.done]), [['one', true], ['two', false]]);
  assert.equal(s.tasks[0].subtasks[0].id, 's1');
  assert.equal(typeof s.tasks[0].subtasks[1].id, 'string');
  assert.deepEqual(s.tasks[2].subtasks, []);
});

test('normalizeState keeps folders and their tiles, and repairs broken folder links', () => {
  const s = normalizeState({
    groups: [{ id: 'g1', title: 'Home' }],
    tiles: [
      { id: 'f', groupId: 'g1', kind: 'folder', title: 'Work' },
      { id: 'a', groupId: 'g1', title: 'A', url: 'https://a.com', folderId: 'f' },
      { id: 'b', groupId: 'g1', title: 'B', url: 'https://b.com', folderId: 'gone' },
      { id: 'empty', groupId: 'g1', kind: 'folder', title: 'Empty' },
    ],
  });
  assert.deepEqual(s.tiles.map(t => [t.id, t.kind ?? '', t.folderId ?? '']), [['f', 'folder', ''], ['a', '', 'f'], ['b', '', '']]);
});

test('switching theme brings its accent unless the user picked another one', () => {
  const p = structuredClone(DEFAULT_PREFS);
  setTheme(p, 'github');
  assert.equal(p.theme, 'github');
  assert.equal(p.accent, THEME_ACCENTS.github);
  setTheme(p, 'blue');
  assert.equal(p.accent, THEME_ACCENTS.blue);
  setTheme(p, 'light');
  assert.equal(p.accent, DEFAULT_PREFS.accent);
  p.accent = '#8b5cf6';
  setTheme(p, 'github');
  assert.equal(p.accent, '#8b5cf6');
});

test('store notifies only subscribers whose keys changed', async () => {
  const store = createStore(memoryAdapter());
  await store.load();
  const calls = { tiles: 0, notes: 0, all: 0 };
  store.subscribe(() => calls.tiles++, ['tiles']);
  store.subscribe(() => calls.notes++, ['notes']);
  store.subscribe(() => calls.all++);
  store.update(s => { s.notes = 'hello'; });
  assert.deepEqual(calls, { tiles: 0, notes: 1, all: 1 });
});

test('store persists after flush and reloads', async () => {
  const adapter = memoryAdapter();
  const a = createStore(adapter);
  await a.load();
  a.update(s => { s.notes = 'saved'; });
  await a.flush();
  const b = createStore(adapter);
  await b.load();
  assert.equal(b.get().notes, 'saved');
});

test('store wallpaper is stored under its own key', async () => {
  const adapter = memoryAdapter();
  const store = createStore(adapter);
  await store.load();
  let hits = 0;
  store.subscribe(() => hits++, ['wallpaper']);
  await store.setWallpaper('data:image/png;base64,AAAA');
  assert.equal(adapter.data.wallpaper, 'data:image/png;base64,AAAA');
  assert.equal(store.wallpaper, 'data:image/png;base64,AAAA');
  assert.equal(hits, 1);
});

test('store reads the wallpaper only when it is shown', async () => {
  const adapter = memoryAdapter({ wallpaper: 'data:image/png;base64,AAAA' });
  const reads = [];
  const get = adapter.get;
  adapter.get = key => { reads.push(key); return get(key); };
  await createStore(adapter).load();
  await settle();
  assert.deepEqual(reads, ['state']);

  // Uploaded but hidden behind the ASCII background: still not read.
  adapter.data.state = { prefs: { background: { useUpload: true, showImage: false } } };
  reads.length = 0;
  await createStore(adapter).load();
  await settle();
  assert.deepEqual(reads, ['state']);

  adapter.data.state = { prefs: { background: { useUpload: true } } };
  reads.length = 0;
  const store = createStore(adapter);
  let hits = 0;
  store.subscribe(() => hits++, ['wallpaper']);
  await store.load();
  await settle();
  assert.deepEqual(reads, ['state', 'wallpaper']);
  assert.equal(store.wallpaper, 'data:image/png;base64,AAAA');
  assert.equal(hits, 1);
});

test('store doesn’t wait for the wallpaper to load', async () => {
  const adapter = memoryAdapter({ state: { prefs: { background: { useUpload: true } } } });
  const get = adapter.get;
  adapter.get = key => (key === 'wallpaper' ? new Promise(() => {}) : get(key));   // a slow read
  const store = createStore(adapter);
  await store.load();
  assert.equal(store.get().prefs.background.useUpload, true);
  assert.equal(store.wallpaper, null);   // not read yet
});

test('store reads the wallpaper once it is shown again', async () => {
  const adapter = memoryAdapter({ wallpaper: 'data:image/png;base64,AAAA', state: { prefs: { background: { useUpload: true, showImage: false } } } });
  const store = createStore(adapter);
  await store.load();
  let hits = 0;
  store.subscribe(() => hits++, ['wallpaper']);
  store.update(s => { s.prefs.background.showImage = true; });
  await settle();
  assert.equal(store.wallpaper, 'data:image/png;base64,AAAA');
  assert.equal(hits, 1);
});

test('store.loadWallpaper reads a hidden wallpaper, for a backup', async () => {
  const adapter = memoryAdapter({ wallpaper: 'data:image/png;base64,AAAA', state: { prefs: { background: { useUpload: true, showImage: false } } } });
  const store = createStore(adapter);
  await store.load();
  assert.equal(await store.loadWallpaper(), 'data:image/png;base64,AAAA');
  assert.equal(await createStore(memoryAdapter()).loadWallpaper(), '');
});

test('store.setWallpaper wins over a read still on its way', async () => {
  let answer;
  const adapter = memoryAdapter({ state: { prefs: { background: { useUpload: true } } } });
  const get = adapter.get;
  adapter.get = key => (key === 'wallpaper' ? new Promise(r => { answer = r; }) : get(key));
  const store = createStore(adapter);
  await store.load();
  await store.setWallpaper('data:image/png;base64,NEW');
  answer('data:image/png;base64,OLD');
  await settle();
  assert.equal(store.wallpaper, 'data:image/png;base64,NEW');
});

test('store.update with keys compares only those', async () => {
  const store = createStore(memoryAdapter());
  await store.load();
  const seen = [];
  store.subscribe((s, changed) => seen.push(changed));
  store.update(s => { s.notes = 'typed'; }, ['notes']);
  store.update(s => { s.notes = 'typed'; }, ['notes']);   // unchanged: nobody is told
  store.update(s => { s.prefs.spacing = 12; }, ['prefs']);
  assert.deepEqual(seen, [['notes'], ['prefs']]);
  assert.equal(store.get().notes, 'typed');
});

// Like the extension's adapter: chrome.storage plus a synchronous localStorage copy of the state.
function cachingAdapter(initial = {}, copy = undefined) {
  const adapter = memoryAdapter(initial);
  adapter.copy = copy;
  adapter.cached = () => adapter.copy;
  adapter.cache = value => { adapter.copy = structuredClone(value); };
  return adapter;
}

test('store loads from the localStorage copy without waiting for chrome.storage', async () => {
  const adapter = cachingAdapter({}, { notes: 'from copy' });
  adapter.get = () => new Promise(() => {});   // chrome.storage never answers
  const store = createStore(adapter);
  await store.load();
  assert.equal(store.get().notes, 'from copy');
});

test('store keeps the localStorage copy in step with chrome.storage', async () => {
  const adapter = cachingAdapter({ state: { notes: 'saved' } });
  const store = createStore(adapter);
  await store.load();
  assert.equal(adapter.copy.notes, 'saved');   // copied on the first load without one
  store.update(s => { s.notes = 'edited'; });
  await store.flush();
  assert.equal(adapter.copy.notes, 'edited');
  assert.equal(adapter.data.state.notes, 'edited');
});

test('store takes chrome.storage over a stale localStorage copy', async () => {
  const adapter = cachingAdapter({ state: { notes: 'newer' } }, { notes: 'stale' });
  const store = createStore(adapter);
  let calls = 0;
  store.subscribe(() => calls++, ['notes']);
  await store.load();
  await settle();
  assert.equal(store.get().notes, 'newer');
  assert.equal(adapter.copy.notes, 'newer');
  assert.equal(calls, 1);
});

test('store changes nothing when the localStorage copy matches chrome.storage', async () => {
  const saved = normalizeState({ notes: 'same' });
  const store = createStore(cachingAdapter({ state: saved }, structuredClone(saved)));
  let calls = 0;
  store.subscribe(() => calls++);
  await store.load();
  await settle();
  assert.equal(calls, 0);
});

test('an edit made before chrome.storage answers is kept, and so is what storage has', async () => {
  const saved = normalizeState({ tasks: [{ id: 'a', text: 'old' }] });
  const newer = structuredClone(saved);
  newer.tasks.push({ ...newer.tasks[0], id: 'b', text: 'newer' });
  const adapter = cachingAdapter({ state: newer }, saved);
  const get = adapter.get;
  let answer;
  adapter.get = key => (key === 'state' ? new Promise(resolve => { answer = () => resolve(get(key)); }) : get(key));
  const store = createStore(adapter);
  await store.load();
  store.update(s => { s.notes = 'typed'; });
  answer();
  await settle();
  assert.equal(store.get().notes, 'typed');
  assert.deepEqual(store.get().tasks.map(t => t.id), ['a', 'b']);
});

test('store falls back to defaults when saved state is corrupt', async () => {
  const store = createStore(memoryAdapter({ state: 'not an object' }));
  await store.load();
  assert.equal(store.get().groups.length, 1);
});

test('a saved state from before the search bar gets the bar with Google and Claude on top, and no Claude widget', () => {
  const s = normalizeState({ prefs: { widgets: { tasks: { enabled: false } } } });
  assert.deepEqual(s.prefs.search, { google: true, claude: true, chatgpt: false, gemini: false, mode: 'google' });
  assert.deepEqual([copies(s).search.y, copies(s).search.h], [0, 1]);
  assert.equal(copies(s).claude, undefined);
  assert.equal(copies(s).tasks, undefined);
});

test('a saved bar from before ChatGPT and Gemini keeps its settings and gets the new ones off', () => {
  const s = normalizeState({ prefs: { search: { enabled: true, google: false, claude: true, mode: 'claude' } } });
  assert.deepEqual(s.prefs.search, { google: false, claude: true, chatgpt: false, gemini: false, mode: 'claude' });
});

test('a new install starts setup; a page saved before setup counts as done; a saved key is kept', () => {
  assert.deepEqual(normalizeState(null).onboarding, { done: false, step: 'intro' });
  assert.deepEqual(normalizeState({ groups: [] }).onboarding, { done: true, step: 'done' });
  assert.deepEqual(normalizeState({ onboarding: { done: false, step: 'sites' } }).onboarding, { done: false, step: 'sites' });
  assert.deepEqual(normalizeState({ onboarding: { done: true, step: 'moves' } }).onboarding, { done: true, step: 'moves' });
  assert.deepEqual(normalizeState({ onboarding: { done: 'yes', step: 7 } }).onboarding, { done: false, step: 'intro' });
});

test('store notifies onboarding subscribers when setup moves on', async () => {
  const store = createStore(memoryAdapter());
  await store.load();
  let calls = 0;
  store.subscribe(() => calls++, ['onboarding']);
  store.update(s => { s.onboarding.step = 'name'; });
  assert.equal(calls, 1);
});

// ---- the GitHub token, kept apart from the state ----

// cachingAdapter plus a token store, as pickAdapter gives in the extension.
function tokenAdapter(initial = {}, copy = undefined, token = null) {
  const adapter = cachingAdapter(initial, copy);
  adapter.saved = token;
  adapter.token = { get: () => adapter.saved, set: v => { adapter.saved = v; } };
  return adapter;
}

const withToken = (token, extra = {}) => ({ ...extra, prefs: { layout: { widgets: [] }, github: { user: 'octo', token } } });

test('the token is saved apart: never in chrome.storage or the localStorage copy', async () => {
  const adapter = tokenAdapter();
  const store = createStore(adapter);
  await store.load();
  store.update(s => { s.prefs.github.token = 'github_pat_secret'; });
  await store.flush();
  assert.equal(adapter.saved, 'github_pat_secret');
  assert.equal(adapter.data.state.prefs.github.token, '');
  assert.equal(adapter.copy.prefs.github.token, '');
  assert.equal(JSON.stringify(adapter.data).includes('github_pat_secret'), false);
  assert.equal(store.get().prefs.github.token, 'github_pat_secret');
});

test('a new tab gets the token back from where it is kept', async () => {
  const adapter = tokenAdapter({ state: withToken('') }, withToken(''), 'github_pat_kept');
  const store = createStore(adapter);
  await store.load();
  await settle();
  assert.equal(store.get().prefs.github.token, 'github_pat_kept');
});

test('a token saved in the state by an older version moves out of it on load', async () => {
  const old = withToken('github_pat_old', { notes: 'kept' });
  const adapter = tokenAdapter({ state: structuredClone(old) }, structuredClone(old));
  const store = createStore(adapter);
  await store.load();
  await store.flush();
  await settle();
  assert.equal(store.get().prefs.github.token, 'github_pat_old');
  assert.equal(adapter.saved, 'github_pat_old');
  assert.equal(adapter.data.state.prefs.github.token, '');
  assert.equal(adapter.copy.prefs.github.token, '');
  assert.equal(adapter.data.state.notes, 'kept');
});

test('a token left in the old widget settings moves out too', async () => {
  const raw = { prefs: { widgets: { github: { user: 'octo', token: 'ghp_legacy' } } } };
  const adapter = tokenAdapter({ state: raw });
  const store = createStore(adapter);
  await store.load();
  await store.flush();
  assert.equal(adapter.saved, 'ghp_legacy');
  assert.equal(JSON.stringify(adapter.data.state).includes('ghp_legacy'), false);
});

test('outside the extension the token is never saved, and one left in localStorage is removed', async () => {
  const adapter = memoryAdapter({ state: withToken('github_pat_preview') });
  const store = createStore(adapter);
  await store.load();
  await store.flush();
  assert.equal(store.get().prefs.github.token, 'github_pat_preview');   // until the page reloads
  assert.equal(adapter.data.state.prefs.github.token, '');
  store.update(s => { s.prefs.github.token = 'github_pat_typed'; });
  await store.flush();
  assert.equal(JSON.stringify(adapter.data).includes('github_pat_'), false);
});

test('a tab writes the token only when it changed it, so it keeps another tab\'s new one', async () => {
  const adapter = tokenAdapter({}, undefined, 'github_pat_a');
  const store = createStore(adapter);
  await store.load();
  adapter.saved = 'github_pat_b';   // another tab saved a new token
  store.update(s => { s.notes = 'edit'; });
  await store.flush();
  assert.equal(adapter.saved, 'github_pat_b');
});

test('restoring a backup keeps this browser\'s token and ignores one written into the file', async () => {
  const adapter = tokenAdapter({}, undefined, 'github_pat_mine');
  const store = createStore(adapter);
  await store.load();
  store.replace(withToken('github_pat_planted', { notes: 'restored' }));
  await store.flush();
  assert.equal(store.get().notes, 'restored');
  assert.equal(store.get().prefs.github.token, 'github_pat_mine');
  assert.equal(adapter.saved, 'github_pat_mine');
});

test('Reset everything deletes the token', async () => {
  const adapter = tokenAdapter({}, undefined, 'github_pat_mine');
  const store = createStore(adapter);
  await store.load();
  store.replace(null, { keepToken: false });
  await store.flush();
  assert.equal(store.get().prefs.github.token, '');
  assert.equal(adapter.saved, '');
});

test('setWallpaper takes only an image data URL, not a link from a backup', async () => {
  const adapter = memoryAdapter();
  const store = createStore(adapter);
  await store.load();
  await store.setWallpaper('https://tracker.example/pixel.gif');
  assert.equal(adapter.data.wallpaper, '');
  assert.equal(store.wallpaper, '');
  await store.setWallpaper('data:text/html,<script>alert(1)</script>');
  assert.equal(store.wallpaper, '');
  await store.setWallpaper('data:image/jpeg;base64,AAAA');
  assert.equal(store.wallpaper, 'data:image/jpeg;base64,AAAA');
});

test('deepMerge skips keys that would reach the prototype', () => {
  const out = deepMerge({ a: { b: 1 } }, JSON.parse('{"__proto__": {"polluted": "yes"}, "a": {"__proto__": {"x": 1}, "b": 2}, "constructor": {"prototype": {"y": 1}}}'));
  assert.deepEqual(out, { a: { b: 2 } });
  assert.equal(Object.getPrototypeOf(out), Object.prototype);
  assert.equal(Object.getPrototypeOf(out.a), Object.prototype);
  assert.equal(({}).polluted, undefined);
});

test('a backup\'s tiles that run script or carry a page are dropped', () => {
  const s = normalizeState({ groups: [{ id: 'g', title: 'G' }], tiles: [
    { id: 'ok', groupId: 'g', url: 'https://example.com/' },
    { id: 'js', groupId: 'g', url: 'javascript:alert(1)' },
    { id: 'js2', groupId: 'g', url: ' JaVa\tScRiPt:alert(1)' },
    { id: 'data', groupId: 'g', url: 'data:text/html,<h1>hi</h1>' },
    { id: 'app', groupId: 'g', url: 'obsidian://open?vault=x' },
  ] });
  assert.deepEqual(s.tiles.map(t => t.id), ['ok', 'app']);
});

test('a saved widget type that is an Object key is dropped, not thrown on', () => {
  const s = normalizeState({ prefs: { layout: { widgets: [
    { id: 'p', type: '__proto__', x: 0, y: 0, w: 2, h: 2, settings: {} },
    { id: 'c', type: 'constructor', x: 0, y: 0, w: 2, h: 2, settings: {} },
    { id: 'k', type: 'notes', x: 0, y: 0, w: 2, h: 2, settings: {} },
    { id: 's', type: 'stack', x: 4, y: 0, w: 3, h: 3, items: [{ id: 'i', type: 'toString' }, { id: 'n', type: 'clock' }] },
  ] } } });
  assert.equal(s.prefs.layout.widgets.some(c => c.id === 'p' || c.id === 'c'), false);
  assert.ok(s.prefs.layout.widgets.some(c => c.id === 'k'));
});

test('a tab opened before another one saved a token doesn\'t clear it when it saves', async () => {
  const adapter = tokenAdapter();
  const early = createStore(adapter);
  await early.load();
  adapter.saved = 'github_pat_later';   // another tab, opened after, saves a token
  early.update(s => { s.notes = 'edit'; });
  await early.flush();
  early.replace({ notes: 'from another tab' });   // setup finished elsewhere
  await early.flush();
  assert.equal(adapter.saved, 'github_pat_later');
});

test('Reset everything deletes the token even in a tab that never had it', async () => {
  const adapter = tokenAdapter();
  const early = createStore(adapter);
  await early.load();
  adapter.saved = 'github_pat_later';
  early.replace(null, { keepToken: false });
  await early.flush();
  assert.equal(adapter.saved, '');
});

test('a token found by the chrome.storage check moves out, and the fresh state is what gets saved', async () => {
  const fresh = withToken('github_pat_fresh', { notes: 'fresh' });
  const adapter = tokenAdapter({ state: structuredClone(fresh) }, { notes: 'stale copy' });
  const store = createStore(adapter);
  await store.load();
  await settle();
  await store.flush();
  assert.equal(store.get().notes, 'fresh');
  assert.equal(store.get().prefs.github.token, 'github_pat_fresh');
  assert.equal(adapter.saved, 'github_pat_fresh');
  assert.equal(adapter.data.state.notes, 'fresh');
  assert.equal(adapter.data.state.prefs.github.token, '');
  assert.equal(adapter.copy.prefs.github.token, '');
});

test('the Google calendars are the page\'s: cleaned on load, none by default, never their links', () => {
  assert.deepEqual(normalizeState({}).prefs.gcal, { calendars: [] });
  const s = normalizeState({
    prefs: { gcal: { calendars: [{ id: 'a1', name: ' Work ', color: '#039be5', url: 'https://calendar.google.com/x.ics' }, { id: 'a1' }, 'x'] } },
  });
  assert.deepEqual(s.prefs.gcal, { calendars: [{ id: 'a1', name: 'Work', color: '#039be5' }] });
  assert.deepEqual(normalizeState({ prefs: { gcal: { calendars: 'nope' } } }).prefs.gcal, { calendars: [] });
});

// ---- several tabs on one storage ----

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const SAVED = 280;   // the 200 ms a save waits, and time for the others to read it

// Tabs sharing chrome.storage, the localStorage copy and the token, each told of the others' saves
// (of its own too, as chrome.storage.onChanged does). Values come back with their keys sorted, as
// chrome.storage gives them.
const sorted = v => (Array.isArray(v) ? v.map(sorted) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, sorted(v[k])])) : v);
function browser(state = { notes: '', tasks: [{ id: 'a', text: 'a' }], groups: [{ id: 'g', title: 'Home' }, { id: 'h', title: 'Work' }], prefs: { layout: { widgets: [] } } }, token = null) {
  const b = { data: { state: state && normalizeState(state) }, copy: undefined, token, sets: 0, tabs: [] };
  b.tab = async ({ deaf = false } = {}) => {
    let hear = () => {};
    const tell = key => b.tabs.forEach(t => t.hear(key));
    const adapter = {
      get: async key => structuredClone(sorted(b.data[key])),
      set: async (key, value) => {
        if (key === 'state') b.sets++;
        b.data[key] = structuredClone(value);
        setTimeout(() => tell(key));
      },
      cached: () => structuredClone(b.copy),
      cache: value => { b.copy = structuredClone(value); },
      token: {
        get: () => b.token,
        set: value => { b.token = value; setTimeout(() => b.tabs.forEach(t => t.adapter !== adapter && t.hear('token'))); },
      },
      watch: fn => { hear = fn; },
    };
    b.tabs.push({ adapter, hear: key => { if (!deaf) hear(key); } });
    const store = createStore(adapter);
    await store.load();
    await settle();
    return store;
  };
  return b;
}
const addTask = (store, id) => store.update(s => { s.tasks.push({ id, text: id, done: false, createdAt: null, doneAt: null, due: null, priority: null, repeat: null, subtasks: [] }); }, ['tasks']);
const taskIds = s => s.tasks.map(t => t.id).join('');

test('a change in one tab shows in the other, which saves nothing back', async () => {
  const b = browser();
  const [one, two] = [await b.tab(), await b.tab()];
  const heard = [];
  two.subscribe((s, changed, remote) => heard.push([changed, !!remote]));
  addTask(one, 'x');
  await wait(SAVED);
  assert.equal(taskIds(two.get()), 'ax');
  assert.deepEqual(heard, [[['tasks'], true]]);
  await wait(SAVED);
  assert.equal(b.sets, 1);
});

test('an old tab\'s edit keeps what another tab added, even if it never heard of it', async () => {
  const b = browser();
  const [old, fresh] = [await b.tab({ deaf: true }), await b.tab()];
  addTask(fresh, 'x');
  fresh.update(s => { s.countdowns = [{ id: 't', kind: 'timer', name: 'Tea', duration: 180e3, endsAt: 5, left: null, seen: null }]; });
  await wait(SAVED);
  assert.equal(taskIds(old.get()), 'a');
  old.update(s => { s.notes = 'from the old tab'; });
  await wait(SAVED);
  for (const s of [b.data.state, b.copy, old.get(), fresh.get()]) {
    assert.equal(taskIds(s), 'ax');
    assert.equal(s.countdowns.length, 1);
    assert.equal(s.notes, 'from the old tab');
  }
});

test('edits made in both tabs before either saved both stay', async () => {
  const b = browser();
  const [one, two] = [await b.tab(), await b.tab()];
  addTask(one, 'x');
  await wait(60);
  addTask(two, 'y');
  two.update(s => { s.prefs.spacing = 14; });
  await wait(2 * SAVED);
  for (const s of [b.data.state, one.get(), two.get()]) {
    assert.equal([...taskIds(s)].sort().join(''), 'axy');
    assert.equal(s.prefs.spacing, 14);
  }
  assert.equal(b.sets, 2);
});

test('a delete in one tab isn\'t undone by the other', async () => {
  const b = browser();
  const [one, two] = [await b.tab(), await b.tab()];
  one.update(s => { s.tasks = []; });
  await wait(SAVED);
  two.update(s => { s.notes = 'x'; });
  await wait(SAVED);
  assert.deepEqual([b.data.state.tasks, one.get().tasks, two.get().tasks], [[], [], []]);
});

test('quick saves in one tab never bring back an earlier state', async () => {
  const b = browser();
  const [one, two] = [await b.tab(), await b.tab()];
  for (const text of ['a', 'ab', 'abc', 'abcd']) {
    one.update(s => { s.notes = text; });
    one.flush();
  }
  await wait(50);
  assert.deepEqual([one.get().notes, two.get().notes, b.data.state.notes], ['abcd', 'abcd', 'abcd']);
});

test('what this tab still has as typed isn\'t tidied by its own save', async () => {
  const b = browser();
  const one = await b.tab();
  one.update(s => { s.prefs.gcal.calendars = [{ id: 'c', name: 'Work ', color: '#039be5' }]; });
  await wait(SAVED);
  assert.equal(one.get().prefs.gcal.calendars[0].name, 'Work ');
});

test('each tab stays on its own group; a new tab opens on the last one picked', async () => {
  const b = browser();
  const [one, two] = [await b.tab(), await b.tab()];
  one.update(s => { s.activeGroupId = 'h'; });
  await wait(SAVED);
  assert.equal(two.get().activeGroupId, 'g');
  addTask(two, 'x');
  await wait(SAVED);
  assert.equal(one.get().activeGroupId, 'h');
  assert.equal(b.data.state.activeGroupId, 'h');
  assert.equal((await b.tab()).get().activeGroupId, 'h');
  one.update(s => { s.groups = s.groups.filter(g => g.id !== 'g'); });
  await wait(SAVED);
  assert.equal(two.get().activeGroupId, 'h');   // its group was deleted
});

test('a token saved or cleared in one tab reaches the other, and is never cleared by it', async () => {
  const b = browser();
  const [one, two] = [await b.tab(), await b.tab()];
  one.update(s => { s.prefs.github.token = 'pat_1'; });
  await wait(SAVED);
  assert.equal(two.get().prefs.github.token, 'pat_1');
  two.update(s => { s.notes = 'x'; });
  await wait(SAVED);
  assert.deepEqual([b.token, one.get().prefs.github.token, two.get().prefs.github.token], ['pat_1', 'pat_1', 'pat_1']);
  assert.equal(JSON.stringify(b.data).includes('pat_1'), false);
  one.replace(null, { keepToken: false });
  await wait(SAVED);
  assert.deepEqual([b.token, two.get().prefs.github.token], ['', '']);
});

test('a token being typed here isn\'t lost to another tab\'s save', async () => {
  const b = browser(undefined, 'pat_old');
  const [one, two] = [await b.tab(), await b.tab()];
  addTask(one, 'x');
  one.flush();
  two.update(s => { s.prefs.github.token = 'pat_new'; });
  await wait(2 * SAVED);
  assert.deepEqual([b.token, one.get().prefs.github.token, two.get().prefs.github.token], ['pat_new', 'pat_new', 'pat_new']);
});

test('a restored backup or a reset replaces everything in every tab', async () => {
  const b = browser();
  const [one, two] = [await b.tab(), await b.tab()];
  addTask(two, 'x');
  await wait(SAVED);
  one.replace({ notes: 'restored', groups: [{ id: 'n', title: 'New' }] });
  await wait(50);
  for (const s of [one.get(), two.get(), b.data.state]) {
    assert.deepEqual([s.notes, s.tasks, s.groups.map(g => g.id), s.activeGroupId], ['restored', [], ['n'], 'n']);
  }
});

test('while held, another tab\'s changes and this one\'s save wait', async () => {
  const b = browser();
  const [one, two] = [await b.tab(), await b.tab()];
  two.hold(true);
  addTask(one, 'x');
  two.update(s => { s.notes = 'dragged'; });
  await wait(2 * SAVED);
  assert.equal(taskIds(two.get()), 'a');
  assert.equal(b.data.state.notes, '');
  two.hold(false);
  await wait(50);
  assert.equal(taskIds(two.get()), 'ax');
  assert.deepEqual([taskIds(b.data.state), b.data.state.notes], ['ax', 'dragged']);
});

test('a save that fails keeps the edit, for the next one', async () => {
  const b = browser();
  const [one, two] = [await b.tab(), await b.tab()];
  const { adapter } = b.tabs[0];
  const set = adapter.set;
  adapter.set = async () => { throw new Error('full'); };
  const warn = console.warn;
  console.warn = () => {};
  one.update(s => { s.notes = 'kept'; });
  await wait(SAVED);
  console.warn = warn;
  adapter.set = set;
  addTask(two, 'x');
  await wait(2 * SAVED);
  assert.deepEqual([b.data.state.notes, taskIds(b.data.state)], ['kept', 'ax']);
});

test('two tabs open on a first run don\'t end up with two Home groups', async () => {
  const b = browser(null);
  delete b.data.state;
  const [one, two] = [await b.tab(), await b.tab()];
  b.copy = undefined;
  addTask(one, 'x');
  addTask(two, 'y');
  await wait(2 * SAVED);
  assert.equal(b.data.state.groups.length, 1);
  assert.deepEqual([...taskIds(b.data.state)].sort(), ['x', 'y']);
  assert.equal(two.get().activeGroupId, b.data.state.groups[0].id);
});

test('refresh takes in what a frozen tab missed', async () => {
  const b = browser();
  const [one, two] = [await b.tab(), await b.tab({ deaf: true })];
  addTask(one, 'x');
  await wait(SAVED);
  await two.refresh();
  assert.equal(taskIds(two.get()), 'ax');
});

test('a wallpaper set in one tab shows in one that shows the old one', async () => {
  const b = browser();
  b.data.state.prefs.background.useUpload = true;
  b.data.wallpaper = 'data:image/png;base64,OLD';
  const [one, two] = [await b.tab(), await b.tab()];
  let hits = 0;
  two.subscribe(() => hits++, ['wallpaper']);
  await one.setWallpaper('data:image/png;base64,NEW');
  await wait(20);
  assert.equal(two.wallpaper, 'data:image/png;base64,NEW');
  assert.equal(hits, 1);
});
