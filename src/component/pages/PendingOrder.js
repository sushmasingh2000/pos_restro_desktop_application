import React, { useState, useMemo, useEffect } from "react";
import { useQuery, useQueryClient } from "react-query";
import { apiConnectorPost, apiConnectorGet } from "../../utils/APIConnector";
import { endpoint } from "../../utils/APIRoutes";
import { useNavigate } from "react-router-dom";
import PosTab from "../Layout/PosTab";

export default function PendingOrder() {
  const [activeTab, setActiveTab] = useState("ALL SECTIONS");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const limit = 8;

  const { data: branchProfileData } = useQuery(
    ["branch_profile"],
    () => apiConnectorGet(endpoint.branch_profile_api),
    { refetchOnWindowFocus: false, retry: false, staleTime: 30 * 60 * 1000 }
  );
  const features = branchProfileData?.data?.result?.features || {};

  const tabs = [
    "ALL SECTIONS",
    "DINE IN",
    "TAKE AWAY",
    "DOOR DELIVERY",
    features.table_qr && "TABLE QR",
    features.takeaway && "QR ORDER",
    // "PARK ITEMS",
  ].filter(Boolean);

  // Search pehle sirf current page (8 orders) me hota tha; ab backend ko
  // jaata hai taaki dusre page ka pending order bhi mile. 400ms debounce.
  const [debouncedSearch, setDebouncedSearch] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search.trim()), 400);
    return () => clearTimeout(t);
  }, [search]);
  useEffect(() => { setPage(1); }, [debouncedSearch]);

  const getApiParams = (tab) => {
    const base = { page, limit, status: ["pending"], ...(debouncedSearch ? { search: debouncedSearch } : {}) };
    if (tab === "ALL SECTIONS") return base;
    if (tab === "TABLE QR") return { ...base, qrOnly: true };
    if (tab === "QR ORDER") return { ...base, takeawayQrOnly: true };
    if (tab === "DINE IN") return { ...base, orderType: "dine_in" };
    if (tab === "TAKE AWAY") return { ...base, orderType: "takeaway" };
    if (tab === "DOOR DELIVERY") return { ...base, orderType: "delivery" };
    // if (tab === "PARK ITEMS")    return { ...base, orderType: "park-items" };
    return base;
  };

  const { data, isLoading } = useQuery(
    ["pending-orders", activeTab, page, debouncedSearch],
    () => apiConnectorPost(endpoint.order_branch_status_api, getApiParams(activeTab)),
    { keepPreviousData: true }
  );

  const orders = data?.data?.result?.orders || [];
  const pagination = data?.data?.result?.pagination || {};

  // Pehle yahan 6 alag API calls jaati thi (har tab ke count ke liye ek),
  // har 30 sec par — aur har call pura orders+bills join chalati thi sirf
  // pagination.total nikalne ke liye. Backend ka `-counts` endpoint ye saare
  // 6 numbers ek hi query me de deta hai, isliye ab ek hi call jaati hai.
  const { data: countsRes } = useQuery(
    ["pending-count", "summary"],
    () => apiConnectorPost(endpoint.order_branch_status_counts_api, { status: ["pending"] }),
    { refetchInterval: 30000, keepPreviousData: true }
  );
  const c = countsRes?.data?.result || {};

  // Order kahin bhi badle (bill/table close, naya KOT, cancel) to counts aur
  // list turant refresh karo. Pehle sirf upar wala 30 sec ka timer tha, isliye
  // table close karne ke baad bhi order "pending" me dikhta rehta tha. PosTab
  // pehle se yahi event sunta hai — Bill.js, POS.js aur Cancel.js isko bhejte hain.
  useEffect(() => {
    const onOrdersUpdated = () => {
      queryClient.invalidateQueries("pending-count");
      queryClient.invalidateQueries("pending-orders");
    };
    window.addEventListener("orders-updated", onOrdersUpdated);
    return () => window.removeEventListener("orders-updated", onOrdersUpdated);
  }, [queryClient]);

  const tabCounts = {
    "ALL SECTIONS": c.all || 0,
    "DINE IN": c.dine_in || 0,
    "TAKE AWAY": c.takeaway || 0,
    "DOOR DELIVERY": c.delivery || 0,
    "TABLE QR": c.qr || 0,
    "QR ORDER": c.qr_takeaway || 0,
  };

  // FORMAT ORDERS
  const formattedOrders = useMemo(() => {
    return orders.map((order) => {
      const createdAt = new Date(order.dg06_created_at);

      return {
        orderId: order.unique_order_id,
        rawId: order.dg06_order_id,
        date: createdAt.toLocaleDateString("en-GB"),
        time: createdAt.toLocaleTimeString(),
        tableNo: order.dg05_table_name || order.dg06_table_id || "N/A",
        rawTableId: order.dg06_table_id,
        subTotal: Number(order.dg06_subtotal || 0),
        tax: Number(order.dg06_tax || 0),
        charge: Number(order.dg06_charges || 0),
        discount: Number(order.dg06_discount || 0),
        totalAmount: Number(order.dg06_total_amount || 0),
        paymentMethod: order.dg010_payment_method || "N/A",
        paymentStatus: order.dg010_payment_status || "pending",
        status: order.dg06_status,
        type: order.dg06_order_type,
        items: (order.items || []).map((item) => ({
          id: item.dg07_menu_id,
          dg09_name: item.dg07_menu_name_snapshot,
          price: Number(item.dg07_price || 0),
          tax_group_id: item.dg09_tax_group_id,
          basePrice: Number(item.dg07_base_price || item.dg07_price || 0),
          qty: Number(item.dg07_quantity || 0),
          total: Number(item.dg07_total || 0),
          qtyRemark: item.dg07_item_remark || "",
          globalRemark: item.dg07_global_remark || "",
          predefinedRemarks: item.dg07_predefined_remark
            ? [item.dg07_predefined_remark]
            : [],
        })),
        customerName: order.dg06_customer_name || "",      // ← ADD
        customerPhone: order.dg06_customer_phone || "",    // ← ADD  
        customerAddress: order.dg06_delivery_address || "",
        // items: order.items || [],
        billId: order.dg010_bill_id || null,
        billNo: order.dg06_bill_no || null,
      };
    });
  }, [orders]);

  // SEARCH FILTER ONLY
  const filteredOrders = useMemo(() => {
    return formattedOrders; // search ab backend karta hai
  }, [formattedOrders]);

  const handleView = (order) => {
    if (order.type === "takeaway" || order.type === "delivery") {
      const editingOrder = {
        orderId: order.rawId,
        uniqueId: order.orderId,
        items: order.items,
        billId: order.billId,
        billNo: order.billNo,
        status: order.status,
        customerName: order.customerName,
        customerPhone: order.customerPhone,
        customerAddress: order.customerAddress,
      };
      const posType = order.type === "takeaway" ? "take-away" : "delivery";
      navigate(`/pos/${posType}`, { state: { editingOrder } });
      return;
    }

    navigate("/bill", {
      state: {
        orderItems: order.items,
        uniqueOrderId: order.orderId,
        orderId: order.rawId,
        tableId: order.rawTableId,
        orderType: order.type,
        tableNameMap: order.rawTableId ? { [order.rawTableId]: order.tableNo } : {},
        existingBillId: order.billId,
        deliveryCustomerName: order?.customerName || "",
        deliveryCustomerPhone: order?.customerPhone || "",
        deliveryCustomerAddress: order?.customerAddress || "",
      },
    });
  };

  return (
    <div className="">
      <PosTab />
      <div className="main_cards mt-3">
        <div className="chart_header ">
          <div className="chart_heading">
            <h4><span class="live-dot"></span> Pending Orders</h4>
            <p>Daily performance overview</p>
          </div>

          {/* FILTERS */}
          <div className="flex">
            <div className="flex gap-2 live_filters">

              {tabs.map((tab) => {
                const count = tabCounts[tab] || 0;
                return (
                  <button
                    key={tab}
                    onClick={() => { setActiveTab(tab); setPage(1); }}
                    className={activeTab === tab ? "active_tab" : ""}
                  >
                    {tab}
                    {count > 0 && (
                      <span style={{
                        background: tab === "ALL SECTIONS" ? "#6366f1"
                          : tab === "DINE IN" ? "#f59e0b"
                            : tab === "TAKE AWAY" ? "#2563eb"
                              : tab === "DOOR DELIVERY" ? "#ef4444"
                                : tab === "TABLE QR" ? "#8b5cf6"
                                  : tab === "QR ORDER" ? "#0891b2"
                                    : "#10b981",
                        color: "#fff", borderRadius: "50%",
                        fontSize: 10, padding: "1px 5px", marginLeft: 6,
                      }}>
                        {count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

          </div>
        </div>


        {/* TABLE */}
        <div className="main_table_container" style={{ borderRadius: "0", border: "0" }}>
          <div className="overflow-x-auto">

            <table className="w-full ">
              <thead >
                <tr>
                  {[
                    "S.No.",
                    "Order Id",
                    "Date",
                    "Time",
                    "Type",
                    "Table No",
                    "SubTotal",
                    "Discount",
                    "Charge",
                    "Tax",
                    "Paid",
                    "MOP",
                    "Status",
                    "Action",
                  ].map((h) => (
                    <th key={h} >{h}</th>
                  ))}
                </tr>
              </thead>

              <tbody>
                {isLoading ? (
                  <tr>
                    <td colSpan="14" className="text-center p-6">
                      Loading...
                    </td>
                  </tr>
                ) : filteredOrders.length === 0 ? (
                  <tr>
                    <td colSpan="14" className="text-center p-6">
                      No pending orders found
                    </td>
                  </tr>
                ) : (
                  filteredOrders.map((order, index) => (
                    <tr
                      key={order.orderId}
                      className="text-center border-b border-white/5 hover:bg-white/5"
                    >
                      <td>
                        {(page - 1) * limit + index + 1}
                      </td>

                      {/*  FIX: long ID break */}
                      <td >
                        {order.orderId}
                      </td>

                      <td>{order.date}</td>
                      <td>{order.time}</td>

                      <td>
                        {order.type === "dine_in"
                          ? "Dine In"
                          : order.type === "takeaway"
                            ? "TakeAway"
                            : order.type === "delivery"
                              ? "Door Delivery"
                              : "--"}
                      </td>

                      <td>{order.tableNo}</td>
                      <td>₹{order.subTotal}</td>
                      <td>₹{order.discount}</td>
                      <td>₹{order.charge}</td>
                      <td>₹{order.tax}</td>

                      <td className="p-2 text-green-400 font-semibold">
                        ₹{order.totalAmount}
                      </td>

                      <td>{order.paymentMethod}</td>

                      <td>
                        <span
                          className={`px-3 py-1 rounded-full text-xs ${order.status === "completed"
                            ? "green_bg"
                            : "yellow_bg"
                            }`}
                        >
                          {order.status}
                        </span>
                      </td>

                      <td>
                        <button
                          onClick={() => handleView(order)}
                          className="purple_bg"
                        >
                          View
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>

          </div>
        </div>

        {/* PAGINATION */}
        <div className="flex justify-between mt-4 text-sm">
          <button
            disabled={page === 1}
            onClick={() => setPage(page - 1)}
            className="px-3 py-1 bg-white/10 rounded disabled:opacity-30"
          >
            Prev
          </button>

          <div>
            Page {page} / {pagination?.totalPages || 1}
          </div>

          <button
            disabled={page === pagination?.totalPages}
            onClick={() => setPage(page + 1)}
            className="px-3 py-1 bg-white/10 rounded disabled:opacity-30"
          >
            Next
          </button>
        </div>
      </div>

    </div>
  );
}