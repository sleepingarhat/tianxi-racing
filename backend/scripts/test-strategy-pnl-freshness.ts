// Regression: strategy-pnl must not freeze a race-day row written mid-meeting.
// 2026-12-13: aggregate built at 18:00 HKT counted 7 of 10 races (cost short $1,590).
import assert from 'node:assert/strict';
import { strategyPnlDayNeedsRefresh, strategyPnlAggregateStale } from '../src/routes/analyze';

const now = Date.parse('2026-12-13T12:00:00Z');
const iso = (msAgo: number) => new Date(now - msAgo).toISOString();

// Day cache freshness
assert.equal(strategyPnlDayNeedsRefresh({ summary: { boxDivsFetched: false } }, now), true);
assert.equal(strategyPnlDayNeedsRefresh({ summary: { boxDivsFetched: true, boxDivsComplete: true }, cachedAt: iso(60_000) }, now), false);
assert.equal(strategyPnlDayNeedsRefresh({ summary: { boxDivsFetched: true, boxDivsComplete: false }, cachedAt: iso(5 * 60_000) }, now), false);
assert.equal(strategyPnlDayNeedsRefresh({ summary: { boxDivsFetched: true, boxDivsComplete: false }, cachedAt: iso(25 * 60_000) }, now), true);

// Aggregate freshness
const base = { to: '2026-12-13', generatedAt: iso(2 * 3600_000), pendingRecent: 0, latestResultMark: { date: '2026-12-13', rows: 98 } };
assert.equal(strategyPnlAggregateStale(base, '2026-12-13', now, { date: '2026-12-13', rows: 98 }), false, 'unchanged results -> fresh');
assert.equal(strategyPnlAggregateStale(base, '2026-12-13', now, { date: '2026-12-13', rows: 140 }), true, 'more result rows -> stale');
assert.equal(strategyPnlAggregateStale(base, '2026-12-13', now, { date: '2026-12-14', rows: 12 }), true, 'new meeting -> stale');
assert.equal(strategyPnlAggregateStale({ ...base, latestResultMark: undefined }, '2026-12-13', now, { date: '2026-12-13', rows: 98 }), true, 'legacy cache without mark -> stale once');
assert.equal(strategyPnlAggregateStale({ ...base, pendingRecent: 1 }, '2026-12-13', now, { date: '2026-12-13', rows: 98 }), true, 'pending day older than 20 min -> stale');
assert.equal(strategyPnlAggregateStale({ ...base, pendingRecent: 1, generatedAt: iso(5 * 60_000) }, '2026-12-13', now, { date: '2026-12-13', rows: 98 }), false);
assert.equal(strategyPnlAggregateStale({ ...base, to: '2026-12-12' }, '2026-12-13', now, null), true, 'UTC day change -> stale');
assert.equal(strategyPnlAggregateStale({ ...base, generatedAt: iso(7 * 3600_000) }, '2026-12-13', now, null), true, '>6h -> stale');
console.log('strategy-pnl freshness: all assertions passed');
