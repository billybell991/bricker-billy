"""
loose_prices.py
---------------
Prices the loose parts in public/loose_parts.json from BrickLink's price guide and writes
public/loose_prices.json, which the dashboard reads to suggest store prices.

For each distinct (type, part, color, condition) it uses the 6-month average sold price (same source as the set
values). When there were no recent sales it falls back to the average of current store listings.

Only missing or stale entries are fetched, so a normal run makes few API calls. Entries for parts no longer in
stock are dropped. Set FORCE=1 to refetch everything.

Environment: BL_CONSUMER_KEY, BL_CONSUMER_SECRET, BL_TOKEN, BL_TOKEN_SECRET (the same secrets as the daily sync).
"""

import datetime
import json
import os
import time
from urllib.parse import quote

LOOSE_PATH = "public/loose_parts.json"
PRICES_PATH = "public/loose_prices.json"
CURRENCY = "CAD"
REGION = "north_america"
GUIDE_TYPE = "sold"           # 6 months of completed sales
FALLBACK_GUIDE_TYPE = "stock"  # current store listings
STALE_DAYS = 7
SLEEP_BETWEEN_CALLS = 1.2     # seconds, to respect BrickLink rate limits
BL_ITEM_TYPES = {"P": "part", "M": "minifig"}


def price_key(lot: dict) -> str:
    """Key the dashboard looks prices up by. Must match priceKey() in src/lib/looseParts.js."""
    color = int(lot.get("color_id") or 0) if lot["type"] == "P" else 0
    return f"{lot['type']}|{lot['item_no']}|{color}|{lot['condition']}"


def distinct_lots(lots: list) -> dict:
    """One representative lot per price key, skipping malformed rows."""
    out = {}
    for lot in lots:
        if not isinstance(lot, dict) or lot.get("type") not in BL_ITEM_TYPES:
            continue
        if not lot.get("item_no") or lot.get("condition") not in ("N", "U"):
            continue
        out.setdefault(price_key(lot), lot)
    return out


def is_stale(entry, now: datetime.datetime, force: bool = False) -> bool:
    if force or not entry:
        return True
    try:
        updated = datetime.datetime.fromisoformat(entry["updated"])
    except (KeyError, ValueError, TypeError):
        return True
    return now - updated > datetime.timedelta(days=STALE_DAYS)


def price_url(lot: dict, guide_type: str) -> str:
    url = (
        f"https://api.bricklink.com/api/store/v1/items/{BL_ITEM_TYPES[lot['type']]}/{quote(lot['item_no'], safe='')}/price"
        f"?guide_type={guide_type}&new_or_used={lot['condition']}"
        f"&currency_code={CURRENCY}&region={REGION}"
    )
    if lot["type"] == "P" and int(lot.get("color_id") or 0):
        url += f"&color_id={int(lot['color_id'])}"
    return url


def parse_price(payload: dict):
    """The summary figures from a price-guide response, or None when BrickLink reports nothing usable."""
    if not isinstance(payload, dict) or payload.get("meta", {}).get("code") != 200:
        return None
    data = payload.get("data") or {}
    avg = float(data.get("avg_price") or 0)
    if avg <= 0:
        return None
    return {
        "avg": round(avg, 4),
        "min": round(float(data.get("min_price") or 0), 4),
        "max": round(float(data.get("max_price") or 0), 4),
        "qty_sold": int(data.get("unit_quantity") or 0),
    }


def fetch_price(lot: dict, get_json, now: datetime.datetime) -> dict:
    """Sold average if there is one, else the stock average, else an explicit 'none'. Raises on API/network errors."""
    stamp = now.isoformat()
    sold = parse_price(get_json(price_url(lot, GUIDE_TYPE)))
    if sold:
        return {**sold, "source": "sold", "updated": stamp}
    stock = parse_price(get_json(price_url(lot, FALLBACK_GUIDE_TYPE)))
    if stock:
        return {**stock, "qty_sold": 0, "source": "stock", "updated": stamp}
    return {"avg": 0, "min": 0, "max": 0, "qty_sold": 0, "source": "none", "updated": stamp}


def refresh_prices(lots: list, existing: dict, get_json, now: datetime.datetime, force: bool = False, sleep=time.sleep):
    """
    Returns (items, fetched, failed). Keeps a previous entry when a refresh fails, and drops entries for parts
    that are no longer in stock.
    """
    wanted = distinct_lots(lots)
    items = {}
    fetched = failed = 0
    for key, lot in wanted.items():
        previous = existing.get(key)
        if not is_stale(previous, now, force):
            items[key] = previous
            continue
        try:
            items[key] = fetch_price(lot, get_json, now)
            fetched += 1
        except Exception as exc:  # one bad part must not stop the rest
            failed += 1
            print(f"  [BL] could not price {key}: {exc}")
            if previous:
                items[key] = previous
        sleep(SLEEP_BETWEEN_CALLS)
    return items, fetched, failed


def _load_json(path: str, default):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except (FileNotFoundError, json.JSONDecodeError):
        return default


def main() -> None:
    import requests
    from requests_oauthlib import OAuth1

    auth = OAuth1(
        client_key=os.environ["BL_CONSUMER_KEY"],
        client_secret=os.environ["BL_CONSUMER_SECRET"],
        resource_owner_key=os.environ["BL_TOKEN"],
        resource_owner_secret=os.environ["BL_TOKEN_SECRET"],
    )

    def get_json(url: str) -> dict:
        resp = requests.get(url, auth=auth, timeout=20)
        if resp.status_code == 404:
            return {}  # BrickLink has no such item/color combination
        resp.raise_for_status()
        return resp.json()

    lots = _load_json(LOOSE_PATH, [])
    existing = (_load_json(PRICES_PATH, {}) or {}).get("items", {})
    now = datetime.datetime.now(datetime.timezone.utc).replace(microsecond=0, tzinfo=None)
    force = os.environ.get("FORCE", "").lower() in ("1", "true", "yes")

    items, fetched, failed = refresh_prices(lots, existing, get_json, now, force=force)
    print(f"Priced {len(items)} distinct parts: {fetched} fetched, {failed} failed, {len(items) - fetched} reused")

    out = {"updated": now.isoformat(), "items": items}
    if out["items"] == existing and os.path.exists(PRICES_PATH):
        return  # nothing changed: leave the file (and its timestamp) alone so no commit happens
    with open(PRICES_PATH, "w", encoding="utf-8") as f:
        json.dump(out, f, indent=2)
        f.write("\n")


if __name__ == "__main__":
    main()
