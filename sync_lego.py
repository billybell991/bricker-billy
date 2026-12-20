"""
sync_lego.py
------------
Pulls LEGO inventory from Google Sheets, fetches live BrickLink price data,
calculates ROI, generates AI ad copy for strong-sell candidates, and writes
data.json for the React dashboard.

Environment variables (set as GitHub Actions secrets):
  SPREADSHEET_ID              - Google Sheet ID from URL
  GOOGLE_SERVICE_ACCOUNT_JSON - Full JSON content of the service account key
  BL_CONSUMER_KEY             - BrickLink API consumer key
  BL_CONSUMER_SECRET          - BrickLink API consumer secret
  BL_TOKEN                    - BrickLink OAuth token
  BL_TOKEN_SECRET             - BrickLink OAuth token secret
  GEMINI_API_KEY              - Google AI Studio Gemini API key
"""

import json
import os
import re
import time
from datetime import datetime, timezone

import gspread
import google.generativeai as genai
import requests
from bs4 import BeautifulSoup
from google.api_core import exceptions as google_exceptions
from google.oauth2.service_account import Credentials
from requests_oauthlib import OAuth1

# ── Constants ─────────────────────────────────────────────────────────────────
SHEET_TAB = "New Sets - Revised"
BL_CURRENCY = "CAD"
BL_CONDITION = "N"          # N = New (sealed/retail)  U = Used
BL_GUIDE_TYPE = "sold"      # sold = completed listings avg
BL_TIME_PERIOD = "6M"       # last 6 months
STRONG_SELL_ROI = 0.40      # 40 % ROI threshold
STRONG_SELL_MIN_VALUE = 50  # CAD $50 minimum market value
CONSIDER_ROI = 0.20         # 20 % ROI threshold
SLEEP_BETWEEN_CALLS = 1.2   # seconds — respect BrickLink rate limits
OUTPUT_PATH = "public/data.json"
MANUAL_SETS_PATH = "public/manual_sets.json"
SET_META_PATH = "public/set_meta.json"
PRICE_HISTORY_PATH = "public/price_history.json"
SET_YEARS_PATH = "public/set_years.json"
DIGEST_PATH = "digest.md"
MAX_YEAR_LOOKUPS = 60  # new sets looked up per sync, so a first run doesn't add minutes
MAX_HISTORY_POINTS = 120
# Maps a number used in the sheet (often LEGO's alternate item number) to the
# item type/number BrickLink actually lists it under.
BL_OVERRIDES_PATH = "bl_item_overrides.json"
BL_IMAGE_TYPE_CODES = {"SET": "SN", "GEAR": "GN"}
IMAGES_DIR = "public/images"
IMAGE_EXTENSIONS = ("png", "jpg")
MIN_IMAGE_SIZE_BYTES = 2000  # BrickLink serves a tiny 1×1 GIF for missing images

# Columns in the sheet (0-indexed after header row)
COL_THEME = 0
COL_NAME = 1
COL_SET_NUMBER = 2
COL_COST = 3
COL_CURRENT_VALUE = 4   # we ignore this, use BrickLink live value
COL_SELLING_ON = 5
COL_NOTES = 6


# ── Helpers ───────────────────────────────────────────────────────────────────

def normalize_set_id(raw: str) -> str:
    """Ensure set number ends with -1 as required by BrickLink."""
    raw = str(raw).strip()
    if not re.search(r"-\d+$", raw):
        raw = raw + "-1"
    return raw


def is_set_number(raw: str) -> bool:
    """True for set numbers like 75877 or 75877-1; minifigure numbers like sh244 are not."""
    return bool(re.fullmatch(r"\d+(-\d+)?", str(raw).strip()))


def parse_currency(value: str) -> float:
    """Strip $ signs and commas, return float. Returns 0.0 on failure."""
    if value is None:
        return 0.0
    cleaned = re.sub(r"[^\d.]", "", str(value))
    try:
        return float(cleaned)
    except ValueError:
        return 0.0


def calc_profit_roi(cost: float, current_value: float) -> tuple[float, float]:
    """Returns (roi_fraction, profit). A $0 cost (unknown/free) gives profit = value
    but no ROI, since a percentage over zero is meaningless."""
    if current_value <= 0:
        return 0.0, 0.0
    profit = current_value - cost
    roi = profit / cost if cost > 0 else 0.0
    return roi, profit


def sell_signal(roi: float, current_value: float) -> str:
    if roi >= STRONG_SELL_ROI and current_value >= STRONG_SELL_MIN_VALUE:
        return "Strong Sell"
    elif roi >= CONSIDER_ROI:
        return "Consider"
    else:
        return "Hold"


def price_history_key(s: dict) -> str:
    return f"{s['set_id']}|{'used' if s.get('condition') == 'used' else 'new'}"


def update_price_history(history: dict, sets: list[dict], day: str) -> dict:
    """Records each set's unit market value, but only when it changed since the last point.

    history: {"<set_id>|new|used": [[YYYY-MM-DD, value], ...]}, oldest first. Copies of a set share one entry.
    """
    seen = set()
    for s in sets:
        value = s.get("current_value") or 0
        if value <= 0:
            continue
        key = price_history_key(s)
        if key in seen:
            continue
        seen.add(key)
        value = round(value / (s.get("qty_owned") or 1), 2)
        points = history.setdefault(key, [])
        if points and points[-1][1] == value:
            continue
        if points and points[-1][0] == day:
            points[-1][1] = value
        else:
            points.append([day, value])
        del points[:-MAX_HISTORY_POINTS]
    return history


def _load_json(path: str, default):
    if not os.path.exists(path):
        return default
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except Exception as exc:
        print(f"[json] Could not read {path}: {exc}")
        return default


BL_OVERRIDES = _load_json(BL_OVERRIDES_PATH, {})
# set_id -> (item_type, item_no) once BrickLink confirmed the item
_bl_resolved: dict[str, tuple[str, str]] = {}


def bl_item_candidates(set_id: str) -> list[tuple[str, str]]:
    """BrickLink (type, number) pairs to try. Gear items have no -1 suffix."""
    if set_id in _bl_resolved:
        return [_bl_resolved[set_id]]
    override = BL_OVERRIDES.get(set_id)
    if override:
        return [(override["type"], override["no"])]
    return [("SET", set_id), ("GEAR", set_id.split("-")[0])]


def download_set_image(set_id: str) -> str:
    """
    Download the set image from BrickLink and save it under public/images/.
    Returns a relative URL (images/<set_number>.png or .jpg) for use in
    data.json so the React app can serve it locally without hotlink issues.
    Falls back to the original BrickLink URL if both downloads fail.
    """
    os.makedirs(IMAGES_DIR, exist_ok=True)
    numeric = set_id.split("-")[0]

    # Re-use already-downloaded files to save time on subsequent syncs
    for ext in IMAGE_EXTENSIONS:
        if os.path.exists(os.path.join(IMAGES_DIR, f"{numeric}.{ext}")):
            return f"images/{numeric}.{ext}"

    headers = {
        "User-Agent": (
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
            "AppleWebKit/537.36 (KHTML, like Gecko) "
            "Chrome/124.0.0.0 Safari/537.36"
        )
    }
    for item_type, item_no in bl_item_candidates(set_id):
        code = BL_IMAGE_TYPE_CODES.get(item_type, "SN")
        for ext in IMAGE_EXTENSIONS:
            url = f"https://img.bricklink.com/ItemImage/{code}/0/{item_no}.{ext}"
            local_path = os.path.join(IMAGES_DIR, f"{numeric}.{ext}")
            try:
                resp = requests.get(url, headers=headers, timeout=15)
                if resp.status_code == 200 and len(resp.content) > MIN_IMAGE_SIZE_BYTES:
                    with open(local_path, "wb") as fh:
                        fh.write(resp.content)
                    return f"images/{numeric}.{ext}"
            except (requests.RequestException, OSError) as exc:
                print(f"    [img] Failed to download {url}: {exc}")

    # Both formats unavailable — keep the external URL as last resort
    print(f"    [img] Could not download image for {set_id}, using BrickLink URL")
    return f"https://img.bricklink.com/ItemImage/SN/0/{set_id}.png"


def get_manual_sets() -> list[dict]:
    """Read manually-added sets from public/manual_sets.json."""
    if not os.path.exists(MANUAL_SETS_PATH):
        return []
    try:
        with open(MANUAL_SETS_PATH, encoding="utf-8") as f:
            return json.load(f)
    except Exception as exc:
        print(f"[manual_sets] Could not read {MANUAL_SETS_PATH}: {exc}")
        return []


# ── Google Sheets auth ────────────────────────────────────────────────────────

def get_sheet_rows() -> list[list]:
    sa_json = os.environ["GOOGLE_SERVICE_ACCOUNT_JSON"]
    sa_info = json.loads(sa_json)
    scopes = ["https://www.googleapis.com/auth/spreadsheets.readonly"]
    creds = Credentials.from_service_account_info(sa_info, scopes=scopes)
    client = gspread.authorize(creds)
    spreadsheet_id = os.environ["SPREADSHEET_ID"]
    for attempt in range(4):
        try:
            sheet = client.open_by_key(spreadsheet_id).worksheet(SHEET_TAB)
            return sheet.get_all_values()
        except gspread.exceptions.APIError as exc:
            if exc.response.status_code not in (500, 502, 503, 504) or attempt == 3:
                raise
            delay = 2 ** (attempt + 1)
            print(f"Google Sheets returned HTTP {exc.response.status_code}; retrying in {delay}s.")
            time.sleep(delay)


# ── BrickLink API ─────────────────────────────────────────────────────────────

def get_bricklink_auth() -> OAuth1:
    return OAuth1(
        client_key=os.environ["BL_CONSUMER_KEY"],
        client_secret=os.environ["BL_CONSUMER_SECRET"],
        resource_owner_key=os.environ["BL_TOKEN"],
        resource_owner_secret=os.environ["BL_TOKEN_SECRET"],
    )


def _bl_price_request(item_type: str, item_no: str, guide_type: str, condition: str, auth: OAuth1) -> dict | None:
    """One price-guide call. Returns None when BrickLink has no such item (404)."""
    url = (
        f"https://api.bricklink.com/api/store/v1/items/{item_type}/{item_no}/price"
        f"?guide_type={guide_type}"
        f"&new_or_used={condition}"
        f"&currency_code={BL_CURRENCY}"
        f"&region=north_america"
    )
    resp = requests.get(url, auth=auth, timeout=15)
    if resp.status_code == 404:
        return None
    resp.raise_for_status()
    data = resp.json()
    if data.get("meta", {}).get("code") != 200:
        print(f"  [BL] Non-200 meta for {item_type} {item_no}: {data.get('meta')}")
        return {"avg_price": 0.0, "qty_sold": 0, "min_price": 0.0, "max_price": 0.0}
    price_data = data["data"]
    return {
        "avg_price": float(price_data.get("avg_price", 0) or 0),
        "qty_sold": int(price_data.get("unit_quantity", 0) or 0),
        "min_price": float(price_data.get("min_price", 0) or 0),
        "max_price": float(price_data.get("max_price", 0) or 0),
    }


def fetch_bl_year(set_id: str, auth: OAuth1) -> int | None:
    """The year BrickLink says the set was released, or None when it has no such item or year."""
    for item_type, item_no in bl_item_candidates(set_id):
        try:
            resp = requests.get(
                f"https://api.bricklink.com/api/store/v1/items/{item_type}/{item_no}", auth=auth, timeout=15
            )
            if resp.status_code == 404:
                continue
            resp.raise_for_status()
            year = int((resp.json().get("data") or {}).get("year_released") or 0)
            return year if 1949 <= year <= 2100 else None
        except Exception as exc:
            print(f"  [BL] Could not read the year for {item_type} {item_no}: {exc}")
            return None
    return None


def update_set_years(years: dict, sets: list[dict], lookup, limit: int = MAX_YEAR_LOOKUPS, pause=time.sleep) -> dict:
    """Fills in the release year for sets not seen before, at most `limit` per run. lookup(set_id) returns a year or None."""
    looked_up = 0
    for s in sets:
        set_id = s["set_id"]
        if set_id in years or looked_up >= limit:
            continue
        looked_up += 1
        year = lookup(set_id)
        if year:
            years[set_id] = year
        pause(SLEEP_BETWEEN_CALLS)
    return years


def fetch_open_order_count(auth: OAuth1) -> int | None:
    """Orders waiting to be packed (not yet packed or shipped), or None when BrickLink can't be asked."""
    url = (
        "https://api.bricklink.com/api/store/v1/orders"
        "?direction=in&status=pending,updated,processing,ready,paid&filed=false"
    )
    try:
        resp = requests.get(url, auth=auth, timeout=15)
        resp.raise_for_status()
        body = resp.json()
        if body.get("meta", {}).get("code") != 200:
            return None
        return len(body.get("data") or [])
    except Exception as exc:
        print(f"  [BL] Could not count open orders: {exc}")
        return None


def build_digest(previous: list[dict], sets: list[dict], overrides: dict, open_orders: int | None, move_pct: float = 10.0) -> str:
    """Markdown for the daily digest, or "" when there's nothing worth a notification.

    Notable: sets that just became Strong Sell, market values that moved by move_pct or more since the last sync,
    and orders waiting to be packed.
    """
    before = {s["id"]: s for s in previous}
    became = [s for s in sets if s["signal"] == "Strong Sell" and s["id"] in before and before[s["id"]]["signal"] != "Strong Sell"]

    moves = []
    seen = set()
    for s in sets:
        old = before.get(s["id"])
        key = price_history_key(s)
        if not old or key in seen or old["current_value"] <= 0 or s["current_value"] <= 0:
            continue
        seen.add(key)
        pct = (s["current_value"] - old["current_value"]) / old["current_value"] * 100
        if abs(pct) >= move_pct:
            moves.append((abs(pct), pct, s, old["current_value"]))
    moves.sort(key=lambda m: -m[0])

    if not became and not moves and not open_orders:
        return ""

    def listed_on_bl(s: dict) -> bool:
        return any(tag in (overrides.get(s["id"], s.get("selling_on")) or "") for tag in ("BL", "Both"))

    unlisted = sum(1 for s in sets if s["signal"] == "Strong Sell" and is_set_number(s["set_number"]) and not listed_on_bl(s))
    lines = [f"**Bricker Billy digest, {datetime.now(timezone.utc).strftime('%Y-%m-%d')}**", ""]
    if open_orders:
        lines.append(f"- {open_orders} BrickLink order{'s' if open_orders != 1 else ''} to pack")
    for s in became:
        lines.append(f"- Now Strong Sell: {s['name']} (#{s['set_number']}), ROI {s['roi']:.0f}%")
    for _, pct, s, old in moves[:5]:
        lines.append(f"- {'Up' if pct > 0 else 'Down'} {abs(pct):.0f}%: {s['name']} (#{s['set_number']}), ${old:.2f} to ${s['current_value']:.2f}")
    if unlisted:
        lines.append(f"- {unlisted} Strong Sell set{'s' if unlisted != 1 else ''} not listed on BrickLink yet")
    return "\n".join(lines) + "\n"


def fetch_bl_price(set_id: str, auth: OAuth1, condition: str = BL_CONDITION) -> dict | None:
    """
    Fetch the 6-month average sold price (N = new, U = used) from BrickLink.
    Tries the sheet's number as a set, then as gear, honouring BL_OVERRIDES.
    If a found item has no recent sales, falls back to the average of current
    listings (qty_sold stays 0). Returns None when nothing usable is found.
    """
    for item_type, item_no in bl_item_candidates(set_id):
        try:
            for guide_type in (BL_GUIDE_TYPE, "stock"):
                result = _bl_price_request(item_type, item_no, guide_type, condition, auth)
                if result is None:
                    print(f"  [BL] {item_type} {item_no} not found for {set_id}")
                    break
                if result["avg_price"] > 0:
                    if guide_type != BL_GUIDE_TYPE:
                        result["qty_sold"] = 0
                    _bl_resolved[set_id] = (item_type, item_no)
                    return result
        except Exception as exc:
            print(f"  [BL] Error fetching {item_type} {item_no} for {set_id}: {exc}")
            return None
    return None


# ── BrickEconomy fallback (web scrape) ────────────────────────────────────────

BE_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) "
        "Chrome/124.0.0.0 Safari/537.36"
    ),
    "Accept-Language": "en-US,en;q=0.9",
}


def _be_parse_currency(text: str) -> float:
    if not text:
        return 0.0
    cleaned = re.sub(r"[^\d.]", "", text)
    try:
        return float(cleaned) if cleaned else 0.0
    except ValueError:
        return 0.0


def fetch_brickeconomy(set_id: str) -> dict | None:
    """
    Scrape BrickEconomy for a set's name, theme, retail price and current
    market value (CAD). Returns None if the set page can't be located.
    Used as a fallback when BrickLink has no data (e.g. brand-new sets) and
    to enrich manually-added sets with name/theme.
    """
    numeric = set_id.split("-")[0]
    try:
        # 1. Search to discover the canonical set URL (which includes a slug)
        search_url = f"https://www.brickeconomy.com/search?query={numeric}"
        r = requests.get(search_url, headers=BE_HEADERS, timeout=15)
        if r.status_code != 200:
            print(f"  [BE] search HTTP {r.status_code} for {set_id}")
            return None
        soup = BeautifulSoup(r.text, "html.parser")
        link = None
        for a in soup.select("a[href^='/set/']"):
            href = a.get("href", "")
            # match /set/10307-1/lego-...
            m = re.match(rf"^/set/{re.escape(set_id)}(?:/|$)", href)
            if m:
                link = href
                break
        if not link:
            print(f"  [BE] No matching set link for {set_id}")
            return None

        # 2. Fetch the set detail page
        detail_url = f"https://www.brickeconomy.com{link}"
        r2 = requests.get(detail_url, headers=BE_HEADERS, timeout=15)
        if r2.status_code != 200:
            print(f"  [BE] detail HTTP {r2.status_code} for {set_id}")
            return None
        page = BeautifulSoup(r2.text, "html.parser")

        # 3. Pull name + theme + retail + market price
        name = ""
        theme = ""
        retail = 0.0
        market = 0.0

        # Set Details rows: <div>Name</div><div>Eiffel Tower</div> style
        for row in page.select("div.row"):
            label_el = row.select_one("div.col-xs-5, div.col-xs-4")
            value_el = row.select_one("div.col-xs-7, div.col-xs-8")
            if not label_el or not value_el:
                continue
            label = label_el.get_text(strip=True).lower()
            value = value_el.get_text(" ", strip=True)
            if label == "name" and not name:
                name = value
            elif label == "theme" and not theme:
                theme = value.split("/")[0].strip() or value
            elif "retail price" in label and not retail:
                retail = _be_parse_currency(value)
            elif label in ("market price", "value") and not market:
                market = _be_parse_currency(value)

        # Fallback: title tag like "10307 LEGO Landmarks Eiffel Tower"
        if not name:
            title = page.find("h1")
            if title:
                t = title.get_text(" ", strip=True)
                t = re.sub(r"^\d+\s+LEGO\s+", "", t)
                # drop leading subtheme word(s) heuristically
                name = t

        if not (name or retail or market):
            return None

        return {
            "name": name,
            "theme": theme,
            "retail_price": retail,
            "market_price": market,
            "source_url": detail_url,
        }
    except Exception as exc:
        print(f"  [BE] Error scraping {set_id}: {exc}")
        return None


# ── Gemini AI ad copy ─────────────────────────────────────────────────────────

GEMINI_MODEL = os.environ.get("GEMINI_MODEL", "gemini-3.8-flash")
# Set once Gemini rejects the model or key, so one bad config doesn't cost a
# slow failing request for every set.
_gemini_unavailable = False


def generate_ad_copy(
    set_name: str,
    set_id: str,
    current_value: float,
    cost: float,
    condition: str = "new",
    notes: str = "",
) -> str:
    """Call Gemini to generate a Facebook Marketplace ad."""
    global _gemini_unavailable
    if _gemini_unavailable:
        return ""
    prompt = (
        f"Write a Facebook Marketplace listing description for the LEGO set "
        f'"{set_name}" (Set #{set_id.split("-")[0]}). '
        f"Use a normal, straightforward, conversational tone and keep it under 200 words. "
        f"Focus on what the set is and why someone may enjoy building or displaying it. "
        f"Facts about this specific copy: it is being sold {'USED' if condition == 'used' else 'NEW'}. "
        f"State this condition plainly (the word \"{'used' if condition == 'used' else 'new'}\") in the first sentence, "
        f"and do not describe it as {'new, sealed, or unopened' if condition == 'used' else 'used, pre-owned, or previously built'}."
        + (f' Seller notes: "{notes.strip()}".' if notes and notes.strip() else "")
        + " Use ONLY these facts about the copy. Do NOT invent or assume anything else about it: "
        "whether the box, instructions, or all pieces are included, whether it has been built, "
        "displayed, or stored, its wear or condition details, pickup, shipping, or delivery options. "
        f"Do not use hype, exaggerated claims, emojis, or hashtags. "
        f"Do NOT mention price, value, worth, investment potential, resale value, ROI, or profit in any form. "
        f"Do NOT include currency symbols or dollar amounts."
    )
    try:
        genai.configure(api_key=os.environ["GEMINI_API_KEY"])
        model = genai.GenerativeModel(GEMINI_MODEL)
        response = model.generate_content(prompt)
        text = response.text.strip()
        valuation_pattern = re.compile(
            r"\b(price|priced|pricing|value|valued|worth|investment|invest|resale|profit|roi|return on investment|msrp|retail|market price)\b|\$|cad|usd|\d+\s*(dollars?|bucks?)\b",
            re.IGNORECASE,
        )
        lines = [line.strip() for line in text.replace("\r", "").split("\n") if line.strip()]
        if not lines:
            return ""

        title = lines[0]
        body = " ".join(lines[1:])
        sentences = re.findall(r"[^.!?]+[.!?]?", body)
        cleaned_body = " ".join(
            sentence.strip()
            for sentence in sentences
            if sentence.strip() and not valuation_pattern.search(sentence)
        )
        cleaned_body = re.sub(r"\s+", " ", cleaned_body).strip()
        return f"{title}\n\n{cleaned_body}" if cleaned_body else title
    except Exception as exc:
        print(f"  [Gemini] Error generating ad for {set_name}: {type(exc).__name__}: {exc}")
        if isinstance(exc, (
            google_exceptions.NotFound,
            google_exceptions.InvalidArgument,
            google_exceptions.PermissionDenied,
            google_exceptions.Unauthenticated,
        )):
            _gemini_unavailable = True
            print("  [Gemini] Disabling ad copy for the rest of this run.")
        return ""


# ── Main ──────────────────────────────────────────────────────────────────────

def main():
    print(f"[{datetime.now(timezone.utc).isoformat()}] Starting LEGO sync...")

    # 1. Load sheet rows
    print("Fetching Google Sheet data...")
    all_rows = get_sheet_rows()

    # Find the header row (first row containing "Set Number")
    header_row_idx = None
    for i, row in enumerate(all_rows):
        if any("Set Number" in str(cell) for cell in row):
            header_row_idx = i
            break

    if header_row_idx is None:
        raise ValueError("Could not find header row with 'Set Number' in the sheet.")

    data_rows = all_rows[header_row_idx + 1:]
    print(f"Found {len(data_rows)} data rows after header.")

    # 2. Authenticate BrickLink
    bl_auth = get_bricklink_auth()

    # 3. Process each row
    sets = []
    for row in data_rows:
        # Pad short rows
        while len(row) <= COL_NOTES:
            row.append("")

        raw_set_number = row[COL_SET_NUMBER].strip()
        if not raw_set_number:
            continue  # Skip blank set number rows (theme headers, etc.)

        set_id = normalize_set_id(raw_set_number)
        name = row[COL_NAME].strip() or f"Set {raw_set_number}"
        theme = row[COL_THEME].strip()
        cost = parse_currency(row[COL_COST])
        selling_on = row[COL_SELLING_ON].strip()
        notes = row[COL_NOTES].strip()

        # Filter out personal notes — strip the Notes field of anything
        # that could identify a person (names, addresses).
        # Simple rule: if a note is just a person's name (single word, no digits),
        # replace it with empty string.
        if notes and re.match(r"^[A-Za-z]{2,20}$", notes):
            notes = ""

        print(f"  Processing {set_id} ({name})...")

        # 4. Fetch BrickLink price
        bl_data = fetch_bl_price(set_id, bl_auth)
        time.sleep(SLEEP_BETWEEN_CALLS)

        if bl_data and bl_data["avg_price"] > 0:
            current_value = bl_data["avg_price"]
            qty_sold = bl_data["qty_sold"]
            min_price = bl_data["min_price"]
            max_price = bl_data["max_price"]
            has_bl_data = True
        else:
            current_value = 0.0
            qty_sold = 0
            min_price = 0.0
            max_price = 0.0
            has_bl_data = False
            print(f"    [!] No BrickLink data for {set_id}, marking as No Data")

        # 5. Calculate ROI
        roi, profit = calc_profit_roi(cost, current_value)
        # 6. Determine sell signal
        signal = sell_signal(roi, current_value) if has_bl_data else "No Data"

        # 7. Generate AI ad copy for all sets with BrickLink data
        ad_copy = ""
        if has_bl_data and current_value > 0:
            print(f"    [Gemini] Generating ad copy for {name}...")
            ad_copy = generate_ad_copy(name, set_id, current_value, cost)
            time.sleep(SLEEP_BETWEEN_CALLS)

        sets.append({
            "id": f"{set_id}_{len(sets)}",      # unique key for duplicates
            "set_id": set_id,
            "set_number": raw_set_number,
            "name": name,
            "theme": theme,
            "cost": round(cost, 2),
            "current_value": round(current_value, 2),
            "profit": round(profit, 2),
            "roi": round(roi * 100, 2),          # stored as percentage e.g. 45.3
            "signal": signal,
            "qty_sold_6m": qty_sold,
            "bl_min_price": round(min_price, 2),
            "bl_max_price": round(max_price, 2),
            "selling_on": selling_on,
            "notes": notes,
            "image_url": download_set_image(set_id),
            "ad_copy": ad_copy,
            "last_updated": datetime.now(timezone.utc).isoformat(),
        })

    # 7b. Process manual sets from manual_sets.json (sets not in the Google Sheet)
    sheet_set_ids = {s["set_id"] for s in sets}
    sheet_meta = {}
    for s in sets:
        sheet_meta.setdefault(s["set_id"], (s["name"], s["theme"]))
    manual_file_entries = get_manual_sets()
    set_meta = _load_json(SET_META_PATH, {})
    if manual_file_entries:
        print(f"\nProcessing {len(manual_file_entries)} manual set(s) from {MANUAL_SETS_PATH}...")
    for ms in manual_file_entries:
        raw_set_number = str(ms.get("set_number", ms.get("set_id", ""))).strip()
        if not raw_set_number:
            continue
        if not is_set_number(raw_set_number):
            # Minifigures kept in the Minifigures tab aren't priced as sets; the dashboard reads them from manual_sets.json.
            continue
        set_id = normalize_set_id(raw_set_number)
        entry_id = str(ms.get("entry_id", "")).strip()
        # Per-copy entries (with entry_id) are separate physical copies, so they
        # are processed even when the sheet already has the same set_id.
        if not entry_id and set_id in sheet_set_ids:
            print(f"  Skipping {set_id} — already present from Google Sheet.")
            continue

        name = str(ms.get("name", f"Set {raw_set_number}")).strip()
        theme = str(ms.get("theme", "")).strip()
        if set_id in sheet_meta:
            sheet_name, sheet_theme = sheet_meta[set_id]
            if name.lower().startswith("set ") and sheet_name and not sheet_name.lower().startswith("set "):
                name = sheet_name
            if not theme:
                theme = sheet_theme
        cost = parse_currency(ms.get("cost", 0))
        unit_cost = parse_currency(ms.get("unit_cost", ms.get("cost", 0)))
        qty_owned = int(ms.get("qty_owned", 1) or 1)
        if qty_owned < 1:
            qty_owned = 1
        notes = str(ms.get("notes", "")).strip()
        # A condition changed on the dashboard (set_meta.json) wins over the one
        # saved when the set was added.
        entry_key = f"{entry_id}_manual" if entry_id else f"{set_id}_manual"
        condition = str(
            (set_meta.get(entry_key) or {}).get("condition") or ms.get("condition") or "new"
        ).strip().lower()
        bl_condition = "U" if condition == "used" else BL_CONDITION

        print(f"  Processing manual {set_id} ({name}, {condition}, qty {qty_owned})...")

        bl_data = fetch_bl_price(set_id, bl_auth, bl_condition)
        time.sleep(SLEEP_BETWEEN_CALLS)

        unit_value = 0.0
        qty_sold = 0
        min_price = 0.0
        max_price = 0.0
        has_data = False
        be_data = None

        if bl_data and bl_data["avg_price"] > 0:
            unit_value = bl_data["avg_price"]
            qty_sold = bl_data["qty_sold"]
            min_price = bl_data["min_price"]
            max_price = bl_data["max_price"]
            has_data = True

        # Always try BrickEconomy to fill in name/theme for placeholder entries
        # and to use as a value fallback when BrickLink has nothing.
        needs_meta = (
            not name
            or name.lower().startswith("set ")
            or not theme
        )
        if needs_meta or not has_data:
            be_data = fetch_brickeconomy(set_id)
            time.sleep(SLEEP_BETWEEN_CALLS)
            if be_data:
                if needs_meta:
                    if be_data.get("name"):
                        name = be_data["name"]
                    if be_data.get("theme"):
                        theme = be_data["theme"]
                if not has_data and be_data.get("market_price", 0) > 0:
                    unit_value = be_data["market_price"]
                    has_data = True
                    print(f"    [BE] Using market price ${unit_value:.2f} from BrickEconomy")

        if not has_data:
            print(f"    [!] No BrickLink or BrickEconomy data for {set_id}, marking as No Data")

        # Apply quantity multiplier — line item represents qty_owned units
        current_value = unit_value * qty_owned
        # `cost` from JSON is already total cost (unit_cost * qty) when added
        # via the modal. If only unit_cost is present, compute total here.
        if cost <= 0 and unit_cost > 0:
            cost = round(unit_cost * qty_owned, 2)

        roi, profit = calc_profit_roi(cost, current_value)

        signal = sell_signal(roi, current_value) if has_data else "No Data"

        ad_copy = ""
        if has_data and current_value > 0:
            print(f"    [Gemini] Generating ad copy for {name}...")
            ad_copy = generate_ad_copy(name, set_id, current_value, cost, condition, notes)
            time.sleep(SLEEP_BETWEEN_CALLS)

        sets.append({
            "id": f"{entry_id}_manual" if entry_id else f"{set_id}_manual",
            "set_id": set_id,
            "set_number": raw_set_number,
            "name": name,
            "theme": theme,
            "cost": round(cost, 2),
            "unit_cost": round(unit_cost or (cost / qty_owned if qty_owned else cost), 2),
            "qty_owned": qty_owned,
            "current_value": round(current_value, 2),
            "profit": round(profit, 2),
            "roi": round(roi * 100, 2),
            "signal": signal,
            "qty_sold_6m": qty_sold,
            "bl_min_price": round(min_price, 2),
            "bl_max_price": round(max_price, 2),
            "selling_on": str(ms.get("selling_on", "")).strip(),
            "notes": notes,
            "condition": condition,
            "image_url": download_set_image(set_id),
            "ad_copy": ad_copy,
            "last_updated": datetime.now(timezone.utc).isoformat(),
            "isManual": True,
        })
        # Only block the set_id from re-processing if this is an old-format
        # record (no entry_id). New per-copy records each have their own
        # entry_id and must all be processed even when set_id repeats.
        if not entry_id:
            sheet_set_ids.add(set_id)

    # 8. Build summary stats
    previous_sets = (_load_json(OUTPUT_PATH, {}) or {}).get("sets", [])
    valid_sets = [s for s in sets if s["signal"] != "No Data"]
    total_cost = round(sum(s["cost"] for s in sets), 2)
    total_value = round(sum(s["current_value"] for s in sets if s["current_value"] > 0), 2)
    total_profit_potential = round(sum(s["profit"] for s in sets if s["profit"] > 0), 2)
    strong_sell_count = sum(1 for s in sets if s["signal"] == "Strong Sell")
    consider_count = sum(1 for s in sets if s["signal"] == "Consider")

    output = {
        "last_synced": datetime.now(timezone.utc).isoformat(),
        "currency": BL_CURRENCY,
        "summary": {
            "total_sets": len(sets),
            "total_cost": total_cost,
            "total_market_value": total_value,
            "total_profit_potential": total_profit_potential,
            "strong_sell_count": strong_sell_count,
            "consider_count": consider_count,
            "hold_count": sum(1 for s in sets if s["signal"] == "Hold"),
        },
        "sets": sets,
    }

    # 9. Write data.json
    os.makedirs(os.path.dirname(OUTPUT_PATH), exist_ok=True)
    with open(OUTPUT_PATH, "w", encoding="utf-8") as f:
        json.dump(output, f, indent=2, ensure_ascii=False)

    # 10. Price history: one point each time a set's market value changes
    history = update_price_history(
        _load_json(PRICE_HISTORY_PATH, {}), sets, datetime.now(timezone.utc).strftime("%Y-%m-%d")
    )
    with open(PRICE_HISTORY_PATH, "w", encoding="utf-8") as f:
        json.dump(history, f, separators=(",", ":"), sort_keys=True)

    # 11. Release years (for the age shown on each card); only sets not looked up before
    years = update_set_years(_load_json(SET_YEARS_PATH, {}), sets, lambda sid: fetch_bl_year(sid, bl_auth))
    with open(SET_YEARS_PATH, "w", encoding="utf-8") as f:
        json.dump(years, f, separators=(",", ":"), sort_keys=True)

    # 12. Daily digest, posted by the workflow when there's something worth telling (never committed)
    digest = build_digest(
        previous_sets, sets, _load_json("public/listing_overrides.json", {}), fetch_open_order_count(bl_auth)
    )
    if digest:
        with open(DIGEST_PATH, "w", encoding="utf-8") as f:
            f.write(digest)
    elif os.path.exists(DIGEST_PATH):
        os.remove(DIGEST_PATH)

    print(f"\nSync complete. {len(sets)} sets written to {OUTPUT_PATH}")
    print(f"  Strong Sell: {strong_sell_count}  |  Consider: {consider_count}  |  Portfolio value: CAD ${total_value:,.2f}")


if __name__ == "__main__":
    main()
