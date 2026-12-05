"""
HKJC 試閘結果收料（繁中）— 日期核實版

來源：
  現行頁  https://racing.hkjc.com/zh-hk/local/information/btresult
  舊紀錄頁 https://racing.hkjc.com/zh-hk/local/information/archive/btresult?Date=YYYY/MM/DD

舊版用 ?searchDate= 讀舊日期，馬會會照出最新一頁，程式又冇核對頁面日期，
結果 192 個日期存咗同一頁內容（假紀錄）。今版規則：
  1. 每頁「試閘日期」必須同要求日期一致先接受；唔一致即記失敗、唔寫入。
  2. 每頁原始 HTML 計 SHA-256，壓縮存 trials/raw/，並寫入 trials/trial_fetch_log.csv（append-only）。
  3. 現有 CSV 入面冇核實紀錄、而內容同另一日期完全相同嘅日期，視為假紀錄：
     原行搬去 trials/quarantine/（保留，不刪），再用舊紀錄頁重新核實收集。
  4. 任何日期失敗，整個程式以非零結束（失敗唔可以當冇試閘）。

輸出欄位不變：trials/trial_results.csv、trials/trial_sessions.csv
"""
from __future__ import annotations

import gzip, hashlib, os, re, sys, time, urllib.request
from datetime import datetime, timezone

import pandas as pd
from bs4 import BeautifulSoup

CUR_URL = "https://racing.hkjc.com/zh-hk/local/information/btresult"
ARC_URL = "https://racing.hkjc.com/zh-hk/local/information/archive/btresult?Date={y}/{m}/{d}"
OUT = "trials"
RESULTS_OUT = os.path.join(OUT, "trial_results.csv")
SESSION_OUT = os.path.join(OUT, "trial_sessions.csv")
FETCH_LOG = os.path.join(OUT, "trial_fetch_log.csv")
RAW_DIR = os.path.join(OUT, "raw")
QUAR_DIR = os.path.join(OUT, "quarantine")
UA = {"User-Agent": "Mozilla/5.0 (tianxi-racing trials)"}

RESULT_COLS = ["trial_date", "group_no", "trial_venue", "distance_m", "going", "group_time",
               "group_sectional_times", "horse_name", "horse_no", "jockey", "trainer", "draw",
               "gear", "lbw", "running_position", "finish_time", "result", "commentary"]
SESSION_COLS = ["trial_date", "group_no", "trial_venue", "distance_m", "going", "group_time",
                "group_sectional_times"]
LOG_COLS = ["trial_date", "page_date", "ok", "rows", "sha256", "source_url", "fetched_at"]


def date_key(d: str) -> str:
    return d[6:] + d[3:5] + d[:2]


def fetch(url: str, tries: int = 3) -> bytes:
    err: Exception | None = None
    for i in range(tries):
        try:
            return urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=40).read()
        except Exception as e:  # noqa: BLE001
            err = e
            time.sleep(3 * (i + 1))
    raise err  # type: ignore[misc]


def dates_from(html: str) -> list[str]:
    return re.findall(r'<option[^>]*value="(\d{2}/\d{2}/\d{4})"', html)


def page_date(html: str) -> str | None:
    m = re.search(r"試閘日期[:：]\s*(\d{2}/\d{2}/\d{4})", BeautifulSoup(html, "lxml").get_text())
    return m.group(1) if m else None


def parse(html: str, want: str):
    """回傳 (horse_rows, session_rows, seen_date)；頁面日期唔等於 want 時 rows 為 None。"""
    s = BeautifulSoup(html, "lxml")
    m = re.search(r"試閘日期[:：]\s*(\d{2}/\d{2}/\d{4})", s.get_text())
    seen = m.group(1) if m else None
    if seen != want:
        return None, None, seen
    rows, sessions, g, info = [], [], 0, {}
    for t in s.find_all("table"):
        trs = t.find_all("tr", recursive=False) or t.find_all("tr")
        if not trs:
            continue
        head = trs[0].get_text(" ", strip=True)
        if re.match(r"第\s*\d+\s*組", head):
            g += 1
            txt = t.get_text(" ", strip=True)
            info = {k: "" for k in SESSION_COLS[2:]}
            a = re.match(r"第\s*\d+\s*組\s*-\s*(.+?)\s*-\s*(\d+)米", head)
            if a:
                info["trial_venue"], info["distance_m"] = a.group(1).strip(), a.group(2)
            b = re.search(r"場地狀況[:：]\s*(\S+)\s+時間[:：]\s*([\d.:]+)", txt)
            if b:
                info["going"], info["group_time"] = b.groups()
            c = re.search(r"分段時間[:：]\s*([\d.\s]+)", txt)
            if c:
                info["group_sectional_times"] = c.group(1).strip()
            sessions.append({"trial_date": want, "group_no": g, **info})
            continue
        if "bigborder" in (t.get("class") or []) and g > 0:
            for tr in trs[1:]:
                td = [x.get_text(" ", strip=True) for x in tr.find_all("td")]
                if not td or not td[0] or td[0].startswith("馬名"):
                    continue
                hm = re.search(r"\(([A-Z]\d{3})\)", td[0])
                if not hm:
                    continue
                td += [""] * 10
                rows.append({"trial_date": want, "group_no": g, **info,
                             "horse_name": re.sub(r"\s*\([^)]+\)\s*$", "", td[0]).strip(),
                             "horse_no": hm.group(1), "jockey": td[1], "trainer": td[2],
                             "draw": td[3].lstrip("0") or td[3], "gear": td[4], "lbw": td[5],
                             "running_position": td[6], "finish_time": td[7], "result": td[8],
                             "commentary": td[9]})
    return rows, sessions, seen


def duplicate_content_dates(df: pd.DataFrame, verified: set[str]) -> set[str]:
    """內容（除日期外）同另一日期完全相同嘅日期 = 假紀錄；已核實日期保留作正本。"""
    if df.empty:
        return set()
    cols = [c for c in RESULT_COLS if c != "trial_date" and c in df.columns]
    fp = {}
    for d, g in df.groupby("trial_date"):
        body = g[cols].astype(str).sort_values(cols).to_csv(index=False)
        fp[d] = hashlib.sha256(body.encode()).hexdigest()
    by_fp: dict[str, list[str]] = {}
    for d, h in fp.items():
        by_fp.setdefault(h, []).append(d)
    fake: set[str] = set()
    for ds in by_fp.values():
        if len(ds) > 1:
            fake |= {d for d in ds if d not in verified}
    return fake


def read_csv(path: str, cols: list[str]) -> pd.DataFrame:
    if os.path.exists(path):
        return pd.read_csv(path, encoding="utf-8-sig", dtype=str, keep_default_na=False)
    return pd.DataFrame(columns=cols)


def fetch_verified(dt: str):
    d, m, y = dt.split("/")
    attempts = [ARC_URL.format(y=y, m=m, d=d), f"{CUR_URL}?searchDate={y}{m}{d}"]
    last = None
    for url in attempts:
        b = fetch(url)
        rows, sess, seen = parse(b.decode("utf-8", "ignore"), dt)
        last = (b, url, seen)
        if rows:
            return rows, sess, b, url, seen
    b, url, seen = last  # type: ignore[misc]
    return None, None, b, url, seen


def main() -> int:
    os.makedirs(RAW_DIR, exist_ok=True)
    os.makedirs(QUAR_DIR, exist_ok=True)
    res = read_csv(RESULTS_OUT, RESULT_COLS)
    ses = read_csv(SESSION_OUT, SESSION_COLS)
    flog = read_csv(FETCH_LOG, LOG_COLS)
    verified = set(flog.loc[flog["ok"].astype(str) == "True", "trial_date"]) if len(flog) else set()

    fake = duplicate_content_dates(res, verified)
    if fake:
        stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
        res[res.trial_date.isin(fake)].to_csv(os.path.join(QUAR_DIR, f"trial_results_unverified_{stamp}.csv"), index=False, encoding="utf-8-sig")
        ses[ses.trial_date.isin(fake)].to_csv(os.path.join(QUAR_DIR, f"trial_sessions_unverified_{stamp}.csv"), index=False, encoding="utf-8-sig")
        res = res[~res.trial_date.isin(fake)]
        ses = ses[~ses.trial_date.isin(fake)]
        print(f"隔離 {len(fake)} 個內容重複、未核實嘅日期，改用舊紀錄頁重新收集")

    cur = fetch(CUR_URL).decode("utf-8", "ignore")
    avail = set(dates_from(cur))
    # 舊紀錄頁下拉清單只列附近日期：由最早日期一路向前探，直至冇新日期
    probed: set[str] = set()
    while avail - probed:
        dt = sorted(avail - probed, key=date_key)[0]
        probed.add(dt)
        d, m, y = dt.split("/")
        found = set(dates_from(fetch(ARC_URL.format(y=y, m=m, d=d)).decode("utf-8", "ignore")))
        if not (found - avail):
            continue
        avail |= found
    if not avail:
        print("搵唔到任何試閘日期 — 唔當冇試閘，以失敗結束")
        return 1
    have = set(res.trial_date)
    todo = sorted((avail - have) | (fake & avail), key=date_key)
    print(f"可用 {len(avail)} 日；待收 {len(todo)} 日")

    new_r, new_s, new_l, failed = [], [], [], []
    for dt in todo:
        try:
            rows, sess, b, url, seen = fetch_verified(dt)
        except Exception as e:  # noqa: BLE001
            failed.append(dt); print(f"{dt} 讀取失敗：{e}"); continue
        sha = hashlib.sha256(b).hexdigest()
        with gzip.open(os.path.join(RAW_DIR, f"{date_key(dt)}_{sha[:12]}.html.gz"), "wb") as f:
            f.write(b)
        ok = bool(rows)
        new_l.append({"trial_date": dt, "page_date": seen or "", "ok": ok, "rows": len(rows or []),
                      "sha256": sha, "source_url": url,
                      "fetched_at": datetime.now(timezone.utc).isoformat(timespec="seconds")})
        if ok:
            new_r += rows; new_s += sess
        else:
            failed.append(dt)
        print(dt, "OK" if ok else f"拒收（頁面日期 {seen}）", len(rows or []), flush=True)
        time.sleep(0.4)

    if new_r:
        res = pd.concat([res, pd.DataFrame(new_r, columns=RESULT_COLS).astype(str)], ignore_index=True)
        ses = pd.concat([ses, pd.DataFrame(new_s, columns=SESSION_COLS).astype(str)], ignore_index=True)
    res = res.sort_values("trial_date", key=lambda s: s.map(date_key), kind="stable")
    ses = ses.sort_values("trial_date", key=lambda s: s.map(date_key), kind="stable")
    res[RESULT_COLS].to_csv(RESULTS_OUT, index=False, encoding="utf-8-sig")
    ses[SESSION_COLS].to_csv(SESSION_OUT, index=False, encoding="utf-8-sig")
    if new_l:
        pd.concat([flog, pd.DataFrame(new_l, columns=LOG_COLS).astype(str)], ignore_index=True).to_csv(FETCH_LOG, index=False, encoding="utf-8-sig")
    if failed:
        print(f"{len(failed)} 個日期未能核實：{failed[:10]}")
        return 1
    print("試閘結果擷取完成（全部日期已核實）")
    return 0


if __name__ == "__main__":
    sys.exit(main())
