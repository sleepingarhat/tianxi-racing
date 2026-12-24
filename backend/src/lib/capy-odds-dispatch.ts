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
  // :05 ticks are catch-up checks for a missed :00 slot (e.g. 2026-12-23
  // 21:50 tick never landed and nothing retried it).
  if (minute % 10 === 5) {
    const hour5 = hkt.getUTCHours();
    if (hour5 < DISPATCH_WINDOW_HKT.startHour || hour5 >= DISPATCH_WINDOW_HKT.endHour) {
      return { dispatch: false, reason: 'outside-window', hktDate };
    }
    return { dispatch: true, reason: 'catchup-check', hktDate };
  }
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

/** HKT 10-minute slot key, e.g. 2026-12-23T21:50. */
export function slotKey(now = Date.now(), offsetMinutes = 0): string {
  const hkt = new Date(now + 8 * 3600_000 + offsetMinutes * 60_000);
  hkt.setUTCMinutes(Math.floor(hkt.getUTCMinutes() / 10) * 10, 0, 0);
  return hkt.toISOString().slice(0, 16);
}

async function ensureReceiptTable(env: Env): Promise<void> {
  await env.DB.prepare(
    `CREATE TABLE IF NOT EXISTS capy_dispatch_receipts (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, action TEXT NOT NULL, github_status INTEGER, detail TEXT, slot TEXT)`,
  ).run();
  try { await env.DB.prepare(`ALTER TABLE capy_dispatch_receipts ADD COLUMN slot TEXT`).run(); } catch { /* column exists */ }
  await env.DB.prepare(
    `CREATE UNIQUE INDEX IF NOT EXISTS capy_receipts_dispatched_slot ON capy_dispatch_receipts(slot) WHERE action IN ('dispatched','dispatched-catchup') AND slot IS NOT NULL`,
  ).run();
}

/** Append-only receipt. Failure is retried once and logged loudly — never
 * silently swallowed (2026-12-20: 7 D1 write failures vanished). */
async function recordReceipt(env: Env, action: string, status: number | null, detail: string, slot: string): Promise<boolean> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      await ensureReceiptTable(env);
      await env.DB.prepare(
        `INSERT INTO capy_dispatch_receipts (at, action, github_status, detail, slot) VALUES (?, ?, ?, ?, ?)`,
      ).bind(new Date().toISOString(), action, status, detail.slice(0, 200), slot).run();
      return true;
    } catch (e) {
      if (attempt === 1) console.error('[capy-dispatch] RECEIPT WRITE FAILED', action, slot, String(e).slice(0, 180));
    }
  }
  return false;
}

async function hasDispatched(env: Env, slot: string): Promise<boolean> {
  await ensureReceiptTable(env);
  const row = await env.DB.prepare(
    `SELECT COUNT(*) AS c FROM capy_dispatch_receipts WHERE slot = ? AND action IN ('dispatched','dispatched-catchup')`,
  ).bind(slot).first<{ c: number }>();
  return (row?.c ?? 0) > 0;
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
    await recordReceipt(env, 'race-day-check-failed', null, String(e).slice(0, 180), slotKey(now));
    return { ok: false, action: 'race-day-check-failed' };
  }
  if (!raceDay) return { ok: true, action: 'no-local-race-day' };

  const isCatchup = gate.reason === 'catchup-check';
  const slot = slotKey(now, isCatchup ? -5 : 0);
  try {
    if (await hasDispatched(env, slot)) return { ok: true, action: 'already-dispatched' };
  } catch (e) {
    console.error('[capy-dispatch] receipt lookup failed', slot, String(e).slice(0, 180));
    await recordReceipt(env, 'receipt-lookup-failed', null, String(e).slice(0, 180), slot);
    return { ok: false, action: 'receipt-lookup-failed' };
  }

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
      const action = isCatchup ? 'dispatched-catchup' : 'dispatched';
      const recorded = await recordReceipt(env, action, res.status, repo, slot);
      if (!recorded) return { ok: false, action: 'dispatched-receipt-failed', githubStatus: res.status };
      return { ok: true, action, githubStatus: res.status };
    }
    // Status only — never log the token or echo GitHub's body verbatim.
    console.error('[capy-dispatch] github rejected dispatch', res.status);
    await recordReceipt(env, 'github-dispatch-failed', res.status, repo, slot);
    return { ok: false, action: 'github-dispatch-failed', githubStatus: res.status };
  } catch (e) {
    console.error('[capy-dispatch] fetch failed', String(e).slice(0, 180));
    await recordReceipt(env, 'github-fetch-failed', null, String(e).slice(0, 180), slot);
    return { ok: false, action: 'github-fetch-failed' };
  }
}
