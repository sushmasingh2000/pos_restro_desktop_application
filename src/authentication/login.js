import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { endpoint } from "../utils/APIRoutes";
import { apiConnectorGet, apiConnectorPost, triggerLocalCacheNow } from "../utils/APIConnector";
import toast from "react-hot-toast";
import Row from 'react-bootstrap/Row';
import Col from 'react-bootstrap/Col';
import logo from "../assets/images/logo/favicon.png";
import beans from "../assets/images/login/beans.png";
import bens from "../assets/images/login/bens.webm";
import arrow from "../assets/images/login/shape_2.png";
import { getDeviceCredentials } from "../utils/deviceInfo";
import { clearStaff } from "../utils/staffSession";
import { refreshStaffConfig } from "../utils/staffApi";

const REMEMBER_KEY = "remembered_email";
const REMEMBER_LOGIN_EMAIL_KEY = "remembered_login_email";

const Login = ({ role = "staff" }) => {
  const [username, setUsername] = useState(() => localStorage.getItem(REMEMBER_KEY) || "");
  const [loading, setLoading] = useState(false);
  const [rememberMe, setRememberMe] = useState(() => !!localStorage.getItem(REMEMBER_KEY));
  // Password hata diya gaya hai — login ab sirf mobile number verify karke
  // WhatsApp OTP se hota hai. Step 1: mobile number bhejo -> backend OTP
  // bhej deta hai (otp_required). Step 2: wahi OTP daal kar verify karo.
  const [otpStep, setOtpStep] = useState(false);
  const [otp, setOtp] = useState("");
  const [otpInfo, setOtpInfo] = useState("");
  const navigate = useNavigate();

  const resetOtp = () => { setOtpStep(false); setOtp(""); setOtpInfo(""); };

  // Login mode master panel se aata hai: "otp" (Mobile + OTP) ya
  // "password" (Email + Password). Fetch fail ho to OTP hi rehta hai.
  const [loginMode, setLoginMode] = useState("otp");
  const [email, setEmail] = useState(() => localStorage.getItem(REMEMBER_LOGIN_EMAIL_KEY) || "");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const isPasswordMode = loginMode === "password";

  // Offline me "Invalid token" ke baad yahan bheja gaya ho to wajah dikhao
  useEffect(() => {
    const notice = localStorage.getItem("login_notice");
    if (notice) {
      localStorage.removeItem("login_notice");
      toast.error(notice, { duration: 10000, id: "login-notice" });
    }
  }, []);

  useEffect(() => {
    apiConnectorGet(endpoint.login_mode_api).then((res) => {
      const mode = res?.data?.login_mode;
      if (mode === "otp" || mode === "password") setLoginMode(mode);
    });
  }, []);

  // resend = true -> OTP dobara mangwao (otp field nahi bhejte)
  const handleSubmit = async (resend = false) => {
    const sendOtp = !isPasswordMode && otpStep && !resend;
    if (isPasswordMode) {
      if (!email.trim() || !password) {
        toast.error("Please enter email and password!");
        return;
      }
      if (!/^\S+@\S+\.\S+$/.test(email.trim())) {
        toast.error("Enter a valid email address");
        return;
      }
    } else {
      if (!username.trim()) {
        toast.error("Mobile number required");
        return;
      }
      if (!/^\d{10}$/.test(username.trim())) {
        toast.error("Enter a valid 10-digit mobile number");
        return;
      }
      if (sendOtp && !/^\d{4,6}$/.test(otp.trim())) {
        toast.error("Please enter valid OTP");
        return;
      }
    }
    setLoading(true);
    try {
      const deviceCreds = await getDeviceCredentials();
      const res = await apiConnectorPost(endpoint.login_api, {
        ...(isPasswordMode
          ? { email: email.trim(), password }
          : { phone: username.trim(), ...(sendOtp ? { otp: otp.trim() } : {}) }),
        expected_role: role,
        ...deviceCreds,
      });

      // Master ne beech me mode badal diya ho to sahi form par switch karo
      const serverMode = res?.data?.login_mode;
      if (!res?.data?.success && (serverMode === "otp" || serverMode === "password") && serverMode !== loginMode) {
        setLoginMode(serverMode);
        resetOtp();
        toast.error(serverMode === "otp" ? "Login is now via Mobile + OTP" : "Login is now via Email + Password");
        return;
      }
      if (res?.data?.otp_required) {
        setOtpStep(true);
        setOtp("");
        setOtpInfo(res.data.message || "Enter OTP");
        toast.success(res.data.message || "Enter OTP");
        return;
      }
      if (res?.data?.otp_expired) setOtp("");
      if (!res?.data?.success) {
        toast.error(res?.data?.message || "Login failed");
        return;
      }
      const user = res?.data?.result?.[0];
      if (!user) {
        toast.error("User not found");
        return;
      }
      if (user.role !== role) {
        toast.error(`Only ${role} login is allowed here`);
        return;
      }
      localStorage.setItem("token", user.token);
      localStorage.setItem("role", role);
      localStorage.setItem("user_name", user?.name || "");
      localStorage.setItem("user_email", user?.email || "");
      localStorage.setItem("loginTime", Date.now().toString());
      // Offline cache seed: OTP login ke baad local backend ko is user ka
      // branch pata hi nahi chalta tha (offline_users sirf "Start Offline
      // Order" dabane par bharta tha) — to net jaane se pehle menu/tables ka
      // cache bana hi nahi hota aur offline mein sab khali dikhta tha. Ab
      // login hote hi background mein cache bharo (fire-and-forget, login
      // block nahi hota, local backend band ho to chupchaap fail).
      triggerLocalCacheNow();

      // Is outlet me staff login ON hai? POS khulne se pehle pata kar lo (max 5 sec)
      clearStaff();
      await Promise.race([
        refreshStaffConfig().catch(() => {}),
        new Promise((resolve) => setTimeout(resolve, 5000)),
      ]);

      if (rememberMe) {
        if (isPasswordMode) localStorage.setItem(REMEMBER_LOGIN_EMAIL_KEY, email.trim());
        else localStorage.setItem(REMEMBER_KEY, username.trim());
      } else {
        localStorage.removeItem(REMEMBER_KEY);
        localStorage.removeItem(REMEMBER_LOGIN_EMAIL_KEY);
      }

      toast.success("Login successful");
      navigate(role === "kitchen" ? "/kitchen-display" : "/userdashboard");

    } catch (error) {
      console.error("Login Error:", error);
      toast.error("Server error, try again");
    } finally {
      setLoading(false);
    }
  };


  return (
    <section className="login_section">
      <div className="beans_img">
        <img src={beans}/>
      </div>
      <div className="bens_video">
        <video autoPlay muted loop playsInline>
          <source src={bens} type="video/mp4" />
          Your browser does not support the video tag.
        </video>
      </div>
      <div className="container">
        <Col lg={9} className="mx-auto">
          <Row>
            <Col md={6} className="px-0 d-md-block d-none">
              <div className="loin_Left_Box">
                <div className="login_logo">
                  <div className="logo_icon">
                    <img src={logo} alt="Logo" />
                  </div>
                  <div>
                    <h1>Platter Way</h1>
                      <p>Smart POS. Better Business.</p>
                  </div>
                </div>
                <h3>Manage your restaurant <span>with confidence</span></h3>
                <p>One platform for orders, inventory, staff and sales — all in real time.</p>
                <ul>
                  <li>
                    <div class="feat-icon">
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#B5D4F4" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="21" r="1" /><circle cx="20" cy="21" r="1" /><path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6" /></svg>
                    </div>
                    Live order tracking
                  </li>
                  <li>
                    <div class="feat-icon">
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#B5D4F4" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="20" x2="18" y2="10" /><line x1="12" y1="20" x2="12" y2="4" /><line x1="6" y1="20" x2="6" y2="14" /></svg>
                    </div>
                    Sales &amp; revenue analytics
                  </li>
                  <li>
                    <div class="feat-icon">
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#B5D4F4" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" /></svg>
                    </div>
                    Inventory management
                  </li>
                  <li>
                    <div class="feat-icon">
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#B5D4F4" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2" ry="2" /><line x1="16" y1="2" x2="16" y2="6" /><line x1="8" y1="2" x2="8" y2="6" /><line x1="3" y1="10" x2="21" y2="10" /></svg>
                    </div>
                    Table &amp; reservation control
                  </li>
                  <li>
                    <div class="feat-icon">
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#B5D4F4" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M23 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" /></svg>
                    </div>
                    Staff management
                  </li>

                </ul>
                <div class="panel-footer">© 2026 Platter Way &nbsp;·&nbsp; Developed by Ferry Infotech</div>
              </div>
            </Col>

            <Col md={6} className="px-md-0">
              {/* ── Card ── */}
              <div className="login_card">
                <div className="arrow_img">
                  <img src={arrow} />
                </div>
                <div className="login_header">
                  <h1>Welcome back</h1>
                  <p>Sign in to your branch account</p>
                </div>

                {/* ── Form ── */}
                <div className="space-y-4">

                  {isPasswordMode ? (
                    <>
                      <div className="flex flex-col gap-1.5">
                        <label>Email</label>
                        <div className="relative login_input_box">
                          <svg viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/></svg>
                          <input
                            type="email"
                            placeholder="Enter your Email"
                            value={email}
                            onChange={e => setEmail(e.target.value)}
                            onKeyDown={e => e.key === "Enter" && handleSubmit()}
                            className="login_input"
                          />
                        </div>
                      </div>
                      <div className="flex flex-col gap-1.5">
                        <label>Password</label>
                        <div className="relative login_input_box">
                          <svg viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
                          <input
                            type={showPassword ? "text" : "password"}
                            placeholder="Enter your Password"
                            value={password}
                            onChange={e => setPassword(e.target.value)}
                            onKeyDown={e => e.key === "Enter" && handleSubmit()}
                            className="login_input"
                          />
                        </div>
                        <div className="row-between">
                          <span />
                          <button className="forgot" type="button" onClick={() => setShowPassword(v => !v)}>
                            {showPassword ? "Hide password" : "Show password"}
                          </button>
                        </div>
                      </div>
                    </>
                  ) : (
                  <>
                  {/* Mobile Number */}
                  <div className="flex flex-col gap-1.5">
                    <label>Mobile Number</label>
                    <div className="relative login_input_box">
                      <svg viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="2" width="14" height="20" rx="2" ry="2" /><line x1="12" y1="18" x2="12" y2="18" /></svg>
                      <input
                        type="text"
                        inputMode="numeric"
                        placeholder="Enter your Mobile Number"
                        value={username}
                        disabled={otpStep}
                        onChange={e => { setUsername(e.target.value.replace(/\D/g, "").slice(0, 10)); resetOtp(); }}
                        onKeyDown={e => e.key === "Enter" && handleSubmit()}
                        className="login_input"
                      />
                    </div>
                  </div>

                  {/* OTP (WhatsApp) */}
                  {otpStep && (
                    <div className="flex flex-col gap-1.5">
                      <label>OTP</label>
                      <div className="relative login_input_box">
                        <svg viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" /></svg>
                        <input
                          type="text"
                          inputMode="numeric"
                          autoFocus
                          placeholder="Enter OTP"
                          value={otp}
                          onChange={e => setOtp(e.target.value.replace(/\D/g, "").slice(0, 6))}
                          onKeyDown={e => e.key === "Enter" && handleSubmit()}
                          className="login_input"
                        />
                      </div>
                      <div className="row-between">
                        <span style={{ fontSize: 12, opacity: 0.7 }}>{otpInfo}</span>
                        <span style={{ display: "flex", gap: 12 }}>
                          <button className="forgot" type="button" disabled={loading} onClick={() => handleSubmit(true)}>
                            Resend OTP
                          </button>
                          <button className="forgot" type="button" onClick={resetOtp}>
                            Change
                          </button>
                        </span>
                      </div>
                    </div>
                  )}
                  </>
                  )}

                  <div class="row-between">
                    <label class="remember">
                      <input
                        type="checkbox"
                        id="remember"
                        checked={rememberMe}
                        onChange={e => setRememberMe(e.target.checked)}
                      /> Remember me
                    </label>
                  </div>

                  {/* Login Button */}
                  <button
                    onClick={() => handleSubmit()}
                    disabled={loading}
                    className="login-btn w-full disabled:opacity-60 disabled:cursor-not-allowed flex items-center justify-center"
                  >
                    {loading ? (
                      <span className="flex items-center justify-center gap-2">
                        <svg
                          className="animate-spin w-4 h-4"
                          viewBox="0 0 24 24"
                          fill="none"
                        >
                          <circle
                            className="opacity-25"
                            cx="12"
                            cy="12"
                            r="10"
                            stroke="currentColor"
                            strokeWidth="4"
                          />
                          <path
                            className="opacity-75"
                            fill="currentColor"
                            d="M4 12a8 8 0 018-8v8z"
                          />
                        </svg>

                        Logging in...
                      </span>
                    ) : (
                      <>
                        <i class="ri-contract-right-line"></i>
                        {isPasswordMode ? "Login" : otpStep ? "Verify OTP" : "Send OTP"}
                      </>
                    )}
                  </button>

                  <div class="divider">or continue with</div>

                  {/* ── Footer ── */}
                  <button class="google-btn" type="button">
                    <svg width="18" height="18" viewBox="0 0 24 24"><path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" /><path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" /><path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z" /><path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" /></svg>
                    Sign in with Google
                  </button>
                  <div class="signup-row">Don't have an account? <a href="#">Contact your admin</a></div>
                </div>

              </div>
            </Col>
          </Row>
        </Col>
      </div>
    </section>
  );
};

export default Login;