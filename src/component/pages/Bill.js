import { useState, useEffect } from "react";
import { useQuery, useQueryClient } from "react-query";
import { apiConnectorGet, apiConnectorPost } from "../../utils/APIConnector";
import { endpoint } from "../../utils/APIRoutes";
import { getStaffName } from "../../utils/staffSession";
import { fetchChangedItems, seenItems, toBillItems } from "../../utils/billItems";
import toast from "react-hot-toast";
import { useLocation, useNavigate } from "react-router-dom";
import BillPreviewModal from "./BillpriviewModal";
import BillItemsTable from "./bill/BillItemsTable";
import BillBreakdown from "./bill/BillBreakdown";
import BillPaymentSection from "./bill/BillPaymentSection";
import BillRightPanel from "./bill/BillRightPanel";
import BillDeliverySection from "./bill/BillDeliverySection";
import CancelOrderModal, { useCancelRequestInfo } from "./Cancel";

export default function BillPage() {
  const location = useLocation();
  const {
    orderItems: passedItems = [],
    orderId,
    uniqueOrderId,
    tableId,
    orderType,
    tableNameMap = {},
    existingBillId = null,
    orderStatus = "",
    deliveryCustomerName = "",
    deliveryCustomerPhone = "",
    deliveryCustomerAddress = "",
    isOnlineOrder = false,
  } = location.state || {};
  const [orderItems, setOrderItems] = useState(passedItems);

  // ── Table ka naam (id nahi) ────────────────────────
  // Kai pages (offline lists) naam ki jagah table ka andar wala id bhejte hain
  // (jaise 13 = "Table 1"). Naam na mile to table list se khud dhoondho —
  // offline mein bhi chalta hai (local backend cached tables deta hai).
  const passedName = tableId != null ? tableNameMap[tableId] : null;
  const hasRealName = passedName && String(passedName) !== String(tableId);
  const [fetchedTableName, setFetchedTableName] = useState(null);
  useEffect(() => {
    if (!tableId || hasRealName) return;
    let alive = true;
    apiConnectorPost(endpoint.table_branch_api)
      .then((res) => {
        const t = (res?.data?.result || []).find((x) => String(x.dg05_table_id) === String(tableId));
        if (alive && t?.dg05_table_name) setFetchedTableName(t.dg05_table_name);
      })
      .catch(() => {});
    return () => { alive = false; };
  }, [tableId, hasRealName]);
  const tableLabel = hasRealName ? passedName : fetchedTableName || tableId;

  // ── Customer ──────────────────────────────────────
  const [customerSearch, setCustomerSearch] = useState("");
  const [customerList, setCustomerList] = useState([]);
  const [selectedCustomerId, setSelectedCustomerId] = useState(null);
  const [reprintWalletUsed, setReprintWalletUsed] = useState(0);
  const [showPreview, setShowPreview] = useState(false);
  const [estimatedTime, setEstimatedTime] = useState("");
  const [currentStatus, setCurrentStatus] = useState(orderStatus);
  const [statusLoading, setStatusLoading] = useState(false);
  const [confirmDialog, setConfirmDialog] = useState(null);
  const [showCloseConfirm, setShowCloseConfirm] = useState(false);
  const [showCancelOrderModal, setShowCancelOrderModal] = useState(false);
  // ── Top pe state add karo ──
  const [billUniqueOrderId, setBillUniqueOrderId] = useState(uniqueOrderId || null);
  const [customer, setCustomer] = useState({
    name: deliveryCustomerName || "",
    phone: deliveryCustomerPhone || "",
    address: deliveryCustomerAddress || "",
  });
  const [phoneError, setPhoneError] = useState("");

  // ── Wallet ────────────────────────────────────────
  const [walletBalance, setWalletBalance] = useState(0);
  const [useWallet, setUseWallet] = useState(false);

  // ── Discount ──────────────────────────────────────
  const [discountMode, setDiscountMode] = useState("percent");
  const [discountPct, setDiscountPct] = useState(0);
  const [couponCode, setCouponCode] = useState("");
  const [couponDiscount, setCouponDiscount] = useState(0);
  const [appliedOfferName, setAppliedOfferName] = useState("");

  // ── Payment ───────────────────────────────────────
  const [paymentSplits, setPaymentSplits] = useState([
    { mode: "", amount: "" },
  ]);

  const selectedMode = paymentSplits[0]?.mode || "";
  const hasCash = paymentSplits.some(p => p.mode?.toLowerCase() === "cash");
  const isLending = paymentSplits.some(p => p.mode?.toLowerCase() === "lending");
  const isAdvance = selectedMode?.toLowerCase() === "advance";
  const isSplitLending = isLending && paymentSplits.length > 1;
  const lendingSplitAmt = isSplitLending
    ? parseFloat(paymentSplits.find(p => p.mode?.toLowerCase() === "lending")?.amount || 0)
    : 0;
  const nonLendingPaid = isSplitLending
    ? paymentSplits.filter(p => p.mode?.toLowerCase() !== "lending").reduce((s, p) => s + parseFloat(p.amount || 0), 0)
    : 0;
  const [givenAmount, setGivenAmount] = useState("");
  const [loading, setLoading] = useState(false);

  // ── Bill state ────────────────────────────────────
  const [savedBillId, setSavedBillId] = useState(existingBillId);
  const [savedBillNo, setSavedBillNo] = useState(null);
  const isReprint = !!savedBillId;
  const isOrderClosed = isReprint && currentStatus === "completed";
  const [reprintRemainingDue, setReprintRemainingDue] = useState(0);
  const [billCreatedAt, setBillCreatedAt] = useState(null);
  const [frozenBillTotals, setFrozenBillTotals] = useState(null);
  const billDateTime = isReprint && billCreatedAt
    ? new Date(billCreatedAt).toLocaleString("en-IN")
    : new Date().toLocaleString("en-IN");

  const { data: branchData } = useQuery(
    ["branch_profile"],
    () => apiConnectorGet(endpoint.branch_profile_api),
    { enabled: true, refetchOnWindowFocus: false, retry: false, staleTime: 30 * 60 * 1000 }
  );

  const branch = branchData?.data?.result || {};

  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const cancelInfo = useCancelRequestInfo(orderId);
  const cancelRequestPending = cancelInfo.status === "pending";
  // Admin ne cancel approve kar diya → request status NULL ho jata hai, isliye
  // order ka asli status bhi dekhte hain. Pehle isi gap me khuli Bill screen se
  // "Close Table" cancelled order ko wapas completed kar deta tha.
  const orderCancelled = cancelInfo.order_status === "cancelled";
  const ORDER_CANCELLED_TOAST = "This order has been cancelled — the bill or table can no longer be closed";
  // Cancel request pending hai → admin ke faisle tak bill save/print/close sab band.
  const blockIfCancelPending = () => {
    if (orderCancelled) {
      toast.error(ORDER_CANCELLED_TOAST, { id: "order-cancelled" });
      return true;
    }
    if (!cancelRequestPending) return false;
    toast.error("Cancel request pending — the bill cannot be changed until the admin approves or rejects it", { id: "cancel-pending" });
    return true;
  };

  const validateCustomerPhone = () => {
    const phone = customer.phone.trim();
    if (phone && !/^[6-9]\d{9}$/.test(phone)) {
      setPhoneError("Invalid Mobile Number");
      toast.error("Invalid Mobile Number");
      return false;
    }
    setPhoneError("");
    return true;
  };

  const getFinalSplits = () => {
    if (!isAdvance && paymentSplits.length === 1) {
      return [{ mode: paymentSplits[0].mode, amount: afterWalletTotal.toFixed(2) }];
    }
    return paymentSplits;
  };

  // ── Sirf Close Table ke liye validation ──
  const validateForClose = () => {
    if (!validateCustomerPhone()) return false;
    if (!paymentSplits[0]?.mode?.trim()) {
      toast.error("Select payment method!");
      return false;
    }

    if (!isLending && !isAdvance && paymentSplits.length > 1) {
      const allModesSelected = paymentSplits.every((p) => p.mode?.trim());
      if (!allModesSelected) {
        toast.error("Select split methods!");
        return false;
      }
      const totalSplitPaid = paymentSplits.reduce(
        (s, p) => s + parseFloat(p.amount || 0), 0
      );
      if (Math.abs(totalSplitPaid - afterWalletTotal) > 0.5) {
        toast.error(`Split total ₹${afterWalletTotal.toFixed(2)} hona chahiye!`);
        return false;
      }
    }
    if (isLending && !customer.phone.trim()) {
      toast.error("Customer phone required for Lending!");
      return false;
    }
    if (isLending && !customer.name.trim()) {
      toast.error("Customer name required for Lending!");
      return false;
    }
    if (isAdvance && !selectedCustomerId) {
      toast.error("Customer select for Advance payment!");
      return false;
    }
    if (isAdvance && walletBalance <= 0 && !(isReprint && reprintWalletUsed > 0)) {
      toast.error("Your wallet balance is zero!");
      return false;
    }
    if (useWallet && !selectedCustomerId) {
      toast.error("Please Select customer !");
      return false;
    }
    return true;
  };

const validateForPrint = () => {
    if (!validateCustomerPhone()) return false;
    if (!isLending && !isAdvance && paymentSplits.length > 1) {
      const allModesSelected = paymentSplits.every((p) => p.mode?.trim());
      if (!allModesSelected) {
        toast.error("Select split methods!");
        return false;
      }
      const totalSplitPaid = paymentSplits.reduce(
        (s, p) => s + parseFloat(p.amount || 0), 0
      );
      if (Math.abs(totalSplitPaid - afterWalletTotal) > 0.5) {
        toast.error(`Split total ₹${afterWalletTotal.toFixed(2)} hona chahiye!`);
        return false;
      }
    }
    if (isSplitLending) {
      const splitSum = parseFloat((nonLendingPaid + lendingSplitAmt).toFixed(2));
      if (Math.abs(splitSum - afterWalletTotal) > 0.5) {
        toast.error(`Split total ₹${afterWalletTotal.toFixed(2)} hona chahiye! Abhi: ₹${splitSum.toFixed(2)}`);
        return false;
      }
    }
    if (isLending && !customer.phone.trim()) {
      toast.error("Customer phone required for Lending!");
      return false;
    }
    if (isLending && !customer.name.trim()) {
      toast.error("Customer name required for Lending!");
      return false;
    }
    if (isAdvance && !selectedCustomerId) {
      toast.error("Customer select for Advance payment!");
      return false;
    }
    if (isAdvance && walletBalance <= 0 && !(isReprint && reprintWalletUsed > 0)) {
      toast.error("Your wallet balance is zero!");
      return false;
    }
    if (useWallet && !selectedCustomerId) {
      toast.error("Please Select customer !");
      return false;
    }
    return true;
  };

  useEffect(() => {
    if (!customerSearch.trim()) return;
    const fetchCustomers = async () => {
      try {
        const res = await apiConnectorGet(
          `${endpoint.customer_search_api}?q=${customerSearch}`
        );
        setCustomerList(res?.data?.result || []);
      } catch {
        console.log("Customer search failed");
      }
    };
    const delay = setTimeout(fetchCustomers, 300);
    return () => clearTimeout(delay);
  }, [customerSearch]);

  // ── Bill fetch (reprint) ──────────────────────────
  useEffect(() => {
    if (!savedBillId) return;
    const fetchBillDetails = async () => {
      try {
        const res = await apiConnectorGet(
          `${endpoint.get_bill_by_id_api}/${savedBillId}`
        );
        const bill = res?.data?.result;
        if (!bill) return;
        setBillUniqueOrderId(bill.uniqueOrderId || null); // ← पहली line में add karo
        if (bill.createdAt) setBillCreatedAt(bill.createdAt);

        setCustomer({
          name: bill.customer_name || "",
          phone: bill.customer_phone || "",
          address: bill.customer_address || "",
        });
   
        setGivenAmount(
          bill.cash_given_amount != null ? String(bill.cash_given_amount) : ""
        );
        const discAmt = parseFloat(bill.discount || 0);
        const sub = parseFloat(bill.subtotal || 0);
        if (discAmt > 0 && sub > 0) {
          setDiscountMode("percent");
          setDiscountPct(((discAmt / sub) * 100).toFixed(2));
        }
       
        setFrozenBillTotals({
          subtotal: sub,
          tax: parseFloat(bill.tax_amount || 0),
          discount: discAmt,
          roundOff: parseFloat(bill.round_off || 0),
          total: parseFloat(bill.total_amount || 0),
        });
        if (bill.customer_id) setSelectedCustomerId(bill.customer_id);
        if (bill.remaining_amount) {
          setReprintRemainingDue(parseFloat(bill.remaining_amount));
        }
        if (bill.payment_splits?.length > 0) {
          setPaymentSplits(bill.payment_splits);
        } else if (bill.paymentMethod && bill.paymentMethod !== "Pending") {
          setPaymentSplits([
            {
              mode: bill.paymentMethod,
              amount: bill.paid_amount || "",
            },
          ]);
        }
        if (bill.paid_amount && parseFloat(bill.paid_amount) > 0) {
          setReprintWalletUsed(
            parseFloat(bill.advance_used || bill.wallet_used || 0)
          );
        }
      } catch (err) {
        console.error("Bill fetch failed:", err);
      }
    };
    fetchBillDetails();
  }, [savedBillId]);

  // ── Wallet fetch — jab customer select ho ─────────
  useEffect(() => {
    if (!selectedCustomerId) return;
    const fetchWallet = async () => {
      try {
        const res = await apiConnectorGet(
          `${endpoint.customer_ledger_api}/${customer.phone}`
        );
        const bal = res?.data?.result?.customer?.walletBalance || 0;
        setWalletBalance(bal);
      } catch {
        setWalletBalance(0);
      }
    };
    fetchWallet();
  }, [selectedCustomerId]);

  // ─────────────────────────────────────────────────
  //ADVANCE auto-enable wallet
  // ─────────────────────────────────────────────────
  useEffect(() => {
    if (isAdvance && walletBalance > 0) {
      setUseWallet(true);
    } else if (!isAdvance) {
      setUseWallet(false);
    }
  }, [isAdvance, walletBalance]);

  // ── Fetch payment modes ───────────────────────────
  const { data: modesData } = useQuery(
    ["get_payment_modes"],
    () => apiConnectorGet(endpoint.payment_mode_get_api),
    { enabled: true, refetchOnWindowFocus: false }
  );
  const paymentModes = modesData?.data?.result || [];

  // ── Fetch taxes ───────────────────────────────────
  const { data: taxData } = useQuery(
    ["get_taxes"],
    () => apiConnectorGet(endpoint.tax_get_api),
    { enabled: true, refetchOnWindowFocus: false }
  );
  const taxes = taxData?.data?.result || [];

  // ── Fetch charges (filtered by orderType) ─────────
  const { data: chargesData } = useQuery(
    ["get_charges", orderType],
    () => apiConnectorGet(`${endpoint.charge_get_api}?orderType=${orderType || ""}`),
    { enabled: true, refetchOnWindowFocus: false }
  );
  const charges = chargesData?.data?.result || [];

  // ── Calculations ──────────────────────────────────
  const taxableSubTotal = orderItems.reduce((acc, i) =>
    i.tax_group_id ? acc + parseFloat(i.basePrice) * i.qty : acc, 0
  );

  const nonTaxableSubTotal = orderItems.reduce((acc, i) =>
    !i.tax_group_id ? acc + i.price * i.qty : acc, 0
  );

  const subTotal =
    isReprint && frozenBillTotals
      ? frozenBillTotals.subtotal
      : taxableSubTotal + nonTaxableSubTotal;

  const taxBreakdown =
    isReprint && frozenBillTotals
      ? frozenBillTotals.tax > 0
        ? [{ name: "Tax", pct: null, amount: frozenBillTotals.tax }]
        : []
      : taxes.map((t) => ({
        name: t.dg032_name,
        pct: parseFloat(t.dg032_percentage),
        amount: Math.round(((taxableSubTotal * parseFloat(t.dg032_percentage)) / 100) * 100) / 100,
      }));
  const totalTax =
    isReprint && frozenBillTotals
      ? frozenBillTotals.tax
      : taxBreakdown.reduce((s, t) => s + t.amount, 0);

  const totalItemQty = orderItems.reduce((s, i) => s + i.qty, 0);

  const chargeableSubTotal = orderItems.reduce((acc, i) =>
    i.dg09_apply_charges === 1 || i.dg09_apply_charges === true
      ? acc + parseFloat(i.basePrice || i.price) * i.qty
      : acc, 0
  );

  const chargeBreakdown = chargeableSubTotal > 0
    ? charges.map((c) => {
      const isItemLevel = c.dg035_field === "Item";
      const baseAmount =
        c.dg035_type === "Percentage"
          ? (chargeableSubTotal * parseFloat(c.dg035_value)) / 100
          : parseFloat(c.dg035_value);
      const amount =
        isItemLevel && c.dg035_type !== "Percentage"
          ? baseAmount * totalItemQty
          : baseAmount;
      return { name: c.dg035_name, amount, field: c.dg035_field };
    })
    : [];
  const totalCharges = chargeBreakdown.reduce((s, c) => s + c.amount, 0);

  const discountableSubTotal = orderItems.reduce((acc, i) =>
    i.dg09_apply_discount === 0 || i.dg09_apply_discount === false || i.dg09_apply_discount === "NO"
      ? acc
      : acc + parseFloat(i.basePrice || i.price) * i.qty,
    0
  );

  const discountAmount =
    isOrderClosed && frozenBillTotals
      ? frozenBillTotals.discount
      : isReprint && frozenBillTotals
        ? discountMode === "percent"
          ? (subTotal * Math.min(100, Math.max(0, parseFloat(discountPct || 0)))) / 100
          : parseFloat(couponDiscount || 0)
        : discountMode === "percent"
          ? (discountableSubTotal * Math.min(100, Math.max(0, parseFloat(discountPct || 0)))) / 100
          : parseFloat(couponDiscount || 0);

  const beforeRound =
    isOrderClosed && frozenBillTotals
      ? frozenBillTotals.total - frozenBillTotals.roundOff
      : Math.round((subTotal + totalTax + totalCharges - discountAmount) * 100) / 100;
  const grandTotal =
    isOrderClosed && frozenBillTotals ? frozenBillTotals.total : Math.round(beforeRound);
  const roundOff =
    isOrderClosed && frozenBillTotals
      ? frozenBillTotals.roundOff
      : parseFloat((grandTotal - beforeRound).toFixed(2));

  // Saved bill par advance pehle hi wallet se cut ho chuka hai (print ke time) —
  // current walletBalance (jo ab 0 hai) ki jagah saved advance amount use karo.
  const reprintAdvanceApplied = isReprint && isAdvance && reprintWalletUsed > 0;
  const maxWalletUse = reprintAdvanceApplied
    ? Math.min(reprintWalletUsed, grandTotal)
    : useWallet
      ? Math.min(walletBalance, grandTotal)
      : 0;
  const afterWalletTotal = Math.max(0, grandTotal - maxWalletUse);
  const advanceRemaining = isAdvance ? afterWalletTotal : 0;

  const givenAmt = parseFloat(givenAmount || 0);
  const returnAmt =
    !isLending && !isAdvance && givenAmt > 0
      ? Math.max(0, givenAmt - afterWalletTotal)
      : 0;
  const lendingRemaining = isLending
    ? (isSplitLending ? lendingSplitAmt : Math.max(0, afterWalletTotal - givenAmt))
    : 0;

  const { data: offersData } = useQuery(
    ["active_offers_bill"],
    () => apiConnectorGet(endpoint.get_active_offers_api),
    { staleTime: 5 * 60 * 1000, retry: false }
  );
  const allActiveOffers = offersData?.data?.result || [];
  const AUTO_ITEM_TYPES = ["ItemPrice", "ItemFlatDiscount", "ItemPercentDiscount"];
  const AUTO_CATEGORY_TYPES = ["CategoryDiscount", "CategoryPercentDiscount", "CategoryFixedPrice"];
  const AUTO_OFFER_TYPES = [...AUTO_ITEM_TYPES, ...AUTO_CATEGORY_TYPES];
  const activeOffers = allActiveOffers.filter(
    (o) => !AUTO_OFFER_TYPES.includes(o.dg037_offer_type)
  );
 
  const itemPriceMenuIds = new Set([
    ...allActiveOffers
      .filter((o) => AUTO_ITEM_TYPES.includes(o.dg037_offer_type) && o.dg037_menu_id)
      .map((o) => String(o.dg037_menu_id)),
    ...allActiveOffers
      .filter((o) => AUTO_CATEGORY_TYPES.includes(o.dg037_offer_type))
      .flatMap((o) => o.menu_ids || [])
      .map((id) => String(id)),
  ]);

  const isItemOffered = (i) => {
    if (i.isOfferItem) return true;
    const menuId = i.id ?? i.dg09_menu_id ?? i.dg07_menu_id ?? i.menu_id;
    return menuId != null && itemPriceMenuIds.has(String(menuId));
  };
  const hasOfferItem = orderItems.some(isItemOffered);
  const hasNonOfferItem = orderItems.some((i) => !isItemOffered(i));
  const couponBlocked = hasOfferItem;
  const noDiscountEligibleItems = orderItems.length > 0 && discountableSubTotal <= 0;
  const discountBlocked = (hasOfferItem && !hasNonOfferItem) || noDiscountEligibleItems;

  // ── Coupon apply ──────────────────────────────────
  const applyCoupon = async (code) => {
    if (blockIfCancelPending()) return;
    const c = (code || couponCode).trim();
    if (!c) return toast.error("Please enter coupon code!");
    if (code) setCouponCode(code);
    const categoryIds = [...new Set(orderItems.map(i => i.category_id || i.dg09_category_id).filter(Boolean))];
    try {
      const res = await apiConnectorPost(endpoint.apply_coupon_api, {
        coupon_code: c,
        order_amount: subTotal,
        category_ids: categoryIds,
      });
      if (res?.data?.success) {
        setCouponDiscount(res?.data?.discount_amount || 0);
        setAppliedOfferName(res?.data?.offer_name || c);
        toast.success(res?.data?.message || "Coupon applied!");
      } else {
        toast.error(res?.data?.message || "Invalid coupon");
      }
    } catch {
      toast.error("Failed to validate coupon");
    }
  };

  const applyOfferDirect = (offer) => {
    const minAmt = parseFloat(offer.dg037_min_amount || 0);
    if (minAmt > 0 && subTotal < minAmt) {
      toast.error(`Minimum order ₹${minAmt} required for this offer`);
      return;
    }
    const pct = parseFloat(offer.dg037_offer_price_pct || 0);
    const flat = parseFloat(offer.dg037_offer_price || 0);
    let disc = 0;
    if (offer.dg037_offer_type === "Percentage") disc = (subTotal * pct) / 100;
    else if (offer.dg037_offer_type === "Flat") disc = flat;
    else if (offer.dg037_offer_type === "BOGO" || offer.dg037_is_bogo) disc = flat || (subTotal * pct) / 100;
    else disc = flat > 0 ? flat : (subTotal * pct) / 100;
    disc = Math.min(Math.round(disc * 100) / 100, subTotal);
    setCouponDiscount(disc);
    setCouponCode(`__offer_${offer.dg037_offer_id}`);
    setAppliedOfferName(offer.dg037_offer_name);
    toast.success(`"${offer.dg037_offer_name}" applied!`);
  };

  // ── Doosre device ne order badla? ─────────────────
  // Taaze items lagao, total dobara gino aur staff ko batao. Kuch save / print nahi hota —
  // staff naya total dekh kar button dobara dabata hai.
  const loadChangedItems = async (rows) => {
    setOrderItems((current) => toBillItems(rows, current));
    if (couponDiscount > 0) { // coupon purane total par nikla tha
      setDiscountMode("percent");
      setCouponCode("");
      setCouponDiscount(0);
      setAppliedOfferName("");
    }
    if (savedBillId) {
      // Bill pehle ban chuka tha: uska total server ne naye items ke saath badal diya hai
      const res = await apiConnectorGet(`${endpoint.get_bill_by_id_api}/${savedBillId}`);
      const bill = res?.data?.result;
      if (bill) {
        const sub = parseFloat(bill.subtotal || 0);
        const disc = parseFloat(bill.discount || 0);
        setFrozenBillTotals({
          subtotal: sub,
          tax: parseFloat(bill.tax_amount || 0),
          discount: disc,
          roundOff: parseFloat(bill.round_off || 0),
          total: parseFloat(bill.total_amount || 0),
        });
        setDiscountMode("percent");
        setDiscountPct(sub > 0 && disc > 0 ? ((disc / sub) * 100).toFixed(2) : 0);
      }
    }
    toast.error(
      "This order was changed on another device. The latest items are loaded. Please check the new total" +
        (couponDiscount > 0 ? " and apply the coupon again." : "."),
      { id: "bill-order-changed", duration: 10000 }
    );
  };
  // true = screen par wahi items hain jo order me hain
  const itemsAreLatest = async () => {
    const rows = await fetchChangedItems(orderId, orderItems);
    if (rows) await loadChangedItems(rows);
    return !rows;
  };
  useEffect(() => {
    itemsAreLatest();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderId]);

  // ── Validate ──────────────────────────────────────
  const validate = () => {
    if (isReprint) return true;
    if (!paymentSplits[0]?.mode?.trim()) {
      toast.error("Please select payment method!");
      return false;
    }

    if (!isLending && !isAdvance && paymentSplits.length > 1) {
      const allModesSelected = paymentSplits.every((p) => p.mode?.trim());
      if (!allModesSelected) {
        toast.error("Please select payment method for all splits!");
        return false;
      }
      const totalSplitPaid = paymentSplits.reduce(
        (s, p) => s + parseFloat(p.amount || 0),
        0
      );
      if (Math.abs(totalSplitPaid - afterWalletTotal) > 0.5) {
        toast.error(
          `Split total ₹${afterWalletTotal.toFixed(
            2
          )} hona chahiye! Abhi: ₹${totalSplitPaid.toFixed(2)}`
        );
        return false;
      }
    }
    if (isLending && !customer.phone.trim()) {
      toast.error("Customer phone required for Lending!");
      return false;
    }
    if (isLending && !customer.name.trim()) {
      toast.error("Customer name required for Lending!");
      return false;
    }
    if (isAdvance && !selectedCustomerId) {
      toast.error("Select Customer  for Advance payment!");
      return false;
    }
    if (isAdvance && walletBalance <= 0 && !(isReprint && reprintWalletUsed > 0)) {
      toast.error("Your wallet balance is zero!");
      return false;
    }
    if (useWallet && !selectedCustomerId) {
      toast.error("Select Customer for Wallet payment!");
      return false;
    }
    return true;
  };

  const saveBill = () =>
    apiConnectorPost(endpoint.generate_bill_api, {
      orderId,
      baseItems: seenItems(orderItems) || undefined,

      subtotal: subTotal,
      tax_amount: totalTax,
      charge_amount: totalCharges,
      discount: discountAmount,
      round_off: roundOff,

      total_amount: grandTotal,

      customer_name: customer.name,
      customer_phone: customer.phone,
      customer_address: customer.address,
      customer_id: selectedCustomerId,

      paymentMethod: paymentSplits.map((p) => p.mode).join("+"),
      payment_splits: getFinalSplits(),

      paid_amount: isLending ? (isSplitLending ? nonLendingPaid : givenAmt) : isAdvance ? maxWalletUse : grandTotal,

      cash_given_amount: hasCash && givenAmt > 0 ? givenAmt.toFixed(2) : "",
      cash_return_amount: hasCash && givenAmt > 0 ? returnAmt.toFixed(2) : "",

      remaining_amount: isLending
        ? lendingRemaining
        : isAdvance
          ? advanceRemaining
          : 0,

      wallet_used: useWallet && !isAdvance ? maxWalletUse : 0,

      advance_used: isAdvance ? maxWalletUse : 0,

      is_lending: isLending,
      is_advance: isAdvance,

      items: orderItems.map((i) => ({
        name: i.dg09_name,
        qty: i.qty,
        price: Number(i.price).toFixed(2),
        total: (i.price * i.qty).toFixed(2),
        remark: [...(i.predefinedRemarks || []), i.qtyRemark || ""]
          .filter(Boolean)
          .join(", "),
      })),
    });

  // ── Wallet/Advance deduct ─────────────────────────
  const deductWalletIfNeeded = async (billId) => {
    if ((!useWallet && !isAdvance) || maxWalletUse <= 0 || !selectedCustomerId)
      return;
    try {
      await apiConnectorPost(endpoint.wallet_deduct_api, {
        customerId: selectedCustomerId,
        amount: maxWalletUse,
        orderId,
        billId,
        type: isAdvance ? "advance" : "wallet",
      });
    } catch (err) {
      console.error("Wallet/Advance deduct failed:", err);
      toast.error(" Bill saved but deduction failed. Check manually.");
    }
  };

  const handlePrintBill = async () => {
    if (loading) return;
    if (blockIfCancelPending()) return;
    if (!validateForPrint()) return;
    setLoading(true);

    try {
      if (!(await itemsAreLatest())) {
        setLoading(false);
        return;
      }
      let finalBillId = savedBillId;
      let finalBillNo = savedBillNo;

      // ── Bill Save ────────────────────────────
      if (!isReprint) {
        const billRes = await saveBill();
        if (!billRes?.data?.success) {
          if (billRes?.data?.code === "ORDER_CHANGED") await loadChangedItems(billRes.data.items);
          else toast.error(billRes?.data?.message || "Bill save failed");
          setLoading(false);
          return;
        }
        finalBillId = billRes?.data?.billId || billRes?.data?.bill?.billId;
        finalBillNo = billRes?.data?.billNo || billRes?.data?.bill?.billNo;
        if (finalBillId) setSavedBillId(finalBillId);
        if (finalBillNo) setSavedBillNo(finalBillNo);

        // ── OFFLINE — printData seedha response mein hai ──
        if (billRes?.data?.offline) {
          const offlinePrintData = {
            ...billRes.data.printData,
            business_name: branch.business_name || "",
            restaurant_name: branch.branch_name || "Restaurant",
            outlet_name: branch.outlet_name || "",
            lic_no: branch.lic_no || "",
            bill_title: branch.bill_title || "",
            restaurant_address: branch.address || "",
            gstin: branch.gst_no || "",
            captain_name: getStaffName() || branch.captain_name || "",
            upi_id: branch.upi_id || "",
            upi_payee_name: branch.upi_payee_name || "",
            uniqueOrderId: billUniqueOrderId || uniqueOrderId || orderId,
            billNo: billRes.data.billNo,
            table_no: tableId ? tableLabel : null,
            date_time: billDateTime,
            tax_breakdown: taxBreakdown,
            charge_breakdown: chargeBreakdown,
            given_amount: hasCash && givenAmt > 0 ? givenAmt.toFixed(2) : "",
            return_amount: hasCash && givenAmt > 0 ? returnAmt.toFixed(2) : "",
            items: orderItems.map((i) => {
              const itemRate = parseFloat(i.price ?? i.basePrice);
              return {
                name: i.dg09_name,
                qty: i.qty,
                rate: itemRate.toFixed(2),
                total: (itemRate * i.qty).toFixed(2),
                remark: [...(i.predefinedRemarks || []), i.qtyRemark || ""].filter(Boolean).join(", "),
              };
            }),
          };

          const token = localStorage.getItem("token");
          if (window.electronAPI?.printBill) {
            const printResult = await window.electronAPI.printBill({
              billData: offlinePrintData,
              token,
            });
            if (printResult.success) {
              toast.success("Bill printed successfully!");
            } else {
              toast.error(`Print failed: ${printResult.message}`);
            }
          } else {
            toast.success("Bill saved offline!");
          }
          setLoading(false);
          return;
        }

        await deductWalletIfNeeded(finalBillId);

      } else {
        // ── Reprint ───────────────────────────
        const updRes = await apiConnectorPost(
          `${endpoint.update_bill_details_api}/${savedBillId}`,
          {
            orderId,
            paymentMethod: paymentSplits.map((p) => p.mode).join("+"),
            payment_splits: getFinalSplits(),
            customer_id: selectedCustomerId,
            customer_name: customer.name,
            customer_phone: customer.phone,
            customer_address: customer.address,
            discount: discountAmount,
            paid_amount: isLending ? (isSplitLending ? nonLendingPaid : givenAmt) : isAdvance ? 0 : afterWalletTotal,
            cash_given_amount: hasCash && givenAmt > 0 ? givenAmt.toFixed(2) : "",
            cash_return_amount: hasCash && givenAmt > 0 ? returnAmt.toFixed(2) : "",
            remaining_amount: isLending ? lendingRemaining : isAdvance ? advanceRemaining : 0,
            wallet_used: useWallet && !isAdvance ? maxWalletUse : 0,
            advance_used: isAdvance ? maxWalletUse : 0,
          }
        );
        if (updRes?.data?.code === "BILL_ORDER_MISMATCH" || updRes?.data?.code === "ORDER_CANCELLED") {
          toast.error(updRes.data.message);
          setLoading(false);
          return;
        }
      }

      // ── ONLINE — normal bill data ─────────────
      const billData = {
        business_name: branch.business_name || "",
        restaurant_name: branch.branch_name || "Restaurant",
        outlet_name: branch.outlet_name || "",
        lic_no: branch.lic_no || "",
        bill_title: branch.bill_title || "",
        restaurant_address: branch.address || "",
        gstin: branch.gst_no || "",
        captain_name: getStaffName() || branch.captain_name || "",
        upi_id: branch.upi_id || "",
        upi_payee_name: branch.upi_payee_name || "",
        billNo: finalBillNo || finalBillId,
        uniqueOrderId: billUniqueOrderId || uniqueOrderId || orderId,
        orderId,
        table_no: tableId ? tableLabel : null,
        date_time: new Date().toLocaleString("en-IN"),
        tax_breakdown: taxBreakdown,
        charge_breakdown: chargeBreakdown,
        customer_name: customer.name,
        customer_phone: customer.phone,
        customer_address: customer.address,
        subtotal: subTotal.toFixed(2),
        discount: discountAmount.toFixed(2),
        coupon_name: appliedOfferName || null,
        wallet_used: useWallet || isAdvance ? maxWalletUse.toFixed(2) : 0,
        advance_used: isAdvance ? maxWalletUse.toFixed(2) : 0,
        total_amount: grandTotal.toFixed(2),
        paymentMethod: paymentSplits.map((p) => p.mode).join("+"),
        payment_splits: getFinalSplits(),
        paid_amount: isLending ? (isSplitLending ? nonLendingPaid.toFixed(2) : givenAmt.toFixed(2)) : isAdvance ? maxWalletUse.toFixed(2) : grandTotal.toFixed(2),
        remaining_amount: isLending ? lendingRemaining.toFixed(2) : isAdvance ? advanceRemaining.toFixed(2) : 0,
        is_lending: isLending,
        is_advance: isAdvance,
        round_off: roundOff,
        given_amount: hasCash && givenAmt > 0 ? givenAmt.toFixed(2) : "",
        return_amount: hasCash && givenAmt > 0 ? returnAmt.toFixed(2) : "",
        items: orderItems.map((i) => {
          
          const itemRate = parseFloat(i.price ?? i.basePrice);
          return {
            name: i.dg09_name,
            qty: i.qty,
            rate: itemRate.toFixed(2),
            total: (itemRate * i.qty).toFixed(2),
            remark: [...(i.predefinedRemarks || []), i.qtyRemark || ""].filter(Boolean).join(", "),
          };
        }),
      };

      const token = localStorage.getItem("token");
      if (window.electronAPI?.printBill) {
        const printResult = await window.electronAPI.printBill({ billData, token });
        if (printResult.success) {
          toast.success(isReprint ? "Bill reprinted!" : "Bill printed successfully!");
        } else {
          toast.error(`Print failed: ${printResult.message}`);
        }
      } else {
        toast.success("Bill saved!");
      }

    } catch (err) {
      console.error(err);
      toast.error("Printing failed");
    }

    setLoading(false);
  };

  const openCloseConfirm = () => {
    if (loading) return;
    if (blockIfCancelPending()) return;
    if (!validateForClose()) return;
    setShowCloseConfirm(true);
  };

  const handleCloseTable = async () => {
    if (loading) return;
    if (blockIfCancelPending()) return;
    if (!validateForClose()) return;
    setShowCloseConfirm(false);
    setLoading(true);

    try {
      // Status 10 sec me ek baar refresh hota hai — close se theek pehle
      // taaza status dekho, taaki abhi-abhi approve hua cancel na chhoote.
      const freshStatus = await apiConnectorPost(endpoint.cancel_request_status_api, { orderId });
      const fresh = freshStatus?.data?.result || {};
      if (fresh.order_status === "cancelled" || fresh.status === "pending") {
        toast.error(
          fresh.order_status === "cancelled"
            ? ORDER_CANCELLED_TOAST
            : "Cancel request pending — the bill cannot be changed until the admin approves or rejects it",
          { id: "order-cancelled" }
        );
        queryClient.invalidateQueries(["cancel_request_status", orderId]);
        setLoading(false);
        return;
      }

      if (!(await itemsAreLatest())) {
        setLoading(false);
        return;
      }

      if (!savedBillId) {
        const billRes = await saveBill();
        if (!billRes?.data?.success) {
          if (billRes?.data?.code === "ORDER_CHANGED") await loadChangedItems(billRes.data.items);
          else toast.error(billRes?.data?.message || "Bill save failed");
          setLoading(false);
          return;
        }
        const newBillId = billRes?.data?.billId || billRes?.data?.bill?.billId;
        const newBillNo = billRes?.data?.billNo || billRes?.data?.bill?.billNo;
        if (newBillId) setSavedBillId(newBillId);
        if (newBillNo) setSavedBillNo(newBillNo);
        if (!billRes?.data?.offline) {
          await deductWalletIfNeeded(newBillId);
        }
      } else {
        const updRes = await apiConnectorPost(
          `${endpoint.update_bill_details_api}/${savedBillId}`,
          {
            orderId,
            paymentMethod: paymentSplits.map((p) => p.mode).join("+"),
            payment_splits: getFinalSplits(),
            customer_id: selectedCustomerId,
            customer_name: customer.name,
            customer_phone: customer.phone,
            customer_address: customer.address,
            discount: discountAmount,
            paid_amount: isLending ? (isSplitLending ? nonLendingPaid : givenAmt) : isAdvance ? 0 : afterWalletTotal,
            cash_given_amount: hasCash && givenAmt > 0 ? givenAmt.toFixed(2) : "",
            cash_return_amount: hasCash && givenAmt > 0 ? returnAmt.toFixed(2) : "",
            remaining_amount: isLending ? lendingRemaining : isAdvance ? advanceRemaining : 0,
            wallet_used: useWallet && !isAdvance ? maxWalletUse : 0,
            advance_used: isAdvance ? maxWalletUse : 0,
          }
        );
        // Bill kisi aur order ka nikla → table close mat karo (order bina bill ke reh jata)
        if (updRes?.data?.code === "BILL_ORDER_MISMATCH" || updRes?.data?.code === "ORDER_CANCELLED") {
          toast.error(updRes.data.message);
          setLoading(false);
          return;
        }
      }
    
      const statusRes = await apiConnectorPost(endpoint.update_order_status_api, {
        orderId,
        status: "completed"
      });
      // Backend cancelled order ko completed nahi hone deta — table close yahin roko
      if (statusRes?.data?.code === "ORDER_CANCELLED") {
        toast.error(statusRes.data.message, { id: "order-cancelled" });
        queryClient.invalidateQueries(["cancel_request_status", orderId]);
        setLoading(false);
        return;
      }
      let tableBlocked = null;
      if (orderType === "dine_in" && tableId) {
        const tableRes = await apiConnectorPost(endpoint.update_table_status_api, {
          tableId,
          orderId,
          status: "Available",
        });
        if (tableRes?.data?.code === "TABLE_HAS_UNBILLED_ORDER") {
          tableBlocked = tableRes.data;
        }
      }

      // Pehle yahan gadbad thi: table block ho jane par bhi niche wala
      // "Table closed successfully!" chal jata tha. Staff ko ek saath red error
      // aur green success dono dikhte the, isliye wo samajh nahi pate the ki
      // table band hua ya nahi — aur same button dobara-teesri baar dabate the.
      // Ab dono me se sirf ek hi dikhega.
      if (tableBlocked) {
        toast.error(tableBlocked.message, { id: "table-unbilled", duration: 10000 });
      } else {
        toast.success(
          isLending
            ? `Due saved! Remaining: ₹${lendingRemaining}`
            : isAdvance && advanceRemaining > 0
              ? `Advance partially used! Due: ₹${advanceRemaining}`
              : "Table closed successfully!"
        );
      }

     
      queryClient.refetchQueries("get_table");
      queryClient.invalidateQueries("panel_dashboard_main");

      // Table close hone par sirf table + dashboard refresh hota tha. Pending
      // Orders ki queries kahin invalidate nahi hoti thi — wo apne 30 sec timer
      // ka intezaar karti thi. Rush hour me server slow hone par ye gap minute
      // bhar ka ho jata tha aur staff ko lagta tha order phansa hua hai
      // ("pending order showing still after closing the table").
      window.dispatchEvent(new Event("orders-updated")); // PosTab ke DINE IN / PENDING badge
      queryClient.invalidateQueries("pending-count");    // PendingOrder ke tab counts
      queryClient.invalidateQueries("pending-orders");   // PendingOrder ki list

      navigate("/userdashboard");

    } catch (err) {
      console.error(err);
      toast.error("Server error");
    }

    setLoading(false);
  };

  const _dbModes = paymentModes.length > 0
    ? paymentModes.map((m) => ({ id: m.dg041_mode_id, name: m.dg041_name }))
    : [{ id: "cash", name: "Cash" }, { id: "upi", name: "UPI" }, { id: "card", name: "Card" }];
  const _hasLending = _dbModes.some(m => m.name?.toLowerCase() === "lending");
  const _hasAdvance = _dbModes.some(m => m.name?.toLowerCase() === "advance");
  const allModes = [
    ..._dbModes,
    ...(!_hasLending ? [{ id: "lending", name: "Lending" }] : []),
    ...(!_hasAdvance ? [{ id: "advance", name: "Advance" }] : []),
  ];

  return (
    <div
      className="Order_Details_modal"
      style={{ width: "100%", maxWidth: "100%" }}
    >
      {/* HEADER */}
      <div className="Order_Details_modal_header">
        <div className="flex items-center gap-3">
          <div className="modal_header_icon">🧾</div>
          <div>
            <h2>Bill Summary</h2>
            <p>
              Order #{orderId}
              {savedBillNo
                ? ` • ${savedBillNo}`
                : savedBillId
                  ? ` • Bill #${savedBillId}`
                  : ""}
              {orderType === "dine_in" && tableId
                ? ` • Table: ${tableLabel}`
                : ""}
            </p>
          </div>
        </div>
        <button onClick={() => navigate(-1)} className="back_btns">Back</button>
      </div>

      <div
        className="flex overflow-y-auto"
        style={{ maxHeight: "calc(95vh - 200px)" }}
      >
        {/* ═══ LEFT — Bill breakdown ═══ */}
        <div className="flex-1 p-3 border-r border-white/10 space-y-4">
          {/* "Bill already saved" wali line hata di (header me Bill # pehle se
              dikhta hai) — sirf baaki paisa ho tab ye dabba dikhe */}
          {isReprint && reprintRemainingDue > 0 && (
            <div className=" main_bill_payment">
              <div className="text-red-300 font-bold text-base">
                Remaining Due: ₹{reprintRemainingDue.toFixed(2)}
              </div>
            </div>
          )}

          <BillItemsTable orderItems={orderItems} />

          <BillBreakdown
            subTotal={subTotal}
            taxBreakdown={taxBreakdown}
            chargeBreakdown={chargeBreakdown}
            totalItemQty={totalItemQty}
            discountAmount={discountAmount}
            roundOff={roundOff}
            grandTotal={grandTotal}
            isAdvance={isAdvance}
            maxWalletUse={maxWalletUse}
            afterWalletTotal={afterWalletTotal}
            useWallet={useWallet}
            isReprint={isReprint}
            reprintWalletUsed={reprintWalletUsed}
            reprintRemainingDue={reprintRemainingDue}
            advanceRemaining={advanceRemaining}
          />

          <fieldset disabled={isOrderClosed} style={{ display: "contents", border: 0, padding: 0, margin: 0 }}>
          <BillPaymentSection
            paymentSplits={paymentSplits}
            setPaymentSplits={setPaymentSplits}
            allModes={allModes}
            isLending={isLending}
            isAdvance={isAdvance}
            isReprint={isReprint}
            afterWalletTotal={afterWalletTotal}
            advanceApplied={maxWalletUse}
            givenAmount={givenAmount}
            setGivenAmount={setGivenAmount}
            lendingRemaining={lendingRemaining}
            returnAmt={returnAmt}
          />
          </fieldset>
        </div>

        <fieldset disabled={isOrderClosed} style={{ display: "contents", border: 0, padding: 0, margin: 0 }}>
        <BillRightPanel
          customer={customer}
          setCustomer={setCustomer}
          phoneError={phoneError}
          setPhoneError={setPhoneError}
          customerSearch={customerSearch}
          setCustomerSearch={setCustomerSearch}
          customerList={customerList}
          setCustomerList={setCustomerList}
          selectedCustomerId={selectedCustomerId}
          setSelectedCustomerId={setSelectedCustomerId}
          walletBalance={walletBalance}
          useWallet={useWallet}
          setUseWallet={setUseWallet}
          isAdvance={isAdvance}
          isReprint={isReprint}
          grandTotal={grandTotal}
          maxWalletUse={maxWalletUse}
          afterWalletTotal={afterWalletTotal}
          advanceRemaining={advanceRemaining}
          isLending={isLending}
          discountMode={discountMode}
          setDiscountMode={setDiscountMode}
          discountPct={discountPct}
          setDiscountPct={setDiscountPct}
          couponCode={couponCode}
          setCouponCode={setCouponCode}
          couponDiscount={couponDiscount}
          setCouponDiscount={setCouponDiscount}
          discountAmount={discountAmount}
          subTotal={subTotal}
          activeOffers={activeOffers}
          applyCoupon={applyCoupon}
          applyOfferDirect={applyOfferDirect}
          couponBlocked={couponBlocked}
          discountBlocked={discountBlocked}
          noDiscountEligibleItems={noDiscountEligibleItems}
        />
        </fieldset>
      </div>

      <BillDeliverySection
        orderType={orderType}
        orderId={orderId}
        currentStatus={currentStatus}
        setCurrentStatus={setCurrentStatus}
        statusLoading={statusLoading}
        setStatusLoading={setStatusLoading}
        estimatedTime={estimatedTime}
        setEstimatedTime={setEstimatedTime}
        confirmDialog={confirmDialog}
        setConfirmDialog={setConfirmDialog}
        isOnlineOrder={isOnlineOrder}
      />

      <div className="flex justify-between gap-3 modal_footer px-3 py-3">
          <button onClick={() => navigate(-1)} className="cancel_btn">
            Cancel
          </button>
          {!isReprint && currentStatus !== "completed" && !orderCancelled && (
            <button
              onClick={() => setShowCancelOrderModal(true)}
              className="cancel_btn"
              style={{ background: "rgba(220,38,38,0.2)", border: "1px solid rgba(248,113,113,0.4)", color: "#f87171" }}
            >
              {cancelRequestPending ? "Cancel Pending" : "Cancel Order"}
            </button>
          )}
        <div className="flex justify-end gap-3" style={{ width: "50%" }}>
          {isReprint &&
            currentStatus !== "completed" &&
            (orderType !== "delivery" || !isOnlineOrder || currentStatus === "out_for_delivery") && (
              <button
                onClick={openCloseConfirm}
                disabled={loading || cancelRequestPending || orderCancelled}
                className="update_btn disabled:opacity-50"
                style={{
                  background: "rgba(239,68,68,0.2)",
                  border: "1px solid rgba(248,113,113,0.35)",
                  color: "#F94E34",
                }}
              >
                {loading
                  ? "Processing..."
                  : orderCancelled
                    ? "Order Cancelled"
                  : isLending
                    ? "Save Due & Close"
                    : isAdvance && advanceRemaining > 0
                      ? `Save Advance & Close (Due: ₹${isReprint ? reprintRemainingDue.toFixed(2) : advanceRemaining.toFixed(2)})`
                      : orderType === "dine_in"
                        ? "Close Table"
                        : "Delivery Done"}
              </button>
            )}

          <button
            onClick={() => { if (blockIfCancelPending()) return; setShowPreview(true); }}
            disabled={loading || cancelRequestPending || orderCancelled}
            className="update_btn disabled:opacity-50"
          >
            {loading
              ? "Saving..."
              : orderCancelled
                ? "Order Cancelled"
              : isReprint
                ? "Reprint Bill"
                : "Print Bill"}
          </button>
        </div>
      </div>

      <BillPreviewModal
        isOpen={showPreview}
        loading={loading}
        billData={{
          business_name: branch.business_name || "",
          restaurant_name: branch.branch_name || "Restaurant",
          outlet_name: branch.outlet_name || "",
          lic_no: branch.lic_no || "",
          bill_title: branch.bill_title || "",
          restaurant_address: branch.address || "",
          gstin: branch.gst_no || "",
          upi_id: branch.upi_id || "",
          upi_payee_name: branch.upi_payee_name || "",
          uniqueOrderId: billUniqueOrderId || uniqueOrderId || orderId,
          captain_name: getStaffName() || branch.captain_name || "",
          customer_name: customer.name,
          customer_phone: customer.phone,
          billNo: billUniqueOrderId || uniqueOrderId || savedBillNo,
          table_no: tableId ? tableLabel : null,
          date_time: new Date().toLocaleString("en-IN"),
          items: orderItems.map((i) => ({
            name: i.dg09_name,
            qty: i.qty,
            rate: Number(i.price ?? i.basePrice).toFixed(2),
            total: ((i.price ?? i.basePrice) * i.qty).toFixed(2),
            remark: [...(i.predefinedRemarks || []), i.qtyRemark || ""].filter(Boolean).join(", "),
          })),
          subtotal: subTotal.toFixed(2),
          tax_breakdown: taxBreakdown,
          charge_breakdown: chargeBreakdown,
          total_charges: totalCharges,
          discount: discountAmount.toFixed(2),
          total_amount: grandTotal.toFixed(2),
          round_off: roundOff,
          given_amount: hasCash && givenAmt > 0 ? givenAmt.toFixed(2) : "",
          return_amount: hasCash && givenAmt > 0 ? returnAmt.toFixed(2) : "",
          payment_splits: getFinalSplits(),
          paymentMethod: paymentSplits.map((p) => p.mode).join("+"),
          wallet_used: useWallet || isAdvance ? maxWalletUse.toFixed(2) : 0,
          advance_used: isAdvance ? maxWalletUse.toFixed(2) : 0,
          is_lending: isLending,
          is_advance: isAdvance,
          remaining_amount: isLending
            ? lendingRemaining.toFixed(2)
            : isAdvance
              ? advanceRemaining.toFixed(2)
              : 0,
        }}
        onConfirm={() => {
          setShowPreview(false);
          handlePrintBill();
        }}
        onClose={() => setShowPreview(false)}
      />

      <CancelOrderModal
        isOpen={showCancelOrderModal}
        onClose={() => setShowCancelOrderModal(false)}
        orderId={orderId}
        onCancelled={() => navigate(-1)}
      />

      {/* ── Close Table confirm ── */}
      {showCloseConfirm && (
        <div
          onClick={() => setShowCloseConfirm(false)}
          style={{
            position: "fixed", inset: 0, zIndex: 9999,
            background: "rgba(0,0,0,0.55)",
            backdropFilter: "blur(6px)",
            display: "flex", alignItems: "center", justifyContent: "center",
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              background: "#fff",
              borderRadius: 24,
              padding: "36px 32px 28px",
              width: 320,
              textAlign: "center",
              boxShadow: "0 24px 64px rgba(0,0,0,0.25), 0 0 0 1px rgba(239,68,68,0.2)",
            }}
          >
            <div style={{
              width: 80, height: 80, borderRadius: "50%",
              background: "rgba(239,68,68,0.1)",
              border: "3px solid #F94E34",
              margin: "0 auto 20px",
              display: "flex", alignItems: "center", justifyContent: "center",
              fontSize: 38,
              boxShadow: "0 0 0 6px rgba(239,68,68,0.08)",
            }}>
              🔒
            </div>

            <div style={{ fontSize: 20, fontWeight: 800, color: "#1e293b", marginBottom: 8 }}>
              Are you sure?
            </div>

            <div style={{ fontSize: 13, color: "#64748b", lineHeight: 1.6, marginBottom: 28 }}>
              Close this table with{" "}
              <span style={{
                fontWeight: 700, color: "#F94E34",
                background: "rgba(239,68,68,0.1)",
                padding: "2px 8px", borderRadius: 6,
              }}>
                {paymentSplits.map((p) => p.mode).join(" + ")}
              </span>
              {" "}— ₹{afterWalletTotal.toFixed(2)}?
            </div>

            <div style={{ display: "flex", gap: 12 }}>
              <button
                onClick={() => setShowCloseConfirm(false)}
                style={{
                  flex: 1, padding: "12px", borderRadius: 12,
                  fontSize: 14, fontWeight: 700,
                  background: "#f1f5f9", border: "1px solid #e2e8f0",
                  color: "#64748b", cursor: "pointer",
                }}
              >
                ✕ Cancel
              </button>
              <button
                onClick={handleCloseTable}
                disabled={loading}
                style={{
                  flex: 1, padding: "12px", borderRadius: 12,
                  fontSize: 14, fontWeight: 700,
                  background: "linear-gradient(135deg, #F94E34, rgba(239,68,68,0.75))",
                  border: "none", color: "#fff", cursor: "pointer",
                  boxShadow: "0 4px 14px rgba(239,68,68,0.4)",
                  opacity: loading ? 0.6 : 1,
                }}
              >
                {loading ? "Processing..." : "✓ Yes, Close"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}