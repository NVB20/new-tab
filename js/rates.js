// The exchange rate Jump converts with: the pair's live quote from Yahoo Finance, else the daily
// rates Markets falls back on. Only the pair is ever sent, never the amount.

import { feed, fetchJson, peek } from './net.js';
import { parseYahooSpark, parseFxPair, fxCurrencies, pairSymbol } from './feeds.js';
import { loadFx } from './markets-widget.js';

export const RATE_TTL = 60e3;
const SPARK = 'https://query1.finance.yahoo.com/v7/finance/spark';

// → { rate, via, at, date, error }. rate is null when there's none, not even a saved one; at is
// when it was fetched; date is a daily rate's day, else null; error is set when this fetch failed.
export async function loadRate(from, to) {
  const pair = `${from}/${to}`;
  const key = `jump:rate:${pair}`;
  const { data, error } = await feed(key, RATE_TTL, [
    {
      name: 'Yahoo Finance',
      load: async () => {
        const symbol = pairSymbol(pair);
        const charts = parseYahooSpark(await fetchJson(`${SPARK}?symbols=${encodeURIComponent(symbol)}&range=1d&interval=5m`));
        const rate = charts[symbol]?.quote.price;
        return rate > 0 ? { rate, via: 'Yahoo Finance', date: null } : null;
      },
    },
    {
      name: 'Daily rates',
      load: async () => {
        const { table, via } = await loadFx(fxCurrencies([pair]));
        const found = table && parseFxPair(table, pair);
        return found ? { rate: found.rate, via, date: found.date } : null;
      },
    },
  ]);
  return { rate: data?.rate ?? null, via: data?.via ?? '', date: data?.date ?? null, at: peek(key)?.at ?? 0, error };
}
