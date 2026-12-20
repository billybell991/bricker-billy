import { ExternalLink } from "lucide-react";
import { inventoryLotUrl } from "./blListing.js";
import { itemCatalogUrl } from "./usedParts.js";

// Links out to BrickLink and Rebrickable, so every screen can jump straight to the real page.

const LETTER = { PART: "P", MINIFIG: "M", SET: "S", P: "P", M: "M", S: "S" };

export const MESSAGES_URL = "https://www.bricklink.com/myMsg.asp";
export const ORDERS_URL = "https://www.bricklink.com/orderReceived.asp";

/** The buyer-facing order page, where you can read and answer the buyer's messages. */
export const orderUrl = (orderId) => `https://www.bricklink.com/orderDetail.asp?ID=${encodeURIComponent(orderId)}`;

/** BrickLink catalog page for { type (P/M/S or PART/MINIFIG/SET), item_no, color_id }, or null for other kinds. */
export const catalogUrl = (item) => {
  const type = LETTER[item?.type];
  return type && item.item_no ? itemCatalogUrl({ type, item_no: item.item_no, color_id: item.color_id }) : null;
};

export const rebrickableSetUrl = (setNo) => {
  const no = String(setNo || "").trim();
  return /^\d+(-\d+)?$/.test(no) ? `https://rebrickable.com/sets/${/-\d+$/.test(no) ? no : `${no}-1`}/` : null;
};

/** Store lot pages for one stock entry from /api/bl-inventory: { lot: { N, U }, ids: [...] (sets) }. */
export function storeLotLinks(have) {
  const links = [];
  if (have?.lot?.N) links.push({ label: "My lot (new)", href: inventoryLotUrl(have.lot.N) });
  if (have?.lot?.U) links.push({ label: "My lot (used)", href: inventoryLotUrl(have.lot.U) });
  return links;
}

/** A row of small link chips. links: [{ label, href }]; empty and null entries are skipped. */
export function LinkChips({ links, className = "" }) {
  const shown = (links || []).filter((l) => l?.href);
  if (!shown.length) return null;
  return (
    <span className={`flex flex-wrap gap-1.5 ${className}`}>
      {shown.map((l) => (
        <a
          key={l.label}
          href={l.href}
          target="_blank"
          rel="noopener noreferrer"
          onClick={(e) => e.stopPropagation()}
          className="inline-flex items-center gap-1 text-[11px] font-bold text-sky-300 hover:text-sky-100 bg-sky-500/10 hover:bg-sky-500/20 border border-sky-500/20 rounded-md px-1.5 py-0.5"
        >
          {l.label} <ExternalLink size={9} />
        </a>
      ))}
    </span>
  );
}
