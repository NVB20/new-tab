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
