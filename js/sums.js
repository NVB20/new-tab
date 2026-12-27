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
