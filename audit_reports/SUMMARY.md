# Data Integrity Audit · 2026-12-21

**Overall:** 🟡 `warn`  ·  critical gaps: **0**  ·  warn gaps: 13

**Recommendation:** `monitor_no_block`

## Per-category

| Category | Severity | Expected | Present | Missing | Stale | Pending | Notes |
|---|---|---|---|---|---|---|---|
| race_artefacts | 🟢 ok | 865 | 865 | 0 | 0 | 0 | Official cancellation notices verified: 2025-09-24, 2026-09-20 |
| fixtures_cache | 🟢 ok | 1 | 233 | 0 | 0 | 0 | total cached race days: 233 |
| horse_profiles | 🟢 ok | 1266 | 1266 | 0 | 0 | 0 | total profiles in DB: 6287 |
| horse_form_records | 🟢 ok | 1266 | 1266 | 0 | 0 | 0 | total form_records files: 6287 |
| jockey_profiles | 🟢 ok | 44 | 44 | 0 | 0 | 0 | total jockey profiles: 72 |
| jockey_records | 🟢 ok | 72 | 72 | 0 | 0 | 0 |  |
| trainer_profiles | 🟢 ok | 48 | 48 | 0 | 0 | 0 | total trainer profiles: 79 |
| trainer_records | 🟡 warn | 79 | 68 | 11 | 0 | 0 | 11 trainer profiles have no records file |
| trial_results | 🟢 ok | 1 | 1 | 0 | 0 | 0 | trial rows: 11376 |
| entries_upcoming | 🟡 warn | 2 | 0 | 2 | 0 | 0 | 2 upcoming race days lack entries file |
