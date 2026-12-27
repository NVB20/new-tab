# Calculator Widget Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Calculator widget with a keypad and seven financial modes: margin, days, simple interest, compound, rate conversion, amortization and cash flow.

**Architecture:** Two pure modules do the maths: `js/sums.js` (the parser Jump already has, moved out so both share it) and `js/finance.js`. `js/calc-keypad.js` draws the keypad and `js/calc-widget.js` the head, the forms and the saving. Each copy's numbers live in its layout settings.

**Tech Stack:** Plain ES modules, no build step, no dependencies, `node --test`.

Spec: `docs/superpowers/specs/2026-12-27-financial-calculator-design.md`.

The code below was run in a scratch copy of main at 8f9148e: all 540 tests passed, and so did the browser check in Task 4.

## Global Constraints

- No requests, permissions or `manifest.json` change.
- No `eval` or `new Function` (the extension's content security policy).
- `test/jump-parse.test.js` passes unchanged: Jump behaves as before, and gains `√`.
- Every module `main.js` imports statically is in `newtab.html`'s `modulepreload` list (`test/modulepreload.test.js`).
- Money received is positive, money paid out negative; shown minus signs are `−` (U+2212).
- Never show `NaN` or `Infinity`: "—" and a message instead.
- Interface text is English with curly apostrophes (’).
- Save on leaving a field, Enter, a button or a mode change, never on each key: saving `prefs` tells every widget.
- Work in a worktree branched from local `main`: other sessions edit main at the same time. `git worktree add -b calculator .claude/worktrees/calculator main`
- Commits end with `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`.

## Files

| File | Change |
|---|---|
| `js/sums.js` | new: `evaluate`, `startsWithAns`, `shownNumber`, `plainNumber` |
| `js/jump-parse.js` | uses `evaluate` in place of its own parser |
| `js/finance.js` | new: the seven modes' maths, `cleanCalc` |
| `js/calc-keypad.js` | new: `mountKeypad` |
| `js/calc-widget.js` | new: `mountCalc` |
| `js/layout.js` | the `calc` type and its default place |
| `js/registry.js`, `js/widget-about.js`, `js/onboarding.js`, `js/ui.js`, `newtab.html`, `css/newtab.css` | the type's mount, words, setup entry, icon, preloads and styles |
| `README.md`, `docs/onboarding.md` | docs |
| `test/sums.test.js`, `test/finance.test.js` | new |
| `test/layout.test.js` | the type's limits and place |

Tasks 1 and 2 are independent; 3 needs both; 4 needs 3.

---

### Task 1: The shared sum parser

**Files:**
- Create: `js/sums.js`
- Modify: `js/jump-parse.js` (its maths section and imports)
- Test: `test/sums.test.js`; `test/jump-parse.test.js` stays as it is

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `evaluate(text, ans = null)` → `{ value, operations, byZero }` or `null`. `ans` is `{ text, value }`: a result as shown, and its full number.
  - `startsWithAns(text, ans)` → boolean
  - `shownNumber(v)` → `"−1,234.5"`; `plainNumber(v)` → `"-1234.5"`
  - `MAX_SUM` = 200

- [ ] **Step 1: Write the failing test** in `test/sums.test.js`

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluate, shownNumber, plainNumber, startsWithAns, MAX_SUM } from '../js/sums.js';

const value = (text, ans) => evaluate(text, ans)?.value ?? null;

test('precedence, signs, brackets and powers', () => {
  assert.equal(value('2 + 3 × 4'), 14);
  assert.equal(value('(2+3)*4'), 20);
  assert.equal(value('−2^2'), -4);
  assert.equal(value('2^3^2'), 512);
  assert.equal(value('5−−3'), 8);
  assert.equal(value('1,250.5 ÷ 2'), 625.25);
  assert.equal(value('16+20/30'), 16 + 20 / 30);
});

test('a percentage after + or - is of what comes before it', () => {
  assert.equal(value('450 + 18%'), 531);
  assert.equal(value('450 − 18%'), 369);
  assert.equal(value('18% of 450'), 81);
  assert.equal(value('18%'), 0.18);
  assert.equal(value('1,250 + 18%'), 1475);
});

test('√ takes the number or bracket right after it', () => {
  assert.equal(value('√9 + 1'), 4);
  assert.equal(value('√(9+16)'), 5);
  assert.equal(value('2×√16'), 8);
  assert.ok(Number.isNaN(value('√(−4)')));
  assert.equal(value('√'), null);
});

test('a number on its own has no operations', () => {
  assert.deepEqual(evaluate('1,250'), { value: 1250, operations: 0, byZero: false });
  assert.equal(evaluate('-5').operations, 0);
  assert.equal(evaluate('√9').operations, 1);
});

test('what isn’t a whole sum is null', () => {
  for (const text of ['', ' ', '12 +', '(2+3', '2 3', '1.2.3', 'abc', '5 of 10', '1e5']) assert.equal(evaluate(text), null, text);
  assert.equal(evaluate('('.repeat(MAX_SUM)), null);
  assert.equal(evaluate('1+'.repeat(MAX_SUM / 2) + '1'), null);
});

test('dividing by 0 is told apart from other results that aren’t finite', () => {
  assert.equal(evaluate('1/0').byZero, true);
  assert.equal(evaluate('0/0').byZero, true);
  assert.equal(evaluate('9^9999').byZero, false);
  assert.equal(evaluate('9^9999').value, Infinity);
});

test('a sum carries on from a result’s full number, not the digits shown', () => {
  const third = { text: shownNumber(1 / 3), value: 1 / 3 };
  assert.equal(third.text, '0.3333333333');
  assert.equal(value('0.3333333333×3', third), 1);
  assert.equal(value('0.33333333334×3', third), 0.33333333334 * 3);   // more digits: another number
  assert.equal(value('1+0.3333333333', third), 1.3333333333);
  const big = { text: shownNumber(1.5e20), value: 1.5e20 };
  assert.equal(value('1.5e20÷10', big), 1.5e19);
  assert.equal(startsWithAns('1,475', { text: '1,47', value: 147 }), false);
  assert.equal(startsWithAns('5', null), false);
});

test('numbers as text', () => {
  assert.equal(shownNumber(0.1 + 0.2), '0.3');
  assert.equal(shownNumber(1475), '1,475');
  assert.equal(shownNumber(-1234.5), '−1,234.5');
  assert.equal(shownNumber(97408265472), '97,408,265,472');
  assert.equal(shownNumber(1.5e20), '1.5e20');
  assert.equal(shownNumber(1e-7), '1e−7');
  assert.equal(shownNumber(-0), '0');
  assert.equal(plainNumber(1475), '1475');
  assert.equal(plainNumber(-1266.7132745647018), '-1266.713275');
  assert.equal(plainNumber(123456789012.34), '123456789012.34');
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `node --test test/sums.test.js`
Expected: FAIL, `ERR_MODULE_NOT_FOUND` for `js/sums.js`.

- [ ] **Step 3: Write `js/sums.js`**

```js
// Sums as they're typed: + - * / ^ √, × ÷ −, brackets, percentages and commas between thousands.
// Shared by Jump and the Calculator widget, so the two always agree. Pure (unit-tested in Node).

export const MAX_SUM = 200;   // characters: longer text is never read, so brackets can't nest deep

const TOKEN = /\s*(?:((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?|\.\d+)|(of)\b|([-+*/^()%×÷−√]))/iy;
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

// Whether `text` begins with the result `ans` ({ text, value }), untouched: more digits after it
// make it another number.
export const startsWithAns = (text, ans) => !!ans && text.startsWith(ans.text) && !/^[\d.,]/.test(text.slice(ans.text.length));

// The sum's { value, operations, byZero }, or null when it isn't a whole sum. operations is 0 for a
// number on its own; byZero says something was divided by 0; value may be NaN or infinite. Text that
// begins with `ans` stands for ans.value, in full, rather than for the digits shown.
export function evaluate(input, ans = null) {
  const text = input.trim();
  if (!text || text.length > MAX_SUM) return null;
  const carried = startsWithAns(text, ans);
  const list = tokens(carried ? text.slice(ans.text.length) : text);
  if (!list) return null;
  if (carried) list.unshift(ans.value);
  let at = 0;
  let operations = 0;
  let byZero = false;
  const take = (...ops) => (ops.includes(list[at]) ? list[at++] : null);
  const fail = () => { throw new SyntaxError('Not a sum'); };

  // Each level returns { v, pct }: pct marks a percentage standing alone, which + and - take of
  // what's before them (450 + 18% is 531).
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
      if (op === '/' && right.v === 0) byZero = true;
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
    if (take('√')) {
      operations++;
      return Math.sqrt(single());
    }
    if (!take('(')) fail();
    const { v } = added();
    if (!take(')')) fail();
    return v;
  }

  try {
    const { v } = added();
    return at === list.length ? { value: v, operations, byZero } : null;
  } catch (error) {
    if (error instanceof SyntaxError) return null;
    throw error;
  }
}

// ---- numbers as text ----

// Ten significant digits, which hides floating-point noise, but never fewer than the whole part and
// two decimals; + 0 turns -0 into 0.
function tidy(v) {
  const whole = Math.abs(v) >= 1 ? Math.floor(Math.log10(Math.abs(v))) + 1 : 0;
  return Number(v.toPrecision(Math.min(15, Math.max(10, whole + 2)))) + 0;
}

const GROUPED = new Intl.NumberFormat('en-US', { maximumFractionDigits: 20 });

// "1,475", "−0.3333333333"; "1.5e20" from 1e15 up and under 1e-6.
export function shownNumber(v) {
  const n = tidy(v);
  const size = Math.abs(n);
  const text = size >= 1e15 || (size > 0 && size < 1e-6) ? n.toExponential().replace('e+', 'e') : GROUPED.format(n);
  return text.replace('-', '−');
}

// The same number to copy or edit: "1475", "-0.3333333333".
export const plainNumber = v => String(tidy(v));
```

- [ ] **Step 4: Have Jump use it**

Save the diff below as `change.diff` in your scratch folder and run `git apply <path>/change.diff`, or make the same edits by hand.

```diff
diff --git a/js/jump-parse.js b/js/jump-parse.js
index 0327293..5c606f5 100644
--- a/js/jump-parse.js
+++ b/js/jump-parse.js
@@ -4,9 +4,9 @@
 
 import { parseTask } from './task-parse.js';
 import { MAX_DURATION } from './countdown.js';
+import { evaluate } from './sums.js';
 
 const MAX_TEXT = 300;    // as the Tasks add bar
-const MAX_MATHS = 200;   // longer text is never read as a sum, so brackets can't nest deep
 const MAX_COMMANDS = 5;
 
 export function parseJump(input, now, currencies = knownCurrencies()) {
@@ -112,81 +112,12 @@ function convert(n, a, b) {
 
 const DATE = /^\d{1,4}([-/.])\d{1,2}\1\d{1,4}$/;
 const LEADING_ZERO = /(?:^|[^\d.,])0\d/;   // a phone number, say
-const TOKEN = /\s*(?:((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?|\.\d+)|(of)\b|([-+*/^()%×÷−]))/iy;
-const SAME = { '×': '*', '÷': '/', '−': '-' };
-
-function tokens(text) {
-  const out = [];
-  TOKEN.lastIndex = 0;
-  while (TOKEN.lastIndex < text.length) {
-    const m = TOKEN.exec(text);
-    if (!m) return null;
-    out.push(m[1] ? Number(m[1].replaceAll(',', '')) : m[2] ? 'of' : SAME[m[3]] ?? m[3]);
-  }
-  return out;
-}
 
-// Each level returns { v, pct }: pct marks a percentage standing alone, which + and - take of
-// what's before them (450 + 18% is 531).
+// A number on its own isn't a sum.
 function sum(text) {
-  if (!text || text.length > MAX_MATHS || DATE.test(text) || LEADING_ZERO.test(text)) return null;
-  const list = tokens(text);
-  if (!list) return null;
-  let at = 0;
-  let operations = 0;
-  const take = (...ops) => (ops.includes(list[at]) ? list[at++] : null);
-  const fail = () => { throw new SyntaxError('Not a sum'); };
-
-  function added() {
-    let left = multiplied();
-    for (let op; (op = take('+', '-'));) {
-      operations++;
-      const right = multiplied();
-      const by = right.pct ? left.v * right.v : right.v;
-      left = { v: op === '+' ? left.v + by : left.v - by };
-    }
-    return left;
-  }
-  function multiplied() {
-    let left = signed();
-    for (let op; (op = take('*', '/', 'of'));) {
-      if (op === 'of' && !left.pct) fail();
-      operations++;
-      const right = signed();
-      left = { v: op === '/' ? left.v / right.v : left.v * right.v };
-    }
-    return left;
-  }
-  function signed() {
-    if (!take('-')) return power();
-    const { v, pct } = signed();
-    return { v: -v, pct };
-  }
-  function power() {
-    const base = percent();
-    if (!take('^')) return base;
-    operations++;
-    return { v: base.v ** signed().v };
-  }
-  function percent() {
-    const n = single();
-    return take('%') ? { v: n / 100, pct: true } : { v: n };
-  }
-  function single() {
-    if (typeof list[at] === 'number') return list[at++];
-    if (!take('(')) fail();
-    const { v } = added();
-    if (!take(')')) fail();
-    return v;
-  }
-
-  try {
-    const { v } = added();
-    return at === list.length && operations ? answer(v) : null;
-  } catch (error) {
-    if (error instanceof SyntaxError) return null;
-    throw error;
-  }
+  if (DATE.test(text) || LEADING_ZERO.test(text)) return null;
+  const r = evaluate(text);
+  return r?.operations ? answer(r.value) : null;
 }
 
 // ---- answers ----
```

- [ ] **Step 5: Run the tests**

Run: `node --test`
Expected: PASS, 0 failures, `test/jump-parse.test.js` included and unchanged.

- [ ] **Step 6: Commit**

```bash
git add js/sums.js js/jump-parse.js test/sums.test.js
git commit -m "refactor: the sum parser moves out of Jump to sums.js, and reads √

Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```

---

### Task 2: The financial maths

**Files:**
- Create: `js/finance.js`
- Test: `test/finance.test.js`

**Interfaces:**
- Consumes: nothing.
- Produces. In every group `null` is an empty field and `NaN` one that can't be read; `problem` is `null` or `{ code, key?, at? }`:
  - `margin({ solve, cost, sell, margin })` → `{ value, profit, markup, problem }`
  - `daysBetween({ solve, start, end, days, year })` → `{ value, problem }`
  - `simpleInterest({ days, rate, pv, year })` → `{ interest, total, problem }`
  - `solveLoan(loan)` → `{ value, several, problem }`, `loan` being `{ solve, n, rate, pv, pmt, fv, py, cy, begin }`
  - `amortize(loan, from, to)` → `{ balance, interest, principal, totalInterest, totalPrincipal, problem }`
  - `cashFlow({ rate, flows })` → `{ npv, nfv, payback, irr, several, problem, irrProblem }`
  - `convertRate({ n, rate, from })` → `{ apr, eff, problem }`
  - `findRates(fn)` → rates per period, nearest 0 first
  - `solveFor(values, key, result)` and `setValue(group, values, key, value)` → the new values
  - `formatNumber(v, 'money' | 'rate' | 'count')`, `isDate(day)`, `cleanCalc(raw, now)`
  - `RULES`, `MODES`, `MAX_FLOWS`, `MAX_DAYS`

- [ ] **Step 1: Write the failing test** in `test/finance.test.js`

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  margin, daysBetween, simpleInterest, solveLoan, amortize, cashFlow, convertRate, findRates, solveFor, setValue,
  formatNumber, cleanCalc, isDate, MAX_DAYS, MAX_FLOWS, MODES,
} from '../js/finance.js';

const near = (actual, expected, digits = 2) => {
  assert.equal(typeof actual, 'number', `expected about ${expected}, got ${actual}`);
  assert.ok(Math.abs(actual - expected) <= 0.5000001 * 10 ** -digits, `${actual} isn't ${expected}`);
};
const code = r => r.problem?.code ?? null;
const NOW = new Date(2026, 11, 27, 12).getTime();

// ---- margin ----

const COST = { solve: 'margin', cost: 40, sell: 100, margin: null };

test('margin: any one of cost, selling price and margin', () => {
  const r = margin(COST);
  near(r.value, 60);
  near(r.profit, 60);
  near(r.markup, 150);
  near(margin({ solve: 'cost', cost: null, sell: 100, margin: 60 }).value, 40);
  near(margin({ solve: 'sell', cost: 40, sell: null, margin: 60 }).value, 100);
});

test('margin: what has no answer', () => {
  assert.equal(code(margin({ ...COST, sell: 0 })), 'sell0');
  assert.equal(code(margin({ solve: 'sell', cost: 40, sell: null, margin: 100 })), 'margin100');
  assert.equal(code(margin({ solve: 'cost', cost: null, sell: 40, margin: 101 })), 'margin100');
  assert.deepEqual(margin({ ...COST, cost: null }).problem, { code: 'empty', key: 'cost' });
  assert.deepEqual(margin({ ...COST, cost: NaN }).problem, { code: 'invalid', key: 'cost' });
  assert.deepEqual(margin({ ...COST, cost: -1 }).problem, { code: 'range', key: 'cost' });
  assert.equal(margin({ ...COST, cost: 0 }).markup, null);
});

// ---- days ----

const DAYS = { solve: 'days', start: '2022-11-05', end: '2023-04-27', days: null, year: 'calendar' };
const between = (start, end, year = 'calendar') => daysBetween({ ...DAYS, start, end, year }).value;

test('days: between two dates, and a date from the other', () => {
  assert.equal(daysBetween(DAYS).value, 173);
  assert.equal(daysBetween({ ...DAYS, solve: 'end', days: 173 }).value, '2023-04-27');
  assert.equal(daysBetween({ ...DAYS, solve: 'start', days: 173 }).value, '2022-11-05');
  assert.equal(between('2028-02-28', '2028-03-01'), 2);
  assert.equal(between('2026-03-26', '2026-03-28'), 2);   // Israel's clocks change in between
  assert.equal(between('2023-04-27', '2022-11-05'), -173);
  assert.equal(between('1901-01-01', '2099-12-31'), MAX_DAYS);
});

test('days: months of 30', () => {
  assert.equal(between('2022-11-05', '2023-04-27', '360'), 172);
  assert.equal(between('2026-01-31', '2026-03-31'), 59);
  assert.equal(between('2026-01-31', '2026-03-31', '360'), 61);
  assert.equal(between('2026-01-01', '2026-12-31', '360'), 360);
});

test('days: what has no answer', () => {
  assert.equal(code(daysBetween({ ...DAYS, solve: 'end', start: '2099-12-01', days: 31 })), 'outside');
  assert.deepEqual(daysBetween({ ...DAYS, end: null }).problem, { code: 'empty', key: 'end' });
  assert.deepEqual(daysBetween({ ...DAYS, solve: 'end', days: 1.5 }).problem, { code: 'range', key: 'span' });
  assert.equal(isDate('2026-02-30'), false);
  assert.equal(isDate('1900-12-31'), false);
});

// ---- simple interest ----

test('simple interest, on a year of 365 or 360 days', () => {
  const r = simpleInterest({ days: 120, rate: 5, pv: 10000, year: 365 });
  near(r.interest, -164.38);
  near(r.total, -10164.38);
  near(simpleInterest({ days: 120, rate: 5, pv: 10000, year: 360 }).interest, -166.67);
  assert.equal(code(simpleInterest({ days: -1, rate: 5, pv: 10000, year: 365 })), 'range');
});

// ---- compound interest ----

const SAVE = { solve: 'fv', n: 48, rate: 4, pv: -1000, pmt: -300, fv: null, py: 12, cy: 12, begin: false };
const LOAN = { solve: 'pmt', n: 360, rate: 4.5, pv: 250000, pmt: null, fv: 0, py: 12, cy: 12, begin: false };

test('compound: the Casio manual’s savings plan', () => {
  near(solveLoan(SAVE).value, 16761.08);
  near(solveLoan({ ...SAVE, begin: true }).value, 16813.04);
});

test('compound: a loan’s payment', () => {
  near(solveLoan(LOAN).value, -1266.71);
  near(solveLoan({ ...LOAN, cy: 2 }).value, -1260.54);
  assert.equal(solveLoan({ ...LOAN, n: 12, rate: 0, pv: 1200 }).value, -100);
  near(solveLoan({ ...LOAN, fv: null }).value, -1266.71);   // empty money is 0
});

test('compound: each of the five gives back what the others came from', () => {
  for (const loan of [SAVE, { ...SAVE, begin: true }, LOAN, { ...LOAN, cy: 2 }, { ...LOAN, rate: 0 }, { ...LOAN, n: 100.5 }, { ...LOAN, rate: -3 }]) {
    const full = { ...loan, [loan.solve]: solveLoan(loan).value };
    for (const key of ['n', 'rate', 'pv', 'pmt', 'fv']) {
      const r = solveLoan({ ...full, solve: key, [key]: null });
      assert.equal(r.problem, null, key);
      near(r.value, full[key], 5);
    }
  }
});

test('compound: a rate near 0 agrees with 0', () => {
  near(solveLoan({ ...LOAN, rate: 1e-9 }).value, solveLoan({ ...LOAN, rate: 0 }).value, 5);
});

test('compound: what has no answer', () => {
  assert.equal(code(solveLoan({ ...LOAN, solve: 'n', pmt: -900 })), 'never');
  assert.equal(code(solveLoan({ ...LOAN, solve: 'n', pmt: 0 })), 'never');
  assert.equal(code(solveLoan({ ...SAVE, solve: 'rate', fv: -5 })), 'norate');
  assert.equal(code(solveLoan({ ...SAVE, solve: 'rate', pv: 0, pmt: 0, fv: 0 })), 'norate');
  assert.deepEqual(solveLoan({ ...LOAN, n: null }).problem, { code: 'empty', key: 'n' });
  assert.deepEqual(solveLoan({ ...LOAN, n: 0 }).problem, { code: 'range', key: 'n' });
  assert.deepEqual(solveLoan({ ...LOAN, py: 1.5 }).problem, { code: 'range', key: 'py' });
  assert.deepEqual(solveLoan({ ...LOAN, rate: -1200 }).problem, { code: 'range', key: 'rate' });
  assert.deepEqual(solveLoan({ ...LOAN, pv: NaN }).problem, { code: 'invalid', key: 'pv' });
  assert.equal(code(solveLoan({ ...SAVE, n: 9999, rate: 1e6 })), 'none');
});

// ---- amortization ----

test('amortization: the Casio manual’s loan', () => {
  const loan = { ...LOAN, solve: 'fv', rate: 2, pv: 100000, pmt: -920 };
  const r = amortize(loan, 15, 28);
  near(r.balance, 78425.14);
  near(r.interest, -148.90);
  near(r.principal, -771.10);
  near(r.totalInterest, -1966.83);
  near(r.totalPrincipal, -10913.17);
  assert.deepEqual(amortize(loan, 15, 121).problem, { code: 'paidoff', at: 121 });
  assert.deepEqual(amortize(loan, 15, 300).problem, { code: 'paidoff', at: 121 });
});

test('amortization: a payment Compound solves, to its last one', () => {
  const r = amortize(LOAN, 1, 12);
  near(r.balance, 245966.93);
  near(r.totalInterest, -11167.49);
  near(r.totalPrincipal, -4033.07);
  assert.equal(amortize(LOAN, 1, 360).balance, 0);
  assert.equal(amortize(LOAN, 1, 360).problem, null);
  assert.deepEqual(amortize(LOAN, 1, 361).problem, { code: 'paidoff', at: 360 });
});

test('amortization: paid at the start, the first payment has no interest', () => {
  const r = amortize({ ...LOAN, solve: 'fv', rate: 2, pv: 100000, pmt: -920, begin: true }, 1, 12);
  assert.equal(r.interest, 0);
  assert.equal(r.principal, -920);
  near(r.balance, 90706.92);
});

test('amortization: the balance grows when the payment is under the interest', () => {
  const r = amortize({ ...LOAN, solve: 'fv', pmt: -900 }, 1, 12);
  assert.ok(r.balance > 250000);
  assert.ok(r.principal > 0);
});

test('amortization: what has no answer', () => {
  assert.equal(code(amortize({ ...LOAN, solve: 'fv', pmt: 900 }, 1, 12)), 'signs');
  assert.equal(code(amortize(LOAN, 5, 4)), 'order');
  assert.deepEqual(amortize(LOAN, 0, 4).problem, { code: 'range', key: 'from' });
  assert.deepEqual(amortize({ ...LOAN, n: null }, 1, 4).problem, { code: 'empty', key: 'n' });
});

// ---- cash flow ----

test('cash flow: the Casio manual’s flows', () => {
  const r = cashFlow({ rate: 3, flows: [-10000, -1000, 4500, 5000, 4000] });
  near(r.npv, 1400.46);
  near(r.nfv, 1576.23);
  near(r.irr, 7.4436, 4);
  near(r.payback, 3.61);
  assert.equal(r.several, false);
});

test('cash flow: payback is discounted, so simple at 0%', () => {
  const flows = [-10000, 3000, 4000, 5000];
  const r = cashFlow({ rate: 8, flows });
  near(r.npv, 176.29);
  near(r.nfv, 222.08);
  near(r.irr, 8.8963, 4);
  near(r.payback, 2.96);
  near(cashFlow({ rate: 0, flows }).payback, 2.6);
  assert.equal(cashFlow({ rate: 5, flows: [10, -5] }).payback, 0);
});

test('cash flow: several IRRs, none, and never paid back', () => {
  const two = cashFlow({ rate: 5, flows: [-100, 230, -132] });
  near(two.irr, 10, 4);
  assert.equal(two.several, true);
  const lost = cashFlow({ rate: 5, flows: [-100, 20, 20] });
  assert.equal(lost.payback, null);
  assert.equal(lost.problem, null);
  near(lost.irr, -44.1742, 4);
  assert.equal(cashFlow({ rate: 5, flows: [-100, -20] }).irrProblem.code, 'irrsigns');
  assert.equal(cashFlow({ rate: 5, flows: [100, -150, 100] }).irrProblem.code, 'noirr');
});

test('cash flow: the IRR doesn’t need the rate', () => {
  const r = cashFlow({ rate: null, flows: [-100, 110] });
  assert.deepEqual(r.problem, { code: 'empty', key: 'rate' });
  assert.equal(r.npv, null);
  near(r.irr, 10, 4);
  assert.equal(code(cashFlow({ rate: 5, flows: [-100, NaN] })), 'invalid');
});

test('findRates gives the roots nearest 0 first', () => {
  const roots = findRates(i => (i - 0.2) * (i + 0.1));
  near(roots[0], -0.1, 10);
  near(roots[1], 0.2, 10);
  assert.deepEqual(findRates(() => 1), []);
});

// ---- rate conversion ----

test('converting: nominal to effective and back', () => {
  near(convertRate({ n: 6, rate: 3, from: 'apr' }).eff, 3.0378, 4);
  near(convertRate({ n: 6, rate: 3.0377509393765, from: 'eff' }).apr, 3, 4);
  assert.equal(convertRate({ n: 12, rate: 5, from: 'apr' }).apr, 5);
  assert.equal(code(convertRate({ n: 12, rate: -100, from: 'eff' })), 'range');
  assert.equal(code(convertRate({ n: 12, rate: -1200, from: 'apr' })), 'range');
  assert.equal(code(convertRate({ n: 0, rate: 5, from: 'apr' })), 'range');
});

// ---- the solved value ----

test('solving another value keeps the number the old one showed', () => {
  const next = solveFor(LOAN, 'rate', -1266.71);
  assert.equal(next.solve, 'rate');
  assert.equal(next.pmt, -1266.71);
  assert.equal(solveFor(LOAN, 'pmt', -1), LOAN);
});

test('typing over the solved value makes it a given', () => {
  assert.deepEqual([setValue('loan', LOAN, 'pmt', -1500)].map(l => [l.solve, l.pmt]), [['fv', -1500]]);
  assert.equal(setValue('loan', SAVE, 'fv', 1).solve, 'pmt');
  assert.equal(setValue('loan', LOAN, 'pv', 1).solve, 'pmt');
  assert.equal(setValue('cost', COST, 'margin', 50).solve, 'sell');
  assert.equal(setValue('days', DAYS, 'days', 5).solve, 'end');
  assert.deepEqual(setValue('range', { from: 1, to: 2 }, 'to', 5), { from: 1, to: 5 });
});

// ---- text and saving ----

test('numbers as text', () => {
  assert.equal(formatNumber(-1266.7132), '−1,266.71');
  assert.equal(formatNumber(-0.001), '0.00');
  assert.equal(formatNumber(3.03775, 'rate'), '3.0378');
  assert.equal(formatNumber(360, 'count'), '360');
  assert.equal(formatNumber(null), '—');
});

test('cleanCalc: a new copy’s numbers', () => {
  const c = cleanCalc({}, NOW);
  assert.equal(c.mode, 'comp');
  assert.deepEqual(c.keypad, { text: '', sum: '', value: null });
  assert.equal(c.days.start, '2026-12-27');
  assert.equal(c.days.end, '2026-12-31');
  assert.equal(daysBetween(c.days).value, 4);
  near(solveLoan(c.loan).value, -1266.71);
  assert.deepEqual(cleanCalc(c, NOW), c);
  assert.deepEqual(cleanCalc(JSON.parse(JSON.stringify(c)), NOW), c);
});

test('cleanCalc: junk gets the starting number, an empty field stays empty', () => {
  for (const junk of [null, 5, [], 'x']) assert.deepEqual(cleanCalc(junk, NOW), cleanCalc({}, NOW));
  const c = cleanCalc({
    mode: '__proto__', keypad: { text: 5, sum: 'x'.repeat(999), value: Infinity }, cost: { solve: 'x', cost: '4', sell: null },
    days: { start: '2026-02-30', end: null, solve: 'end', year: '360' }, simple: { year: 364 },
    loan: { n: 1e16, pv: null, begin: 'yes' }, cash: { flows: Array(99).fill(1) }, convert: { from: 'x' },
  }, NOW);
  assert.equal(c.mode, 'comp');
  assert.equal(c.keypad.text, '');
  assert.equal(c.keypad.sum.length, 400);
  assert.equal(c.keypad.value, null);
  assert.deepEqual(c.cost, { solve: 'margin', cost: 40, sell: null, margin: 60 });
  assert.equal(c.days.start, '2026-12-27');
  assert.equal(c.days.end, null);
  assert.equal(c.days.solve, 'days');   // 360 days only solves the days
  assert.equal(c.simple.year, 365);
  assert.equal(c.loan.n, 360);
  assert.equal(c.loan.pv, null);
  assert.equal(c.loan.begin, false);
  assert.equal(c.cash.flows.length, MAX_FLOWS);
  assert.equal(c.convert.from, 'apr');
  for (const mode of MODES) assert.equal(cleanCalc({ mode }, NOW).mode, mode);
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `node --test test/finance.test.js`
Expected: FAIL, `ERR_MODULE_NOT_FOUND` for `js/finance.js`.

- [ ] **Step 3: Write `js/finance.js`**

```js
// The Calculator widget's financial modes, after Casio's FC-200V: margin, days, simple interest,
// compound interest, rate conversion, amortization and cash flow; and its saved numbers' cleaning.
// Money received is positive, money paid out negative. Pure (unit-tested in Node).
//
// In every group of numbers null is an empty field and NaN one that can't be read. Each calculation
// returns its results with `problem`: null, or { code, key?, at? } for the widget to put in words.

export const MODES = ['comp', 'cost', 'days', 'smpl', 'cmpd', 'cnvr', 'amrt', 'cash'];
export const MAX_FLOWS = 80;
const MAX_NUMBER = 1e15;
const MAX_TEXT = 400;   // the keypad's display (200 characters) or the sum above it
const FIRST_DAY = '1901-01-01';
const LAST_DAY = '2099-12-31';
const DAY = 864e5;
export const MAX_DAYS = 72683;   // from the first of those to the last

// What a field takes: min and max (allowed), above (not itself allowed), whole numbers only.
export const RULES = {
  cost: { min: 0 }, sell: { min: 0 }, margin: {},
  days: { min: 0, max: 999999 },
  span: { min: -MAX_DAYS, max: MAX_DAYS, whole: true },
  rate: {}, pv: {}, pmt: {}, fv: {}, eff: { above: -100 }, period: { above: -100 },
  n: { above: 0, max: 9999 },
  py: { min: 1, max: 9999, whole: true }, cy: { min: 1, max: 9999, whole: true },
  from: { min: 1, max: 9999, whole: true }, to: { min: 1, max: 9999, whole: true },
};

const trouble = (code, more = {}) => ({ code, ...more });

function check(value, key, rule = RULES[key]) {
  if (value === null) return trouble('empty', { key });
  if (typeof value === 'number' && Number.isNaN(value)) return trouble('invalid', { key });
  const { min = -Infinity, max = Infinity, above = -Infinity, whole = false } = rule;
  return value < min || value > max || value <= above || (whole && !Number.isInteger(value)) ? trouble('range', { key }) : null;
}

const firstOf = (...problems) => problems.find(Boolean) ?? null;
const finite = v => (Number.isFinite(v) ? v + 0 : null);   // + 0: never -0

// ---- one solved value ----

// Which value each group solves when the solved one is typed over: its usual one, or the second
// when it was the usual one that was typed.
const USUAL = { cost: ['margin', 'sell'], days: ['days', 'end'], loan: ['fv', 'pmt'] };

// `key` becomes the solved value; the old one keeps `result`, the number it showed (null: none).
export const solveFor = (values, key, result) => (key === values.solve ? values : { ...values, [values.solve]: result, solve: key });

// `key` set by hand. Typed over the solved value, it's a given, and another one is solved instead.
export function setValue(group, values, key, value) {
  const [usual, second] = USUAL[group] ?? [];
  const solve = key === values.solve ? (key === usual ? second : usual) : values.solve;
  return { ...values, [key]: value, ...(solve ? { solve } : {}) };
}

// ---- margin ----

export function margin({ solve, cost, sell, margin: rate }) {
  const given = { cost, sell, margin: rate };
  const none = problem => ({ value: null, profit: null, markup: null, problem });
  const bad = firstOf(...Object.keys(given).filter(k => k !== solve).map(k => check(given[k], k)));
  if (bad) return none(bad);
  if (solve === 'margin') {
    if (sell === 0) return none(trouble('sell0'));
    given.margin = (1 - cost / sell) * 100;
  } else if (solve === 'cost') {
    if (rate > 100) return none(trouble('margin100'));
    given.cost = sell * (1 - rate / 100);
  } else {
    if (rate >= 100) return none(trouble('margin100'));
    given.sell = cost / (1 - rate / 100);
  }
  return {
    value: finite(given[solve]), profit: finite(given.sell - given.cost),
    markup: given.cost ? finite((given.sell / given.cost - 1) * 100) : null, problem: null,
  };
}

// ---- days ----

const utc = day => Date.parse(`${day}T00:00:00Z`);
const dayOf = ms => new Date(ms).toISOString().slice(0, 10);
export const isDate = day => typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day)
  && Number.isFinite(utc(day)) && dayOf(utc(day)) === day && day >= FIRST_DAY && day <= LAST_DAY;

// Every month as 30 days: a start on the 31st counts as the 30th, an end on it as the next 1st.
function days360(start, end) {
  let [y1, m1, d1] = start.split('-').map(Number);
  let [y2, m2, d2] = end.split('-').map(Number);
  if (d1 === 31) d1 = 30;
  if (d2 === 31) {
    d2 = 1;
    m2++;
  }
  return 360 * (y2 - y1) + 30 * (m2 - m1) + d2 - d1;
}

// { value: the days (a number) or the date ('YYYY-MM-DD'), problem }.
export function daysBetween({ solve, start, end, days, year }) {
  const date = (value, key) => (value === null ? trouble('empty', { key }) : isDate(value) ? null : trouble('outside'));
  const bad = firstOf(
    solve === 'start' ? null : date(start, 'start'),
    solve === 'end' ? null : date(end, 'end'),
    solve === 'days' ? null : check(days, 'span'),
  );
  if (bad) return { value: null, problem: bad };
  if (solve === 'days') return { value: year === '360' ? days360(start, end) : (utc(end) - utc(start)) / DAY, problem: null };
  const value = dayOf(solve === 'end' ? utc(start) + days * DAY : utc(end) - days * DAY);
  return isDate(value) ? { value, problem: null } : { value: null, problem: trouble('outside') };
}

// ---- simple interest ----

export function simpleInterest({ days, rate, pv, year }) {
  const problem = firstOf(check(days, 'days'), check(rate, 'rate'), check(pv, 'pv'));
  if (problem) return { interest: null, total: null, problem };
  const interest = finite(-pv * rate / 100 * days / year);
  return { interest, total: finite(-pv + interest), problem: null };
}

// ---- finding a rate ----

const LOW = Math.log(0.01);   // −99% a period
const HIGH = Math.log(11);    // 1,000%
const STEPS = 2000;

// The rates i, nearest 0 first, where fn(i) is 0: steps even in ln(1 + i), each one over which the
// sign changes halved until it can't get smaller.
export function findRates(fn) {
  const at = x => Math.sign(fn(Math.expm1(x)));
  const roots = [];
  let x0 = LOW;
  let s0 = at(x0);
  for (let k = 1; k <= STEPS; k++) {
    const x1 = LOW + (HIGH - LOW) * k / STEPS;
    const s1 = at(x1);
    if (s1 === 0) roots.push(Math.expm1(x1));
    else if (s0 * s1 < 0) {
      let a = x0;
      let b = x1;
      for (let mid = (a + b) / 2; mid > a && mid < b; mid = (a + b) / 2) {
        if (at(mid) === s0) a = mid;
        else b = mid;
      }
      roots.push(Math.expm1(b));
    }
    x0 = x1;
    s0 = s1;
  }
  return roots.sort((a, b) => Math.abs(a) - Math.abs(b));
}

// ---- compound interest ----

const orZero = v => v ?? 0;   // an empty PV, PMT or FV counts as 0
const perPayment = (rate, py, cy) => Math.expm1(cy / py * Math.log1p(rate / 100 / cy));
const perYear = (i, py, cy) => Math.expm1(py / cy * Math.log1p(i)) * cy * 100;

// The factors of PMT and FV in PV + a × PMT + b × FV = 0. expm1 and log1p keep a tiny i exact.
function factors(n, i, begin) {
  if (i === 0) return [n, 1];
  const x = -n * Math.log1p(i);
  return [-(1 + (begin ? i : 0)) * Math.expm1(x) / i, Math.exp(x)];
}

const loanCheck = (loan, keys) => firstOf(...keys.filter(k => k !== loan.solve).map(k => {
  const money = k === 'pv' || k === 'pmt' || k === 'fv';
  if (money && loan[k] === null) return null;
  return check(loan[k], k) ?? (k === 'rate' && loan.rate <= -100 * loan.cy ? trouble('range', { key: 'rate' }) : null);
}));

// { value: the solved one, several: more than one rate fits, problem }.
export function solveLoan(loan) {
  const { solve, n, rate, py, cy, begin } = loan;
  const none = problem => ({ value: null, several: false, problem });
  const bad = loanCheck(loan, ['n', 'py', 'cy', 'rate', 'pv', 'pmt', 'fv']);
  if (bad) return none(bad);
  const [pv, pmt, fv] = [loan.pv, loan.pmt, loan.fv].map(orZero);
  if (solve === 'rate') {
    const roots = [pv, pmt, fv].some(Boolean) ? findRates(i => {
      const [a, b] = factors(n, i, begin);
      return pv + (pmt && a * pmt) + (fv && b * fv);
    }) : [];
    const value = roots.length ? finite(perYear(roots[0], py, cy)) : null;
    return value === null ? none(trouble('norate')) : { value, several: roots.length > 1, problem: null };
  }
  const i = perPayment(rate, py, cy);
  let value;
  if (solve === 'n') {
    const due = (1 + (begin ? i : 0)) * pmt;
    value = i === 0 ? -(pv + fv) / pmt : Math.log((due - fv * i) / (due + pv * i)) / Math.log1p(i);
    if (!(value > 0 && Number.isFinite(value))) return none(trouble('never'));
  } else {
    const [a, b] = factors(n, i, begin);
    if (solve === 'pv') value = -(a * pmt + b * fv);
    else if (solve === 'pmt') value = -(pv + b * fv) / a;
    else value = -(pv + a * pmt) / b;
  }
  value = finite(value);
  return value === null ? none(trouble('none')) : { value, several: false, problem: null };
}

// ---- amortization ----

// The loan's balance after payment `to`, the interest and principal in payment `from`, and in all
// of `from` to `to`. A value the loan solves is worked out first.
export function amortize(loan, from, to) {
  const none = problem => ({ balance: null, interest: null, principal: null, totalInterest: null, totalPrincipal: null, problem });
  let { rate, pv, pmt } = loan;
  if (['rate', 'pv', 'pmt'].includes(loan.solve)) {
    const solved = solveLoan(loan);
    if (solved.problem) return none(solved.problem);
    ({ rate, pv, pmt } = { ...loan, [loan.solve]: solved.value });
  }
  const bad = firstOf(loanCheck(loan, ['py', 'cy', 'rate', 'pv', 'pmt']), check(from, 'from'), check(to, 'to'));
  if (bad) return none(bad);
  if (from > to) return none(trouble('order'));
  [pv, pmt] = [pv, pmt].map(orZero);
  if (pv * pmt >= 0) return none(trouble('signs'));
  const i = perPayment(rate, loan.py, loan.cy);
  const side = Math.sign(pv);
  const out = { balance: pv, interest: 0, principal: 0, totalInterest: 0, totalPrincipal: 0, problem: null };
  for (let k = 1; k <= to; k++) {
    const upfront = loan.begin && k === 1;   // paid at the start: no interest has built up yet
    const interest = upfront ? 0 : Math.abs(out.balance * i) * Math.sign(pmt);
    const principal = upfront ? pmt : pmt + out.balance * i;
    out.balance += principal;
    if (k === from) Object.assign(out, { interest, principal });
    if (k >= from) {
      out.totalInterest += interest;
      out.totalPrincipal += principal;
    }
    const left = out.balance * side;
    if (left < -0.005 || (left <= 0.005 && k < to)) return none(trouble('paidoff', { at: k }));
  }
  if (Math.abs(out.balance) <= 0.005) out.balance = 0;
  return Object.values(out).every(v => v === null || Number.isFinite(v)) ? out : none(trouble('none'));
}

// ---- cash flow ----

// flows[0] is now, the rest one period apart. payback null without a problem: never paid back.
export function cashFlow({ rate, flows: raw }) {
  const out = { npv: null, nfv: null, payback: null, irr: null, several: false, problem: null, irrProblem: null };
  if (raw.some(Number.isNaN)) return { ...out, problem: trouble('invalid', { key: 'flow' }) };
  const flows = raw.map(orZero);

  if (!flows.some(f => f > 0) || !flows.some(f => f < 0)) out.irrProblem = trouble('irrsigns');
  else {
    const roots = findRates(i => flows.reduceRight((sum, f) => sum / (1 + i) + f, 0));
    if (roots.length) Object.assign(out, { irr: finite(roots[0] * 100), several: roots.length > 1 });
    else out.irrProblem = trouble('noirr');
  }

  out.problem = check(rate, 'rate', RULES.period);
  if (out.problem) return out;
  const i = rate / 100;
  let npv = 0;
  if (flows[0] > 0) out.payback = 0;
  flows.forEach((f, k) => {
    const before = npv;
    npv += f / (1 + i) ** k;
    if (out.payback === null && before < 0 && npv >= 0) out.payback = k - 1 - before / (npv - before);
  });
  return { ...out, npv: finite(npv), nfv: finite(npv * (1 + i) ** (flows.length - 1)) };
}

// ---- rate conversion ----

// The rate typed (`from`) and the other one.
export function convertRate({ n, rate, from }) {
  const bad = firstOf(check(n, 'cy'), check(rate, 'rate', { above: from === 'apr' ? -100 * n : -100 }));
  if (bad) return { apr: null, eff: null, problem: bad };
  const apr = from === 'apr' ? rate : perYear(rate / 100, 1, n);
  const eff = from === 'eff' ? rate : perPayment(rate, 1, n) * 100;
  const problem = Number.isFinite(apr) && Number.isFinite(eff) ? null : trouble('none');
  return problem ? { apr: null, eff: null, problem } : { apr: apr + 0, eff: eff + 0, problem };
}

// ---- numbers as text ----

const FORMATS = {
  money: new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
  rate: new Intl.NumberFormat('en-US', { maximumFractionDigits: 4 }),
  count: new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }),
};
// "−1,266.71" for money, "4.5" for a rate, "88.41" for a count; "—" for null.
export function formatNumber(v, kind = 'money') {
  if (v === null) return '—';
  const text = FORMATS[kind].format(v).replace('-', '−');
  return /[1-9]/.test(text) ? text : text.replace('−', '');   // −0.001 as money is 0.00
}

// ---- what's saved ----

const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const oneOf = (v, list, fallback) => (list.includes(v) ? v : fallback);
const number = (v, fallback) => (v === null || (Number.isFinite(v) && Math.abs(v) <= MAX_NUMBER) ? v : fallback);
const text = v => (typeof v === 'string' ? v.slice(0, MAX_TEXT) : '');
const today = now => {
  const d = new Date(now);
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, '0')).join('-');
};

// A copy's settings, whole and valid; what's missing or wrong gets its starting number, which shows
// what the mode does.
export function cleanCalc(raw, now = Date.now()) {
  const s = isObj(raw) ? raw : {};
  const group = key => (isObj(s[key]) ? s[key] : {});
  const numbers = (from, starts) => Object.fromEntries(Object.entries(starts).map(([k, v]) => [k, number(from[k], v)]));
  const date = (v, fallback) => (v === null || isDate(v) ? v : fallback);
  const [keypad, cost, days, simple, loan, range, cash, convert] = ['keypad', 'cost', 'days', 'simple', 'loan', 'range', 'cash', 'convert'].map(group);
  const flows = Array.isArray(cash.flows) && cash.flows.length ? cash.flows.slice(0, MAX_FLOWS).map(f => number(f, null)) : [-10000, 3000, 4000, 5000];
  const year = oneOf(days.year, ['calendar', '360'], 'calendar');
  const start = today(now);
  return {
    mode: oneOf(s.mode, MODES, 'comp'),
    keypad: { text: text(keypad.text), sum: text(keypad.sum), value: Number.isFinite(keypad.value) ? keypad.value : null },
    cost: { solve: oneOf(cost.solve, ['cost', 'sell', 'margin'], 'margin'), ...numbers(cost, { cost: 40, sell: 100, margin: 60 }) },
    days: {
      // Dates are only worked out on the real calendar.
      solve: year === '360' ? 'days' : oneOf(days.solve, ['start', 'end', 'days'], 'days'),
      start: date(days.start, start), end: date(days.end, `${start.slice(0, 4)}-12-31`), ...numbers(days, { days: 0 }), year,
    },
    simple: { ...numbers(simple, { days: 120, rate: 5, pv: 10000 }), year: oneOf(simple.year, [365, 360], 365) },
    loan: {
      solve: oneOf(loan.solve, ['n', 'rate', 'pv', 'pmt', 'fv'], 'pmt'),
      ...numbers(loan, { n: 360, rate: 4.5, pv: 250000, pmt: 0, fv: 0, py: 12, cy: 12 }), begin: loan.begin === true,
    },
    range: numbers(range, { from: 1, to: 12 }),
    cash: { ...numbers(cash, { rate: 8 }), flows },
    convert: { ...numbers(convert, { n: 12, rate: 5 }), from: oneOf(convert.from, ['apr', 'eff'], 'apr') },
  };
}
```

- [ ] **Step 4: Run it to see it pass**

Run: `node --test test/finance.test.js`
Expected: PASS, 0 failures.

- [ ] **Step 5: Commit**

```bash
git add js/finance.js test/finance.test.js
git commit -m "feat: the Calculator’s maths: margin, days, interest, loans, cash flow and rates

Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```

---

### Task 3: The widget

**Files:**
- Create: `js/calc-keypad.js`, `js/calc-widget.js`
- Modify: `js/layout.js`, `js/registry.js`, `js/widget-about.js`, `js/onboarding.js`, `js/ui.js`, `newtab.html`, `css/newtab.css`, `docs/onboarding.md`
- Test: `test/layout.test.js`

**Interfaces:**
- Consumes: everything Tasks 1 and 2 produce.
- Produces: `mountKeypad(state, { onChange, commit })` → `{ root }`; `mountCalc(root, store, copy, ctx)` → `{ destroy }`; the layout type `calc`.

`docs/onboarding.md` goes in this commit: the repo's commit hook (`.claude/hooks/onboarding-check.mjs`) stops a new widget type that setup doesn't know about.

- [ ] **Step 1: Write the failing test**, at the end of `test/layout.test.js`

Save the diff below as `change.diff` in your scratch folder and run `git apply <path>/change.diff`, or make the same edits by hand.

```diff
diff --git a/test/layout.test.js b/test/layout.test.js
index 72d43fb..1afd606 100644
--- a/test/layout.test.js
+++ b/test/layout.test.js
@@ -887,3 +887,25 @@ test('a tab’s own layout copies stacks with new ids; copyById finds stacked co
   assert.notEqual(z.items[0].id, notes.id);
   assert.equal(z.front, z.items[0].id);
 });
+
+test('Calculator: its limits, and a place that costs no other type its own', () => {
+  assert.equal(TYPES.calc.max, 2);
+  assert.deepEqual(TYPES.calc.min, [2, 4]);
+  assert.equal(prefsSection('calc'), null);
+  assert.equal(TYPES.calc.clean({ mode: 'cash' }).mode, 'cash');
+  assert.equal(byType(defaultLayout(legacy())).calc, undefined);
+
+  const empty = () => ({ cols: COLS, rows: ROWS, widgets: [] });
+  const alone = byType({ widgets: placeDefaults(empty(), ['clock', 'calc', 'tiles']) });
+  assert.deepEqual([alone.calc.x, alone.calc.y, alone.calc.h], [0, alone.clock.h, 5]);
+
+  // Every set of types setup can pick.
+  const all = Object.keys(TYPES).filter(t => t !== 'tiles' && t !== 'calc');
+  for (let bits = 0; bits < 1 << all.length; bits++) {
+    const types = ['tiles', ...all.filter((t, i) => bits & (1 << i))];
+    const columns = widgets => widgets.filter(p => !['calc', 'tiles', 'search'].includes(p.type)).map(p => `${p.type}:${p.x}`).join();
+    const after = placeDefaults(empty(), [...types, 'calc']);
+    assert.equal(columns(after), columns(placeDefaults(empty(), types)), types.join());
+    for (const p of after) assert.ok(p.y + p.h <= ROWS && p.h >= TYPES[p.type].min[1], p.type);
+  }
+});
```

- [ ] **Step 2: Run it to see it fail**

Run: `node --test test/layout.test.js`
Expected: FAIL, `Cannot read properties of undefined (reading 'max')`.

- [ ] **Step 3: Write `js/calc-keypad.js`**

```js
// The Calculator's keypad: a display that is a text field, so the keyboard, paste and the caret
// work, with the last sum (or what the one being typed comes to) above it, and the keys.

import { el, icon } from './ui.js';
import { evaluate, startsWithAns, shownNumber, plainNumber, MAX_SUM } from './sums.js';

const KEYS = [
  ['(', ')', '^', '√'],
  ['AC', '⌫', '%', '÷'],
  ['7', '8', '9', '×'],
  ['4', '5', '6', '−'],
  ['1', '2', '3', '+'],
  ['±', '0', '.', '='],
];
const NAMES = {
  '(': 'Open bracket', ')': 'Close bracket', '^': 'To the power of', '√': 'Square root', AC: 'Clear', '⌫': 'Delete', '%': 'Percent',
  '÷': 'Divide', '×': 'Times', '−': 'Minus', '+': 'Plus', '±': 'Change sign', '.': 'Point', '=': 'Equals',
};
const TYPED = { '*': '×', '/': '÷', '-': '−' };
const STARTS_ANEW = /^[\d.(√]/;   // after a result, these begin another sum and the rest carry on

// state: { text, sum, value }: the display, the sum above it, and the full result the display
// begins with (or null). onChange(state) after every change; commit() when a sum is finished.
export function mountKeypad(state, { onChange, commit }) {
  let { text, sum, value } = state;

  const above = el('div', { class: 'calc-above', 'aria-live': 'polite' });
  const display = el('input', {
    class: 'calc-display', type: 'text', inputMode: 'decimal', autocomplete: 'off', spellcheck: false, maxLength: MAX_SUM, 'aria-label': 'Sum', placeholder: '0',
  });
  const copyButton = el('button', { type: 'button', class: 'icon-btn calc-copy', title: 'Copy the result', 'aria-label': 'Copy the result', onclick: copy }, icon('copy', 15));
  const keys = el('div', { class: 'calc-keys' }, KEYS.flatMap((row, i) => row.map(key => el('button', {
    type: 'button', text: key, 'aria-label': NAMES[key] ?? null,
    class: `calc-key${i ? '' : ' calc-extra'}${/[\d.±]/.test(key) ? '' : key === '=' ? ' calc-equals' : ' calc-op'}`,
    onclick: () => press(key),
  }))));
  // The display keeps the focus, and its caret, when a key is clicked.
  keys.addEventListener('pointerdown', e => e.preventDefault());
  const root = el('div', { class: 'calc-pad' }, el('div', { class: 'calc-screen' }, el('div', { class: 'calc-line' }, above, copyButton), display), keys);

  const ans = () => (value === null ? null : { text: shownNumber(value), value });
  const standing = () => value !== null && display.value === shownNumber(value);   // a result, untouched

  // What the sum being typed comes to, or null.
  function preview() {
    const r = evaluate(display.value, ans());
    return r?.operations && Number.isFinite(r.value) ? r.value : null;
  }

  function draw() {
    const done = standing();
    const now = done ? null : preview();
    above.textContent = done ? sum : now === null ? '' : `= ${shownNumber(now)}`;
    above.title = above.textContent;
    copyButton.disabled = !done && now === null;
    display.classList.toggle('long', display.value.length > 12);
    display.classList.toggle('longer', display.value.length > 20);
  }

  function changed() {
    if (!startsWithAns(display.value, ans())) value = null;
    if (!standing()) sum = '';
    text = display.value;
    draw();
    onChange({ text, sum, value });
  }

  function clear() {
    display.value = '';
    value = null;
  }

  function insert(added) {
    const atEnd = display.selectionStart === display.value.length;
    if (standing() && atEnd && STARTS_ANEW.test(added)) clear();
    const { selectionStart: from, selectionEnd: to } = display;
    if (display.value.length - (to - from) + added.length > MAX_SUM) return;
    display.setRangeText(added, from, to, 'end');
    display.scrollLeft = display.scrollWidth;
    changed();
  }

  function erase() {
    if (standing()) clear();
    else {
      const { selectionStart: from, selectionEnd: to } = display;
      display.setRangeText('', from === to ? Math.max(0, from - 1) : from, to, 'end');
    }
    changed();
  }

  // The result's sign, or that of the number at the caret: its own minus goes, or it gets one.
  function negate() {
    if (standing()) {
      value = -value + 0;
      display.value = shownNumber(value);
      sum = '';
      changed();
      return;
    }
    const all = display.value;
    const caret = display.selectionStart;
    const number = [...all.matchAll(/[\d.][\d.,]*/g)].findLast(m => m.index <= caret && caret <= m.index + m[0].length);
    if (!number) return;
    const at = number.index;
    const own = /(?:^|[-−+*/×÷^(√])\s*[-−]$/.test(all.slice(0, at));
    if (own) display.setRangeText('', at - 1, at, 'preserve');
    else display.setRangeText('−', at, at, 'preserve');
    const moved = caret + (own ? -1 : 1);
    display.setSelectionRange(moved, moved);
    changed();
  }

  function refuse(message) {
    above.textContent = message;
    display.classList.remove('calc-shake');
    void display.offsetWidth;   // so the animation runs again
    display.classList.add('calc-shake');
  }

  function equals() {
    if (standing() || !display.value.trim()) return;
    const r = evaluate(display.value, ans());
    if (!r) return refuse('Not a complete sum');
    if (!Number.isFinite(r.value)) return refuse(r.byZero ? 'Can’t divide by 0' : 'No answer');
    sum = `${display.value.trim()} =`;
    value = r.value + 0;
    display.value = shownNumber(value);
    display.setSelectionRange(display.value.length, display.value.length);
    text = display.value;
    draw();
    onChange({ text, sum, value });
    commit();
  }

  function press(key) {
    display.focus({ preventScroll: true });
    if (key === 'AC') {
      clear();
      changed();
    } else if (key === '⌫') erase();
    else if (key === '±') negate();
    else if (key === '=') equals();
    else insert(key);
  }

  async function copy() {
    const v = standing() ? value : preview();
    if (v === null) return;
    try {
      await navigator.clipboard.writeText(plainNumber(v));
      copyButton.replaceChildren(icon('check', 15));
      setTimeout(() => copyButton.replaceChildren(icon('copy', 15)), 1200);
    } catch {
      refuse('Couldn’t copy');
    }
  }

  display.addEventListener('beforeinput', e => {
    if (e.inputType !== 'insertText' || !e.data || e.isComposing) return;
    e.preventDefault();
    insert(TYPED[e.data] ?? e.data);
  });
  display.addEventListener('paste', e => {
    e.preventDefault();
    insert((e.clipboardData?.getData('text') ?? '').replace(/\s+/g, ' ').trim());
  });
  display.addEventListener('input', changed);
  display.addEventListener('keydown', e => {
    if (e.isComposing) return;
    if (e.key === 'Enter' || e.key === '=') {
      e.preventDefault();
      equals();
    } else if (e.key === 'Backspace' && standing() && display.selectionStart === display.selectionEnd) {
      e.preventDefault();
      erase();
    } else if (e.key === 'Escape' && display.value) {
      e.preventDefault();
      press('AC');
    }
  });
  display.addEventListener('animationend', () => display.classList.remove('calc-shake'));

  display.value = text;
  if (value !== null && !startsWithAns(text, ans())) value = null;
  draw();
  return { root };
}
```

- [ ] **Step 4: Write `js/calc-widget.js`**

```js
// Calculator widget (type `calc`): a keypad (calc-keypad.js) and seven financial modes, each a form
// that recalculates as you type. The maths is in finance.js and sums.js. The title is a menu of the
// modes. Every copy keeps its own numbers in its settings.

import { el, icon, showMenu } from './ui.js';
import { copyById } from './layout.js';
import { evaluate, plainNumber } from './sums.js';
import {
  RULES, MAX_FLOWS, margin, daysBetween, simpleInterest, solveLoan, amortize, cashFlow, convertRate, solveFor, setValue,
  formatNumber, cleanCalc, isDate,
} from './finance.js';
import { mountKeypad } from './calc-keypad.js';

const NAMES = {
  comp: 'Keypad', cost: 'Margin', days: 'Days', smpl: 'Simple interest', cmpd: 'Compound', cnvr: 'Convert', amrt: 'Amortization', cash: 'Cash flow',
};
const MENU = [
  ['Everyday', ['comp', 'cost', 'days']],
  ['Interest', ['smpl', 'cmpd', 'cnvr']],
  ['Loans and investing', ['amrt', 'cash']],
];
const SAY_MS = 500;   // results are read out once typing pauses this long
const SIGNS = 'Money you pay out is negative';

const TEXTS = {
  invalid: 'That isn’t a number',
  sell0: 'A margin needs a selling price above 0',
  margin100: 'The margin has to be under 100%',
  outside: 'That’s outside 1901 to 2099',
  never: 'These payments never reach that value',
  norate: 'No rate fits these numbers',
  none: 'No answer',
  order: 'From can’t be after To',
  signs: 'Present value and payment need opposite signs',
  irrsigns: 'IRR needs money both in and out',
  noirr: 'No IRR for these flows',
};

function rangeText({ min, max, above, whole }) {
  const n = v => formatNumber(v, 'count');
  const from = above !== undefined ? `above ${n(above)}` : min !== undefined ? `${n(min)} or more` : '';
  const limits = min !== undefined && max !== undefined ? `${n(min)} to ${n(max)}` : [from, max !== undefined && `up to ${n(max)}`].filter(Boolean).join(', ');
  return [whole && 'a whole number', limits].filter(Boolean).join(', ') || 'out of range';
}

// ctx.preview: drawn in the Layout mode tray's preview, where nothing is saved.
export function mountCalc(root, store, copy, ctx = {}) {
  const saved = () => cleanCalc(copyById(store.get(), copy.id)?.settings);
  let v = saved();        // the numbers as they stand; NaN is a field that can't be read
  let good = v;           // the same with every field readable: what's saved
  let dirty = false;

  const title = el('span');
  const modeButton = el('button', { type: 'button', class: 'calc-mode', 'aria-haspopup': 'menu', onclick: openModes }, icon('calculator', 18), title, icon('caret', 16));
  const body = el('div', { class: 'calc-body' });
  const spoken = el('div', { class: 'calc-spoken', 'aria-live': 'polite' });
  const section = el('section', { class: 'widget widget-calc' }, el('h2', { class: 'widget-head' }, modeButton), body, spoken);
  root.append(section);

  function openModes() {
    const r = modeButton.getBoundingClientRect();
    showMenu(r.left, r.bottom + 4, MENU.flatMap(([heading, modes]) => [
      { heading },
      ...modes.map(mode => ({
        label: NAMES[mode], checked: v.mode === mode,
        action: () => {
          v = { ...good, mode };
          changed();
          save();
          build();
          (body.querySelector('input') ?? modeButton).focus({ preventScroll: true });
        },
      })),
    ]));
  }

  // ---- saving ----

  // `next` with what can't be read (NaN) as it last was.
  const readable = (next, old) => {
    if (typeof next === 'number') return Number.isNaN(next) ? (typeof old === 'number' ? old : null) : next;
    if (Array.isArray(next)) return next.map((x, i) => readable(x, old?.[i]));
    if (next && typeof next === 'object') return Object.fromEntries(Object.entries(next).map(([k, x]) => [k, readable(x, old?.[k])]));
    return next;
  };

  function changed() {
    good = readable(v, good);
    dirty = true;
  }

  // Saving tells every widget on the page, so it waits for a field to be left, Enter or a button.
  function save() {
    if (!dirty || ctx.preview) return;
    dirty = false;
    store.update(s => {
      const own = copyById(s, copy.id);
      if (own) own.settings = structuredClone(good);
    }, ['prefs']);
  }

  // ---- fields ----

  let fields = [];     // the shown form's: { draw() }
  let results = () => {};   // works the form out and draws it

  let sayTimer = 0;
  function refresh() {
    results();
    for (const f of fields) f.draw();
    clearTimeout(sayTimer);
    sayTimer = setTimeout(() => {
      spoken.textContent = [...body.querySelectorAll('[data-say]')].filter(n => !n.hidden && n.textContent !== '—').map(n => `${n.dataset.say} ${n.value ?? n.textContent}`.trim()).join(', ');
    }, SAY_MS);
  }

  function edit(group, next, { keep = false } = {}) {
    v = { ...v, [group]: next };
    changed();
    refresh();
    if (keep) save();
  }

  // The number in a field's text: null when empty, NaN when it can't be read.
  function read(text) {
    if (!text.trim()) return null;
    const value = evaluate(text)?.value;
    return Number.isFinite(value) && Math.abs(value) <= 1e15 ? value + 0 : NaN;
  }

  // before: what goes between the label and the control, so the controls line up on the right.
  const line = (label, before, control, ...after) => el('div', { class: 'calc-row' }, el('label', { class: 'calc-label', text: label, htmlFor: control.id }), before, control, ...after);
  let ids = 0;
  const idFor = key => `calc-${copy.id}-${key}-${ids++}`;

  // The = button that makes a value the solved one.
  function solveButton(group, key, label, result) {
    const button = el('button', {
      type: 'button', class: 'calc-solve', text: '=', title: `Work out ${label}`, 'aria-label': `Work out ${label}`,
      onclick: () => edit(group, solveFor(good[group], key, result()), { keep: true }),
    });
    fields.push({
      draw() {
        button.setAttribute('aria-pressed', String(v[group].solve === key));
        button.disabled = group === 'days' && v.days.year === '360' && key !== 'days';
      },
    });
    return button;
  }

  // A number field. get and set default to v[group][key]. sign: it has a ± button. solve: () => the
  // solved value, for a group with one.
  function numberRow(label, group, key, kind, {
    sign = kind === 'money', solve = null, button = !!solve, get = () => v[group][key],
    set = (value, opts) => edit(group, setValue(group, v[group], key, value), opts), bare = false,
  } = {}) {
    const solved = () => !!solve && v[group].solve === key;
    const value = () => (solved() ? solve() : get());
    const input = el('input', { class: 'calc-num', type: 'text', id: idFor(key), inputMode: 'decimal', autocomplete: 'off', spellcheck: false, maxLength: 200 });
    let typing = false;   // typed in since it got the focus
    const draw = () => {
      input.classList.toggle('solved', solved());
      if (solved()) input.dataset.say = label;
      else delete input.dataset.say;
      if (typing) {
        input.setAttribute('aria-invalid', String(Number.isNaN(get())));
        return;
      }
      const now = value();
      if (Number.isNaN(now)) return;   // the text that can't be read stays
      input.setAttribute('aria-invalid', 'false');
      input.value = now === null ? (solved() ? '—' : '') : document.activeElement === input ? plainNumber(now) : formatNumber(now, kind);
    };
    const leave = () => {
      typing = false;
      draw();
      save();
    };
    input.addEventListener('focus', () => {
      draw();
      input.select();
    });
    input.addEventListener('input', () => {
      typing = true;
      set(read(input.value));
    });
    input.addEventListener('blur', leave);
    input.addEventListener('keydown', e => {
      if (e.key !== 'Enter' || e.isComposing) return;
      leave();
      input.select();
    });
    fields.push({ draw });
    if (bare) return el('label', { class: 'calc-small' }, el('span', { text: label }), input);
    return line(label,
      sign && el('button', {
        type: 'button', class: 'calc-sign', text: '±', title: 'Change sign', 'aria-label': `Change the sign of ${label}`,
        onclick: () => {
          typing = false;
          if (value()) set(-value(), { keep: true });
        },
      }),
      input,
      button && solveButton(group, key, label, solve));
  }

  // One of a few choices, as chips.
  const choice = (label, options, get, set) => {
    const chips = options.map(([value, text]) => el('button', { type: 'button', class: 'sp-chip', text, onclick: () => set(value) }));
    fields.push({ draw: () => chips.forEach((chip, i) => chip.setAttribute('aria-pressed', String(options[i][0] === get()))) });
    return el('div', { class: 'calc-choice', role: 'group', 'aria-label': label }, el('span', { class: 'calc-label', text: label }), el('div', { class: 'sp-chips' }, chips));
  };

  // Results under the form: { key: label } → draw({ key: text }).
  function resultList(labels) {
    const cells = Object.fromEntries(Object.entries(labels).map(([key, label]) => [key, { label: el('dt', { text: label }), value: el('dd', { dataset: { say: label } }) }]));
    const list = el('dl', { class: 'calc-results' }, Object.values(cells).map(c => el('div', {}, c.label, c.value)));
    return { list, cells, show: texts => Object.entries(texts).forEach(([key, text]) => { cells[key].value.textContent = text; }) };
  }

  const note = () => el('p', { class: 'calc-note', dataset: { say: '' }, hidden: true });
  const tell = (node, message) => {
    node.textContent = message ?? '';
    node.hidden = !message;
  };
  const signNote = () => el('p', { class: 'widget-note', text: SIGNS });

  // A problem in words. labels: what the form calls its fields.
  function words(problem, labels) {
    if (!problem) return null;
    const { code, key, at } = problem;
    if (code === 'empty') return `Fill in ${labels[key] ?? key}`;
    if (code === 'range') {
      const { rate = RULES[key] } = labels.rules ?? {};
      return `${labels[key] ?? key}: ${rangeText(key === 'rate' ? rate : RULES[key])}`;
    }
    if (code === 'paidoff') return `Paid off by payment ${formatNumber(at, 'count')}. Pick an earlier one`;
    return TEXTS[code] ?? TEXTS.none;
  }

  // ---- the modes: each returns its form and sets `results` ----

  const FORMS = {
    cost() {
      const labels = { cost: 'Cost', sell: 'Selling price', margin: 'Margin %' };
      let r;
      const solve = () => r.value;
      const out = resultList({ profit: 'Profit', markup: 'Markup %' });
      const message = note();
      results = () => {
        r = margin(v.cost);
        out.show({ profit: formatNumber(r.profit), markup: formatNumber(r.markup, 'rate') });
        tell(message, words(r.problem, labels));
      };
      return [
        numberRow(labels.cost, 'cost', 'cost', 'money', { sign: false, solve }),
        numberRow(labels.sell, 'cost', 'sell', 'money', { sign: false, solve }),
        numberRow(labels.margin, 'cost', 'margin', 'rate', { solve }),
        out.list, message,
      ];
    },

    days() {
      const labels = { start: 'Start date', end: 'End date', days: 'Days', span: 'Days' };
      let r;
      const solve = () => r.value;
      const weekday = day => new Date(`${day}T00:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' });
      const dateRow = key => {
        const input = el('input', { class: 'calc-num calc-date', type: 'date', id: idFor(key), min: '1901-01-01', max: '2099-12-31' });
        const day = el('span', { class: 'calc-weekday' });
        const solved = () => v.days.solve === key;
        input.addEventListener('input', () => edit('days', setValue('days', v.days, key, isDate(input.value) ? input.value : null)));
        input.addEventListener('blur', () => {
          draw();
          save();
        });
        const draw = () => {
          const now = solved() ? r.value : v.days[key];
          input.classList.toggle('solved', solved());
          if (solved()) input.dataset.say = labels[key];
          else delete input.dataset.say;
          // While it's being typed in, a date field that isn't whole yet must not be emptied.
          if (document.activeElement !== input || solved()) input.value = now ?? '';
          day.textContent = now ? weekday(now) : '';
        };
        fields.push({ draw });
        return line(labels[key], day, input, solveButton('days', key, labels[key], solve));
      };
      const message = note();
      results = () => {
        r = daysBetween(v.days);
        tell(message, words(r.problem, labels));
      };
      return [
        dateRow('start'), dateRow('end'),
        numberRow(labels.days, 'days', 'days', 'count', { solve }),
        choice('Year', [['calendar', 'Calendar'], ['360', '360 days']], () => v.days.year, year => {
          const own = year === '360' ? solveFor(good.days, 'days', r.value) : good.days;
          edit('days', { ...own, year }, { keep: true });
        }),
        message,
      ];
    },

    smpl() {
      const labels = { days: 'Days', rate: 'Yearly rate %', pv: 'Present value' };
      const out = resultList({ interest: 'Interest', total: 'Total' });
      const message = note();
      results = () => {
        const r = simpleInterest(v.simple);
        out.show({ interest: formatNumber(r.interest), total: formatNumber(r.total) });
        tell(message, words(r.problem, labels));
      };
      return [
        numberRow(labels.days, 'simple', 'days', 'count'),
        numberRow(labels.rate, 'simple', 'rate', 'rate'),
        numberRow(labels.pv, 'simple', 'pv', 'money'),
        choice('Year', [[365, '365 days'], [360, '360 days']], () => v.simple.year, year => edit('simple', { ...good.simple, year }, { keep: true })),
        out.list, message, signNote(),
      ];
    },

    cmpd() {
      const labels = { ...LOAN_LABELS, rules: { rate: { above: -100 * (v.loan.cy || 1) } } };
      let r;
      const solve = () => r.value;
      const message = note();
      results = () => {
        r = solveLoan(v.loan);
        labels.rules.rate.above = -100 * (v.loan.cy || 1);
        tell(message, r.several ? 'More than one rate fits; this is the one nearest 0' : words(r.problem, labels));
      };
      return [
        numberRow(labels.n, 'loan', 'n', 'count', { solve }),
        numberRow(labels.rate, 'loan', 'rate', 'rate', { solve }),
        numberRow(labels.pv, 'loan', 'pv', 'money', { solve }),
        numberRow(labels.pmt, 'loan', 'pmt', 'money', { solve }),
        numberRow(labels.fv, 'loan', 'fv', 'money', { solve }),
        ...loanTerms(), message, signNote(),
      ];
    },

    cnvr() {
      const labels = { cy: 'Compounded a year', rate: 'Rate' };
      let r;
      const message = note();
      results = () => {
        r = convertRate(v.convert);
        const { from, n } = v.convert;
        labels.rate = from === 'apr' ? 'Nominal rate (APR) %' : 'Effective rate (EFF) %';
        labels.rules = { rate: { above: from === 'apr' ? -100 * (n || 1) : -100 } };
        tell(message, words(r.problem, labels));
      };
      const rate = (label, from) => numberRow(label, 'convert', from, 'rate', {
        get: () => (v.convert.from === from ? v.convert.rate : r[from]),
        set: (value, opts) => edit('convert', { ...v.convert, rate: value, from }, opts),
      });
      return [
        numberRow(labels.cy, 'convert', 'n', 'count'),
        rate('Nominal rate (APR) %', 'apr'), rate('Effective rate (EFF) %', 'eff'), message,
      ];
    },

    amrt() {
      const labels = { ...LOAN_LABELS, from: 'From payment', to: 'To payment', rules: { rate: {} } };
      const out = resultList({ balance: 'Balance', interest: 'Interest', principal: 'Principal', totalInterest: 'Interest', totalPrincipal: 'Principal' });
      let solved;
      const solve = () => solved.value;
      const message = note();
      results = () => {
        solved = solveLoan(v.loan);
        labels.rules.rate = { above: -100 * (v.loan.cy || 1) };
        const { from, to } = v.range;
        const r = amortize(v.loan, from, to);
        const n = value => (value ? formatNumber(value, 'count') : '…');
        const names = {
          balance: `Balance after payment ${n(to)}`, interest: `Interest in payment ${n(from)}`, principal: `Principal in payment ${n(from)}`,
          totalInterest: `Interest, ${n(from)} to ${n(to)}`, totalPrincipal: `Principal, ${n(from)} to ${n(to)}`,
        };
        for (const [key, name] of Object.entries(names)) {
          out.cells[key].label.textContent = name;
          out.cells[key].value.dataset.say = name;
          out.cells[key].value.textContent = formatNumber(r[key]);
        }
        tell(message, words(r.problem, labels));
      };
      return [
        numberRow(labels.rate, 'loan', 'rate', 'rate', { solve, button: false }),
        numberRow(labels.pv, 'loan', 'pv', 'money', { solve, button: false }),
        numberRow(labels.pmt, 'loan', 'pmt', 'money', { solve, button: false }),
        numberRow(labels.from, 'range', 'from', 'count'),
        numberRow(labels.to, 'range', 'to', 'count'),
        ...loanTerms(), out.list, message, signNote(),
      ];
    },

    cash() {
      const labels = { rate: 'Rate per period %', rules: { rate: RULES.period } };
      const out = resultList({ npv: 'NPV', irr: 'IRR %', payback: 'Payback, in periods', nfv: 'NFV' });
      const message = note();
      const irrMessage = note();
      results = () => {
        const r = cashFlow(v.cash);
        out.show({
          npv: formatNumber(r.npv), nfv: formatNumber(r.nfv), irr: formatNumber(r.irr, 'rate'),
          payback: r.payback === null && !r.problem ? 'Not paid back' : formatNumber(r.payback, 'count'),
        });
        tell(message, words(r.problem, labels));
        tell(irrMessage, r.several ? 'More than one IRR; this is the one nearest 0' : words(r.irrProblem, labels));
      };
      const setFlows = flows => edit('cash', { ...v.cash, flows });
      const add = () => {
        if (v.cash.flows.length >= MAX_FLOWS) return;
        setFlows([...v.cash.flows, null]);
        save();
        build();
        body.querySelector(`[data-flow="${v.cash.flows.length - 1}"]`)?.focus();
      };
      const rows = v.cash.flows.map((_, k) => {
        const row = numberRow(k ? `CF${k}` : 'CF0 (now)', 'cash', `flow${k}`, 'money', {
          get: () => v.cash.flows[k],
          set: (value, opts) => edit('cash', { ...v.cash, flows: v.cash.flows.map((f, i) => (i === k ? value : f)) }, opts),
        });
        const input = row.querySelector('input');
        input.dataset.flow = String(k);
        input.addEventListener('keydown', e => {
          if (e.key !== 'Enter' || e.isComposing) return;
          const next = body.querySelector(`[data-flow="${k + 1}"]`);
          if (next) next.focus();
          else add();
        });
        row.append(k ? el('button', {
          type: 'button', class: 'icon-btn calc-remove', title: `Remove CF${k}`, 'aria-label': `Remove CF${k}`,
          onclick: () => {
            v = { ...good };
            setFlows(v.cash.flows.filter((f, i) => i !== k));
            save();
            build();
          },
        }, icon('x', 14)) : el('span', { class: 'calc-remove' }));
        return row;
      });
      const full = v.cash.flows.length >= MAX_FLOWS;
      return [
        numberRow(labels.rate, 'cash', 'rate', 'rate'), ...rows,
        el('button', { type: 'button', class: 'btn calc-add', disabled: full, title: full ? `Up to ${MAX_FLOWS}` : null, onclick: add }, icon('plus', 14), 'Add'),
        out.list, message, irrMessage, signNote(),
      ];
    },
  };

  const LOAN_LABELS = {
    n: 'Payments (n)', rate: 'Yearly rate %', pv: 'Present value', pmt: 'Payment', fv: 'Future value', py: 'Payments a year', cy: 'Compounded a year',
  };
  const loanTerms = () => [
    el('div', { class: 'calc-terms' },
      numberRow(LOAN_LABELS.py, 'loan', 'py', 'count', { bare: true }),
      numberRow(LOAN_LABELS.cy, 'loan', 'cy', 'count', { bare: true })),
    choice('Paid at', [[false, 'End'], [true, 'Start']], () => v.loan.begin, begin => edit('loan', { ...good.loan, begin }, { keep: true })),
  ];

  // ---- drawing ----

  function build() {
    v = good;
    title.textContent = NAMES[v.mode];
    modeButton.setAttribute('aria-label', `Calculator: ${NAMES[v.mode]}. Change mode`);
    section.dataset.mode = v.mode;
    fields = [];
    results = () => {};
    if (v.mode === 'comp') {
      const pad = mountKeypad(v.keypad, {
        onChange: keypad => {
          v = { ...v, keypad };
          changed();
        },
        commit: save,
      });
      pad.root.addEventListener('focusout', save);
      body.replaceChildren(pad.root);
      return;
    }
    const form = FORMS[v.mode]();
    body.replaceChildren(el('div', { class: 'calc-form' }, form));
    refresh();
  }

  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  // Changed elsewhere (a backup restored, another tab): drawn again, unless it's being typed in.
  const unsubscribe = store.subscribe(() => {
    if (dirty || section.contains(document.activeElement)) return;
    const next = saved();
    if (same(next, good)) return;
    good = next;
    build();
  }, ['prefs']);

  const onHide = () => {
    if (document.visibilityState === 'hidden') save();
  };
  document.addEventListener('visibilitychange', onHide);
  build();

  return {
    destroy() {
      clearTimeout(sayTimer);
      unsubscribe();
      document.removeEventListener('visibilitychange', onHide);
      save();
    },
  };
}
```

- [ ] **Step 5: Add the type, its words, icon, preloads and setup entry**

Save the diff below as `change.diff` in your scratch folder and run `git apply <path>/change.diff`, or make the same edits by hand.

```diff
diff --git a/docs/onboarding.md b/docs/onboarding.md
index 092b583..3fbf5a1 100644
--- a/docs/onboarding.md
+++ b/docs/onboarding.md
@@ -55,7 +55,8 @@ Details per step:
   column is full they go in the other column (Timers first, then Google Calendar), and when both
   are, setup says there's no room.
   The Economic calendar goes under Markets, and the same way into the clock column when its own
-  is full. Once something was arranged by hand, a tick adds a copy where it fits (or
+  is full. The Calculator goes last, at the end of the first column with room, so it never moves
+  another widget out. Once something was arranged by hand, a tick adds a copy where it fits (or
   where the biggest widget makes room by shrinking, as the Layout mode tray does) and an untick
   removes it; nothing else moves. Setup works on the layout of the tab you're on.
 - **Connect:** search engines (one always stays on), the Weather city (a type-ahead box: matches list
@@ -84,7 +85,7 @@ Throughout:
 | Clock: name, 24/12-hour | Name |
 | Theme, accent, background (ASCII, plain, picture) | Look |
 | Tiles from history, the bookmarks bar, Speed Dial 2, a backup | Sites |
-| Every widget type: Clock, Weather, Search bar, Tasks, Google Calendar, Notes, Timers, Markets, Economic calendar, GitHub, Sports, Website, Claude, Marvel (Tiles always on) | Widgets |
+| Every widget type: Clock, Weather, Search bar, Tasks, Google Calendar, Notes, Timers, Calculator, Markets, Economic calendar, GitHub, Sports, Website, Claude, Marvel (Tiles always on) | Widgets |
 | Layout mode: drag, resize, swap, remove, the tray and its previews | Arrange, Moves |
 | Widget stacks (a tip: drop onto another's middle) | Arrange |
 | Search bar engines (Google, Claude, ChatGPT, Gemini) | Connect |
@@ -107,6 +108,7 @@ Throughout:
 | What's in Tasks, Notes, Timers and Marvel | Used, not configured (an empty Timers says so and has Add one) |
 | Clock faces, tile style and size, plain background colour, blur and dim | Taste, adjusted later in Preferences |
 | Markets segments and order, GitHub parts, Sports F1 sessions, Website zoom | Each widget's ✎ or its group in Preferences |
+| Calculator modes and their numbers | Each mode starts with an example, and its title is the menu of modes |
 | Economic calendar markets and importance | Its ✎; the defaults (every market, High and Medium) work on day one |
 | The sidebar, Preferences search | Found from the top bar |
 
diff --git a/js/layout.js b/js/layout.js
index b85a384..99abd51 100644
--- a/js/layout.js
+++ b/js/layout.js
@@ -11,6 +11,7 @@ import { SHOWS as MARVEL_SHOWS } from './marvel.js';
 import { cleanWeather } from './weather.js';
 import { cleanEcon, marketsSummary } from './econ.js';
 import { cleanGcal } from './gcal.js';
+import { cleanCalc } from './finance.js';
 
 export const COLS = 12;
 export const ROWS = 12;
@@ -117,6 +118,12 @@ export const TYPES = {
     defaults: () => ({ show: 'next' }),
     clean: s => ({ show: str(s.show, 'next').slice(0, 40) || 'next' }),
   },
+  // mode: the keypad or a financial mode; the rest is each one's numbers (finance.js).
+  calc: {
+    label: 'Calculator', icon: 'calculator', size: [3, 5], min: [2, 4], max: 2, prefs: null,
+    defaults: () => cleanCalc({}),
+    clean: s => cleanCalc(s),
+  },
 };
 
 // ---- GitHub parts ----
@@ -337,7 +344,7 @@ export const stackOrder = widgets => [...widgets].sort((a, b) => a.y - b.y || a.
 
 // The clock column, top to bottom. Marvel goes here: the other column's four minimums already
 // take all 12 rows.
-const NEAR = { clock: 4, weather: 4, gcal: 5, countdown: 3, tasks: 4, notes: 4, claude: 2, marvel: 6 };
+const NEAR = { clock: 4, weather: 4, gcal: 5, countdown: 3, tasks: 4, notes: 4, claude: 2, marvel: 6, calc: 5 };
 const FAR = { markets: 5, econ: 5, github: 7, sports: 5, website: 6 };   // the other column
 // Types that came after both columns' minimums filled all 12 rows: one goes in the other column
 // when its own is full, and is left out when both are. The first moves first, so Weather keeps
@@ -345,9 +352,11 @@ const FAR = { markets: 5, econ: 5, github: 7, sports: 5, website: 6 };   // the
 const SPARE = ['countdown', 'gcal', 'weather', 'econ'];
 const fitsColumn = types => types.reduce((n, t) => n + TYPES[t].min[1], 0) <= ROWS;
 
-// The types each column takes: a spare that doesn't fit in its own column moves to the other.
+// The types each column takes: a spare that doesn't fit in its own column moves to the other. The
+// calculator goes last, at the end of the first column with room, so it never costs another type
+// its place.
 function columns(types) {
-  const near = Object.keys(NEAR).filter(t => types.includes(t));
+  const near = Object.keys(NEAR).filter(t => t !== 'calc' && types.includes(t));
   const far = Object.keys(FAR).filter(t => types.includes(t));
   for (const [own, other] of [[near, far], [far, near]]) {
     for (const t of SPARE.filter(s => own.includes(s))) {
@@ -356,6 +365,7 @@ function columns(types) {
       if (fitsColumn([...other, t])) other.push(t);
     }
   }
+  if (types.includes('calc')) [near, far].find(col => fitsColumn([...col, 'calc']))?.push('calc');
   return { near, far };
 }
 
diff --git a/js/onboarding.js b/js/onboarding.js
index 89d062b..861a3e7 100644
--- a/js/onboarding.js
+++ b/js/onboarding.js
@@ -33,12 +33,12 @@ const PRETICK = 6;   // most visited sites ticked to start with, when the group
 const ACCENTS = ['#d97757', '#2563eb', '#10a37f', '#8b5cf6', '#e5484d', '#f5a524'];
 const THEMES = [['auto', 'Auto', 'auto'], ['light', 'Light', 'sun'], ['dark', 'Dark', 'moon'], ['blue', 'Blue', 'drop'], ['github', 'GitHub', 'branch']];
 const BACKGROUNDS = [['ascii', 'ASCII'], ['none', 'Plain'], ['image', 'Image']];
-const NEAR = ['clock', 'weather', 'gcal', 'countdown', 'tasks', 'notes', 'claude', 'marvel'];   // the clock column (layout.js)
+const NEAR = ['clock', 'weather', 'gcal', 'countdown', 'tasks', 'notes', 'claude', 'marvel', 'calc'];   // the clock column (layout.js)
 // The widgets setup offers, in its order, with their taglines. Keep it a literal: the commit check
 // (.claude/hooks/onboarding-check.mjs) reads these keys as the types setup offers.
 const WIDGETS = {
   clock: ABOUT.clock.tagline, weather: ABOUT.weather.tagline, search: ABOUT.search.tagline, tasks: ABOUT.tasks.tagline,
-  gcal: ABOUT.gcal.tagline, notes: ABOUT.notes.tagline, countdown: ABOUT.countdown.tagline, markets: ABOUT.markets.tagline, econ: ABOUT.econ.tagline, github: ABOUT.github.tagline,
+  gcal: ABOUT.gcal.tagline, notes: ABOUT.notes.tagline, countdown: ABOUT.countdown.tagline, calc: ABOUT.calc.tagline, markets: ABOUT.markets.tagline, econ: ABOUT.econ.tagline, github: ABOUT.github.tagline,
   sports: ABOUT.sports.tagline, website: ABOUT.website.tagline, claude: ABOUT.claude.tagline,
   marvel: ABOUT.marvel.tagline,
 };
diff --git a/js/registry.js b/js/registry.js
index 0cc5bd7..6ab5786 100644
--- a/js/registry.js
+++ b/js/registry.js
@@ -17,6 +17,7 @@ import { mountWeather } from './weather-widget.js';
 import { mountCountdown } from './countdown-widget.js';
 import { mountEcon } from './econ-widget.js';
 import { mountGcal } from './gcal-widget.js';
+import { mountCalc } from './calc-widget.js';
 
 const MOUNTS = {
   clock: mountClock,
@@ -34,6 +35,7 @@ const MOUNTS = {
   countdown: mountCountdown,
   econ: mountEcon,
   gcal: mountGcal,
+  calc: mountCalc,
 };
 
 export const WIDGETS = Object.fromEntries(Object.entries(TYPES).map(([type, t]) => [type, { ...t, mount: MOUNTS[type] }]));
diff --git a/js/ui.js b/js/ui.js
index 820f96a..893bf48 100644
--- a/js/ui.js
+++ b/js/ui.js
@@ -113,6 +113,7 @@ const ICONS = {
   hourglass: '<path d="M6 3h12M6 21h12"/><path d="M7 3v2.5a5 5 0 0 0 2.4 4.27L12 11.5l2.6-1.73A5 5 0 0 0 17 5.5V3M7 21v-2.5a5 5 0 0 1 2.4-4.27L12 12.5l2.6 1.73A5 5 0 0 1 17 18.5V21"/>',
   stopwatch: '<circle cx="12" cy="13.5" r="7.5"/><path d="M12 13.5V10M10 2.5h4M12 2.5V6M18.5 6.5l1.5-1.5"/>',
   pause: '<path d="M9 5.5v13M15 5.5v13" stroke-width="2.6"/>',
+  calculator: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8.5 7h7M8.5 12h.01M12 12h.01M15.5 12h.01M8.5 16.5h.01M12 16.5h.01M15.5 16.5h.01"/>',
   more: '<circle cx="5.5" cy="12" r="1.3" fill="currentColor"/><circle cx="12" cy="12" r="1.3" fill="currentColor"/><circle cx="18.5" cy="12" r="1.3" fill="currentColor"/>',
 };
 
diff --git a/js/widget-about.js b/js/widget-about.js
index 648cd9f..9888d5f 100644
--- a/js/widget-about.js
+++ b/js/widget-about.js
@@ -62,4 +62,8 @@ export const ABOUT = {
     tagline: 'Timers, stopwatches and days to go',
     about: 'A timer for the oven, a stopwatch for a run, or the days to go until a date, like a trip or a birthday. ✎ lists them all and picks the one this copy shows; confetti and a notification when a timer or a date ends.',
   },
+  calc: {
+    tagline: 'Sums, loans and returns',
+    about: 'A keypad for sums, and forms for money: a loan or savings plan, how much of each payment is interest, what an investment returns, margins, simple interest, effective rates and days between dates. Pick one from its title.',
+  },
 };
diff --git a/newtab.html b/newtab.html
index 0ce462e..3b71be0 100644
--- a/newtab.html
+++ b/newtab.html
@@ -22,6 +22,7 @@
   <link rel="modulepreload" href="js/econ.js">
   <link rel="modulepreload" href="js/gcal.js">
   <link rel="modulepreload" href="js/countdown.js">
+  <link rel="modulepreload" href="js/finance.js">
   <link rel="modulepreload" href="js/ui.js">
   <link rel="modulepreload" href="js/chrome-api.js">
   <link rel="modulepreload" href="js/ask.js">
@@ -55,6 +56,9 @@
   <link rel="modulepreload" href="js/econ-card.js">
   <link rel="modulepreload" href="js/gcal-widget.js">
   <link rel="modulepreload" href="js/gcal-add.js">
+  <link rel="modulepreload" href="js/calc-widget.js">
+  <link rel="modulepreload" href="js/calc-keypad.js">
+  <link rel="modulepreload" href="js/sums.js">
   <link rel="modulepreload" href="js/stack-bar.js">
 </head>
 <body>
```

- [ ] **Step 6: Add the styles**

Save the diff below as `change.diff` in your scratch folder and run `git apply <path>/change.diff`, or make the same edits by hand.

```diff
diff --git a/css/newtab.css b/css/newtab.css
index 832c4fa..eb9432b 100644
--- a/css/newtab.css
+++ b/css/newtab.css
@@ -1081,6 +1081,95 @@ body.has-wallpaper .searchbar { background: color-mix(in srgb, var(--surface) 90
   .cd-fill { transition: none; }
 }
 
+/* ---------- Calculator (type calc) ---------- */
+
+.widget-root > .widget-calc { display: flex; flex-direction: column; overflow: hidden; }
+.calc-mode {
+  display: inline-flex; align-items: center; gap: 8px; min-width: 0; margin: -4px -6px; padding: 4px 6px; border: 0; border-radius: 8px;
+  background: none; color: inherit; font: inherit; cursor: pointer;
+}
+.calc-mode:hover { background: var(--hover); }
+:is(.calc-mode, .calc-key, .calc-solve, .calc-sign):focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
+.calc-mode > span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
+.calc-mode > .icon:last-child { margin-left: -4px; color: var(--muted); }
+.calc-body { flex: 1; min-height: 0; overflow: hidden auto; }
+.calc-spoken { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
+
+/* The keypad fills the widget; a short one drops the row of brackets, powers and roots. */
+.widget-calc[data-mode="comp"] .calc-body { container-type: size; }
+.calc-pad { height: 100%; display: flex; flex-direction: column; gap: 6px; }
+.calc-screen { flex: none; min-width: 0; }
+.calc-line { display: flex; align-items: center; justify-content: flex-end; gap: 4px; height: 20px; }
+.calc-above { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; text-align: right; font-size: 12.5px; color: var(--muted); font-variant-numeric: tabular-nums; }
+.calc-copy { flex: none; width: 22px; height: 22px; border-radius: 6px; }
+.calc-copy:disabled { visibility: hidden; }
+.calc-display {
+  width: 100%; padding: 0; border: 0; outline: 0; background: none; color: var(--text); font: inherit; font-size: 32px; font-weight: 300;
+  line-height: 1.2; letter-spacing: -0.02em; text-align: right; font-variant-numeric: tabular-nums;
+}
+.calc-display::placeholder { color: var(--muted); opacity: 0.6; }
+.calc-display.long { font-size: 24px; }
+.calc-display.longer { font-size: 18px; line-height: 2.13; }
+.calc-shake { animation: calc-shake 0.3s; }
+@keyframes calc-shake { 25% { transform: translateX(-5px); } 50% { transform: translateX(5px); } 75% { transform: translateX(-3px); } }
+.calc-keys { flex: 1; min-height: 0; display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); grid-auto-rows: minmax(20px, 1fr); gap: 4px; }
+.calc-key { min-width: 0; padding: 0; border: 0; border-radius: 8px; background: var(--hover); color: var(--text); font: inherit; font-size: 15px; cursor: pointer; }
+.calc-key:hover { background: color-mix(in srgb, var(--text) 14%, transparent); }
+.calc-key:active { background: color-mix(in srgb, var(--text) 22%, transparent); }
+.calc-op { color: var(--accent); background: none; }
+.calc-equals { background: var(--accent-soft); color: var(--accent); font-weight: 600; }
+.calc-equals:hover { background: color-mix(in srgb, var(--accent) 32%, transparent); }
+@container (max-height: 208px) { .calc-extra { display: none; } }
+@container (max-height: 190px) {
+  .calc-pad { gap: 2px; }
+  .calc-line { height: 16px; }
+  .calc-display, .calc-display.long { font-size: 20px; }
+  .calc-keys { gap: 2px; }
+  .calc-key { font-size: 13px; }
+}
+
+/* The financial modes: a label, a number, and its ± and = buttons. */
+.calc-form { display: flex; flex-direction: column; gap: 4px; container-type: inline-size; }
+.calc-row { display: flex; align-items: center; gap: 4px; }
+.calc-label { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12.5px; color: var(--muted); }
+.calc-num {
+  width: 46%; min-width: 0; padding: 4px 7px; border: 1px solid var(--border); border-radius: 7px; background: var(--hover); color: var(--text);
+  font: inherit; font-size: 13px; text-align: right; font-variant-numeric: tabular-nums;
+}
+.calc-num:focus { outline: 2px solid var(--accent); outline-offset: -2px; }
+.calc-num.solved { color: var(--accent); font-weight: 600; background: var(--accent-soft); border-color: transparent; }
+.calc-num[aria-invalid="true"] { border-color: var(--danger); }
+.calc-date { padding: 3px 4px; font-size: 12.5px; }
+.calc-weekday { flex: none; width: 26px; font-size: 11.5px; color: var(--muted); }
+.calc-solve, .calc-sign { flex: none; width: 24px; height: 24px; padding: 0; border: 0; border-radius: 6px; background: none; color: var(--muted); font: inherit; font-size: 14px; cursor: pointer; }
+.calc-solve:hover, .calc-sign:hover { background: var(--hover); color: var(--text); }
+.calc-solve[aria-pressed="true"] { color: var(--accent); background: var(--accent-soft); }
+.calc-solve:disabled { opacity: 0.35; cursor: default; }
+.calc-remove { flex: none; width: 24px; height: 24px; border-radius: 6px; }
+.calc-add { align-self: flex-start; padding: 3px 10px; font-size: 12.5px; }
+.calc-terms { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: 2px; }
+.calc-small { min-width: 0; font-size: 11.5px; color: var(--muted); }
+.calc-small > span { display: block; margin-bottom: 2px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
+.calc-small > .calc-num { width: 100%; }
+.calc-choice { display: flex; align-items: center; gap: 8px; margin-top: 2px; }
+.calc-results { margin: 6px 0 0; padding-top: 6px; border-top: 1px solid var(--border); font-size: 13px; }
+.calc-results > div { display: flex; justify-content: space-between; gap: 10px; padding: 2px 0; }
+.calc-results dt { min-width: 0; color: var(--muted); }
+.calc-results dd { margin: 0; font-weight: 600; font-variant-numeric: tabular-nums; white-space: nowrap; }
+.calc-note { margin: 4px 0 0; font-size: 12px; line-height: 1.4; color: var(--accent); }
+.calc-form > .widget-note { margin-top: 4px; }
+@container (max-width: 240px) {
+  .calc-terms { grid-template-columns: 1fr; }
+  .calc-weekday { display: none; }
+}
+@media (max-width: 900px) {
+  .widget-calc[data-mode="comp"] .calc-body { container-type: normal; }
+  .calc-keys { grid-auto-rows: 44px; }
+}
+@media (prefers-reduced-motion: reduce) {
+  .calc-shake { animation: none; }
+}
+
 /* ---------- Economic calendar ---------- */
 
 /* The week by day. A row: the time, the market, the importance dots, the title, and on the right
```

- [ ] **Step 7: Run the tests**

Run: `node --test`
Expected: PASS, 0 failures (`modulepreload` and the widget-about test check the new modules and words).

- [ ] **Step 8: Commit**

```bash
git add js css/newtab.css newtab.html docs/onboarding.md test/layout.test.js
git commit -m "feat: Calculator widget: a keypad and seven financial modes

Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```

---

### Task 4: Browser check and README

**Files:**
- Modify: `README.md`
- Outside the repo: `calc-check.mjs` in your scratch folder

**Interfaces:**
- Consumes: the finished widget.
- Produces: nothing for later tasks.

- [ ] **Step 1: Save this as `calc-check.mjs`** in your scratch folder. It serves the app itself, needs no packages, and its three parts can run at the same time.

```js
// node calc-check.mjs <app folder> <screenshots folder> <chromium exe> <keypad|modes|looks>
// Each part has its own ports and profile, so the three can run at the same time.
import { createServer } from 'node:http';
import { readFile, writeFile, mkdtemp, rm } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { join, extname } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';

const [app, shots, exe, part] = process.argv.slice(2);
const n = ['keypad', 'modes', 'looks'].indexOf(part);
if (n < 0) throw new Error('Which part: keypad, modes or looks?');
const [PORT, CDP] = [5873 + n, 9473 + n];
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
const server = createServer(async (req, res) => {
  try {
    const path = new URL(req.url, 'http://x').pathname;
    const data = await readFile(join(app, path));
    res.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream', 'cache-control': 'no-store' }).end(data);
  } catch { res.writeHead(404).end(); }
}).listen(PORT, '127.0.0.1');
const profile = await mkdtemp(join(tmpdir(), 'calc-check-'));
const chrome = spawn(exe, ['--headless=new', `--remote-debugging-port=${CDP}`, `--user-data-dir=${profile}`, '--window-size=1440,900', 'about:blank'], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let page;
for (let i = 0; i < 60 && !page; i++) { await sleep(150); page = await fetch(`http://127.0.0.1:${CDP}/json`).then(r => r.json()).then(l => l.find(t => t.type === 'page')).catch(() => null); }
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise(r => { ws.onopen = r; });
let id = 0; const waiting = new Map(); const errors = [];
ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id) waiting.get(d.id)(d); else if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description ?? d.params.exceptionDetails.text); };
const send = (method, params = {}) => new Promise(r => { waiting.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
const ev = async e => { const r = (await send('Runtime.evaluate', { expression: `(async()=>{${e}})()`, awaitPromise: true, returnByValue: true, userGesture: true })).result; return r.exceptionDetails ? `EXC ${r.exceptionDetails.exception?.description}` : r.result.value; };
const shot = async name => writeFile(join(shots, `${name}.png`), Buffer.from((await send('Page.captureScreenshot')).result.data, 'base64'));
const type = async text => { for (const c of text) await send('Input.dispatchKeyEvent', { type: 'char', text: c, key: c }); };
const KEY = { Enter: 13, Backspace: 8, Escape: 27, Tab: 9 };
const press = async key => { for (const t of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type: t, key, code: key, windowsVirtualKeyCode: KEY[key], ...(key === 'Enter' && t === 'keyDown' ? { text: '\r' } : {}) }); };
let failed = 0;
const is = (name, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) failed++; console.log(ok ? 'ok  ' : 'FAIL', name, ok ? '' : `got ${JSON.stringify(got)} want ${JSON.stringify(want)}`); };

await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable'); await send('Network.setCacheDisabled', { cacheDisabled: true });
const { normalizeState, defaultState } = await import(pathToFileURL(join(app, 'js/store.js')));
const seed = (theme = 'dark') => {
  const s = defaultState(); s.onboarding = { done: true, step: 'done' }; s.prefs.theme = theme; s.prefs.background.pattern = 'none';
  const c = (cid, type2, x, y, w, h, settings = {}) => ({ id: cid, type: type2, x, y, w, h, settings });
  s.prefs.layout = { cols: 12, rows: 12, widgets: [c('A', 'calc', 0, 0, 3, 5), c('B', 'calc', 0, 5, 2, 4), c('N', 'notes', 3, 0, 3, 5)] };
  return normalizeState(s);
};
const URL_ = `http://127.0.0.1:${PORT}/newtab.html`;
const load = async () => { await send('Page.navigate', { url: URL_ }); for (let i = 0; i < 100 && !(await ev(`return document.readyState === 'complete' && !!document.querySelector('.widget-root')`)); i++) await sleep(50); await sleep(300); };
const start = async theme => { await load(); await ev(`localStorage.setItem('newtab:state', ${JSON.stringify(JSON.stringify(seed(theme)))})`); await send('Page.navigate', { url: 'about:blank' }); await load(); };
const W = `const w = document.querySelectorAll('.widget-calc')[0];`;
const key = async k => ev(`${W} const b=[...w.querySelectorAll('.calc-key')].find(b=>b.textContent===${JSON.stringify(k)}); b.click();`);
const pad = () => ev(`${W} return [w.querySelector('.calc-above').textContent, w.querySelector('.calc-display').value]`);
const mode = async (name, n = 0) => { await ev(`document.querySelectorAll('.widget-calc')[${n}].querySelector('.calc-mode').click(); [...document.querySelectorAll('.menu-item')].find(b=>b.textContent.trim()===${JSON.stringify(name)}).click();`); };
const vals = () => ev(`${W} return Object.fromEntries([...w.querySelectorAll('.calc-row, .calc-small')].map(r=>[(r.querySelector('.calc-label')??r.querySelector('span')).textContent, r.querySelector('input').value]))`);
const res = () => ev(`${W} return [...w.querySelectorAll('.calc-results dd')].map(d=>d.textContent)`);
const notes = () => ev(`${W} return [...w.querySelectorAll('.calc-note')].filter(n=>!n.hidden).map(n=>n.textContent)`);
const focus = label => ev(`${W} [...w.querySelectorAll('.calc-row, .calc-small')].map(r=>[r,(r.querySelector('.calc-label')??r.querySelector('span')).textContent]).sort((a,b)=>a[1].length-b[1].length).find(([r,t])=>t.startsWith(${JSON.stringify(label)}))[0].querySelector('input').focus()`);
const solve = label => ev(`${W} w.querySelector('.calc-solve[aria-label=${JSON.stringify(`Work out ${label}`)}]').click()`);

try {
  await start();
  if (part === 'keypad') {
  for (const k of ['1', '2', '5', '0', '+', '1', '8', '%']) await key(k);
  is('keys, preview', await pad(), ['= 1,475', '1250+18%']);
  await key('='); is('equals', await pad(), ['1250+18% =', '1,475']);
  await key('÷'); await key('5'); is('carries on', await pad(), ['= 295', '1,475÷5']);
  await key('='); await key('7'); is('digit starts anew', await pad(), ['', '7']);
  await key('AC'); await type('1/3'); await press('Enter'); is('typed', await pad(), ['1÷3 =', '0.3333333333']);
  await type('*3'); await press('Enter'); is('full precision', await pad(), ['0.3333333333×3 =', '1']);
  await key('±'); is('± on a result', await pad(), ['', '−1']);
  await press('Escape'); await type('5-3'); await key('±'); is('± on a number', await pad(), ['= 8', '5−−3']);
  await key('±'); is('± back', await pad(), ['= 2', '5−3']);
  await key('⌫'); await key('='); is('unfinished', await pad(), ['Not a complete sum', '5−']);
  await press('Escape'); await type('1/0'); await press('Enter'); is('by 0', await pad(), ['Can’t divide by 0', '1÷0']);
  await press('Escape'); await type('√9+1'); await press('Enter'); is('root', await pad(), ['√9+1 =', '4']);
  await press('Backspace'); is('backspace clears a result', await pad(), ['', '']);
  await type('6*7'); await press('Enter'); await shot('keypad');
  } else if (part === 'modes') {

  await mode('Compound');
  is('loan', await vals(), { 'Payments (n)': '360', 'Yearly rate %': '4.5', 'Present value': '250,000.00', Payment: '−1,266.71', 'Future value': '0.00', 'Payments a year': '12', 'Compounded a year': '12' });
  await shot('compound');
  await focus('Payment'); await type('-1500'); await press('Enter');
  is('typed over the solved one', [(await vals()).Payment, (await vals())['Future value']], ['-1500', await ev(`${W} return w.querySelector('.calc-num.solved').value`)]);
  await solve('Payments (n)'); is('no change when picking', (await vals())['Payments (n)'], '360');
  await focus('Future value'); await type('0'); await press('Tab'); is('n', (await vals())['Payments (n)'], '262.04');
  await focus('Payment'); await type('-9x'); is('invalid', [await notes(), (await vals())['Payments (n)']], [['That isn’t a number'], '—']);
  await type('-900'); await focus('Payment'); await ev(`${W} document.activeElement.select()`); await type('-900'); is('never', await notes(), ['These payments never reach that value']);
  await ev(`${W} document.activeElement.select()`); await type('-1000*1.2'); await press('Tab'); is('a sum in a field', (await vals()).Payment, '−1,200.00');
  await solve('Payment'); await focus('Payments (n)'); await type('360'); await press('Tab');

  await mode('Amortization'); is('amortization', await res(), ['245,966.93', '−937.50', '−329.21', '−11,167.49', '−4,033.07']);
  await shot('amortization');
  await mode('Cash flow'); is('cash', await res(), ['176.29', '8.8963', '2.96', '222.08']); await shot('cash');
  await focus('CF3'); await press('Enter'); await type('1000'); await press('Tab'); is('CF4 added', (await vals()).CF4, '1,000.00');
  await ev(`${W} w.querySelector('[aria-label="Remove CF4"]').click()`); is('CF4 removed', (await vals()).CF4 ?? null, null);
  await mode('Convert'); is('convert', (await vals())['Effective rate (EFF) %'], '5.1162');
  await focus('Effective'); await type('6'); await press('Tab'); is('convert back', (await vals())['Nominal rate (APR) %'], '5.8411');
  await mode('Margin'); is('margin', [(await vals())['Margin %'], await res()], ['60', ['60.00', '150']]);
  await focus('Margin'); await type('50'); await press('Tab'); is('sell from margin', (await vals())['Selling price'], '80.00'); await shot('margin');
  await mode('Simple interest'); is('simple', await res(), ['−164.38', '−10,164.38']);
  await mode('Days'); const d = await vals(); is('days', Number(d.Days), Math.round((Date.parse(d['End date']) - Date.parse(d['Start date'])) / 864e5));
  await solve('End date'); await focus('Days'); await type('30'); await press('Tab');
  is('end date', await ev(`${W} const [a,b]=[...w.querySelectorAll('input[type=date]')].map(i=>Date.parse(i.value)); return (b-a)/864e5`), 30); await shot('days');
  await ev(`${W} [...w.querySelectorAll('.sp-chip')].find(c=>c.textContent==='360 days').click()`);
  is('360 solves days only', await ev(`${W} return [...w.querySelectorAll('.calc-solve')].map(b=>[b.disabled,b.getAttribute('aria-pressed')].join())`), ['true,false', 'true,false', 'false,true']);
  await sleep(700); is('read out', (await ev(`${W} return w.querySelector('.calc-spoken').textContent`)).startsWith('Days '), true);

  await mode('Amortization'); await sleep(500); await load();
  is('kept after a reload', [await ev(`${W} return w.querySelector('.calc-mode').textContent`), await res()], ['Amortization', ['245,966.93', '−937.50', '−329.21', '−11,167.49', '−4,033.07']]);
  is('the other copy has its own', await ev(`return document.querySelectorAll('.calc-mode')[1].textContent`), 'Keypad');
  } else {
  for (const name of ['Compound', 'Cash flow', 'Days']) { await mode(name, 1); await shot(`small-${name}`); }
  for (const theme of ['light', 'github']) { await start(theme); await mode('Compound', 1); await shot(theme); }
  await send('Emulation.setDeviceMetricsOverride', { width: 600, height: 900, deviceScaleFactor: 1, mobile: false }); await start(); await shot('stacked');
  await send('Emulation.clearDeviceMetricsOverride'); await start();
  await ev(`document.querySelector('[data-type="notes"]'); const b=[...document.querySelectorAll('button')].find(b=>/layout/i.test(b.title+b.getAttribute('aria-label'))); b.click();`); await sleep(500);
  const at = await ev(`const c=[...document.querySelectorAll('.layout-tray button')].find(b=>b.textContent.includes('Calculator')); const r=c.getBoundingClientRect(); return [r.x+r.width/2, r.y+r.height/2]`);
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: at[0], y: at[1] }); await sleep(900); await shot('tray');
  is('drawn in the tray’s preview', await ev(`return document.querySelectorAll('.widget-preview .calc-key').length`), 24);
  const s = seed(); s.onboarding = { done: false, step: 'widgets' };
  await ev(`localStorage.setItem('newtab:state', ${JSON.stringify(JSON.stringify(s))})`); await send('Page.navigate', { url: 'about:blank' }); await load(); await sleep(800); await shot('setup');
  is('offered in setup', await ev(`return [...document.querySelectorAll('dialog, [class*=ob-]')].some(n=>n.textContent.includes('Sums, loans and returns'))`), true);
  }
  is('no page errors', errors, []);
  console.log(failed ? `${failed} FAILED` : 'all ok');
} finally {
  ws.close(); chrome.kill(); server.close(); await sleep(500); await rm(profile, { recursive: true, force: true }).catch(() => {});
}
process.exit(failed ? 1 : 0);
```

- [ ] **Step 2: Run the three parts together** (Git Bash, from the worktree; `<scratch>` is your scratch folder, with a `shots` folder in it)

```bash
X="$LOCALAPPDATA/ms-playwright/chromium-1248/chrome-win64/chrome.exe"
for part in keypad modes looks; do node <scratch>/calc-check.mjs . <scratch>/shots "$X" $part > <scratch>/$part.txt & done; wait; tail -n 3 <scratch>/{keypad,modes,looks}.txt
```

Expected: `all ok` from each, in about 10 seconds.

- [ ] **Step 3: Look at the screenshots.** `keypad`, `compound`, `amortization`, `cash`, `margin`, `days`: nothing cut off, numbers lined up on the right. `small-*` (2 × 4), `light`, `github`, `stacked` (under 900px), `tray` (the preview) and `setup` (Calculator offered after Timers).

- [ ] **Step 4: Check it in the extension.** Load the worktree as an unpacked extension in Playwright's Chromium (`--load-extension=<worktree> --disable-extensions-except=<worktree>`), open `chrome://newtab/`, add a Calculator, change a number, open another new tab: the number is kept. Copy a keypad result and paste it. Tab through Compound: every field and button is reachable and its focus shows.

- [ ] **Step 5: Update the README**

Save the diff below as `change.diff` in your scratch folder and run `git apply <path>/change.diff`, or make the same edits by hand.

```diff
diff --git a/README.md b/README.md
index bc67031..d4f04d4 100644
--- a/README.md
+++ b/README.md
@@ -61,6 +61,7 @@ Rather do it yourself? See [Install by hand](#install-by-hand).
 | **Website** | Any site, live and logged in as you are, such as your Pinterest feed; up to two, each with its own address and zoom. |
 | **Weather** | A city's weather now, the next hours and the week ahead, in °C or °F; up to three, each with its own city. |
 | **Timers** | A timer, a stopwatch, or the days to go until a date (a trip, a birthday every year), big; confetti and a Chrome notification when a timer or a date reaches zero. One list for the page; each of up to three widgets shows one. |
+| **Calculator** | A keypad for sums, and forms for margins, days between dates, simple and compound interest, rate conversion, loan amortization and cash flow (NPV, IRR); up to two, each with its own numbers. |
 | **Marvel** | Every MCU film, series, short and special in the order the story happens, what to watch next, and what you've watched. |
 | **Clock** | One UI–style faces, from a slim classic clock to big stencil digits, stacked or on one line. |
 | **Tasks and notes** | A to-do list with importance flags, due dates, repeats, subtasks, Today / Upcoming / High views, search, quick-add shorthand and a week of finished-task history, and a notes pad. |
@@ -502,6 +503,31 @@ it opens one). That needs the extension's background script, which only reads th
 keeps an alarm for each one that will end; Windows' Focus Assist (Do not disturb) can hide the
 notification.
 
+## Calculator
+
+Add the **Calculator** widget in [Layout mode](#layout-mode) (or in setup's Widgets step). Its title
+is a menu of eight modes, named after those of Casio's financial calculators:
+
+- **Keypad:** sums, with the keys or the keyboard: brackets, `^`, `√` and percentages (`450 + 18%` is
+  531). Enter works it out, an operator after it carries on from the result, and Esc clears.
+- **Margin:** cost, selling price or margin from the other two, with the profit and the markup.
+- **Days:** the days between two dates, or the date so many days before or after one; on the real
+  calendar or with months of 30 days.
+- **Simple interest:** the interest and total for a number of days, on a year of 365 or 360.
+- **Compound:** payments, yearly rate, present value, payment or future value from the other four.
+- **Convert:** a nominal rate (APR) to the effective one (EFF), and back.
+- **Amortization:** a loan's balance, and the interest and principal in one payment or a range of
+  them. It uses Compound's loan, so work the payment out there and see its split here.
+- **Cash flow:** NPV, IRR, payback and NFV of up to 80 flows.
+
+The forms recalculate as you type. **=** beside a value makes it the one worked out; typing over that
+one makes it a given again. A field takes a sum too (`1000*12`). **Money you pay out is negative:** a
+loan of 250,000 has a payment of −1,266.71, and **±** changes a number's sign.
+
+Nothing is rounded between payments, so a bank's own schedule can differ by cents. With a part of a
+payment in Payments (n), results differ slightly from a Casio's, which treats that part separately.
+Each widget keeps its own numbers, and removing it removes them.
+
 ## Marvel
 
 Add the **Marvel** widget in [Layout mode](#layout-mode) (or in setup's Widgets step). It lists
@@ -607,7 +633,7 @@ rearrange them.
   or Notes only takes them off the page; their content comes back when you add them again.
 - **The tray** along the bottom adds widgets: one chip per type with its count. Clock, Tasks, Notes,
   Claude, Marvel and the search bar are single; Markets, GitHub, Weather and Timers allow three,
-  Website two, Sports and tiles blocks five. When nothing is free (a new page fills every cell), adding makes room:
+  Website, Google Calendar and Calculator two, Sports and tiles blocks five. When nothing is free (a new page fills every cell), adding makes room:
   the biggest widget gives up its bottom rows (or its right-hand columns) and the new one takes
   them; nothing goes under its smallest size. A chip is greyed out at the limit, or when every
   widget is already too small to give anything up. Hover a chip, or Tab to it, for a card with what the widget does and the real
```

- [ ] **Step 6: Run the tests and commit**

Run: `node --test`
Expected: PASS, 0 failures.

```bash
git add README.md
git commit -m "docs: the Calculator widget

Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```

- [ ] **Step 7: Land it.** Merge `main` into the branch in the worktree, run `node --test` again, then from main's checkout: `git merge --ff-only calculator`.
