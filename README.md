# 🧱 Bricker Billy — LEGO Investment Dashboard

A dark-mode React dashboard that tracks your LEGO inventory, identifies high-ROI sell opportunities, organizes sets into New / Used / Minifigures / Sold tabs, and generates AI-powered Facebook Marketplace ads.

---

## Architecture

```
bricker-billy/
├── sync_lego.py              # Python data sync (runs via GitHub Actions)
├── .github/workflows/
│   └── sync.yml              # Daily cron + manual trigger
├── public/
│   └── data.json             # Auto-generated output (committed by bot)
├── src/
│   ├── App.jsx               # Main dashboard
│   ├── components/
│   │   ├── SetCard.jsx       # Per-set card with listing tracker
│   │   ├── AdModal.jsx       # AI ad copy modal
│   │   ├── SummaryBar.jsx    # Portfolio stats; Strong Sell / Consider / Hold are drop-downs listing those sets
│   │   ├── MinifigsPanel.jsx # Minifigures tab: figs missing a part, from Used Parts
│   │   ├── SoldSetsPanel.jsx # Sold tab
│   │   ├── Badges.jsx        # Signal + marketplace badges
│   │   └── ShippingLabelsModal.jsx # Address labels and local PDF cropping
│   ├── index.css
│   └── main.jsx
├── index.html
├── vite.config.js
├── tailwind.config.js
└── package.json
```

---

## 1. GitHub Secrets — Add These First

In your repo: **Settings → Secrets and variables → Actions → New repository secret**

| Secret Name | Value |
|---|---|
| `SPREADSHEET_ID` | The ID from your Google Sheet URL (the long string between `/d/` and `/edit`) |
| `GOOGLE_SERVICE_ACCOUNT_JSON` | Full JSON content of your Google service account key file |
| `BL_CONSUMER_KEY` | BrickLink API consumer key |
| `BL_CONSUMER_SECRET` | BrickLink API consumer secret |
| `BL_TOKEN` | BrickLink OAuth access token |
| `BL_TOKEN_SECRET` | BrickLink OAuth access token secret |
| `GEMINI_API_KEY` | API key from [Google AI Studio](https://aistudio.google.com/app/apikey) |

---

## 2. Google Service Account Setup

1. Go to [Google Cloud Console](https://console.cloud.google.com/)
2. Create a project → Enable **Google Sheets API**
3. Create a **Service Account** → Generate a JSON key → copy the entire JSON content as the `GOOGLE_SERVICE_ACCOUNT_JSON` secret
4. Share your Google Sheet with the service account's email address (view-only is fine)

---

## 3. BrickLink API Setup

1. Log in to BrickLink → **My BrickLink → API**
2. Create a new consumer (app) → note the Consumer Key and Secret
3. Generate a token key pair → note the Token and Token Secret
4. Set IP = your GitHub Actions IPs (or leave open for testing)

---

## 4. Local Development

```bash
# Install dependencies
npm install

# Start dev server (uses public/data.json as the data source)
npm run dev
```

The dev server runs at `http://localhost:5173` (see section 6 for the `.dev.vars` setup that makes sign-in work locally). The sample `public/data.json` is pre-populated with example sets so you can see the UI immediately.

---

## 5. Cross-Device Sync (GitHub Token)

Manual sets you add in the dashboard are written back to `public/manual_sets.json` in the repo via the GitHub API. This means they'll be visible on every device after the next deploy (usually takes 1–2 minutes).

**To enable write access, connect a GitHub Personal Access Token once:**

1. Click the **Connect** button (GitHub icon) in the top-right of the dashboard
2. A dialog will walk you through creating a token at [github.com/settings/tokens/new](https://github.com/settings/tokens/new?scopes=repo&description=Bricker+Billy)
3. Paste the token and click **Connect**. An admin (`ADMIN_EMAILS`) saves it on the server, after checking it can write to `GH_REPO` (set in `wrangler.toml`), so every browser and device you sign in on can save without pasting it again. Anyone else's token is kept in that browser's `localStorage` only.

> **Security note:** The token is never baked into the deployed JavaScript bundle and the server never sends it back to the browser. Browsers reach GitHub through `/api/github/...`, which only allows the repo's `public/*.json` files and the sync workflow, and only for signed-in users. A `GITHUB_TOKEN` Pages secret, if set, is used instead of the saved one.

You can disconnect at any time with the same button (turns green when connected). Without a token the dashboard still works fully — you just won't be able to write new manual sets back to the repo.

---

## 6. Hosting, Google Sign-In and Access Control

The dashboard is hosted on **Cloudflare Pages** at `https://bricker-billy.pages.dev` (project `bricker-billy`).
Cloudflare Pages Functions in `functions/` guard it:

- Only the sign-in page (`/login`) and the sign-in API (`/api/auth/*`) are reachable without a session.
  **Everything else answers a plain 404** — the app itself, `data.json`, the other JSON files, set images and
  the rest of `/api/*` — so a stranger just sees a nonexistent site. New files in `public/` are private by default.
  To sign in, open `https://bricker-billy.pages.dev/login` (bookmark it). If you've signed in before and your
  30-day session lapses, opening the site in a browser redirects you to `/login` automatically.
- **Sign in with Google**: the server verifies Google's ID token (signature, audience, expiry, verified email),
  then sets its own 30-day HttpOnly session cookie signed with `SESSION_SECRET`.
- **Allowlist**: only the addresses in `ALLOWED_EMAILS` (`wrangler.toml`) get in. An empty list admits nobody.
  To add someone, add their Gmail to that comma-separated list and redeploy.
- **Activity**: the **Activity** button (shown to `ADMIN_EMAILS`) lists each account's first/last seen, visits and
  sign-ins, plus the last 90 days of sign-in events, including Google accounts that tried and were turned away.
  Stored in the `DASHBOARD_KV` KV namespace.

**One-time setup** (already done for this project):

1. `npx wrangler kv namespace create DASHBOARD_KV`, then put the id in `wrangler.toml`.
2. `npx wrangler pages project create bricker-billy --production-branch main`
3. `npx wrangler pages secret put SESSION_SECRET --project-name bricker-billy` (random string, 32+ characters).
4. In Google Cloud (the OAuth Web client whose ID is `GOOGLE_CLIENT_ID` in `wrangler.toml`), add
   `https://bricker-billy.pages.dev` under **Authorized JavaScript origins** and
   `https://bricker-billy.pages.dev/api/auth/google` under **Authorized redirect URIs** (the sign-in page uses
   Google's redirect flow, so it works in browsers that block popups).
5. For automatic deploys, add the repo secrets `CLOUDFLARE_API_TOKEN` (a token with *Cloudflare Pages: Edit*)
   and `CLOUDFLARE_ACCOUNT_ID`. `deploy.yml` then builds and runs `wrangler pages deploy` on every push and after
   each daily sync. To deploy by hand: `npm run deploy`.
6. The in-app AI (photo identification and **Generate with AI** ads) calls `/api/gemini`, which uses the
   `GEMINI_API_KEY` Pages secret. `deploy.yml` copies it from the `GEMINI_API_KEY` Actions secret on every deploy,
   so the key never reaches the browser and there's only one key to rotate. The `BL_*` BrickLink secrets are
   copied the same way for live part prices (`/api/bl-price`).
7. Rebrickable (set parts lists) goes through `/api/rebrickable/*` with a key kept on the
   server in `DASHBOARD_KV` (`config:rebrickable_key`). A key an older version saved in the browser is moved there
   automatically the next time an admin opens the app; if there's none, the app asks once and saves it server-side.
   A `REBRICKABLE_API_KEY` Pages secret, if set, takes priority.

**Local development**: copy `.dev.vars.example` to `.dev.vars`, then `npm run dev` starts Vite plus
`wrangler pages dev` for the API. `DEV_USER_EMAIL` signs you in automatically, but only on localhost.
`npm test` runs the sign-in/gate/metrics tests.

> The repository itself is public, so `public/*.json` is readable on GitHub. That's accepted: only the owner has
> write access (no collaborators, no workflows run on pull requests, and no secret is baked into the bundle), so
> nobody else can change the code, the data or the deployed site. Make the repo private if that ever changes.

---

## 6b. Used Parts and Loose Parts

- **Used Parts** tracks parts missing from used sets (picked from a set's Rebrickable parts list, or imported from your
  BrickLink wanted list) and builds a BrickLink wanted-list XML. Stored in `public/used_parts.json`.
- **Loose Parts** holds individual pieces you want to sell. **Identify from photo** (1–4 photos) has Google Gemini find each
  piece and its outline (through `/api/gemini`, which uses the server's `GEMINI_API_KEY`), crops each one, and sends the crop
  to [Brickognize](https://brickognize.com), a free LEGO-only recognizer that returns BrickLink part/minifig numbers and colors
  with a match score. Each row shows your piece next to the catalog picture, plus other likely matches to tap; you confirm
  and choose New or Used. On a phone, **Take photo** opens the camera.
  Stock is kept on the server (`/api/loose-parts`, in `DASHBOARD_KV`), so every device sees the same list; each device
  also keeps a copy for offline use and merges its unsaved changes when it reconnects.
- **Minifigures in a photo**: a recognized figure lists its catalog parts (from BrickLink) and Gemini looks at your crop to mark
  each one **Looks present**, **Missing** or **Can't tell** (tap a status to correct it). **Add N missing to Wanted** files the
  missing parts under the figure's number in Used Parts (shown on the Minifigures tab), and **Add figure to Minifigures** keeps the
  figure itself in your inventory (and out of the loose-parts list). Minifigure entries in `manual_sets.json` are skipped by the
  daily price sync because their numbers (like `sh244`) aren't set numbers.
- **Price and remark per row**: each identified row has a **Price each** field prefilled with the suggested price (type your own;
  clear it to go back to automatic) and an optional one-line **Remark for buyers**, sent as the BrickLink lot's *description*
  (the private *remarks* field stays for bin tags). A lot with a remark is created as its own lot instead of topping up an
  existing one, since the remark describes that particular piece. Both can also be edited later on the Stock tab. Every lot gets its
  private remark filled in by itself the first time it shows up with the store check loaded (new lots, and the existing ones the
  first time a device sees them): where the part is kept (craft box, labelled drawer, or *Minifigures* for a whole figure; see 6d).
  A remark you empty afterwards stays empty (`loose_remarks_offered` in the browser remembers which lots were offered). **Fill my
  remarks on shown** (Stock tab) does the same for the lots shown on request, into the empty private remarks only. Neither
  overwrites a remark, and both skip lots that will top up a store lot (that lot keeps its own remark) and parts found by number
  in the cabinets (no tag).
- **Prices**: every row (while reviewing a photo and in Stock) gets its suggested price from `/api/bl-price`, which asks
  BrickLink for the 6-month average **sold** price per part/color/condition (CAD, North America), falling back to the
  current store-listing average when nothing sold. It uses the `BL_*` Pages secrets that `deploy.yml` copies from the
  Actions secrets, and caches each lookup in `DASHBOARD_KV` for a week. The suggested listing price is 90% of that
  (`LIST_PRICE_PCT` in `src/lib/pricing.js`); you can type your own price per lot.
- **Already in your store**: both the photo results and the Stock list show how many of each part (same color,
  split New/Used) your BrickLink store already has, from `/api/bl-inventory` (all lots including stockrooms, cached
  10 minutes; **Recheck store** refreshes it).
- **Loose parts for a used set**: when you add a used set and count down a part you are short on, the row also shows
  **In loose parts: N** (any condition, same part and color; green when you hold enough, amber when not, with the lot's
  private remark as a where-to-find hint). Nothing is deducted automatically.
- **Complete or part it out**: under the short-parts count, **Worth completing?** compares what the complete used set sells
  for (90% of its 6-month average sold, from `/api/bl-price` with type `S`, used) with what you'd have in it: the **Cost
  Paid Each** you entered plus the cost of buying back the missing pieces (minifigures and parts priced the same way, used
  condition). Pieces you hold as loose parts cost nothing. If the set wouldn't sell for at least 15% more than that
  (`MARGIN_PCT` in `src/lib/setDecision.js`), it says to stop and part the set out. Lines with no BrickLink price are
  flagged, because they understate the cost.
- **Many photos of loose parts**: **Identify from photo** has two modes. *Same pieces, different angles* (up to 4) counts a
  part once, at its highest count in any one photo. *Different pieces in each photo* (up to 20) adds the counts across
  photos. A photo that can't be read is skipped and reported; the rest still go through.
- **Add a set to BrickLink**: the **BL** button on each set (next to **Ad**) opens a review screen prefilled with the set
  number, condition, completeness, quantity (copies you own) and a price of 90% of the set's 6-month average, and shows
  whether your store already has it. **Add to BrickLink** creates the lot through `/api/bl-add-set` (admins only,
  BrickLink API `POST /inventories`), then links to the new lot and marks those copies as listed on BrickLink.
- **Add loose parts to BrickLink**: **Add to BrickLink** on the Stock tab shows what will happen to each lot (top up the
  store lot with the same part/color/condition, keeping its price, or create a new lot at the suggested price; lots with
  no price are skipped), then sends them one at a time through `/api/bl-add-lot` (admins only). Lots BrickLink accepts
  are removed from Loose Parts and link to their store lot; failures stay with the reason. **Download XML** remains as a
  backup (it always creates new lots).
- **Store upload**: **Download store XML** produces a BrickLink inventory upload file (Inventory → Upload). Lots without
  a price are left out.
- **Collections** (Loose Parts): every lot belongs to a collection, a named group such as "Star Wars lot" or "Garage tub" (lots
  with no name show as "Unsorted"). The chips under the tabs pick the one you're looking at (**All** shows everything, with a
  tag on each row); **New** makes a collection and **Rename** renames it (using an existing name joins the two). On the Identify
  tab the chips choose where new pieces go. Search, totals, **Clear list**, **Add to BrickLink** and **Download XML** all work on
  the open collection (All = everything). A lot's details have a **Collection** picker to move it. The same part in two
  collections stays two lots, and "In loose parts: N" on a set still counts every collection.
- **Loose Parts on a phone**: big tap targets for the tabs and buttons; the Stock tab is a card list (picture you can tap to enlarge,
  name, color, quantity; the arrow opens price and remarks) with a **search box** (part number, name, color or remark) that stays
  at the top. Photo results are one compact row per part, with **Expand all / Collapse all**. The trash cans and **Clear list** ask
  "Are you sure?" first. Color pick lists are A to Z. The **Voice** button listens for "next", "previous", "top" and "bottom" and
  scrolls the list (browser speech recognition, so Chrome; it asks for the microphone and only listens while switched on).
- **Inventory order** (`src/lib/blOrder.js`): the Loose Parts stock and a set's parts picker list parts the way BrickLink's inventory
  does: parts by color ("Not Applicable" first, then solid colors A to Z, then Trans-, Chrome, Pearl, Metallic and the other
  special colors), name A to Z within a color (numbers in order: Plate 1 x 6 before Plate 1 x 10), then minifigures, with spares
  last. Checked against 8 real BrickLink set inventories (4,693 neighbouring pairs, all in order); `tests/js/blOrder.test.js`.
- **Minifigure breakdown**: every list that shows a minifigure (set parts picker, a used set's missing parts, the order list,
  Loose Parts stock, photo review and the Add to BrickLink screen) has a chevron on the figure to show its individual parts,
  collapsed by default. The parts come from BrickLink's own catalog (`/api/bl-minifig-parts`, cached on the server for 30 days),
  so numbers and colors match your store. In the set parts picker the parts are selectable like any other row (picking a figure
  or its parts clears the other, so nothing is counted twice), and parts added that way are noted "from <figure>". On a used
  set's missing-parts list, expanding a figure lets you pick which parts you need and **Replace minifigure with N selected
  parts**. Everywhere else the breakdown is view-only.

## 6c. Estimator (in-store value check)

**Sets → Estimator** looks up what a set is worth without adding it to the inventory: type a set
number (e.g. `30637`) or tap **Scan barcode** (rear camera; native `BarcodeDetector` where available, otherwise `@zxing/library`
loaded on demand). `/api/set-estimate` returns the BrickLink **new, 6-month sold average** in CAD, the same basis as the
sync, and the app shows it next to the 90% list price (`listPrice` in `src/lib/pricing.js`). The set is tried as a BrickLink
set (`-1` added) and then as gear, like `sync_lego.py`; if nothing sold it shows the average of current listings, flagged as rough.

Box barcodes are GTINs, not set numbers, so a scan is matched to a set through UPCitemdb's free lookup (the set number is
read from the product title, then confirmed against BrickLink, and cached in KV). That free tier is small and its titles are
not always complete, so if a barcode doesn't match, the app asks for the number printed on the box.

---

## 6d. Orders and where things are

The **Orders** button (header) lists your unshipped BrickLink orders, Pending through Packed, from `/api/orders` (read-only,
cached two minutes; the buyer's email and address are never sent to the browser). Two views:

- **Picklist**: every item on the chosen orders, totalled across orders, grouped by place in the lego room in the order you walk
  it (desk, bins/cabinets, craft boxes, white wheelie shelf, sealed bookcases, used-set bins). Tap a row to tick it off; ticks are kept
  in that browser. Each row also shows what your BrickLink store holds now (orders already take stock out of the store, so this
  is what's left after the order). Packed orders are left out unless you tick *Include orders that are already packed*.
- **Orders**: one card per order with its items, each with its location.

Locations come from `src/lib/locations.js`, which is the one place the rules live. The BrickLink lot **remark** (your bin tag) always
wins: a craft-box name (Weapons, Headgear, Torsos...) or cabinet drawer (Animals, Misc. Slopes...) names the spot, and
`Set#NNNN (...)`, `NNNN - ...` or `From Set NNNN ...` means a bag in the lower desk drawers. With no tag, the item's type decides:
minifigs go to the upper desk drawers (collectible ones to drawer 1 of the white wheelie shelf), used sets to the small-sets tub (the
sets listed in `SMALL_TUB_SETS`) or else the black fabric bins, sealed sets to a
shelf column by sheet theme (see `BOOKCASES` in locations.js), `30xxx` polybags to wheelie-shelf drawers 3-5 by set number (up to 30691, 30692-30726, 30727+). Untagged parts are looked up
in `src/lib/drawers.js`: the nine big bins (3001-3004, 3020-3022, 3710, 3795; all colors mixed) and the labelled drawers of the
top-left parts cabinet, using the drawer's color sticker where it has one (e.g. 3005 Blues, 4073 Metallic; a "Misc." drawer takes
any color the part's other drawers don't). A minifig part with no tag and no drawer goes to the craft box for its kind, read from its
BrickLink name (`CRAFT_BY_NAME` in locations.js: Head, Headgear, Hair, Visor/Beard, Armor/Wing/Backpack..., Weapon, Utensil/Footgear,
Torso, Hips and Legs; there is one Torsos bin, so an old "Torsos 2" remark shows as Torsos too). Anything else shows "find by part number" until its cabinet is
mapped. Add the next cabinet as another table in that file. Nothing is written back to BrickLink except the private remark a new Loose
Parts lot is created with.

`/api/admin/bl-lots` (admins) exports every store lot with its remarks as JSON; it was used to check the tags against these rules.

The same locations appear elsewhere: under the "In your store" count in Loose Parts, the Wanted parts picker and photo ID; on each
set card; and in **Find** (header), where you type a part, minifigure or set number to see where it's kept and how many your
store holds, plus every drawer a part can go in when its color is unknown.

---

## 6e. Selling tools (admins)

- **Today strip** (top of the dashboard): orders to pack, Strong Sell sets not on BrickLink yet, loose-part lots waiting to list, and wanted parts. Each tile opens the screen where you do that job; zeros are dimmed.
- **Sets → List several sets**: a table of every set not yet on BrickLink, one row per set and condition with its quantity. Strong Sells with a price start ticked; edit any price, then **Add N to BrickLink**. Sets go in one after another through `/api/bl-add-set` (new sets Sealed, used Complete, 90% of the 6-month average), pausing for BrickLink's rate limit. Failures stay in the list with the reason, and the "listed on" markers are saved in one write when the batch ends or the screen closes. Loose parts keep their own **Add to BrickLink** screen.
- **Sets → Sales report**: BrickLink orders by month for the last 12 months (`/api/sales`: shipped, received and completed orders, money only; cached an hour), and what sold sets really returned by theme next to what the sets still in stock should return. BrickLink's API doesn't report its fees, so type your fee % to see a net figure (kept in that browser).
- **Parts → Store check**: your store lots listed longer than 90/180/365 days. **Check market prices** looks up the 6-month average for 30 lots at a time (cached a week); lots 10% or more away from 90% of the average get a **Set $X** button (`/api/bl-reprice`, logged in the transaction log with the old price). A second tab lists parts with no bin tag that the location rules can't place, so you can tag them in BrickLink.
- **Price trend**: `sync_lego.py` keeps `public/price_history.json` (one point each time a set's market value changes, last 120 points), which was backfilled from the daily `data.json` commits with `python scripts/backfill_price_history.py`. Each set card shows a small line and the change since about a month ago.
- **Release year**: the sync also fills `public/set_years.json` from BrickLink (60 new sets per run). Cards show "Released 2019 · 7 yrs old", amber from 3 years. BrickLink doesn't say whether a set is retired, so this is only a hint.
- **Orders → Weigh & postage**: expand an order, set your packaging weight, and the order's weight is worked out from BrickLink catalog weights (`/api/bl-weights`, cached 90 days) and sent to the postage calculator. Items with no catalog weight are listed and counted as 0, so weigh the envelope to be sure.
- **Messages menu**: BrickLink's API can read the messages on an *order* (`/api/order-messages`, admins only, read-only) but cannot read your site inbox (pre-order questions) or send anything. So: expand an order in **Orders** and tap **Messages** to read that buyer's messages, with an **Open order / reply** link to answer on BrickLink; **Reply to a buyer** drafts an answer to a question (set number, shipping quote, optional destination, with your stock, lot link and catalog weight filled in) to copy into BrickLink; and the menu links straight to your BrickLink inbox and received orders.
- **Links**: Find shows links to your store lot, the catalog page and (for sets) Rebrickable; order items link to their catalog page.
- **Daily digest**: after each sync, if a set just became Strong Sell, a market value moved 10% or more, or orders are waiting to be packed, the workflow comments on an issue called "Bricker Billy daily digest" (created on first use), so GitHub notifies you. Mute the issue to stop.

---

## 7. Business Rules

| Signal | Criteria |
|---|---|
| 🔥 **Strong Sell** | ROI ≥ 40% AND BrickLink value ≥ CAD $50 |
| 👀 **Consider** | ROI ≥ 20% |
| 💤 **Hold** | Everything else |
| ❓ **No Data** | Set not found on BrickLink |

- **Gemini AI ads** are only generated for Strong Sell candidates
- **Marketplace status** (Not Listed / BrickLink / Facebook / Both) is saved locally in `localStorage` so it persists between visits without needing a backend
- **Manual sets** added via the dashboard are persisted to `public/manual_sets.json` in the repo (requires GitHub token — see §5) so they appear on every device after the next deploy
- **Sold sets** are persisted to `public/sold_sets.json` in the repo (requires GitHub token on the device where you mark sold) so sold cards stay hidden and visible on the Sold tab across devices after the next deploy
- **Duplicate set entries** are kept separate (each copy of the same set treated independently)
- **Personal notes** that look like single names (e.g., "Ben") are stripped from `data.json` before it's committed
- **Shipping labels** can be printed from a pasted address (landscape, with logo and brick border) or rotated, adjusted, and printed directly from a shipping PDF (portrait); labels are sized for 100 × 150 mm (4 × 6) thermal stock, PDF processing stays in the browser, and only the first page is used

---

## 8. Running the Sync Manually

```bash
# Set environment variables first, then:
python sync_lego.py
```

Or trigger it via **Actions → Daily LEGO Sync → Run workflow** in GitHub.

Temporary Google Sheets HTTP 500, 502, 503, and 504 errors are retried up to
three times. Other errors and failures after the final attempt stop the sync.
If the logs report `API_KEY_INVALID` for Gemini, update the `GEMINI_API_KEY`
Actions secret with a valid Google AI Studio key. The model defaults to
`gemini-3.8-flash`; override it with the `GEMINI_MODEL` environment variable.
If Gemini rejects the model or key, ad copy is skipped for the rest of the run.
Manual sets with an `entry_id` are always synced, even when the same set is in
the Google Sheet.

Prices come from BrickLink: the sheet number is tried as a set, then as gear
(no `-1` suffix). Manual sets marked **Used** use the used price guide. If an item
has no recent sales, the average of current listings is used. When the sheet uses
an alternate number that BrickLink lists under a different item, add it to
`bl_item_overrides.json` (e.g. `"6346109-1": {"type": "SET", "no": "5006293-1"}`).
A $0 cost is treated as unknown: profit equals value and ROI is left at 0%.

---

## Google Sheet Column Mapping

Your sheet tab must be named **"New Sets - Revised"** with these columns:

| Column | Header | Usage |
|---|---|---|
| A | Theme | Set theme (Architecture, Star Wars, etc.) |
| B | Set Name | Full set name |
| C | Set Number | e.g., `21045` (script adds `-1` suffix) |
| D | Cost | Price you paid (CAD) |
| E | Current Value | Ignored — BrickLink live data is used |
| F | Selling On | Informational only (BL/FB) |
| G | Notes | Display notes (personal names are auto-stripped) |
