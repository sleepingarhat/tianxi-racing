# Data Integrity Audit · 2026-12-13

**Overall:** 🔴 `critical`  ·  critical gaps: **16**  ·  warn gaps: 48

**Recommendation:** `gha_next_delta_will_fix`

## Per-category

| Category | Severity | Expected | Present | Missing | Stale | Pending | Notes |
|---|---|---|---|---|---|---|---|
| race_artefacts | 🟢 ok | 855 | 855 | 0 | 0 | 0 | Official cancellation notices verified: 2025-09-24, 2026-09-20 |
| fixtures_cache | 🟢 ok | 1 | 233 | 0 | 0 | 0 | total cached race days: 233 |
| horse_profiles | 🟡 warn | 1256 | 1233 | 0 | 0 | 23 | 23 debutants first ran on 2026-12-13 — profile pending tonight's Pool A (critical if still missing next scan); total profiles in DB: 6248 |
| horse_form_records | 🔴 critical | 1256 | 1231 | 2 | 0 | 23 | 2 recent-cohort horses have NO form_records file; 23 same-day debutants — form_records pending tonight's Pool A |
| jockey_profiles | 🔴 critical | 44 | 41 | 3 | 0 | 0 | 3 jockeys raced recently but NO profile; total jockey profiles: 69 |
| jockey_records | 🟢 ok | 69 | 69 | 0 | 0 | 0 |  |
| trainer_profiles | 🔴 critical | 48 | 37 | 11 | 0 | 0 | 11 trainers active recently but NO profile; total trainer profiles: 68 |
| trainer_records | 🟢 ok | 68 | 68 | 0 | 0 | 0 |  |
| trial_results | 🟢 ok | 1 | 1 | 0 | 0 | 0 | trial rows: 11131 |
| entries_upcoming | 🟡 warn | 3 | 1 | 2 | 0 | 0 | 2 upcoming race days lack entries file |

### 🔴 horse_form_records — sample missing (first 20)

```
M922
M923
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
