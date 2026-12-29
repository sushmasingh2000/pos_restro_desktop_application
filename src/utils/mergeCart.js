// Ek hi table par do device: doosre device ne order badal diya ho to uske naye
// items ke upar sirf IS staff ke kiye badlav (jode / hataye / qty) lagao.
const keyOf = (i) => `${i.id}|${i.dg09_name}`;
const qtyMap = (items = []) => {
  const map = {};
  items.forEach((i) => { map[keyOf(i)] = (map[keyOf(i)] || 0) + (Number(i.qty) || 0); });
  return map;
};
const remarkOf = (i) => JSON.stringify([i?.qtyRemark || "", i?.globalRemark || "", i?.predefinedRemarks || []]);

// latest = server par abhi ka order, mine = screen ka cart, base = screen par
// khulte / pichhle save ke waqt ka order
export const mergeCart = (latest, mine, base) => {
  const left = {}; // is staff ka badlav, item wise
  const mineQty = qtyMap(mine);
  const baseQty = qtyMap(base);
  Object.keys({ ...mineQty, ...baseQty }).forEach((k) => { left[k] = (mineQty[k] || 0) - (baseQty[k] || 0); });

  const merged = [];
  latest.forEach((item) => {
    const k = keyOf(item);
    const qty = Number(item.qty) + (left[k] || 0);
    left[k] = Math.min(qty, 0); // ek line se zyada ghatana ho to agli wahi line se ghate
    if (qty <= 0) return;
    const my = mine.find((i) => keyOf(i) === k);
    const old = base.find((i) => keyOf(i) === k);
    const remarkChanged = my && remarkOf(my) !== remarkOf(old);
    merged.push({
      ...item,
      qty,
      ...(remarkChanged
        ? { qtyRemark: my.qtyRemark, globalRemark: my.globalRemark, predefinedRemarks: my.predefinedRemarks }
        : {}),
    });
  });
  mine.forEach((item) => {
    const k = keyOf(item);
    if (left[k] > 0) {
      merged.push({ ...item, qty: left[k] });
      left[k] = 0;
    }
  });
  return merged;
};

// `sent` = bheja hua cart jiska jawab net atakne se nahi aaya. Wo server par
// pahunch chuka ho to wahi base hai, warna apne hi items double jud jaate.
export const pickBase = (latest, base, sentCarts = []) => {
  const have = qtyMap(latest);
  const reached = [...sentCarts].reverse().find((cart) =>
    Object.entries(qtyMap(cart)).every(([k, qty]) => (have[k] || 0) >= qty)
  );
  return reached || base;
};
