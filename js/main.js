import { createStore, pickAdapter } from './store.js';
import { icon, showMenu } from './ui.js';
import { mountTheme } from './theme.js';
import { mountGroups } from './groups.js';
import { mountCanvas } from './canvas.js';
import { startIconCache } from './icon-cache.js';
import { idle } from './util.js';
import { tidyFrameScript } from './website-widget.js';

const store = createStore(pickAdapter());
await store.load();

// Jump, Preferences, the sidebar and Layout mode aren't needed to show the page: each loads on
// first use (the first three also once the page is idle).
const lazy = load => {
  let promise = null;
  return () => (promise ??= load());
};
const jump = lazy(() => import('./jump.js').then(m => m.setupJump(store, {
  openPrefs: id => ctx.openPrefs(id),
  enterLayout: () => layout().then(l => l.enter()),
  toggleSidebar: () => sidebar().then(s => s.toggle()),
})));
const prefs = lazy(() => import('./prefs.js').then(m => m.setupPrefs(store, {
  enterLayoutMode: () => layout().then(l => l.enter()),
  runSetup: (opts = {}) => setup().then(s => s.start({ again: true, ...opts })),
})));
const sidebar = lazy(() => import('./sidebar.js').then(m => m.setupSidebar()));
const layout = lazy(() => import('./edit-mode.js').then(m => m.setupEditMode(store, canvas, ctx)));
const ctx = { openPrefs: (id, anchor) => prefs().then(p => p.open(id, anchor)) };
const openJump = () => jump().then(j => j.open());
// First-run setup, and Preferences → Setup's Run setup again and Replay the first run: a card over
// the page that builds it as you answer. Loaded only when it's needed.
const setup = lazy(() => import('./onboarding.js').then(m => m.setupOnboarding(store, canvas, {
  openJump,
  enterLayout: () => layout().then(l => l.enter()),
  exitLayout: () => layout().then(l => l.exit()),
})));

// A first run keeps the widgets hidden until setup decides which to show, so the full page doesn't
// flash first.
const firstRun = !store.get().onboarding.done;
if (firstRun) document.body.classList.add('ob-setup', 'ob-fresh');

mountTheme(store);
mountGroups(document.getElementById('groups'), store, { enterLayout: () => layout().then(l => l.enter()) });
const canvasRoot = document.getElementById('canvas');
const canvas = mountCanvas(canvasRoot, store, ctx);
if (firstRun) {
  // Whatever goes wrong, the page itself must show.
  setup().then(s => s.start()).catch(err => {
    console.warn('Setup didn’t run.', err);
    document.body.classList.remove('ob-setup', 'ob-fresh');
    for (const frame of canvas.frames().values()) {
      frame.classList.remove('ob-hidden');
      frame.inert = false;
    }
  });
}
// The tiles draw their saved logos from the localStorage copy; reading the full set from
// chrome.storage (and fetching new ones) waits for a quiet moment.
idle(() => startIconCache(store));

const buttons = [
  ['btn-jump', 'search', openJump],
  ['btn-layout', 'layout', () => layout().then(l => l.toggle())],
  ['btn-sidebar', 'sidebar', () => sidebar().then(s => s.toggle())],
  // With an update waiting (the dot), Preferences opens on it.
  ['btn-prefs', 'menu', e => prefs().then(p => p.open(e.currentTarget.classList.contains('has-update') ? 'update' : undefined))],
];
for (const [id, iconName, action] of buttons) {
  const button = document.getElementById(id);
  button.append(icon(iconName, 20));
  button.addEventListener('click', action);
}

// Right-click on the empty canvas: the way into Layout mode without the top bar.
canvasRoot.addEventListener('contextmenu', e => {
  if (e.target !== canvasRoot) return;
  e.preventDefault();
  showMenu(e.clientX, e.clientY, [{ label: 'Edit layout', icon: 'layout', action: () => layout().then(l => l.enter()) }]);
});

document.addEventListener('keydown', e => {
  const typing = e.target.closest?.('input, textarea, select, [contenteditable]');
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    openJump();
  } else if (e.key === '/' && !typing && !document.querySelector('dialog[open]')) {
    e.preventDefault();
    openJump();
  }
});

// Save pending edits (e.g. notes typed just now) before the tab goes away.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') store.flush();
  else store.refresh();   // a frozen tab may have missed what others saved
});
addEventListener('pagehide', () => store.flush());
addEventListener('pageshow', e => { if (e.persisted) store.refresh(); });

// What other tabs save waits while the pointer is down or dragging something, so nothing is
// redrawn under it. The release waits a moment for the click or drop it ends in. No pointer moves
// during a drag and drop, so one that moves with no button down means whatever it was is over.
const letGo = () => setTimeout(() => store.hold(false));
for (const type of ['pointerdown', 'dragstart']) addEventListener(type, () => store.hold(true), true);
for (const type of ['pointerup', 'dragend', 'drop']) addEventListener(type, letGo, true);
addEventListener('blur', letGo);
addEventListener('change', e => { if (e.target.matches?.('select')) letGo(); }, true);   // its list takes the pointerup
addEventListener('pointercancel', e => { if (e.pointerType !== 'mouse') letGo(); }, true);
addEventListener('pointermove', e => { if (!e.buttons) store.hold(false); }, true);

document.body.classList.add('ready');

// The ASCII background starts right after the first paint, so the tiles don't wait for it.
requestAnimationFrame(() => setTimeout(async () => {
  const { mountAsciiBackground } = await import('./ascii-bg.js');
  mountAsciiBackground(document.getElementById('ascii'), store);
  idle(() => {
    [jump, prefs, sidebar].forEach(load => load());
    tidyFrameScript(store);
    import('./update.js').then(async u => {
      if (u.canUpdate) u.showBadge(document.getElementById('btn-prefs'), await u.checkUpdate());
    }).catch(() => {});   // the page works without it
  });
}));
