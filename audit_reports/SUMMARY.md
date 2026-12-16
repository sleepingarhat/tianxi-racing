# Data Integrity Audit · 2026-12-16

**Overall:** 🔴 `critical`  ·  critical gaps: **11**  ·  warn gaps: 7

**Recommendation:** `gha_next_delta_will_fix`

## Per-category

| Category | Severity | Expected | Present | Missing | Stale | Pending | Notes |
|---|---|---|---|---|---|---|---|
| race_artefacts | 🟡 warn | 860 | 855 | 0 | 0 | 5 | Official cancellation notices verified: 2025-09-24, 2026-09-20; same-day artefacts pending until verified final start +30m: 2026-12-16T23:20:00+08:00 |
| fixtures_cache | 🟢 ok | 1 | 233 | 0 | 0 | 0 | total cached race days: 233 |
| horse_profiles | 🟢 ok | 1256 | 1256 | 0 | 0 | 0 | total profiles in DB: 6271 |
| horse_form_records | 🟢 ok | 1256 | 1256 | 0 | 0 | 0 | total form_records files: 6271 |
| jockey_profiles | 🟢 ok | 44 | 44 | 0 | 0 | 0 | total jockey profiles: 72 |
| jockey_records | 🟢 ok | 72 | 72 | 0 | 0 | 0 |  |
| trainer_profiles | 🔴 critical | 48 | 37 | 11 | 0 | 0 | 11 trainers active recently but NO profile; total trainer profiles: 68 |
| trainer_records | 🟢 ok | 68 | 68 | 0 | 0 | 0 |  |
| trial_results | 🟢 ok | 1 | 1 | 0 | 0 | 0 | trial rows: 11242 |
| entries_upcoming | 🟡 warn | 3 | 1 | 2 | 0 | 0 | 2 upcoming race days lack entries file |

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
