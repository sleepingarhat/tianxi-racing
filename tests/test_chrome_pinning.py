"""Guard: every workflow that installs Chrome must pin browser + driver to one
Chrome for Testing version and verify majors match. `chrome-version: stable`
lets setup-chrome pick a Chromium snapshot and a CfT driver from different
releases (2026-12-10: Chrome 159 vs ChromeDriver 160 broke results + jockeys)."""
import glob, pathlib

def test_no_floating_stable_chrome():
    for f in glob.glob(".github/workflows/*.yml"):
        s = pathlib.Path(f).read_text()
        if "browser-actions/setup-chrome" not in s:
            continue
        assert "chrome-version: stable" not in s, f
        assert s.count("setup-chrome@v1") == s.count("last-known-good-versions.json"), f
        assert s.count("setup-chrome@v1") == s.count("major mismatch"), f
