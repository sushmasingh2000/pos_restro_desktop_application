import React, { useState, useMemo } from "react";
import { useQuery, useQueries } from "react-query";
import { apiConnectorPost, apiConnectorGet } from "../../utils/APIConnector";
import { endpoint } from "../../utils/APIRoutes";
import { useNavigate } from "react-router-dom";
import PosTab from "../Layout/PosTab";

export default function PendingOrder() {
  const [activeTab, setActiveTab] = useState("ALL SECTIONS");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const navigate = useNavigate();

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

  const getApiParams = (tab) => {
    const base = { page, limit, status: ["pending"] };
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
    ["pending-orders", activeTab, page],
    () => apiConnectorPost(endpoint.order_branch_status_api, getApiParams(activeTab)),
    { keepPreviousData: true }
  );

  const orders = data?.data?.result?.orders || [];
  const pagination = data?.data?.result?.pagination || {};

  const countQueries = useQueries([
    { queryKey: ["pending-count", "all"], queryFn: () => apiConnectorPost(endpoint.order_branch_status_api, { page: 1, limit: 1, status: ["pending"] }), refetchInterval: 30000 },
    { queryKey: ["pending-count", "dine_in"], queryFn: () => apiConnectorPost(endpoint.order_branch_status_api, { page: 1, limit: 1, status: ["pending"], orderType: "dine_in" }), refetchInterval: 30000 },
    { queryKey: ["pending-count", "takeaway"], queryFn: () => apiConnectorPost(endpoint.order_branch_status_api, { page: 1, limit: 1, status: ["pending"], orderType: "takeaway" }), refetchInterval: 30000 },
    { queryKey: ["pending-count", "delivery"], queryFn: () => apiConnectorPost(endpoint.order_branch_status_api, { page: 1, limit: 1, status: ["pending"], orderType: "delivery" }), refetchInterval: 30000 },
    { queryKey: ["pending-count", "table_qr"], queryFn: () => apiConnectorPost(endpoint.order_branch_status_api, { page: 1, limit: 1, status: ["pending"], qrOnly: true }), refetchInterval: 30000 },
    { queryKey: ["pending-count", "qr_order"], queryFn: () => apiConnectorPost(endpoint.order_branch_status_api, { page: 1, limit: 1, status: ["pending"], takeawayQrOnly: true }), refetchInterval: 30000 },
    // { queryKey: ["pending-count", "park"],     queryFn: () => apiConnectorPost(endpoint.order_branch_status_api, { page: 1, limit: 1, status: ["pending"], orderType: "park-items" }), refetchInterval: 30000 },
  ]);

  const tabCounts = {
    "ALL SECTIONS": countQueries[0]?.data?.data?.result?.pagination?.total || 0,
    "DINE IN": countQueries[1]?.data?.data?.result?.pagination?.total || 0,
    "TAKE AWAY": countQueries[2]?.data?.data?.result?.pagination?.total || 0,
    "DOOR DELIVERY": countQueries[3]?.data?.data?.result?.pagination?.total || 0,
    "TABLE QR": countQueries[4]?.data?.data?.result?.pagination?.total || 0,
    "QR ORDER": countQueries[5]?.data?.data?.result?.pagination?.total || 0,
    // "PARK ITEMS":    countQueries[6]?.data?.data?.result?.pagination?.total || 0,
  };

  // FORMAT ORDERS
  const formattedOrders = useMemo(() => {
    return orders.map((order) => {
      const createdAt = new Date(order.dg06_created_at);

      return {
        orderId: order.unique_order_id,
        rawId: order.dg06_order_id,
        date: createdAt.toLocaleDateString(),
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
    return formattedOrders.filter((order) =>
      order.orderId?.toLowerCase().includes(search.toLowerCase())
    );
  }, [formattedOrders, search]);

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