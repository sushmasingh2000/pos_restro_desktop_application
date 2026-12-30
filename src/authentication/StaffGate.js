import React, { useEffect, useState } from "react";
import toast from "react-hot-toast";
import logo from "../assets/images/logo/favicon.png";
import { hasSavedLogins, needsStaffLogin, onStaffChange, setStaff } from "../utils/staffSession";
import { loginStaff, refreshStaffConfig } from "../utils/staffApi";

const CHECK_EVERY_MS = 60 * 1000;

const StaffLogin = () => {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [noServer, setNoServer] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    if (loading) return;
    if (!email.trim() || !password) {
      toast.error("Enter staff email and password");
      return;
    }
    setLoading(true);
    const result = await loginStaff(email, password).catch(() => ({ message: "Login failed, try again" }));
    if (result.ok) return; // screen apne aap hat jaati hai
    setLoading(false);
    setNoServer(!!result.noServer);
    toast.error(result.message, { id: "staff-login", duration: 6000 });
  };

  return (
    <div
      style={{
        position: "fixed", inset: 0, zIndex: 9990, background: "#f8efe3",
        display: "flex", alignItems: "center", justifyContent: "center", padding: 16, overflow: "auto",
      }}
    >
      <form className="login_card" onSubmit={submit} style={{ width: "100%", maxWidth: 420, height: "auto", borderRadius: 16 }}>
        <div className="login_header">
          <img src={logo} alt="Platter Way" style={{ width: 56, marginBottom: 10 }} />
          <h1>Staff Login</h1>
          <p>Log in with your own email to start taking orders</p>
        </div>
        <div className="space-y-4">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="staff-email">Email</label>
            <div className="relative login_input_box">
              <input
                id="staff-email" type="text" autoFocus autoComplete="off" className="login_input"
                style={{ paddingLeft: 16 }} placeholder="Enter your email"
                value={email} onChange={(e) => setEmail(e.target.value)}
              />
            </div>
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="staff-password">Password</label>
            <div className="relative login_input_box">
              <input
                id="staff-password" type="password" autoComplete="new-password" className="login_input"
                style={{ paddingLeft: 16 }} placeholder="Enter your password"
                value={password} onChange={(e) => setPassword(e.target.value)}
              />
            </div>
          </div>
          <button type="submit" className="main_btn w-full" disabled={loading}>
            {loading ? "Please wait..." : "Login"}
          </button>
          {/* Net band + is computer par kabhi kisi staff ne login nahi kiya: outlet mat roko */}
          {noServer && !hasSavedLogins() && (
            <button type="button" className="main_btn_2 w-full" onClick={() => setStaff({ token: "", name: "" })}>
              Continue without staff login
            </button>
          )}
        </div>
      </form>
    </div>
  );
};

// Staff login screen POS ke UPAR aati hai, POS band nahi hota — staff badalne ya
// admin ke beech me ON karne par bina save kiya cart bacha rehta hai.
const StaffGate = ({ children }) => {
  const [locked, setLocked] = useState(needsStaffLogin);

  useEffect(() => {
    const update = () => setLocked(needsStaffLogin());
    update();
    return onStaffChange(update);
  }, []);

  useEffect(() => {
    if (localStorage.getItem("role") !== "staff") return undefined;
    refreshStaffConfig();
    const timer = setInterval(refreshStaffConfig, CHECK_EVERY_MS);
    return () => clearInterval(timer);
  }, []);

  return (
    <>
      <div style={{ display: "contents" }} {...(locked ? { inert: "" } : {})}>{children}</div>
      {locked && <StaffLogin />}
    </>
  );
};

export default StaffGate;
