# Data Integrity Audit · 2026-12-14

**Overall:** 🔴 `critical`  ·  critical gaps: **62**  ·  warn gaps: 2

**Recommendation:** `gha_next_delta_will_fix`

## Per-category

| Category | Severity | Expected | Present | Missing | Stale | Pending | Notes |
|---|---|---|---|---|---|---|---|
| race_artefacts | 🟢 ok | 855 | 855 | 0 | 0 | 0 | Official cancellation notices verified: 2025-09-24, 2026-09-20 |
| fixtures_cache | 🟢 ok | 1 | 233 | 0 | 0 | 0 | total cached race days: 233 |
| horse_profiles | 🔴 critical | 1256 | 1233 | 23 | 0 | 0 | 23 horses raced in last 180d have NO profile; total profiles in DB: 6248 |
| horse_form_records | 🔴 critical | 1256 | 1231 | 25 | 0 | 0 | 25 recent-cohort horses have NO form_records file; total form_records files: 6246 |
| jockey_profiles | 🔴 critical | 44 | 41 | 3 | 0 | 0 | 3 jockeys raced recently but NO profile; total jockey profiles: 69 |
| jockey_records | 🟢 ok | 69 | 69 | 0 | 0 | 0 |  |
| trainer_profiles | 🔴 critical | 48 | 37 | 11 | 0 | 0 | 11 trainers active recently but NO profile; total trainer profiles: 68 |
| trainer_records | 🟢 ok | 68 | 68 | 0 | 0 | 0 |  |
| trial_results | 🟢 ok | 1 | 1 | 0 | 0 | 0 | trial rows: 11131 |
| entries_upcoming | 🟡 warn | 2 | 0 | 2 | 0 | 0 | 2 upcoming race days lack entries file |

### 🔴 horse_profiles — sample missing (first 20)

```
K933
L383
M037
M125
M135
M901
M902
M903
M904
M905
M906
M907
M908
M909
M910
M911
M912
M913
M914
M915
```

### 🔴 horse_form_records — sample missing (first 20)

```
K933
L383
M037
M125
M135
M901
M902
M903
M904
M905
M906
M907
M908
M909
M910
M911
M912
M913
M914
M915
```

### 🔴 jockey_profiles — sample missing (first 20)

```
宋文赫
杜俊誠
范奕倫
```

### 🔴 trainer_profiles — sample missing (first 20)

```
包紀耀
卓珍妮
安田翔伍
宋碩棠
尾關知人
梅田智之
福永祐一
蛯名正義
費伯華及費蕾詠
霍利達
韋嘉
```
