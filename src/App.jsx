import { useState, useEffect, useMemo, useCallback, useRef, lazy, Suspense } from "react";
import { RefreshCw, Search, SlidersHorizontal, LayoutGrid, List, Plus, Trash2, Github, Download, Printer, BarChart3, User, ScanBarcode, ClipboardList, Store } from "lucide-react";
import { SetCard } from "./components/SetCard.jsx";
import { AdModal } from "./components/AdModal.jsx";
import { AddToBrickLinkModal } from "./components/AddToBrickLinkModal.jsx";
import { BulkListSetsModal } from "./components/BulkListSetsModal.jsx";
import { SalesReportModal } from "./components/SalesReportModal.jsx";
import { StoreCheckModal } from "./components/StoreCheckModal.jsx";
import { MessageHelperModal } from "./components/MessageHelperModal.jsx";
import { MESSAGES_URL, ORDERS_URL } from "./lib/links.jsx";
import { onBrickLink } from "./lib/bulkSets.js";
import { historyKey } from "./lib/priceTrend.js";
import { SummaryBar } from "./components/SummaryBar.jsx";
import { TodayStrip } from "./components/TodayStrip.jsx";
import { HoverTrigger } from "./components/SetHoverCard.jsx";
import { ManualEntryModal } from "./components/ManualEntryModal.jsx";
import { GitHubTokenModal } from "./components/GitHubTokenModal.jsx";
import { SoldModal } from "./components/SoldModal.jsx";
import { SoldSetsPanel } from "./components/SoldSetsPanel.jsx";
import { MinifigsPanel } from "./components/MinifigsPanel.jsx";
import { UsedPartsModal } from "./components/UsedPartsModal.jsx";
import { UsageModal } from "./components/UsageModal.jsx";
import { LoosePartsModal } from "./components/LoosePartsModal.jsx";
import { HeaderMenu } from "./components/HeaderMenu.jsx";
import { EstimatorModal } from "./components/EstimatorModal.jsx";
import { OrdersModal } from "./components/OrdersModal.jsx";
import { FindModal } from "./components/FindModal.jsx";
import { PostageModal } from "./components/PostageModal.jsx";
import { StampInventoryModal } from "./components/StampInventoryModal.jsx";
import { useAuth } from "./lib/auth.jsx";
import { useLooseParts } from "./lib/useLooseParts.js";
import { addLots } from "./lib/looseParts.js";
import { useUsedParts } from "./lib/useUsedParts.js";
import { LIST_PRICE_PCT, listPrice } from "./lib/pricing.js";
import { persistUsedPartsRaw, countOutstanding, isSetNumber, setCatalogUrl, addFigureParts } from "./lib/usedParts.js";
import { SERVER_TOKEN, serverHasGithubToken, saveGithubTokenOnServer } from "./lib/githubProxy.js";

const ShippingLabelsModal = lazy(() =>
  import("./components/ShippingLabelsModal.jsx").then((module) => ({
    default: module.ShippingLabelsModal,
  }))
);
const SetLabelsModal = lazy(() =>
  import("./components/SetLabelsModal.jsx").then((module) => ({
    default: module.SetLabelsModal,
  }))
);

const GH_TOKEN_KEY = "gh_access_token";

const SIGNAL_ORDER = { "Strong Sell": 0, "Consider": 1, "Hold": 2, "No Data": 3 };

const SORT_OPTIONS = [
  { value: "signal", label: "Sell Signal" },
  { value: "roi_desc", label: "ROI (High → Low)" },
  { value: "profit_desc", label: "Profit $$ (High → Low)" },
  { value: "value_desc", label: "Market Value (High → Low)" },
  { value: "name_asc", label: "Name (A → Z)" },
];

const FILTER_OPTIONS = [
  { value: "all", label: "All Sets" },
  { value: "Strong Sell", label: "🔥 Strong Sell" },
  { value: "Consider", label: "👀 Consider" },
  { value: "Hold", label: "💤 Hold" },
  { value: "No Data", label: "❓ No Data" },
];

// ── GitHub persistence helpers ────────────────────────────────────────────────
const GH_OWNER = import.meta.env.VITE_REPO_OWNER;
const GH_REPO  = import.meta.env.VITE_REPO_NAME;
const MANUAL_SETS_FILE = "public/manual_sets.json";
const SOLD_SETS_FILE = "public/sold_sets.json";
const DELETED_IDS_FILE = "public/deleted_ids.json";
const LISTING_OVERRIDES_FILE = "public/listing_overrides.json";
const SET_META_FILE = "public/set_meta.json";

async function fetchManualSetsFile(token) {
  if (!token || !GH_OWNER || !GH_REPO) return null;
  try {
    const resp = await fetch(
      `https://api.github.com/repos/${GH_OWNER}/${GH_REPO}/contents/${MANUAL_SETS_FILE}`,
      { cache: "no-store", headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github.v3+json" } }
    );
    if (resp.status === 401) return { unauthorized: true };
    if (resp.status === 404) return { sha: null, sets: [] };
    if (!resp.ok) return { sha: null, sets: [] };
    const file = await resp.json();
    const sets = JSON.parse(atob(file.content.replace(/\n/g, "")));
    return { sha: file.sha, sets };
  } catch {
    return null;
  }
}

async function fetchSoldSetsFile(token) {
  if (!token || !GH_OWNER || !GH_REPO) return null;
  try {
    const resp = await fetch(
      `https://api.github.com/repos/${GH_OWNER}/${GH_REPO}/contents/${SOLD_SETS_FILE}`,
      { cache: "no-store", headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github.v3+json" } }
    );
    if (resp.status === 401) return { unauthorized: true };
    if (resp.status === 404) return { sha: null, sets: [] };
    if (!resp.ok) return { sha: null, sets: [] };
    const file = await resp.json();
    const sets = JSON.parse(atob(file.content.replace(/\n/g, "")));
    return { sha: file.sha, sets };
  } catch {
    return null;
  }
}

function toBase64(str) {
  return btoa(new TextEncoder().encode(str).reduce((data, byte) => data + String.fromCharCode(byte), ""));
}

function normalizeManualEntry(manual) {
  const setId = manual.set_id || manual.set_number || "";
  const entryId = manual.entry_id ? String(manual.entry_id) : "";
  return {
    id: entryId ? `${entryId}_manual` : `${setId}_manual`,
    set_id: setId,
    set_number: manual.set_number || setId,
    name: manual.name || `Set ${manual.set_number || setId}`,
    theme: manual.theme || "",
    cost: Number(manual.cost || 0),
    unit_cost: Number(manual.unit_cost ?? manual.cost ?? 0),
    qty_owned: Number(manual.qty_owned || 1),
    current_value: 0,
    profit: 0,
    roi: 0,
    signal: "No Data",
    qty_sold_6m: 0,
    bl_min_price: 0,
    bl_max_price: 0,
    selling_on: manual.selling_on || "",
    notes: manual.notes || "",
    condition: manual.condition || "new",
    image_url: isSetNumber(String(setId).split("-")[0])
      ? `images/${String(setId).split("-")[0]}.png`
      : `https://img.bricklink.com/ItemImage/MN/0/${encodeURIComponent(setId)}.png`,
    ad_copy: "",
    last_updated: new Date().toISOString(),
    isManual: true,
  };
}

function toCsvCell(value) {
  if (value === null || value === undefined) return "";
  const str = String(value);
  if (str.includes(",") || str.includes("\"") || str.includes("\n")) {
    return `"${str.replace(/\"/g, '""')}"`;
  }
  return str;
}

async function persistManualSetToGitHubRaw(entry, token) {
  if (!token || !GH_OWNER || !GH_REPO) {
    return { pushed: false, error: "No GitHub token configured." };
  }
  const fileData = await fetchManualSetsFile(token);
  if (!fileData) {
    return { pushed: false, error: "Could not read manual_sets.json from GitHub." };
  }
  if (fileData.unauthorized) {
    return { pushed: false, unauthorized: true, error: "GitHub token expired or invalid. Please reconnect." };
  }
  const { sha, sets } = fileData;
  // Deduplicate by entry_id (unique per copy). Fall back to set_id for
  // old records that predate the entry_id field.
  const alreadyPresent = sets.some((s) =>
    s.entry_id ? s.entry_id === entry.id : s.set_id === entry.set_id
  );
  if (alreadyPresent) return { pushed: true, alreadyPresent: true };
  const record = {
    entry_id: entry.id,
    set_id: entry.set_id,
    set_number: entry.set_number,
    name: entry.name,
    theme: entry.theme,
    cost: entry.cost,
    unit_cost: entry.unit_cost ?? entry.cost,
    qty_owned: entry.qty_owned || 1,
    notes: entry.notes,
    condition: entry.condition || "new",
    selling_on: entry.selling_on || "",
  };
  sets.push(record);
  const content = toBase64(JSON.stringify(sets, null, 2) + "\n");
  try {
    const resp = await fetch(
      `https://api.github.com/repos/${GH_OWNER}/${GH_REPO}/contents/${MANUAL_SETS_FILE}`,
      {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/vnd.github.v3+json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          message: `chore: add manual set ${entry.set_id}`,
          content,
          ...(sha ? { sha } : {}),
        }),
      }
    );
    if (!resp.ok) {
      const body = await resp.text().catch(() => "");
      console.warn("[GitHub] Push failed", resp.status, body);
      if (resp.status === 401) {
        return { pushed: false, unauthorized: true, error: "GitHub token expired or invalid. Please reconnect." };
      }
      return { pushed: false, error: `GitHub responded ${resp.status}` };
    }
    return { pushed: true };
  } catch (e) {
    console.warn("[GitHub] Failed to persist manual set:", e);
    return { pushed: false, error: e.message || String(e) };
  }
}

async function persistManualSetsToGitHubRaw(entries, token) {
  if (!entries || entries.length === 0) return { pushed: true };
  if (!token || !GH_OWNER || !GH_REPO) {
    return { pushed: false, error: "No GitHub token configured." };
  }
  const fileData = await fetchManualSetsFile(token);
  if (!fileData) {
    return { pushed: false, error: "Could not read manual_sets.json from GitHub." };
  }
  if (fileData.unauthorized) {
    return { pushed: false, unauthorized: true, error: "GitHub token expired or invalid. Please reconnect." };
  }
  const { sha, sets } = fileData;
  let added = 0;
  for (const entry of entries) {
    // Dedupe only by entry_id (each copy has its own unique id). Multiple
    // copies of the same set_id are intentionally allowed.
    const alreadyPresent = sets.some((s) => s.entry_id && s.entry_id === entry.id);
    if (alreadyPresent) continue;
    sets.push({
      entry_id: entry.id,
      set_id: entry.set_id,
      set_number: entry.set_number,
      name: entry.name,
      theme: entry.theme,
      cost: entry.cost,
      unit_cost: entry.unit_cost ?? entry.cost,
      qty_owned: entry.qty_owned || 1,
      notes: entry.notes,
      condition: entry.condition || "new",
      selling_on: entry.selling_on || "",
    });
    added++;
  }
  if (added === 0) return { pushed: true, alreadyPresent: true };
  const content = toBase64(JSON.stringify(sets, null, 2) + "\n");
  const firstId = entries[0].set_id;
  const message =
    entries.length > 1
      ? `chore: add ${added} manual sets (${firstId}${added > 1 ? " +" + (added - 1) : ""})`
      : `chore: add manual set ${firstId}`;
  try {
    const resp = await fetch(
      `https://api.github.com/repos/${GH_OWNER}/${GH_REPO}/contents/${MANUAL_SETS_FILE}`,
      {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/vnd.github.v3+json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          message,
          content,
          ...(sha ? { sha } : {}),
        }),
      }
    );
    if (!resp.ok) {
      const body = await resp.text().catch(() => "");
      console.warn("[GitHub] Batch push failed", resp.status, body);
      if (resp.status === 401) {
        return { pushed: false, unauthorized: true, error: "GitHub token expired or invalid. Please reconnect." };
      }
      return { pushed: false, error: `GitHub responded ${resp.status}` };
    }
    return { pushed: true };
  } catch (e) {
    console.warn("[GitHub] Failed to persist manual sets:", e);
    return { pushed: false, error: e.message || String(e) };
  }
}

async function removeManualSetFromGitHubRaw(entry, token) {
  if (!token || !GH_OWNER || !GH_REPO) return;
  const fileData = await fetchManualSetsFile(token);
  if (!fileData) return;
  const { sha, sets } = fileData;
  // Match by entry_id when present; fall back to set_id for old-format records.
  const updated = sets.filter((s) =>
    s.entry_id ? s.entry_id !== entry.id : s.set_id !== entry.set_id
  );
  if (updated.length === sets.length) return; // nothing to remove
  const content = toBase64(JSON.stringify(updated, null, 2) + "\n");
  try {
    await fetch(
      `https://api.github.com/repos/${GH_OWNER}/${GH_REPO}/contents/${MANUAL_SETS_FILE}`,
      {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/vnd.github.v3+json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          message: `chore: remove manual set ${entry.set_id}`,
          content,
          ...(sha ? { sha } : {}),
        }),
      }
    );
  } catch (e) {
    console.warn("[GitHub] Failed to remove manual set:", e);
  }
}

async function persistSoldSetToGitHubRaw(record, token) {
  if (!token || !GH_OWNER || !GH_REPO) {
    return { pushed: false, error: "No GitHub token configured." };
  }
  const fileData = await fetchSoldSetsFile(token);
  if (!fileData) {
    return { pushed: false, error: "Could not read sold_sets.json from GitHub." };
  }
  if (fileData.unauthorized) {
    return { pushed: false, unauthorized: true, error: "GitHub token expired or invalid. Please reconnect." };
  }
  const { sha, sets } = fileData;
  const alreadyPresent = sets.some((s) => (s.sale_id || `${s.id}::${s.sold_date}`) === (record.sale_id || `${record.id}::${record.sold_date}`));
  if (alreadyPresent) return { pushed: true, alreadyPresent: true };

  sets.push(record);
  const content = toBase64(JSON.stringify(sets, null, 2) + "\n");

  try {
    const resp = await fetch(
      `https://api.github.com/repos/${GH_OWNER}/${GH_REPO}/contents/${SOLD_SETS_FILE}`,
      {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/vnd.github.v3+json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          message: `chore: add sold set ${record.set_id}`,
          content,
          ...(sha ? { sha } : {}),
        }),
      }
    );
    if (!resp.ok) {
      const body = await resp.text().catch(() => "");
      console.warn("[GitHub] Sold-set push failed", resp.status, body);
      if (resp.status === 401) {
        return { pushed: false, unauthorized: true, error: "GitHub token expired or invalid. Please reconnect." };
      }
      return { pushed: false, error: `GitHub responded ${resp.status}` };
    }
    return { pushed: true };
  } catch (e) {
    console.warn("[GitHub] Failed to persist sold set:", e);
    return { pushed: false, error: e.message || String(e) };
  }
}

async function persistSoldSetsToGitHubRaw(records, token) {
  if (!records || records.length === 0) return { pushed: true };
  if (!token || !GH_OWNER || !GH_REPO) {
    return { pushed: false, error: "No GitHub token configured." };
  }
  const fileData = await fetchSoldSetsFile(token);
  if (!fileData) {
    return { pushed: false, error: "Could not read sold_sets.json from GitHub." };
  }
  if (fileData.unauthorized) {
    return { pushed: false, unauthorized: true, error: "GitHub token expired or invalid. Please reconnect." };
  }

  const { sha, sets } = fileData;
  const existing = new Set(sets.map((s) => s.sale_id || `${s.id}::${s.sold_date}`));
  let added = 0;
  for (const record of records) {
    const key = record.sale_id || `${record.id}::${record.sold_date}`;
    if (existing.has(key)) continue;
    sets.push({ ...record, sale_id: key });
    existing.add(key);
    added++;
  }

  if (added === 0) return { pushed: true, alreadyPresent: true };

  const content = toBase64(JSON.stringify(sets, null, 2) + "\n");
  const firstId = records[0]?.set_id || "set";
  const message =
    added > 1
      ? `chore: backfill ${added} sold sets (${firstId}${added > 1 ? " +" + (added - 1) : ""})`
      : `chore: add sold set ${firstId}`;

  try {
    const resp = await fetch(
      `https://api.github.com/repos/${GH_OWNER}/${GH_REPO}/contents/${SOLD_SETS_FILE}`,
      {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/vnd.github.v3+json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          message,
          content,
          ...(sha ? { sha } : {}),
        }),
      }
    );
    if (!resp.ok) {
      const body = await resp.text().catch(() => "");
      console.warn("[GitHub] Sold-set batch push failed", resp.status, body);
      if (resp.status === 401) {
        return { pushed: false, unauthorized: true, error: "GitHub token expired or invalid. Please reconnect." };
      }
      return { pushed: false, error: `GitHub responded ${resp.status}` };
    }
    return { pushed: true };
  } catch (e) {
    console.warn("[GitHub] Failed to persist sold sets:", e);
    return { pushed: false, error: e.message || String(e) };
  }
}

async function removeSoldSetFromGitHubRaw(record, token) {
  if (!token || !GH_OWNER || !GH_REPO) return;
  const fileData = await fetchSoldSetsFile(token);
  if (!fileData || fileData.unauthorized) return;
  const { sha, sets } = fileData;
  const targetKey = record.sale_id || `${record.id}::${record.sold_date}`;
  const updated = sets.filter((s) => (s.sale_id || `${s.id}::${s.sold_date}`) !== targetKey);
  if (updated.length === sets.length) return;

  const content = toBase64(JSON.stringify(updated, null, 2) + "\n");
  try {
    await fetch(
      `https://api.github.com/repos/${GH_OWNER}/${GH_REPO}/contents/${SOLD_SETS_FILE}`,
      {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/vnd.github.v3+json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          message: `chore: remove sold set ${record.set_id}`,
          content,
          ...(sha ? { sha } : {}),
        }),
      }
    );
  } catch (e) {
    console.warn("[GitHub] Failed to remove sold set:", e);
  }
}

async function fetchDeletedIdsFile(token) {
  if (!token || !GH_OWNER || !GH_REPO) return null;
  try {
    const resp = await fetch(
      `https://api.github.com/repos/${GH_OWNER}/${GH_REPO}/contents/${DELETED_IDS_FILE}`,
      { cache: "no-store", headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github.v3+json" } }
    );
    if (resp.status === 401) return { unauthorized: true };
    if (resp.status === 404) return { sha: null, deletedIds: [] };
    if (!resp.ok) return { sha: null, deletedIds: [] };
    const file = await resp.json();
    const deletedIds = JSON.parse(atob(file.content.replace(/\n/g, "")));
    return { sha: file.sha, deletedIds };
  } catch {
    return null;
  }
}

async function persistDeletedIdsToGitHubRaw(deletedIds, token) {
  if (!token || !GH_OWNER || !GH_REPO) return { pushed: false, error: "No GitHub token configured." };
  const fileData = await fetchDeletedIdsFile(token);
  if (!fileData) return { pushed: false, error: "Could not read deleted_ids.json from GitHub." };
  if (fileData.unauthorized) return { pushed: false, unauthorized: true, error: "GitHub token expired or invalid. Please reconnect." };

  const content = toBase64(JSON.stringify(deletedIds, null, 2) + "\n");
  try {
    const resp = await fetch(
      `https://api.github.com/repos/${GH_OWNER}/${GH_REPO}/contents/${DELETED_IDS_FILE}`,
      {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/vnd.github.v3+json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          message: `chore: update deleted set IDs`,
          content,
          ...(fileData.sha ? { sha: fileData.sha } : {}),
        }),
      }
    );
    if (!resp.ok) {
      const body = await resp.text().catch(() => "");
      console.warn("[GitHub] deleted_ids push failed", resp.status, body);
      if (resp.status === 401) return { pushed: false, unauthorized: true, error: "GitHub token expired or invalid. Please reconnect." };
      return { pushed: false, error: `GitHub responded ${resp.status}` };
    }
    return { pushed: true };
  } catch (e) {
    console.warn("[GitHub] Failed to persist deleted_ids:", e);
    return { pushed: false, error: e.message || String(e) };
  }
}

async function fetchListingOverridesFile(token) {
  if (!token || !GH_OWNER || !GH_REPO) return null;
  try {
    const resp = await fetch(
      `https://api.github.com/repos/${GH_OWNER}/${GH_REPO}/contents/${LISTING_OVERRIDES_FILE}`,
      { cache: "no-store", headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github.v3+json" } }
    );
    if (resp.status === 401) return { unauthorized: true };
    if (resp.status === 404) return { sha: null, overrides: {} };
    if (!resp.ok) return { sha: null, overrides: {} };
    const file = await resp.json();
    const overrides = JSON.parse(atob(file.content.replace(/\n/g, "")));
    return { sha: file.sha, overrides };
  } catch {
    return null;
  }
}

async function persistListingOverridesToGitHubRaw(overrides, token) {
  if (!token || !GH_OWNER || !GH_REPO) return { pushed: false, error: "No GitHub token configured." };
  const fileData = await fetchListingOverridesFile(token);
  if (!fileData) return { pushed: false, error: "Could not read listing_overrides.json from GitHub." };
  if (fileData.unauthorized) return { pushed: false, unauthorized: true, error: "GitHub token expired or invalid. Please reconnect." };

  const content = toBase64(JSON.stringify(overrides, null, 2) + "\n");
  try {
    const resp = await fetch(
      `https://api.github.com/repos/${GH_OWNER}/${GH_REPO}/contents/${LISTING_OVERRIDES_FILE}`,
      {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/vnd.github.v3+json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          message: `chore: update listing overrides`,
          content,
          ...(fileData.sha ? { sha: fileData.sha } : {}),
        }),
      }
    );
    if (!resp.ok) {
      const body = await resp.text().catch(() => "");
      console.warn("[GitHub] listing_overrides push failed", resp.status, body);
      if (resp.status === 401) return { pushed: false, unauthorized: true, error: "GitHub token expired or invalid. Please reconnect." };
      return { pushed: false, error: `GitHub responded ${resp.status}` };
    }
    return { pushed: true };
  } catch (e) {
    console.warn("[GitHub] Failed to persist listing_overrides:", e);
    return { pushed: false, error: e.message || String(e) };
  }
}

async function fetchSetMetaFile(token) {
  if (!token || !GH_OWNER || !GH_REPO) return null;
  try {
    const resp = await fetch(
      `https://api.github.com/repos/${GH_OWNER}/${GH_REPO}/contents/${SET_META_FILE}`,
      { cache: "no-store", headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github.v3+json" } }
    );
    if (resp.status === 401) return { unauthorized: true };
    if (resp.status === 404) return { sha: null, meta: {} };
    if (!resp.ok) return { sha: null, meta: {} };
    const file = await resp.json();
    const meta = JSON.parse(atob(file.content.replace(/\n/g, "")));
    return { sha: file.sha, meta };
  } catch {
    return null;
  }
}

async function persistSetMetaToGitHubRaw(meta, token) {
  if (!token || !GH_OWNER || !GH_REPO) return { pushed: false, error: "No GitHub token configured." };
  const fileData = await fetchSetMetaFile(token);
  if (!fileData) return { pushed: false, error: "Could not read set_meta.json from GitHub." };
  if (fileData.unauthorized) return { pushed: false, unauthorized: true, error: "GitHub token expired or invalid. Please reconnect." };

  const content = toBase64(JSON.stringify(meta, null, 2) + "\n");
  try {
    const resp = await fetch(
      `https://api.github.com/repos/${GH_OWNER}/${GH_REPO}/contents/${SET_META_FILE}`,
      {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/vnd.github.v3+json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          message: `chore: update set notes/condition`,
          content,
          ...(fileData.sha ? { sha: fileData.sha } : {}),
        }),
      }
    );
    if (!resp.ok) {
      const body = await resp.text().catch(() => "");
      console.warn("[GitHub] set_meta push failed", resp.status, body);
      if (resp.status === 401) return { pushed: false, unauthorized: true, error: "GitHub token expired or invalid. Please reconnect." };
      return { pushed: false, error: `GitHub responded ${resp.status}` };
    }
    return { pushed: true };
  } catch (e) {
    console.warn("[GitHub] Failed to persist set_meta:", e);
    return { pushed: false, error: e.message || String(e) };
  }
}

// GitHub rejects concurrent commits to the same branch with 409, so run writes one at a time
// and retry 409s (each attempt re-reads the file sha).
let ghWriteQueue = Promise.resolve();
const queuedGhWrite = (fn) => (...args) => {
  const run = ghWriteQueue.then(async () => {
    let result;
    for (let attempt = 0; attempt < 3; attempt++) {
      result = await fn(...args);
      if (result?.pushed || result?.error !== "GitHub responded 409") break;
      await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
    }
    return result;
  });
  ghWriteQueue = run.catch(() => {});
  return run;
};

const persistManualSetToGitHub = queuedGhWrite(persistManualSetToGitHubRaw);
const persistManualSetsToGitHub = queuedGhWrite(persistManualSetsToGitHubRaw);
const removeManualSetFromGitHub = queuedGhWrite(removeManualSetFromGitHubRaw);
const persistSoldSetToGitHub = queuedGhWrite(persistSoldSetToGitHubRaw);
const persistSoldSetsToGitHub = queuedGhWrite(persistSoldSetsToGitHubRaw);
const removeSoldSetFromGitHub = queuedGhWrite(removeSoldSetFromGitHubRaw);
const persistDeletedIdsToGitHub = queuedGhWrite(persistDeletedIdsToGitHubRaw);
const persistListingOverridesToGitHub = queuedGhWrite(persistListingOverridesToGitHubRaw);
const persistSetMetaToGitHub = queuedGhWrite(persistSetMetaToGitHubRaw);
const persistUsedPartsToGitHub = queuedGhWrite(persistUsedPartsRaw);

// ── Manual workflow trigger ───────────────────────────────────────────────────
const SYNC_WORKFLOW_FILE = "sync.yml";

// Dispatches the Daily LEGO Sync workflow and polls until it finishes.
// Returns { ok: true } on success, or { ok: false, error } / { unauthorized: true }.
// onStatus is called with short human-readable status strings for UI feedback.
async function triggerRemoteSync(token, onStatus = () => {}) {
  if (!token || !GH_OWNER || !GH_REPO) {
    return { ok: false, error: "No GitHub token configured." };
  }
  const api = `https://api.github.com/repos/${GH_OWNER}/${GH_REPO}`;
  const headers = {
    Authorization: `Bearer ${token}`,
    Accept: "application/vnd.github.v3+json",
    "Content-Type": "application/json",
  };

  // Record the time we kicked the dispatch so we can identify the new run.
  const dispatchedAt = Date.now();

  onStatus("Triggering sync…");
  try {
    const dispatch = await fetch(
      `${api}/actions/workflows/${SYNC_WORKFLOW_FILE}/dispatches`,
      {
        method: "POST",
        headers,
        body: JSON.stringify({ ref: "main" }),
      }
    );
    if (dispatch.status === 401) return { unauthorized: true, ok: false, error: "GitHub token expired or invalid." };
    if (dispatch.status === 404) {
      return { ok: false, error: "Sync workflow not found. Token may be missing 'workflow' scope." };
    }
    if (!dispatch.ok) {
      const body = await dispatch.text().catch(() => "");
      console.warn("[GitHub] workflow dispatch failed", dispatch.status, body);
      return { ok: false, error: `GitHub responded ${dispatch.status}` };
    }
  } catch (e) {
    return { ok: false, error: e.message || String(e) };
  }

  // Poll for the run we just created. GitHub takes a few seconds to register it.
  const runsUrl = `${api}/actions/workflows/${SYNC_WORKFLOW_FILE}/runs?event=workflow_dispatch&per_page=5`;
  const start = Date.now();
  const MAX_WAIT_MS = 20 * 60 * 1000; // sync can take 10\u201315 min when BrickLink is slow
  const POLL_MS = 5000;
  let runId = null;

  while (Date.now() - start < MAX_WAIT_MS) {
    await new Promise((r) => setTimeout(r, POLL_MS));
    try {
      const resp = await fetch(runsUrl, { headers });
      if (resp.status === 401) return { unauthorized: true, ok: false, error: "GitHub token expired or invalid." };
      if (!resp.ok) continue;
      const json = await resp.json();
      const runs = json.workflow_runs || [];

      if (!runId) {
        // Find the first run created at-or-after our dispatch timestamp.
        const candidate = runs.find((r) => {
          const created = Date.parse(r.created_at);
          return Number.isFinite(created) && created >= dispatchedAt - 5000;
        });
        if (candidate) {
          runId = candidate.id;
          onStatus("Sync running…");
        } else {
          onStatus("Waiting for run to start…");
          continue;
        }
      }

      const current = runs.find((r) => r.id === runId);
      if (!current) continue;
      if (current.status === "completed") {
        if (current.conclusion === "success") return { ok: true };
        return { ok: false, error: `Sync ${current.conclusion || "failed"}.` };
      }
      onStatus(`Sync ${current.status}…`);
    } catch (e) {
      console.warn("[GitHub] poll failed", e);
    }
  }
  return { ok: false, error: "Sync did not complete in time.", stillRunning: true };
}
// ─────────────────────────────────────────────────────────────────────────────

// Debounced inline notes input used in the list-view table row.
function NotesCell({ set, onMetaChange }) {
  const [value, setValue] = useState(set.notes || "");
  const timeoutRef = useRef(null);

  useEffect(() => {
    setValue(set.notes || "");
  }, [set.notes]);

  const handleChange = (e) => {
    const val = e.target.value;
    setValue(val);
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    timeoutRef.current = setTimeout(() => onMetaChange(set.id, { notes: val }), 800);
  };

  return (
    <input
      type="text"
      value={value}
      onChange={handleChange}
      placeholder="Add notes…"
      className="w-full min-w-[140px] bg-lego-accent/50 border border-white/10 text-white text-xs rounded-lg px-2 py-1 focus:outline-none focus:ring-1 focus:ring-lego-blue placeholder-slate-600"
    />
  );
}

export default function App() {
  const { user, signOut } = useAuth();
  const [showUsage, setShowUsage] = useState(false);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [syncStatus, setSyncStatus] = useState(""); // human-readable progress while syncing
  const [error, setError] = useState(null);

  // GitHub token — kept on the server when it has one (the browser then holds only the SERVER_TOKEN marker, which
  // githubProxy.js routes through /api/github); otherwise a token pasted into this browser, never baked into the bundle
  const [ghToken, setGhToken] = useState(() => localStorage.getItem(GH_TOKEN_KEY) || "");
  const [showTokenModal, setShowTokenModal] = useState(false);
  const serverTokenRejected = useRef(false);
  const lastGhToken = useRef(ghToken);

  useEffect(() => {
    // Losing the server marker means GitHub refused the server's token (or you disconnected): don't re-adopt it this visit
    if (lastGhToken.current === SERVER_TOKEN && !ghToken) serverTokenRejected.current = true;
    lastGhToken.current = ghToken;
    if (ghToken || serverTokenRejected.current) return undefined;
    let cancelled = false;
    serverHasGithubToken().then((has) => {
      if (!has || cancelled || localStorage.getItem(GH_TOKEN_KEY)) return;
      localStorage.setItem(GH_TOKEN_KEY, SERVER_TOKEN);
      setGhToken(SERVER_TOKEN);
    });
    return () => {
      cancelled = true;
    };
  }, [ghToken]);

  const handleGhConnect = async (token) => {
    // Save it on the server so every browser and device can save sets; if that isn't possible (not an admin, offline),
    // keep it in this browser as before.
    const onServer = (await saveGithubTokenOnServer(token)).ok;
    const saved = onServer ? SERVER_TOKEN : token;
    serverTokenRejected.current = false;
    localStorage.setItem(GH_TOKEN_KEY, saved);
    setGhToken(saved);
    setShowTokenModal(false);
  };

  const handleGhDisconnect = () => {
    localStorage.removeItem(GH_TOKEN_KEY);
    setGhToken("");
  };

  const handleTokenExpired = useCallback(() => {
    localStorage.removeItem(GH_TOKEN_KEY);
    setGhToken("");
    setShowTokenModal(true);
  }, []);

  const usedParts = useUsedParts({ token: ghToken, persist: persistUsedPartsToGitHub, onUnauthorized: handleTokenExpired });
  const [showUsedParts, setShowUsedParts] = useState(false);
  const looseParts = useLooseParts();
  const [showLooseParts, setShowLooseParts] = useState(false);

  // Sync button: if a GH token is connected, trigger the workflow run remotely
  // and wait for it to complete; otherwise just refetch the published data.json.
  const handleSyncClick = async () => {
    if (syncing) return;
    if (!ghToken) {
      // No token \u2014 fall back to a plain refetch of data.json.
      fetchData(true);
      return;
    }
    setSyncing(true);
    setSyncStatus("Triggering sync\u2026");
    try {
      const result = await triggerRemoteSync(ghToken, (msg) => setSyncStatus(msg));
      if (result?.unauthorized) {
        localStorage.removeItem(GH_TOKEN_KEY);
        setGhToken("");
        setShowTokenModal(true);
        setSyncStatus("GitHub token expired \u2014 please reconnect.");
        return;
      }
      if (!result?.ok) {
        if (result?.stillRunning) {
          // The workflow is still running on GitHub \u2014 don't surface as an error.
          setError(null);
          setSyncStatus("Sync still running on GitHub. Click Sync again later to refresh.");
          // Clear the status after a moment so it doesn't stick around forever.
          setTimeout(() => setSyncStatus(""), 8000);
        } else {
          // Don't replace the whole dashboard with the error screen; data.json is still valid.
          setSyncStatus(`${result?.error || "Sync failed."} Click Sync to retry.`);
          setTimeout(() => setSyncStatus(""), 10000);
        }
        return;
      }
      // Sync finished \u2014 give Pages a moment to redeploy data.json, then refetch.
      setSyncStatus("Fetching updated data\u2026");
      // Pages deploy of data.json typically takes ~30\u201360s after the sync commit.
      // Poll data.json's last_synced timestamp until it changes, up to ~90s.
      const previousLastSynced = data?.last_synced || "";
      const refreshStart = Date.now();
      const REFRESH_MAX_MS = 120 * 1000;
      while (Date.now() - refreshStart < REFRESH_MAX_MS) {
        try {
          const r = await fetch(`./data.json?t=${Date.now()}`, { cache: "no-store" });
          if (r.ok) {
            const fresh = await r.json();
            if (fresh.last_synced && fresh.last_synced !== previousLastSynced) {
              setData(fresh);
              setError(null);
              break;
            }
          }
        } catch (_) {}
        await new Promise((r) => setTimeout(r, 5000));
      }
      setSyncStatus("");
    } finally {
      setSyncing(false);
    }
  };

  // UI state
  const [search, setSearch] = useState("");
  const [filterSignal, setFilterSignal] = useState("all");
  const [filterTheme, setFilterTheme] = useState("all");
  const [tab, setTab] = useState("new"); // new | used | figs | sold
  const [filterListed, setFilterListed] = useState(false);
  const [sortBy, setSortBy] = useState("signal");
  const [listSort, setListSort] = useState({ col: "roi", dir: "desc" });
  const [viewMode, setViewMode] = useState("grid"); // grid | list
  const [selectedSet, setSelectedSet] = useState(null); // for ad modal
  const [blTarget, setBlTarget] = useState(null); // for the Add to BrickLink modal
  const [showBulkList, setShowBulkList] = useState(false);
  const [showSales, setShowSales] = useState(false);
  const [showStoreCheck, setShowStoreCheck] = useState(false);
  const [showMessageHelper, setShowMessageHelper] = useState(false);
  const [listingOverrides, setListingOverrides] = useState({});
  const [setMeta, setSetMeta] = useState({}); // { [setId]: { notes, condition } }
  const [priceHistory, setPriceHistory] = useState({}); // { "<set_id>|new|used": [[day, value], ...] }
  const [setYears, setSetYears] = useState({}); // { "<set_id>": release year }
  const [showManualModal, setShowManualModal] = useState(false);
  const [deletedIds, setDeletedIds] = useState(new Set());
  const [soldSets, setSoldSets] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem("sold_sets") || "[]");
    } catch (_) {
      return [];
    }
  });
  const [sellTarget, setSellTarget] = useState(null); // set being logged as sold
  const [labelsView, setLabelsView] = useState(null); // null | "sets" | "address" | "pdf"
  const [showEstimator, setShowEstimator] = useState(false);
  const [showOrders, setShowOrders] = useState(false);
  const [showFind, setShowFind] = useState(false);
  const [shippingView, setShippingView] = useState(null); // null | "postage" | "stamps"

  const fetchData = useCallback((isRefresh = false) => {
    if (isRefresh) setSyncing(true);
    // Cache-bust so we always get the latest data.json
    fetch(`./data.json?t=${Date.now()}`)
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((d) => {
        if (!isRefresh) {
          // Pre-populate listing overrides from saved state (localStorage)
          try {
            const saved = JSON.parse(localStorage.getItem("listing_overrides") || "{}");
            setListingOverrides(saved);
          } catch (_) {}
          // Pre-populate set notes/condition from saved state (localStorage)
          try {
            const saved = JSON.parse(localStorage.getItem("set_meta") || "{}");
            setSetMeta(saved);
          } catch (_) {}
        }

        // Load manual sets from GitHub and treat them as part of the same
        // inventory array as spreadsheet-imported sets.
        fetch(`./manual_sets.json?t=${Date.now()}`)
          .then((r) => (r.ok ? r.json() : []))
          .then((githubManual) => {
            const normalized = (githubManual || []).map(normalizeManualEntry);
            const knownIds = new Set((d.sets || []).map((s) => s.id));
            const missing = normalized.filter((s) => !knownIds.has(s.id));
            setData({
              ...d,
              sets: [...(d.sets || []), ...missing],
            });
          })
          .catch(() => {
            setData(d);
          });

        // Load sold entries from sold_sets.json and merge with local entries.
        // Local entries are kept so a just-logged sale appears immediately even
        // before the GitHub commit is deployed to Pages.
        fetch(`./sold_sets.json?t=${Date.now()}`)
          .then((r) => (r.ok ? r.json() : []))
          .then((githubSold) => {
            const normalizedGithub = (githubSold || []).map((s) => ({
              ...s,
              sale_id: s.sale_id || `${s.id}::${s.sold_date}`,
            }));
            let local = [];
            try {
              local = JSON.parse(localStorage.getItem("sold_sets") || "[]");
            } catch (_) {}
            const seen = new Set(normalizedGithub.map((s) => s.sale_id || `${s.id}::${s.sold_date}`));
            const pendingLocal = local
              .map((s) => ({ ...s, sale_id: s.sale_id || `${s.id}::${s.sold_date}` }))
              .filter((s) => !seen.has(s.sale_id));
            const merged = [...normalizedGithub, ...pendingLocal];
            setSoldSets(merged);
            try { localStorage.setItem("sold_sets", JSON.stringify(merged)); } catch (_) {}

            // One-time backfill: migrate legacy local-only sold history to GitHub
            // so it appears on all devices after deploy.
            const token = localStorage.getItem(GH_TOKEN_KEY) || "";
            if (token && pendingLocal.length > 0) {
              persistSoldSetsToGitHub(pendingLocal, token).then((result) => {
                if (result?.unauthorized) {
                  localStorage.removeItem(GH_TOKEN_KEY);
                  setGhToken("");
                  setShowTokenModal(true);
                  setSyncStatus("GitHub token expired — please reconnect.");
                } else if (!result?.pushed) {
                  setSyncStatus(result?.error || "Failed to sync sold history to GitHub.");
                  setTimeout(() => setSyncStatus(""), 10000);
                }
              });
            }
          })
          .catch(() => {
            try {
              const saved = JSON.parse(localStorage.getItem("sold_sets") || "[]");
              setSoldSets(saved);
            } catch (_) {}
          });

        // Load deleted_ids.json from GitHub and merge with any local entries
        fetch(`./deleted_ids.json?t=${Date.now()}`)
          .then((r) => (r.ok ? r.json() : []))
          .then((githubDeleted) => {
            let local = [];
            try {
              local = JSON.parse(localStorage.getItem("deleted_ids") || "[]");
            } catch (_) {}
            const seen = new Set(githubDeleted || []);
            const pendingLocal = (local || []).filter((id) => !seen.has(id));
            const merged = [...(githubDeleted || []), ...pendingLocal];
            setDeletedIds(new Set(merged));

            // One-time backfill: migrate legacy local-only deleted IDs to GitHub
            const token = localStorage.getItem(GH_TOKEN_KEY) || "";
            if (token && pendingLocal.length > 0) {
              persistDeletedIdsToGitHub(merged, token).then((result) => {
                if (result?.unauthorized) {
                  localStorage.removeItem(GH_TOKEN_KEY);
                  setGhToken("");
                  setShowTokenModal(true);
                } else if (!result?.pushed) {
                  console.warn("Failed to sync deleted IDs to GitHub:", result?.error);
                }
              });
            }
          })
          .catch(() => {
            try {
              const saved = JSON.parse(localStorage.getItem("deleted_ids") || "[]");
              setDeletedIds(new Set(saved));
            } catch (_) {
              setDeletedIds(new Set());
            }
          });

        // Load listing_overrides.json from GitHub and merge with any local entries
        fetch(`./listing_overrides.json?t=${Date.now()}`)
          .then((r) => (r.ok ? r.json() : {}))
          .then((githubOverrides) => {
            let local = {};
            try {
              local = JSON.parse(localStorage.getItem("listing_overrides") || "{}");
            } catch (_) {}
            const merged = { ...(githubOverrides || {}), ...local };
            setListingOverrides(merged);

            // One-time backfill: migrate legacy local-only listing overrides to GitHub
            const token = localStorage.getItem(GH_TOKEN_KEY) || "";
            if (token && Object.keys(local).length > 0 && JSON.stringify(local) !== JSON.stringify(githubOverrides || {})) {
              persistListingOverridesToGitHub(merged, token).then((result) => {
                if (result?.unauthorized) {
                  localStorage.removeItem(GH_TOKEN_KEY);
                  setGhToken("");
                  setShowTokenModal(true);
                } else if (!result?.pushed) {
                  console.warn("Failed to sync listing overrides to GitHub:", result?.error);
                }
              });
            }
          })
          .catch(() => {
            try {
              const saved = JSON.parse(localStorage.getItem("listing_overrides") || "{}");
              setListingOverrides(saved);
            } catch (_) {
              setListingOverrides({});
            }
          });

        // Load set_meta.json (notes + condition) from GitHub and merge with any local entries
        fetch(`./set_meta.json?t=${Date.now()}`)
          .then((r) => (r.ok ? r.json() : {}))
          .then((githubMeta) => {
            let local = {};
            try {
              local = JSON.parse(localStorage.getItem("set_meta") || "{}");
            } catch (_) {}
            const merged = { ...(githubMeta || {}), ...local };
            setSetMeta(merged);

            // One-time backfill: migrate legacy local-only notes/condition to GitHub
            const token = localStorage.getItem(GH_TOKEN_KEY) || "";
            if (token && Object.keys(local).length > 0 && JSON.stringify(local) !== JSON.stringify(githubMeta || {})) {
              persistSetMetaToGitHub(merged, token).then((result) => {
                if (result?.unauthorized) {
                  localStorage.removeItem(GH_TOKEN_KEY);
                  setGhToken("");
                  setShowTokenModal(true);
                } else if (!result?.pushed) {
                  console.warn("Failed to sync set notes/condition to GitHub:", result?.error);
                }
              });
            }
          })
          .catch(() => {
            try {
              const saved = JSON.parse(localStorage.getItem("set_meta") || "{}");
              setSetMeta(saved);
            } catch (_) {
              setSetMeta({});
            }
          });

        setError(null);
        setLoading(false);
        setSyncing(false);
      })
      .catch((e) => {
        setError(e.message);
        setLoading(false);
        setSyncing(false);
      });
  }, []);

  // Load data.json on mount
  useEffect(() => {
    fetchData();
  }, [fetchData]);

  useEffect(() => {
    fetch(`./price_history.json?t=${Date.now()}`)
      .then((r) => (r.ok ? r.json() : {}))
      .then((h) => setPriceHistory(h && typeof h === "object" ? h : {}))
      .catch(() => {});
    fetch(`./set_years.json?t=${Date.now()}`)
      .then((r) => (r.ok ? r.json() : {}))
      .then((y) => setSetYears(y && typeof y === "object" ? y : {}))
      .catch(() => {});
  }, []);

  const handleDelete = (setId) => {
    setDeletedIds((prev) => {
      const next = new Set(prev);
      next.add(setId);
      // Persist to GitHub (async, no await to keep UI responsive)
      const token = ghToken || localStorage.getItem(GH_TOKEN_KEY) || "";
      if (token) {
        persistDeletedIdsToGitHub([...next], token).then((result) => {
          if (result?.unauthorized) {
            localStorage.removeItem(GH_TOKEN_KEY);
            setGhToken("");
            setShowTokenModal(true);
          }
        });
      }
      return next;
    });
  };

  const handleListingChanges = (changes) => {
    setListingOverrides((prev) => {
      const next = { ...prev, ...changes };
      // Persist to GitHub (async, no await to keep UI responsive)
      const token = ghToken || localStorage.getItem(GH_TOKEN_KEY) || "";
      if (token) {
        persistListingOverridesToGitHub(next, token).then((result) => {
          if (result?.unauthorized) {
            localStorage.removeItem(GH_TOKEN_KEY);
            setGhToken("");
            setShowTokenModal(true);
          }
        });
      }
      return next;
    });
  };

  const handleListingChange = (setId, value) => handleListingChanges({ [setId]: value });

  // After sets are added to the BrickLink store, mark that many copies of each (the clicked one first) as listed there.
  const copiesToMark = (set, qty) =>
    sets
      .filter((s) => s.set_id === set.set_id && s.condition === set.condition && !/BL|Both/.test(s.selling_on || ""))
      .sort((a, b) => (b.id === set.id) - (a.id === set.id))
      .slice(0, qty);
  const listedValue = (s) => (s.selling_on === "FB" ? "Both" : "BL");
  const markListedOnBrickLink = (set, qty) => handleListingChanges(Object.fromEntries(copiesToMark(set, qty).map((s) => [s.id, listedValue(s)])));
  const markManyListedOnBrickLink = (list) =>
    handleListingChanges(Object.fromEntries(list.flatMap(({ set, quantity }) => copiesToMark(set, quantity).map((s) => [s.id, listedValue(s)]))));

  // patch is a partial { notes?, condition? } merged into the set's existing meta
  const handleSetMetaChange = (setId, patch) => {
    setSetMeta((prev) => {
      const next = { ...prev, [setId]: { ...(prev[setId] || {}), ...patch } };
      try { localStorage.setItem("set_meta", JSON.stringify(next)); } catch (_) {}
      const token = ghToken || localStorage.getItem(GH_TOKEN_KEY) || "";
      if (token) {
        persistSetMetaToGitHub(next, token).then((result) => {
          if (result?.unauthorized) {
            localStorage.removeItem(GH_TOKEN_KEY);
            setGhToken("");
            setShowTokenModal(true);
          }
        });
      }
      return next;
    });
  };

  const commitManualEntriesToState = (entries) => {
    if (!entries || entries.length === 0) return;
    setData((prev) => {
      if (!prev) return prev;
      const normalizedEntries = entries.map((e) => ({
        ...e,
        id: e.id.endsWith("_manual") ? e.id : `${e.id}_manual`,
        isManual: true,
      }));
      const knownIds = new Set((prev.sets || []).map((s) => s.id));
      const missing = normalizedEntries.filter((s) => !knownIds.has(s.id));
      if (missing.length === 0) return prev;
      return {
        ...prev,
        sets: [...(prev.sets || []), ...missing],
      };
    });
  };

  const handleAddManualBatch = async (entries) => {
    const list = Array.isArray(entries) ? entries : [entries];
    if (list.length === 0) return { pushed: true };

    // Keep one source of truth: GitHub-backed manual_sets.json.
    if (!ghToken) {
      return { pushed: false, error: "No GitHub token configured." };
    }

    // Single batched PUT — avoids GitHub Contents API CDN staleness 409s.
    const result = await persistManualSetsToGitHub(list, ghToken);
    if (result?.unauthorized) {
      localStorage.removeItem(GH_TOKEN_KEY);
      setGhToken("");
      setShowTokenModal(true);
      return result; // do not mutate local state on auth failure
    }
    if (result?.pushed) {
      commitManualEntriesToState(list);
    }
    return result;
  };

  // From Loose Parts → Identify: a recognized minifigure's missing parts go on the Wanted list, and the figure into inventory.
  const handleAddFigureToWanted = (fig) => {
    const result = addFigureParts(usedParts.sets, fig);
    usedParts.update((all) => addFigureParts(all, fig).sets);
    return { added: result.added, skipped: result.skipped };
  };

  const handleAddFigureToInventory = (fig) => {
    const now = new Date().toISOString();
    const entry = {
      id: `manual_${Date.now()}`,
      set_id: fig.item_no,
      set_number: fig.item_no,
      name: fig.name || `Minifigure ${fig.item_no}`,
      theme: "",
      cost: 0,
      unit_cost: 0,
      qty_owned: 1,
      current_value: 0,
      profit: 0,
      roi: 0,
      signal: "No Data",
      qty_sold_6m: 0,
      bl_min_price: 0,
      bl_max_price: 0,
      selling_on: "",
      condition: fig.condition,
      notes: fig.notes || "",
      image_url: `https://img.bricklink.com/ItemImage/MN/0/${encodeURIComponent(fig.item_no)}.png`,
      ad_copy: "",
      last_updated: now,
      isManual: true,
    };
    return handleAddManualBatch([entry]);
  };

  const handleDeleteManual = (id) => {
    setData((prev) => {
      if (!prev) return prev;
      const removed = (prev.sets || []).find((e) => e.id === id);
      const nextSets = (prev.sets || []).filter((e) => e.id !== id);
      if (removed && ghToken) {
        const entryId = removed.id.endsWith("_manual") ? removed.id.slice(0, -7) : removed.id;
        removeManualSetFromGitHub({ ...removed, id: entryId }, ghToken);
      }
      return { ...prev, sets: nextSets };
    });
  };

  const handleMarkSold = async ({ soldFor, soldOn }) => {
    if (!sellTarget) return;
    const s = sellTarget;
    const record = {
      sale_id: `sale_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      id: s.id,
      set_id: s.set_id,
      set_number: s.set_number,
      name: s.name,
      theme: s.theme,
      cost: s.cost,
      condition: s.condition || "new",
      notes: s.notes || "",
      sold_for: soldFor,
      sold_on: soldOn,
      sold_date: new Date().toISOString(),
    };
    setSoldSets((prev) => {
      const next = [...prev, record];
      try { localStorage.setItem("sold_sets", JSON.stringify(next)); } catch (_) {}
      return next;
    });
    // Always persist to deletedIds so the set stays gone after page reload
    handleDelete(s.id);
    if (s.isManual) handleDeleteManual(s.id);
    setSellTarget(null);

    if (ghToken) {
      const result = await persistSoldSetToGitHub(record, ghToken);
      if (result?.unauthorized) {
        localStorage.removeItem(GH_TOKEN_KEY);
        setGhToken("");
        setShowTokenModal(true);
        setSyncStatus("GitHub token expired — please reconnect.");
      } else if (!result?.pushed) {
        setSyncStatus(result?.error || "Failed to sync sold set to GitHub.");
        setTimeout(() => setSyncStatus(""), 10000);
      }
    }
  };

  const handleUnsell = async (record) => {
    // Remove from sold log
    setSoldSets((prev) => {
      // Remove only the specific sale entry (matched by id + sold_date)
      const next = prev.filter((s) => !(s.id === record.id && s.sold_date === record.sold_date));
      try { localStorage.setItem("sold_sets", JSON.stringify(next)); } catch (_) {}
      return next;
    });
    // Remove from deletedIds so it reappears on the dashboard
    setDeletedIds((prev) => {
      const next = new Set(prev);
      next.delete(record.id);
      // Persist to GitHub (async, no await to keep UI responsive)
      const token = ghToken || localStorage.getItem(GH_TOKEN_KEY) || "";
      if (token) {
        persistDeletedIdsToGitHub([...next], token).then((result) => {
          if (result?.unauthorized) {
            localStorage.removeItem(GH_TOKEN_KEY);
            setGhToken("");
            setShowTokenModal(true);
          }
        });
      }
      return next;
    });

    if (ghToken) {
      removeSoldSetFromGitHub(record, ghToken);
    }
  };

  const handlePurgeSold = async (record) => {
    // Permanently remove this sale entry from the sold log.
    // Keep the set in deletedIds so it does NOT return to the active dashboard.
    setSoldSets((prev) => {
      const next = prev.filter((s) => !(s.id === record.id && s.sold_date === record.sold_date));
      try { localStorage.setItem("sold_sets", JSON.stringify(next)); } catch (_) {}
      return next;
    });

    if (ghToken) {
      removeSoldSetFromGitHub(record, ghToken);
    }
  };

  const soldSetIds = useMemo(() => {
    return new Set(soldSets.map((s) => s.id));
  }, [soldSets]);

  // Set number -> sheet theme, so the Orders picklist can point a sealed set at its bookcase.
  const themeBySetNumber = useMemo(
    () => Object.fromEntries((data?.sets || []).filter((s) => s.set_number && s.theme).map((s) => [String(s.set_number).replace(/-\d+$/, ""), s.theme])),
    [data]
  );

  // Inventory view always comes from one unified set list.
  const sets = useMemo(() => {
    if (!data?.sets) return [];
    const unified = data.sets
      .filter((s) => !deletedIds.has(s.id) && !soldSetIds.has(s.id))
      .map((s) => ({
        ...s,
        selling_on: listingOverrides[s.id] !== undefined ? listingOverrides[s.id] : s.selling_on,
        notes: setMeta[s.id]?.notes !== undefined ? setMeta[s.id].notes : (s.notes || ""),
        condition: setMeta[s.id]?.condition || s.condition || "new",
      }));

    // Expand any entry with qty_owned > 1 into individual cards so each
    // physical copy gets its own card (matching how the Google Sheet works).
    const expand = (s) => {
      if (!s.qty_owned || s.qty_owned <= 1) return [s];
      const unitCost = +(s.unit_cost ?? (s.cost / s.qty_owned)).toFixed(2);
      const unitValue = s.current_value > 0 ? +(s.current_value / s.qty_owned).toFixed(2) : 0;
      const unitProfit = +((unitValue || 0) - unitCost).toFixed(2);
      return Array.from({ length: s.qty_owned }, (_, i) => ({
        ...s,
        id: `${s.id}_copy${i}`,
        qty_owned: 1,
        cost: unitCost,
        unit_cost: unitCost,
        current_value: unitValue,
        profit: unitProfit,
      }));
    };

    // Filter again after expansion so individually-deleted virtual copies
    // (tracked in deletedIds by their virtual id) stay hidden.
    return unified.flatMap(expand).filter((s) => !deletedIds.has(s.id) && !soldSetIds.has(s.id));
  }, [data, listingOverrides, setMeta, deletedIds, soldSetIds]);

  const summary = useMemo(() => {
    const total_cost = sets.reduce((sum, s) => sum + (Number(s.cost) || 0), 0);
    const total_market_value = sets.reduce((sum, s) => sum + (Number(s.current_value) || 0), 0);
    const total_profit_potential = sets.reduce((sum, s) => sum + Math.max(Number(s.profit) || 0, 0), 0);
    return {
      total_sets: sets.length,
      total_cost,
      total_market_value,
      total_profit_potential,
      strong_sell_count: sets.filter((s) => s.signal === "Strong Sell").length,
      consider_count: sets.filter((s) => s.signal === "Consider").length,
      hold_count: sets.filter((s) => s.signal === "Hold").length,
    };
  }, [sets]);

  const handleExportCsv = useCallback(() => {
    const headers = [
      "record_type",
      "id",
      "set_id",
      "set_number",
      "name",
      "theme",
      "cost_cad",
      "market_value_cad",
      "profit_cad",
      "roi_percent",
      "signal",
      "listed_on",
      "qty_owned",
      "unit_cost_cad",
      "qty_sold_6m",
      "bl_min_price_cad",
      "bl_max_price_cad",
      "notes",
      "sold_for_cad",
      "sold_on",
      "sold_date",
      "last_updated",
      "dashboard_last_synced",
      "list_price_cad",
    ];

    const activeRows = sets.map((s) => ([
      "active",
      s.id,
      s.set_id,
      s.set_number,
      s.name,
      s.theme,
      s.cost,
      s.current_value,
      s.profit,
      s.roi,
      s.signal,
      s.selling_on || "",
      s.qty_owned || 1,
      s.unit_cost ?? s.cost,
      s.qty_sold_6m ?? "",
      s.bl_min_price ?? "",
      s.bl_max_price ?? "",
      s.notes || "",
      "",
      "",
      "",
      s.last_updated || "",
      data?.last_synced || "",
      listPrice(s.current_value) || "",
    ]));

    const soldRows = soldSets.map((s) => ([
      "sold",
      s.id,
      s.set_id,
      s.set_number,
      s.name,
      s.theme,
      s.cost,
      "",
      "",
      "",
      "",
      "",
      1,
      s.cost,
      "",
      "",
      "",
      "",
      s.sold_for,
      s.sold_on,
      s.sold_date,
      "",
      data?.last_synced || "",
      "",
    ]));

    const lines = [headers, ...activeRows, ...soldRows]
      .map((row) => row.map(toCsvCell).join(","))
      .join("\n");

    const blob = new Blob([lines], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const stamp = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = `bricker-billy-export-${stamp}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }, [sets, soldSets, data?.last_synced]);

  const tabOf = (s) => (!isSetNumber(s.set_number) ? "figs" : s.condition === "used" ? "used" : "new");
  const tabSets = useMemo(() => sets.filter((s) => tabOf(s) === tab), [sets, tab]);
  const tabCounts = useMemo(() => {
    const counts = { new: 0, used: 0, figs: 0 };
    for (const s of sets) counts[tabOf(s)]++;
    return counts;
  }, [sets]);

  // Used Parts entries whose number isn't a set number are minifigures; they are on this tab while a part is missing.
  const figsToComplete = useMemo(
    () => usedParts.sets.filter((s) => s.set_id && !isSetNumber(s.set_id)),
    [usedParts.sets]
  );
  const figsToCompleteCount = figsToComplete.filter((f) => f.parts.some((p) => p.status !== "received")).length;

  const NO_THEME = "__none__";
  const themeOptions = useMemo(() => {
    const counts = new Map();
    for (const s of tabSets) {
      const key = (s.theme || "").trim() || NO_THEME;
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    return [...counts.entries()]
      .map(([value, count]) => ({ value, count, label: value === NO_THEME ? "No theme" : value }))
      .sort((a, b) => (a.value === NO_THEME) - (b.value === NO_THEME) || a.label.localeCompare(b.label));
  }, [tabSets]);

  // Filter + sort
  const filteredSets = useMemo(() => {
    let result = tabSets;

    // Theme
    if (filterTheme !== "all") {
      result = result.filter((s) => ((s.theme || "").trim() || NO_THEME) === filterTheme);
    }

    // Search
    if (search.trim()) {
      const q = search.toLowerCase();
      result = result.filter(
        (s) =>
          s.name.toLowerCase().includes(q) ||
          s.set_number.includes(q) ||
          s.theme.toLowerCase().includes(q)
      );
    }

    // Signal filter
    if (filterSignal !== "all") {
      result = result.filter((s) => s.signal === filterSignal);
    }
    // Listed filter
    if (filterListed) {
      result = result.filter((s) => s.selling_on && s.selling_on !== "");
    }

    // Pin entries added within the last 30 minutes so they appear immediately
    // after being manually added, but don't permanently pin all No Data sets.
    const PENDING_WINDOW_MS = 30 * 60 * 1000;
    const isPending = (s) =>
      s.isManual &&
      s.current_value === 0 &&
      Date.now() - new Date(s.last_updated).getTime() < PENDING_WINDOW_MS;

    if (viewMode === "list") {
      result = [...result].sort((a, b) => {
        const pa = isPending(a) ? 0 : 1;
        const pb = isPending(b) ? 0 : 1;
        if (pa !== pb) return pa - pb;
        const { col, dir } = listSort;
        let cmp = 0;
        switch (col) {
          case "name":    cmp = a.name.localeCompare(b.name); break;
          case "theme":   cmp = a.theme.localeCompare(b.theme); break;
          case "cost":    cmp = a.cost - b.cost; break;
          case "value":   cmp = a.current_value - b.current_value; break;
          case "profit":  cmp = a.profit - b.profit; break;
          case "roi":     cmp = a.roi - b.roi; break;
          case "signal":  cmp = (SIGNAL_ORDER[a.signal] ?? 99) - (SIGNAL_ORDER[b.signal] ?? 99); break;
          default: break;
        }
        return dir === "asc" ? cmp : -cmp;
      });
    } else {
      result = [...result].sort((a, b) => {
        const pa = isPending(a) ? 0 : 1;
        const pb = isPending(b) ? 0 : 1;
        if (pa !== pb) return pa - pb;
        switch (sortBy) {
          case "signal":      return (SIGNAL_ORDER[a.signal] ?? 99) - (SIGNAL_ORDER[b.signal] ?? 99);
          case "roi_desc":    return b.roi - a.roi;
          case "profit_desc": return b.profit - a.profit;
          case "value_desc":  return b.current_value - a.current_value;
          case "name_asc":    return a.name.localeCompare(b.name);
          default:            return 0;
        }
      });
    }

    return result;
  }, [tabSets, search, filterSignal, filterTheme, filterListed, sortBy, listSort, viewMode]);

  const gridTopRef = useRef(null);
  const scrollToGrid = () => setTimeout(() => gridTopRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 0);

  const changeTab = (next) => {
    setTab(next);
    setFilterTheme("all");
  };

  // From a signal dropdown: land on the set's own tab with it searched.
  const handlePickSet = (s) => {
    setTab(tabOf(s));
    setFilterSignal("all");
    setFilterTheme("all");
    setFilterListed(false);
    setSearch(s.set_number);
    scrollToGrid();
  };

  const handleShowSignal = (signal) => {
    if (tab === "sold" || tab === "figs") setTab("new");
    setFilterSignal(signal);
    setFilterTheme("all");
    setSearch("");
    scrollToGrid();
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-center">
          <img src="./logo.png" alt="" className="w-24 h-24 object-contain mx-auto mb-4 animate-pulse" />
          <p className="text-slate-400 font-semibold animate-pulse">Loading your LEGO empire...</p>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="card p-8 max-w-md text-center">
          <div className="text-5xl mb-4">⚠️</div>
          <h2 className="text-xl font-black mb-2 text-red-400">Failed to Load Data</h2>
          <p className="text-slate-400 text-sm">{error}</p>
          <p className="text-slate-500 text-xs mt-2">Make sure public/data.json exists or the sync script has run.</p>
        </div>
      </div>
    );
  }

  const lastSynced = data?.last_synced
    ? new Date(data.last_synced).toLocaleString("en-CA", { timeZone: "America/Toronto" })
    : "Unknown";

  return (
    <div className="min-h-screen">
      {/* ── Header ── */}
      <header className="md:sticky md:top-0 z-40 bg-lego-dark/90 backdrop-blur-md border-b border-white/10 px-4 sm:px-6 py-3 md:py-4">
        <div className="max-w-screen-xl mx-auto flex items-center justify-between gap-x-4 gap-y-3 flex-wrap">
          <div className="flex items-center gap-3">
            <img src="./logo.png" alt="Bricker Billy" className="w-14 h-14 object-contain" />
            <div>
              <h1 className="text-xl font-black text-white leading-none">Bricker Billy</h1>
              <p className="text-[10px] text-slate-400 tracking-wider uppercase">LEGO Investment Dashboard</p>
              <p className="text-[10px] text-slate-500 mt-0.5">{syncStatus || `Synced ${lastSynced}`}</p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              onClick={() => setShowOrders(true)}
              title="Unshipped BrickLink orders and a picklist"
              className="flex items-center gap-1.5 bg-lego-card hover:bg-white/10 border border-white/10 text-slate-300 hover:text-white text-xs font-bold px-3 py-2 rounded-xl transition-colors"
            >
              <ClipboardList size={14} />
              Orders
            </button>
            <button
              onClick={() => setShowFind(true)}
              title="Where is it, and how many do I have?"
              className="flex items-center gap-1.5 bg-lego-card hover:bg-white/10 border border-white/10 text-slate-300 hover:text-white text-xs font-bold px-3 py-2 rounded-xl transition-colors"
            >
              <Search size={14} />
              Find
            </button>
            <HeaderMenu
              label="Messages"
              icon="💬"
              align="left"
              items={[
                { label: "Reply to a buyer", icon: "✍️", hint: "Draft a reply from your stock, copy it into BrickLink", hidden: !user.isAdmin, onClick: () => setShowMessageHelper(true) },
                { label: "BrickLink messages", icon: "💬", hint: "Opens your BrickLink inbox", onClick: () => window.open(MESSAGES_URL, "_blank", "noopener") },
                { label: "BrickLink orders received", icon: "📦", hint: "Opens your orders on BrickLink", onClick: () => window.open(ORDERS_URL, "_blank", "noopener") },
                { label: "Orders and their messages", icon: <ClipboardList size={14} />, hint: "Open an order here, then tap Messages", onClick: () => setShowOrders(true) },
              ]}
            />
            <HeaderMenu
              label="Sets"
              icon="📦"
              align="left"
              items={[
                { label: "Add Set", icon: <Plus size={14} />, hint: "Add a set to your inventory", onClick: () => setShowManualModal(true) },
                { label: "List several sets", icon: <Store size={14} />, hint: "Add many sets to BrickLink at once", hidden: !user.isAdmin, onClick: () => setShowBulkList(true) },
                { label: "Sales report", icon: <BarChart3 size={14} />, hint: "BrickLink sales by month, realized vs predicted return", hidden: !user.isAdmin, onClick: () => setShowSales(true) },
                { label: "Estimator", icon: <ScanBarcode size={14} />, hint: "What is a set worth? Type a number or scan the box", onClick: () => setShowEstimator(true) },
              ]}
            />
            <HeaderMenu
              label="Labels"
              icon={<Printer size={14} />}
              align="left"
              items={[
                { label: "Set labels", icon: "🏷️", hint: "Bag labels with the set number, photo and piece count", onClick: () => setLabelsView("sets") },
                { divider: true },
                { label: "Address label", icon: <Printer size={14} />, hint: "Print a shipping address label", onClick: () => setLabelsView("address") },
                { label: "Crop shipping PDF", icon: <Printer size={14} />, hint: "Fit a carrier's label PDF to 4 × 6", onClick: () => setLabelsView("pdf") },
              ]}
            />
            <HeaderMenu
              label="Shipping"
              icon="✉️"
              align="left"
              items={[
                { label: "Postage calculator", icon: "🧮", hint: "Enter the weight: which stamps to use", onClick: () => setShippingView("postage") },
                { label: "Stamp inventory", icon: "📮", hint: "How many of each stamp you have", onClick: () => setShippingView("stamps") },
              ]}
            />
            <HeaderMenu
              label="Parts"
              icon="🧩"
              align="left"
              items={[
                { label: "Loose Parts", icon: "🔩", hint: `${looseParts.stock.length} lots · identify from a photo and list on BrickLink`, onClick: () => setShowLooseParts(true) },
                { label: "Wanted", icon: "🧩", hint: `${countOutstanding(usedParts.sets)} parts to order from BrickLink for used sets`, onClick: () => setShowUsedParts(true) },
                { label: "Store check", icon: "🔎", hint: "Slow lots to reprice, parts with no bin tag", hidden: !user.isAdmin, onClick: () => setShowStoreCheck(true) },
              ]}
            />

            <span className="w-px h-6 bg-white/10 hidden sm:block" />

            <button
              onClick={handleSyncClick}
              disabled={syncing}
              className="flex items-center justify-center bg-lego-card hover:bg-white/10 border border-white/10 text-slate-300 hover:text-white w-9 h-9 rounded-xl transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              title={syncing ? "Syncing…" : ghToken ? "Sync now: run the daily LEGO sync and refresh" : "Reload the latest data"}
            >
              <RefreshCw size={14} className={syncing ? "animate-spin" : ""} />
            </button>

            <HeaderMenu
              label="Admin"
              icon="⚙️"
              items={[
                { label: "Export CSV", icon: <Download size={14} />, hint: "Active + sold inventory", onClick: handleExportCsv },
                ghToken
                  ? { label: "GitHub connected", icon: <Github size={14} />, hint: "Click to disconnect (stops cross-device sync)", tone: "good", onClick: handleGhDisconnect }
                  : { label: "Connect GitHub", icon: <Github size={14} />, hint: "Sync your data across devices", onClick: () => setShowTokenModal(true) },
                { label: "Sign-in activity", icon: <BarChart3 size={14} />, hint: "Who has signed in", hidden: !user.isAdmin, onClick: () => setShowUsage(true) },
                { divider: true },
                { heading: `Signed in as ${user.email}` },
                { label: "Sign out", icon: <User size={14} />, onClick: signOut },
              ]}
            />
          </div>
        </div>
      </header>

      <main className="max-w-screen-xl mx-auto px-6 py-8">
        <TodayStrip
          strongUnlisted={sets.filter((s) => s.signal === "Strong Sell" && isSetNumber(s.set_number) && !onBrickLink(s)).length}
          looseLots={looseParts.stock.length}
          wantedParts={countOutstanding(usedParts.sets)}
          onOpenOrders={() => setShowOrders(true)}
          onShowStrongSell={() => handleShowSignal("Strong Sell")}
          onOpenLooseParts={() => setShowLooseParts(true)}
          onOpenWanted={() => setShowUsedParts(true)}
        />

        {/* ── Summary Stats ── */}
        <SummaryBar
          summary={summary}
          sets={sets}
          onPickSet={handlePickSet}
          onShowSignal={handleShowSignal}
          onBrickLinkClick={setBlTarget}
        />

        {/* ── Tabs ── */}
        <div ref={gridTopRef} className="flex items-center gap-2 flex-wrap mb-5 scroll-mt-20">
          {[
            { id: "new", label: "New Sets", count: tabCounts.new },
            { id: "used", label: "Used Sets", count: tabCounts.used },
            { id: "figs", label: "Minifigures", count: tabCounts.figs + figsToCompleteCount },
            { id: "sold", label: "Sold", count: soldSets.length },
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => changeTab(t.id)}
              className={`text-sm font-bold px-4 py-2.5 rounded-xl border transition-colors ${
                tab === t.id
                  ? "bg-lego-blue/80 border-lego-blue text-white"
                  : "bg-lego-card border-white/10 text-slate-400 hover:text-white"
              }`}
            >
              {t.label} <span className={tab === t.id ? "text-white/70" : "text-slate-500"}>({t.count})</span>
            </button>
          ))}
        </div>

        {tab === "sold" ? (
          <SoldSetsPanel soldSets={soldSets} onRemove={handleUnsell} onPurge={handlePurgeSold} />
        ) : tab === "figs" && tabSets.length === 0 ? (
          <MinifigsPanel figs={figsToComplete} onOpenWanted={() => setShowUsedParts(true)} />
        ) : (
        <>
        <div className="flex flex-wrap items-center gap-3 mb-6">
          {/* Search */}
          <div className="relative flex-1 min-w-[180px] max-w-xs">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="Search name, set #, theme…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full bg-lego-card border border-white/10 text-white text-sm rounded-xl pl-9 pr-4 py-2.5 focus:outline-none focus:ring-1 focus:ring-lego-blue placeholder-slate-600"
            />
          </div>

          {/* Signal Filter */}
          <div className="flex items-center gap-2">
            <SlidersHorizontal size={14} className="text-slate-400" />
            <select
              value={filterSignal}
              onChange={(e) => setFilterSignal(e.target.value)}
              className="bg-lego-card border border-white/10 text-white text-sm rounded-xl px-3 py-2.5 focus:outline-none focus:ring-1 focus:ring-lego-blue cursor-pointer"
            >
              {FILTER_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
          </div>

          {/* Theme Filter */}
          <select
            value={filterTheme}
            onChange={(e) => setFilterTheme(e.target.value)}
            className="bg-lego-card border border-white/10 text-white text-sm rounded-xl px-3 py-2.5 focus:outline-none focus:ring-1 focus:ring-lego-blue cursor-pointer max-w-[14rem]"
            aria-label="Filter by theme"
          >
            <option value="all">All themes</option>
            {themeOptions.map((o) => (
              <option key={o.value} value={o.value}>{o.label} ({o.count})</option>
            ))}
          </select>

          {/* Listed toggle */}
          <button
            onClick={() => setFilterListed((v) => !v)}
            className={`flex items-center gap-1.5 text-sm px-3 py-2.5 rounded-xl border transition-colors ${
              filterListed
                ? "bg-blue-500/20 border-blue-500/40 text-blue-300 font-bold"
                : "bg-lego-card border-white/10 text-slate-400 hover:text-white"
            }`}
          >
            📦 Listed
          </button>

          {/* Sort — only shown in grid view; list view uses column headers */}
          {viewMode === "grid" && (
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
              className="bg-lego-card border border-white/10 text-white text-sm rounded-xl px-3 py-2.5 focus:outline-none focus:ring-1 focus:ring-lego-blue cursor-pointer"
            >
              {SORT_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
          )}

          {/* View mode toggle */}
          <div className="flex items-center border border-white/10 rounded-xl overflow-hidden ml-auto">
            <button
              onClick={() => setViewMode("grid")}
              className={`p-2.5 transition-colors ${viewMode === "grid" ? "bg-lego-accent text-white" : "text-slate-500 hover:text-white"}`}
            >
              <LayoutGrid size={15} />
            </button>
            <button
              onClick={() => setViewMode("list")}
              className={`p-2.5 transition-colors ${viewMode === "list" ? "bg-lego-accent text-white" : "text-slate-500 hover:text-white"}`}
            >
              <List size={15} />
            </button>
          </div>
        </div>

        {/* Results count */}
        <p className="text-xs text-slate-500 mb-4">
          Showing {filteredSets.length} of {tabSets.length} sets
        </p>

        {/* ── Grid ── */}
        {filteredSets.length === 0 ? (
          tab === "figs" ? null : (
          <div className="text-center py-20 text-slate-500">
            <div className="text-5xl mb-3">🔍</div>
            <p className="font-semibold">No sets match your filters.</p>
          </div>
          )
        ) : viewMode === "grid" ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
            {filteredSets.map((s) => (
              <SetCard
                key={s.id}
                set={s}
                onAdClick={setSelectedSet}
                onBrickLinkClick={setBlTarget}
                onListingChange={handleListingChange}
                onMetaChange={handleSetMetaChange}
                onSell={setSellTarget}
                priceHistory={priceHistory[historyKey(s)]}
                year={setYears[s.set_id]}
              />
            ))}
          </div>
        ) : (
          /* ── List view ── */
          <div className="card overflow-hidden">
            <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[700px]">
              <thead>
                {(() => {
                  const SortTh = ({ col, children, right = false }) => {
                    const active = listSort.col === col;
                    const arrow = active ? (listSort.dir === "asc" ? " ↑" : " ↓") : "";
                    return (
                      <th
                        className={`px-4 py-3 select-none cursor-pointer hover:text-white transition-colors${right ? " text-right" : ""} ${active ? "text-white" : "text-slate-400"}`}
                        onClick={() =>
                          setListSort((prev) =>
                            prev.col === col
                              ? { col, dir: prev.dir === "asc" ? "desc" : "asc" }
                              : { col, dir: col === "name" || col === "theme" ? "asc" : "desc" }
                          )
                        }
                      >
                        <span className="text-xs uppercase tracking-wider">{children}{arrow}</span>
                      </th>
                    );
                  };
                  return (
                    <tr className="border-b border-white/10">
                      <SortTh col="name">Set</SortTh>
                      <SortTh col="theme">Theme</SortTh>
                      <SortTh col="cost" right>Paid</SortTh>
                      <SortTh col="value" right>Value</SortTh>
                      <SortTh col="profit" right>Profit</SortTh>
                      <SortTh col="roi" right>ROI</SortTh>
                      <SortTh col="signal">Signal</SortTh>
                      <th className="px-4 py-3 text-xs uppercase tracking-wider text-slate-400">Listed</th>
                      <th className="px-4 py-3 text-xs uppercase tracking-wider text-slate-400">Condition</th>
                      <th className="px-4 py-3 text-xs uppercase tracking-wider text-slate-400">Notes</th>
                      <th className="px-4 py-3"></th>
                    </tr>
                  );
                })()}
              </thead>
              <tbody>
                {filteredSets.map((s) => (
                  <tr key={s.id} className="border-b border-white/5 hover:bg-white/5 transition-colors">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <img
                          src={s.image_url}
                          alt={s.name}
                          referrerPolicy="no-referrer"
                          className="w-10 h-10 object-contain rounded bg-white/10"
                          onError={(e) => { e.target.style.display = "none"; }}
                        />
                        <HoverTrigger set={s}>
                          <a
                            href={setCatalogUrl(s.set_id)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="group/link"
                          >
                            <p className="font-bold text-white group-hover/link:text-lego-yellow transition-colors">{s.name}</p>
                            <p className="text-xs text-slate-400">#{s.set_number}</p>
                          </a>
                        </HoverTrigger>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-slate-400">{s.theme}</td>
                    <td className="px-4 py-3 text-right text-slate-300">${s.cost.toFixed(2)}</td>
                    <td className="px-4 py-3 text-right text-green-400 font-bold">
                      {s.current_value > 0 ? `$${s.current_value.toFixed(2)}` : "—"}
                      {s.current_value > 0 && (
                        <p className="text-[10px] font-normal text-sky-300" title={`${LIST_PRICE_PCT}% of the 6-month average sold price`}>
                          List ${listPrice(s.current_value).toFixed(2)}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right font-bold text-green-300">
                      {s.profit > 0 ? `+$${s.profit.toFixed(2)}` : `$${s.profit.toFixed(2)}`}
                    </td>
                    <td className={`px-4 py-3 text-right font-black ${s.roi >= 40 ? "text-green-400" : s.roi >= 20 ? "text-yellow-400" : "text-slate-400"}`}>
                      {s.roi > 0 ? `+${s.roi.toFixed(1)}%` : `${s.roi.toFixed(1)}%`}
                    </td>
                    <td className="px-4 py-3">
                      <span className={`text-xs font-bold px-2 py-0.5 rounded-full border ${
                        s.signal === "Strong Sell" ? "bg-green-500/20 text-green-400 border-green-500/40" :
                        s.signal === "Consider" ? "bg-yellow-500/20 text-yellow-400 border-yellow-500/40" :
                        s.signal === "No Data" ? "bg-red-900/20 text-red-400 border-red-800/40" :
                        "bg-slate-500/20 text-slate-400 border-slate-500/40"
                      }`}>
                        {s.signal}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <select
                        value={s.selling_on || ""}
                        onChange={(e) => handleListingChange(s.id, e.target.value)}
                        className="bg-lego-accent/50 border border-white/10 text-white text-xs rounded-lg px-2 py-1 focus:outline-none cursor-pointer"
                      >
                        <option value="">Not Listed</option>
                        <option value="BL">BrickLink</option>
                        <option value="FB">Facebook</option>
                        <option value="Both">Both</option>
                      </select>
                    </td>
                    <td className="px-4 py-3">
                      <select
                        value={s.condition || "new"}
                        onChange={(e) => handleSetMetaChange(s.id, { condition: e.target.value })}
                        className="bg-lego-accent/50 border border-white/10 text-white text-xs rounded-lg px-2 py-1 focus:outline-none cursor-pointer capitalize"
                      >
                        <option value="new">New</option>
                        <option value="used">Used</option>
                      </select>
                    </td>
                    <td className="px-4 py-3">
                      <NotesCell set={s} onMetaChange={handleSetMetaChange} />
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => setSelectedSet(s)}
                          className="text-xs bg-lego-red/10 hover:bg-lego-red/20 border border-lego-red/30 text-lego-red hover:text-red-300 px-3 py-1 rounded-lg transition-all font-bold whitespace-nowrap"
                        >
                          Ad →
                        </button>
                        <button
                          onClick={() => setBlTarget(s)}
                          className="text-xs bg-lego-blue/10 hover:bg-lego-blue/20 border border-lego-blue/40 text-sky-300 hover:text-sky-200 px-3 py-1 rounded-lg transition-all font-bold whitespace-nowrap"
                          title="Add to my BrickLink store"
                        >
                          + BL
                        </button>
                        <button
                          onClick={() => setSellTarget(s)}
                          className="text-slate-600 hover:text-green-400 p-1 rounded-lg transition-colors"
                          title="Mark as sold"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          </div>
        )}

        {tab === "figs" && (
          <div className={filteredSets.length > 0 ? "mt-8" : ""}>
            <MinifigsPanel figs={figsToComplete} onOpenWanted={() => setShowUsedParts(true)} />
          </div>
        )}
        </>
        )}

        <footer className="mt-16 mb-6 text-center text-xs text-slate-700">
          Bricker Billy · Data sourced from BrickLink · All values in CAD
        </footer>
      </main>

      {/* ── Ad Modal ── */}
      {selectedSet && (
        <AdModal set={selectedSet} onClose={() => setSelectedSet(null)} />
      )}

      {/* Rendered after the signal dropdowns so it opens on top of the page */}
      {blTarget && (
        <AddToBrickLinkModal
          set={blTarget}
          copies={sets.filter((s) => s.set_id === blTarget.set_id && s.condition === blTarget.condition).length}
          onListed={(qty) => markListedOnBrickLink(blTarget, qty)}
          onClose={() => setBlTarget(null)}
        />
      )}

      {showBulkList && <BulkListSetsModal sets={sets} onListed={markManyListedOnBrickLink} onClose={() => setShowBulkList(false)} />}
      {showSales && <SalesReportModal soldSets={soldSets} stock={sets} onClose={() => setShowSales(false)} />}
      {showStoreCheck && <StoreCheckModal onClose={() => setShowStoreCheck(false)} />}
      {showMessageHelper && <MessageHelperModal sets={sets} onClose={() => setShowMessageHelper(false)} />}

      {/* ── Sold Modal ── */}
      {sellTarget && (
        <SoldModal
          set={sellTarget}
          onClose={() => setSellTarget(null)}
          onConfirm={handleMarkSold}
        />
      )}

      {/* ── Loose Parts Modal ── */}
      {showLooseParts && (
        <LoosePartsModal
          stock={looseParts.stock}
          update={looseParts.update}
          status={looseParts.status}
          onAddFigureToWanted={handleAddFigureToWanted}
          onAddFigureToInventory={handleAddFigureToInventory}
          onClose={() => setShowLooseParts(false)}
        />
      )}

      {/* ── Used Parts Modal ── */}
      {showUsage && <UsageModal onClose={() => setShowUsage(false)} />}
      {showUsedParts && (
        <UsedPartsModal
          sets={usedParts.sets}
          update={usedParts.update}
          status={usedParts.status}
          onClose={() => setShowUsedParts(false)}
        />
      )}

      {/* ── Manual Entry Modal ── */}
      {showManualModal && (
        <ManualEntryModal
          onClose={() => setShowManualModal(false)}
          onAdd={handleAddManualBatch}
          onAddUsedSets={(added) => usedParts.update((all) => [...added, ...all])}
          onPartOut={(lots) => looseParts.update((all) => addLots(all, lots))}
          onLooseUpdate={looseParts.update}
          onConnectToken={() => setShowTokenModal(true)}
          hasGhToken={Boolean(ghToken)}
          existingSets={sets}
          looseStock={looseParts.stock}
        />
      )}

      {/* ── Estimator Modal ── */}
      {showEstimator && <EstimatorModal onClose={() => setShowEstimator(false)} />}
      {showOrders && <OrdersModal onClose={() => setShowOrders(false)} themes={themeBySetNumber} />}
      {showFind && <FindModal onClose={() => setShowFind(false)} themes={themeBySetNumber} />}
      {shippingView === "postage" && <PostageModal onClose={() => setShippingView(null)} />}
      {shippingView === "stamps" && <StampInventoryModal onClose={() => setShippingView(null)} />}

      {/* ── GitHub Token Modal ── */}
      {showTokenModal && (
        <GitHubTokenModal
          onClose={() => setShowTokenModal(false)}
          onConnect={handleGhConnect}
        />
      )}

      {labelsView && (
        <Suspense fallback={<div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 text-white">Loading label tools…</div>}>
          {labelsView === "sets" ? (
            <SetLabelsModal onClose={() => setLabelsView(null)} sets={sets} usedSets={usedParts.sets} />
          ) : (
            <ShippingLabelsModal key={labelsView} initialTab={labelsView} onClose={() => setLabelsView(null)} />
          )}
        </Suspense>
      )}
    </div>
  );
}
