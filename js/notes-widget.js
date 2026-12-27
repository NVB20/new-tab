// Notes: a pad saved as you type. Claude: a box that sends a message to a new chat on claude.ai.

import { el, icon, widgetHead } from './ui.js';
import { askChat } from './chrome-api.js';
import { mergeText, textEdit, movePos } from './merge.js';

export function mountNotes(root, store) {
  const notesArea = el('textarea', {
    class: 'notes-input',
    placeholder: 'Write something…',
    dir: 'auto',
    'aria-label': 'Notes',
    oninput: e => { if (!e.isComposing || store.get().notes === shown) save(); },
    oncompositionend: () => save(),
  });
  // The notes the box last showed or saved. They differ from the store's only when another tab's
  // change came while a word was being composed (Japanese, …): the box is left alone until then.
  let shown = '';
  function save() {
    const value = mergeText(shown, notesArea.value, store.get().notes);
    if (value === notesArea.value) shown = value;
    store.update(s => { s.notes = value; }, ['notes']);
    render(store.get());
  }

  root.append(el('section', { class: 'widget widget-notes' }, widgetHead('note', 'Notes'), el('div', { class: 'notes-scroll' }, notesArea)));

  let composing = false;
  notesArea.addEventListener('compositionstart', () => { composing = true; });
  notesArea.addEventListener('compositionend', () => { composing = false; }, true);

  // Text from elsewhere (another tab, Jump) goes in around the cursor, which stays by the same text.
  function render({ notes }) {
    if (composing || notesArea.value === notes) {
      if (!composing) shown = notes;
      return;
    }
    const change = textEdit(notesArea.value, notes);
    const { selectionStart, selectionEnd, selectionDirection, scrollTop } = notesArea;
    notesArea.value = notes;
    shown = notes;
    if (document.activeElement !== notesArea) return;
    notesArea.setSelectionRange(movePos(change, selectionStart), movePos(change, selectionEnd), selectionDirection);
    notesArea.scrollTop = scrollTop;
  }
  const unsubscribe = store.subscribe(render, ['notes']);
  render(store.get());
  return { destroy: unsubscribe };
}

// Enter sends to a new chat on claude.ai, Shift+Enter starts a new line, Ctrl+Enter sends in a
// new tab.
export function mountClaude(root, store) {
  const input = el('textarea', {
    class: 'notes-input claude-input',
    placeholder: 'Ask Claude…',
    dir: 'auto',
    rows: 1,
    'aria-label': 'Message for Claude',
    onkeydown: e => {
      if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
      e.preventDefault();
      send(e.ctrlKey || e.metaKey);
    },
  });
  const sendButton = el('button', {
    type: 'button',
    class: 'icon-btn claude-send',
    title: 'Send to Claude (Enter)',
    'aria-label': 'Send to Claude',
    onclick: e => send(e.ctrlKey || e.metaKey),
  }, icon('arrow-up', 16));
  root.append(el('section', { class: 'widget widget-claude' },
    widgetHead('claude', 'Claude'),
    el('div', { class: 'claude-box' }, input, sendButton)));

  function send(ctrl) {
    const text = input.value.trim();
    if (!text) return;
    input.value = '';
    askChat('claude', text, { newTab: ctrl || store.get().prefs.openInNewTab });
  }

  return { destroy() {} };
}
