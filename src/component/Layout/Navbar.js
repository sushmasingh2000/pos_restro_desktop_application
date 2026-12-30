import MenuIcon from "@mui/icons-material/Menu";
import { useNavigate } from "react-router-dom";
import { useQuery } from "react-query";
import { useState, useEffect, useRef } from "react";
import { apiConnectorPost, apiConnectorGet, apiConnectorPostLive, apiConnectorGetLive, triggerLocalCacheNow, triggerLocalSyncNow } from "../../utils/APIConnector";
import toast from "react-hot-toast";
import { endpoint } from "../../utils/APIRoutes";
import useAppMode from "../../hooks/useAppMode";
import { frontend } from "../../domain";
import logo from "../../assets/images/logo/favicon.png";
import { clearStaff, getStaff, isStaffMode, onStaffChange } from "../../utils/staffSession";

const Navbar = ({ toggleSidebar }) => {
  const navigate = useNavigate();

  const type = localStorage.getItem("role");

  const [showDropdown, setShowDropdown] = useState(false);
  const [showSubDropdown, setShowSubDropdown] = useState(false);
  const [prevCount, setPrevCount] = useState(null);
  const [switchingOffline, setSwitchingOffline] = useState(false);
  const [switchingOnline, setSwitchingOnline] = useState(false);
  const audioRef = useRef(null);
  const subDropRef = useRef(null);
  const notifDropRef = useRef(null);

  const showBell = type !== "business_owner" && type !== "master_admin";
  const { appMode, rawOnline, startOfflineMode, goOnlineMode } = useAppMode();

  // Staff login ON ho to naam + "Switch Staff" (dobara OTP nahi lagta)
  const [, redraw] = useState(0);
  useEffect(() => onStaffChange(() => redraw((n) => n + 1)), []);
  const staff = isStaffMode() ? getStaff() : null;

  const handleStartOffline = async () => {
    setSwitchingOffline(true);
    const cached = await triggerLocalCacheNow(); // best-effort fresh sync before switching
    setSwitchingOffline(false);
    if (!cached) {
      toast.error("Offline cache could not refresh — menu/orders may be outdated until next retry.");
    }
    startOfflineMode();
  };

  const handleGoOnline = async () => {
    setSwitchingOnline(true);
    const synced = await triggerLocalSyncNow(); // push pending offline orders/bills before switching
    setSwitchingOnline(false);
    if (!synced) {
      toast.error("Could not push offline orders yet — they'll sync automatically in the background, check again shortly.");
    }
    goOnlineMode();
  };

  // ── Branch name ──
  const { data: branchData } = useQuery(
    ["branch_profile"],
    () => apiConnectorGet(endpoint.branch_profile_api),
    { refetchOnWindowFocus: true, retry: false, staleTime: 5 * 60 * 1000 }
  );
  const branchName = branchData?.data?.result?.branch_name || "";
  const bannerText = branchData?.data?.result?.banner_text || "";
  const branchFeatures = branchData?.data?.result?.features || {};
  const deliveryToken = branchData?.data?.result?.delivery_token || null;
  const deliveryLink = deliveryToken && branchFeatures.door_delivery ? `${frontend}/delivery/${deliveryToken}` : null;
  const [linkCopied, setLinkCopied] = useState(false);
  const takeawayToken = branchData?.data?.result?.takeaway_token || null;
  const takeawayLink = takeawayToken && branchFeatures.takeaway ? `${frontend}/takeaway/${takeawayToken}` : null;
  const [takeawayLinkCopied, setTakeawayLinkCopied] = useState(false);

  const copyDeliveryLink = () => {
    if (!deliveryLink) return;
    navigator.clipboard.writeText(deliveryLink).then(() => {
      setLinkCopied(true);
      setTimeout(() => setLinkCopied(false), 2000);
    });
  };

  const copyTakeawayLink = () => {
    if (!takeawayLink) return;
    navigator.clipboard.writeText(takeawayLink).then(() => {
      setTakeawayLinkCopied(true);
      setTimeout(() => setTakeawayLinkCopied(false), 2000);
    });
  };

  // ── Subscription alert ──
  // Offline mode mein bhi internet ho to subscription/notifications live se
  // padho — local backend ka offline jawab nakli ("Offline Mode", 999 days) /
  // khali hota hai, isliye expiry alert aur customer-order bell gayab ho jaate the.
  const readLive = appMode === "offline" && rawOnline;

  // App khulte hi (pehle se logged-in session ke liye bhi) online + internet
  // hone par ek baar local cache seed karo — warna jis user ne "Start Offline
  // Order" kabhi dabaya hi nahi, uska menu/tables local mein hota hi nahi.
  // App khulte waqt local backend ko chalu hone me ~10-20 sec lagte hain —
  // pehli koshish aksar usse pehle chali jaati thi, fail hoti thi aur phir
  // kabhi nahi hoti. Tab offline file me user save hi nahi hota (khaas kar
  // update ke baad) aur net jaate hi "Invalid token". Ab safal hone tak har
  // 10 sec me dobara (max ~5 min).
  const cacheSeededRef = useRef(false);
  useEffect(() => {
    if (cacheSeededRef.current) return;
    if (appMode !== "online" || !rawOnline) return;
    if (!localStorage.getItem("token")) return;
    cacheSeededRef.current = true;
    let tries = 0;
    let timer = null;
    let stopped = false;
    let succeeded = false;
    const attempt = async () => {
      if (stopped || !localStorage.getItem("token")) return;
      const ok = await triggerLocalCacheNow();
      if (ok) succeeded = true;
      else if (!stopped && ++tries < 30) timer = setTimeout(attempt, 10000);
    };
    attempt();
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      if (!succeeded) cacheSeededRef.current = false; // safal nahi hua tha — agli baar phir koshish
    };
  }, [appMode, rawOnline]);

  const { data: subData } = useQuery(
    ["my_subscription_nav", readLive],
    () => (readLive
      ? apiConnectorGetLive(endpoint.get_my_subscription)
      : apiConnectorGet(endpoint.get_my_subscription)),
    {
      refetchOnWindowFocus: false,
      retry: false,
      staleTime: 5 * 60 * 1000,
      enabled: type !== "master_admin",
    }
  );
  const sub = subData?.data?.result;
  const daysLeft = sub?.days_left !== undefined ? Number(sub.days_left) : 999;
  const isExpired = sub ? (sub.is_expired || daysLeft <= 0) : false;
  const showSubAlert = sub && !isExpired && daysLeft <= 15;

  useEffect(() => {
    const handler = (e) => {
      if (subDropRef.current && !subDropRef.current.contains(e.target)) {
        setShowSubDropdown(false);
      }
      if (notifDropRef.current && !notifDropRef.current.contains(e.target)) {
        setShowDropdown(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  const { data: notifData } = useQuery(
    ["pending_notifications", readLive],
    () =>
      (readLive ? apiConnectorPostLive : apiConnectorPost)(endpoint.order_branch_status_api, {
        status: ["customer_placed"],
        withRepeatCount: true, // dropdown me "🔁 Repeated Order: N" dikhta hai
      }),
    {
      // 10 sec se 20 sec — ye har page par chalta hai aur background me bhi,
      // isliye server par sabse constant load isi ka tha. Naya order ab zyada
      // se zyada 20 sec me dikhega.
      refetchInterval: 20000,
      // Window background / covered ho tab bhi polling chale — warna naye
      // order ki notification tab aati thi jab staff window par wapas aata tha.
      refetchIntervalInBackground: true,
      // Online/offline switch par key badalti hai — purana count tab tak
      // dikhao jab tak naya na aaye, warna 0 → N hone par galat beep bajta.
      keepPreviousData: true,
      refetchOnWindowFocus: true,
      enabled: showBell,
    }
  );

  const notifications = notifData?.data?.result?.orders || [];

  // Staff ke cancel requests — sirf branch admin approve/reject kar sakta hai
  const isApprover = type === "branch_admin";
  const [actingOrderId, setActingOrderId] = useState(null);
  const { data: cancelData, refetch: refetchCancelRequests } = useQuery(
    ["pending_cancel_requests"],
    () => apiConnectorPost(endpoint.cancel_requests_api, {}),
    // 10 sec se 20 sec — cancel request rare hai, itni tez polling ki zarurat nahi
    { refetchInterval: 20000, refetchOnWindowFocus: true, enabled: isApprover }
  );
  const cancelRequests = isApprover ? cancelData?.data?.result?.requests || [] : [];

  const handleCancelAction = async (orderId, action) => {
    setActingOrderId(orderId);
    try {
      const res = await apiConnectorPost(endpoint.cancel_request_action_api, { orderId, action });
      if (res?.data?.success) toast.success(res.data.message);
      else toast.error(res?.data?.message || "Action failed");
      refetchCancelRequests();
    } catch (e) {
      toast.error("Server error");
    }
    setActingOrderId(null);
  };
  const notifCount = notifications.length + cancelRequests.length;

  useEffect(() => {
    if (prevCount === null) {
      setPrevCount(notifCount);
      return;
    }

    if (notifCount > prevCount) {
      audioRef.current?.play().catch(() => { });

      if (typeof Notification !== "undefined" && Notification.permission === "granted") {
        try {
          new Notification("🔔 New Order!", {
            body: `${notifCount - prevCount} New Order Pending`,
            icon: "/logo.png",
          });
        } catch {
          // Mobile browsers (Android Chrome) don't allow direct `new Notification()` —
          // silently skip instead of crashing the whole app.
        }
      }
    }

    setPrevCount(notifCount);
  }, [notifCount, prevCount]);

  useEffect(() => {
    if ("Notification" in window && Notification.permission === "default") {
      Notification.requestPermission();
    }
  }, []);

  const isDesktopApp = typeof window !== "undefined" && !!window.electronAPI;

  return (
    <>
    {/* Offline mode sirf desktop app me chalta hai (local backend wahi hota hai) —
        browser me ye banner/button dikhane ka koi matlab nahi */}
    {isDesktopApp && rawOnline === false && appMode === "online" && (
      <div style={{
        display: "flex", alignItems: "center", justifyContent: "center", gap: 12,
        background: "#fef3c7", borderBottom: "1px solid #f59e0b",
        padding: "8px 16px", fontSize: 13, color: "#92400e", fontWeight: 600,
        flexWrap: "wrap", textAlign: "center",
      }}>
        <span>⚠️ Internet connection lost — start offline mode to keep working?</span>
        <button
          onClick={handleStartOffline}
          disabled={switchingOffline}
          style={{
            background: "#f59e0b", color: "#fff", border: "none",
            borderRadius: 6, padding: "4px 12px", fontSize: 12, fontWeight: 700,
            cursor: switchingOffline ? "not-allowed" : "pointer",
            opacity: switchingOffline ? 0.7 : 1,
          }}
        >
          {switchingOffline ? "Syncing..." : "Start Offline Order"}
        </button>
      </div>
    )}
    {rawOnline === true && appMode === "offline" && (
      <div style={{
        display: "flex", alignItems: "center", justifyContent: "center", gap: 12,
        background: "#dcfce7", borderBottom: "1px solid #22c55e",
        padding: "8px 16px", fontSize: 13, color: "#166534", fontWeight: 600,
        flexWrap: "wrap", textAlign: "center",
      }}>
        <span>✅ Internet is back — switch back to online mode?</span>
        <button
          onClick={handleGoOnline}
          disabled={switchingOnline}
          style={{
            background: "#22c55e", color: "#fff", border: "none",
            borderRadius: 6, padding: "4px 12px", fontSize: 12, fontWeight: 700,
            cursor: switchingOnline ? "not-allowed" : "pointer",
            opacity: switchingOnline ? 0.7 : 1,
          }}
        >
          {switchingOnline ? "Syncing..." : "Go Online"}
        </button>
      </div>
    )}
    {bannerText && (
      <div style={{
        background: "#dc2626", color: "#fff", textAlign: "center",
        fontSize: 13, fontWeight: 700, padding: "6px 12px",
      }}>
        {bannerText}
      </div>
    )}
    <nav className="flex items-center justify-between">
      <audio ref={audioRef} src="/notification.wav" preload="auto" />


      <div className="flex items-center gap-4">
        <div className="sidebar_logo logo_mobile_responsvie">
          <div className="logo_icon">
            <img src={logo} alt="Logo" />
          </div>
          <div>
            <h1>Platter Way</h1>
            <p>Smart POS. Better Business.</p>
          </div>
        </div>
        <div className="breadcrumb_text">
          <h4>
            {type === "business_owner" && "Owner Dashboard"}
            {type === "branch_admin" && "Branch Admin Dashboard"}
          </h4>
          <p>Dinner Service Active</p>
        </div>
      </div>

      <div className="flex items-center gap-md-3 gap-2">

        {/* Online/Offline Mode Indicator (manual — reflects app mode, not raw network signal) */}
        <div className="desktop_links" style={{
          display: "flex", alignItems: "center", gap: 5,
          background: appMode === "online" ? "rgba(16,185,129,0.12)" : "rgba(239,68,68,0.12)",
          border: `1px solid ${appMode === "online" ? "rgba(16,185,129,0.3)" : "rgba(239,68,68,0.35)"}`,
          borderRadius: 8, padding: "4px 10px",
          fontSize: 12, color: appMode === "online" ? "#10b981" : "#ef4444", fontWeight: 700,
          whiteSpace: "nowrap",
        }}>
          <span style={{
            width: 7, height: 7, borderRadius: "50%",
            background: appMode === "online" ? "#10b981" : "#ef4444",
            display: "inline-block",
          }} />
          {appMode === "online" ? "Online" : "Offline"}
        </div>

        {staff && (
          <button
            type="button"
            onClick={clearStaff}
            title="Switch Staff"
            style={{
              display: "flex", alignItems: "center", gap: 6,
              background: "#6b3e1f", color: "#fff", border: "none",
              borderRadius: 8, padding: "6px 12px", fontSize: 12, fontWeight: 600,
              whiteSpace: "nowrap", cursor: "pointer",
            }}
          >
            <i className="ri-user-line" style={{ fontSize: 13 }} />
            {staff.name ? `${staff.name} | Switch Staff` : "Staff Login"}
          </button>
        )}

        {/* Branch Name Badge */}
        {branchName && (
          <div className="desktop_links" style={{
            display: "flex", alignItems: "center", gap: 5,
            background: "#f8e4c8",
            border: "1px solid #f4cd96",
            borderRadius: 8, padding: "6px 13px",
            fontSize: 12, color: "#5c4433", fontWeight: 600,
            whiteSpace: "nowrap",
          }}>
            <i className="ri-store-2-line" style={{ fontSize: 13 }} />
            {branchName}
          </div>
        )}

        {/* Delivery Link Button */}
        {deliveryLink && (
          <button className="desktop_links"
            onClick={copyDeliveryLink}
            title={deliveryLink}
            style={{
              display: "flex", alignItems: "center", gap: 5,
              background: linkCopied ? "rgba(16,185,129,0.15)" : "rgba(217,119,6,0.12)",
              border: `1px solid ${linkCopied ? "rgba(16,185,129,0.4)" : "rgba(217,119,6,0.3)"}`,
              borderRadius: 8, padding: "4px 10px",
              fontSize: 12, color: linkCopied ? "#10b981" : "#f59e0b", fontWeight: 600,
              cursor: "pointer", whiteSpace: "nowrap", fontFamily: "inherit",
              transition: "all 0.2s",
            }}
          >
            <i className={linkCopied ? "ri-check-line" : "ri-share-line"} style={{ fontSize: 13 }} />
            {linkCopied ? "Copied!" : "Delivery Link"}
          </button>
        )}

        {/* Takeaway Link Button */}
        {takeawayLink && (
          <button className="desktop_links"
            onClick={copyTakeawayLink}
            title={takeawayLink}
            style={{
              display: "flex", alignItems: "center", gap: 5,
              background: takeawayLinkCopied ? "rgba(16,185,129,0.15)" : "rgba(37,99,235,0.12)",
              border: `1px solid ${takeawayLinkCopied ? "rgba(16,185,129,0.4)" : "rgba(37,99,235,0.3)"}`,
              borderRadius: 8, padding: "4px 10px",
              fontSize: 12, color: takeawayLinkCopied ? "#10b981" : "#2563eb", fontWeight: 600,
              cursor: "pointer", whiteSpace: "nowrap", fontFamily: "inherit",
              transition: "all 0.2s",
            }}
          >
            <i className={takeawayLinkCopied ? "ri-check-line" : "ri-takeaway-line"} style={{ fontSize: 13 }} />
            {takeawayLinkCopied ? "Copied!" : "Takeaway Link"}
          </button>
        )}

        {/* Subscription Alert */}
        {showSubAlert && (
          <div className="relative" ref={subDropRef}>
            <style>{`
              @keyframes sub-pulse {
                0%,100% { box-shadow: 0 0 0 0 #dc262666; }
                50%      { box-shadow: 0 0 0 8px transparent; }
              }
            `}</style>
            <button
              className="notification_btn"
              onClick={() => setShowSubDropdown(!showSubDropdown)}
              style={{ position: "relative" }}
            >
              <div style={{ animation: "sub-pulse 1.4s infinite" }}>
                {daysLeft <= 3 ? "🚨" : "⚠️"}
              </div>
              <span className="notification_count" style={{ background: "#dc2626" }}>
                {daysLeft + "d"}
              </span>
            </button>

            {showSubDropdown && (
              <div
                className="absolute right-0 mt-2 rounded-xl shadow-xl z-50 overflow-hidden"
                style={{
                  width: 300,
                  background: "#fff",
                  border: "1.5px solid #fca5a5",
                  boxShadow: "0 4px 20px rgba(220,38,38,.15)",
                }}
              >
                <div
                  style={{
                    background: daysLeft <= 3 ? "#fee2e2" : "#ffedd5",
                    padding: "12px 16px",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    borderBottom: `1px solid ${daysLeft <= 3 ? "#fca5a5" : "#fed7aa"}`,
                  }}
                >
                  <span style={{ fontWeight: 700, fontSize: 13, color: daysLeft <= 3 ? "#991b1b" : "#92400e" }}>
                    {daysLeft <= 3 ? "🚨 Subscription Critical" : "⚠️ Subscription Expiring"}
                  </span>
                  <button
                    onClick={() => setShowSubDropdown(false)}
                    style={{ background: "none", border: "none", cursor: "pointer", fontSize: 14, color: "#94a3b8" }}
                  >✕</button>
                </div>

                <div style={{ padding: "14px 16px" }}>
                  <div style={{ fontSize: 13, color: "#1e3a8a", fontWeight: 600, marginBottom: 6 }}>
                    {sub?.package_name}
                  </div>
                  <div style={{ fontSize: 12, color: "#64748b", marginBottom: 10 }}>
                    <i className="ri-calendar-event-line" style={{ marginRight: 4 }} />
                    Expires:{" "}
                    <strong>
                      {sub?.end_date
                        ? new Date(sub.end_date).toLocaleDateString("en-IN", {
                            day: "2-digit", month: "short", year: "numeric",
                          })
                        : "—"}
                    </strong>
                  </div>

                  <div style={{
                    background: "#ffedd5",
                    border: "1px solid #fed7aa",
                    borderRadius: 8, padding: "10px 12px",
                    textAlign: "center", marginBottom: 12,
                  }}>
                    <div style={{ fontSize: 22, fontWeight: 800, color: "#ea580c" }}>
                      {`${daysLeft} Day${daysLeft !== 1 ? "s" : ""} Left`}
                    </div>
                    <div style={{ fontSize: 11, color: "#64748b", marginTop: 2 }}>
                      {daysLeft <= 3
                        ? "Renew immediately to avoid interruption"
                        : "Contact owner to renew subscription"}
                    </div>
                  </div>

                  <div style={{
                    background: "#eff6ff", border: "1px solid #bfdbfe",
                    borderRadius: 8, padding: "10px 12px",
                    fontSize: 12, color: "#1e40af",
                    display: "flex", alignItems: "flex-start", gap: 8,
                  }}>
                    <i className="ri-information-line" style={{ marginTop: 1, flexShrink: 0 }} />
                    Please contact your business owner to renew the subscription plan before expiry.
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Notification Bell — only for branch_admin / staff */}
        {showBell && <div className="relative" ref={notifDropRef}>
          <button
            className="notification_btn"
            onClick={() => setShowDropdown(!showDropdown)}
          >
            <div className={notifCount > 0 ? "animate-bounce" : ""}>
              🔔
            </div>

            {notifCount > 0 && (
              <span className="notification_count">
                {notifCount}
              </span>
            )}
          </button>

          {showDropdown && (
            <div
              className="absolute right-0 mt-2 rounded-xl shadow-xl z-50 overflow-hidden"
              style={{
                width: "320px",
                background: "#fff",
                border: "1px solid #feebdb",
                boxShadow: "0 4px 20px rgba(37, 99, 235, .13);",
              }}
            >
              <div className="np-header flex items-center justify-between">
                <h3><i class="ri-timer-line"></i> Pending Orders <span>{notifCount}</span></h3>
                <button
                  onClick={() => setShowDropdown(false)}>
                  ✕
                </button>
              </div>


              {cancelRequests.length > 0 && (
                <div style={{ borderBottom: "1px solid #eee" }}>
                  <div className="px-3 py-2 text-sm font-bold" style={{ background: "#fef2f2", color: "#b91c1c" }}>
                    🚫 Cancel Requests ({cancelRequests.length})
                  </div>
                  {cancelRequests.map((r) => (
                    <div key={r.dg06_order_id} className="order_notifaction" style={{ cursor: "default" }}>
                      <div className="flex justify-between items-center order_stattus_box">
                        <span>Order #{r.dg06_order_id}</span>
                        <span className="order_status">Cancel Pending</span>
                      </div>
                      <div className="np-order-meta">
                        {r.dg06_order_type === "dine_in"
                          ? r.dg05_table_name || "Dine In"
                          : r.dg06_order_type} • ₹{r.dg06_total_amount}
                        {r.requested_by_name ? ` • by ${r.requested_by_name}` : ""}
                      </div>
                      <div className="np-order-meta">Reason: {r.reason}{r.add_to_wastage ? " (wastage)" : ""}</div>
                      <div className="flex gap-2 mt-2">
                        <button
                          disabled={actingOrderId === r.dg06_order_id}
                          onClick={() => handleCancelAction(r.dg06_order_id, "approve")}
                          style={{ background: "#dc2626", color: "#fff", padding: "4px 12px", borderRadius: 8, fontSize: 12 }}
                        >
                          Approve Cancel
                        </button>
                        <button
                          disabled={actingOrderId === r.dg06_order_id}
                          onClick={() => handleCancelAction(r.dg06_order_id, "reject")}
                          style={{ background: "#e5e7eb", color: "#111", padding: "4px 12px", borderRadius: 8, fontSize: 12 }}
                        >
                          Reject
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="max-h-80 overflow-y-auto">
                {notifications.length === 0 ? (
                  <div className="px-4 py-6 text-center text-dark text-sm">
                   Not found any pending orders
                  </div>
                ) : (
                  notifications.map((order, index) => (
                    <div
                      key={index}
                      className="order_notifaction"
                      onClick={() => {
                        setShowDropdown(false);
                        navigate(
                          order.dg06_order_type === "delivery"
                            ? "/online-delivery-order"
                            : "/qr-order"
                        );
                      }}
                    >
                      <div className="flex justify-between items-center order_stattus_box">
                        <span>
                          Order #{order.dg06_order_id}
                        </span>

                        <span className="order_status">
                          <div className="np-badge-dot "></div>
                          {order.dg06_status}
                        </span>
                      </div>

                      <div className="np-order-meta">
                        <i class="ri-timer-2-line"></i>
                        {order.dg06_order_type === "dine_in"
                          ? order.dg05_table_name || `Table ${order.dg06_table_id}`
                          : order.dg06_order_type}
                        {" • "}₹{order.dg06_total_amount}
                      </div>

                      {order.dg06_order_type === "delivery" && (
                        <div style={{ marginTop: 5 }}>
                          {Number(order.repeat_order_count) === 0 ? (
                            <span style={{ background: "#dcfce7", color: "#15803d", fontSize: 11, fontWeight: 700, padding: "2px 8px", borderRadius: 20 }}>
                              🆕 New Customer
                            </span>
                          ) : (
                            <span style={{ background: "#fef3c7", color: "#b45309", fontSize: 11, fontWeight: 700, padding: "2px 8px", borderRadius: 20 }}>
                              🔁 Repeated Order: {order.repeat_order_count}
                            </span>
                          )}
                        </div>
                      )}

                      <div className="np-time">
                        <i class="ri-timer-2-line"></i>
                        {new Date(
                          order.dg06_created_at
                        ).toLocaleTimeString()}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>}

        <div className="tottle_btn mobile_btn">
          <button onClick={toggleSidebar}>
            <MenuIcon fontSize="small" />
          </button>
        </div>
      </div>
    </nav>
    </>
  );
};

export default Navbar;