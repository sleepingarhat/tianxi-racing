# Data Integrity Audit · 2026-12-30

**Overall:** 🔴 `critical`  ·  critical gaps: **10**  ·  warn gaps: 13

**Recommendation:** `gha_next_delta_will_fix`

## Per-category

| Category | Severity | Expected | Present | Missing | Stale | Pending | Notes |
|---|---|---|---|---|---|---|---|
| race_artefacts | 🟢 ok | 880 | 880 | 0 | 0 | 0 | Official cancellation notices verified: 2025-09-24, 2026-09-20 |
| fixtures_cache | 🟢 ok | 1 | 233 | 0 | 0 | 0 | total cached race days: 233 |
| horse_profiles | 🔴 critical | 1245 | 1240 | 5 | 0 | 0 | 5 horses raced in last 180d have NO profile; total profiles in DB: 6311 |
| horse_form_records | 🔴 critical | 1245 | 1240 | 5 | 0 | 0 | 5 recent-cohort horses have NO form_records file; total form_records files: 6311 |
| jockey_profiles | 🟢 ok | 44 | 44 | 0 | 0 | 0 | total jockey profiles: 72 |
| jockey_records | 🟢 ok | 72 | 72 | 0 | 0 | 0 |  |
| trainer_profiles | 🟢 ok | 48 | 48 | 0 | 0 | 0 | total trainer profiles: 79 |
| trainer_records | 🟡 warn | 79 | 68 | 11 | 0 | 0 | 11 trainer profiles have no records file |
| trial_results | 🟢 ok | 1 | 1 | 0 | 0 | 0 | trial rows: 11533 |
| entries_upcoming | 🟡 warn | 2 | 0 | 2 | 0 | 0 | 2 upcoming race days lack entries file |

### 🔴 horse_profiles — sample missing (first 20)

```
L429
L472
M004
M074
M136
```

### 🔴 horse_form_records — sample missing (first 20)

```
L429
L472
M004
M074
M136
```
