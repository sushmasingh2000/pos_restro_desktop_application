import { apiConnectorGet, apiConnectorPost } from "./APIConnector";
import { endpoint } from "./APIRoutes";
import { getAppMode } from "./appMode";
import {
  applyStaffConfig, forgetLogin, getStaffToken, loginFromSaved, rememberLogin, setStaff,
} from "./staffSession";

// Admin ne staff login ON/OFF kiya? Server ka saaf jawab na mile to pichhli
// setting hi chalti hai (net jaane par outlet na ruke).
export const refreshStaffConfig = async () => {
  if (getAppMode() === "offline" || localStorage.getItem("role") !== "staff" || !localStorage.getItem("token")) return;
  const askedWith = getStaffToken();
  const res = await apiConnectorGet(endpoint.pos_staff_config_api);
  const result = res?.data?.success === true ? res.data.result : null;
  if (typeof result?.enabled === "boolean") applyStaffConfig(result, askedWith);
};

// return: { ok } | { message, noServer }
export const loginStaff = async (emailValue, password) => {
  const email = emailValue.trim().toLowerCase();
  const res = getAppMode() === "offline" ? null : await apiConnectorPost(endpoint.pos_staff_login_api, { email, password });
  if (res?.data?.success) {
    const staff = res.data.result;
    rememberLogin(staff, password);
    setStaff(staff);
    return { ok: true };
  }
  // Server ne saaf mana kiya (galat password / band staff)
  if ([400, 401, 403, 429].includes(res?.status)) {
    if (res.status === 403) forgetLogin(email);
    return { message: res.data?.message || "Login failed" };
  }
  const saved = loginFromSaved(email, password);
  if (saved) {
    setStaff(saved);
    return { ok: true };
  }
  return {
    noServer: true,
    message: "No internet. Only staff who have logged in on this computer before can log in now. Check email and password.",
  };
};
