"""One-time backfill of public/price_history.json from the daily data.json commits in git.

Run from the repo root: python scripts/backfill_price_history.py
Uses the same update_price_history() as the daily sync, so the file looks as if it had been kept all along.
"""
import json
import subprocess
import sys

sys.path.insert(0, ".")
import sync_lego  # noqa: E402


def git(*args: str) -> str:
    return subprocess.run(["git", *args], check=True, capture_output=True, text=True, encoding="utf-8").stdout


def main() -> None:
    log = git("log", "--reverse", "--format=%H %ad", "--date=short", "--", sync_lego.OUTPUT_PATH).splitlines()
    history: dict = {}
    for line in log:
        commit, day = line.split()
        try:
            data = json.loads(git("show", f"{commit}:{sync_lego.OUTPUT_PATH}"))
        except (subprocess.CalledProcessError, json.JSONDecodeError):
            continue
        sync_lego.update_price_history(history, data.get("sets", []), day)
    with open(sync_lego.PRICE_HISTORY_PATH, "w", encoding="utf-8") as f:
        json.dump(history, f, separators=(",", ":"), sort_keys=True)
    points = sum(len(p) for p in history.values())
    print(f"{len(log)} commits -> {len(history)} sets, {points} points")


if __name__ == "__main__":
    main()
