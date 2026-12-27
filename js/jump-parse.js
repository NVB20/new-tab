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
