import type { Env } from '../types';

/**
 * Cloudflare clock for capy_odds.yml.
 *
 * GitHub drops most 10-minute schedule deliveries for capy_odds (observed
 * 2026-12-16: roughly one scheduled run per day for a week, zero failures),
 * so pool_totals snapshots silently stopped while the Worker's own display
 * odds stayed fresh. The tianxi-backend 5-minute cron is delivered reliably;
 * on every second tick (minute % 10 === 0, matching the workflow's original
 * 10-minute design) inside the HKT betting window on a local race day, this
 * dispatches capy_odds.yml on main with blank inputs.
 *
 * Safety rails:
 * - Default OFF: dispatches only when env CAPY_ODDS_DISPATCH_ENABLED === '1'.
 *   Deploying this code changes nothing until the operator flips the switch
 *   (and confirms the existing GITHUB_TOKEN secret has Actions write).
 * - Never touches model, frozen records, or display odds; a dispatch failure
 *   only logs. The workflow's own concurrency group (capy-odds,
 *   cancel-in-progress: false) serialises runs, so an overlap queues instead
 *   of double-writing; snapshot rows upsert on stable ids.
 * - workflow_dispatch is never season-gated inside the workflow, so the
 *   race-day check here (entries_upcoming for today, ST/HV) is the gate that
 *   keeps off-days and the off-season at zero dispatches.
 */

export const CAPY_ODDS_WORKFLOW = 'capy_odds.yml';
/** HKT betting window, matching capy_odds.yml's fail-closed guard (09:00–22:59). */
export const DISPATCH_WINDOW_HKT = { startHour: 9, endHour: 23 } as const;

export interface DispatchGate {
  dispatch: boolean;
  reason: string;
  hktDate: string;
}

/** Pure time gate: enabled switch + 10-minute alignment + HKT window. */
export function dispatchTimeGate(
  env: Pick<Env, 'CAPY_ODDS_DISPATCH_ENABLED' | 'GITHUB_TOKEN' | 'GITHUB_REPO'>,
  now = Date.now(),
): DispatchGate {
  const hkt = new Date(now + 8 * 3600_000);
  const hktDate = hkt.toISOString().slice(0, 10);
  if (env.CAPY_ODDS_DISPATCH_ENABLED !== '1') return { dispatch: false, reason: 'disabled', hktDate };
  if (!env.GITHUB_TOKEN || !env.GITHUB_REPO) return { dispatch: false, reason: 'github-token-not-configured', hktDate };
  const minute = hkt.getUTCMinutes();
  if (minute % 10 !== 0) return { dispatch: false, reason: 'off-alignment', hktDate };
  const hour = hkt.getUTCHours();
  if (hour < DISPATCH_WINDOW_HKT.startHour || hour >= DISPATCH_WINDOW_HKT.endHour) {
    return { dispatch: false, reason: 'outside-window', hktDate };
  }
  return { dispatch: true, reason: 'due', hktDate };
}

export interface CapyDispatchResult {
  ok: boolean;
  action: string;
  githubStatus?: number;
}

type FetchLike = typeof fetch;

/**
 * Normalise the GITHUB_REPO secret to owner/repo. The secret predates the
 * repo consolidation (tianxi-backend / tianxi-database -> tianxi-racing), so
 * it may hold a full URL, a .git suffix, or a renamed repo. GitHub answers a
 * renamed repo with a 301; the admin dispatch path follows redirects (fetch
 * default) while the first version here used redirect:'manual' and treated
 * that 301 as a rejection — no run was created (2026-12-16 evening).
 */
export function normalizeGithubRepo(raw: string | undefined): string {
  let repo = String(raw ?? '').trim();
  repo = repo.replace(/^https?:\/\/github\.com\//i, '').replace(/\.git$/i, '').replace(/\/+$/, '');
  // Known pre-consolidation names now live in tianxi-racing.
  repo = repo.replace(/^sleepingarhat\/(tianxi-backend|tianxi-database)$/i, 'sleepingarhat/tianxi-racing');
  return repo;
}

/** Append-only receipt so dispatch outcomes are visible without Worker logs
 * (observability is off; console.log is not retrievable after the fact). */
async function recordReceipt(env: Env, action: string, status: number | null, detail: string): Promise<void> {
  try {
    await env.DB.prepare(
      `CREATE TABLE IF NOT EXISTS capy_dispatch_receipts (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, action TEXT NOT NULL, github_status INTEGER, detail TEXT)`,
    ).run();
    await env.DB.prepare(
      `INSERT INTO capy_dispatch_receipts (at, action, github_status, detail) VALUES (?, ?, ?, ?)`,
    ).bind(new Date().toISOString(), action, status, detail.slice(0, 200)).run();
  } catch { /* receipt failure must never break the tick */ }
}

/**
 * Dispatch capy_odds once if due. `fetchImpl` is injectable for tests;
 * production uses the global fetch. Never throws.
 */
export async function maybeDispatchCapyOdds(
  env: Env,
  now = Date.now(),
  fetchImpl: FetchLike = fetch,
): Promise<CapyDispatchResult> {
  const gate = dispatchTimeGate(env, now);
  if (!gate.dispatch) return { ok: true, action: gate.reason };

  // Race-day gate: only when a local ST/HV card exists today. entries_upcoming
  // is the same source collectDisplayOdds uses for active races.
  let raceDay = false;
  try {
    const row = await env.DB.prepare(
      `SELECT COUNT(*) AS c FROM entries_upcoming WHERE race_date = ? AND venue IN ('ST','HV') AND race_number > 0`,
    ).bind(gate.hktDate).first<{ c: number }>();
    raceDay = (row?.c ?? 0) > 0;
  } catch (e) {
    console.error('[capy-dispatch] race-day check failed', String(e));
    return { ok: false, action: 'race-day-check-failed' };
  }
  if (!raceDay) return { ok: true, action: 'no-local-race-day' };

  try {
    const repo = normalizeGithubRepo(env.GITHUB_REPO);
    const res = await fetchImpl(
      `https://api.github.com/repos/${repo}/actions/workflows/${CAPY_ODDS_WORKFLOW}/dispatches`,
      {
        method: 'POST',
        // Follow redirects like the admin dispatch path: a renamed repo
        // answers 301 to its new location, which is not a rejection.
        signal: AbortSignal.timeout(10_000),
        headers: {
          Authorization: `Bearer ${env.GITHUB_TOKEN}`,
          Accept: 'application/vnd.github+json',
          'Content-Type': 'application/json',
          'User-Agent': 'tianxi-backend-capy-dispatch',
          'X-GitHub-Api-Version': '2022-11-28',
        },
        body: JSON.stringify({ ref: 'main', inputs: { pools: '', since: '' } }),
      },
    );
    if (res.status === 200 || res.status === 204) {
      console.log('[capy-dispatch] dispatched', gate.hktDate);
      await recordReceipt(env, 'dispatched', res.status, repo);
      return { ok: true, action: 'dispatched', githubStatus: res.status };
    }
    // Status only — never log the token or echo GitHub's body verbatim.
    console.error('[capy-dispatch] github rejected dispatch', res.status);
    await recordReceipt(env, 'github-dispatch-failed', res.status, repo);
    return { ok: false, action: 'github-dispatch-failed', githubStatus: res.status };
  } catch (e) {
    console.error('[capy-dispatch] fetch failed', String(e).slice(0, 180));
    await recordReceipt(env, 'github-fetch-failed', null, String(e).slice(0, 180));
    return { ok: false, action: 'github-fetch-failed' };
  }
}
