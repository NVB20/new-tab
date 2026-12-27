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
