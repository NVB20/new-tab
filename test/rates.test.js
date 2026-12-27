import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';

// net.js uses the browser's localStorage; a Map-backed stand-in is enough here.
const memory = new Map();
globalThis.localStorage = {
  getItem: k => (memory.has(k) ? memory.get(k) : null),
  setItem: (k, v) => memory.set(k, String(v)),
  removeItem: k => memory.delete(k),
  get length() { return memory.size; },
  key: i => [...memory.keys()][i] ?? null,
};
// ui.js, which markets-widget.js imports, listens on the window as it loads.
globalThis.addEventListener ??= () => {};
const { loadRate, RATE_TTL } = await import('../js/rates.js');

const realFetch = globalThis.fetch;
const realNow = Date.now;
let asked = [];
// answers: part of an address → the JSON it gives; any other address can't be reached.
function serve(answers) {
  globalThis.fetch = async url => {
    asked.push(String(url));
    const hit = Object.entries(answers).find(([part]) => String(url).includes(part));
    if (!hit) throw new TypeError('Failed to fetch');
    return new Response(JSON.stringify(hit[1]), { headers: { 'content-type': 'application/json' } });
  };
}
const yahoo = price => ({ spark: { result: [{ symbol: 'USDILS=X', response: [{ meta: { regularMarketPrice: price } }] }] } });
const daily = { base: 'EUR', rates: { '2026-12-24': { USD: 1.25, ILS: 4.5 } } };

beforeEach(() => { memory.clear(); asked = []; });
afterEach(() => { globalThis.fetch = realFetch; Date.now = realNow; });

test('the live rate comes from Yahoo Finance, once a minute', async () => {
  serve({ 'yahoo.com': yahoo(3.655) });
  const r = await loadRate('USD', 'ILS');
  assert.deepEqual([r.rate, r.via, r.date, r.error], [3.655, 'Yahoo Finance', null, undefined]);
  assert.ok(r.at > 0);
  await loadRate('USD', 'ILS');
  assert.equal(asked.length, 1);
  assert.ok(asked[0].includes('symbols=USDILS%3DX'));
});

test('while Yahoo Finance is down the daily rate answers, with its day', async () => {
  serve({ 'frankfurter.dev': daily });
  const r = await loadRate('USD', 'ILS');
  assert.deepEqual([r.rate, r.via, r.date], [3.6, 'Frankfurter', '2026-12-24']);
});

test('with nothing answering, the last saved rate stays, with its own time and the error', async () => {
  serve({ 'yahoo.com': yahoo(3.655) });
  const first = await loadRate('USD', 'ILS');
  serve({});
  const later = realNow() + RATE_TTL + 1000;
  Date.now = () => later;
  const r = await loadRate('USD', 'ILS');
  assert.equal(r.rate, 3.655);
  assert.equal(r.at, first.at);
  assert.ok(r.error);
});

test('with nothing answering and nothing saved there is no rate', async () => {
  serve({});
  const r = await loadRate('USD', 'ILS');
  assert.equal(r.rate, null);
  assert.ok(r.error);
});
