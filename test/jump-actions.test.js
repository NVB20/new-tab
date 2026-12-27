import { test } from 'node:test';
import assert from 'node:assert/strict';
import { quickProblem, quickTitle, runQuick } from '../js/jump-actions.js';
import { parseJump } from '../js/jump-parse.js';
import { defaultState } from '../js/store.js';
import { MAX_COUNTDOWNS } from '../js/countdown.js';

const NOW = new Date(2026, 11, 27, 12).getTime();
const parse = text => parseJump(text, NOW);
function fakeStore() {
  const state = defaultState();
  return { get: () => state, update: fn => fn(state) };
}

test('the row says what Enter will do', () => {
  assert.equal(quickTitle(parse('task call the bank tomorrow !high'), NOW), 'Add task: call the bank · Tomorrow · High');
  assert.equal(quickTitle(parse('task water plants daily'), NOW), 'Add task: water plants · every day');
  assert.equal(quickTitle(parse('note gate code'), NOW), 'Add to notes: gate code');
  assert.equal(quickTitle(parse('timer 25m tea'), NOW), 'Start timer: tea · 25:00');
  assert.equal(quickTitle({ kind: 'stopwatch', name: '' }, NOW), 'Start stopwatch');
});

test('a task is added and taken back', () => {
  const store = fakeStore();
  const { message, undo } = runQuick(store, parse('task call the bank tomorrow'), NOW);
  assert.equal(message, 'Task added · Tomorrow');
  assert.equal(store.get().tasks[0].text, 'call the bank');
  assert.equal(undo(), 'Task removed');
  assert.deepEqual([store.get().tasks, store.get().taskHistory], [[], []]);
});

test('a note is a new last line, and undo leaves notes edited since alone', () => {
  const store = fakeStore();
  runQuick(store, parse('note one'), NOW);
  const { undo } = runQuick(store, parse('note two'), NOW);
  assert.equal(store.get().notes, 'one\ntwo');
  store.get().notes += '!';
  assert.equal(undo(), 'Notes have changed since');
  assert.equal(store.get().notes, 'one\ntwo!');
  store.get().notes = 'one\ntwo';
  assert.equal(undo(), 'Note removed');
  assert.equal(store.get().notes, 'one');
});

test('timers and stopwatches start running, and undo removes only the one added', () => {
  const store = fakeStore();
  runQuick(store, parse('stopwatch run'), NOW);
  const { undo } = runQuick(store, parse('timer 25m tea'), NOW);
  const [watch, timer] = store.get().countdowns;
  assert.deepEqual([watch.name, watch.startedAt], ['run', NOW]);
  assert.deepEqual([timer.name, timer.endsAt], ['tea', NOW + 25 * 60e3]);
  undo();
  assert.deepEqual(store.get().countdowns, [watch]);
});

test('a full Timers list takes no more, but tasks still go in', () => {
  const state = { ...defaultState(), countdowns: Array(MAX_COUNTDOWNS).fill({}) };
  assert.equal(quickProblem(state, parse('timer 5')), '50 timers already. Remove one first');
  assert.equal(quickProblem(state, parse('task x')), '');
});

test('the message says when the widget isn’t on the page shown', () => {
  const store = fakeStore();
  store.get().prefs.layout.widgets = [];
  assert.equal(runQuick(store, parse('task x'), NOW).message, 'Task added. The Tasks widget isn’t on this page');
});
