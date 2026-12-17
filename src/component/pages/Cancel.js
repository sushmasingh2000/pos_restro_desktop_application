import { useState } from "react";
import toast from "react-hot-toast";
import { apiConnectorPost } from "../../utils/APIConnector";
import { endpoint } from "../../utils/APIRoutes";
import { useQuery, useQueryClient } from "react-query";
import Swal from "sweetalert2";

const CANCEL_REASONS = [
  "Cancelled by customer",
  "Item not available",
  "Customer no-show",
  "Duplicate order",
  "Order placed by mistake",
  "Other",
];

// "pending" | "rejected" | null — staff ke cancel request ki current halat.
// Modal aur Cancel buttons dono yahi use karte hain.
// result = { status: cancel-request status, order_status: order ka asli status }
export function useCancelRequestInfo(orderId) {
  const { data } = useQuery(
    ["cancel_request_status", orderId],
    () => apiConnectorPost(endpoint.cancel_request_status_api, { orderId }),
    { enabled: !!orderId, refetchInterval: 10000, refetchOnWindowFocus: true }
  );
  return data?.data?.result || {};
}

export function useCancelRequestStatus(orderId) {
  return useCancelRequestInfo(orderId).status || null;
}

export default function CancelOrderModal({ isOpen, onClose, orderId, onCancelled }) {
  const [selectedReason, setSelectedReason] = useState("");
  const [customReason, setCustomReason] = useState("");
  // Khana ban chuka tha → stock wapas nahi jayega, wastage report me aayega
  const [addToWastage, setAddToWastage] = useState(false);
  const [loading, setLoading] = useState(false);
  // Branch admin ne approval ON kiya ho to staff ka cancel "pending" rehta hai
  const cancelRequestStatus = useCancelRequestStatus(isOpen ? orderId : null);
  const isPending = cancelRequestStatus === "pending";

  const reason = selectedReason === "Other" ? customReason : selectedReason;
  const client = useQueryClient();
  const handleCancel = async () => {
    if (!reason.trim()) {
      toast.error("Cancel reason is required!");
      return;
    }

    const result = await Swal.fire({
      title: "Are you sure?",
      text: addToWastage
        ? "Order cancel hoga aur prepared items ka stock wastage me jayega."
        : "All items of this order will be cancelled permanently.",
      icon: "warning",
      showCancelButton: true,
      confirmButtonColor: "#dc2626",
      cancelButtonColor: "#6b7280",
      confirmButtonText: "Yes, Cancel it!",
      cancelButtonText: "No",
    });

    if (!result.isConfirmed) return;

    setLoading(true);

    try {
      const res = await apiConnectorPost(endpoint.cancel_order_api, {
        orderId,
        reason: reason.trim(),
        add_to_wastage: addToWastage,
      });

      if (res?.data?.success && res?.data?.pending) {
        // Order cancel nahi hua, admin approval ka wait
        toast.success(res.data.message || "Cancel request sent to admin");
        client.invalidateQueries(["cancel_request_status", orderId]);
        setAddToWastage(false);
        client.refetchQueries("get_table");
        onClose();
      } else if (res?.data?.success) {
        toast.success(res?.data?.message || "Order cancelled!");
        setAddToWastage(false);
        client.refetchQueries("get_table");
        client.removeQueries("getOrdersByTable");
        client.invalidateQueries(["pending-orders"]);
        client.invalidateQueries(["pending-count"]);
        window.dispatchEvent(new Event("orders-updated"));
        onCancelled?.();
        onClose();
      } else {
        toast.error(res?.data?.message || "Cancel not");
      }
    } catch (err) {
      console.error(err);
      toast.error("server Error");
    }

    setLoading(false);
  };

  const handleClose = () => {
    setSelectedReason("");
    setCustomReason("");
    setAddToWastage(false);
    onClose();
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 -mt-36
      " style={{background: "#0e2a47b5"}}>
      <div className="Order_Details_modal">
        {/* HEADER */}
        <div className="Order_Details_modal_header">
          <div className="flex items-center gap-3">
            <div className="modal_header_icon">🚫</div>
            <div>
              <h2>Cancel Order</h2>
              <p>Order #{orderId}</p>
            </div>
          </div>
          <button onClick={onClose}>×</button>
        </div>
        {/* Header */}


        {/* Body */}
        <div className="p-3 space-y-4">

          {/* Warning */}
          <div className="cancel_order_message" >
            {isPending
              ? "⏳ Cancel request pending — waiting for admin approval. Order stays active until approved."
              : cancelRequestStatus === "rejected"
                ? "Admin rejected the earlier cancel request. You can request again."
                : "This order will be permanently canceled. The table will become free."}
          </div>

          {/* Reason buttons */}
          <div className="order_cancel_tabs">
            <label> Cancel Reason <span className="text-red-500">*</span></label>
            <div className="grid grid-cols-2 gap-2">
              {CANCEL_REASONS.map((r) => (
                <button
                  key={r}
                  onClick={() => setSelectedReason(r)}
                  className="ordesr_cancel_btn"
                  style={selectedReason === r
                    ? { background: "rgba(239,68,68,0.25)", border: "1px solid rgba(248,113,113,0.5)", color: "#fca5a5" }
                    : {}
                  }
                >
                  {r}
                </button>
              ))}
            </div>
          </div>

          {/* Custom reason — sirf "Other" select karne pe */}
          {selectedReason === "Other" && (
            <div>
              <label className="order_paira mb-1 block">
                Reason likhо *
              </label>
              <textarea
                value={customReason}
                onChange={e => setCustomReason(e.target.value)}
                placeholder="Cancel ki wajah likhо..."
                rows={3}
                className="w-full px-3 py-2 rounded-xl text-sm text-dark placeholder-white/30 bg-white/10 border border-white/20 focus:outline-none focus:border-red-400/50 transition-all resize-none"
              />
            </div>
          )}

          {/* Wastage — jab KOT ja chuka ho aur khana ban gaya ho */}
          <label className="flex items-start gap-2 cursor-pointer order_paira">
            <input
              type="checkbox"
              checked={addToWastage}
              onChange={(e) => setAddToWastage(e.target.checked)}
              className="mt-1"
            />
            <span>
              <b>Food already prepared — add to wastage</b>
              <br />
              <small style={{ opacity: 0.75 }}>
                Tick karne par KOT items ka stock inventory me wapas nahi jayega, Wastage Report me dikhega.
              </small>
            </span>
          </label>
        </div>

        {/* Footer */}
        <div
          className="flex justify-between gap-3 modal_footer px-3 py-3">
          <button
            onClick={handleClose}
            className="cancel_btn">
            ✕ Back
          </button>

          <button
            onClick={handleCancel}
            disabled={loading || isPending || !reason.trim()}
            className="px-6 py-2.5 rounded-xl text-sm font-bold transition disabled:opacity-40"
            style={{
              background: "linear-gradient(135deg, #dc2626, #b91c1c)",
              color: "#fff",
              boxShadow: "0 4px 20px rgba(220,38,38,0.4)",
            }}
          >
            {loading ? "Cancelling..." : isPending ? "⏳ Cancel Pending" : "🚫 Confirm Cancel"}
          </button>
        </div>
      </div>
    </div>
  );
}