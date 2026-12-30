import axios from "axios";
import { domain } from "../domain";
import { getAppMode } from "./appMode";
import { logApiResult } from "./clientLogger";
import { getStaffToken } from "./staffSession";

// Kaunsa staff is computer par login hai (staff login OFF ho to header jaata hi nahi)
const staffHeader = () => (getStaffToken() ? { "x-staff-token": getStaffToken() } : {});

// Must equal APIRoutes' domain, else the live→local replace() is a silent no-op.
const LIVE_DOMAIN = domain;
const LOCAL_DOMAIN = 'http://localhost:9036';

// Pehle koi time limit nahi tha — net adha chal raha ho to "Save KOT" /
// "Print Bill" minuton tak ghoomta rehta tha aur staff dobara dabata tha.
// Reports (GET) bhaari ho sakti hain isliye unko zyada samay.
const GET_TIMEOUT_MS = 30000;
const POST_TIMEOUT_MS = 20000;
// Reports / dashboard / ledger / list pages: badi date range me 30 sec se zyada
// lag sakta hai — inpar koi time limit nahi (0 = axios me no timeout).
const REPORT_URL_RE = /\/api\/v1\/(dashboard|[a-z-]*report|customer-ledger|get-expenses|lending-all|lending-payments)/i;
const timeoutFor = (endpoint, ms) => (REPORT_URL_RE.test(String(endpoint || "")) ? 0 : ms);

// Routing now follows the manually-set app mode (staff switches it explicitly
// via the banner/button), not the raw navigator.onLine signal — avoids silent
// switching when the network flickers.
const getActiveEndpoint = (endpoint) => {
  if (getAppMode() === "offline") {
    return endpoint.replace(LIVE_DOMAIN, LOCAL_DOMAIN);
  }
  return endpoint;
};

// After an online login, tell the local backend in the background so it can
// build its offline cache (menu/tables/customers/offline_users). Fire-and-forget —
// nothing waits on this, so login isn't blocked even if the local backend is down.
export const cacheLoginLocally = (endpoint, reqBody) => {
  if (getAppMode() !== "online" || !endpoint.includes('/api/v1/login')) return;
  const localEndpoint = endpoint.replace(LIVE_DOMAIN, LOCAL_DOMAIN);
  axios.post(localEndpoint, reqBody, { timeout: 8000 }).catch(() => {});
};

// Har baar "Start Offline Order" dabane se pehle local backend ko fresh
// cache-pull karne ko kehte hain (live se latest active orders/items/bills/
// menu/tables khinch kar SQLite mein bhar deta hai) — isliye ye hamesha
// LOCAL_DOMAIN pe seedha jaata hai, appMode se independent.
export const triggerLocalCacheNow = async () => {
  try {
    const r = await axios.post(`${LOCAL_DOMAIN}/api/v1/cache-now`, {}, {
      headers: { Authorization: `Bearer ${localStorage.getItem("token")}` },
      timeout: 15000,
    });
    // "Invalid token" (status 0) = user save nahi hua — safal mat maano
    // (app start par local backend ko net ka pata abhi na ho tab aisa aata hai)
    return r?.data?.status !== 0;
  } catch (e) {
    return false;
  }
};

// "Go Online" dabane se pehle local backend ko turant push-sync (offline
// orders/bills/status live server ko bhejo) karne ko kehte hain — warna
// background 30s timer ka wait karna padta, aur tab tak order live panel
// pe "pending" hi dikhta reh jaata. LOCAL_DOMAIN pe seedha, appMode se
// independent — isliye ye still-offline appMode ke "x-force-offline" header
// se blocked nahi hota.
export const triggerLocalSyncNow = async () => {
  try {
    await axios.post(`${LOCAL_DOMAIN}/api/v1/sync-now`, {}, {
      headers: { Authorization: `Bearer ${localStorage.getItem("token")}` },
      timeout: 20000,
    });
    return true;
  } catch (e) {
    return false;
  }
};

// Live backend rejects a stale/other-device token with a 201 + "Invalid token"
// body (not a 401), so axios doesn't throw — check the body and send the user
// back to login. Panel runs from file:// with HashRouter, so "/" won't work;
// use the hash route. Skipped in offline mode (local backend has its own auth).
let redirectingToLogin = false;
const handleInvalidToken = (response) => {
  if (response?.data?.message !== "Invalid token") return false;
  // Offline me bhi: local file me ye user save hi nahi (jaise update ke baad)
  // to kuch nahi dikhta tha — ab login page par bhejo aur wajah batao
  const wasOffline = getAppMode() === "offline";
  if (!redirectingToLogin) {
    redirectingToLogin = true;
    const mode = localStorage.getItem("app_mode");
    localStorage.clear();
    sessionStorage.clear();
    if (mode) localStorage.setItem("app_mode", mode);
    if (wasOffline) {
      localStorage.setItem(
        "login_notice",
        "Session not found for offline mode. Please connect to the internet and log in once."
      );
    }
    window.location.hash = "#/";
    window.location.reload();
  }
  return true;
};

// Read-only calls jo hamesha LIVE server se hone chahiye, chahe app manually
// offline mode mein ho (jaise customer-placed order bell / subscription alert —
// ye data sirf live par hota hai, local backend ke paas hota hi nahi). Sirf
// tab use karo jab internet ho; fail hone par {msg} return hota hai, throw nahi.
const liveHeaders = () => ({
  Authorization: `Bearer ${localStorage.getItem("token")}`,
  "x-force-offline": "false",
});

const raw_apiConnectorGetLive = async (endpoint, params = {}) => {
  try {
    return await axios.get(endpoint, { headers: liveHeaders(), params, timeout: 8000 });
  } catch (e) {
    if (e?.response?.data) return { data: e.response.data, status: e.response.status };
    return { msg: e?.message };
  }
};

const raw_apiConnectorPostLive = async (endpoint, reqBody) => {
  try {
    return await axios.post(endpoint, reqBody, { headers: liveHeaders(), timeout: 8000 });
  } catch (e) {
    if (e?.response?.data) return { data: e.response.data, status: e.response.status };
    return { msg: e?.message };
  }
};

const raw_apiConnectorGet = async (endpoint, params = {}) => {
  try {
    const response = await axios.get(getActiveEndpoint(endpoint), {
      headers: {
        Authorization: `Bearer ${localStorage.getItem("token")}`,
        "x-force-offline": getAppMode() === "offline" ? "true" : "false", ...staffHeader(),
      },
      params: params,
      // Net atka ho to screen hamesha "Loading/Saving..." par na ghoome
      timeout: timeoutFor(endpoint, GET_TIMEOUT_MS),
    });
    if (handleInvalidToken(response)) return;
    return response;
  } catch (e) {
    if (e?.response?.data) return { data: e.response.data, status: e.response.status };
    return {
      msg: e?.message,
    };
  }
};

const raw_apiConnectorPost = async (endpoint, reqBody) => {
  try {
    const response = await axios.post(
      getActiveEndpoint(endpoint),
      reqBody,
      {
        headers: {
          Authorization: `Bearer ${localStorage.getItem("token")}`,
          "x-force-offline": getAppMode() === "offline" ? "true" : "false", ...staffHeader(),
        },
        timeout: timeoutFor(endpoint, POST_TIMEOUT_MS),
      }
    );
    if (handleInvalidToken(response)) return;
    return response;
  } catch (e) {
    if (e?.response?.data) return { data: e.response.data, status: e.response.status };
    return {
      msg: e?.message,
    };
  }
};

// Har API ka jawab clientLogger ko bhi dikhao — fail / atka ho to log ban jaata hai
// (master panel → Server Logs). Jawab waisa hi wapas jaata hai, kuch nahi badalta.
const withLog = (method, fn, resolveUrl) => async (endpoint, arg) => {
  const result = await fn(endpoint, arg);
  try {
    logApiResult(method, resolveUrl(endpoint), result);
  } catch {
    /* ignore */
  }
  return result;
};

export const apiConnectorGet = withLog("GET", raw_apiConnectorGet, getActiveEndpoint);
export const apiConnectorPost = withLog("POST", raw_apiConnectorPost, getActiveEndpoint);
export const apiConnectorGetLive = withLog("GET", raw_apiConnectorGetLive, (e) => e);
export const apiConnectorPostLive = withLog("POST", raw_apiConnectorPostLive, (e) => e);
