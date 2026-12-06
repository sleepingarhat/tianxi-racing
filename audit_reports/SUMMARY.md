# Data Integrity Audit · 2026-12-06

**Overall:** 🟡 `warn`  ·  critical gaps: **0**  ·  warn gaps: 20

**Recommendation:** `monitor_no_block`

## Per-category

| Category | Severity | Expected | Present | Missing | Stale | Pending | Notes |
|---|---|---|---|---|---|---|---|
| race_artefacts | 🟢 ok | 845 | 845 | 0 | 0 | 0 | Official cancellation notices verified: 2025-09-24, 2026-09-20 |
| fixtures_cache | 🟢 ok | 1 | 233 | 0 | 0 | 0 | total cached race days: 233 |
| horse_profiles | 🟡 warn | 1233 | 1224 | 0 | 0 | 9 | 9 debutants first ran on 2026-12-06 — profile pending tonight's Pool A (critical if still missing next scan); total profiles in DB: 6226 |
| horse_form_records | 🟡 warn | 1233 | 1224 | 0 | 0 | 9 | 9 same-day debutants — form_records pending tonight's Pool A; total form_records files: 6226 |
| jockey_profiles | 🟢 ok | 30 | 30 | 0 | 0 | 0 | total jockey profiles: 65 |
| jockey_records | 🟢 ok | 65 | 65 | 0 | 0 | 0 |  |
| trainer_profiles | 🟢 ok | 24 | 24 | 0 | 0 | 0 | total trainer profiles: 68 |
| trainer_records | 🟢 ok | 68 | 68 | 0 | 0 | 0 |  |
| trial_results | 🟢 ok | 1 | 1 | 0 | 0 | 0 | trial rows: 10978 |
| entries_upcoming | 🟡 warn | 3 | 1 | 2 | 0 | 0 | 2 upcoming race days lack entries file |
