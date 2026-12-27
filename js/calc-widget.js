// Calculator widget (type `calc`): a keypad (calc-keypad.js) and seven financial modes, each a form
// that recalculates as you type. The maths is in finance.js and sums.js. The title is a menu of the
// modes. Every copy keeps its own numbers in its settings.

import { el, icon, showMenu } from './ui.js';
import { copyById } from './layout.js';
import { merge, same } from './merge.js';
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
  let base = good;        // what was saved when these numbers were read: tells what changed here
  let dirty = false;
  let stale = false;      // another tab's numbers are in `good` but not drawn yet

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
    // Another tab may have changed this calculator while the cursor was here: only what was
    // changed here is put over that.
    const next = cleanCalc(merge(base, good, saved()));
    if (!same(next, good)) stale = true;
    good = base = next;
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
    stale = false;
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

  // Changed elsewhere (a backup restored, another tab): drawn again, but not under the cursor,
  // unless nobody is looking.
  function sync() {
    if (dirty || (document.visibilityState === 'visible' && section.contains(document.activeElement))) return;
    const next = saved();
    if (same(next, good) && !stale) return;
    good = base = next;
    build();
  }
  const unsubscribe = store.subscribe(sync, ['prefs']);
  section.addEventListener('focusout', () => setTimeout(sync));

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
