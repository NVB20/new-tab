// Jump launcher (Ctrl+K): fuzzy search over tiles, open tabs, bookmarks, history and recently
// closed tabs. It also adds tasks, notes and timers, answers sums and conversions, and runs the
// page's commands, all recognised from what's typed (jump-parse.js).

import { el, icon, tileIcon } from './ui.js';
import { fuzzyScore } from './util.js';
import { parseJump, matchCommands, answerText, moneyText, roundMoney } from './jump-parse.js';
import { quickProblem, quickTitle, runQuick } from './jump-actions.js';
import { loadRate, RATE_TTL } from './rates.js';
import { timeAgo } from './feeds.js';
import { setTheme } from './store.js';
import { openUrl, openTabs, focusTab, bookmarksSearch, historySearch, recentlyClosed, restoreSession, webSearch } from './chrome-api.js';

const LIMITS = { tiles: 6, tabs: 5, bookmarks: 6, history: 6, closed: 4 };
// Tiles, tabs and closed tabs are matched on every keystroke; bookmarks and history are asked
// of Chrome once typing pauses this long.
const API_DELAY_MS = 120;
const RATE_DELAY_MS = 300;    // wait for typing to stop before asking for an exchange rate
const TOAST_MS = 6000;
const EXAMPLES = ['task call mom tomorrow', 'timer 25m', '18% of 450', '120 usd in ils'];
const QUICK_ICONS = { task: 'check-circle', note: 'note', timer: 'hourglass', stopwatch: 'stopwatch' };
const THEMES = [['dark', 'Dark'], ['light', 'Light'], ['blue', 'Blue'], ['github', 'GitHub'], ['auto', 'System']];
// Preferences' sections (prefs.js).
const SECTIONS = [
  ['page', 'Page'], ['search', 'Search bar'], ['tiles', 'Tiles'], ['layout', 'Layout'],
  ['github', 'GitHub'], ['backup', 'Backup'], ['setup', 'Setup'],
];

function rank(query, list, limit) {
  return list
    .map(item => ({ item, score: Math.max(fuzzyScore(query, item.title), fuzzyScore(query, item.url) * 0.6) }))
    .filter(r => r.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(r => r.item);
}

// ctx: { openPrefs(section), enterLayout(), toggleSidebar() }
export function setupJump(store, ctx) {
  const input = el('input', {
    class: 'jump-input', type: 'text', placeholder: 'Search tiles, tabs, bookmarks and history…',
    autocomplete: 'off', spellcheck: false, dir: 'auto', 'aria-label': 'Search', role: 'combobox', 'aria-controls': 'jump-results',
  });
  const list = el('div', { class: 'jump-results', id: 'jump-results', role: 'listbox' });
  const dialog = el('dialog', { class: 'dlg jump-dlg', 'aria-label': 'Jump' },
    el('div', { class: 'jump-bar' }, icon('search', 20), input, el('kbd', { text: 'Esc' })),
    list);
  dialog.addEventListener('click', e => { if (e.target === dialog) dialog.close(); });
  document.body.append(dialog);

  let items = [];
  let nodes = [];   // the rendered row of each item
  let selected = 0;
  let seq = 0;
  let tabs = [];
  let closed = [];
  let tileItems = null;   // built once per opening
  let apiTimer = 0;
  // Rows already built while the dialog is open, by what they show, so a row that stays in the
  // results isn't rebuilt (with a new icon image) on the next keystroke.
  const rows = new Map();

  // Only the old and the new row change.
  function mark(node, on) {
    node?.classList.toggle('selected', on);
    node?.setAttribute('aria-selected', String(on));
  }

  function select(i) {
    mark(nodes[selected], false);
    selected = i;
    mark(nodes[i], true);
    nodes[i]?.scrollIntoView({ block: 'nearest' });
  }

  // ---- the message after a quick-add or a copy ----

  const toast = el('div', { class: 'jump-toast', role: 'status', hidden: true });
  let toastTimer = 0;

  // On the page, or inside Jump while it's open: nothing behind a modal dialog can be clicked.
  const placeToast = () => (dialog.open ? dialog : document.body).append(toast);

  function say(message, undo = null) {
    toast.replaceChildren(el('span', { dir: 'auto', text: message }),
      undo ? el('button', { type: 'button', class: 'link-btn', text: 'Undo', onclick: () => say(undo()) }) : '');
    toast.hidden = false;
    placeToast();
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toast.hidden = true; }, TOAST_MS);
  }

  // ---- quick-adds, answers and commands ----
  // Rows with act() do something and say so, and Ctrl+Enter keeps Jump open for the next one;
  // rows with run() are commands; a row that's off does nothing.

  const quickItem = quick => {
    const problem = quickProblem(store.get(), quick);
    return {
      title: problem || quickTitle(quick, Date.now()), kind: 'Add', ico: QUICK_ICONS[quick.kind], off: !!problem,
      act: () => runQuick(store, quick, Date.now()),
    };
  };

  const answerItem = (title, value, note) => ({
    title, note, kind: 'Copy', ico: 'copy',
    async act() {
      try {
        await navigator.clipboard.writeText(String(value));
        return { message: `Copied ${value}` };
      } catch {
        return { message: `Couldn’t copy. The answer is ${title}` };
      }
    },
  });

  // The pair on screen and its rate, asked for once typing pauses; another amount asks nothing.
  let ratePair = '';
  let rate = null;
  let rateTimer = 0;
  function askRate(from, to) {
    const pair = from && `${from}/${to}`;
    if (pair === ratePair) return;
    ratePair = pair;
    rate = null;
    clearTimeout(rateTimer);
    if (!pair) return;
    rateTimer = setTimeout(async () => {
      const got = await loadRate(from, to);
      if (ratePair !== pair) return;
      rate = got;
      draw();
    }, RATE_DELAY_MS);
  }

  function currencyItem({ amount, from, to }) {
    if (!rate) return { title: 'Getting the rate…', kind: 'Copy', ico: 'copy', off: true };
    if (rate.rate == null) return { title: `No rate for ${from} to ${to} right now`, kind: 'Copy', ico: 'copy', off: true };
    const age = rate.error || Date.now() - rate.at > 2 * RATE_TTL ? timeAgo(rate.at) : 'now';
    const note = [
      `1 ${from} = ${Number(rate.rate.toPrecision(5))} ${to}`, rate.via, rate.date, age !== 'now' && `rate from ${age} ago`,
    ].filter(Boolean).join(' · ');
    return answerItem(moneyText(amount * rate.rate, to), roundMoney(amount * rate.rate), note);
  }

  // The section above everything else: what the text asks for, if it asks for something.
  function topSection(text) {
    const parsed = text ? parseJump(text, Date.now()) : null;
    askRate(parsed?.kind === 'currency' ? parsed.from : '', parsed?.to);
    if (!parsed) return [];
    if (parsed.kind === 'answer') return [{ label: 'Answer', items: [answerItem(answerText(parsed), parsed.value)] }];
    if (parsed.kind === 'currency') return [{ label: 'Answer', items: [currencyItem(parsed)] }];
    return [{ label: 'Add', items: [quickItem(parsed)] }];
  }

  // First-run setup drives the page itself, so there are no commands then.
  const inSetup = () => document.body.classList.contains('ob-setup');

  function commands() {
    if (inSetup()) return [];
    const s = store.get();
    const command = (title, ico, run, also) => ({ title, ico, run, also, kind: 'Command' });
    return [
      ...THEMES.filter(([id]) => id !== s.prefs.theme).map(([id, name]) =>
        command(`${name} theme`, 'palette', () => store.update(st => setTheme(st.prefs, id), ['prefs']))),
      command('Edit layout', 'layout', ctx.enterLayout, 'layout mode'),
      s.prefs.sidebar.enabled && command('Sidebar', 'sidebar', ctx.toggleSidebar, 'bookmarks history'),
      { ...quickItem({ kind: 'stopwatch', name: '' }), kind: 'Command' },
      command('Preferences', 'settings', () => ctx.openPrefs(), 'settings'),
      ...SECTIONS.map(([id, name]) => command(`Preferences: ${name}`, 'settings', () => ctx.openPrefs(id), 'settings')),
      ...s.groups.filter(g => g.id !== s.activeGroupId).map(g =>
        command(`Go to ${g.title}`, 'tab', () => store.update(st => { st.activeGroupId = g.id; }, ['activeGroupId']))),
    ].filter(Boolean);
  }

  async function activate(item, newTab) {
    if (!item || item.off) return;
    if (item.act) {
      const doing = item.act();
      if (newTab) {
        input.value = '';
        selected = 0;
        refresh();
      } else {
        dialog.close();
      }
      const { message, undo } = await doing;
      say(message, undo);
      return;
    }
    dialog.close();
    if (item.run) {
      item.run();
      return;
    }
    if (item.tab) await focusTab(item.tab);
    else if (item.sessionId) await restoreSession(item.sessionId);
    else if (item.search) await webSearch(item.search, { newTab });
    else await openUrl(item.url, { newTab });
  }

  const buildRow = item => el('div', { class: 'jump-item', role: 'option', 'aria-selected': 'false' },
    el('span', { class: 'jump-ico' }, item.ico ? icon(item.ico, 16) : tileIcon(item.url, item.icon, item.title, { mini: true })),
    el('div', { class: 'jump-text' },
      el('div', { class: 'jump-title', dir: 'auto', text: item.title || item.url }),
      (item.url || item.note) && el('div', { class: 'jump-url', text: item.url || item.note })),
    el('span', { class: 'jump-kind', text: item.kind }));

  let below = [];   // the sections under the quick-add or answer, as last found

  function draw(sections = below) {
    below = sections;
    const text = input.value.trim();
    render([...topSection(text), ...sections]);
    if (!text) list.append(el('p', { class: 'jump-hint', text: `Try: ${[...EXAMPLES, ...(inSetup() ? [] : ['dark theme'])].join(' · ')}` }));
  }

  function render(sections) {
    items = sections.flatMap(s => s.items);
    nodes = [];
    if (!items.length) {
      list.replaceChildren(el('p', { class: 'jump-empty', text: input.value.trim() ? 'No matches' : 'Type to search' }));
      return;
    }
    const used = new Set();
    list.replaceChildren(...sections.filter(s => s.items.length).map(s => el('div', { class: 'jump-group', role: 'group', 'aria-label': s.label },
      el('div', { class: 'jump-section', text: s.label }),
      s.items.map(item => {
        const key = `${item.kind}\n${item.url}\n${item.title}\n${item.note ?? ''}`;
        // The same row twice in one list (two identical tiles) needs a second node.
        let row = used.has(key) ? buildRow(item) : rows.get(key);
        if (!row) rows.set(key, row = buildRow(item));
        used.add(key);
        mark(row, false);
        nodes.push(row);
        return row;
      }))));
    select(Math.min(selected, items.length - 1));
  }

  const rowAt = e => nodes.indexOf(e.target.closest?.('.jump-item'));
  list.addEventListener('mousemove', e => {
    const i = rowAt(e);
    if (i >= 0 && i !== selected) select(i);
  });
  list.addEventListener('click', e => {
    const i = rowAt(e);
    if (i >= 0) activate(items[i], e.ctrlKey || e.metaKey);
  });

  function refresh() {
    const my = ++seq;
    clearTimeout(apiTimer);
    const q = input.value.trim();
    const s = store.get();
    if (!tileItems) {
      const groupNames = new Map(s.groups.map(g => [g.id, g.title]));
      // Folders have no address; the tiles inside them are listed like any other tile.
      tileItems = s.tiles.filter(t => t.kind !== 'folder')
        .map(t => ({ title: t.title, url: t.url, icon: t.icon, kind: groupNames.get(t.groupId) ?? '', groupId: t.groupId }));
    }
    const tabItems = tabs.map(t => ({ title: t.title, url: t.url, kind: 'Open tab', tab: t }));
    const closedItems = closed.map(c => ({ title: c.title, url: c.url, kind: 'Closed', sessionId: c.sessionId }));

    if (!q) {
      draw([
        { label: 'Tiles', items: tileItems.filter(t => t.groupId === s.activeGroupId).slice(0, 8) },
        { label: 'Open tabs', items: tabItems.slice(0, LIMITS.tabs) },
        { label: 'Recently closed', items: closedItems.slice(0, LIMITS.closed) },
      ]);
      return;
    }

    const quick = [   // what's known at once, above what Chrome is asked for
      { label: 'Tiles', items: rank(q, tileItems, LIMITS.tiles) },
      { label: 'Open tabs', items: rank(q, tabItems, LIMITS.tabs) },
      { label: 'Recently closed', items: rank(q, closedItems, LIMITS.closed) },
      { label: 'Page', items: matchCommands(q, commands()) },
    ];
    const web = { label: 'Web', items: [{ title: `Search the web for “${q}”`, url: '', kind: 'Search', ico: 'search', search: q }] };
    selected = 0;
    draw([...quick, web]);

    apiTimer = setTimeout(async () => {
      const [bookmarks, history] = await Promise.all([bookmarksSearch(q), historySearch(q, 40)]);
      if (my !== seq) return;
      const seen = new Set(quick.flatMap(sec => sec.items.map(i => i.url)));
      const bookmarkItems = rank(q, bookmarks.filter(b => !seen.has(b.url)).map(b => ({ title: b.title, url: b.url, kind: 'Bookmark' })), LIMITS.bookmarks);
      bookmarkItems.forEach(b => seen.add(b.url));
      const historyItems = rank(q, history.filter(h => !seen.has(h.url)).map(h => ({ title: h.title, url: h.url, kind: 'History' })), LIMITS.history);
      draw([...quick, { label: 'Bookmarks', items: bookmarkItems }, { label: 'History', items: historyItems }, web]);
    }, API_DELAY_MS);
  }

  input.addEventListener('input', () => {
    selected = 0;
    refresh();
  });
  input.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (items.length) select((selected + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length);
    } else if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault();
      activate(items[selected], e.ctrlKey || e.metaKey);
    }
  });
  dialog.addEventListener('close', () => {
    seq++;
    clearTimeout(apiTimer);
    input.value = '';
    askRate('');
    tileItems = null;
    rows.clear();
    if (!toast.hidden) placeToast();
  });

  return {
    async open() {
      if (dialog.open) return;
      selected = 0;
      dialog.showModal();
      // A message still up comes along only for its Undo.
      if (!toast.querySelector('button')) toast.hidden = true;
      if (!toast.hidden) placeToast();
      input.focus();
      refresh();
      [tabs, closed] = await Promise.all([openTabs(), recentlyClosed(10)]);
      if (dialog.open) refresh();
    },
  };
}
