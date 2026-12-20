import type { Env } from '../types';

/**
 * Race-day going snapshots into D1 (recording / research only).
 *
 * Gap (HKJC coverage audit 2026-12-19): the odds logger never recorded
 * going; going only arrived later via results sync, so intra-day going
 * changes were not captured as they happened. The git track-condition
 * archive (scripts/TrackCondition_Scraper.py, hourly GitHub schedule —
 * which GitHub drops) remains the research evidence of record; this D1
 * table is an append-only recording of the same official commonMeetings
 * response on race days, deduped by content hash so unchanged readings
 * do not pile up. It is NEVER a model / freeze input: nothing reads it
 * in serving, and pre-race research readers still require capture and
 * official reading timestamps before their cutoff.
 *
 * Switch: GOING_SNAPSHOT_ENABLED must be '1' (code default off;
 * wrangler.toml carries the switch). Rollback: set '0' and redeploy —
 * existing rows stay, no other path is affected.
 */

// Verbatim official query (scripts/hkjc-track-condition-query.graphql);
// the HKJC endpoint whitelists queries, do not edit field selection.
const GOING_QUERY = `
query wt_WeatherMeeting( $localSim: LocalSim, $status: [MeetingStatus!])  {
  commonMeetings(localSim: $localSim, status: $status) {
    date
    venueCode
    meetingTrack_en
    meetingTrack_ch
    status
    totalNumberOfRace
    currentNumberOfRace
     meetingType
     penetrometerReadings {
      reading
      readingTime
      sequenceNumber
    }
    hammerReadings {
      sequenceNumber
      readingTime
      reading
    }
    course {
      code
      chinese
      english
      mandarin
    }
    races {
      go_en
      go_ch
      status
      no
      raceTrack {
        code
      }
    }
  }
}`;

type Reading = { reading?: unknown; readingTime?: unknown; sequenceNumber?: unknown };
type Meeting = {
  date?: unknown; venueCode?: unknown; status?: unknown;
  course?: { chinese?: unknown } | null;
  penetrometerReadings?: Reading[] | null;
  hammerReadings?: Reading[] | null;
  races?: { no?: unknown; go_ch?: unknown; go_en?: unknown; status?: unknown; raceTrack?: { code?: unknown } | null }[] | null;
};

export type GoingRow = {
  race_date: string; venue: string; meeting_status: string; going: string;
  per_race_going: string; penetrometer: string; hammer: string; course: string;
};

const str = (v: unknown) => (v === null || v === undefined ? '' : String(v).trim());

function readings(values: Reading[] | null | undefined): string {
  if (!Array.isArray(values)) return '';
  // Preserve every official sequence/time; never guess a latest/average.
  return values
    .filter((v) => str(v?.reading) !== '')
    .map((v) => `${str(v.reading)}@${str(v.readingTime)}`)
    .join(' | ');
}

/** Parse official meetings for one HKT date; unverified identities dropped. */
export function parseGoingMeetings(body: any, hktDate: string): GoingRow[] {
  if (body?.errors?.length || !Array.isArray(body?.data?.commonMeetings)) {
    throw new Error('hkjc-going-graphql-error');
  }
  const rows: GoingRow[] = [];
  for (const m of body.data.commonMeetings as Meeting[]) {
    const date = str(m.date); const venue = str(m.venueCode);
    if (date !== hktDate || !['ST', 'HV'].includes(venue)) continue;
    const races = Array.isArray(m.races) ? m.races : [];
    if (!races.length) continue;
    // Grass readings do not describe all-weather races in a mixed meeting.
    const grassGoing = [...new Set(races.filter((r) => str(r.raceTrack?.code) === 'TURF').map((r) => str(r.go_ch)).filter(Boolean))];
    rows.push({
      race_date: date,
      venue,
      meeting_status: str(m.status),
      going: grassGoing.join(' / '),
      per_race_going: JSON.stringify(races.map((r) => ({
        no: Number(r.no) || null, go_ch: str(r.go_ch), go_en: str(r.go_en),
        track: str(r.raceTrack?.code), status: str(r.status),
      }))),
      penetrometer: grassGoing.length ? readings(m.penetrometerReadings) : '',
      hammer: grassGoing.length ? readings(m.hammerReadings) : '',
      course: str(m.course?.chinese),
    });
  }
  return rows;
}

export async function goingContentHash(row: GoingRow): Promise<string> {
  const canonical = JSON.stringify([row.race_date, row.venue, row.meeting_status, row.going,
    row.per_race_going, row.penetrometer, row.hammer, row.course]);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Switch + alignment + window gate. 15-minute alignment on the 5-minute tick. */
export function goingTimeGate(env: Env, now = Date.now()):
  { record: boolean; reason: string; hktDate?: string } {
  if (String(env.GOING_SNAPSHOT_ENABLED ?? '') !== '1') return { record: false, reason: 'disabled' };
  const hkt = new Date(now + 8 * 3600_000);
  const minute = hkt.getUTCMinutes();
  if (minute % 15 !== 0) return { record: false, reason: 'off-alignment' };
  const hour = hkt.getUTCHours();
  // Readings start ~08:00 HKT; night meetings end before 23:00.
  if (hour < 7 || hour >= 23) return { record: false, reason: 'outside-window' };
  return { record: true, reason: 'due', hktDate: hkt.toISOString().slice(0, 10) };
}

export async function maybeRecordGoingSnapshot(env: Env, now = Date.now()) {
  const gate = goingTimeGate(env, now);
  if (!gate.record) return { ok: true, action: gate.reason };
  // Race-day gate: only when today has local entries (one cheap read).
  const raceDay = await env.DB.prepare(
    `SELECT COUNT(*) AS n FROM entries_upcoming WHERE race_date=? AND venue IN ('ST','HV')`,
  ).bind(gate.hktDate).first<{ n: number }>();
  if (!raceDay?.n) return { ok: true, action: 'no-race-today' };

  const response = await fetch('https://info.cld.hkjc.com/graphql/base/', {
    method: 'POST',
    headers: { 'content-type': 'application/json', Origin: 'https://racing.hkjc.com', Referer: 'https://racing.hkjc.com/' },
    body: JSON.stringify({
      query: GOING_QUERY,
      variables: { localSim: 'LOCAL', status: ['DECLARED', 'DEFINED', 'STARTED', 'CLOSED', 'ABANDON_PARTIAL', 'ABANDON'] },
    }),
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) throw new Error(`hkjc-going-${response.status}`);
  const rows = parseGoingMeetings(await response.json(), gate.hktDate!);
  if (!rows.length) return { ok: true, action: 'no-meeting-returned' };

  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS going_snapshots (
    id TEXT PRIMARY KEY, race_date TEXT NOT NULL, venue TEXT NOT NULL,
    meeting_status TEXT, going TEXT, per_race_going TEXT,
    penetrometer TEXT, hammer TEXT, course TEXT,
    content_hash TEXT NOT NULL, captured_at TEXT NOT NULL,
    UNIQUE(race_date, venue, content_hash))`).run();
  const capturedAt = new Date(now).toISOString();
  let written = 0;
  for (const row of rows) {
    const hash = await goingContentHash(row);
    const res = await env.DB.prepare(
      `INSERT OR IGNORE INTO going_snapshots(id,race_date,venue,meeting_status,going,per_race_going,penetrometer,hammer,course,content_hash,captured_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    ).bind(crypto.randomUUID(), row.race_date, row.venue, row.meeting_status, row.going,
      row.per_race_going, row.penetrometer, row.hammer, row.course, hash, capturedAt).run();
    written += Number((res as any)?.meta?.changes ?? 0);
  }
  return { ok: true, action: written ? 'recorded' : 'unchanged', written, meetings: rows.length };
}
