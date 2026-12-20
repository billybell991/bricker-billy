// Sales report maths: BrickLink order totals by month, and what sold sets really returned compared with what the stock is predicted to.

const round2 = (n) => Math.round(n * 100) / 100;
export const monthKey = (iso) => String(iso || "").slice(0, 7);

/** The last `count` months ending at `now`, oldest first, each with order, item and money totals (empty months included). */
export function monthlySales(orders, count = 12, now = new Date()) {
  const months = [];
  for (let i = count - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    months.push({ month: d.toISOString().slice(0, 7), orders: 0, items: 0, subtotal: 0, shipping: 0, total: 0 });
  }
  const byMonth = new Map(months.map((m) => [m.month, m]));
  for (const o of orders || []) {
    const m = byMonth.get(monthKey(o.date));
    if (!m) continue;
    m.orders += 1;
    m.items += o.items;
    m.subtotal += o.subtotal;
    m.shipping += o.shipping;
    m.total += o.total;
  }
  for (const m of months) for (const k of ["subtotal", "shipping", "total"]) m[k] = round2(m[k]);
  return months;
}

export function salesTotals(months, feePct = 0) {
  const sum = (k) => round2(months.reduce((a, m) => a + m[k], 0));
  const orders = months.reduce((a, m) => a + m.orders, 0);
  const subtotal = sum("subtotal");
  return {
    orders,
    items: months.reduce((a, m) => a + m.items, 0),
    subtotal,
    shipping: sum("shipping"),
    total: sum("total"),
    average: orders ? round2(sum("total") / orders) : 0,
    fees: round2((subtotal * (Number(feePct) || 0)) / 100),
  };
}

/**
 * Per theme: sets sold (with realized return) next to sets still in stock (with predicted return), most sold first.
 * Return is profit over cost, and only counts sets with a known cost.
 */
export function themeReturns(soldSets, stock) {
  const rows = new Map();
  const row = (theme) => {
    const key = theme || "No theme";
    if (!rows.has(key)) rows.set(key, { theme: key, sold: 0, soldCost: 0, soldProfit: 0, stock: 0, stockCost: 0, stockProfit: 0 });
    return rows.get(key);
  };
  for (const s of soldSets || []) {
    const r = row(s.theme);
    r.sold += 1;
    if (s.cost > 0) {
      r.soldCost += s.cost;
      r.soldProfit += (s.sold_for || 0) - s.cost;
    }
  }
  for (const s of stock || []) {
    const r = row(s.theme);
    r.stock += 1;
    if (s.cost > 0 && s.current_value > 0) {
      r.stockCost += s.cost;
      r.stockProfit += s.current_value - s.cost;
    }
  }
  const pct = (profit, cost) => (cost > 0 ? Math.round((profit / cost) * 100) : null);
  return [...rows.values()]
    .map((r) => ({ ...r, realized: pct(r.soldProfit, r.soldCost), predicted: pct(r.stockProfit, r.stockCost), soldProfit: round2(r.soldProfit) }))
    .sort((a, b) => b.sold - a.sold || b.stock - a.stock || a.theme.localeCompare(b.theme));
}

export function soldTotals(soldSets) {
  let cost = 0;
  let profit = 0;
  let revenue = 0;
  for (const s of soldSets || []) {
    revenue += s.sold_for || 0;
    if (s.cost > 0) {
      cost += s.cost;
      profit += (s.sold_for || 0) - s.cost;
    }
  }
  return { count: (soldSets || []).length, revenue: round2(revenue), profit: round2(profit), realized: cost > 0 ? Math.round((profit / cost) * 100) : null };
}
