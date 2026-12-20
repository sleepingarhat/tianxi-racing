import { strict as assert } from 'node:assert';
import { goingContentHash, goingTimeGate, maybeRecordGoingSnapshot, parseGoingMeetings } from '../src/lib/going-snapshot';
import { lateSnapshotPlan } from '../src/lib/odds-collection';

// Mock fetch + mock D1 only — no real HKJC query, no real D1 write.
const hk = (s: string) => Date.parse(`${s}+08:00`);
let n = 0;
const ok = (label: string) => { n++; console.log('PASS', label); };

// ── going gate: default off / rollback / alignment / window ──
assert.equal(goingTimeGate({} as any, hk('2026-12-20T11:00:00')).reason, 'disabled');
assert.equal(goingTimeGate({ GOING_SNAPSHOT_ENABLED: '0' } as any, hk('2026-12-20T11:00:00')).reason, 'disabled');
ok('going default off / rollback 0 disables');
const genv = { GOING_SNAPSHOT_ENABLED: '1' } as any;
assert.equal(goingTimeGate(genv, hk('2026-12-20T11:05:00')).reason, 'off-alignment');
assert.equal(goingTimeGate(genv, hk('2026-12-20T06:00:00')).reason, 'outside-window');
assert.equal(goingTimeGate(genv, hk('2026-12-20T23:00:00')).reason, 'outside-window');
assert.deepEqual(goingTimeGate(genv, hk('2026-12-20T11:00:00')), { record: true, reason: 'due', hktDate: '2026-12-20' });
ok('going 15-min alignment + 07:00-23:00 window');

// ── going parse: identity filter, grass vs AWT, readings preserved ──
const body = { data: { commonMeetings: [
  { date: '2026-12-20', venueCode: 'ST', status: 'STARTED', course: { chinese: '"C+3" 賽道' },
    penetrometerReadings: [{ reading: '2.72', readingTime: '2026-12-20T08:00:00+08:00' }, { reading: '2.73', readingTime: '2026-12-20T11:30:00+08:00' }],
    hammerReadings: [],
    races: [
      { no: 1, go_ch: '好地', go_en: 'GOOD', status: 'STARTED', raceTrack: { code: 'TURF' } },
      { no: 2, go_ch: '好地至黏地', go_en: 'GOOD TO YIELDING', status: 'DEFINED', raceTrack: { code: 'TURF' } },
      { no: 3, go_ch: '好地', go_en: 'GOOD', status: 'DEFINED', raceTrack: { code: 'AWT' } },
    ] },
  { date: '2026-12-23', venueCode: 'HV', status: 'DEFINED', races: [{ no: 1, go_ch: '好地', raceTrack: { code: 'TURF' } }] },
  { date: '2026-12-20', venueCode: 'XX', status: 'DEFINED', races: [{ no: 1, go_ch: '好地', raceTrack: { code: 'TURF' } }] },
] } };
const rows = parseGoingMeetings(body, '2026-12-20');
assert.equal(rows.length, 1);
assert.equal(rows[0].going, '好地 / 好地至黏地');
assert.equal(rows[0].penetrometer, '2.72@2026-12-20T08:00:00+08:00 | 2.73@2026-12-20T11:30:00+08:00');
assert.equal(JSON.parse(rows[0].per_race_going).length, 3);
ok('going parse filters date/venue, keeps per-race + readings');
assert.throws(() => parseGoingMeetings({ errors: [{}] }, '2026-12-20'));
ok('going parse rejects graphql errors');
assert.equal(await goingContentHash(rows[0]), await goingContentHash({ ...rows[0] }));
assert.notEqual(await goingContentHash(rows[0]), await goingContentHash({ ...rows[0], going: '黏地' }));
ok('going content hash stable, changes with going');

// ── going record: race-day gate + dedupe ──
function mockDb(entriesToday: number) {
  const inserted = new Set<string>();
  return {
    inserted,
    prepare: (sql: string) => ({
      bind: (...args: any[]) => ({
        first: async () => ({ n: entriesToday }),
        run: async () => {
          if (sql.startsWith('INSERT OR IGNORE INTO going_snapshots')) {
            const key = `${args[1]}|${args[2]}|${args[9]}`;
            if (inserted.has(key)) return { meta: { changes: 0 } };
            inserted.add(key); return { meta: { changes: 1 } };
          }
          return { meta: { changes: 0 } };
        },
      }),
      run: async () => ({ meta: { changes: 0 } }),
    }),
  };
}
let fetchCalls = 0;
(globalThis as any).fetch = async () => { fetchCalls++; return { ok: true, json: async () => body }; };

const noRace = await maybeRecordGoingSnapshot({ ...genv, DB: mockDb(0) } as any, hk('2026-12-20T11:00:00'));
assert.equal(noRace.action, 'no-race-today'); assert.equal(fetchCalls, 0);
ok('going no race today -> no HKJC query');

const db = mockDb(154);
const first = await maybeRecordGoingSnapshot({ ...genv, DB: db } as any, hk('2026-12-20T11:00:00'));
assert.deepEqual([first.action, first.written], ['recorded', 1]);
const again = await maybeRecordGoingSnapshot({ ...genv, DB: db } as any, hk('2026-12-20T11:15:00'));
assert.deepEqual([again.action, again.written], ['unchanged', 0]);
ok('going recorded once, unchanged content deduped');

// ── late odds plan: T-2/T-1 inside the 5-minute tick window ──
const race = (no: number, post: string) => ({ venue: 'ST', race_number: no, post_time: new Date(hk(post)).toISOString() });
const tick = hk('2026-12-20T12:25:00'); // T-5 tick for 12:30 post
assert.deepEqual(lateSnapshotPlan([race(1, '2026-12-20T12:30:00')], tick, false), []);
ok('late odds switch off -> empty plan (rollback)');
assert.deepEqual(
  lateSnapshotPlan([race(1, '2026-12-20T12:30:00'), race(2, '2026-12-20T13:00:00')], tick, true)
    .map((i) => [i.race_number, i.offsetSec]),
  [[1, 120], [1, 60]]);
ok('late odds plan T-2/T-1 for next race only');
assert.deepEqual(lateSnapshotPlan([race(1, '2026-12-20T12:30:00')], hk('2026-12-20T12:20:00'), true), []);
assert.deepEqual(lateSnapshotPlan([race(1, '2026-12-20T12:30:00')], hk('2026-12-20T12:29:30'), true), []);
ok('late odds no plan outside window / after T-1');
assert.deepEqual(
  lateSnapshotPlan([race(1, '2026-12-20T12:32:00')], hk('2026-12-20T12:30:00'), true).map((i) => i.offsetSec),
  [60]);
ok('late odds unaligned post keeps only future offset');

console.log(`\n${n} tests passed`);
