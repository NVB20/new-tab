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
