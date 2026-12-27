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
