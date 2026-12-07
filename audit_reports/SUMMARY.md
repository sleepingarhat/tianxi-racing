# Data Integrity Audit · 2026-12-07

**Overall:** 🔴 `critical`  ·  critical gaps: **24**  ·  warn gaps: 2

**Recommendation:** `gha_next_delta_will_fix`

## Per-category

| Category | Severity | Expected | Present | Missing | Stale | Pending | Notes |
|---|---|---|---|---|---|---|---|
| race_artefacts | 🟢 ok | 845 | 845 | 0 | 0 | 0 | Official cancellation notices verified: 2025-09-24, 2026-09-20 |
| fixtures_cache | 🟢 ok | 1 | 233 | 0 | 0 | 0 | total cached race days: 233 |
| horse_profiles | 🔴 critical | 1236 | 1224 | 12 | 0 | 0 | 12 horses raced in last 180d have NO profile; total profiles in DB: 6226 |
| horse_form_records | 🔴 critical | 1236 | 1224 | 12 | 0 | 0 | 12 recent-cohort horses have NO form_records file; total form_records files: 6226 |
| jockey_profiles | 🟢 ok | 30 | 30 | 0 | 0 | 0 | total jockey profiles: 65 |
| jockey_records | 🟢 ok | 65 | 65 | 0 | 0 | 0 |  |
| trainer_profiles | 🟢 ok | 24 | 24 | 0 | 0 | 0 | total trainer profiles: 68 |
| trainer_records | 🟢 ok | 68 | 68 | 0 | 0 | 0 |  |
| trial_results | 🟢 ok | 1 | 1 | 0 | 0 | 0 | trial rows: 10978 |
| entries_upcoming | 🟡 warn | 2 | 0 | 2 | 0 | 0 | 2 upcoming race days lack entries file |

### 🔴 horse_profiles — sample missing (first 20)

```
L288
L451
L453
L476
L531
L549
M019
M069
M109
M129
M140
M141
```

### 🔴 horse_form_records — sample missing (first 20)

```
L288
L451
L453
L476
L531
L549
M019
M069
M109
M129
M140
M141
```
