// Pure calculation helpers. Mirrors the Google Sheet formulas:
//   Price       = Qty x (Cost marked up by its tier) + Shipping   (can be overridden; default tier is Cost x 1.85)
//   Deposit     = Price x 50%, rounded to whole dollars    (can be overridden)
//   Profit      = Price - Qty x Cost - Shipping
//   Balance due = Price - Deposit   (0 once marked "paid in full")
//   Order age   = days since Date ordered
// Dashboard totals leave out Declined orders, same as the sheet.
(function (root) {
  const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
  const num = (v) => {
    if (typeof v === 'number') return v;
    const n = parseFloat(String(v || '').replace(/[$,\s]/g, ''));
    return isNaN(n) ? 0 : n;
  };

  // Markup tiers: [{ upTo: 20, type: 'x', value: 2.5 }, { upTo: null, type: 'x', value: 1.85 }]
  // upTo = highest unit cost the tier covers (null = everything above). type 'x' multiplies cost, '+' adds dollars.
  function tiersOf(s) {
    const t = Array.isArray(s.markupTiers) && s.markupTiers.length ? s.markupTiers : [{ upTo: null, type: 'x', value: s.markup || 1.85 }];
    return t.slice().sort((a, b) => (a.upTo == null ? Infinity : a.upTo) - (b.upTo == null ? Infinity : b.upTo));
  }
  function tierFor(cost, s) {
    const c = num(cost);
    const t = tiersOf(s);
    return t.find((x) => x.upTo == null || c <= num(x.upTo)) || t[t.length - 1];
  }
  function unitPrice(cost, s) {
    const t = tierFor(cost, s); const c = num(cost);
    return t.type === '+' ? c + num(t.value) : c * num(t.value);
  }
  function tierLabel(t) {
    return t.type === '+' ? `cost + $${num(t.value).toFixed(2)}` : `cost × ${num(t.value)}`;
  }
  function suggestedPrice(o, s) {
    return r2((num(o.qty) || 1) * unitPrice(o.cost, s) + num(o.shipping));
  }
  function suggestedDeposit(price, s) {
    return Math.round(num(price) * s.depositPct);
  }
  function profit(o) {
    return r2(num(o.price) - (num(o.qty) || 1) * num(o.cost) - num(o.shipping));
  }
  function balanceDue(o) {
    if (o.paidInFull || o.status === 'Declined') return 0;
    return r2(num(o.price) - num(o.deposit));
  }
  function orderAge(o, today) {
    if (!o.dateOrdered) return null;
    const t = today ? new Date(today) : new Date();
    const d = new Date(o.dateOrdered + 'T00:00:00');
    const t0 = new Date(t.getFullYear(), t.getMonth(), t.getDate());
    return Math.round((t0 - d) / 86400000);
  }
  function yearOf(o) {
    return o.year || (o.dateOrdered ? Number(o.dateOrdered.slice(0, 4)) : null);
  }
  const normName = (n) => String(n || '').trim().replace(/\s+/g, ' ').toLowerCase();
  const titleCase = (n) => normName(n).replace(/\b\w/g, (c) => c.toUpperCase());

  function stats(orders) {
    const all = orders;
    const live = orders.filter((o) => o.status !== 'Declined');
    const sum = (arr, f) => r2(arr.reduce((a, o) => a + f(o), 0));
    const group = (arr, keyFn) => {
      const m = new Map();
      for (const o of arr) {
        const k = keyFn(o);
        if (!m.has(k)) m.set(k, []);
        m.get(k).push(o);
      }
      return m;
    };
    const statusCounts = {};
    for (const o of all) statusCounts[o.status || '(none)'] = (statusCounts[o.status || '(none)'] || 0) + 1;

    const byYear = [...group(live, yearOf)].map(([year, os]) => ({
      year, orders: os.length, revenue: sum(os, (o) => num(o.price)), profit: sum(os, profit),
    })).sort((a, b) => (a.year || 0) - (b.year || 0));

    const byDistributor = [...group(live, (o) => o.distributor || '(none)')].map(([name, os]) => {
      const p = sum(os, profit);
      return { name, orders: os.length, revenue: sum(os, (o) => num(o.price)), profit: p, perOrder: r2(p / os.length) };
    }).sort((a, b) => a.name.localeCompare(b.name));

    const byCustomer = [...group(live, (o) => normName(o.customer))].map(([k, os]) => ({
      name: titleCase(k), orders: os.length, revenue: sum(os, (o) => num(o.price)), profit: sum(os, profit),
      balance: sum(os, balanceDue),
    })).sort((a, b) => b.revenue - a.revenue);

    return {
      totalRevenue: sum(live, (o) => num(o.price)),
      totalProfit: sum(live, profit),
      totalOrders: all.length,
      outstanding: sum(live, balanceDue),
      depositsHeld: sum(live.filter((o) => !o.paidInFull && ['Ordered', 'Arrived', 'On-hold'].includes(o.status)), (o) => num(o.deposit)),
      statusCounts, byYear, byDistributor, byCustomer,
    };
  }

  const api = { r2, num, tiersOf, tierFor, unitPrice, tierLabel, suggestedPrice, suggestedDeposit, profit, balanceDue, orderAge, yearOf, normName, titleCase, stats };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Calc = api;
})(typeof window !== 'undefined' ? window : globalThis);
