"""
試閘 D1 對帳：以已核實嘅 trials/*.csv 為正本，找出 D1 入面
  1. 唔喺正本嘅日期（舊版重複假頁等）
  2. 正本日期內、正本冇嘅組別或馬匹（矛盾紀錄）
  3. 同正本內容唔一致嘅馬匹行（只限 trials_since 之後，等同一輪推送即刻補返正本）
輸出刪除 SQL、備份 JSON 及摘要。正本異常（日期太少、會刪走過多）一律拒絕，fail-closed。
"""
import argparse, csv, json, re, sys
from datetime import date

def hk_date(s):
    m = re.fullmatch(r"(\d{1,2})/(\d{1,2})/(\d{4})", (s or "").strip())
    if not m:
        return None
    try:
        return date(int(m[3]), int(m[2]), int(m[1])).isoformat()
    except ValueError:
        return None

def read_csv(p):
    with open(p, encoding="utf-8-sig", newline="") as f:
        return list(csv.DictReader(f))

def rows_of(p):
    d = json.load(open(p, encoding="utf-8"))
    if isinstance(d, list) and d and isinstance(d[0], dict) and "results" in d[0]:
        return [r for blk in d for r in blk["results"]]
    return d

def norm(v):
    return "" if v is None else str(v).strip()

def horse_code(v):
    # D1 trial_runners.horse_id 經 push-delta 加咗 horse_ 前綴（horses.id 外鍵），CSV 係裸馬號。
    v = norm(v)
    return v[6:] if v.startswith("horse_") else v

def plan(sessions_csv, results_csv, d1_sessions, d1_runners, trials_since, min_dates=150, max_delete_ratio=0.5):
    verified = {}
    for r in sessions_csv:
        d = hk_date(r.get("trial_date"))
        if not d:
            raise ValueError(f"正本有無法核實日期：{r.get('trial_date')!r}")
        verified[(d, norm(r.get("trial_venue")), norm(r.get("group_no")))] = r
    vdates = {k[0] for k in verified}
    if len(vdates) < min_dates:
        raise ValueError(f"正本只有 {len(vdates)} 個日期（下限 {min_dates}），拒絕對帳")
    runners_csv = {}
    for r in results_csv:
        d = hk_date(r.get("trial_date"))
        key = (d, norm(r.get("trial_venue")), norm(r.get("group_no")))
        if not d or key not in verified:
            raise ValueError(f"正本馬匹行對唔上組別：{key}")
        runners_csv[(key, norm(r.get("horse_no")))] = r

    first = min(vdates)  # 正本覆蓋起點之前嘅日期無從核實：保留並報告，唔當假紀錄刪
    before_coverage = set()
    sess_by_id, del_sess, reasons = {}, [], {"unverified_date": 0, "unknown_group": 0, "unknown_runner": 0, "content_mismatch": 0, "orphan_runner": 0}
    for s in d1_sessions:
        key = (norm(s["trial_date"]), norm(s["venue"]), norm(s["session_number"]))
        sess_by_id[s["id"]] = key
        if key[0] < first:
            before_coverage.add(key[0])
        elif key[0] not in vdates:
            del_sess.append(dict(s, _reason="unverified_date")); reasons["unverified_date"] += 1
        elif key not in verified:
            del_sess.append(dict(s, _reason="unknown_group")); reasons["unknown_group"] += 1
    dead = {s["id"] for s in del_sess}
    del_run, mismatch_outside = [], 0
    for r in d1_runners:
        key = sess_by_id.get(r["session_id"])
        if key is not None and key[0] < first:
            continue
        if key is None:
            del_run.append(dict(r, _reason="orphan_runner")); reasons["orphan_runner"] += 1; continue
        if r["session_id"] in dead:
            del_run.append(dict(r, _reason="session_removed")); continue
        src = runners_csv.get((key, horse_code(r["horse_id"])))
        if src is None:
            del_run.append(dict(r, _reason="unknown_runner")); reasons["unknown_runner"] += 1; continue
        same = (norm(r.get("jockey_name")) == norm(src.get("jockey")) and
                norm(r.get("time_text")) == norm(src.get("finish_time")) and
                norm(r.get("lbw")) == norm(src.get("lbw")) and
                norm(r.get("gear")) == norm(src.get("gear")) and
                norm(r.get("comment")) == norm(src.get("commentary")))
        if not same:
            if key[0] >= trials_since:
                del_run.append(dict(r, _reason="content_mismatch")); reasons["content_mismatch"] += 1
            else:
                mismatch_outside += 1
    total = len(d1_sessions) + len(d1_runners)
    n = len(del_sess) + len(del_run)
    refused = None
    if total and n / total > max_delete_ratio:
        refused = f"會刪走 {n}/{total} 行，超過上限 {max_delete_ratio:.0%}，拒絕；原因 {reasons}"
    return {"refused": refused, "del_sessions": del_sess, "del_runners": del_run, "reasons": reasons,
            "mismatch_outside_window": mismatch_outside, "kept_before_coverage": sorted(before_coverage), "coverage_start": first, "verified_dates": len(vdates),
            "unverified_dates": sorted({norm(s["trial_date"]) for s in del_sess if norm(s["trial_date"]) not in vdates})}

def q(s):
    return "'" + str(s).replace("'", "''") + "'"

def main():
    a = argparse.ArgumentParser()
    a.add_argument("--sessions-csv", required=True); a.add_argument("--results-csv", required=True)
    a.add_argument("--d1-sessions", required=True); a.add_argument("--d1-runners", required=True)
    a.add_argument("--trials-since", required=True); a.add_argument("--out-dir", required=True)
    o = a.parse_args()
    try:
        p = plan(read_csv(o.sessions_csv), read_csv(o.results_csv), rows_of(o.d1_sessions), rows_of(o.d1_runners), o.trials_since)
    except ValueError as e:
        print(f"::error::試閘對帳拒絕：{e}"); sys.exit(2)
    if p["refused"]:
        json.dump({"refused": p["refused"], "sessions": p["del_sessions"], "runners": [r for r in p["del_runners"] if r["_reason"] != "session_removed"]},
                  open(f"{o.out_dir}/trials_refused_sample.json", "w", encoding="utf-8"), ensure_ascii=False)
        print(f"::error::試閘對帳拒絕：{p['refused']}"); sys.exit(2)
    json.dump({"sessions": p["del_sessions"], "runners": p["del_runners"]}, open(f"{o.out_dir}/trials_deleted_backup.json", "w", encoding="utf-8"), ensure_ascii=False)
    with open(f"{o.out_dir}/trials_reconcile.sql", "w", encoding="utf-8") as f:
        ids = [r["id"] for r in p["del_runners"]]
        for i in range(0, len(ids), 200):
            f.write("DELETE FROM trial_runners WHERE id IN (" + ",".join(map(q, ids[i:i+200])) + ");\n")
        sids = [s["id"] for s in p["del_sessions"]]
        for i in range(0, len(sids), 200):
            f.write("DELETE FROM trial_runners WHERE session_id IN (" + ",".join(map(q, sids[i:i+200])) + ");\n")
            f.write("DELETE FROM trial_sessions WHERE id IN (" + ",".join(map(q, sids[i:i+200])) + ");\n")
    summary = {k: p[k] for k in ("reasons", "mismatch_outside_window", "verified_dates", "unverified_dates", "kept_before_coverage", "coverage_start")}
    summary.update(delete_sessions=len(p["del_sessions"]), delete_runners=len(p["del_runners"]))
    json.dump(summary, open(f"{o.out_dir}/trials_reconcile_summary.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print(json.dumps(summary, ensure_ascii=False)[:4000])

if __name__ == "__main__":
    main()
