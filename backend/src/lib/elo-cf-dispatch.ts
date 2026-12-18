import type { Env } from '../types';
import { normalizeGithubRepo } from './capy-odds-dispatch';

/**
 * Cloudflare clock for elo-post-race.yml (Elo trigger misalignment fix).
 *
 * elo-post-race schedules 01:13 HKT, but the results CSV it ingests only
 * lands after the Pool A scrape (~04:00 HKT) + sync (~05:17 HKT), and GitHub
 * schedule delays pushed that to midday on 2026-12-16 — Elo kept eating
 * stale data and the leaderboard lagged a day until a manual dispatch.
 * The workflow_run fix would need editing .github/workflows/*.yml, which
 * the Muse GitHub App cannot push (403, no workflows permission), so this
 * reuses the proven capy_odds pattern instead: the Worker's reliable
 * 5-minute cron checks, on 15-minute alignment inside the HKT morning/
 * afternoon window, whether Pool A sync succeeded today and Elo has not
 * run since that success; only then it dispatches elo-post-race.yml once
 * (workflow_dispatch, blank inputs = 14-day incremental).
 *
 * Safety rails:
 * - Default OFF in code: dispatches only when ELO_CF_DISPATCH_ENABLED === '1'
 *   (wrangler.toml carries the switch; rollback = set "0" and redeploy).
 * - Receipt table elo_dispatch_receipts with UNIQUE(pool_a_run_id): the
 *   claim row is inserted BEFORE dispatching, so concurrent/retried ticks
 *   can never dispatch twice for the same Pool A success. A failed dispatch
 *   still leaves the claim — no retry storm; the next Pool A success (or a
 *   manual dispatch) is the recovery path, same as today.
 * - Never dispatches while an Elo run is queued/in progress, nor if any Elo
 *   run already started after the Pool A success (schedule/workflow_run/
 *   manual all count — this only fills the gap).
 * - Never touches model, freeze, or Elo computation; failures only log.
 */

export const ELO_WORKFLOW = 'elo-post-race.yml';
export const POOL_A_WORKFLOW = 'capy_d1_sync_pool_a.yml';
/** HKT window: after the 01:13 Elo schedule, covering delayed Pool A syncs. */
export const ELO_DISPATCH_WINDOW_HKT = { startHour: 0, endHour: 18 } as const;

export interface WorkflowRun {
  id: number;
  status: string; // queued | in_progress | completed | ...
  conclusion: string | null; // success | failure | ...
  created_at: string;
  updated_at: string;
}

export interface EloGate {
  dispatch: boolean;
  reason: string;
  hktDate: string;
  poolRunId?: number;
}

/** Pure time/switch gate: enabled + token + 15-minute alignment + window. */
export function eloTimeGate(
  env: Pick<Env, 'ELO_CF_DISPATCH_ENABLED' | 'GITHUB_TOKEN' | 'GITHUB_REPO'>,
  now = Date.now(),
): EloGate {
  const hkt = new Date(now + 8 * 3600_000);
  const hktDate = hkt.toISOString().slice(0, 10);
  if (env.ELO_CF_DISPATCH_ENABLED !== '1') return { dispatch: false, reason: 'disabled', hktDate };
  if (!env.GITHUB_TOKEN || !env.GITHUB_REPO) return { dispatch: false, reason: 'github-token-not-configured', hktDate };
  if (hkt.getUTCMinutes() % 15 !== 0) return { dispatch: false, reason: 'off-alignment', hktDate };
  const hour = hkt.getUTCHours();
  if (hour < ELO_DISPATCH_WINDOW_HKT.startHour || hour >= ELO_DISPATCH_WINDOW_HKT.endHour) {
    return { dispatch: false, reason: 'outside-window', hktDate };
  }
  return { dispatch: true, reason: 'due', hktDate };
}

/**
 * Pure decision from workflow run lists (newest first, as GitHub returns).
 * Dispatch only when the latest Pool A success finished today (HKT) and no
 * Elo run is active or started at/after that success.
 */
export function decideEloDispatch(poolRuns: WorkflowRun[], eloRuns: WorkflowRun[], now = Date.now()): EloGate {
  const hkt = new Date(now + 8 * 3600_000);
  const hktDate = hkt.toISOString().slice(0, 10);
  const hktMidnightUtc = Date.parse(`${hktDate}T00:00:00+08:00`);

  const poolSuccess = poolRuns.find(
    (r) => r.status === 'completed' && r.conclusion === 'success' && Date.parse(r.updated_at) >= hktMidnightUtc,
  );
  if (!poolSuccess) return { dispatch: false, reason: 'pool-a-not-succeeded-today', hktDate };
  const poolDoneAt = Date.parse(poolSuccess.updated_at);

  if (eloRuns.some((r) => r.status === 'queued' || r.status === 'in_progress' || r.status === 'waiting' || r.status === 'requested' || r.status === 'pending')) {
    return { dispatch: false, reason: 'elo-run-active', hktDate, poolRunId: poolSuccess.id };
  }
  if (eloRuns.some((r) => Date.parse(r.created_at) >= poolDoneAt)) {
    return { dispatch: false, reason: 'elo-already-ran-after-pool-a', hktDate, poolRunId: poolSuccess.id };
  }
  return { dispatch: true, reason: 'due', hktDate, poolRunId: poolSuccess.id };
}

export interface EloDispatchResult {
  ok: boolean;
  action: string;
  githubStatus?: number;
  poolRunId?: number;
}

type FetchLike = typeof fetch;

function githubHeaders(env: Env): Record<string, string> {
  return {
    Authorization: `Bearer ${env.GITHUB_TOKEN}`,
    Accept: 'application/vnd.github+json',
    'User-Agent': 'tianxi-backend-elo-dispatch',
    'X-GitHub-Api-Version': '2022-11-28',
  };
}

async function listRuns(env: Env, repo: string, workflow: string, fetchImpl: FetchLike): Promise<WorkflowRun[] | null> {
  const res = await fetchImpl(
    `https://api.github.com/repos/${repo}/actions/workflows/${workflow}/runs?per_page=10`,
    { signal: AbortSignal.timeout(10_000), headers: githubHeaders(env) },
  );
  if (res.status !== 200) return null;
  const data: any = await res.json().catch(() => null);
  const runs = Array.isArray(data?.workflow_runs) ? data.workflow_runs : null;
  if (!runs) return null;
  return runs.map((r: any) => ({
    id: Number(r.id),
    status: String(r.status ?? ''),
    conclusion: r.conclusion ?? null,
    created_at: String(r.created_at ?? ''),
    updated_at: String(r.updated_at ?? ''),
  }));
}

/**
 * Claim this Pool A success in the receipt table. Returns false when a
 * receipt already exists (another tick dispatched, or a previous attempt
 * failed — either way, never dispatch twice for the same Pool A run).
 */
async function claimReceipt(env: Env, poolRunId: number): Promise<boolean> {
  await env.DB.prepare(
    `CREATE TABLE IF NOT EXISTS elo_dispatch_receipts (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, pool_a_run_id INTEGER NOT NULL UNIQUE, action TEXT NOT NULL, github_status INTEGER, detail TEXT)`,
  ).run();
  const res: any = await env.DB.prepare(
    `INSERT OR IGNORE INTO elo_dispatch_receipts (at, pool_a_run_id, action) VALUES (?, ?, 'claimed')`,
  ).bind(new Date().toISOString(), poolRunId).run();
  return (res?.meta?.changes ?? 0) > 0;
}

async function finishReceipt(env: Env, poolRunId: number, action: string, status: number | null, detail: string): Promise<void> {
  try {
    await env.DB.prepare(
      `UPDATE elo_dispatch_receipts SET action = ?, github_status = ?, detail = ? WHERE pool_a_run_id = ?`,
    ).bind(action, status, detail.slice(0, 200), poolRunId).run();
  } catch { /* receipt failure must never break the tick */ }
}

/**
 * Dispatch elo-post-race once if Pool A succeeded today and Elo has not
 * caught up. `fetchImpl` is injectable for tests. Never throws.
 */
export async function maybeDispatchElo(
  env: Env,
  now = Date.now(),
  fetchImpl: FetchLike = fetch,
): Promise<EloDispatchResult> {
  const gate = eloTimeGate(env, now);
  if (!gate.dispatch) return { ok: true, action: gate.reason };

  const repo = normalizeGithubRepo(env.GITHUB_REPO);
  let poolRuns: WorkflowRun[] | null;
  let eloRuns: WorkflowRun[] | null;
  try {
    poolRuns = await listRuns(env, repo, POOL_A_WORKFLOW, fetchImpl);
    eloRuns = await listRuns(env, repo, ELO_WORKFLOW, fetchImpl);
  } catch (e) {
    console.error('[elo-dispatch] run list fetch failed', String(e).slice(0, 180));
    return { ok: false, action: 'github-fetch-failed' };
  }
  if (!poolRuns || !eloRuns) return { ok: false, action: 'github-runs-unavailable' };

  const decision = decideEloDispatch(poolRuns, eloRuns, now);
  if (!decision.dispatch || decision.poolRunId == null) return { ok: true, action: decision.reason, poolRunId: decision.poolRunId };

  let claimed = false;
  try {
    claimed = await claimReceipt(env, decision.poolRunId);
  } catch (e) {
    console.error('[elo-dispatch] receipt claim failed', String(e).slice(0, 180));
    return { ok: false, action: 'receipt-claim-failed', poolRunId: decision.poolRunId };
  }
  if (!claimed) return { ok: true, action: 'already-dispatched-for-pool-a', poolRunId: decision.poolRunId };

  try {
    const res = await fetchImpl(
      `https://api.github.com/repos/${repo}/actions/workflows/${ELO_WORKFLOW}/dispatches`,
      {
        method: 'POST',
        signal: AbortSignal.timeout(10_000),
        headers: { ...githubHeaders(env), 'Content-Type': 'application/json' },
        body: JSON.stringify({ ref: 'main', inputs: { start_date: '', force_full_recompute: 'false' } }),
      },
    );
    if (res.status === 200 || res.status === 204) {
      console.log('[elo-dispatch] dispatched after pool-a run', decision.poolRunId);
      await finishReceipt(env, decision.poolRunId, 'dispatched', res.status, repo);
      return { ok: true, action: 'dispatched', githubStatus: res.status, poolRunId: decision.poolRunId };
    }
    console.error('[elo-dispatch] github rejected dispatch', res.status);
    await finishReceipt(env, decision.poolRunId, 'github-dispatch-failed', res.status, repo);
    return { ok: false, action: 'github-dispatch-failed', githubStatus: res.status, poolRunId: decision.poolRunId };
  } catch (e) {
    console.error('[elo-dispatch] fetch failed', String(e).slice(0, 180));
    await finishReceipt(env, decision.poolRunId, 'github-fetch-failed', null, String(e).slice(0, 180));
    return { ok: false, action: 'github-fetch-failed', poolRunId: decision.poolRunId };
  }
}
