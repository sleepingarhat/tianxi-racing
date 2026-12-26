-- D1 rows_read cost fix (2026-12-27 audit: race day 1.34B rows_read).
-- Apply ONLY with merge/deploy approval; creating indexes scans the tables
-- once (~1.5GB DB) and adds per-insert write cost, offset by dropping the
-- redundant idx_odds_race (prefix of idx_odds_race_latest / idx_odds_lookup).
--
-- 1) WIN latest-per-race + odds history: seek (date, venue, pool, race,
--    snapshot) instead of scanning every pool of the day (264k rows/exec).
CREATE INDEX IF NOT EXISTS idx_odds_pool_latest
  ON odds_snapshots (race_date, venue, pool_type, race_number, snapshot_at, combination, odds);
-- 2) Odds latest-per-pool endpoint: loose scan MAX(snapshot_at) per pool
--    within one race, then exact-row seek (70,514 rows/exec before).
CREATE INDEX IF NOT EXISTS idx_odds_race_latest
  ON odds_snapshots (race_date, venue, race_number, pool_type, snapshot_at, combination, odds);
DROP INDEX IF EXISTS idx_odds_race;
-- 3) Draw-bias aggregates: meetings by venue/date, races covering
--    distance/course/going/class, results covering draw/position
--    (251k rows/exec before; query also cached in-isolate 6h).
CREATE INDEX IF NOT EXISTS idx_meetings_venue_date
  ON race_meetings (venue, date);
CREATE INDEX IF NOT EXISTS idx_races_meeting_cover
  ON races (meeting_id, distance, course, going, class);
CREATE INDEX IF NOT EXISTS idx_results_race_cover
  ON race_results (race_id, draw, finishing_position);
