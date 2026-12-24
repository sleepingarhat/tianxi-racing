import { strict as assert } from 'node:assert';
import { dispatchTimeGate, maybeDispatchCapyOdds, normalizeGithubRepo, slotKey } from '../src/lib/capy-odds-dispatch';

// Mock fetch + mock D1 only — this test never dispatches a real workflow.
const hk = (s: string) => Date.parse(`${s}+08:00`);
let n = 0;
const ok = (label: string) => { n++; console.log('PASS', label); };

const baseEnv = {
  CAPY_ODDS_DISPATCH_ENABLED: '1',
  GITHUB_TOKEN: 'test-token',
  GITHUB_REPO: 'sleepingarhat/tianxi-racing',
} as any;

// ── time gate ──
assert.equal(dispatchTimeGate({ ...baseEnv, CAPY_ODDS_DISPATCH_ENABLED: undefined }, hk('2026-12-16T18:10:00')).reason, 'disabled');
ok('default off without switch');
assert.equal(dispatchTimeGate({ ...baseEnv, GITHUB_TOKEN: undefined }, hk('2026-12-16T18:10:00')).reason, 'github-token-not-configured');
ok('missing token skips');
assert.equal(dispatchTimeGate(baseEnv, hk('2026-12-16T18:15:00')).reason, 'catchup-check');
ok(':15 tick is catch-up check, not a fresh dispatch');
assert.equal(dispatchTimeGate(baseEnv, hk('2026-12-16T08:50:00')).reason, 'outside-window');
ok('before 09:00 HKT skips');
assert.equal(dispatchTimeGate(baseEnv, hk('2026-12-16T23:00:00')).reason, 'outside-window');
ok('23:00 HKT skips');
const due = dispatchTimeGate(baseEnv, hk('2026-12-16T18:10:00'));
assert.deepEqual(due, { dispatch: true, reason: 'due', hktDate: '2026-12-16' });
ok('18:10 HKT race evening is due');

// ── dispatch behaviour with mocks ──
function mockDb(count: number, receipts: any[] = []) {
  return {
    receipts,
    prepare: (sql: string) => ({
      bind: (...args: any[]) => ({
        first: async () => sql.includes('capy_dispatch_receipts')
          ? { c: receipts.filter(r => r.slot === args[0] && r.action.startsWith('dispatched')).length }
          : { c: count },
        run: async () => {
          if (sql.startsWith('INSERT INTO capy_dispatch_receipts')) receipts.push({ action: args[1], slot: args[4] });
          return {};
        },
      }),
      run: async () => ({}),
    }),
  } as any;
}

// ── repo normalisation (secret predates repo consolidation) ──
assert.equal(normalizeGithubRepo('sleepingarhat/tianxi-racing'), 'sleepingarhat/tianxi-racing');
assert.equal(normalizeGithubRepo('sleepingarhat/tianxi-backend'), 'sleepingarhat/tianxi-racing');
assert.equal(normalizeGithubRepo('https://github.com/sleepingarhat/tianxi-database.git'), 'sleepingarhat/tianxi-racing');
assert.equal(normalizeGithubRepo(' sleepingarhat/tianxi-racing/ '), 'sleepingarhat/tianxi-racing');
ok('repo secret normalised to current owner/repo');

let calls: Array<{ url: string; init: any }> = [];
const mockFetch = (status: number) => async (url: any, init: any) => {
  calls.push({ url: String(url), init });
  return new Response(null, { status });
};

calls = [];
let r = await maybeDispatchCapyOdds({ ...baseEnv, DB: mockDb(0) }, hk('2026-12-16T18:10:00'), mockFetch(204) as any);
assert.deepEqual(r, { ok: true, action: 'no-local-race-day' });
assert.equal(calls.length, 0);
ok('no local race day -> zero dispatch');

calls = [];
r = await maybeDispatchCapyOdds({ ...baseEnv, DB: mockDb(108) }, hk('2026-12-16T18:10:00'), mockFetch(204) as any);
assert.deepEqual(r, { ok: true, action: 'dispatched', githubStatus: 204 });
assert.equal(calls.length, 1);
assert.equal(calls[0].url, 'https://api.github.com/repos/sleepingarhat/tianxi-racing/actions/workflows/capy_odds.yml/dispatches');
assert.deepEqual(JSON.parse(calls[0].init.body), { ref: 'main', inputs: { pools: '', since: '' } });
assert.equal(calls[0].init.headers.Authorization, 'Bearer test-token');
ok('race day dispatches capy_odds on main with blank inputs');

calls = [];
r = await maybeDispatchCapyOdds({ ...baseEnv, DB: mockDb(108) }, hk('2026-12-16T18:20:00'), mockFetch(403) as any);
assert.deepEqual(r, { ok: false, action: 'github-dispatch-failed', githubStatus: 403 });
ok('github 403 surfaces as failure, no throw');

r = await maybeDispatchCapyOdds(
  { ...baseEnv, DB: mockDb(108) },
  hk('2026-12-16T18:30:00'),
  (async () => { throw new Error('network down'); }) as any,
);
assert.deepEqual(r, { ok: false, action: 'github-fetch-failed' });
ok('fetch throw surfaces as failure, no throw');


// ── hardening: catch-up + dedupe + slot ──
assert.equal(slotKey(hk('2026-12-23T21:55:00'), -5), '2026-12-23T21:50');
ok('slot key floors to 10-minute HKT slot');
assert.equal(dispatchTimeGate(baseEnv, hk('2026-12-23T21:55:00')).reason, 'catchup-check');
ok(':55 tick is catch-up check for missed :50 slot');

calls = [];
const receipts: any[] = [];
r = await maybeDispatchCapyOdds({ ...baseEnv, DB: mockDb(108, receipts) }, hk('2026-12-23T21:55:00'), mockFetch(204) as any);
assert.deepEqual(r, { ok: true, action: 'dispatched-catchup', githubStatus: 204 });
assert.equal(receipts[0].slot, '2026-12-23T21:50');
ok('missed slot catch-up dispatches and receipts the missed slot');

calls = [];
r = await maybeDispatchCapyOdds({ ...baseEnv, DB: mockDb(108, receipts) }, hk('2026-12-23T21:55:00'), mockFetch(204) as any);
assert.deepEqual(r, { ok: true, action: 'already-dispatched' });
assert.equal(calls.length, 0);
ok('already-dispatched slot does not double dispatch');
console.log(`\n${n} checks passed`);
