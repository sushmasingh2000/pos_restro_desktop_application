import { apiConnectorPost } from "./APIConnector";
import { endpoint } from "./APIRoutes";
import { getAppMode } from "./appMode";

// Bill screen ke items server ki pehchaan wale roop me. Kisi item ki id na ho to
// jaanch nahi ho sakti (null).
export const seenItems = (items) =>
  items.length && items.every((i) => i.id != null)
    ? items.map((i) => ({ menu_id: i.id, price: i.price, quantity: i.qty }))
    : null;

// Doosre phone / computer ne order badla ho to uske taaze items, warna null.
// Offline me, ya server jawab na de to null — bill pehle ki tarah banta hai.
export const fetchChangedItems = async (orderId, items) => {
  const seen = seenItems(items);
  if (!orderId || !seen || getAppMode() === "offline") return null;
  const res = await apiConnectorPost(endpoint.order_items_check_api, { orderId, items: seen });
  return res?.data?.success && res.data.changed ? res.data.items : null;
};

// Server ke items → bill ke items. Jo item pehle se screen par tha uski tax / charge
// ki jaankari wahi rehti hai, sirf qty / remark naya aata hai.
export const toBillItems = (rows, current) =>
  rows.map((r) => {
    const price = parseFloat(r.dg07_price || 0);
    const old = current.find(
      (i) =>
        String(i.id) === String(r.dg07_menu_id) &&
        i.dg09_name === r.dg07_menu_name_snapshot &&
        Math.abs(Number(i.price) - price) < 0.005
    );
    const isOffer = /\(OFFER\)$/.test(r.dg07_menu_name_snapshot || ""); // offer price = aakhri price
    return {
      ...(old || {
        id: r.dg07_menu_id,
        dg09_name: r.dg07_menu_name_snapshot,
        price,
        basePrice: isOffer ? price : parseFloat(r.dg09_price || price),
        tax_group_id: isOffer ? null : r.dg09_tax_group_id || null,
        dg09_apply_charges: r.dg09_apply_charges,
        dg09_apply_discount: r.dg09_apply_discount,
        category_id: r.dg09_category_id,
        isOfferItem: isOffer,
      }),
      qty: Number(r.dg07_quantity || 0),
      qtyRemark: r.dg07_item_remark || "",
      globalRemark: r.dg07_global_remark || "",
      predefinedRemarks: r.dg07_predefined_remark ? r.dg07_predefined_remark.split(", ").filter(Boolean) : [],
    };
  });
