import CryptoJS from "crypto-js";

// Outlet ka login (OTP) ho chuka hota hai; uske upar kaunsa staff is computer par
// hai, wo yahan rehta hai. Sirf tab kaam aata hai jab branch admin ne ON kiya ho.
const MODE_KEY = "staff_mode";
const SESSION_KEY = "staff_session";
const SAVED_KEY = "staff_saved_logins"; // is computer par login kar chuke staff (net band me login ke liye)
const EVENT = "staffsessionchange";

const read = (key, fallback) => {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch (_) {
    return fallback;
  }
};
const changed = () => window.dispatchEvent(new Event(EVENT));

export const onStaffChange = (callback) => {
  window.addEventListener(EVENT, callback);
  return () => window.removeEventListener(EVENT, callback);
};

export const isStaffMode = () => localStorage.getItem(MODE_KEY) === "1";
export const getStaff = () => read(SESSION_KEY, null);
export const getStaffToken = () => getStaff()?.token || "";
export const getStaffName = () => (isStaffMode() && getStaff()?.name) || "";
export const needsStaffLogin = () =>
  localStorage.getItem("role") === "staff" && isStaffMode() && !getStaff();

export const setStaff = (staff) => {
  localStorage.setItem(SESSION_KEY, JSON.stringify(staff));
  changed();
};
export const clearStaff = () => {
  localStorage.removeItem(SESSION_KEY);
  changed();
};

// Server se aayi setting. Staff band / hata diya gaya ho to dobara login mangwao.
export const applyStaffConfig = ({ enabled, staff }, askedWith) => {
  const current = getStaff();
  if (enabled) {
    localStorage.setItem(MODE_KEY, "1");
    // Jawab aane tak staff badal chuka ho to ye jawab purane staff ka hai
    if (current && (current.token || "") === askedWith) {
      if (!staff) localStorage.removeItem(SESSION_KEY);
      else if (staff.name !== current.name) localStorage.setItem(SESSION_KEY, JSON.stringify({ ...current, name: staff.name }));
    }
  } else {
    localStorage.removeItem(MODE_KEY);
    localStorage.removeItem(SESSION_KEY);
  }
  changed();
};

// ── Net band hone par login: password nahi, sirf uska hash is computer par ──
const hashOf = (password, salt) =>
  CryptoJS.PBKDF2(password, salt, { keySize: 8, iterations: 10000, hasher: CryptoJS.algo.SHA256 }).toString();

export const hasSavedLogins = () => read(SAVED_KEY, []).length > 0;
export const forgetLogin = (email) =>
  localStorage.setItem(SAVED_KEY, JSON.stringify(read(SAVED_KEY, []).filter((s) => s.email !== email)));
export const rememberLogin = (staff, password) => {
  forgetLogin(staff.email);
  const salt = CryptoJS.lib.WordArray.random(16).toString();
  localStorage.setItem(
    SAVED_KEY,
    JSON.stringify([...read(SAVED_KEY, []), { ...staff, salt, hash: hashOf(password, salt) }])
  );
};
export const loginFromSaved = (email, password) => {
  const saved = read(SAVED_KEY, []).find((s) => s.email === email);
  if (!saved || hashOf(password, saved.salt) !== saved.hash) return null;
  return { id: saved.id, name: saved.name, email: saved.email, token: saved.token };
};
