# Data Integrity Audit · 2026-11-30

**Overall:** 🔴 `critical`  ·  critical gaps: **32**  ·  warn gaps: 2

**Recommendation:** `gha_next_delta_will_fix`

## Per-category

| Category | Severity | Expected | Present | Missing | Stale | Pending | Notes |
|---|---|---|---|---|---|---|---|
| race_artefacts | 🟢 ok | 835 | 835 | 0 | 0 | 0 | Official cancellation notices verified: 2025-09-24, 2026-09-20 |
| fixtures_cache | 🟢 ok | 1 | 233 | 0 | 0 | 0 | total cached race days: 233 |
| horse_profiles | 🔴 critical | 1226 | 1210 | 16 | 0 | 0 | 16 horses raced in last 180d have NO profile; total profiles in DB: 6203 |
| horse_form_records | 🔴 critical | 1226 | 1210 | 16 | 0 | 0 | 16 recent-cohort horses have NO form_records file; total form_records files: 6203 |
| jockey_profiles | 🟢 ok | 27 | 27 | 0 | 0 | 0 | total jockey profiles: 65 |
| jockey_records | 🟢 ok | 65 | 65 | 0 | 0 | 0 |  |
| trainer_profiles | 🟢 ok | 24 | 24 | 0 | 0 | 0 | total trainer profiles: 68 |
| trainer_records | 🟢 ok | 68 | 68 | 0 | 0 | 0 |  |
| trial_results | 🟢 ok | 1 | 1 | 0 | 0 | 0 | trial rows: 10670 |
| entries_upcoming | 🟡 warn | 2 | 0 | 2 | 0 | 0 | 2 upcoming race days lack entries file |

### 🔴 horse_profiles — sample missing (first 20)

```
L242
L361
L427
L436
L511
L567
L568
M006
M015
M028
M033
M058
M059
M072
M081
M137
```

### 🔴 horse_form_records — sample missing (first 20)

```
L242
L361
L427
L436
L511
L567
L568
M006
M015
M028
M033
M058
M059
M072
M081
M137
```
