import { MapPin } from "lucide-react";
import { describeLocation, locate } from "../lib/locations.js";

const TYPES = { P: "PART", M: "MINIFIG", S: "SET", PART: "PART", MINIFIG: "MINIFIG", SET: "SET" };

/** Where an item is kept. item: { type (P/M/S or PART/MINIFIG/SET), item_no, color_id, color_name, condition (N/U), remarks }. Shows nothing when unknown. */
export function LocationTag({ item, themes, className = "" }) {
  const type = TYPES[item.type];
  if (!type || !item.item_no) return null;
  const loc = locate({ ...item, type, remarks: item.remarks || "" }, { themes });
  if (loc.source === "unmapped" && !loc.spot) return null;
  return (
    <span className={`inline-flex items-center gap-1 text-[11px] text-amber-300 ${className}`} title="Where it is in your lego room">
      <MapPin size={11} className="shrink-0" />
      {describeLocation(loc)}
    </span>
  );
}
