# Smarter Jump Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ctrl+K also adds tasks, notes and timers, answers sums and conversions, and runs the page's commands.

**Architecture:** A pure parser (`js/jump-parse.js`) turns the text into an action; `js/jump-actions.js` applies quick-adds to the store and undoes them; `js/rates.js` gets exchange rates, reusing Markets' backup loader. `js/jump.js` draws the rows, runs them and shows the message.

**Tech Stack:** Plain ES modules, no build step, no dependencies, `node --test`.

Spec: `docs/superpowers/specs/2026-12-27-smarter-jump-design.md`.

The code below was run in a scratch copy of main at 2b20e7b: all 504 tests passed, and the browser check in Task 5 ran with no page errors.

## Global Constraints

- No new permissions or hosts in `manifest.json`.
- No `eval` or `new Function` (the extension's content security policy).
- `jump-parse.js`, `jump-actions.js` and `rates.js` stay out of `main.js`'s static imports; `test/modulepreload.test.js` passes unchanged.
- Exchange-rate requests carry the currency pair only, never the amount.
- What's typed is English only; interface text uses curly apostrophes (’).
- Work in a worktree branched from local `main` (`.claude/worktrees/smarter-jump`): other sessions edit main at the same time.
- Commits end with `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`.

## Files

| File | Change |
|---|---|
| `js/jump-parse.js` | new: `parseJump`, `matchCommands`, number and money text |
| `js/jump-actions.js` | new: quick-adds on the store, with undo |
| `js/rates.js` | new: `loadRate` |
| `js/markets-widget.js` | `loadFx` moves to the module and is exported |
| `js/jump.js` | new rows, commands, message |
| `js/main.js` | passes `ctx` to Jump |
| `css/newtab.css` | examples line and message |
| `js/onboarding.js`, `README.md` | text |
| `test/jump-parse.test.js`, `test/jump-actions.test.js`, `test/rates.test.js` | new |

Tasks 1 and 3 are independent; 2 needs 1; 4 needs 1–3; 5 needs 4.

---

### Task 1: The parser

**Files:**
- Create: `js/jump-parse.js`
- Test: `test/jump-parse.test.js`

**Interfaces:**
- Consumes: `parseTask(text, now)` (`task-parse.js`), `MAX_DURATION` (`countdown.js`).
- Produces: `parseJump(text, now, currencies?)` → `null` or `{ kind: 'task', text, priority, due, repeat }`, `{ kind: 'note', text }`, `{ kind: 'timer', duration, name }` (ms), `{ kind: 'stopwatch', name }`, `{ kind: 'answer', value, unit }`, `{ kind: 'currency', amount, from, to }`; `answerText(answer)`, `moneyText(n, currency)`, `roundMoney(n)`; `matchCommands(query, [{ title, also? }])` → at most five of them.

- [ ] **Step 1: Write the failing test** in `test/jump-parse.test.js`

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseJump, answerText, moneyText, roundMoney, matchCommands } from '../js/jump-parse.js';
import { MAX_DURATION } from '../js/countdown.js';

const NOW = new Date(2026, 11, 27, 12).getTime();   // a Sunday
const parse = text => parseJump(text, NOW);
const value = text => parse(text)?.value ?? null;
const MIN = 60e3;

test('task takes the add bar’s shorthand', () => {
  assert.deepEqual(parse('task call the bank tomorrow !high'),
    { kind: 'task', text: 'call the bank', priority: 'high', due: '2026-12-28', repeat: null });
  assert.equal(parse('TASK Call Mom').text, 'Call Mom');
});

test('a quick-add needs its word, a space and some text', () => {
  for (const text of ['task', 'task ', 'taskade', 'note', 'notes app', 'timer', 'stopwatch', 'timers 5']) assert.equal(parse(text), null, text);
});

test('note and stopwatch keep the text as typed', () => {
  assert.deepEqual(parse('note Gate code 4417'), { kind: 'note', text: 'Gate code 4417' });
  assert.deepEqual(parse('stopwatch run'), { kind: 'stopwatch', name: 'run' });
});

test('timer reads a duration, then a name', () => {
  const cases = {
    'timer 25m tea': [25 * MIN, 'tea'], 'timer 25': [25 * MIN, ''], 'timer 25 green tea': [25 * MIN, 'green tea'],
    'timer 1h30m': [90 * MIN, ''], 'timer 1h 30m pasta': [90 * MIN, 'pasta'], 'timer 90 sec': [1.5 * MIN, ''],
    'timer 2 hours': [120 * MIN, ''], 'timer 1.5h': [90 * MIN, ''], 'timer 99h 59m 59s': [MAX_DURATION, ''],
  };
  for (const [text, [duration, name]] of Object.entries(cases)) assert.deepEqual(parse(text), { kind: 'timer', duration, name }, text);
});

test('timer without a duration it can be sure of is nothing', () => {
  for (const text of ['timer tea', 'timer 1:30', 'timer 1h30', 'timer 0', 'timer 0m tea', 'timer 100h', 'timer 25mtea']) assert.equal(parse(text), null, text);
});

test('sums', () => {
  const cases = {
    '(12+7)*3': 57, '2+3*4': 14, '2^3^2': 512, '-2^2': -4, '2^-1': 0.5, '10 - 2 - 3': 5, '12 ÷ 4 × 2': 6,
    '1,250 * 2': 2500, '.5 + .25': 0.75, '0.1 + 0.2': 0.3, '7/2': 3.5, '0 * -1': 0,
  };
  for (const [text, expected] of Object.entries(cases)) assert.equal(value(text), expected, text);
  assert.ok(Object.is(value('0 * -1'), 0));
});

test('percentages', () => {
  const cases = { '18% of 450': 81, '450 + 18%': 531, '450 - 18%': 369, '450 * 18%': 81, '50 + 18% of 100': 68, '10% + 5': 5.1 };
  for (const [text, expected] of Object.entries(cases)) assert.equal(value(text), expected, text);
});

test('what isn’t a sum', () => {
  for (const text of [
    '', '42', '-5', '(5)', '18%', '1,250', '2026-10-18', '18/10/2026', '050-1234567', '12 +', '(1+2', '1/0', '0/0',
    '3 of 4', '1,25 + 1', '2 3', 'c++', '1.2.3.4', 'half-life 2', `${'1+'.repeat(100)}1`,
  ]) assert.equal(parse(text), null, text);
});

test('units', () => {
  const cases = {
    '5 miles in km': '8.04672 km', '70f in c': '21.11111111 °C', '0 celsius to f': '32 °F', '300 k in c': '26.85 °C',
    '10 in in cm': '25.4 cm', '10in to cm': '25.4 cm', '1 cup in ml': '236.5882365 ml', '100 km/h in mph': '62.13711922 mph',
    '2 gb in mb': '2,000 MB', '3 pounds in kg': '1.36077711 kg', '8 fl oz in ml': '236.5882365 ml', '-40 °C in °F': '-40 °F',
  };
  for (const [text, expected] of Object.entries(cases)) assert.equal(answerText(parse(text) ?? { value: NaN }), expected, text);
  for (const text of ['5 km in kg', '5 km in km', '5 km', '10 in cm', '5 parsecs in km']) assert.equal(parse(text), null, text);
});

test('currencies', () => {
  const usdIls = { kind: 'currency', amount: 120, from: 'USD', to: 'ILS' };
  for (const text of ['120 usd in ils', '$120 in ils', '120$ to ₪', '120 USD to ILS']) assert.deepEqual(parse(text), usdIls, text);
  assert.equal(parse('1,250.50 eur in usd').amount, 1250.5);
  assert.deepEqual(parse('5 usd in cup'), { kind: 'currency', amount: 5, from: 'USD', to: 'CUP' });
  for (const text of ['120 usd in usd', '120 usd in xyz', '120 usd', '120 dollars in ils']) assert.equal(parse(text), null, text);
});

test('money is shown with its symbol and two decimals, and copied plain', () => {
  assert.equal(moneyText(438.6, 'ILS'), '₪438.60');
  assert.equal(moneyText(1234.567, 'USD'), '$1,234.57');
  assert.equal(roundMoney(438.604), 438.6);
});

test('commands match on the beginnings of words', () => {
  const list = [
    { title: 'Dark theme' }, { title: 'Preferences: Backup', also: 'settings' }, { title: 'Go to Work' }, { title: 'Go to עבודה' },
  ];
  const titles = q => matchCommands(q, list).map(c => c.title);
  assert.deepEqual(titles('dark'), ['Dark theme']);
  assert.deepEqual(titles('theme dark'), ['Dark theme']);
  assert.deepEqual(titles('pref back'), ['Preferences: Backup']);
  assert.deepEqual(titles('settings'), ['Preferences: Backup']);
  assert.deepEqual(titles('go wor'), ['Go to Work']);
  assert.deepEqual(titles('עבו'), ['Go to עבודה']);
  for (const q of ['', 'd', 'ark', 'dark mode', '!!']) assert.deepEqual(titles(q), [], q);
  assert.equal(matchCommands('go', Array.from({ length: 9 }, (_, i) => ({ title: `Go to ${i}` }))).length, 5);
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `node --test test/jump-parse.test.js`
Expected: FAIL, `ERR_MODULE_NOT_FOUND` for `js/jump-parse.js`.

- [ ] **Step 3: Write `js/jump-parse.js`**

```js
// What Jump makes of the text typed in it, besides searching: a quick-add (task, note, timer,
// stopwatch), a sum, a conversion of units or currencies, or one of the page's commands. English
// only. Pure (unit-tested in Node).

import { parseTask } from './task-parse.js';
import { MAX_DURATION } from './countdown.js';

const MAX_TEXT = 300;    // as the Tasks add bar
const MAX_MATHS = 200;   // longer text is never read as a sum, so brackets can't nest deep
const MAX_COMMANDS = 5;

export function parseJump(input, now, currencies = knownCurrencies()) {
  const text = input.trim();
  return quickAdd(text, now) ?? conversion(text, currencies) ?? sum(text);
}

// ---- quick-add ----

function quickAdd(text, now) {
  const m = /^(task|note|timer|stopwatch)\s+(\S.*)$/is.exec(text);
  if (!m) return null;
  const rest = m[2];
  switch (m[1].toLowerCase()) {
    case 'task': return { kind: 'task', ...parseTask(rest.slice(0, MAX_TEXT), now) };
    case 'note': return { kind: 'note', text: rest };
    case 'stopwatch': return { kind: 'stopwatch', name: rest };
    default: return timer(rest);
  }
}

const NUM = String.raw`(\d+(?:\.\d+)?)\s*`;
const DURATION = new RegExp(
  `^(?:${NUM}(?:hours?|hrs?|h)(?![a-z])\\s*)?(?:${NUM}(?:minutes?|mins?|m)(?![a-z])\\s*)?(?:${NUM}(?:seconds?|secs?|s)(?![a-z])\\s*)?`, 'i');

// The duration first ('1h 30m', or a bare number of minutes), then the name. '1h30' and '1:30'
// aren't read: what follows a duration has to be apart from it.
function timer(text) {
  let m = DURATION.exec(text);
  let seconds = Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0);
  if (!m[0]) {
    m = /^(\d+(?:\.\d+)?)(?:\s+|$)/.exec(text);
    if (!m) return null;
    seconds = Number(m[1]) * 60;
  }
  const name = text.slice(m[0].length);
  if (name && !/\s$/.test(m[0])) return null;
  const duration = Math.round(seconds * 1000);
  return duration >= 1000 && duration <= MAX_DURATION ? { kind: 'timer', duration, name } : null;
}

// ---- units and currencies ----

// kind: { unit: [how many of the kind's base unit, how it's shown, other names…] }
const UNITS = {
  length: {
    mm: [0.001, 'mm', 'millimetre', 'millimeter'], cm: [0.01, 'cm', 'centimetre', 'centimeter'],
    m: [1, 'm', 'metre', 'meter'], km: [1000, 'km', 'kilometre', 'kilometer'],
    in: [0.0254, 'in', 'inch', 'inches'], ft: [0.3048, 'ft', 'foot', 'feet'],
    yd: [0.9144, 'yd', 'yard'], mi: [1609.344, 'mi', 'mile'],
  },
  weight: {
    g: [1, 'g', 'gram'], kg: [1000, 'kg', 'kilo', 'kilogram'], oz: [28.349523125, 'oz', 'ounce'],
    lb: [453.59237, 'lb', 'pound'], st: [6350.29318, 'st', 'stone'],
  },
  temperature: { c: [1, '°C', 'celsius'], f: [1, '°F', 'fahrenheit'], k: [1, 'K', 'kelvin'] },
  volume: {
    ml: [1, 'ml', 'millilitre', 'milliliter'], l: [1000, 'l', 'litre', 'liter'], tsp: [4.92892159375, 'tsp', 'teaspoon'],
    tbsp: [14.78676478125, 'tbsp', 'tablespoon'], cup: [236.5882365, 'cups'],
    floz: [29.5735295625, 'fl oz'], gal: [3785.411784, 'gal', 'gallon'],
  },
  speed: { 'km/h': [1, 'km/h', 'kmh', 'kph'], mph: [1.609344, 'mph'], kn: [1.852, 'kn', 'knot'] },
  data: { kb: [1e3, 'KB', 'kilobyte'], mb: [1e6, 'MB', 'megabyte'], gb: [1e9, 'GB', 'gigabyte'], tb: [1e12, 'TB', 'terabyte'] },
};
// Every name of a unit, its plural too → { kind, id, size, label }.
const UNIT_NAMES = new Map(Object.entries(UNITS).flatMap(([kind, units]) =>
  Object.entries(units).flatMap(([id, [size, label, ...names]]) =>
    [id, ...names].flatMap(name => [name, `${name}s`]).map(name => [name, { kind, id, size, label }]))));

const SYMBOLS = { $: 'USD', '€': 'EUR', '£': 'GBP', '₪': 'ILS' };
const AMOUNT = String.raw`(-?(?:(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?|\.\d+))`;
const CONVERT = new RegExp(String.raw`^${AMOUNT}\s*([^\s\d.,]+)\s+(?:in|to)\s+(\S+)$`, 'i');
const CONVERT_SYMBOL = new RegExp(String.raw`^([$€£₪])\s*${AMOUNT}\s+(?:in|to)\s+(\S+)$`, 'i');

let known = null;
function knownCurrencies() {
  return (known ??= new Set(Intl.supportedValuesOf('currency')));
}

function conversion(text, currencies) {
  const t = text.replace(/\bfl\.?\s+oz\b/gi, 'floz');
  const s = CONVERT_SYMBOL.exec(t);
  const m = s ? [t, s[2], s[1], s[3]] : CONVERT.exec(t);
  if (!m) return null;
  const amount = Number(m[1].replaceAll(',', ''));

  // Units before currencies: 'cup' is also the Cuban peso.
  const [a, b] = [m[2], m[3]].map(name => UNIT_NAMES.get(name.toLowerCase().replace(/^°/, '')));
  if (a && b) return a.kind === b.kind && a.id !== b.id ? answer(convert(amount, a, b), b.label) : null;

  const [from, to] = [m[2], m[3]].map(name => SYMBOLS[name] ?? name.toUpperCase());
  if (from === to || !currencies.has(from) || !currencies.has(to)) return null;
  return { kind: 'currency', amount, from, to };
}

function convert(n, a, b) {
  if (a.kind !== 'temperature') return n * a.size / b.size;
  const celsius = a.id === 'f' ? (n - 32) * 5 / 9 : a.id === 'k' ? n - 273.15 : n;
  return b.id === 'f' ? celsius * 9 / 5 + 32 : b.id === 'k' ? celsius + 273.15 : celsius;
}

// ---- maths ----

const DATE = /^\d{1,4}([-/.])\d{1,2}\1\d{1,4}$/;
const LEADING_ZERO = /(?:^|[^\d.,])0\d/;   // a phone number, say
const TOKEN = /\s*(?:((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?|\.\d+)|(of)\b|([-+*/^()%×÷−]))/iy;
const SAME = { '×': '*', '÷': '/', '−': '-' };

function tokens(text) {
  const out = [];
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < text.length) {
    const m = TOKEN.exec(text);
    if (!m) return null;
    out.push(m[1] ? Number(m[1].replaceAll(',', '')) : m[2] ? 'of' : SAME[m[3]] ?? m[3]);
  }
  return out;
}

// Each level returns { v, pct }: pct marks a percentage standing alone, which + and - take of
// what's before them (450 + 18% is 531).
function sum(text) {
  if (!text || text.length > MAX_MATHS || DATE.test(text) || LEADING_ZERO.test(text)) return null;
  const list = tokens(text);
  if (!list) return null;
  let at = 0;
  let operations = 0;
  const take = (...ops) => (ops.includes(list[at]) ? list[at++] : null);
  const fail = () => { throw new SyntaxError('Not a sum'); };

  function added() {
    let left = multiplied();
    for (let op; (op = take('+', '-'));) {
      operations++;
      const right = multiplied();
      const by = right.pct ? left.v * right.v : right.v;
      left = { v: op === '+' ? left.v + by : left.v - by };
    }
    return left;
  }
  function multiplied() {
    let left = signed();
    for (let op; (op = take('*', '/', 'of'));) {
      if (op === 'of' && !left.pct) fail();
      operations++;
      const right = signed();
      left = { v: op === '/' ? left.v / right.v : left.v * right.v };
    }
    return left;
  }
  function signed() {
    if (!take('-')) return power();
    const { v, pct } = signed();
    return { v: -v, pct };
  }
  function power() {
    const base = percent();
    if (!take('^')) return base;
    operations++;
    return { v: base.v ** signed().v };
  }
  function percent() {
    const n = single();
    return take('%') ? { v: n / 100, pct: true } : { v: n };
  }
  function single() {
    if (typeof list[at] === 'number') return list[at++];
    if (!take('(')) fail();
    const { v } = added();
    if (!take(')')) fail();
    return v;
  }

  try {
    const { v } = added();
    return at === list.length && operations ? answer(v) : null;
  } catch (error) {
    if (error instanceof SyntaxError) return null;
    throw error;
  }
}

// ---- answers ----

// Ten significant digits, which also hides floating-point noise; + 0 turns -0 into 0.
function answer(v, unit = '') {
  return Number.isFinite(v) ? { kind: 'answer', value: Number(v.toPrecision(10)) + 0, unit } : null;
}

const NUMBER = new Intl.NumberFormat('en-US', { maximumSignificantDigits: 10 });
export const answerText = ({ value, unit }) => NUMBER.format(value) + (unit ? ` ${unit}` : '');

export const roundMoney = n => Number(n.toFixed(2));
export const moneyText = (n, currency) => new Intl.NumberFormat('en-US', {
  style: 'currency', currency, currencyDisplay: 'narrowSymbol', minimumFractionDigits: 2, maximumFractionDigits: 2,
}).format(n);

// ---- page commands ----

const words = text => text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);

// The commands ({ title, also }) where every word typed begins a word of the title or of also.
export function matchCommands(query, commands) {
  const typed = words(query);
  if (typed.join('').length < 2) return [];
  return commands.filter(c => {
    const own = words(`${c.title} ${c.also ?? ''}`);
    return typed.every(t => own.some(w => w.startsWith(t)));
  }).slice(0, MAX_COMMANDS);
}
```

- [ ] **Step 4: Run it to see it pass**

Run: `node --test test/jump-parse.test.js`
Expected: 12 pass, 0 fail.

- [ ] **Step 5: Commit**

```bash
git add js/jump-parse.js test/jump-parse.test.js
git commit -m "feat: Jump: read quick-adds, sums, conversions and commands from what is typed" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```

### Task 2: Quick-adds and undo

**Files:**
- Create: `js/jump-actions.js`
- Test: `test/jump-actions.test.js`

**Interfaces:**
- Consumes: Task 1's `task`, `note`, `timer` and `stopwatch` items; the store's `get()` and `update(fn, keys)`.
- Produces: `quickProblem(state, item)` → a reason or `''`; `quickTitle(item, now)` → the row's text; `runQuick(store, item, now)` → `{ message, undo }`, where `undo()` returns the text to show.

- [ ] **Step 1: Write the failing test** in `test/jump-actions.test.js`

```js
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
```

- [ ] **Step 2: Run it to see it fail**

Run: `node --test test/jump-actions.test.js`
Expected: FAIL, `ERR_MODULE_NOT_FOUND` for `js/jump-actions.js`.

- [ ] **Step 3: Write `js/jump-actions.js`**

```js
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
```

- [ ] **Step 4: Run it to see it pass**

Run: `node --test test/jump-actions.test.js`
Expected: 6 pass, 0 fail.

- [ ] **Step 5: Commit**

```bash
git add js/jump-actions.js test/jump-actions.test.js
git commit -m "feat: Jump: add tasks, notes, timers and stopwatches, with undo" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```

### Task 3: Exchange rates

**Files:**
- Modify: `js/markets-widget.js` (`fxKey`, `currencyApi`, `loadFx`)
- Create: `js/rates.js`
- Test: `test/rates.test.js`

**Interfaces:**
- Consumes: `feed`, `fetchJson`, `peek` (`net.js`); `parseYahooSpark`, `parseFxPair`, `fxCurrencies`, `pairSymbol` (`feeds.js`).
- Produces: `loadFx(currencies)` → `{ table, via }` from `markets-widget.js`; `loadRate(from, to)` → `{ rate, via, at, date, error }` and `RATE_TTL` from `rates.js`.

- [ ] **Step 1: Write the failing test** in `test/rates.test.js`

```js
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';

// net.js uses the browser's localStorage; a Map-backed stand-in is enough here.
const memory = new Map();
globalThis.localStorage = {
  getItem: k => (memory.has(k) ? memory.get(k) : null),
  setItem: (k, v) => memory.set(k, String(v)),
  removeItem: k => memory.delete(k),
  get length() { return memory.size; },
  key: i => [...memory.keys()][i] ?? null,
};
// ui.js, which markets-widget.js imports, listens on the window as it loads.
globalThis.addEventListener ??= () => {};
const { loadRate, RATE_TTL } = await import('../js/rates.js');

const realFetch = globalThis.fetch;
const realNow = Date.now;
let asked = [];
// answers: part of an address → the JSON it gives; any other address can't be reached.
function serve(answers) {
  globalThis.fetch = async url => {
    asked.push(String(url));
    const hit = Object.entries(answers).find(([part]) => String(url).includes(part));
    if (!hit) throw new TypeError('Failed to fetch');
    return new Response(JSON.stringify(hit[1]), { headers: { 'content-type': 'application/json' } });
  };
}
const yahoo = price => ({ spark: { result: [{ symbol: 'USDILS=X', response: [{ meta: { regularMarketPrice: price } }] }] } });
const daily = { base: 'EUR', rates: { '2026-12-24': { USD: 1.25, ILS: 4.5 } } };

beforeEach(() => { memory.clear(); asked = []; });
afterEach(() => { globalThis.fetch = realFetch; Date.now = realNow; });

test('the live rate comes from Yahoo Finance, once a minute', async () => {
  serve({ 'yahoo.com': yahoo(3.655) });
  const r = await loadRate('USD', 'ILS');
  assert.deepEqual([r.rate, r.via, r.date, r.error], [3.655, 'Yahoo Finance', null, undefined]);
  assert.ok(r.at > 0);
  await loadRate('USD', 'ILS');
  assert.equal(asked.length, 1);
  assert.ok(asked[0].includes('symbols=USDILS%3DX'));
});

test('while Yahoo Finance is down the daily rate answers, with its day', async () => {
  serve({ 'frankfurter.dev': daily });
  const r = await loadRate('USD', 'ILS');
  assert.deepEqual([r.rate, r.via, r.date], [3.6, 'Frankfurter', '2026-12-24']);
});

test('with nothing answering, the last saved rate stays, with its own time and the error', async () => {
  serve({ 'yahoo.com': yahoo(3.655) });
  const first = await loadRate('USD', 'ILS');
  serve({});
  const later = realNow() + RATE_TTL + 1000;
  Date.now = () => later;
  const r = await loadRate('USD', 'ILS');
  assert.equal(r.rate, 3.655);
  assert.equal(r.at, first.at);
  assert.ok(r.error);
});

test('with nothing answering and nothing saved there is no rate', async () => {
  serve({});
  const r = await loadRate('USD', 'ILS');
  assert.equal(r.rate, null);
  assert.ok(r.error);
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `node --test test/rates.test.js`
Expected: FAIL, `ERR_MODULE_NOT_FOUND` for `js/rates.js`.

- [ ] **Step 3: Move the daily-rates loader out of `mountMarkets`**

In `js/markets-widget.js`, delete `fxKey` (with its two-line comment), `currencyApi` and `loadFx` (with their comments) from inside `mountMarkets`, and put this right above `export function mountMarkets`. Only the indentation and the `export` differ:

```js
// While Yahoo Finance is down, all pairs come from one request: the ECB's EUR rates for every
// currency they use.
const fxKey = currencies => `fx:EUR:${currencies.join(',')}`;

// Market rates for a day and the day before, from one host of currency-api.
async function currencyApi(url, currencies) {
  const latest = await fetchJson(url('latest'));
  const before = Date.parse(latest?.date) - 86400e3;
  const previous = Number.isFinite(before) ? await fetchJson(url(isoDay(before))).catch(() => null) : null;
  return parseCurrencyApi([previous, latest], currencies);
}

// Frankfurter's copy of the ECB's rates, else the ECB's own, else currency-api's market rates.
export async function loadFx(currencies) {
  if (!currencies.length) return { table: null };
  const from = isoDay(Date.now() - 12 * 86400e3);
  const result = await feed(fxKey(currencies), FX_TTL, [
    {
      name: 'Frankfurter',
      load: async () => {
        const json = await fetchJson(`${FRANKFURTER}/${from}..?from=EUR&to=${currencies.join(',')}`);
        return json?.rates ? { base: json.base, rates: json.rates } : null;
      },
    },
    {
      name: 'ECB',
      load: async () => parseEcbRates(await fetchText(`${ECB}/D.${currencies.join('+')}.EUR.SP00.A?startPeriod=${from}&detail=dataonly&format=csvdata`)),
    },
    ...CURRENCY_API.map(([name, url]) => ({ name, load: () => currencyApi(url, currencies) })),
  ]);
  return { table: result.data, via: result.via };
}

```

Check with `git diff -w js/markets-widget.js`: the same lines go and come back, and nothing else changes.

- [ ] **Step 4: Write `js/rates.js`**

```js
// The exchange rate Jump converts with: the pair's live quote from Yahoo Finance, else the daily
// rates Markets falls back on. Only the pair is ever sent, never the amount.

import { feed, fetchJson, peek } from './net.js';
import { parseYahooSpark, parseFxPair, fxCurrencies, pairSymbol } from './feeds.js';
import { loadFx } from './markets-widget.js';

export const RATE_TTL = 60e3;
const SPARK = 'https://query1.finance.yahoo.com/v7/finance/spark';

// → { rate, via, at, date, error }. rate is null when there's none, not even a saved one; at is
// when it was fetched; date is a daily rate's day, else null; error is set when this fetch failed.
export async function loadRate(from, to) {
  const pair = `${from}/${to}`;
  const key = `jump:rate:${pair}`;
  const { data, error } = await feed(key, RATE_TTL, [
    {
      name: 'Yahoo Finance',
      load: async () => {
        const symbol = pairSymbol(pair);
        const charts = parseYahooSpark(await fetchJson(`${SPARK}?symbols=${encodeURIComponent(symbol)}&range=1d&interval=5m`));
        const rate = charts[symbol]?.quote.price;
        return rate > 0 ? { rate, via: 'Yahoo Finance', date: null } : null;
      },
    },
    {
      name: 'Daily rates',
      load: async () => {
        const { table, via } = await loadFx(fxCurrencies([pair]));
        const found = table && parseFxPair(table, pair);
        return found ? { rate: found.rate, via, date: found.date } : null;
      },
    },
  ]);
  return { rate: data?.rate ?? null, via: data?.via ?? '', date: data?.date ?? null, at: peek(key)?.at ?? 0, error };
}
```

- [ ] **Step 5: Run every test**

Run: `npm test`
Expected: 0 fail, `rates.test.js`'s 4 among the passes.

- [ ] **Step 6: Commit**

```bash
git add js/markets-widget.js js/rates.js test/rates.test.js
git commit -m "feat: Jump: exchange rates from Yahoo Finance, with the daily rates Markets falls back on" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```

### Task 4: Jump's rows, commands and message

**Files:**
- Modify: `js/jump.js`, `js/main.js`, `css/newtab.css`

**Interfaces:**
- Consumes: everything Tasks 1–3 produce; `setTheme(prefs, theme)` (`store.js`); `formatRate`, `timeAgo` (`feeds.js`).
- Produces: `setupJump(store, { openPrefs(section), enterLayout(), toggleSidebar() })`, still returning `{ open }`. Rows may carry `ico`, `note`, `off`, and either `act()` → `{ message, undo? }` or `run()`.

This task is DOM code, which the Node tests don't reach; Task 5's browser check covers it.

- [ ] **Step 1: Edit `js/jump.js`**, in this order. Each piece to replace occurs once.

1. Replace

```js
// Jump launcher (Ctrl+K): fuzzy search over tiles, open tabs, bookmarks, history and recently closed tabs.
```

with

```js
// Jump launcher (Ctrl+K): fuzzy search over tiles, open tabs, bookmarks, history and recently
// closed tabs. It also adds tasks, notes and timers, answers sums and conversions, and runs the
// page's commands, all recognised from what's typed (jump-parse.js).
```

2. Replace

```js
import { openUrl, openTabs,
```

with

```js
import { parseJump, matchCommands, answerText, moneyText, roundMoney } from './jump-parse.js';
import { quickProblem, quickTitle, runQuick } from './jump-actions.js';
import { loadRate, RATE_TTL } from './rates.js';
import { formatRate, timeAgo } from './feeds.js';
import { setTheme } from './store.js';
import { openUrl, openTabs,
```

3. Replace

```js
const API_DELAY_MS = 120;
```

with

```js
const API_DELAY_MS = 120;
const RATE_DELAY_MS = 300;    // wait for typing to stop before asking for an exchange rate
const TOAST_MS = 6000;
const EXAMPLES = 'Try: task call mom tomorrow · timer 25m · 18% of 450 · 120 usd in ils · dark theme';
const QUICK_ICONS = { task: 'check-circle', note: 'note', timer: 'hourglass', stopwatch: 'stopwatch' };
const THEMES = [['dark', 'Dark'], ['light', 'Light'], ['blue', 'Blue'], ['github', 'GitHub'], ['auto', 'System']];
// Preferences' sections (prefs.js).
const SECTIONS = [
  ['page', 'Page'], ['search', 'Search bar'], ['tiles', 'Tiles'], ['layout', 'Layout'],
  ['github', 'GitHub'], ['backup', 'Backup'], ['setup', 'Setup'],
];
```

4. Replace

```js
export function setupJump(store) {
```

with

```js
// ctx: { openPrefs(section), enterLayout(), toggleSidebar() }
export function setupJump(store, ctx) {
```

5. Replace

```js
  async function activate(item, newTab) {
    if (!item) return;
    dialog.close();
```

with

```js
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
      `1 ${from} = ${formatRate(rate.rate)} ${to}`, rate.via, rate.date, age !== 'now' && `rate from ${age} ago`,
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

  function commands() {
    // First-run setup drives the page itself.
    if (document.body.classList.contains('ob-setup')) return [];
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
```

6. Replace

```js
item.search ? icon('search', 16) :
```

with

```js
item.ico ? icon(item.ico, 16) :
```

7. Replace

```js
      item.url && el('div', { class: 'jump-url', text: item.url })),
```

with

```js
      (item.url || item.note) && el('div', { class: 'jump-url', text: item.url || item.note })),
```

8. Replace

```js
  function render(sections) {
    items = sections
```

with

```js
  let below = [];   // the sections under the quick-add or answer, as last found

  function draw(sections = below) {
    below = sections;
    const text = input.value.trim();
    render([...topSection(text), ...sections]);
    if (!text) list.append(el('p', { class: 'jump-hint', text: EXAMPLES }));
  }

  function render(sections) {
    items = sections
```

9. Replace

```js
const key = `${item.kind}\n${item.url}\n${item.title}`;
```

with

```js
const key = `${item.kind}\n${item.url}\n${item.title}\n${item.note ?? ''}`;
```

10. Replace

```js
      render([
        { label: 'Tiles', items: tileItems.filter
```

with

```js
      draw([
        { label: 'Tiles', items: tileItems.filter
```

11. Replace

```js
    const quick = [
```

with

```js
    const quick = [   // what's known at once, above what Chrome is asked for
```

12. Replace

```js
items: rank(q, closedItems, LIMITS.closed) },
    ];
```

with

```js
items: rank(q, closedItems, LIMITS.closed) },
      { label: 'Page', items: matchCommands(q, commands()) },
    ];
```

13. Replace

```js
kind: 'Search', search: q }] };
```

with

```js
kind: 'Search', ico: 'search', search: q }] };
```

14. Replace

```js
    render([...quick, web]);
```

with

```js
    draw([...quick, web]);
```

15. Replace

```js
      render([quick[0], quick[1], { label: 'Bookmarks', items: bookmarkItems }, { label: 'History', items: historyItems }, quick[2], web]);
```

with

```js
      draw([...quick, { label: 'Bookmarks', items: bookmarkItems }, { label: 'History', items: historyItems }, web]);
```

16. Replace

```js
    } else if (e.key === 'Enter') {
      e.preventDefault();
```

with

```js
    } else if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault();
```

17. Replace

```js
    input.value = '';
    tileItems = null;
    rows.clear();
```

with

```js
    input.value = '';
    askRate('');
    tileItems = null;
    rows.clear();
    if (!toast.hidden) placeToast();
```

18. Replace

```js
      dialog.showModal();
```

with

```js
      dialog.showModal();
      if (!toast.hidden) placeToast();
```

- [ ] **Step 2: Pass Jump what its commands need**, in `js/main.js`. Replace

```js
m.setupJump(store)));
```

with

```js
m.setupJump(store, {
  openPrefs: id => ctx.openPrefs(id),
  enterLayout: () => layout().then(l => l.enter()),
  toggleSidebar: () => sidebar().then(s => s.toggle()),
})));
```

`ctx`, `layout` and `sidebar` are declared further down; the functions only read them when a command runs.

- [ ] **Step 3: Style the examples line and the message.** In `css/newtab.css`, put this after the `.jump-empty` rule:

```css
.jump-hint { margin: 0; padding: 10px 12px 6px; font-size: 12px; color: var(--muted); }
/* What Jump just did, with Undo: over the page, or along the bottom of Jump while it's open. */
.jump-toast {
  position: fixed;
  left: 50%;
  bottom: 28px;
  z-index: 48;
  display: flex;
  gap: 14px;
  max-width: calc(100vw - 32px);
  padding: 11px 18px;
  border: 1px solid var(--border);
  border-radius: 12px;
  background: var(--surface);
  color: var(--text);
  box-shadow: var(--shadow);
  transform: translateX(-50%);
}
.jump-toast[hidden] { display: none; }
.jump-dlg .jump-toast {
  position: static;
  max-width: none;
  border-width: 1px 0 0;
  border-radius: 0;
  box-shadow: none;
  transform: none;
}
```

- [ ] **Step 4: Run every test**

Run: `npm test`
Expected: 0 fail. `modulepreload.test.js` passing shows a new tab loads no more modules than before.

- [ ] **Step 5: Commit**

```bash
git add js/jump.js js/main.js css/newtab.css
git commit -m "feat: Jump: quick-add, answers and page commands in Ctrl+K" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```

### Task 5: Check it in the browser

**Files:** none in the repo. The script goes in the scratchpad.

- [ ] **Step 1: Save this as `check.mjs` in the scratchpad.** It loads the extension in Playwright's Chromium with a fresh profile. First check that port 9417 is free (`netstat -ano | grep 9417` prints nothing) and that the `chromium-1248` folder exists.

```js
// Drives the scratch copy in Playwright's Chromium over CDP.
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
const PORT = 9417, ext = resolve(process.argv[2]), shots = resolve(process.argv[3]);
const chrome = spawn(join(process.env.LOCALAPPDATA, 'ms-playwright/chromium-1248/chrome-win64/chrome.exe'), ['--headless=new', `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${mkdtempSync(join(tmpdir(), 'jump-'))}`, `--load-extension=${ext}`, `--disable-extensions-except=${ext}`, '--window-size=1400,900', 'about:blank'], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let n = 0; const waiting = new Map(); const errors = [];
try {
  let v; for (let i = 0; i < 50 && !v; i++) { await sleep(200); v = await fetch(`http://127.0.0.1:${PORT}/json/version`).then(r => r.json()).catch(() => null); }
  const ws = new WebSocket(v.webSocketDebuggerUrl); await new Promise(r => { ws.onopen = r; });
  ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id) waiting.get(d.id)?.(d); else if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description ?? d.params.exceptionDetails.text); };
  const send = (method, params = {}, sessionId) => new Promise(r => { waiting.set(++n, r); ws.send(JSON.stringify({ id: n, method, params, sessionId })); });
  const { result: { targetId } } = await send('Target.createTarget', { url: 'chrome://newtab/' });
  const { result: { sessionId: S } } = await send('Target.attachToTarget', { targetId, flatten: true });
  await send('Runtime.enable', {}, S); await send('Page.enable', {}, S); await sleep(1500);
  const ev = async e => { const r = await send('Runtime.evaluate', { expression: `(async()=>{${e}})()`, awaitPromise: true, returnByValue: true, userGesture: true }, S); return r.result.exceptionDetails ? 'EXC ' + r.result.exceptionDetails.exception?.description : r.result.result.value; };
  await ev(`const {defaultState}=await import('./js/store.js');const s=defaultState();s.onboarding.done=true;s.groups.push({id:'w',title:'Work'});s.tiles=[{id:'t',groupId:s.groups[0].id,title:'Taskade',url:'https://taskade.com/',icon:''}];await chrome.storage.local.set({state:s});localStorage.setItem('newtab:state',JSON.stringify(s));`);
  await send('Page.reload', {}, S); await sleep(3000);
  await send('Page.bringToFront', {}, S);
  const key = (k, code, vk, modifiers = 0) => send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: k, code, windowsVirtualKeyCode: vk, modifiers }, S).then(() => send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode: vk, modifiers }, S));
  const open = async () => { await key('k', 'KeyK', 75, 2); await sleep(300); };
  const type = async t => { await ev(`document.querySelector('.jump-input').select()`); await send('Input.insertText', { text: t }, S); await sleep(500); };
  const rows = () => ev(`return [...document.querySelectorAll('.jump-item')].map(r=>(r.classList.contains('selected')?'> ':'')+r.innerText.replaceAll('\\n',' | ')).slice(0,6)`);
  const toast = () => ev(`const t=document.querySelector('.jump-toast');return t&&!t.hidden?(t.parentElement.tagName+': '+t.innerText.replaceAll('\\n',' | ')):null`);
  const state = () => ev(`await new Promise(r=>setTimeout(r,400));const {state:s}=await chrome.storage.local.get('state');return {tasks:s.tasks.map(t=>t.text),notes:s.notes,timers:s.countdowns.map(c=>c.kind+' '+c.name),theme:s.prefs.theme,tab:s.groups.find(g=>g.id===s.activeGroupId).title}`);
  const shot = async name => writeFileSync(join(shots, name), Buffer.from((await send('Page.captureScreenshot', { format: 'png' }, S)).result.data, 'base64'));
  const log = (l, v) => console.log(l, JSON.stringify(v));
  const enter = async (mod = 0) => { await key('Enter', 'Enter', 13, mod); await sleep(300); };
  await open(); log('empty', await ev(`return document.querySelector('.jump-hint')?.innerText`));
  await type('task'); log('task', await rows());
  await type('task call the bank tomorrow !high'); log('add', await rows()); await shot('jump-add.png');
  await enter(2); log('ctrl', [await toast(), await ev(`return document.querySelector('.jump-dlg').open`)]); await shot('jump-kept.png');
  await type('note gate code'); await enter(2); await type('timer 25m tea'); await enter(); log('toast', await toast()); await shot('jump-toast.png'); log('state', await state());
  await ev(`document.querySelector('.jump-toast button').click()`); log('undo', [await toast(), await state()]);
  await open(); await type('18% of 450'); log('sum', await rows()); await enter(); log('copied', await toast());
  await open(); await type('120 usd in ils'); log('fx', await rows()); await sleep(3000); log('fx+3s', await rows()); await shot('jump-fx.png');
  await type('250 usd in ils'); log('fx other amount', await rows());
  await type('go wor'); log('go', await rows()); await enter(); log('after go', await state());
  await open(); await type('blue theme'); log('theme', await rows()); await enter(); log('after theme', await state());
  await open(); await type('pref back'); await enter(); await sleep(500); log('prefs', await ev(`return document.querySelector('.prefs-dlg')?.open + ' ' + document.querySelector('.prefs-content h3')?.innerText`));
  log('errors', errors);
} finally { chrome.kill(); }
```

- [ ] **Step 2: Run it** from the worktree: `node <scratchpad>/check.mjs . <scratchpad>`

Expected:
- `task`: Taskade is selected.
- `add`: "Add task: call the bank · Tomorrow · High" is selected.
- `ctrl`: the message is in `DIALOG` and Jump is still open (`true`).
- `state`: the task, the note and `timer tea` are saved; after `undo`, no timers.
- `copied`: "Copied 81".
- `fx`: an amount in ₪ with its rate and source; the second amount shows at once.
- `after go`: tab Work. `after theme`: blue. `prefs`: open on Backup.
- `errors`: `[]`.

- [ ] **Step 3: Look at the screenshots** `jump-add.png`, `jump-kept.png`, `jump-toast.png` and `jump-fx.png`: no clipped text, Undo visible, Markets' USD/ILS row filled in.

- [ ] **Step 4: Check first-run setup by hand** in the same Chromium with an empty profile: on the Moves step, Ctrl+K still ticks "Jump", and typing `dark theme` offers no command.

### Task 6: Docs and setup text

**Files:**
- Modify: `README.md`, `js/onboarding.js`
- Modify: `docs/superpowers/specs/2026-12-27-smarter-jump-design.md` (status)

`docs/onboarding.md` doesn't quote the Jump text, so it stays as it is.

- [ ] **Step 1: README, the feature table.** Replace the Jump row with

```markdown
| **Jump** | Ctrl+K searches tiles, open tabs, bookmarks, history and recently closed tabs, adds tasks, notes and timers, answers sums and conversions, and runs commands such as `dark theme`. |
```

- [ ] **Step 2: README, "Everything else".** Replace the Jump bullet with

```markdown
- **Jump:** **Ctrl+K** or **/** (or the search icon). Searches tiles, open tabs, bookmarks, history
  and recently closed tabs. ↑ ↓ to pick, Enter to open, Ctrl+Enter for a new tab. It also does things:
  - **Add:** `task call the bank tomorrow !high` (the Tasks shorthand), `note gate code 4417`,
    `timer 25m tea` (a bare number is minutes), `stopwatch run`. A message offers **Undo**;
    Ctrl+Enter keeps Jump open to add another.
  - **Answers:** sums (`18% of 450`, `(12+7)*3`), units (`5 miles in km`, `70f in c`) and
    currencies by code or symbol (`120 usd in ils`, `$120 in ₪`). Enter copies the result.
  - **Commands:** `dark theme`, `edit layout`, `preferences backup`, `sidebar`, `go to` and a tab's
    name.
```

- [ ] **Step 3: README, "Your data".** After the "Markets search" row add

```markdown
| Jump (currencies) | `query1.finance.yahoo.com`: the two currencies you convert between, never the amount [`api.frankfurter.dev`, `data-api.ecb.europa.eu`, then currency-api on `cdn.jsdelivr.net` or `currency-api.pages.dev`] | 300 ms after you stop typing a conversion, at most once a minute per pair |
```

- [ ] **Step 4: README, "Known limits".** Replace the Timers bullet with

```markdown
- Timers, tasks and notes: a new tab left open from before doesn't see what another tab added (from
  Jump or a widget), and if you then change the same list in that old tab it saves its own over the
  new one. Open a fresh new tab after adding something elsewhere.
```

- [ ] **Step 5: Setup's text.** In `js/onboarding.js`, in `MOVES`, change the Jump entry's `text` to

```js
'Find any tile, open tab, bookmark or page you’ve visited, or type “task call mom” to add a task.'
```

- [ ] **Step 6: Set the spec's status** to `Status: built`.

- [ ] **Step 7: Run every test, then commit**

Run: `npm test`
Expected: 0 fail.

```bash
git add README.md js/onboarding.js docs/superpowers/specs/2026-12-27-smarter-jump-design.md
git commit -m "docs: Jump: quick-add, answers, commands and where rates come from" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```

- [ ] **Step 8: Land it.** Merge `main` into the branch, run `npm test` again, then merge to main with `--ff-only` once the user agrees.
