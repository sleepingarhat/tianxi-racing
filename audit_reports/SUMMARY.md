# Data Integrity Audit · 2027-01-01

**Overall:** 🟡 `warn`  ·  critical gaps: **0**  ·  warn gaps: 19

**Recommendation:** `monitor_no_block`

## Per-category

| Category | Severity | Expected | Present | Missing | Stale | Pending | Notes |
|---|---|---|---|---|---|---|---|
| race_artefacts | 🟢 ok | 885 | 885 | 0 | 0 | 0 | Official cancellation notices verified: 2025-09-24, 2026-09-20 |
| fixtures_cache | 🟢 ok | 1 | 233 | 0 | 0 | 0 | total cached race days: 233 |
| horse_profiles | 🟡 warn | 1248 | 1239 | 0 | 0 | 9 | 9 debutants first ran on 2027-01-01 — profile pending tonight's Pool A (critical if still missing next scan); total profiles in DB: 6316 |
| horse_form_records | 🟡 warn | 1248 | 1239 | 0 | 0 | 9 | 9 same-day debutants — form_records pending tonight's Pool A; total form_records files: 6316 |
| jockey_profiles | 🟢 ok | 44 | 44 | 0 | 0 | 0 | total jockey profiles: 72 |
| jockey_records | 🟢 ok | 72 | 72 | 0 | 0 | 0 |  |
| trainer_profiles | 🟢 ok | 48 | 48 | 0 | 0 | 0 | total trainer profiles: 79 |
| trainer_records | 🟢 ok | 79 | 79 | 0 | 0 | 0 | 11 trainers verified with 0 HK records (no file needed): BOG, CHJ, EBM, FAL, FER, FY, OZT, SAO, UT, WED, YS |
| trial_results | 🟢 ok | 1 | 1 | 0 | 0 | 0 | trial rows: 11666 |
| entries_upcoming | 🟡 warn | 2 | 1 | 1 | 0 | 0 | 1 upcoming race days lack entries file |
