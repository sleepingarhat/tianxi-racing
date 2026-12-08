import importlib.util, pytest
spec = importlib.util.spec_from_file_location("m", "tools/d1_trials_reconcile.py"); m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)

S = [{"trial_date": "07/12/2026", "trial_venue": "沙田", "group_no": "1"}]
R = [{"trial_date": "07/12/2026", "trial_venue": "沙田", "group_no": "1", "horse_no": "H1", "jockey": "甲", "finish_time": "1.00.00", "lbw": "", "gear": "", "commentary": "好"}]
def run(d1s, d1r, since="2026-01-01"):
    return m.plan(S, R, d1s, d1r, since, min_dates=1, max_delete_ratio=1)
good_s = {"id": "a", "trial_date": "2026-12-07", "venue": "沙田", "session_number": 1}
good_r = {"id": "ra", "session_id": "a", "horse_id": "H1", "jockey_name": "甲", "time_text": "1.00.00", "lbw": None, "gear": None, "comment": "好"}

def test_clean_keeps_all():
    p = run([good_s], [good_r]); assert not p["del_sessions"] and not p["del_runners"]

def test_fake_date_removed_with_runners():
    fake = {"id": "f", "trial_date": "2026-12-08", "venue": "沙田", "session_number": 1}
    p = run([good_s, fake], [good_r, dict(good_r, id="rf", session_id="f")])
    assert [s["id"] for s in p["del_sessions"]] == ["f"] and [r["id"] for r in p["del_runners"]] == ["rf"]
    assert p["unverified_dates"] == ["2026-12-08"]

def test_unknown_group_and_runner_removed():
    g2 = dict(good_s, id="b", session_number=2)
    p = run([good_s, g2], [good_r, dict(good_r, id="rx", horse_id="ZZ")])
    assert [s["id"] for s in p["del_sessions"]] == ["b"] and [r["id"] for r in p["del_runners"]] == ["rx"]

def test_mismatch_only_inside_window():
    bad = dict(good_r, jockey_name="乙")
    assert len(run([good_s], [bad])["del_runners"]) == 1
    p = run([good_s], [bad], since="2027-01-01"); assert not p["del_runners"] and p["mismatch_outside_window"] == 1

def test_thin_source_refused():
    with pytest.raises(ValueError): m.plan(S, R, [good_s], [good_r], "2026-01-01")

def test_mass_delete_refused():
    fake = [dict(good_s, id=str(i), trial_date="2026-12-1%d" % i) for i in range(5)]
    assert m.plan(S, R, [good_s] + fake, [good_r], "2026-01-01", min_dates=1)["refused"]

def test_prefixed_horse_id_matches():
    p = run([good_s], [dict(good_r, horse_id="horse_H1")]); assert not p["del_runners"]

def test_before_coverage_kept_and_reported():
    old = dict(good_s, id="o", trial_date="2025-03-01")
    p = run([good_s, old], [good_r, dict(good_r, id="ro", session_id="o", horse_id="horse_X")])
    assert not p["del_sessions"] and not p["del_runners"] and p["kept_before_coverage"] == ["2025-03-01"]
