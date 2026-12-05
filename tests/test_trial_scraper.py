"""試閘收料：頁面日期核實及假紀錄偵測（no pytest required）。"""
import importlib.util, sys, unittest
from pathlib import Path
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location("trial_scraper", ROOT / "TrialResults_Scraper.py")
mod = importlib.util.module_from_spec(SPEC); SPEC.loader.exec_module(mod)

PAGE = """<html><body><div>試閘日期: {d}</div>
<table><tr><td>第 1 組 - 沙田草地 - 1000米</td></tr><tr><td>場地狀況: 好地 時間: 0.58.70</td></tr><tr><td>分段時間: 13.8 21.8</td></tr></table>
<table class="bigborder"><tr><td>馬名</td></tr><tr><td>好馬 (K123)</td><td>潘頓</td><td>丁冠豪</td><td>03</td><td>B</td><td>NOSE</td><td>1 1</td><td>0.58.70</td><td>及格</td><td>好</td></tr></table>
</body></html>"""


class TrialScraperTests(unittest.TestCase):
    def test_rejects_page_with_other_date(self):
        rows, sess, seen = mod.parse(PAGE.format(d="16/04/2026"), "31/10/2025")
        self.assertIsNone(rows); self.assertEqual(seen, "16/04/2026")

    def test_accepts_matching_date(self):
        rows, sess, seen = mod.parse(PAGE.format(d="31/10/2025"), "31/10/2025")
        self.assertEqual(len(rows), 1); self.assertEqual(rows[0]["horse_no"], "K123")
        self.assertEqual(rows[0]["draw"], "3"); self.assertEqual(sess[0]["trial_venue"], "沙田草地")

    def test_duplicate_content_dates_flagged_except_verified(self):
        base = dict(group_no="1", trial_venue="沙田草地", horse_name="好馬", horse_no="K123")
        df = pd.DataFrame([{**base, "trial_date": d} for d in ["16/04/2026", "01/03/2025", "05/05/2025"]]
                          + [{**base, "horse_no": "K999", "trial_date": "10/11/2026"}])
        fake = mod.duplicate_content_dates(df, verified={"16/04/2026"})
        self.assertEqual(fake, {"01/03/2025", "05/05/2025"})


if __name__ == "__main__":
    unittest.main()
