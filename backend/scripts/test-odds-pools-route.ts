/**
 * Regression test: /api/odds/:date/:venue/pools was shadowed by
 * /:date/:venue/:raceNo (registered first), so 'pools' parsed as raceNo
 * and the route always returned 400. Also covers the race endpoint's
 * latest-per-pool query shape and that history/invalid params still work.
 * Runs against an in-memory SQLite with the production indexes.
 * Run: bun scripts/test-odds-pools-route.ts
 */
import { Database } from 'bun:sqlite';
import { oddsRoutes } from '../src/routes/odds';

const db = new Database(':memory:');
db.exec(`
  CREATE TABLE odds_snapshots (
    id TEXT PRIMARY KEY, race_date TEXT NOT NULL, venue TEXT NOT NULL,
    race_number INTEGER NOT NULL, pool_type TEXT NOT NULL,
    combination TEXT NOT NULL, odds REAL, snapshot_at TEXT NOT NULL,
    source_commit TEXT
  );
  CREATE INDEX idx_odds_race ON odds_snapshots (race_date, venue, race_number);
  CREATE INDEX idx_odds_lookup ON odds_snapshots (race_date, venue, race_number, pool_type, combination, snapshot_at);
  CREATE INDEX idx_odds_snapshot_at ON odds_snapshots (snapshot_at);
  CREATE TABLE pool_totals (
    id TEXT PRIMARY KEY, race_date TEXT NOT NULL, venue TEXT NOT NULL,
    race_number INTEGER NOT NULL, pool_type TEXT NOT NULL,
    total_investment REAL, snapshot_at TEXT NOT NULL
  );
  CREATE INDEX idx_pool_totals_race ON pool_totals (race_date, venue, race_number);
  CREATE INDEX idx_pool_totals_lookup ON pool_totals (race_date, venue, race_number, pool_type, snapshot_at);
`);

const insOdds = db.prepare(
  `INSERT INTO odds_snapshots VALUES (?, '2026-12-20', 'ST', ?, ?, ?, ?, ?, 'test')`,
);
let n = 0;
// Two snapshots per pool for R1; latest WIN 10:10, latest PLA 10:05 (staggered).
for (const [race, pool, combo, odds, at] of [
  [1, 'WIN', '1', 3.5, '2026-12-20T10:00:00Z'],
  [1, 'WIN', '2', 5.0, '2026-12-20T10:00:00Z'],
  [1, 'WIN', '1', 3.2, '2026-12-20T10:10:00Z'],
  [1, 'WIN', '2', 5.5, '2026-12-20T10:10:00Z'],
  [1, 'PLA', '1', 1.8, '2026-12-20T10:00:00Z'],
  [1, 'PLA', '1', 1.7, '2026-12-20T10:05:00Z'],
] as const) insOdds.run(`o${n++}`, race, pool, combo, odds, at);

const insPool = db.prepare(
  `INSERT INTO pool_totals VALUES (?, '2026-12-20', 'ST', ?, ?, ?, ?)`,
);
for (const [race, pool, total, at] of [
  [1, 'WIN', 1000, '2026-12-20T10:00:00Z'],
  [1, 'WIN', 2000, '2026-12-20T10:10:00Z'],
  [1, 'PLA', 500, '2026-12-20T10:10:00Z'],
  [2, 'WIN', 3000, '2026-12-20T10:10:00Z'],
] as const) insPool.run(`p${n++}`, race, pool, total, at);

// Minimal D1 shim over bun:sqlite.
const DB = {
  prepare(sql: string) {
    return {
      bind(...params: unknown[]) {
        return {
          async all() {
            return { results: db.prepare(sql).all(...(params as never[])) };
          },
        };
      },
    };
  },
};

let failures = 0;
function check(name: string, cond: boolean, extra?: unknown) {
  console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${cond ? '' : ' ' + JSON.stringify(extra)}`);
  if (!cond) failures++;
}

async function get(path: string) {
  const res = await oddsRoutes.request(path, {}, { DB } as never);
  return { status: res.status, body: (await res.json()) as any };
}

// The regression: pools must not be captured by /:raceNo.
const pools = await get('/2026-12-20/ST/pools');
check('pools returns 200 (not 400 shadowed by raceNo)', pools.status === 200, pools);
check(
  'pools returns latest per race/pool only (3 rows, R1 WIN=2000)',
  pools.body.pools?.length === 3 &&
    pools.body.pools.find((p: any) => p.race_number === 1 && p.pool_type === 'WIN')
      ?.total_investment === 2000,
  pools.body,
);

const race = await get('/2026-12-20/ST/1');
check('race returns 200', race.status === 200, race);
check(
  'race latest WIN odds + staggered PLA latest',
  race.body.winOdds?.['1'] === 3.2 && race.body.winOdds?.['2'] === 5.5 &&
    race.body.plaOdds?.['1'] === 1.7 && race.body.snapshotAt === '2026-12-20T10:10:00Z',
  race.body,
);
check('race poolTotals latest WIN=2000', race.body.poolTotals?.WIN === 2000, race.body);

const history = await get('/2026-12-20/ST/1/history/WIN');
check('history still works (4 WIN rows)', history.status === 200 && history.body.history?.length === 4, history);

const bad = await get('/2026-12-20/ST/abc');
check('non-numeric raceNo still 400', bad.status === 400, bad);

const empty = await get('/2026-12-21/ST/pools');
check('pools empty day 200 with []', empty.status === 200 && empty.body.pools?.length === 0, empty);

if (failures) {
  console.error(`${failures} failure(s)`);
  process.exit(1);
}
console.log('all odds route tests passed');
