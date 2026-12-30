
import { Edit, Person } from "@mui/icons-material";
import React, { useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { apiConnectorGet, apiConnectorPost } from "../../utils/APIConnector";
import { endpoint } from "../../utils/APIRoutes";
import { useQuery, useQueryClient } from "react-query";
import { useEffect } from "react";
import toast from "react-hot-toast";
import CancelOrderModal, { useCancelRequestStatus } from "./Cancel";
import AddQtyRemarkModal from "./AddQtyRemark";
import KOTPrintSlip from "./KOTPrintSlip";
import PosTab from "../Layout/PosTab";
import { Col } from "react-bootstrap";
import Row from 'react-bootstrap/Row';
import ItemOptionsModal from "./ItemOptionsModal";
import { domain } from "../../domain";
import { mergeCart, pickBase } from "../../utils/mergeCart";
import { getStaffName } from "../../utils/staffSession";

function formatReceiptDateTime() {
  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const dd = String(now.getDate()).padStart(2, "0");
  const hh = String(now.getHours()).padStart(2, "0");
  const min = String(now.getMinutes()).padStart(2, "0");
  const ss = String(now.getSeconds()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}, ${hh}:${min}:${ss}`;
}

// Table ke naam aur item options bahut kam badalte hain — POS har baar kholne pe
// inhe dobara server se na mangwao. Module-level cache 5 min tak chalta hai
// (page reload / app restart pe apne aap fresh).
const POS_STATIC_TTL = 5 * 60 * 1000;
// Cache login token se bandha hai — dusra user/branch login kare to purana cache
// kabhi use nahi hota.
let tableNameMapCache = { map: null, at: 0, key: null };
let optionsBulkCache = { map: null, at: 0, key: null };
const cacheKey = () => localStorage.getItem("token");
const cacheFresh = (c) => !!c.map && c.key === cacheKey() && Date.now() - c.at < POS_STATIC_TTL;

// Cart ka ek chhota "fingerprint". Isse pata chalta hai ki screen par jo
// items hain wahi DB me bhi save hain ya nahi.
//
// Zaroorat kyun padi: "View Bill" sirf itna dekhta tha ki koi order save
// hua tha ya nahi (savedOrderId). Ek baar order save ho gaya, uske baad
// staff cart me item add/edit karke bina Save kiye bill khol leta tha. Tab
// screen aur print to naye items se bante the (Bill.js location.state ke
// orderItems se sab calculate karta hai), par DB me bill purane items se
// banta tha — kyunki backend ka sp_generate_bill totals khud
// dg07_order_items se nikalta hai aur frontend ka bheja total ignore karta
// hai. Isi se total aur return amount alag-alag aa jaate the.
//
// Sirf wahi fields jo bill ke amount par asar daalte hain. Remark badalne
// se bill nahi badalta, to usse bewajah block nahi karte.
// price ko 2 decimal par fix karte hain: cart me price jod-ghata ke banti
// hai (basePrice + option ka extra) to kabhi-kabhi 99.50000000000001 jaisi
// float noise aa jaati hai, jabki DB DECIMAL(10,2) me 99.50 rakhta hai.
// Bina fix kiye wo noise "items badal gaye" lagti.
const itemsSignature = (items = []) =>
  items
    .map(
      (i) =>
        `${String(i.id)}:${Number(i.qty) || 0}:${(Number(i.price) || 0).toFixed(2)}`
    )
    .sort()
    .join("|");

// Server ko bheje jane wale items
const toRequestItems = (items) =>
  items.map((item) => ({
    menu_id: item.id,
    menu_name: item.dg09_name,
    quantity: item.qty,
    price: item.price,
    qtyRemark: item.qtyRemark || "",
    globalRemark: item.globalRemark || "",
    predefinedRemarks: item.predefinedRemarks || [],
  }));

const POS = () => {
  const location = useLocation();
  const { type } = useParams();
  const table = location.state?.table;
  const editingOrder = location.state?.editingOrder;
  const clickReady = React.useRef(false);
  // Per-menu-item option groups rarely change mid-shift — cache them so
  // clicking the same item again (very common — same drink ordered many
  // times a day) skips the network round-trip and adds instantly.
  const itemOptionsCache = React.useRef({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showOptionsModal, setShowOptionsModal] = useState(false);
  const [optionItem, setOptionItem] = useState(null);
  const [showCancelModal, setShowCancelModal] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState("All");
  const [orderItems, setOrderItems] = useState([]);
  const [showModal, setShowModal] = useState(false);
  const [address, setAddress] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [modifyMode, setModifyMode] = useState(false);
  const [tableNameMap, setTableNameMap] = useState({});
  const [showQtyModal, setShowQtyModal] = useState(false);
  const [selectedItem, setSelectedItem] = useState(null);
  const [savedOrderId, setSavedOrderId] = useState(null);

  // Naye order ka pakka number (clientRef). "Save KOT" ka jawab net atakne se
  // na aaye aur staff dobara Save dabaye, to wahi number jaata hai — live
  // naya order banane ki jagah wahi pehla order update karta hai (double nahi).
  // Table / type / customer badle ya cart khaali ho to naya number.
  const newOrderRef = React.useRef(null);
  const newOrderRefReused = React.useRef(false); // number "atke order" se aaya?

  // "Atka hua" order yaad rakhna: Save ka jawab hi nahi aaya (net gaya) to
  // pata nahi live par bana ya nahi. Staff screen badal ke (ya offline mode
  // me) wahi table/customer ka order dobara daale, to wahi number bhejo —
  // live / sync usse pehla order pehchan ke usi ko update karte hain (double nahi).
  const UNCERTAIN_KEY = "uncertain_new_orders";
  const UNCERTAIN_TTL_MS = 3 * 60 * 60 * 1000;
  const uncertainKey = () =>
    type === "dine-in" ? `dine-in|${table || ""}` : `${type}|${(customerPhone || "").trim()}`;
  const readUncertain = () => {
    try {
      const all = JSON.parse(localStorage.getItem(UNCERTAIN_KEY) || "{}");
      const now = Date.now();
      Object.keys(all).forEach((k) => { if (!all[k]?.at || now - all[k].at > UNCERTAIN_TTL_MS) delete all[k]; });
      return all;
    } catch (_) {
      return {};
    }
  };
  // Cart ki pehchaan (item x qty). Takeaway/delivery me key sirf phone hai —
  // bina phone wale do alag walk-in ki key ek hi ("take-away|") hoti, to
  // doosre customer ka order pehle wale atke order ke items mita deta. Ab atka
  // number tabhi dobara lagta hai jab cart bhi wahi ho (yani wahi order dobara).
  const cartSig = () =>
    orderItems.map((i) => `${i.id}x${i.qty}`).sort().join(",");
  const rememberUncertain = (ref, key = uncertainKey(), sig = cartSig()) => {
    const all = readUncertain();
    all[key] = { ref, sig, at: Date.now() };
    localStorage.setItem(UNCERTAIN_KEY, JSON.stringify(all));
  };
  const forgetUncertain = () => {
    const all = readUncertain();
    delete all[uncertainKey()];
    localStorage.setItem(UNCERTAIN_KEY, JSON.stringify(all));
  };

  const getNewOrderRef = () => {
    if (!newOrderRef.current) {
      const entry = readUncertain()[uncertainKey()];
      const saved = entry?.ref;
      const sameCart = type === "dine-in" || entry?.sig === cartSig(); // dine-in: table ka order waise bhi ek hi
      if (saved && /^[a-f0-9]{40}$/.test(saved) && sameCart) {
        newOrderRef.current = saved;
        newOrderRefReused.current = true;
      } else {
        newOrderRefReused.current = false;
        const bytes = new Uint8Array(20);
        window.crypto.getRandomValues(bytes);
        newOrderRef.current = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
      }
    }
    return newOrderRef.current;
  };
  const cancelRequestPending = useCancelRequestStatus(savedOrderId) === "pending";
  // Cancel request admin ke paas pending hai → jab tak approve/reject na ho,
  // order me koi badlav nahi (item add/remove, qty, KOT update, bill).
  const blockIfCancelPending = () => {
    if (!cancelRequestPending) return false;
    toast.error("Cancel request pending — the order cannot be edited until the admin approves or rejects it", { id: "cancel-pending" });
    return true;
  };
  const [existingBillId, setExistingBillId] = useState(null);
  const [existingBillNo, setExistingBillNo] = useState(null);
  const [allOrders, setAllOrders] = useState([]);
  const [activeOrderIndex, setActiveOrderIndex] = useState(0);
  const [kotPrintData, setKotPrintData] = useState(null);
  const [searchTerm, setSearchTerm] = useState("");
  const [previousItems, setPreviousItems] = useState([]);
  // Last save / load ke waqt cart kaisa tha. previousItems se kaam nahi
  // chalta — wo sirf tab update hota hai jab naye item add hue ho
  // (`if (!isReprint)` neeche), to qty GHATAKE save karne par wo purana hi
  // reh jaata aur cart hamesha "unsaved" lagta.
  const [savedItemsSig, setSavedItemsSig] = useState("");
  // Order screen par khulte / pichhle save ke waqt ke items. Save ke saath jaate
  // hain, taaki doosre device ne beech me order badla ho to server pakad le.
  const baseItems = React.useRef([]);
  // Wo save jinka jawab nahi aaya (net / server) — pahunche ya nahi, pata nahi
  const unconfirmedCarts = React.useRef([]);
  const markSaved = (items) => {
    setSavedItemsSig(itemsSignature(items));
    baseItems.current = items;
    unconfirmedCarts.current = [];
  };
  const [currentOrderStatus, setCurrentOrderStatus] = useState("");



  const navigate = useNavigate();
  const client = useQueryClient();

  // Ghost-click guard: ignore menu clicks for 500ms after page mounts
  useEffect(() => {
    clickReady.current = false;
    const t = setTimeout(() => { clickReady.current = true; }, 800);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    setSelectedCategory("All");
  }, [type]);

  // ── Fetch tables ──────────────────────────────────────────
  useEffect(() => {
    const fetchTables = async () => {
      if (cacheFresh(tableNameMapCache)) {
        setTableNameMap(tableNameMapCache.map);
        return;
      }
      try {
        const res = await apiConnectorPost(endpoint.table_branch_api);
        const tables = res?.data?.result || [];
        const map = {};
        tables.forEach((t) => { map[t.dg05_table_id] = t.dg05_table_name; });
        // Sirf tab cache karo jab asli response aaya ho (fail pe khaali map nahi)
        if (res?.data?.success && tables.length) tableNameMapCache = { map, at: Date.now(), key: cacheKey() };
        setTableNameMap(map);
      } catch (err) {
        console.error("Error fetching tables:", err);
      }
    };
    fetchTables();
  }, []);

  const currentDateTime = new Date().toLocaleString("en-IN");

  // ── Fetch menu ────────────────────────────────────────────
  const { data } = useQuery(
    ["getMenuByBranch"],
    async () => {
      const res = await apiConnectorPost(endpoint.menu_branch_api);
      // apiConnectorPost network/server error ko throw nahi karta (sirf {msg}
      // return karta hai), to react-query use "success" maan ke cache kar leta
      // tha — offline mein local backend ek baar bhi late/fail hua to khaali
      // menu reload tak atka rehta tha. Fail ko throw karo taaki retry ho aur
      // bad response cache na ho.
      if (!res?.data?.success) throw new Error(res?.data?.message || res?.msg || "Menu fetch failed");
      return res;
    },
    {
      // Sirf tab dobara fetch karo jab cached data hi na ho (pehle jaisa behaviour)
      refetchOnMount: (query) => !query.state.data,
      refetchOnWindowFocus: false,
      retry: 3,
      retryDelay: 1000,
    }
  );
  const currentOrder = allOrders[activeOrderIndex];

  const categories = React.useMemo(() => data?.data?.result?.categories || [], [data]);
  const itemsData = React.useMemo(() => data?.data?.result?.menus || [], [data]);

  // Offline cache is user ke branch ke liye kabhi bana hi nahi (net jaane se
  // pehle kabhi online login/cache nahi hua) — blank screen ka matlab saaf bolo.
  useEffect(() => {
    if (data?.data?.offline && categories.length === 0 && itemsData.length === 0) {
      toast.error("Offline menu not available yet. Connect to the internet once and go online to download it.", { id: "offline-menu-empty" });
    }
  }, [data, categories.length, itemsData.length]);

  // ── Active item-specific offers (e.g. "Cappuccino @ ₹79 today") ──
  // Automatic — no coupon code needed. Backend already filters by
  // day/date/time and business+branch, so whatever comes back here is
  // valid right now for this outlet.
  const { data: offersData } = useQuery(
    ["activeOffers"],
    () => apiConnectorGet(endpoint.active_offers_api),
    { refetchOnWindowFocus: false, retry: false, staleTime: 5 * 60 * 1000 }
  );
  const offerByMenuId = React.useMemo(() => {
    const offers = offersData?.data?.result || [];
    const map = {};
    const categoryOffers = [];
    const ownPrice = (menuId) => {
      const item = itemsData.find((m) => m.dg09_menu_id === menuId);
      if (!item) return null;
      return item.dg09_tax_group_id
        ? parseFloat(item.dg09_amount_after_tax)
        : parseFloat(item.dg09_price);
    };
    offers.forEach((o) => {
      if (!o.dg037_menu_id && !o.dg037_category_id) return;
      const amount = parseFloat(o.dg037_offer_price || 0);
      const pct = parseFloat(o.dg037_offer_price_pct || 0);
      if (o.dg037_offer_type === "ItemPrice" && o.dg037_menu_id) {
        map[o.dg037_menu_id] = { price: amount, name: o.dg037_offer_name };
      } else if (o.dg037_offer_type === "ItemFlatDiscount" && o.dg037_menu_id) {
        const base = ownPrice(o.dg037_menu_id);
        if (base != null) map[o.dg037_menu_id] = { price: Math.max(base - amount, 0), name: o.dg037_offer_name };
      } else if (o.dg037_offer_type === "ItemPercentDiscount" && o.dg037_menu_id) {
        const base = ownPrice(o.dg037_menu_id);
        if (base != null) map[o.dg037_menu_id] = { price: Math.max(base * (1 - pct / 100), 0), name: o.dg037_offer_name };
      } else if (
        ["CategoryDiscount", "CategoryPercentDiscount", "CategoryFixedPrice"].includes(o.dg037_offer_type) &&
        o.dg037_category_id
      ) {
        categoryOffers.push({
          mode: o.dg037_offer_type,
          amount, pct,
          name: o.dg037_offer_name,
          menuIds: o.menu_ids || [],
        });
      }
    });
    // Category-wide offers — apply to every item in the category (skip
    // items that already have a more specific item-level offer).
    categoryOffers.forEach((co) => {
      co.menuIds.forEach((menuId) => {
        if (map[menuId]) return;
        if (co.mode === "CategoryFixedPrice") {
          map[menuId] = { price: co.amount, name: co.name };
          return;
        }
        const base = ownPrice(menuId);
        if (base == null) return;
        const price = co.mode === "CategoryPercentDiscount"
          ? base * (1 - co.pct / 100)
          : base - co.amount;
        map[menuId] = { price: Math.max(price, 0), name: co.name };
      });
    });
    return map;
  }, [offersData, itemsData]);

  const filteredItems = React.useMemo(() => {
    if (!itemsData || itemsData.length === 0) return [];
    // search karte waqt category select ho ya na ho, pura menu search ho
    if (searchTerm.trim() !== "") {
      return itemsData.filter((item) =>
        item.dg09_name.toLowerCase().includes(searchTerm.toLowerCase())
      );
    }
    let items = itemsData;
    // category filter — sirf tab lagega jab search khali ho
    if (selectedCategory !== "All") {
      const category = categories.find(
        (cat) => cat.dg08_category_name === selectedCategory
      );
      if (category) {
        items = items.filter(
          (item) => item.dg09_category_id === category.dg08_category_id
        );
      }
    }
    return items;
  }, [selectedCategory, itemsData, categories, searchTerm]);

  const { data: orderData, isFetching: orderFetching } = useQuery(
    ["getOrdersByTable", table],
    () => apiConnectorPost(endpoint.get_orders_by_table_api, { tableId: table }),
    // cacheTime 0 — table close hone ke baad purana cached order (items + bill id)
    // dobara table kholne pe flash hokar screen pe atak jata tha. Hamesha fresh lo.
    { enabled: !!table && type === "dine-in", cacheTime: 0 }
  );

  // Item options ko ek hi bulk request me background me cache kar lo. Warna har
  // item ke pehle click pe addToOrder network call ka wait karta hai. Per-item
  // prefetch bade menu (100+ items) pe server ko requests se bhar deta tha, isliye
  // sirf ek request, aur wo bhi table ka order aane ke baad.
  useEffect(() => {
    if (!itemsData.length || orderFetching) return;
    let cancelled = false;
    (async () => {
      try {
        let map;
        if (cacheFresh(optionsBulkCache)) {
          map = optionsBulkCache.map;
        } else {
          const res = await apiConnectorGet(endpoint.item_options_pos_bulk_api);
          if (!res?.data?.success || !res.data.result || typeof res.data.result !== "object") return;
          map = res.data.result;
          optionsBulkCache = { map, at: Date.now(), key: cacheKey() };
        }
        if (cancelled) return;
        itemsData.forEach((m) => {
          if (itemOptionsCache.current[m.dg09_menu_id] === undefined) {
            itemOptionsCache.current[m.dg09_menu_id] = map[m.dg09_menu_id] || [];
          }
        });
      } catch (e) { /* click pe per-item call chalega */ }
    })();
    return () => { cancelled = true; };
  }, [data, orderFetching, itemsData]);

  useEffect(() => {
    const items = editingOrder?.items || [];
    setPreviousItems(items);
    markSaved(items);
    setAllOrders(editingOrder ? [editingOrder] : []);
    setOrderItems(items);
    setSavedOrderId(editingOrder?.orderId || null);
    setExistingBillId(editingOrder?.billId || null);
    setExistingBillNo(editingOrder?.billNo || null);
    setActiveOrderIndex(0);
    setCustomerName(editingOrder?.customerName || "");
    setCustomerPhone(editingOrder?.customerPhone || "");
    setAddress(editingOrder?.customerAddress || "");
    setCurrentOrderStatus(editingOrder?.status || "");
  }, [type, editingOrder]);

  useEffect(() => {
    if (!editingOrder || itemsData.length === 0) return;

    const addMenuMetadata = (orderItem) => {
      const menuItem = itemsData.find(
        (item) => String(item.dg09_menu_id) === String(orderItem.id)
      );
      if (!menuItem) return orderItem;

      return {
        ...orderItem,
        tax_group_id: menuItem.dg09_tax_group_id || orderItem.tax_group_id || null,
        basePrice: Number(menuItem.dg09_price || orderItem.basePrice || orderItem.price),
        dg09_apply_charges: menuItem.dg09_apply_charges,
        dg09_apply_discount: menuItem.dg09_apply_discount,
      };
    };

    setOrderItems((items) => items.map(addMenuMetadata));
    setPreviousItems((items) => items.map(addMenuMetadata));
  }, [editingOrder, itemsData]);

  // Server ka order item → cart ka item
  const toCartItem = (item, status) => {
    const menuItem = itemsData.find(m => m.dg09_menu_id === item.dg07_menu_id);
    return {
      id: item.dg07_menu_id,
      dg09_name: item.dg07_menu_name_snapshot,
      qty: item.dg07_quantity,
      tax_group_id: menuItem?.dg09_tax_group_id || null,        // ← menu se lo
      basePrice: parseFloat(menuItem?.dg09_price || item.dg07_price),  // ← menu se lo
      price: parseFloat(item.dg07_price),
      dg09_apply_charges: menuItem?.dg09_apply_charges,
      dg09_apply_discount: menuItem?.dg09_apply_discount,
      qtyRemark: item.dg07_item_remark || "",
      globalRemark: item.dg07_global_remark || "",
      status: status || "",
      predefinedRemarks: item.dg07_predefined_remark
        ? item.dg07_predefined_remark.split(", ").filter(Boolean)
        : [],
    };
  };

  // Save ruka kyunki doosre device ne order badal diya: server ke naye items lao,
  // unke upar is staff ke badlav lagao. Kuch save nahi hota — staff dekh kar
  // dobara Save dabata hai (KOT me tab sirf uske apne naye items jaate hain).
  const loadChangedOrder = (changed) => {
    const latest = (changed.items || []).map((i) => toCartItem(i, currentOrderStatus || "pending"));
    const base = pickBase(latest, baseItems.current, unconfirmedCarts.current);
    const order = {
      orderId: changed.orderId,
      uniqueId: changed.uniqueOrderId,
      billId: changed.billId || null,
      billNo: changed.billId ? `BILL-${String(changed.billId).padStart(6, "0")}` : null,
      items: latest,
    };
    setAllOrders((list) =>
      list.length ? list.map((o, i) => (i === activeOrderIndex ? { ...o, ...order } : o)) : [order]
    );
    setPreviousItems(latest);
    markSaved(latest);
    // abhi ka cart lo — save ke intezaar me joda item bhi bacha rahe
    setOrderItems((mine) => mergeCart(latest, mine, base));
    setSavedOrderId(order.orderId);
    setExistingBillId(order.billId);
    setExistingBillNo(order.billNo);
  };

  // Save ruka kyunki screen wala order doosre device par band / cancel ho chuka:
  // purane items hatao (unka bill ban chuka), sirf is staff ke naye jode item
  // rakho — dobara Save karne par unka alag naya order banega.
  const loadClosedOrder = (closed) => {
    const old = (closed.items || []).map((i) => toCartItem(i, "completed"));
    const base = pickBase(old, baseItems.current, unconfirmedCarts.current);
    newOrderRef.current = null;
    newOrderRefReused.current = false;
    setAllOrders([]);
    setActiveOrderIndex(0);
    setPreviousItems([]);
    markSaved([]);
    setOrderItems((mine) => mergeCart([], mine, base));
    setSavedOrderId(null);
    setExistingBillId(null);
    setExistingBillNo(null);
    setCurrentOrderStatus("");
  };

  useEffect(() => {
    const orders = orderData?.data?.result?.orders;
    if (!orders || orders.length === 0) return;
    const ordersToUse = orders.filter((o) => {
      return o.dg06_status !== "closed" && o.dg06_status !== "cancelled";
    });

    if (ordersToUse.length === 0) return;

    const formattedOrders = ordersToUse.map((order) => ({
      orderId: order.dg06_order_id,
      billId: order.dg06_bill_id || null,
      billNo: order.dg06_bill_no || null,
      uniqueId: order.unique_order_id,
      isSplit: order.unique_order_id?.startsWith("SPLIT"),
      items: (order.items || []).map((item) => toCartItem(item, order.dg06_status)),
      customerName: order.dg06_customer_name || "",      // ← ADD
      customerPhone: order.dg06_customer_phone || "",    // ← ADD  
      customerAddress: order.dg06_delivery_address || "",
    }));

    const mainOrder = formattedOrders.find((o) => !o.isSplit);
    const splitOrders = formattedOrders.filter((o) => o.isSplit);
    // Existing states ke saath ADD karo:
    const finalOrders = [
      ...(mainOrder ? [mainOrder] : []),
      ...splitOrders,
    ];

    setAllOrders(finalOrders);

    const firstOrder = finalOrders[0];

    if (firstOrder) {
      setOrderItems(firstOrder.items || []);
      setPreviousItems(firstOrder.items || []);
      markSaved(firstOrder.items || []);
      setSavedOrderId(firstOrder.orderId || null);
      setExistingBillId(firstOrder.billId || null);
      setExistingBillNo(firstOrder.billNo || null);
      setCurrentOrderStatus(firstOrder.status || "");
      setActiveOrderIndex(0);
    }
  }, [orderData, itemsData]);

  const handleOrderTabSwitch = (index) => {
    const order = allOrders[index];
    setActiveOrderIndex(index);
    setOrderItems(order.items);
    markSaved(order.items);
    setSavedOrderId(order.orderId);
    setExistingBillId(order.billId);
    setExistingBillNo(order.billNo);
    setCurrentOrderStatus(order.status || "");  // ← ADD KARO

  };

  const addToOrder = async (item) => {
    if (!clickReady.current) return;
    if (blockIfCancelPending()) return;
    try {
      const cached = itemOptionsCache.current[item.dg09_menu_id];
      const groups = cached
        ? cached
        : (await apiConnectorGet(endpoint.item_options_pos_api + item.dg09_menu_id))?.data?.result || [];
      itemOptionsCache.current[item.dg09_menu_id] = groups;

      if (groups.length === 0) {
        addItemDirectly(item, 0);
        return;
      }

      // Agar har group mein sirf 1 enabled option hai → auto-select, modal mat dikhao
      const allSingleOption = groups.every(g => (g.options || []).length === 1);
      if (allSingleOption) {
        const autoSelections = {};
        let extraPrice = 0;
        groups.forEach(g => {
          const opt = g.options[0];
          autoSelections[g.dg030_group_id] = [opt];
          extraPrice += parseFloat(opt.dg029_amount || 0);
        });
        addItemDirectly(item, extraPrice, autoSelections);
        return;
      }

      // Multiple options → modal dikhao
      setOptionItem({ ...item, optionGroups: groups });
      setShowOptionsModal(true);
    } catch (err) {
      addItemDirectly(item, 0);
    }
  };

  const addItemDirectly = (item, extraPrice, selections) => {
    if (blockIfCancelPending()) return;
    // Agar aaj is item pe koi automatic "Item Special Price" offer active hai
    // (jaise "Cappuccino @ ₹79"), to wahi final price use karo — regular
    // price/tax calculation ko bypass karke, kyunki offer price already
    // customer ke liye final price hoti hai.
    const offer = offerByMenuId[item.dg09_menu_id];
    const basePrice = offer
      ? offer.price
      : item.dg09_tax_group_id
        ? parseFloat(item.dg09_amount_after_tax)
        : parseFloat(item.dg09_price);
    const finalPrice = basePrice + extraPrice;

    const optionLabel = selections
      ? Object.values(selections).flat()
        .map((o) => o.dg029_display_name)
        .join(", ")
      : "";

    // Text tag, emoji nahi — thermal printer par emoji print nahi hota
    // (khaali box ya garbage aata hai), isliye order/bill mein plain text
    // "(OFFER)" use karo, sirf POS screen ke badge mein emoji chalega.
    const displayName = optionLabel
      ? `${item.dg09_name} (${optionLabel})${offer ? " (OFFER)" : ""}`
      : offer ? `${item.dg09_name} (OFFER)` : item.dg09_name;

    // Functional update so rapid double-clicks never see stale state
    setOrderItems((prev) => {
      const existing = prev.find((i) => i.id === item.dg09_menu_id && i.dg09_name === displayName);
      if (existing) {
        return prev.map((i) =>
          i.id === item.dg09_menu_id && i.dg09_name === displayName ? { ...i, qty: i.qty + 1 } : i
        );
      }
      return [...prev, {
        ...item,
        qty: 1,
        id: item.dg09_menu_id,
        dg09_name: displayName,
        tax_group_id: offer ? null : (item.dg09_tax_group_id || null),
        basePrice: offer ? offer.price : parseFloat(item.dg09_price),
        price: finalPrice,
        isOfferItem: !!offer,
      }];
    });
  };

  // const addToOrder = (item) => {
  //   const existing = orderItems.find((i) => i.id === item.dg09_menu_id);
  //   if (existing) {
  //     setOrderItems(orderItems.map((i) =>
  //       i.id === item.dg09_menu_id ? { ...i, qty: i.qty + 1 } : i
  //     ));
  //   } else {
  //     setOrderItems([
  //       ...orderItems,
  //       {
  //         ...item, qty: 1, id: item.dg09_menu_id,
  //         tax_group_id: item.dg09_tax_group_id || null,
  //         basePrice: parseFloat(item.dg09_price),
  //         price: item.dg09_tax_group_id
  //           ? parseFloat(item.dg09_amount_after_tax)
  //           : parseFloat(item.dg09_price)
  //         // price: parseFloat(item.dg09_price)
  //       },
  //     ]);
  //   }
  // };

  const totalAmount = parseFloat(
    orderItems.reduce((acc, item) => acc + (item.price || item.basePrice) * item.qty, 0).toFixed(2)
  );


  const updateQty = (id, name, qty) => {
    if (qty < 1) return;
    if (blockIfCancelPending()) return;
    setOrderItems(orderItems.map((i) => (i.id === id && i.dg09_name === name ? { ...i, qty } : i)));
  };

  const removeItem = (id, name) => {
    if (blockIfCancelPending()) return;
    setOrderItems(orderItems.filter((i) => !(i.id === id && i.dg09_name === name)));
  };

  const getOrderTypeEnum = () => {
    if (type === "dine-in") return "dine_in";
    if (type === "take-away") return "takeaway";
    if (type === "delivery") return "delivery";
    return "";
  };

  const getTableId = () => {
    if (type === "dine-in") return table;
    return null;
  };

  // Table / customer ka KHULA order screen par khul gaya (savedOrderId mila) —
  // ab "atka number" ki zarurat nahi; warna wahi customer baad me naya order
  // de to wo is khule order ke items mita deta.
  useEffect(() => {
    if (savedOrderId) forgetUncertain();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedOrderId]);

  // Doosra table / type / customer ya khaali cart = doosra order → naya number
  useEffect(() => {
    newOrderRef.current = null;
    newOrderRefReused.current = false;
  }, [table, type, customerPhone]);
  useEffect(() => {
    if (!orderItems.length) { newOrderRef.current = null; newOrderRefReused.current = false; }
  }, [orderItems.length]);

  const handleSaveKOT = async () => {
    if (blockIfCancelPending()) return;
    if (!orderItems.length) { toast.error("Please add items first"); return; }
    if (isSubmitting) return;

    // Delivery ke liye phone + address zaroori hai — modal kholkar bharwao
    if (type === "delivery") {
      if (!/^\d{10}$/.test((customerPhone || "").trim())) {
        toast.error("Enter a valid 10-digit mobile number for delivery");
        setShowModal(true);
        return;
      }
      if (!(address || "").trim()) {
        toast.error("Enter delivery address");
        setShowModal(true);
        return;
      }
    }

    // Takeaway ke liye mobile number zaroori hai
    if (type === "take-away") {
      if (!/^\d{10}$/.test((customerPhone || "").trim())) {
        toast.error("Enter a valid 10-digit mobile number for takeaway");
        setShowModal(true);
        return;
      }
    }

    setIsSubmitting(true);
    const newItems = orderItems.filter((item) => {
      const prev = previousItems.find(
        (p) => p.id === item.id && p.dg09_name === item.dg09_name
      );
      if (!prev) return true;
      return item.qty > prev.qty;
    }).map((item) => {
      const prev = previousItems.find(
        (p) => p.id === item.id && p.dg09_name === item.dg09_name
      );
      return {
        ...item,
        qty: prev ? item.qty - prev.qty : item.qty,
      };
    });

    // ── Koi naya item nahi — sirf reprint karo ──
    const isReprint = newItems.length === 0;

    let sentRef = null;
    let sentKey;
    let sentSig;
    try {
      const sendOrderId = type === "dine-in" ? null : savedOrderId;
      // Number request se PEHLE pakad lo — 20 sec ke wait me staff table /
      // customer badal de to bhi yahi number yaad rakhna hai.
      sentRef = !savedOrderId ? getNewOrderRef() : null;
      const sentRefReused = !!sentRef && newOrderRefReused.current;
      sentKey = uncertainKey(); // wait ke dauraan table/customer/cart badle to bhi bheja hua hi yaad rahe
      sentSig = cartSig();
      const res = await apiConnectorPost(endpoint.add_update_order_api, {
        orderId: sendOrderId,
        // Sirf naye order par (jab tak live se order id nahi mili)
        ...(sentRef ? { clientRef: sentRef, clientRefReused: sentRefReused } : {}),
        // Dine-in: kaunsa order is screen par khula hai (ya null = table khaali
        // dekhi thi). Beech me doosre device ne isi table par order daala ho to
        // live server usko mitane ki jagah save rok deta hai.
        ...(type === "dine-in" ? { expectedOrderId: savedOrderId ?? null } : {}),
        tableId: getTableId(),
        customerName: type === "delivery" || type === "take-away" ? customerName : "",
        customerPhone: type === "delivery" || type === "take-away" ? customerPhone : "",
        customerAddress: type === "delivery" ? address : "",
        paymentMethod: "",
        orderType: getOrderTypeEnum(),
        items: toRequestItems(orderItems),
        baseItems: toRequestItems(baseItems.current),
        unconfirmedItems: unconfirmedCarts.current.map(toRequestItems),
      });

      if (res?.data?.success) {
        // PosTab ke badge counts turant refresh ho (wo ab 20 sec cache karta hai)
        window.dispatchEvent(new Event("orders-updated"));
        const orderId = res?.data?.order?.orderId ?? res?.data?.order?.offlineOrderId;
        const kotNo = res?.data?.order?.kotNo || 1;
        const captainName = res?.data?.order?.captainName || getStaffName() || "—";
        const orderUniqueNo = res?.data?.order?.uniqueOrderId || `CBC-R${orderId}`;

        // Naya order bana (purane se alag) to purana bill id mat le jao —
        // warna Bill page naya bill banaye bina table close kar deta hai.
        if (String(orderId) !== String(savedOrderId)) {
          setExistingBillId(null);
          setExistingBillNo(null);
        }
        setSavedOrderId(orderId);
        forgetUncertain(); // is table/customer ka order ab pakka live par hai
        newOrderRef.current = null; // order ban gaya — agla naya order naya number lega
        await apiConnectorPost(endpoint.generate_kot_api, { orderId });

        if (type === "dine-in" && table) {
          await apiConnectorPost(endpoint.update_table_status_api, {
            tableId: table,
            status: "Busy",
            busySince: new Date().toISOString(),
          });
        }

        client.refetchQueries("get_table");

        if (!isReprint) setPreviousItems([...orderItems]); // ← sirf naye items pe update
        // Ye hamesha update hota hai (reprint/qty-ghatane par bhi), kyunki
        // add-update-orders ko poora orderItems bheja gaya hai — DB ab cart
        // ke saath match karta hai.
        markSaved(orderItems);

        setKotPrintData({
          orderNo: orderUniqueNo,
          tableNo: type === "dine-in"
            ? tableNameMap[table] || table
            : type === "take-away" ? "TakeAway" : "Delivery",
          kotNo,
          captainName,
          type: isReprint ? "Reprint" : savedOrderId ? "Updated" : "Print", // ← type bhi sahi
          dateTime: formatReceiptDateTime(),
          items: isReprint
            ? orderItems.map((item) => ({  // ← reprint mein poore items
              name: item.dg09_name,
              qty: item.qty,
              qtyRemark: item.qtyRemark || "",
              globalRemark: item.globalRemark || "",
              predefinedRemarks: item.predefinedRemarks || [],
            }))
            : newItems.map((item) => ({   // ← update mein sirf naye
              name: item.dg09_name,
              qty: item.qty,
              qtyRemark: item.qtyRemark || "",
              globalRemark: item.globalRemark || "",
              predefinedRemarks: item.predefinedRemarks || [],
            })),
        });
        await apiConnectorPost(endpoint.update_order_status_api, {
          orderId: savedOrderId || orderId,
          status: "pending" || "preparing"
        });
      } else {
        // Server ka jawab hi nahi aaya (net / timeout) — naya order shayad live
        // par ban gaya ho. Number yaad rakho taaki dobara daalne par double na bane.
        // (520 jaisi galti me data HTML text hota hai — wo bhi "jawab nahi aaya" hai)
        const noAnswer = !res?.data || typeof res.data !== "object" || res.status >= 500;
        if (noAnswer) unconfirmedCarts.current.push(orderItems);
        if (noAnswer && sentRef) rememberUncertain(sentRef, sentKey, sentSig);
        if (res?.data?.code === "ORDER_CHANGED") {
          loadChangedOrder(res.data);
          toast.error(
            "This order was changed on another device. Latest items are loaded with yours. Please check and Save again.",
            { duration: 10000, id: "order-changed" }
          );
        } else if (res?.data?.code === "ORDER_CLOSED") {
          loadClosedOrder(res.data);
          client.refetchQueries("get_table");
          toast.error(
            "This order is already closed. Old items are removed. If new items are left, please check and Save again.",
            { duration: 10000, id: "order-closed" }
          );
        } else if (res?.data?.code === "TABLE_HAS_NEWER_ORDER") {
          // Kuch save nahi hua — doosre device ka order bacha hai. Staff table
          // dobara khole (latest items dikhenge) aur apne items phir se jode.
          toast.error(res.data.message, { duration: 10000, id: "table-newer-order" });
        } else {
          toast.error(res?.data?.message || "Failed to save KOT");
        }
      }
    } catch (err) {
      console.error(err);
      if (sentRef) rememberUncertain(sentRef, sentKey, sentSig);
      toast.error("Failed to save KOT");
    }
    finally {
      setIsSubmitting(false); // ← hamesha reset karo
    }
  };

  // ── Open Bill ─────────────────────────────────────────────
  const handleOpenBill = () => {
    if (blockIfCancelPending()) return;
    if (!orderItems.length) { toast.error("Please add items first", { id: 1 }); return; }
    if (!savedOrderId) { toast.error("Please save KOT first", { id: 1 }); return; }
    // Order to save hai, par save ke BAAD cart badla gaya — aise me bill
    // galat banta hai (screen naye items ka, DB purane items ka). Pehle
    // Save KOT karao.
    if (itemsSignature(orderItems) !== savedItemsSig) {
      toast.error("Items changed — please Save KOT first", { id: 1 });
      return;
    }
    const uniqueId = currentOrder?.uniqueId
      || allOrders.find(o => o.orderId === savedOrderId)?.uniqueId
      || null;

    navigate("/bill", {
      state: {
        orderItems,
        orderId: savedOrderId,
        uniqueOrderId: uniqueId,  // ← yahan use karo
        tableId: table,
        orderType: getOrderTypeEnum(),
        orderStatus: currentOrderStatus,
        tableNameMap,
        existingBillId,
        // currentOrder sirf dine-in ke liye backend se refetch hota hai
        // (getOrdersByTable query "type === dine-in" par hi enabled hai) —
        // takeaway/delivery ke liye currentOrder kabhi bharta hi nahi tha,
        // isliye customerName/Phone/Address hamesha khali jaate the. Modal me
        // jo type kiya wahi state (customerName/customerPhone/address) yahan
        // seedha use karo.
        deliveryCustomerName: currentOrder?.customerName || customerName || "",
        deliveryCustomerPhone: currentOrder?.customerPhone || customerPhone || "",
        deliveryCustomerAddress: currentOrder?.customerAddress || address || "",
      },
    });
  };

  // ── After Bill Done ───────────────────────────────────────
  const handleBillDone = () => {
    setOrderItems([]);
    setSavedOrderId(null);
    setExistingBillId(null);
    setExistingBillNo(null);
    client.refetchQueries("get_table");
    setTimeout(() => navigate("/userdashboard"), 500);
  };


  // Menu grid ko memoize karo — cart update (orderItems) pe 100+ cards dobara
  // render nahi hone chahiye. addToOrder ref se call hota hai taaki grid
  // sirf menu/offer/search change pe hi rebuild ho.
  const addToOrderRef = React.useRef(addToOrder);
  addToOrderRef.current = addToOrder;
  // Cart me jo items hain unki menu-id wise total qty — menu card highlight ke liye
  const qtyByMenuId = React.useMemo(() => {
    const map = {};
    orderItems.forEach((i) => { map[i.id] = (map[i.id] || 0) + i.qty; });
    return map;
  }, [orderItems]);
  const menuGrid = React.useMemo(
    () => (
          filteredItems.map((item) => {
            const offer = offerByMenuId[item.dg09_menu_id];
            const selectedQty = qtyByMenuId[item.dg09_menu_id] || 0;
            return (
              <div
                key={item.dg09_menu_id}
                onClick={() => addToOrderRef.current(item)}
                className="main_card main_card_2"
                style={{
                  ...(offer ? { position: "relative", border: "1.5px solid #f59e0b" } : {}),
                  ...(selectedQty > 0
                    ? { position: "relative", border: "2px solid #8a4e22", background: "#f3dfc4", boxShadow: "0 0 0 2px rgba(138,78,34,0.2)" }
                    : {}),
                }}
              >
                {selectedQty > 0 && (
                  <div
                    style={{
                      position: "absolute", top: 0, left: 0, zIndex: 2,
                      background: "#8a4e22", color: "#fff",
                      fontSize: "11px", fontWeight: 700,
                      minWidth: "10px", width: "auto", height: "15px", lineHeight: "16px",
                      textAlign: "center", borderRadius: "11px", padding: "0 6px",
                      display: "block", overflow: "visible",
                    }}
                  >
                    {selectedQty}
                  </div>
                )}
                {offer && (
                  <span
                    title={offer.name}
                    style={{
                      position: "absolute", top: -8, right: -8,
                      background: "#f59e0b", color: "#fff",
                      fontSize: 10, fontWeight: 700,
                      padding: "2px 7px", borderRadius: 20,
                      boxShadow: "0 2px 6px rgba(245,158,11,0.5)",
                    }}
                  >
                    🔥 OFFER
                  </span>
                )}

                {/* <img
                  src={domain + item.dg09_image_url}
                  alt={item.dg09_image_url}
                  className="w-full h-16 object-cover rounded"
                /> */}
                <h6>{item.dg09_name}</h6>
                {offer ? (
                  <h3>
                    <span style={{ textDecoration: "line-through", opacity: 0.5, fontSize: "0.75em", marginRight: 6 }}>
                      ₹{Number(item.dg09_price).toFixed(2)}
                    </span>
                    ₹{Number(offer.price).toFixed(2)}
                  </h3>
                ) : (
                  <h3>₹{Number(item.dg09_price).toFixed(2)}</h3>
                )}
              </div>
            );
          })
    ),
    [filteredItems, offerByMenuId, qtyByMenuId]
  );

  // ── UI ────────────────────────────────────────────────────
  return (
    <div>
      <PosTab />
      <div className="flex main_take_away">
        {/* LEFT — CATEGORIES */}
        <div className="w-[15%] h-full list_category_btnt">
          <div
            className={`list_items_btn ${selectedCategory === "All" ? "gold_bg" : ""}`}
            onClick={() => setSelectedCategory("All")}
          >
            All
          </div>
          {categories.map((cat) => (
            <div
              key={cat.dg08_category_id}
              onClick={() => setSelectedCategory(cat.dg08_category_name)}
              className={`list_items_btn
                  ${selectedCategory === cat.dg08_category_name
                  ? "gold_bg"
                  : ""}`}
            >
              {cat.dg08_category_name}
            </div>
          ))}
        </div>

        {/* CENTER — MENU ITEMS */}
        <div className="w-3/5 h-full overflow-y-auto p-3 pt-0 grid grid-cols-3 gap-3 content-start">
          {/* SEARCH BAR */}
          <div className="search-bar-wrap w-full col-span-3">
            <div className="search-bar">
              <svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
              <input
                type="text"
                placeholder="Search menu items..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className=""
              />
            </div>
          </div>
          {menuGrid}
        </div>

        {/* RIGHT — BILL PANEL */}
        <div className="cart_post flex flex-col">

          {/* Split order tabs */}
          {allOrders.length > 1 && (
            <div className="flex gap-2 mb-3 flex-wrap">
              {allOrders.map((order, index) => (
                <button
                  key={order.orderId}
                  onClick={() => handleOrderTabSwitch(index)}
                  className={`px-3 py-1 rounded-full text-xs font-semibold border transition
                      ${activeOrderIndex === index
                      ? "bg-purple-500/40 border-purple-400 text-white"
                      : "bg-white/10 border-white/10 text-white/60 hover:bg-white/20"}`}
                >
                  {order.isSplit ? `✂️ Split` : `📋 Main`} — #{order.orderId}
                </button>
              ))}
            </div>
          )}

          {/* Info bar */}
          <div className="flex flex-wrap justify-start gap-2 items-center  cart-badges">
            <button className="main_food_type_btn">
              {getOrderTypeEnum() === "dine_in" ? "Dine In"
                : getOrderTypeEnum() === "takeaway" ? "TakeAway"
                  : getOrderTypeEnum() === "delivery" ? "Door Delivery" : "-"}
            </button>
            <span className="main_food_type_btn-2">
              {type === "dine-in" ? tableNameMap[table] || table
                : type === "take-away" ? "Table: 1001"
                  : type === "delivery" ? "Table: 1002" : "N/A"}
            </span>
            {(type === "delivery" || type === "take-away") && (
              <div
                onClick={() => setShowModal(true)}
                className="flex items-center gap-2 cursor-pointer bg-white/10 px-2 py-1 rounded-full"
              >
                <Person className="text-dark" />
              </div>
            )}
            {/* <span className="text-xs text-white/60 ml-auto">{currentDateTime}</span> */}
          </div>

          {/* ORDER TABLE */}
          <div className="cart-cols">
            <div class="cart-col-h">Item</div>
            <div class="cart-col-h" style={{ textAlign: "center" }}>Qty</div>
            <div class="cart-col-h" style={{ textAlign: "right" }}>Price</div>
            <div class="cart-col-h" style={{ textAlign: "right" }}>Total</div>
            <div class="cart-col-h" style={{ textAlign: "right" }}>Edit</div>
            <div class="cart-col-h"></div>
          </div>
          <div className="cart-items">
            {orderFetching && orderItems.length === 0 && (
              <div style={{ padding: "14px 0", textAlign: "center", fontSize: 12, color: "#8a4e22" }}>
                Loading order…
              </div>
            )}
            {orderItems.map((item) => (
              <div className="cart-row" key={`${item.id}-${item.dg09_name}`}>
                <div className="cart-item-name">{item.dg09_name}</div>
                <div className="cart-qty-wrap">
                  {modifyMode ? (
                    <div style={{ display: "flex", alignItems: "center", gap: 2 }}>
                      <button
                        onClick={() => updateQty(item.id, item.dg09_name, item.qty - 1)}
                        style={{ width: 18, height: 18, borderRadius: 4, background: "rgba(239,68,68,0.2)", border: "1px solid rgba(239,68,68,0.4)", color: "#f87171", fontWeight: 700, fontSize: 13, lineHeight: 1, cursor: "pointer", padding: 0 }}
                      >−</button>
                      <span style={{ minWidth: 16, textAlign: "center", fontWeight: 600, fontSize: 12 }}>{item.qty}</span>
                      <button
                        onClick={() => updateQty(item.id, item.dg09_name, item.qty + 1)}
                        style={{ width: 18, height: 18, borderRadius: 4, background: "rgba(34,197,94,0.2)", border: "1px solid rgba(34,197,94,0.4)", color: "#4ade80", fontWeight: 700, fontSize: 13, lineHeight: 1, cursor: "pointer", padding: 0 }}
                      >+</button>
                    </div>
                  ) : item.qty}
                </div>
                <div className="cart-price">₹{(item.price || item.basePrice).toFixed(2)}</div>
                <div className="cart-total">₹{((item.price || item.basePrice) * item.qty).toFixed(2)}</div>
                <div className="edite_inf"><Edit onClick={() => { if (blockIfCancelPending()) return; setSelectedItem(item); setShowQtyModal(true); }} /></div>
                <div className="cart-del"><button onClick={() => removeItem(item.id, item.dg09_name)} >✕</button></div>
              </div>
            ))}
          </div>


          {/* TOTAL */}
          <div className="flex justify-between items-center">
            {modifyMode && savedOrderId && (
              <button className="bg-red-600 text-white p-2 mx-3 rounded-lg text-sm" onClick={() => setShowCancelModal(true)}>
                {cancelRequestPending ? "⏳ Cancel Pending" : "Cancel Order"}
              </button>
            )}
            <div className="py-2 d-flex justify-content-between align-items-center font-semibold text-gold w-100 px-3" style={{borderTop: "1px solid #eadcc8"}}>
              Total Amount: <span>₹{totalAmount.toFixed(2)}</span>
            </div>
          </div>

          {cancelRequestPending && (
            <div className="mx-3 my-1 px-3 py-2 rounded-lg text-sm font-semibold" style={{ background: "rgba(220,38,38,0.1)", border: "1px solid rgba(220,38,38,0.35)", color: "#dc2626" }}>
              ⏳ Cancel request pending — this order is locked until the admin approves or rejects it
            </div>
          )}

          {savedOrderId && (
            <div className="ordr_lsitst ">
              KOT Saved — Order #{savedOrderId}
            </div>
          )}

          {/* ACTION BUTTONS */}
          <div className="mt-1 mb-3 flex flex-col gap-2 px-3">
            <button
              onClick={handleSaveKOT}
              disabled={cancelRequestPending}
              style={cancelRequestPending ? { opacity: 0.5, cursor: "not-allowed" } : undefined}
              className="main_btn flex justify-center items-center "
            >
              {savedOrderId ? "Update KOT & Print" : "Save KOT & Print"}
            </button>

            <button
              onClick={handleOpenBill}
              disabled={cancelRequestPending}
              style={cancelRequestPending ? { opacity: 0.5, cursor: "not-allowed" } : undefined}
              className={`main_btn_2 flex justify-center items-center
                  ${savedOrderId
                  ? "gold_bg"
                  : " cursor-not-allowed"}`}
            >
              View / Print Bill
            </button>

            <button
              onClick={() => setModifyMode(!modifyMode)}
              className="main_gold_btn d-flex justify-center items-center"
            >
              {modifyMode ? " Done" : " Modify"}
            </button>
          </div>
        </div>

        {/* KOT Print Modal */}
        {kotPrintData && (
          <KOTPrintSlip kotData={kotPrintData} onClose={() => setKotPrintData(null)} />
        )}

        <AddQtyRemarkModal
          isOpen={showQtyModal}
          onClose={() => setShowQtyModal(false)}
          item={selectedItem}
          orderItems={orderItems}
          onUpdate={(items) => { if (blockIfCancelPending()) return; setOrderItems(items); }}
        />
        <ItemOptionsModal
          isOpen={showOptionsModal}
          onClose={() => setShowOptionsModal(false)}
          item={optionItem}
          onConfirm={(item, extraPrice, selections) => {
            addItemDirectly(item, extraPrice, selections);
            setShowOptionsModal(false);
          }}
        />
        <CancelOrderModal
          isOpen={showCancelModal}
          onClose={() => setShowCancelModal(false)}
          orderId={savedOrderId}
          onCancelled={() => {
            const remaining = allOrders.filter((_, i) => i !== activeOrderIndex);
            const wasSplit = allOrders[activeOrderIndex]?.isSplit;
            if (wasSplit && remaining.length > 0) {
              // Sirf split cancel hua — main order tab pe wapas jao
              setAllOrders(remaining);
              const main = remaining[0];
              setOrderItems(main.items || []);
              markSaved(main.items || []);
              setSavedOrderId(main.orderId || null);
              setExistingBillId(main.billId || null);
              setExistingBillNo(main.billNo || null);
              setCurrentOrderStatus(main.status || "");
              setActiveOrderIndex(0);
              setModifyMode(false);
            } else {
              // Main order cancel hua — baaki saare split bhi cancel karo
              remaining.forEach(splitOrder => {
                apiConnectorPost(endpoint.cancel_order_api, {
                  orderId: splitOrder.orderId,
                  reason: "Cancelled with main order",
                }).catch(e => console.error("Split auto-cancel failed:", e));
              });
              setOrderItems([]);
              setSavedOrderId(null);
              navigate("/userdashboard");
            }
          }}
        />

        {showModal && (
          <div className="fixed inset-0 bg-black bg-opacity-40 flex justify-center items-center z-50">
            <div className="Order_Details_modal">
              <Row className="p-3">
                <Col md={type === "delivery" ? 6 : 12}>
                  <div className="main_input">
                    <label>Customer Name <span className="text-red-500">*</span></label>
                    <input
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      placeholder="Enter customer name" />
                  </div>
                </Col>
                <Col md={type === "delivery" ? 6 : 12}>
                  <div className="main_input">
                    <label>Mobile Number <span className="text-red-500">*</span></label>
                    <input
                      type="tel"
                      inputMode="numeric"
                      maxLength={10}
                      value={customerPhone}
                      onChange={(e) => setCustomerPhone(e.target.value.replace(/\D/g, "").slice(0, 10))}
                      placeholder="Enter mobile number" />
                  </div>
                </Col>
                {type === "delivery" && (
                  <Col md={12}>
                    <div className="main_input">
                      <label>Enter Address <span className="text-red-500">*</span></label>
                      <textarea
                        value={address}
                        onChange={(e) => setAddress(e.target.value)}
                        placeholder="Enter delivery address..." />
                    </div>
                  </Col>
                )}
              </Row>


              <div className="flex justify-between gap-3 modal_footer px-3 py-3">
                <button onClick={() => setShowModal(false)} className="cancel_btn">✕ Cancel</button>
                <button onClick={() => setShowModal(false)} className="update_btn">✓ Save</button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default POS;