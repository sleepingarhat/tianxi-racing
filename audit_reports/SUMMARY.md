# Data Integrity Audit · 2027-01-02

**Overall:** 🔴 `critical`  ·  critical gaps: **30**  ·  warn gaps: 1

**Recommendation:** `gha_next_delta_will_fix`

## Per-category

| Category | Severity | Expected | Present | Missing | Stale | Pending | Notes |
|---|---|---|---|---|---|---|---|
| race_artefacts | 🟢 ok | 885 | 885 | 0 | 0 | 0 | Official cancellation notices verified: 2025-09-24, 2026-09-20 |
| fixtures_cache | 🟢 ok | 1 | 233 | 0 | 0 | 0 | total cached race days: 233 |
| horse_profiles | 🔴 critical | 1254 | 1239 | 15 | 0 | 0 | 15 horses raced in last 180d have NO profile; total profiles in DB: 6316 |
| horse_form_records | 🔴 critical | 1254 | 1239 | 15 | 0 | 0 | 15 recent-cohort horses have NO form_records file; total form_records files: 6316 |
| jockey_profiles | 🟢 ok | 44 | 44 | 0 | 0 | 0 | total jockey profiles: 72 |
| jockey_records | 🟢 ok | 72 | 72 | 0 | 0 | 0 |  |
| trainer_profiles | 🟢 ok | 48 | 48 | 0 | 0 | 0 | total trainer profiles: 79 |
| trainer_records | 🟢 ok | 79 | 79 | 0 | 0 | 0 | 11 trainers verified with 0 HK records (no file needed): BOG, CHJ, EBM, FAL, FER, FY, OZT, SAO, UT, WED, YS |
| trial_results | 🟢 ok | 1 | 1 | 0 | 0 | 0 | trial rows: 11666 |
| entries_upcoming | 🟡 warn | 1 | 0 | 1 | 0 | 0 | 1 upcoming race days lack entries file |

### 🔴 horse_profiles — sample missing (first 20)

```
L422
L488
L496
M052
M080
M085
M120
M142
M162
M193
M198
M201
M206
M217
M241
```

### 🔴 horse_form_records — sample missing (first 20)

```
L422
L488
L496
M052
M080
M085
M120
M142
M162
M193
M198
M201
M206
M217
M241
```
