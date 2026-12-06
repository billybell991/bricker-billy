// Listing price = a fixed percentage of the BrickLink 6-month average sold price (a slight undercut).
// Market value itself stays untouched: ROI, sell signals and portfolio totals are based on it.
export const LIST_PRICE_PCT = 90;

// Never rounds a real price down to nothing: BrickLink's smallest price is a cent.
export function listPrice(marketValue, pct = LIST_PRICE_PCT) {
  const value = Number(marketValue) || 0;
  if (value <= 0) return 0;
  return Math.max(0.01, Math.round(value * pct) / 100);
}
