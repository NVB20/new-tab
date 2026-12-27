import { test } from 'node:test';
import assert from 'node:assert/strict';
import { same, mergeState, mergeText, mergeLayout, textEdit, movePos } from '../js/merge.js';

const list = (...ids) => ids.map(id => ({ id, text: id }));
const ids = l => l.map(x => x.id).join('');
const tasks = (b, m, t) => mergeState({ tasks: b }, { tasks: m }, { tasks: t }).tasks;

test('same ignores key order and keys left undefined', () => {
  assert.ok(same({ a: 1, b: [{ c: 2 }] }, { b: [{ c: 2, d: undefined }], a: 1 }));
  assert.ok(!same({ a: 1 }, { a: 1, b: 2 }));
  assert.ok(!same([1, 2], [2, 1]));
  assert.ok(!same(null, {}));
  assert.ok(!same([], {}));
});

test('items added in both tabs are both kept, in place', () => {
  assert.equal(ids(tasks(list('a'), list('a', 'm'), list('a', 't'))), 'amt');
  assert.equal(ids(tasks(list('a', 'b'), list('m', 'a', 'b'), list('a', 't', 'b'))), 'matb');
  assert.equal(ids(tasks([], list('m'), list('t'))), 'mt');
});

test('an item deleted in one tab goes; one edited in the other stays', () => {
  assert.equal(ids(tasks(list('a', 'b', 'c'), list('a', 'b'), list('b', 'c'))), 'b');
  const edited = [{ id: 'a', text: 'new' }];
  assert.deepEqual(tasks(list('a', 'b'), list('b'), [...edited, ...list('b')]), [...edited, ...list('b')]);
  assert.deepEqual(tasks(list('a', 'b'), [...edited, ...list('b')], list('b')), [...edited, ...list('b')]);
});

test('different fields of one item merge; the same field keeps this tab’s', () => {
  const b = [{ id: 'a', text: 'x', done: false }];
  assert.deepEqual(tasks(b, [{ id: 'a', text: 'y', done: false }], [{ id: 'a', text: 'x', done: true }]), [{ id: 'a', text: 'y', done: true }]);
  assert.deepEqual(tasks(b, [{ id: 'a', text: 'y', done: false }], [{ id: 'a', text: 'z', done: false }]), [{ id: 'a', text: 'y', done: false }]);
});

test('a reorder in either tab holds, with the other’s additions', () => {
  assert.equal(ids(tasks(list('a', 'b', 'c'), list('c', 'a', 'b'), list('a', 'b', 'c', 't'))), 'ctab');
  assert.equal(ids(tasks(list('a', 'b', 'c'), list('a', 'b', 'c', 'm'), list('c', 'a', 'b'))), 'cmab');
});

test('subtasks merge inside their task', () => {
  const t = (...subs) => [{ id: 'a', text: 'a', subtasks: list(...subs) }];
  assert.equal(ids(tasks(t('1'), t('1', '2'), t('1', '3'))[0].subtasks), '123');
});

test('a list of numbers is taken whole: its order and repeats mean something', () => {
  const f = flows => ({ prefs: { flows } });
  assert.deepEqual(mergeState(f([-100, 50]), f([-100, 60]), f([-100, 50, 70])), f([-100, 60]));
});

test('lists of texts merge as sets', () => {
  const m = (b, x, y) => mergeState({ marvel: { watched: b } }, { marvel: { watched: x } }, { marvel: { watched: y } }).marvel.watched;
  assert.deepEqual(m(['a', 'b'], ['a', 'b', 'c'], ['b', 'd']).sort(), ['b', 'c', 'd']);
});

test('tasks finished on one day in both tabs add up', () => {
  const out = mergeState({ taskStats: { d: 2 } }, { taskStats: { d: 3, e: 1 } }, { taskStats: { d: 4, e: 1 } });
  assert.deepEqual(out.taskStats, { d: 5, e: 2 });
});

test('a countdown changed in both tabs is taken whole, never half of each', () => {
  const c = over => [{ id: 't', duration: 60, endsAt: null, left: null, ...over }];
  const out = mergeState({ countdowns: c({ endsAt: 9 }) }, { countdowns: c({ left: 5 }) }, { countdowns: c({ endsAt: 20 }) });
  assert.deepEqual(out.countdowns, c({ left: 5 }));
});

test('settings changed in each tab both hold', () => {
  const p = (theme, spacing) => ({ prefs: { theme, spacing } });
  assert.deepEqual(mergeState(p('dark', 8), p('blue', 8), p('dark', 12)), p('blue', 12));
});

test('text: changes in different places both apply', () => {
  assert.equal(mergeText('one two three', 'ONE two three', 'one two THREE'), 'ONE two THREE');
  assert.equal(mergeText('abc', 'abc', 'xyz'), 'xyz');
  assert.equal(mergeText('abc', 'xyz', 'abc'), 'xyz');
});

test('text: the same passage changed twice keeps both versions', () => {
  assert.equal(mergeText('milk', 'milk, eggs', 'milk\ncall mom'), 'milk, eggs\ncall mom');
  assert.equal(mergeText('stale', 'typed', 'newer'), 'typed\nnewer');
  assert.equal(mergeText('', 'mine', 'theirs'), 'mine\ntheirs');
  assert.equal(mergeText('a cat b', 'a b', 'a dog b'), 'a dog b');   // a deletion here loses to an edit there
});

test('text: an emoji is never cut in half', () => {
  assert.equal(mergeText('\u{1F600}', '\u{1F601}', '\u{1F602}'), '\u{1F601}\n\u{1F602}');
});

test('the cursor stays by the same text', () => {
  const at = (a, b, pos) => movePos(textEdit(a, b), pos);
  assert.equal(at('hello', 'hello\nmore', 5), 5);
  assert.equal(at('hello', 'say hello', 2), 6);
  assert.equal(at('hello', 'hello', 3), 3);
  assert.ok(at('hello world', 'hello', 9) <= 5);
});

const w = (id, x, extra = {}) => ({ id, type: 'notes', x, y: 0, w: 2, h: 2, settings: {}, ...extra });
const layout = (...widgets) => ({ cols: 12, rows: 12, widgets });
const place = l => l.widgets.map(c => `${c.id}${c.x}`).join(' ');

test('layout: a move here and a setting there both hold', () => {
  const out = mergeLayout(layout(w('a', 0)), layout(w('a', 4)), layout(w('a', 0, { settings: { s: 1 } })));
  assert.deepEqual(out.widgets, [w('a', 4, { settings: { s: 1 } })]);
});

test('layout: moves that don’t collide both hold; ones that do keep this tab’s arrangement', () => {
  const b = layout(w('a', 0), w('b', 2));
  assert.equal(place(mergeLayout(b, layout(w('a', 6), w('b', 2)), layout(w('a', 0), w('b', 9)))), 'a6 b9');
  assert.equal(place(mergeLayout(b, layout(w('a', 6), w('b', 2)), layout(w('a', 0), w('b', 6)))), 'a6 b2');
});

test('layout: stacking there and moving here never shows a widget twice', () => {
  const stack = { id: 's', type: 'stack', x: 0, y: 0, w: 2, h: 2, front: 'a', items: [{ id: 'a', type: 'notes', settings: {} }, { id: 'b', type: 'notes', settings: {} }] };
  const out = mergeLayout(layout(w('a', 0), w('b', 2)), layout(w('a', 6), w('b', 2)), layout(stack));
  const all = out.widgets.flatMap(c => c.items ?? [c]).map(c => c.id);
  assert.equal(new Set(all).size, all.length);
  assert.deepEqual([...all].sort(), ['a', 'b']);
});

test('layout: a widget kept by this tab’s arrangement keeps its settings though the other removed it', () => {
  const a = (x, extra) => w('a', x, { settings: { s: 1 }, ...extra });
  const out = mergeLayout(layout(a(0), w('b', 2)), layout(a(6), w('b', 2)), layout(w('b', 6)));
  assert.deepEqual(out.widgets.find(c => c.id === 'a').settings, { s: 1 });
});

test('merging changes none of its inputs', () => {
  const [b, m, t] = [{ tasks: list('a') }, { tasks: list('a', 'm') }, { tasks: list('t') }];
  const before = JSON.stringify([b, m, t]);
  mergeState(b, m, t).tasks[0].text = 'changed';
  assert.equal(JSON.stringify([b, m, t]), before);
});
