import { useEffect, useState } from "react";

import { NavLink, useNavigate } from "react-router-dom";
import DashboardIcon from "@mui/icons-material/Dashboard";
import AssessmentIcon from "@mui/icons-material/Assessment";
import LiveTvIcon from "@mui/icons-material/LiveTv";
import StoreIcon from "@mui/icons-material/Store";
import { GraphicEqSharp, Logout, Money, PeopleAlt, Inventory2 } from "@mui/icons-material";
import UserProfileMenu from "../UserProfileMenu";
import { apiConnectorGet, apiConnectorPost } from "../../utils/APIConnector";
import { endpoint } from "../../utils/APIRoutes";
import logo from "../../assets/images/logo/favicon.png";

export default function Sidebar() {
  const navigate = useNavigate();
  const handleLogout = () => {
    localStorage.clear();
    sessionStorage.clear();
    navigate("/");
  }
  const role = localStorage.getItem("role");

  // Profile ke neeche app version — desktop me Electron se asli version,
  // browser me sirf "Web" (wahan version ka matlab nahi)
  const isDesktopApp = typeof window !== "undefined" && !!window.electronAPI;
  const [appVersion, setAppVersion] = useState("");
  useEffect(() => {
    if (!isDesktopApp) return;
    window.electronAPI.getDeviceInfo?.()
      .then((info) => setAppVersion(info?.appVersion || ""))
      .catch(() => {});
  }, [isDesktopApp]);

  return (
    <aside className="main_sidebar w-64 h-screen sticky top-0 overflow-y-auto  text-white relative">
      <div className="sidebar_logo">
        <div className="logo_icon">
          <img src={logo} alt="Logo" />
        </div>
        <div>
          <h1>Platter Way</h1>
          <p>Smart POS. Better Business.</p>
        </div>
      </div>

      {/* LINKS */}
      <ul className="space-y-3 relative z-10 sidebar_links">
        <SidebarLink to="/userdashboard" icon={<DashboardIcon fontSize="small" />} label="Dashboard" />
        <SidebarLink to="/all-orders" icon={<GraphicEqSharp fontSize="small" />} label="All Orders" />
        <SidebarLink to="/sales-summary" icon={<AssessmentIcon fontSize="small" />} label="Sales Summary" />
        <SidebarLink to="/payment-summary" icon={<Money fontSize="small" />} label="Payment Summary" />
        <SidebarLink to="/dine-in-order" icon={<LiveTvIcon fontSize="small" />} label="Dine In Orders" />
        <SidebarLink to="/take-away-order" icon={<StoreIcon fontSize="small" />} label="Takeaway" />
        <SidebarLink to="/door-dilevery-order" icon={<StoreIcon fontSize="small" />} label="Door Delivery" />
        <SidebarLink to="/expense-report" icon={<LiveTvIcon fontSize="small" />} label="Expense Report" />
        <SidebarLink to="/inventory" icon={<Inventory2 fontSize="small" />} label="Inventory Report" />
        <SidebarLink to="/lending-order" icon={<PeopleAlt fontSize="small" />} label="Lending Orders" />
        <SidebarLink to="/customer-ledger" icon={<LiveTvIcon fontSize="small" />} label="Customer Wallet" />
        <SidebarLink to="/customer-report" icon={<LiveTvIcon fontSize="small" />} label="Customer Report" />
        <SidebarLink to="/cancelled-order" icon={<PeopleAlt fontSize="small" />} label="Cancelled Orders" />
        <SidebarLink to="/wastage-report" icon={<Inventory2 fontSize="small" />} label="Wastage Report" />
     
        <SidebarLink to="/feedback" icon={<AssessmentIcon fontSize="small" />} label="Feedback" />
        <SidebarLink to="/support-tickets" icon={<AssessmentIcon fontSize="small" />} label="Support Tickets" />

      </ul>

      
      <div className="sidebar_profile">
        <UserProfileMenu
          apiGet={apiConnectorGet}
          apiPost={apiConnectorPost}
          profileEndpoint={endpoint.user_profile_api}
          changePasswordEndpoint={endpoint.change_password_api}
          subtitle={isDesktopApp ? (appVersion ? `Version ${appVersion}` : "") : "Web version"}
        />
      </div>

    </aside>
  );
}


function SidebarLink({ to, icon, label, danger, small = false }) {
  return (
    <li>
      <NavLink
        to={to}
        className={({ isActive }) =>
          `flex items-center 
    
              ${isActive
            ? "bg-white !text-black"
            : "bg-white/5 hover:bg-white/15"
          }
    
              ${small ? " " : ""}`
        }
      >
        {icon && <span className="opacity-90">{icon}</span>}
        <span className="truncate">{label}</span>
      </NavLink>
    </li>
  );
}