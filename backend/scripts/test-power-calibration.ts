#!/usr/bin/env tsx
/**
 * Power calibration of p_win (2026-12-18): p' ∝ p^a within the field.
 * Locks: ranking/top1/top4 invariance, a=1 rollback identity, pTop3/pTop4
 * recomputed from calibrated p_win, fit recovers a known exponent, undo
 * round-trip, invalid a sanitised to 1.
 * Run: tsx scripts/test-power-calibration.ts
 */
import {
  applyPowerCalibration, undoPowerCalibration, fitPowerA,
  powerFieldLogLoss, sanitizePowerA, type PowerField,
} from '../src/lib/calibration';
import { computeRaceProbabilities } from '../src/lib/pl-prob';

let failures = 0;
function assert(cond: boolean, msg: string) {
  if (cond) { console.log('  PASS  ' + msg); }
  else { console.error('  FAIL  ' + msg); failures++; }
}
const close = (x: number, y: number, eps = 1e-9) => Math.abs(x - y) < eps;

// Deterministic pseudo-random fields.
let seed = 42;
const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const fields: number[][] = [];
for (let f = 0; f < 300; f++) {
  const n = 8 + Math.floor(rnd() * 7);
  fields.push(Array.from({ length: n }, () => (rnd() - 0.5) * 4));
}

for (const a of [0.5, 0.847, 1, 1.3]) {
  let invariant = true, sums = true, ordered = true;
  for (const scores of fields) {
    const raw = computeRaceProbabilities(scores, 1);
    const cal = computeRaceProbabilities(scores, a);
    const top = (p: number[], k: number) =>
      p.map((x, i) => [x, i] as const).sort((x, y) => y[0] - x[0]).slice(0, k).map(([, i]) => i).sort((x, y) => x - y).join(',');
    if (top(raw.pWin, 1) !== top(cal.pWin, 1) || top(raw.pWin, 4) !== top(cal.pWin, 4)) invariant = false;
    if (!close(cal.pWin.reduce((s, x) => s + x, 0), 1, 1e-9)) sums = false;
    for (let i = 0; i < scores.length; i++) {
      if (!(cal.pWin[i]! <= cal.pTop3[i]! + 1e-12 && cal.pTop3[i]! <= cal.pTop4[i]! + 1e-12)) ordered = false;
    }
    // pWin must equal p^a renormalised, and pTop from calibrated worth.
    const expect = applyPowerCalibration(raw.pWin, a);
    for (let i = 0; i < scores.length; i++) if (!close(cal.pWin[i]!, expect[i]!, 1e-9)) invariant = false;
  }
  assert(invariant, `a=${a}: top1/top4 sets invariant, pWin = p^a renormalised (300 fields)`);
  assert(sums, `a=${a}: calibrated pWin sums to 1`);
  assert(ordered, `a=${a}: pWin <= pTop3 <= pTop4 (recomputed from calibrated pWin)`);
}

// a=1 rollback identity vs legacy call without the argument.
{
  const scores = fields[0]!;
  const legacy = computeRaceProbabilities(scores);
  const rollback = computeRaceProbabilities(scores, 1);
  assert(legacy.pWin.every((x, i) => close(x, rollback.pWin[i]!)) &&
         legacy.pTop3.every((x, i) => close(x, rollback.pTop3[i]!)),
    'a=1 identical to pre-calibration behaviour');
  assert(sanitizePowerA(0) === 1 && sanitizePowerA(NaN) === 1 && sanitizePowerA(99) === 1 &&
         sanitizePowerA(undefined) === 1 && sanitizePowerA(0.85) === 0.85,
    'invalid exponent sanitised to rollback 1');
}

// Undo round-trip (monthly refit undoes the served exponent).
{
  const p = [0.4, 0.25, 0.15, 0.1, 0.06, 0.04];
  const back = undoPowerCalibration(applyPowerCalibration(p, 0.847), 0.847);
  assert(back.every((x, i) => close(x, p[i]!, 1e-9)), 'undo(apply(p, a), a) = p');
}

// Fit recovers a known exponent: outcomes drawn from p^0.8, model states p.
{
  const sim: PowerField[] = [];
  for (let f = 0; f < 4000; f++) {
    const n = 12;
    const scores = Array.from({ length: n }, () => (rnd() - 0.5) * 3.5);
    const stated = computeRaceProbabilities(scores, 1).pWin;
    const truth = applyPowerCalibration(stated, 0.8);
    let u = rnd(), winner = n - 1;
    for (let i = 0; i < n; i++) { u -= truth[i]!; if (u <= 0) { winner = i; break; } }
    sim.push({ p: stated, winner });
  }
  const fit = fitPowerA(sim);
  assert(!!fit && Math.abs(fit.a - 0.8) < 0.05, `fit recovers a≈0.8 (got ${fit?.a})`);
  assert(!!fit && fit.logLossCal < fit.logLossRaw, 'calibrated log loss beats raw on fit sample');
  const hold = sim.slice(3000);
  assert((powerFieldLogLoss(hold, fit!.a) ?? 9) < (powerFieldLogLoss(hold, 1) ?? 0),
    'holdout log loss improves at fitted a');
  assert(fitPowerA(sim.slice(0, 50)) === null, 'fit refuses <100 fields');
}

if (failures) { console.error(`\n${failures} failure(s)`); process.exit(1); }
console.log('\nAll power-calibration tests passed.');
