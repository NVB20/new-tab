// Three-way merges, so two open new tabs keep each other's changes (store.js). base is the state
// both last had, mine this tab's, theirs the one another tab saved. What only one side changed is
// taken from that side; where both changed the same thing, mine wins, and an edit beats a
// deletion. Pure (unit-tested in Node); results share nothing with the inputs.

const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const clone = v => (v === undefined ? undefined : structuredClone(v));

// Equal as saved data: key order doesn't matter, and an undefined key counts as missing.
export function same(a, b) {
  if (a === b) return true;
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((v, i) => same(v, b[i]));
  if (!isObj(a) || !isObj(b)) return false;
  for (const k in a) if (!same(a[k], b[k])) return false;
  for (const k in b) if (b[k] !== undefined && a[k] === undefined) return false;
  return true;
}

// The side to take when at most one changed it, or when one of the two deleted it; otherwise
// both(base, mine, theirs) decides.
function pick(base, mine, theirs, both) {
  if (same(mine, theirs) || same(base, theirs)) return clone(mine);
  if (same(base, mine)) return clone(theirs);
  if (mine === undefined) return clone(theirs);
  if (theirs === undefined) return clone(mine);
  return both(base, mine, theirs);
}

const whole = (base, mine) => clone(mine);

function mergeObjects(base, mine, theirs, mergeKey = () => merge) {
  const out = {};
  for (const k of new Set([...Object.keys(mine), ...Object.keys(theirs)])) {
    const v = mergeKey(k)(base?.[k], mine[k], theirs[k]);
    if (v !== undefined) out[k] = v;
  }
  return out;
}

// What names a list's items: their id, or the text itself in a list of texts. null when they have
// no usable name (numbers, say, where the place in the list matters) or share one.
function namesOf(list) {
  const names = list.map(v => (isObj(v) ? v.id : v));
  return names.every(n => typeof n === 'string') && new Set(names).size === names.length ? names : null;
}

function mergeLists(base, mine, theirs, mergeItem = merge) {
  const lists = [Array.isArray(base) ? base : [], mine, theirs];
  const names = lists.map(namesOf);
  if (names.includes(null)) return clone(mine);
  const [b, m, t] = lists.map((l, i) => new Map(l.map((v, j) => [names[i][j], v])));
  const [bn, mn, tn] = names;
  const kept = new Map();
  for (const n of new Set([...mn, ...tn])) {
    const v = mergeItem(b.get(n), m.get(n), t.get(n));
    if (v !== undefined) kept.set(n, v);
  }
  // The order is theirs, unless it was changed here; an item only the other list has goes after
  // the one it follows there.
  const inAll = n => b.has(n) && m.has(n) && t.has(n);
  const [first, second] = same(mn.filter(inAll), bn.filter(inAll)) ? [tn, mn] : [mn, tn];
  const order = first.filter(n => kept.has(n));
  second.forEach((n, i) => {
    if (!kept.has(n) || order.includes(n)) return;
    const before = second.slice(0, i).findLast(p => order.includes(p));
    order.splice(before === undefined ? 0 : order.indexOf(before) + 1, 0, n);
  });
  return order.map(n => kept.get(n));
}

export function merge(base, mine, theirs) {
  return pick(base, mine, theirs, () => {
    if (isObj(mine) && isObj(theirs)) return mergeObjects(base, mine, theirs);
    if (Array.isArray(mine) && Array.isArray(theirs)) return mergeLists(base, mine, theirs);
    return clone(mine);
  });
}

// ---- text ----

// The one stretch of a that differs in b: a.slice(start, end) became text.
export function textEdit(a, b) {
  const max = Math.min(a.length, b.length);
  let start = 0;
  while (start < max && a[start] === b[start]) start++;
  if (/[\uD800-\uDBFF]/.test(a[start - 1] ?? '')) start--;   // not between the halves of an emoji
  let tail = 0;
  while (tail < max - start && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  if (/[\uDC00-\uDFFF]/.test(a[a.length - tail] ?? '')) tail--;
  return { start, end: a.length - tail, text: b.slice(start, b.length - tail) };
}

// Where a cursor at pos goes once the edit is made.
export function movePos({ start, end, text }, pos) {
  if (pos <= start) return pos;
  if (pos >= end) return pos + text.length - (end - start);
  return Math.min(pos, start + text.length);
}

// Changes in different places both apply. Where they touch, both versions stay, mine first.
export function mergeText(base, mine, theirs) {
  return pick(base, mine, theirs, () => {
    const from = typeof base === 'string' ? base : '';
    const m = textEdit(from, mine);
    const t = textEdit(from, theirs);
    const apply = (s, e) => s.slice(0, e.start) + e.text + s.slice(e.end);
    if (m.end < t.start) return apply(apply(from, t), m);
    if (t.end < m.start) return apply(apply(from, m), t);
    const start = Math.min(m.start, t.start);
    const end = Math.max(m.end, t.end);
    const version = e => from.slice(start, e.start) + e.text + from.slice(e.end, end);
    const [a, b] = [version(m), version(t)];
    const between = a && b && a !== b && !a.endsWith('\n') && !b.startsWith('\n') ? '\n' : '';
    return from.slice(0, start) + a + between + (a === b ? '' : b) + from.slice(end);
  });
}

// ---- layouts ----

// A layout is merged as an arrangement (which widgets, where, stacked how) and each copy's
// settings by its id, so a setting changed in one tab survives a move in the other.
const bare = ({ settings, items, ...c }) => ({ ...c, ...(items ? { items: items.map(bare) } : {}) });
const arrangement = l => (l?.widgets ?? []).map(bare);
const copiesIn = widgets => widgets.flatMap(c => c.items ?? [c]);
const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

function arrange(base, mine, theirs) {
  const both = mergeLists(base, mine, theirs, (b, m, t) => pick(b, m, t, whole));
  const ids = copiesIn(both).map(c => c.id);
  if (new Set(ids).size === ids.length && !both.some((a, i) => both.slice(i + 1).some(b => overlap(a, b)))) return both;
  // They clash: this tab's arrangement stays, and what the other tab added goes last, to be
  // fitted in by normalizeLayout.
  const known = new Set([...copiesIn(base), ...copiesIn(mine)].map(c => c.id));
  return clone([...mine, ...theirs.filter(c => copiesIn([c]).every(x => !known.has(x.id)))]);
}

export function mergeLayout(base, mine, theirs) {
  return pick(base, mine, theirs, () => {
    const settings = [base, mine, theirs].map(l => new Map(copiesIn(l?.widgets ?? []).map(c => [c.id, c.settings])));
    const widgets = pick(arrangement(base), arrangement(mine), arrangement(theirs), arrange);
    const [b, m, t] = settings;
    // A copy only one side still has keeps the settings it has there.
    for (const { id } of copiesIn(widgets)) if (!m.has(id)) m.set(id, t.get(id)); else if (!t.has(id)) t.set(id, m.get(id));
    for (const c of copiesIn(widgets)) c.settings = merge(b.get(c.id), m.get(c.id), t.get(c.id)) ?? {};
    return { ...clone(mine), widgets };
  });
}

// ---- the whole state ----

const always = fn => () => fn;
const objects = mergeKey => (base, mine, theirs) => pick(base, mine, theirs, () => mergeObjects(base, mine, theirs, mergeKey));

const mergePrefs = objects(k => (k === 'layout' ? mergeLayout : k === 'layouts' ? objects(always(mergeLayout)) : merge));
const MERGERS = {
  notes: mergeText,
  taskStats: (base, mine, theirs) => pick(base, mine, theirs, () => mergeObjects(base, mine, theirs, always((b, m, t) => (
    m === undefined || t === undefined ? pick(b, m, t, whole) : m + t - (b ?? 0))))),
  // A countdown's fields depend on each other, so one changed in both tabs is taken whole.
  countdowns: (base, mine, theirs) => pick(base, mine, theirs, () => mergeLists(base, mine, theirs, (b, m, t) => pick(b, m, t, whole))),
  prefs: mergePrefs,
};

export const mergeState = (base, mine, theirs) => mergeObjects(base, mine, theirs, k => (Object.hasOwn(MERGERS, k) ? MERGERS[k] : merge));
