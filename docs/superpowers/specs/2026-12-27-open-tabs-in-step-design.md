# Open new tabs keep each other's changes

Each open new tab holds the whole state and saved all of it on any change, so a tab left open
overwrote what another had added since. Now tabs merge.

- **Merge** (`js/merge.js`, pure): three-way, from the state both tabs last had (`base` in
  `js/store.js`). Lists merge by item id, settings key by key, notes as text, the daily task counts
  by adding up. What one side changed is taken from it. Both changed the same field: the tab doing
  the merge, whose edit isn't saved yet, wins. An edit beats a deletion. A countdown is taken whole.
- **Layouts** merge as an arrangement plus each copy's settings by id. Two arrangements that clash:
  this tab's stays. A widget removed in one tab goes even if its settings were changed in the other.
- **Hearing of a save:** `chrome.storage.onChanged` (the `storage` event in the static preview) is
  only a nudge. The tab then reads storage, because an event can arrive late with an older state.
- **Saving:** 200 ms after a change the tab reads, merges, then writes. A tab writes only when it has
  something of its own unsaved, so nothing echoes. `flush` (the tab is going) writes at once.
  Restore, import and Reset write at once without merging: they replace everything.
- **Selected group:** each tab keeps its own. The saved one, for new tabs, is the last one picked.
- **GitHub token:** never part of the merge. Written only by a tab where it was changed; the others
  hear of it through the `storage` event.
- **Pointer down or dragging** (`store.hold`, from `main.js`): others' changes and this tab's save wait.
- **Subscribers** get a third argument, `{ base, theirs }`, for a change from another tab. Layout mode
  merges it into what Cancel brings back, Tasks keeps a task being typed in, Preferences redraws,
  and setup closes when it was finished elsewhere.
- **Calculator** saves all its numbers when a field is left, so it does the same merge itself, against
  what was saved when it read them.

Left out: a lock between tabs. Two tabs writing within the same few milliseconds could still lose
one change, which one person using the page won't run into.
