import { Hono } from 'hono';
import type { Env } from '../types';

export const oddsRoutes = new Hono<{ Bindings: Env }>();

// D1 cost fix (2026-12-27): latest-odds query was 70,514 rows_read/exec and
// polling clients each hit D1 (217M on 2026-12-26). 30s in-isolate cache per
// race; odds snapshots land every 5-10 min, so 30s staleness is immaterial.
const oddsLatestCache = new Map<string, { at: number; body: any }>();

// GET /api/odds/:date/:venue/pools — Pool totals for all races on a day
// NOTE: must be registered BEFORE /:date/:venue/:raceNo — Hono matches in
// registration order, so 'pools' was captured as raceNo (Number('pools') is
// NaN) and this route always answered 400 Invalid params (observed live
// 2026-12-20 and 2026-12-22).
// Returns only the latest snapshot per (race, pool): the previous query
// returned every snapshot of the day (~5.5k rows for 2026-12-20 ST).
// idx_pool_totals_lookup (race_date, venue, race_number, pool_type,
// snapshot_at) makes the correlated MAX an index tail lookup.
oddsRoutes.get('/:date/:venue/pools', async (c) => {
  const date  = c.req.param('date');
  const venue = c.req.param('venue').toUpperCase();

  const { results } = await c.env.DB.prepare(`
    SELECT race_number, pool_type, total_investment, snapshot_at
    FROM pool_totals p
    WHERE race_date = ? AND venue = ?
      AND snapshot_at = (
        SELECT MAX(snapshot_at) FROM pool_totals
        WHERE race_date = p.race_date AND venue = p.venue
          AND race_number = p.race_number AND pool_type = p.pool_type
      )
    ORDER BY race_number, pool_type
  `).bind(date, venue).all();

  return c.json({ date, venue, pools: results ?? [] });
});

// GET /api/odds/:date/:venue/:raceNo — 最新賠率快照（按日期/場地/場次）
// Schema: odds_snapshots(race_date, venue, race_number, pool_type, combination, odds, snapshot_at)
oddsRoutes.get('/:date/:venue/:raceNo', async (c) => {
  const date    = c.req.param('date');    // YYYY-MM-DD
  const venue   = c.req.param('venue').toUpperCase();  // ST | HV
  const raceNo  = Number(c.req.param('raceNo'));

  if (!date || !venue || isNaN(raceNo)) {
    return c.json({ error: 'Invalid params. Use /api/odds/YYYY-MM-DD/ST|HV/1' }, 400);
  }
  const cacheKey = `${date}|${venue}|${raceNo}`;
  const hit = oddsLatestCache.get(cacheKey);
  if (hit && Date.now() - hit.at < 30_000) return c.json(hit.body);

  // Get the latest snapshot timestamp for this race so we return a coherent set
  const { results: snapRows } = await c.env.DB.prepare(`
    SELECT MAX(snapshot_at) AS latest
    FROM odds_snapshots
    WHERE race_date = ? AND venue = ? AND race_number = ? AND pool_type = 'WIN'
  `).bind(date, venue, raceNo).all();

  const latest = (snapRows?.[0] as any)?.latest ?? null;
  if (!latest) {
    return c.json({ error: '暫時冇賠率數據', date, venue, raceNo }, 404);
  }

  // Latest snapshot per pool_type. The previous correlated-subquery form
  // re-ran MAX(snapshot_at) for every row of the race (~65k rows for
  // 2026-12-20 ST R6) and idx_odds_lookup has combination before
  // snapshot_at, so each MAX scanned the whole pool — the endpoint took
  // ~34s and returned 500 live on 2026-12-22 (all races probed).
  // Grouping first computes each pool's latest once.
  const { results } = await c.env.DB.prepare(`
    SELECT o.pool_type, o.combination, o.odds, o.snapshot_at
    FROM odds_snapshots o
    JOIN (
      SELECT pool_type, MAX(snapshot_at) AS latest
      FROM odds_snapshots
      WHERE race_date = ? AND venue = ? AND race_number = ?
      GROUP BY pool_type
    ) m ON m.pool_type = o.pool_type AND o.snapshot_at = m.latest
    WHERE o.race_date = ? AND o.venue = ? AND o.race_number = ?
    ORDER BY o.pool_type, CAST(o.combination AS INTEGER)
  `).bind(date, venue, raceNo, date, venue, raceNo).all();

  // Also fetch pool totals for same snapshot time (nearest available)
  const { results: poolResults } = await c.env.DB.prepare(`
    SELECT pool_type, total_investment, snapshot_at
    FROM pool_totals
    WHERE race_date = ? AND venue = ? AND race_number = ?
    ORDER BY snapshot_at DESC
    LIMIT 20
  `).bind(date, venue, raceNo).all();

  const poolTotals: Record<string, number | null> = {};
  for (const p of (poolResults ?? [])) {
    const r = p as any;
    if (!poolTotals[r.pool_type]) poolTotals[r.pool_type] = r.total_investment;
  }

  // Group WIN odds by combination (horse number) for easy rendering
  const winOdds: Record<string, number | null> = {};
  const plaOdds: Record<string, number | null> = {};
  for (const row of (results ?? [])) {
    const r = row as any;
    if (r.pool_type === 'WIN') winOdds[r.combination] = r.odds;
    if (r.pool_type === 'PLA') plaOdds[r.combination] = r.odds;
  }

  c.header('Cache-Control', 'public, s-maxage=30, stale-while-revalidate=60');
  const body = {
    date, venue, raceNo,
    live: false,
    snapshotAt: latest,
    winOdds,
    plaOdds,
    poolTotals,
    allEntries: (results ?? []).map((r: any) => ({
      pool: r.pool_type,
      combination: r.combination,
      odds: r.odds,
    })),
  };
  if (oddsLatestCache.size > 128) oddsLatestCache.clear();
  oddsLatestCache.set(cacheKey, { at: Date.now(), body });
  return c.json(body);
});

// GET /api/odds/:date/:venue/:raceNo/history/:pool — 賠率走勢歷史（某彩池）
oddsRoutes.get('/:date/:venue/:raceNo/history/:pool', async (c) => {
  const date   = c.req.param('date');
  const venue  = c.req.param('venue').toUpperCase();
  const raceNo = Number(c.req.param('raceNo'));
  const pool   = c.req.param('pool').toUpperCase();

  const { results } = await c.env.DB.prepare(`
    SELECT combination, odds, snapshot_at
    FROM odds_snapshots
    WHERE race_date = ? AND venue = ? AND race_number = ? AND pool_type = ?
    ORDER BY snapshot_at ASC, CAST(combination AS INTEGER)
  `).bind(date, venue, raceNo, pool).all();

  return c.json({ date, venue, raceNo, pool, history: results ?? [] });
});
