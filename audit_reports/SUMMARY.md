# Data Integrity Audit · 2026-12-20

**Overall:** 🟡 `warn`  ·  critical gaps: **0**  ·  warn gaps: 25

**Recommendation:** `monitor_no_block`

## Per-category

| Category | Severity | Expected | Present | Missing | Stale | Pending | Notes |
|---|---|---|---|---|---|---|---|
| race_artefacts | 🟢 ok | 865 | 865 | 0 | 0 | 0 | Official cancellation notices verified: 2025-09-24, 2026-09-20 |
| fixtures_cache | 🟢 ok | 1 | 233 | 0 | 0 | 0 | total cached race days: 233 |
| horse_profiles | 🟡 warn | 1256 | 1250 | 0 | 0 | 6 | 6 debutants first ran on 2026-12-20 — profile pending tonight's Pool A (critical if still missing next scan); total profiles in DB: 6273 |
| horse_form_records | 🟡 warn | 1256 | 1250 | 0 | 0 | 6 | 6 same-day debutants — form_records pending tonight's Pool A; total form_records files: 6273 |
| jockey_profiles | 🟢 ok | 44 | 44 | 0 | 0 | 0 | total jockey profiles: 72 |
| jockey_records | 🟢 ok | 72 | 72 | 0 | 0 | 0 |  |
| trainer_profiles | 🟢 ok | 48 | 48 | 0 | 0 | 0 | total trainer profiles: 79 |
| trainer_records | 🟡 warn | 79 | 68 | 11 | 0 | 0 | 11 trainer profiles have no records file |
| trial_results | 🟢 ok | 1 | 1 | 0 | 0 | 0 | trial rows: 11376 |
| entries_upcoming | 🟡 warn | 3 | 1 | 2 | 0 | 0 | 2 upcoming race days lack entries file |
