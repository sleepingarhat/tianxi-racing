// Probability calibration (Stage 2 of the accuracy programme).
//
// The engine's win probabilities are already close to observed frequency, but
// the top-3 probabilities are over-confident in the high band (engine says
// ~64%, reality ~47%). Platt scaling fixes this with a 2-parameter logistic
// regression in logit space:
//
//   p_cal = sigmoid(a * logit(p_raw) + b)
//
// a < 1 shrinks extreme probabilities towards the middle (less over-confident),
// b shifts the whole curve. Because a > 0 the mapping is strictly increasing,
// so ranking / pick order never changes — only the stated probability does.

export type PlattParams = { a: number; b: number };
export type Sample = { p: number; y: number };

const EPS = 1e-6;

export function clampP(p: number): number {
  return Math.min(1 - 1e-4, Math.max(1e-4, p));
}

export function logit(p: number): number {
  const q = clampP(p);
  return Math.log(q / (1 - q));
}

export function sigmoid(z: number): number {
  if (z >= 0) return 1 / (1 + Math.exp(-z));
  const e = Math.exp(z);
  return e / (1 + e);
}

export function applyPlatt(p: number, params: PlattParams | null | undefined): number {
  if (!params || !Number.isFinite(params.a) || !Number.isFinite(params.b)) return p;
  return sigmoid(params.a * logit(p) + params.b);
}

/**
 * Fit Platt scaling by Newton/IRLS with light L2 regularisation (keeps the fit
 * stable when a probability band has few samples).
 */
export function fitPlatt(samples: Sample[], lambda = 1e-3): PlattParams | null {
  const rows = samples.filter((s) => Number.isFinite(s.p) && (s.y === 0 || s.y === 1));
  if (rows.length < 50) return null;
  const x = rows.map((s) => logit(s.p));
  const y = rows.map((s) => s.y);
  let a = 1, b = 0;
  for (let iter = 0; iter < 60; iter++) {
    let g0 = lambda * (a - 1), g1 = lambda * b;
    let h00 = lambda, h01 = 0, h11 = lambda;
    for (let i = 0; i < rows.length; i++) {
      const xi = x[i]!;
      const pi = sigmoid(a * xi + b);
      const r = pi - y[i]!;
      const w = Math.max(pi * (1 - pi), 1e-8);
      g0 += r * xi; g1 += r;
      h00 += w * xi * xi; h01 += w * xi; h11 += w;
    }
    const det = h00 * h11 - h01 * h01;
    if (!Number.isFinite(det) || Math.abs(det) < 1e-12) break;
    const da = (g0 * h11 - g1 * h01) / det;
    const db = (g1 * h00 - g0 * h01) / det;
    a -= da; b -= db;
    if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
    if (Math.abs(da) < 1e-8 && Math.abs(db) < 1e-8) break;
  }
  if (!(a > 0) || !Number.isFinite(a) || !Number.isFinite(b)) return null;
  return { a: Math.round(a * 10000) / 10000, b: Math.round(b * 10000) / 10000 };
}

const ECE_EDGES = [0, 0.02, 0.05, 0.08, 0.12, 0.18, 0.25, 0.35, 0.5, 1];

/** Brier score, log-loss and expected calibration error for a sample set. */
export function scoreSamples(samples: Sample[]) {
  const rows = samples.filter((s) => Number.isFinite(s.p));
  const n = rows.length;
  if (!n) return { n: 0, brier: null, logLoss: null, ece: null };
  let brier = 0, ll = 0;
  const bins = ECE_EDGES.slice(0, -1).map(() => ({ n: 0, pSum: 0, ySum: 0 }));
  for (const s of rows) {
    const p = Math.min(0.999, Math.max(0.001, s.p));
    brier += (p - s.y) * (p - s.y);
    ll += -(s.y * Math.log(p) + (1 - s.y) * Math.log(1 - p));
    let idx = bins.length - 1;
    for (let i = 0; i < ECE_EDGES.length - 1; i++) {
      if (p >= ECE_EDGES[i]! - EPS && p < ECE_EDGES[i + 1]!) { idx = i; break; }
    }
    const bin = bins[idx]!;
    bin.n++; bin.pSum += p; bin.ySum += s.y;
  }
  let ece = 0;
  for (const bin of bins) {
    if (!bin.n) continue;
    ece += (bin.n / n) * Math.abs(bin.ySum / bin.n - bin.pSum / bin.n);
  }
  return {
    n,
    brier: Math.round((brier / n) * 100000) / 100000,
    logLoss: Math.round((ll / n) * 100000) / 100000,
    ece: Math.round(ece * 100000) / 100000,
  };
}

/**
 * Odds bands for segmented calibration (Stage 5, 2026-09-11).
 *
 * Residual diagnostics showed the top-3 probability error is not uniform: the
 * engine under-states favourites (odds <= 3.0 actual 70.8% vs stated 51.7%)
 * and over-states big longshots. A single Platt curve cannot fix both, so we
 * fit one curve per market band. This changes stated probabilities ONLY — the
 * pick order comes from the model score, never from pTop3, so the engine
 * keeps its "no odds weighting in the ranking" principle.
 */
export const ODDS_BANDS: { key: string; label: string; max: number }[] = [
  { key: 'fav', label: '≤3.0', max: 3.0 },
  { key: 'mid', label: '3.1–6.0', max: 6.0 },
  { key: 'mid2', label: '6.1–12.0', max: 12.0 },
  { key: 'out', label: '12.1–25.0', max: 25.0 },
  { key: 'long', label: '>25.0', max: Infinity },
];

/** Band key for a win-odds value; null when odds are unknown/invalid. */
export function bandForOdds(odds: unknown): string | null {
  const o = typeof odds === 'number' ? odds : Number(odds);
  if (!Number.isFinite(o) || o <= 1) return null;
  for (const b of ODDS_BANDS) if (o <= b.max) return b.key;
  return 'long';
}

export type StoredCalibration = {
  version: number;
  top3: PlattParams | null;
  /** Per-odds-band Platt params; falls back to `top3` when a band is absent. */
  bands?: Record<string, PlattParams | null> | null;
  win: PlattParams | null;
  /** Power calibration of p_win; absent/null or a=1 means uncalibrated (rollback). */
  power?: PowerCalibration | null;
  fittedAt: string;
  days: number;
  samples: number;
  holdout?: unknown;
};

export function parseCalibration(raw: unknown): StoredCalibration | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  try {
    const v = JSON.parse(raw);
    if (!v || typeof v !== 'object') return null;
    return v as StoredCalibration;
  } catch {
    return null;
  }
}

// ── Power calibration of p_win (2026-12-18, Siu approved) ────────────────────
// p'_i ∝ p_i^a, renormalised within the field. Walk-forward experiment
// (2,393 fields, 2024-01..2026-10): a≈0.847 stable, Δlog loss −0.0073
// (95% CI [−0.0122, −0.0021]), top1/top4 sets unchanged in every field.
// a is refit monthly (expanding) on settled frozen prediction_log rows —
// never hard-code the experiment value. a = 1 is the rollback switch.
// Because p ∝ exp(score), p^a ∝ exp(a·score): serving applies a by scaling
// scores before the Harville computation, so pTop3/pTop4 are recomputed from
// the calibrated p_win automatically and stay internally consistent.

export type PowerCalibration = {
  a: number;
  fittedAt: string;
  fields: number;
  sampleFrom: string | null;
  sampleTo: string | null;
};

export const POWER_A_MIN = 0.2;
export const POWER_A_MAX = 2.0;

/** Sanitise a stored/requested exponent; anything invalid means rollback (1). */
export function sanitizePowerA(a: unknown): number {
  const n = typeof a === 'number' ? a : Number(a);
  if (!Number.isFinite(n) || n < POWER_A_MIN || n > POWER_A_MAX) return 1;
  return n;
}

/** Field-wise p' ∝ p^a. a=1 returns the renormalised input. */
export function applyPowerCalibration(p: number[], a: number): number[] {
  const exp = sanitizePowerA(a);
  const w = p.map((x) => (Number.isFinite(x) && x > 0 ? Math.pow(x, exp) : 0));
  const z = w.reduce((s, x) => s + x, 0);
  if (!(z > 0)) return p.slice();
  return w.map((x) => x / z);
}

/** Inverse of applyPowerCalibration for one field (undo the a that was served). */
export function undoPowerCalibration(p: number[], a: number): number[] {
  const exp = sanitizePowerA(a);
  if (exp === 1) {
    const z = p.reduce((s, x) => s + (Number.isFinite(x) && x > 0 ? x : 0), 0);
    return z > 0 ? p.map((x) => (Number.isFinite(x) && x > 0 ? x / z : 0)) : p.slice();
  }
  return applyPowerCalibration(p, 1 / exp);
}

export type PowerField = {
  /** Raw (uncalibrated) win probabilities for the whole field. */
  p: number[];
  /** Index of the winner, or -1 when unknown/dead-heat handling is upstream. */
  winner: number;
};

function powerLogLoss(fields: PowerField[], a: number): number {
  let total = 0, n = 0;
  for (const f of fields) {
    if (f.winner < 0 || f.winner >= f.p.length) continue;
    const cal = applyPowerCalibration(f.p, a);
    total += -Math.log(Math.max(cal[f.winner]!, 1e-12));
    n++;
  }
  return n ? total / n : Infinity;
}

/**
 * MLE fit of a by golden-section search on mean field log loss.
 * Returns null below 100 settled fields — too little evidence to move a.
 */
export function fitPowerA(fields: PowerField[]): { a: number; fields: number; logLossRaw: number; logLossCal: number } | null {
  const usable = fields.filter((f) => f.winner >= 0 && f.winner < f.p.length && f.p.length >= 2);
  if (usable.length < 100) return null;
  let lo = POWER_A_MIN, hi = POWER_A_MAX;
  const gr = (Math.sqrt(5) - 1) / 2;
  let c = hi - gr * (hi - lo), d = lo + gr * (hi - lo);
  let fc = powerLogLoss(usable, c), fd = powerLogLoss(usable, d);
  for (let i = 0; i < 80 && hi - lo > 1e-6; i++) {
    if (fc < fd) { hi = d; d = c; fd = fc; c = hi - gr * (hi - lo); fc = powerLogLoss(usable, c); }
    else { lo = c; c = d; fc = fd; d = lo + gr * (hi - lo); fd = powerLogLoss(usable, d); }
  }
  const a = Math.round(((lo + hi) / 2) * 10000) / 10000;
  return {
    a,
    fields: usable.length,
    logLossRaw: Math.round(powerLogLoss(usable, 1) * 100000) / 100000,
    logLossCal: Math.round(powerLogLoss(usable, a) * 100000) / 100000,
  };
}

/** Mean field log loss at a given exponent (holdout gating). */
export function powerFieldLogLoss(fields: PowerField[], a: number): number | null {
  const usable = fields.filter((f) => f.winner >= 0 && f.winner < f.p.length && f.p.length >= 2);
  if (!usable.length) return null;
  return Math.round(powerLogLoss(usable, sanitizePowerA(a)) * 100000) / 100000;
}
