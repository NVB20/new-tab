// What Jump's quick-adds do to the page's state, and how to take each back. Pure but for the store
// it's given (unit-tested in Node).

import { addTask, deleteTask, dueLabel } from './tasks.js';
import { newTimer, newStopwatch, startTimer, clockText, MAX_COUNTDOWNS } from './countdown.js';
import { activeLayout, copiesOf } from './layout.js';

const LEVELS = { high: 'High', medium: 'Medium', low: 'Low' };
const REPEATS = { daily: 'every day', weekdays: 'on weekdays', weekly: 'every week', monthly: 'every month', yearly: 'every year' };
const WIDGETS = {
  task: ['tasks', 'Tasks'], note: ['notes', 'Notes'], timer: ['countdown', 'Timers'], stopwatch: ['countdown', 'Timers'],
};
const isCountdown = item => item.kind === 'timer' || item.kind === 'stopwatch';

// Why a quick-add can't be done now, or ''.
export const quickProblem = (state, item) =>
  (isCountdown(item) && state.countdowns.length >= MAX_COUNTDOWNS ? `${MAX_COUNTDOWNS} timers already. Remove one first` : '');

const extras = (item, now) => [
  item.due && dueLabel(item.due, now).text, item.priority && LEVELS[item.priority], item.repeat && REPEATS[item.repeat],
].filter(Boolean);

// The row's text: what Enter will do.
export function quickTitle(item, now) {
  switch (item.kind) {
    case 'task': return [`Add task: ${item.text}`, ...extras(item, now)].join(' · ');
    case 'note': return `Add to notes: ${item.text}`;
    case 'timer': return `Start timer: ${item.name ? `${item.name} · ` : ''}${clockText(item.duration)}`;
    default: return item.name ? `Start stopwatch: ${item.name}` : 'Start stopwatch';
  }
}

// Does a quick-add. → { message, undo }: undo() takes it back and returns what to say.
export function runQuick(store, item, now) {
  const done = isCountdown(item) ? addCountdown(store, item, now) : item.kind === 'task' ? addOneTask(store, item, now) : addNote(store, item);
  const [type, name] = WIDGETS[item.kind];
  const onPage = copiesOf(activeLayout(store.get())).some(c => c.type === type);
  return { ...done, message: onPage ? done.message : `${done.message}. The ${name} widget isn’t on this page` };
}

function addOneTask(store, item, now) {
  let id;
  store.update(s => { ({ id } = addTask(s, item.text, now, item)); }, ['tasks']);
  return {
    message: ['Task added', ...extras(item, now)].join(' · '),
    undo() {
      store.update(s => deleteTask(s, id, Date.now()), ['tasks', 'taskHistory']);
      return 'Task removed';
    },
  };
}

function addNote(store, item) {
  const before = store.get().notes;
  const after = before && !before.endsWith('\n') ? `${before}\n${item.text}` : before + item.text;
  store.update(s => { s.notes = after; }, ['notes']);
  return {
    message: 'Added to notes',
    undo() {
      if (store.get().notes !== after) return 'Notes have changed since';
      store.update(s => { s.notes = before; }, ['notes']);
      return 'Note removed';
    },
  };
}

function addCountdown(store, item, now) {
  const added = startTimer(item.kind === 'timer' ? newTimer(item) : newStopwatch(item), now);
  store.update(s => { s.countdowns = [...s.countdowns, added]; }, ['countdowns']);
  const what = item.kind === 'timer' ? 'Timer' : 'Stopwatch';
  return {
    message: item.kind === 'timer' ? `Timer started · ${clockText(item.duration)}` : 'Stopwatch started',
    undo() {
      store.update(s => { s.countdowns = s.countdowns.filter(c => c.id !== added.id); }, ['countdowns']);
      return `${what} removed`;
    },
  };
}
