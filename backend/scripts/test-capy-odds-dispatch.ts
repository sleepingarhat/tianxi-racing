import { strict as assert } from 'node:assert';
import { dispatchTimeGate, maybeDispatchCapyOdds, normalizeGithubRepo } from '../src/lib/capy-odds-dispatch';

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
assert.equal(dispatchTimeGate(baseEnv, hk('2026-12-16T18:15:00')).reason, 'off-alignment');
ok(':15 tick does not dispatch (10-minute alignment)');
assert.equal(dispatchTimeGate(baseEnv, hk('2026-12-16T08:50:00')).reason, 'outside-window');
ok('before 09:00 HKT skips');
assert.equal(dispatchTimeGate(baseEnv, hk('2026-12-16T23:00:00')).reason, 'outside-window');
ok('23:00 HKT skips');
const due = dispatchTimeGate(baseEnv, hk('2026-12-16T18:10:00'));
assert.deepEqual(due, { dispatch: true, reason: 'due', hktDate: '2026-12-16' });
ok('18:10 HKT race evening is due');

// ── dispatch behaviour with mocks ──
function mockDb(count: number) {
  return {
    prepare: () => ({
      bind: () => ({ first: async () => ({ c: count }), run: async () => ({}) }),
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

console.log(`\n${n} checks passed`);
