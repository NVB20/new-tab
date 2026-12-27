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
