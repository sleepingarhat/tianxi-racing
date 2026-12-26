# Data Integrity Audit · 2026-12-26

**Overall:** 🟡 `warn`  ·  critical gaps: **0**  ·  warn gaps: 18

**Recommendation:** `monitor_no_block`

## Per-category

| Category | Severity | Expected | Present | Missing | Stale | Pending | Notes |
|---|---|---|---|---|---|---|---|
| race_artefacts | 🟡 warn | 875 | 870 | 0 | 0 | 5 | Official cancellation notices verified: 2025-09-24, 2026-09-20; same-day artefacts pending until verified final start +30m: 2026-12-26T18:15:00+08:00 |
| fixtures_cache | 🟢 ok | 1 | 233 | 0 | 0 | 0 | total cached race days: 233 |
| horse_profiles | 🟢 ok | 1239 | 1239 | 0 | 0 | 0 | total profiles in DB: 6293 |
| horse_form_records | 🟢 ok | 1239 | 1239 | 0 | 0 | 0 | total form_records files: 6293 |
| jockey_profiles | 🟢 ok | 44 | 44 | 0 | 0 | 0 | total jockey profiles: 72 |
| jockey_records | 🟢 ok | 72 | 72 | 0 | 0 | 0 |  |
| trainer_profiles | 🟢 ok | 48 | 48 | 0 | 0 | 0 | total trainer profiles: 79 |
| trainer_records | 🟡 warn | 79 | 68 | 11 | 0 | 0 | 11 trainer profiles have no records file |
| trial_results | 🟢 ok | 1 | 1 | 0 | 0 | 0 | trial rows: 11533 |
| entries_upcoming | 🟡 warn | 3 | 1 | 2 | 0 | 0 | 2 upcoming race days lack entries file |
