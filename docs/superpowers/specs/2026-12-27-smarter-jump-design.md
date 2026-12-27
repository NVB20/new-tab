# Smarter Jump: quick-add, answers and page commands in Ctrl+K

Date: 2026-12-27
Status: approved; plan in [2026-12-27-smarter-jump.md](../plans/2026-12-27-smarter-jump.md)

Jump finds things. It will also do things: add a task, a note or a timer, work out a sum, convert
units and currencies, and run the page's own commands. All in the same box, recognised from what's
typed, with no prefix to learn and no new permissions.

## Approach

Text is recognised as it's typed. Two others were set aside: a `>` prefix for commands (never
ambiguous, but one more thing to remember) and a row of buttons (easy to find, slower than typing).

## What it understands

English only, any letter case. Each line of input gives at most one quick-add or answer.

### Quick-add

| Type | Row | Enter |
| --- | --- | --- |
| `task call the bank tomorrow !high` | Add task: call the bank · Tomorrow · High | adds it (`parseTask`, `addTask`: the Tasks add bar's shorthand) |
| `note gate code 4417` | Add to notes: gate code 4417 | adds it as a new last line of the notes |
| `timer 25m tea` | Start timer: tea · 25:00 | adds a running timer to the Timers list |
| `stopwatch run` | Start stopwatch: run | adds a running stopwatch |

- The word, a space and some text are needed, so `task` alone still finds Taskade. `stopwatch`
  alone starts an unnamed one, but ranks with the page commands, below matching tiles.
- **Timer:** the duration comes first, then an optional name. Hours, minutes and seconds, joined
  or spaced, in that order: `25m`, `1h30m`, `1h 30m`, `90 sec`, `2 hours`. A bare number is
  minutes (`timer 25`). `1:30` isn't read, as it could mean either. No duration, zero, or more than
  `MAX_DURATION` (99:59:59): no row.
- With `MAX_COUNTDOWNS` (50) in the list, the row says "50 timers already. Remove one first" and
  Enter does nothing.

### Answers

Enter copies the result as a plain number (`1234.5`, no separators or unit).

- **Maths:** `+ - * / ^`, `×`, `÷`, brackets, decimals and commas between thousands (`1,250`).
  Usual precedence; `^` groups from the right. `18% of 450` is 81; `450 + 18%` is 531 and
  `450 - 18%` is 369; anywhere else `18%` is 0.18.
- **Not maths:** a number on its own, dates (`2026-10-18`, `18/10/2026`), and anything with a
  whole number written with a leading zero (`050-1234567`). An unfinished sum (`12 +`) or one with
  no finite result (`1/0`) shows no row.
- **Units:** `<number> <unit> in <unit>`, or `to` for `in`; the space after the number is optional.
  Both units must be of one kind:

  | Kind | Units |
  | --- | --- |
  | Length | mm, cm, m, km, in, ft, yd, mi |
  | Weight | g, kg, oz, lb, st |
  | Temperature | c, f, k |
  | Volume (US) | ml, l, tsp, tbsp, cup, floz, gal |
  | Speed | km/h (kmh, kph), mph, kn |
  | Data (1 GB = 1000 MB) | kb, mb, gb, tb |

  Full names and plurals work too (`miles`, `pounds`, `celsius`). `m` is metres. `10 in in cm`
  reads the first `in` as inches.
- **Currency:** the same form with two different currencies: three-letter codes the browser knows
  (`Intl.supportedValuesOf('currency')`) or `$ € £ ₪`, before or after the number. `120 usd in ils`,
  `$120 in ils`. Names aren't read ("pounds" is a weight).
- Results show up to 10 significant digits (this also hides floating-point noise: `0.1 + 0.2` is
  0.3); currency shows two decimals.

### Page commands

| Command | Also found by | Does |
| --- | --- | --- |
| Dark / Light / Blue / GitHub / System theme | `theme` | `setTheme`; the theme in use isn't listed |
| Edit layout | `layout mode` | enters Layout mode (which says so itself under 900px) |
| Preferences, and one per section (Preferences: Backup, …) | `settings` | opens it there |
| Sidebar | `bookmarks`, `history` | opens or closes it; not listed when the sidebar is off |
| Go to *Work*, one per other tab | the tab's name | switches to that tab |
| Start stopwatch | | starts an unnamed stopwatch |

A command matches when every typed word begins a word of its name or its other words, from two
letters on (`dark`, `pref back`, `go wor`). Jump's fuzzy match isn't used here: it would put a
command under nearly every search. At most five show. They're hidden during first-run setup, which
drives the page itself.

## In the list

1. The quick-add or the answer, selected, so Enter does it.
2. Tiles, open tabs and recently closed tabs.
3. Page commands.
4. Bookmarks and history, once Chrome answers.
5. The web search.

Recently closed tabs move up from under history, where they sit today. That way everything drawn at
once comes before what arrives later, and the selected row doesn't shift when it does.

An empty box adds one muted line under the results: `Try: task call mom tomorrow · timer 25m ·
18% of 450 · 120 usd in ils · dark theme`.

## After Enter

- **Quick-add and answers:** Jump closes and a message at the bottom of the page says what happened
  ("Task added · Tomorrow", "Copied 81") for 6 seconds. Quick-adds have **Undo**.
- **Ctrl+Enter** does it and keeps Jump open with an empty box. The message shows inside Jump then,
  as the page behind a modal dialog can't be clicked.
- **Page commands** close Jump and show no message; Ctrl+Enter does the same as Enter. Start
  stopwatch is the exception: it behaves as a quick-add, with a message and Undo.
- If the widget isn't on the page shown, the message says so: "Task added. The Tasks widget isn't
  on this page".
- **Undo** covers the last quick-add only. It removes that task (`deleteTask`) or timer by its id. For
  a note it takes the line off only while the notes are exactly as the add left them; otherwise it says "Notes have changed since" and leaves them.
- If copying fails, the message says "Couldn't copy" and shows the result.
- Enter that ends an input method's composition (Japanese, Chinese, …) does nothing.

## Currency rates

- **Source:** the pair's quote from Yahoo Finance's spark; then, as in Markets, the ECB's daily
  rates (Frankfurter, the ECB) and currency-api.
- **Asked** 300 ms after typing stops, and only when the pair changes: typing another amount fetches
  nothing. Kept for 60 seconds through `feed`, under `jump:rate:<pair>`. Not under Markets'
  `yahoo:quotes:`, which Markets sweeps.
- **Private:** only the pair is sent, never the amount.
- **Row:** "₪438.60" with, under it, the rate, its source and, for a daily rate, its day. While it
  loads: "Getting the rate…", and Enter does nothing.
- **No answer:** the last saved rate, with its age ("rate from 3 h ago"). None saved: "No rate for
  USD to ILS right now".
- An answer that arrives after the text has changed, or Jump has closed, isn't shown.

No new host permissions: Markets already uses every one of these addresses.

## Code

- **`js/jump-parse.js`** (new, pure): `parseJump(text, now)` gives `null` or one of
  `{ kind: 'task', text, priority, due, repeat }`, `{ kind: 'note', text }`,
  `{ kind: 'timer', duration, name }`, `{ kind: 'stopwatch', name }`, `{ kind: 'answer', value,
  unit }`, `{ kind: 'currency', amount, from, to }`. Also `matchCommands(query, commands)` and the
  number formatting. The maths parser is a small recursive one; the extension's content security
  policy rules out `eval`. Input over 200 characters is never read as maths, so nesting stays
  shallow.
- **`js/jump-actions.js`** (new): does a quick-add on the store and undoes it, apart from the DOM so
  it can be unit-tested (`test/jump-actions.test.js`).
- **`js/rates.js`** (new): `loadRate(from, to)` gives `{ rate, via, at, date, error }`.
- **`js/markets-widget.js`:** `loadFx`, with its addresses and helpers, moves from inside
  `mountMarkets` to the module and is exported, for `rates.js` to use. Markets behaves as before.
- **`js/jump.js`:** draws and runs the new rows. `setupJump(store, ctx)` takes `ctx` with
  `openPrefs`, `enterLayout` and `toggleSidebar`.
- **`js/main.js`:** passes that `ctx`.
- **`css/newtab.css`:** the answer row, the examples line and the message.

`jump-parse.js`, `jump-actions.js` and `rates.js` load with Jump, once the page is idle. They must stay out of
`main.js`'s static imports, so a new tab loads no more modules than now.

## Docs

- **README:** the Jump rows and section, a "Your data" row for Jump's rates (it's the privacy
  policy), and the known limit below.
- **Setup:** the Jump move's text in `js/onboarding.js` mentions adding tasks and timers;
  `docs/onboarding.md` follows if it describes that text.

## Testing

- **`test/jump-parse.test.js`:** every example here; precedence and percentages; what isn't maths
  (dates, phone numbers, lone numbers, `1/0`); inches against `in`; mixed kinds of unit; durations at
  their limits; `task` alone; command matching.
- **`test/rates.test.js`:** Yahoo Finance's answer, each backup, a saved rate when nothing answers,
  and that no address holds the amount.
- **Existing tests**, `modulepreload.test.js` included, pass unchanged.
- **In Chromium with the extension loaded:** each kind added, undone and copied; Ctrl+Enter twice in
  a row; a page command; a tile named "Taskade" still first for `task`; Markets' pairs still loading.

## Not included

- Searching tasks and notes from Jump.
- Hebrew keywords.
- Dates and birthdays in Timers.
- Crypto and stock conversions.

## Known limit

A new tab left open from before can overwrite a task, note or timer added in another tab, as it
already can with timers. Jump doesn't make that worse, and the fix (tabs hearing each other's
changes) is separate work.
