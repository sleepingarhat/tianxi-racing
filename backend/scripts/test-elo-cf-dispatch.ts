import { strict as assert } from 'node:assert';
import { decideEloDispatch, eloTimeGate, maybeDispatchElo } from '../src/lib/elo-cf-dispatch';

// Mock fetch + mock D1 only — this test never dispatches a real workflow.
const hk = (s: string) => Date.parse(`${s}+08:00`);
let n = 0;
const ok = (label: string) => { n++; console.log('PASS', label); };

const baseEnv = {
  ELO_CF_DISPATCH_ENABLED: '1',
  GITHUB_TOKEN: 'test-token',
  GITHUB_REPO: 'sleepingarhat/tianxi-racing',
} as any;

// ── time/switch gate (rollback = switch off) ──
assert.equal(eloTimeGate({ ...baseEnv, ELO_CF_DISPATCH_ENABLED: undefined }, hk('2026-12-19T06:15:00')).reason, 'disabled');
assert.equal(eloTimeGate({ ...baseEnv, ELO_CF_DISPATCH_ENABLED: '0' }, hk('2026-12-19T06:15:00')).reason, 'disabled');
ok('default off / rollback switch 0 disables');
assert.equal(eloTimeGate({ ...baseEnv, GITHUB_TOKEN: undefined }, hk('2026-12-19T06:15:00')).reason, 'github-token-not-configured');
ok('missing token skips');
assert.equal(eloTimeGate(baseEnv, hk('2026-12-19T06:10:00')).reason, 'off-alignment');
ok(':10 tick does not dispatch (15-minute alignment)');
assert.equal(eloTimeGate(baseEnv, hk('2026-12-19T18:00:00')).reason, 'outside-window');
assert.equal(eloTimeGate(baseEnv, hk('2026-12-19T23:45:00')).reason, 'outside-window');
ok('evening/night outside window skips');
assert.deepEqual(eloTimeGate(baseEnv, hk('2026-12-19T06:15:00')), { dispatch: true, reason: 'due', hktDate: '2026-12-19' });
ok('06:15 HKT is due');

// ── decision gate ──
const run = (id: number, status: string, conclusion: string | null, created: string, updated: string) =>
  ({ id, status, conclusion, created_at: new Date(hk(created)).toISOString(), updated_at: new Date(hk(updated)).toISOString() });
const now = hk('2026-12-19T06:15:00');
const poolOk = [run(11, 'completed', 'success', '2026-12-19T05:17:00', '2026-12-19T05:40:00')];

assert.equal(decideEloDispatch([], [], now).reason, 'pool-a-not-succeeded-today');
assert.equal(decideEloDispatch([run(10, 'completed', 'success', '2026-12-18T05:17:00', '2026-12-18T05:40:00')], [], now).reason, 'pool-a-not-succeeded-today');
assert.equal(decideEloDispatch([run(12, 'in_progress', null, '2026-12-19T05:17:00', '2026-12-19T05:20:00')], [], now).reason, 'pool-a-not-succeeded-today');
assert.equal(decideEloDispatch([run(13, 'completed', 'failure', '2026-12-19T05:17:00', '2026-12-19T05:30:00')], [], now).reason, 'pool-a-not-succeeded-today');
ok('no Pool A success today -> no dispatch');

assert.equal(decideEloDispatch(poolOk, [run(21, 'in_progress', null, '2026-12-19T01:13:00', '2026-12-19T01:20:00')], now).reason, 'elo-run-active');
assert.equal(decideEloDispatch(poolOk, [run(22, 'queued', null, '2026-12-19T06:00:00', '2026-12-19T06:00:00')], now).reason, 'elo-run-active');
ok('Elo run active -> no dispatch');

assert.equal(decideEloDispatch(poolOk, [run(23, 'completed', 'success', '2026-12-19T05:45:00', '2026-12-19T05:50:00')], now).reason, 'elo-already-ran-after-pool-a');
assert.equal(decideEloDispatch(poolOk, [run(24, 'completed', 'failure', '2026-12-19T05:45:00', '2026-12-19T05:50:00')], now).reason, 'elo-already-ran-after-pool-a');
ok('Elo already ran after Pool A (even failed) -> no re-dispatch');

const due = decideEloDispatch(poolOk, [run(25, 'completed', 'success', '2026-12-19T01:13:00', '2026-12-19T01:20:00')], now);
assert.deepEqual(due, { dispatch: true, reason: 'due', hktDate: '2026-12-19', poolRunId: 11 });
ok('Pool A success + Elo only ran 01:13 stale -> due');

// ── dispatch behaviour with mocks ──
function mockDb() {
  const receipts = new Set<number>();
  return {
    receipts,
    prepare: (sql: string) => ({
      bind: (...args: any[]) => ({
        run: async () => {
          if (sql.startsWith('INSERT OR IGNORE INTO elo_dispatch_receipts')) {
            const id = Number(args[1]);
            if (receipts.has(id)) return { meta: { changes: 0 } };
            receipts.add(id);
            return { meta: { changes: 1 } };
          }
          return { meta: { changes: 1 } };
        },
      }),
      run: async () => ({}),
    }),
  } as any;
}

function mockFetch(poolRuns: any[], eloRuns: any[], dispatchStatus = 204) {
  const calls: Array<{ url: string; init: any }> = [];
  const fn = async (url: any, init: any) => {
    calls.push({ url: String(url), init });
    if (String(url).includes('capy_d1_sync_pool_a.yml/runs')) {
      return new Response(JSON.stringify({ workflow_runs: poolRuns }), { status: 200 });
    }
    if (String(url).includes('elo-post-race.yml/runs')) {
      return new Response(JSON.stringify({ workflow_runs: eloRuns }), { status: 200 });
    }
    return new Response(null, { status: dispatchStatus });
  };
  return { fn: fn as any, calls };
}

const poolJson = [{ id: 11, status: 'completed', conclusion: 'success', created_at: new Date(hk('2026-12-19T05:17:00')).toISOString(), updated_at: new Date(hk('2026-12-19T05:40:00')).toISOString() }];
const eloStale = [{ id: 25, status: 'completed', conclusion: 'success', created_at: new Date(hk('2026-12-19T01:13:00')).toISOString(), updated_at: new Date(hk('2026-12-19T01:20:00')).toISOString() }];

let db = mockDb();
let m = mockFetch(poolJson, eloStale);
let r = await maybeDispatchElo({ ...baseEnv, DB: db }, now, m.fn);
assert.deepEqual(r, { ok: true, action: 'dispatched', githubStatus: 204, poolRunId: 11 });
const post = m.calls.find((c) => c.init?.method === 'POST');
assert.ok(post);
assert.equal(post!.url, 'https://api.github.com/repos/sleepingarhat/tianxi-racing/actions/workflows/elo-post-race.yml/dispatches');
assert.deepEqual(JSON.parse(post!.init.body), { ref: 'main', inputs: { start_date: '', force_full_recompute: 'false' } });
ok('due -> dispatches elo-post-race on main, blank start_date (14d incremental)');

// Same Pool A run again: receipt blocks a second dispatch.
m = mockFetch(poolJson, eloStale);
r = await maybeDispatchElo({ ...baseEnv, DB: db }, hk('2026-12-19T06:30:00'), m.fn);
assert.deepEqual(r, { ok: true, action: 'already-dispatched-for-pool-a', poolRunId: 11 });
assert.equal(m.calls.filter((c) => c.init?.method === 'POST').length, 0);
ok('receipt dedupe: same Pool A run never dispatches twice');

// Disabled switch: zero GitHub calls at all.
m = mockFetch(poolJson, eloStale);
r = await maybeDispatchElo({ ...baseEnv, ELO_CF_DISPATCH_ENABLED: '0', DB: mockDb() }, now, m.fn);
assert.deepEqual(r, { ok: true, action: 'disabled' });
assert.equal(m.calls.length, 0);
ok('rollback switch off -> zero calls');

// GitHub rejects dispatch: failure surfaces, claim stays (no retry storm).
db = mockDb();
m = mockFetch(poolJson, eloStale, 403);
r = await maybeDispatchElo({ ...baseEnv, DB: db }, now, m.fn);
assert.deepEqual(r, { ok: false, action: 'github-dispatch-failed', githubStatus: 403, poolRunId: 11 });
m = mockFetch(poolJson, eloStale, 204);
r = await maybeDispatchElo({ ...baseEnv, DB: db }, hk('2026-12-19T06:30:00'), m.fn);
assert.equal(r.action, 'already-dispatched-for-pool-a');
ok('dispatch failure surfaces, no retry for same Pool A run');

// Run-list fetch failure: no dispatch, no throw.
r = await maybeDispatchElo({ ...baseEnv, DB: mockDb() }, now, (async () => { throw new Error('network down'); }) as any);
assert.deepEqual(r, { ok: false, action: 'github-fetch-failed' });
ok('fetch throw surfaces as failure, no throw');

console.log(`\n${n} checks passed`);
