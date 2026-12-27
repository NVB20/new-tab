# Calculator widget: a keypad and seven financial modes

Date: 2026-12-27
Status: approved (asked for as "calculator feature with financial calc functions …
like cmpd cash amrt cntr", then "add more modes and keypads")

A new widget type, **Calculator** (`calc`), with eight modes taken from Casio's FC-100V/FC-200V
financial calculators. "cntr" is read as **CNVR**, their rate conversion: they have no CNTR mode.

| Mode | Casio | Answers |
| --- | --- | --- |
| **Keypad** | COMP | Plain sums, by clicking or typing |
| **Margin** | COST | Any one of cost, selling price and margin, from the other two |
| **Days** | DAYS | The days between two dates, or the date so many days before or after one |
| **Simple interest** | SMPL | Interest and total for a number of days |
| **Compound** | CMPD | Any one of payments, rate, present value, payment and future value, from the other four |
| **Convert** | CNVR | Nominal rate (APR) to effective rate (EFF), and back |
| **Amortization** | AMRT | A loan's balance, and the interest and principal in a payment or a range of them |
| **Cash flow** | CASH | NPV, IRR, payback and NFV of a list of flows |

## Approach

The keypad does sums. Every financial mode is a small form that recalculates as you type. Two others
were set aside: working the forms from the keypad too (as the Casio does, but it would take half the
widget from the form, and there's a keyboard) and typed functions such as `pmt(4.5, 360, 250000)`
(quick, but there's an argument order to remember).

**Built after Smarter Jump** ([spec](2026-12-27-smarter-jump-design.md)), which is being built now and
brings the maths parser this shares.

## Keypad

```
┌──────────────────────┐
│        1,250 + 18% = │   the last sum
│                1,475 │   what's being typed, or the result
├─────┬─────┬─────┬────┤
│  (  │  )  │  ^  │ √  │
│ AC  │  ⌫  │  %  │ ÷  │
│  7  │  8  │  9  │ ×  │
│  4  │  5  │  6  │ −  │
│  1  │  2  │  3  │ +  │
│  ±  │  0  │  .  │ =  │
└─────┴─────┴─────┴────┘
```

- **The display is a text field,** so the keyboard, paste and moving the caret all work. A key types at
  the caret and the field keeps the focus. Up to 200 characters.
- **While typing,** the line above previews the result ("= 1,475") once the sum is complete.
- **= or Enter** puts the result in the display and the sum above it. Then a digit, `.`, `(` or `√`
  starts a new sum, and an operator, `%` or `^` carries on from the result. It carries on from the full number, not
  the ten digits shown: 1 ÷ 3 =, × 3 = gives 1.
- **AC** or Esc clears everything; **⌫** takes off one character, or the whole result. **±** changes
  the sign of the number at the caret, or of the result.
- **Rules, the same as in Jump:** usual precedence; `^` groups from the right; −2^2 is −4;
  `450 + 18%` is 531, `450 − 18%` is 369, `18% of 450` is 81, anywhere else `18%` is 0.18. `√` applies
  to the number or bracket right after it (√9 + 1 is 4).
- **Shown** to 10 significant digits with thousands separators, so 0.1 + 0.2 is 0.3; a bigger number
  keeps its whole part and two decimals. From 1e15 up, or
  under 1e-6, it's written like 1.5e20.
- **An unfinished or invalid sum** on =: the display shakes (not with reduced motion) and the line
  above says "Not a complete sum"; what was typed stays. 1 ÷ 0 says "Can't divide by 0", and any other
  result that isn't a finite number "No answer".
- **Copy**, a button by the display, copies the result as a plain number (`1475`).
- The keys fill the widget. When they'd be under 24px tall, the `( ) ^ √` row goes; those can still be typed.

## Rules for the financial modes

- **Signs, as on the Casio:** money you receive is positive, money you pay out is negative. A loan
  is PV 250,000 and PMT −1,266.71. Each money field has a **±** button, and Compound, Cash flow and
  Amortization have the line "Money you pay out is negative". Simple interest follows the same signs;
  Margin doesn't use them.
- **Typing:** a number, or a sum by the keypad's rules (`1000*12`, `16+20/30`), which becomes its result
  when you leave the field. Anything else marks the field as invalid and the results that need it
  show "—".
- **One solved value:** in Margin, Days and Compound, one value is worked out from the rest. It's in
  the accent colour, and the **=** button beside each value picks it.
  - *Picking another* leaves the number the old one showed as its value, so nothing else moves. If it
    had no answer, it becomes empty.
  - *Typing in the solved one* makes it a given, and the mode's usual one is solved instead: Margin,
    Days, or Future value. If it was that one: Selling price, End date, or Payment.
- **Empty fields:** 0 for PV (in Compound and Amortization), PMT, FV and a cash flow. Any other empty field shows "—" for the
  results and "Fill in *its name*".
- **Shown:** money with two decimals, rates and percentages up to four, payment counts and payback up to two, all
  with thousands separators and no currency symbol. A focused field shows its number ungrouped, to
  the keypad's number of digits. Calculations use the full number.
- **No answer:** "—" with one line saying why, under the results. Never `NaN` or `Infinity`.
- Results are announced to screen readers (`aria-live="polite"`) 500 ms after the last change.

## Margin

**Cost**, **Selling price** and **Margin %**; any one from the other two:

```
Margin = (1 − Cost/Sell) × 100      Cost = Sell × (1 − Margin/100)      Sell = Cost / (1 − Margin/100)
```

Under them, two results that are easy to mix up with the margin: **Profit** (Sell − Cost) and
**Markup %** ((Sell/Cost − 1) × 100; "—" when the cost is 0). Cost and Selling price are 0 or more.

Messages: "A margin needs a selling price above 0", "The margin has to be under 100%" (solving the
selling price).

## Days

**Start date**, **End date** and **Days**; any one from the other two. The dates are the browser's own
date fields, from 1901-01-01 to 2099-12-31, each with its weekday beside it.

- **Year:** **Calendar** (the default) counts real days, leap days included. **360 days** counts every
  month as 30: a start on the 31st counts as the 30th, an end on the 31st as the 1st of the next month,
  then `360 × years + 30 × months + days` between them. The Casio's manual asks for its 365 setting when
  solving a date, so with 360 days only Days can be solved: the other two = buttons are disabled, and
  switching to it solves Days.
- The start day isn't counted: Nov 5 to Nov 6 is 1. An end before the start gives a negative number.
- Days is whole, up to 72,683 either way. Dates are counted in UTC, so clock changes don't matter.

Message: "That's outside 1901 to 2099".

## Simple interest

**Days** (0 or more), **Yearly rate %**, **Present value**, and a **365** / **360**-day year. Results:

```
Interest (SI) = −PV × rate/100 × days/year          Total (SFV) = −PV + SI
```

The signs are the Casio's: 10,000 received means −164.38 of interest and −10,164.38 to pay back.

## Compound

| Field | Name shown | Limits |
| --- | --- | --- |
| n | Payments (n) | above 0, up to 9,999; may be a fraction |
| I% | Yearly rate % | above −100 × C/Y |
| PV | Present value | |
| PMT | Payment | |
| FV | Future value | |
| P/Y | Payments a year | whole, 1 to 9,999 |
| C/Y | Compounded a year | whole, 1 to 9,999 |
| | Paid at: **End** / Start of the period | |

One of the first five is the solved one.

With `i` the rate per payment and `S` 0 for End, 1 for Start:

```
i = (1 + I% / (100 × C/Y)) ^ (C/Y ÷ P/Y) − 1
b = (1 + i)^−n        a = (1 + i×S) × (1 − b) / i        (i = 0: a = n, b = 1)
PV + a × PMT + b × FV = 0
```

- PV, PMT and FV come straight from that equation. So does n:
  `ln(((1+iS)×PMT − FV×i) / ((1+iS)×PMT + PV×i)) / ln(1+i)`, or `−(PV+FV)/PMT` when i = 0.
- **I%** has no formula: see [Finding a rate](#finding-a-rate).
- `Math.expm1` and `Math.log1p` keep rates close to 0 accurate.
- **Difference from the Casio:** with a fraction in n, it treats the odd part as a separate period
  before the first full one. This uses the equation above throughout, so solving for n and then for
  anything else agrees. Whole n gives the Casio's results.

Messages: "These payments never reach that value" (n has no positive answer), "No rate fits these
numbers" (I%), "More than one rate fits; this is the one nearest 0" (I%, with an answer).

## Cash flow

- **Rate per period %** (above −100), then the flows: CF0 (now), CF1, CF2, …, one to a row. The Casio
  calls the rate annual because it takes the flows as yearly. **Add** (or Enter in the last row) adds
  one, up to 80; × removes one and the rest renumber. CF0 always stays.
- **NPV** = Σ CFk / (1+i)^k. **NFV** = NPV × (1+i)^(last k).
- **IRR**: the rate at which NPV is 0. It doesn't use the rate above, and unlike the Casio it doesn't
  overwrite it.
- **Payback**, in periods, on discounted flows (so a rate of 0 gives the simple payback). With NPVn
  the value of flows 0 to n, and n the first from 0 where NPVn < 0 and NPVn+1 ≥ 0:
  n − NPVn / (NPVn+1 − NPVn). It's 0 when CF0 is above 0.

Messages: "IRR needs money both in and out", "No IRR for these flows", "More than one IRR; this is
the one nearest 0", "Not paid back" (as the payback's value). One result without an answer doesn't
hide the others.

## Amortization

It uses **Compound's loan**: rate, PV, PMT, P/Y, C/Y and End/Start are the same values in both modes,
under the same rules (typing in the solved one makes it a given). So solving a payment in Compound
and switching here shows its split. n and FV aren't used or shown.

**From payment** and **To payment** (PM1 and PM2) are whole, 1 to 9,999, From no later than To.

| Result | Is |
| --- | --- |
| Balance after payment *To* | BAL |
| Interest in payment *From* | INT |
| Principal in payment *From* | PRN |
| Interest, payments *From* to *To* | ΣINT |
| Principal, payments *From* to *To* | ΣPRN |

```
BAL(0) = PV
INT(k) = |BAL(k−1) × i| × sign of PMT        PRN(k) = PMT + BAL(k−1) × i
BAL(k) = BAL(k−1) + PRN(k)                   Start of period: INT(1) = 0, PRN(1) = PMT
```

- INT and PRN come out negative on a loan you're paying, as they're money out. Nothing is rounded
  between payments, as on the Casio, so a bank's schedule can differ by cents.
- A payment smaller than the interest is allowed: the balance grows.

Messages: "Present value and payment need opposite signs", "Paid off by payment 121. Pick an earlier
one" (the balance has crossed 0 by more than half a cent before or at To).

## Convert

Three fields: **Compounded a year** (whole, 1 to 9,999), **Nominal rate (APR) %** and **Effective
rate (EFF) %**. Type in either rate and the other follows; changing the compounding keeps the one
typed last.

```
EFF = ((1 + APR / (100n))^n − 1) × 100        APR = ((1 + EFF/100)^(1/n) − 1) × n × 100
```

APR must be above −100n and EFF above −100. Convert keeps its own numbers; Compound's rate is a
nominal one, so an EFF never ends up there by accident.

## Finding a rate

I% and IRR share one solver: the rates per period from −99% to 1,000% are split into 2,000 steps, evenly
spaced in ln(1+i), and each step where the value changes sign is halved until it's exact to a
double's precision. The root nearest 0 is the answer, and a second one triggers the "more than one"
message. The Casio uses Newton's method, which can miss or land on any of several roots. Two roots
within one step (about 0.35%) of each other can be missed.

For I%, the per-payment rate goes back to a yearly one:
`I% = ((1+i)^(P/Y ÷ C/Y) − 1) × C/Y × 100`.

## The widget

- **Head:** a calculator icon and the mode's name with ▾, a button. It opens the page's menu
  (`showMenu`) with the eight modes, the current one ticked, under three headings: Everyday (Keypad,
  Margin, Days), Interest (Simple interest, Compound, Convert), Loans and investing (Amortization,
  Cash flow). Eight chips would take three rows of a small widget.
- **Body:** the keypad, or the mode's fields, label left and number right, then its results. P/Y, C/Y and End/Start
  share a row, or stack when the widget is two cells wide. The body scrolls; the head stays.
- **Size:** 3 × 5 by default, 2 × 4 at least (the keypad doesn't fit in 3 rows), up to 2 copies, no group in Preferences (`prefs: null`).
- **In the tray's preview:** drawn with its starting numbers, writes nothing.
- **Starting numbers,** so each mode shows what it does. A new widget opens on Keypad, empty.
  - Margin: cost 40, selling price 100, solving Margin.
  - Days: today to Dec 31 this year, Calendar, solving Days.
  - Simple interest: 120 days, 5%, 10,000, 365.
  - Loan: n 360, 4.5%, PV 250,000, FV 0, 12 and 12, End, solving PMT. From 1 to 12.
  - Cash flow: 8%; −10,000, 3,000, 4,000, 5,000.
  - Convert: 12 a year, APR 5%.

## Data

In the copy's settings, so each copy has its own numbers. They're in backups, and removing the widget
removes them:

```
{ mode: 'comp' | 'cost' | 'days' | 'smpl' | 'cmpd' | 'cnvr' | 'amrt' | 'cash',
  keypad: { text, sum, value },
  cost: { solve: 'cost' | 'sell' | 'margin', cost, sell, margin },
  days: { solve: 'start' | 'end' | 'days', start, end, days, year: 'calendar' | '360' },
  simple: { days, rate, pv, year: 365 | 360 },
  loan: { solve: 'n' | 'rate' | 'pv' | 'pmt' | 'fv', n, rate, pv, pmt, fv, py, cy, begin },
  range: { from, to },
  cash: { rate, flows: [number | null, …] },
  convert: { n, rate, from: 'apr' | 'eff' } }
```

- `keypad.text` is the display and `sum` the line above it. `value` is the full result while the display
  begins with it, else `null`. Dates are `YYYY-MM-DD`.
- An empty field is `null`. Results aren't saved: the solved field's saved value is ignored.
- `cleanCalc` gives a whole, valid object: a wrong type gets its starting value, numbers must be
  finite and up to 1e15 either way (`keypad.value`: only finite), dates real and in range, flows are
  cut to 80 and the keypad's texts to 200 characters.
- **Saved** when a field is left, on Enter, on = or another button, on a change of mode, and when the page is hidden, not
  on each key: saving `prefs` tells every widget on the page. An invalid field isn't saved.
- Two copies, or two open tabs, don't follow each other while one is being typed in; the widget
  redraws from the store only when none of its fields has focus.

Nothing is sent anywhere: no requests, permissions or manifest change.

## Default place and setup

- Placed last, once every other type has its column: at the end of the clock column, 5 rows, if the
  minimum heights still fit in 12; else at the end of the other column; else left out. It isn't in
  `SPARE`: moved over from there first, it could take the room Timers or Weather needs. Others may get
  shorter to fit it, but none changes column or drops out. Never added to a page that already exists.
- In setup's Widgets step, after Timers. Not in Connect: it needs nothing.
- Tagline: "Sums, loans and returns". About: "A keypad for sums, and forms for money: a loan or savings
  plan, how much of each payment is interest, what an investment returns, margins, simple interest,
  effective rates and days between dates. Pick one from its title."

## Files

- **`js/sums.js`** (new, pure): `evaluate(text, ans)` gives `{ value, operations }` or `null`. It's the
  tokenizer and recursive parser from Smarter Jump's `js/jump-parse.js`, moved, plus `√` and `ans` (the
  full number a leading result stands for). `jump-parse.js` imports it and keeps what's Jump's own:
  skipping dates, phone numbers and lone numbers, and rounding. So the two always agree, and Jump
  gains `√`.
- **`js/finance.js`** (new, pure): `margin(cost)`, `daysBetween(days)`, `simpleInterest(simple)`, `solveLoan(loan)`, `amortize(loan, from, to)`, `cashFlow(rate, flows)`,
  `convertRate(convert)`, `findRates(fn)`, `formatNumber`, `cleanCalc`. Each calculation
  returns `{ …values, problem }`, with `problem` a code the widget turns into its message.
- **`js/calc-keypad.js`** (new): the keypad's display and keys.
- **`js/calc-widget.js`** (new): `mountCalc(root, store, copy, ctx)`: the head, the forms, saving; no
  maths of its own.
- **Changed:** `js/jump-parse.js`, `js/layout.js` (type, height, `columns()`), `js/registry.js`, `js/widget-about.js`,
  `js/onboarding.js` (`WIDGETS`, `NEAR`), `js/ui.js` (icon), `newtab.html` (the four new
  modules' `modulepreload`), `css/newtab.css`, `README.md` (feature row, a section, the tray's limits),
  `docs/onboarding.md`.

## Testing

**`test/sums.test.js`:** every example under Keypad; precedence, brackets, `−2^2` = −4, `2^3^2` = 512,
percentages, √ (and √ of a negative), carrying on from a result, unfinished sums, 200 characters of
brackets. `test/jump-parse.test.js` passes unchanged.

**`test/finance.test.js`**, with these reference results (inputs marked † are the Casio manual's; the
results were worked out separately from the formulas above):

| Case | Expected |
| --- | --- |
| † Cost 40, sell 100 | margin 60, profit 60, markup 150 |
| Margin 60 with sell 100, and with cost 40 | cost 40; sell 100 |
| † Nov 5, 2022 to Apr 27, 2023 | 173 days; 172 with 360 days |
| † 173 days after Nov 5, 2022, and before Apr 27, 2023 | Apr 27, 2023; Nov 5, 2022 |
| Feb 28 to Mar 1, 2028 (a leap year) | 2 |
| Jan 31 to Mar 31, 2026 | 59; 61 with 360 days |
| † 120 days, 5%, 10,000, 365 | SI −164.38, SFV −10,164.38 |
| The same, 360 | SI −166.67 |
| † n 48, 4%, PV −1,000, PMT −300, 12/12, End: FV | 16,761.08 |
| The same, Start | 16,813.04 |
| The same, solving n or I% from that FV | 48 and 4 |
| 360, 4.5%, 250,000, FV 0, 12/12: PMT | −1,266.71 |
| The same, C/Y 2 | −1,260.54 |
| n 12, 0%, PV 1,200: PMT | −100 |
| 4.5%, PV 250,000, PMT −900, FV 0: n | none |
| † 2%, 100,000, −920, 15 to 28 | BAL 78,425.14, INT −148.90, PRN −771.10, ΣINT −1,966.83, ΣPRN −10,913.17 |
| The same, To 121 | paid off by 121 |
| 4.5% loan above, 1 to 12 | BAL 245,966.93, ΣINT −11,167.49, ΣPRN −4,033.07 |
| The same, To 360 | BAL 0, no message |
| † 3%; −10,000, −1,000, 4,500, 5,000, 4,000 | NPV 1,400.46, NFV 1,576.23, IRR 7.4436, payback 3.61 |
| 8%; −10,000, 3,000, 4,000, 5,000 | NPV 176.29, NFV 222.08, IRR 8.8963, payback 2.96 (2.6 at 0%) |
| −100, 230, −132 | IRR 10, more than one |
| 5%; −100, 20, 20 | not paid back, IRR −44.1742 |
| † APR 3, 6 a year: EFF, and back | 3.0378 and 3 |

Also: solving each value of Margin, Days and Compound and feeding the result back; rates near 0 (1e-9%) against 0; limits,
empty and invalid input; `cleanCalc` on junk.

**`test/layout.test.js`:** the type's limits, and that adding `calc` to the default places
changes no other type's column and drops none, for every set of types setup can pick. **Existing tests**, `modulepreload.test.js` included, pass unchanged otherwise.

**In Chromium with the extension loaded:** each mode from the menu; the keypad by
mouse, by keyboard and both mixed; a sum typed in a field; picking and typing over the solved value; the
loan carried into Amortization; numbers kept after a reload; keyboard only; 2 × 4 and default sizes;
every theme; under 900px; the tray's preview; setup's Widgets step.

## Not included

- The Casio's other modes: DEPR (depreciation), BOND, BEVN (break-even) and STAT.
- Scientific functions (sin, log, …), memory keys and a history longer than the last sum.
- A full payment-by-payment table, charts and export.
- Loans tied to an index or with a changing rate, fees and taxes.
