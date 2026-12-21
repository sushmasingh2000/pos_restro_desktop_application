import axios from "axios";
import { domain } from "../domain";
import { getAppMode } from "./appMode";

// Panel me jo bhi fail / atakta hai uska log — master panel ke "Server Logs"
// page par "Desktop" / "Web" source ke saath dikhta hai.
//
// Kya pakadta hai: API fail (internet / local backend band / 5xx / success:false),
// screen crash (ErrorBoundary), koi bhi JS error, console.error.
//
// Kahan jaata hai:
//  - Desktop app → isi computer ka local backend (localhost:9036). Wo offline me
//    bhi jama rakhta hai aur internet aate hi live par bhejta hai.
//  - Local backend hi band ho (ya web panel ho) → seedha live server.
//  - Dono na milein → yahin (localStorage) jama, agli baar phir koshish.
const LOCAL_DOMAIN = "http://localhost:9036";
const QUEUE_KEY = "pw_client_logs";
const MAX_QUEUE = 300;
const MAX_MESSAGE_CHARS = 4000;
const DEDUP_MS = 10 * 60 * 1000;
const FLUSH_MS = 30 * 1000;

const isDesktop = () => typeof window !== "undefined" && !!window.electronAPI;

const readQueue = () => {
  try {
    return JSON.parse(localStorage.getItem(QUEUE_KEY) || "[]");
  } catch {
    return [];
  }
};
const writeQueue = (q) => {
  try {
    localStorage.setItem(QUEUE_KEY, JSON.stringify(q.slice(-MAX_QUEUE)));
  } catch {
    /* storage full — chhod do */
  }
};

// Domain hata ke sirf path rakho (/api/v1/add-update-orders), query string nahi
const cleanUrl = (url = "") => String(url).replace(domain, "").replace(LOCAL_DOMAIN, "").split("?")[0];

const recent = new Map();

export const logClientError = (message, extra = {}, level = "error") => {
  try {
    let text = typeof message === "string" ? message : message?.stack || message?.message || String(message);
    if (text.length > MAX_MESSAGE_CHARS) text = `${text.slice(0, MAX_MESSAGE_CHARS)}… [cut]`;
    const url = extra.url ? cleanUrl(extra.url) : undefined;
    if (url && url.includes("/client-logs")) return; // khud ka upload fail ho to uska log nahi

    const key = `${level}|${text}|${url || ""}`;
    const now = Date.now();
    const seen = recent.get(key);
    if (seen && now - seen.at < DEDUP_MS) {
      seen.skipped++;
      return;
    }
    const repeat = seen && seen.skipped > 0 ? seen.skipped + 1 : undefined;
    recent.set(key, { at: now, skipped: 0 });

    const q = readQueue();
    q.push({
      time: new Date().toISOString(),
      level,
      source: isDesktop() ? "desktop" : "web",
      mode: getAppMode() === "offline" ? "offline" : "online",
      message: text,
      route: (window.location.hash || window.location.pathname || "").slice(0, 200),
      method: extra.method,
      url,
      status: extra.status,
      repeat,
    });
    writeQueue(q);
  } catch {
    /* logger kabhi app na giraye */
  }
};

// APIConnector se: har API jawab / error yahan se guzarta hai
export const logApiResult = (method, url, result) => {
  if (!result) return;
  if (result.msg) {
    // Jawab hi nahi aaya — internet nahi / local backend band / timeout
    const target = String(url).startsWith(LOCAL_DOMAIN) ? "No response from local (offline) backend" : "No response from server";
    logClientError(`${target}: ${result.msg}`, { method, url, status: "no-response" });
    return;
  }
  const status = result.status;
  const body = result.data;
  if (status >= 500) {
    logClientError(`API ${status}: ${body?.message || "Server error"}`, { method, url, status });
  } else if (body && body.success === false && body.message && !body.offline) {
    // offline:true = "internet chahiye" wala jaanbujh kar diya jawab, galti nahi
    logClientError(`API failed: ${body.message}`, { method, url, status }, "warn");
  }
};

let device = null;
const getDevice = async () => {
  if (device) return device;
  try {
    device = (await window.electronAPI?.getDeviceInfo?.()) || {};
  } catch {
    device = {};
  }
  return device;
};

let flushing = false;
const flush = async () => {
  if (flushing) return;
  const q = readQueue();
  if (!q.length) return;
  flushing = true;
  const batch = q.slice(0, 200);
  const body = { device: await getDevice(), logs: batch };
  const headers = { Authorization: `Bearer ${localStorage.getItem("token")}` };
  let ok = false;
  try {
    if (isDesktop()) {
      try {
        // token saath — local backend log par sahi user/branch likhe
        await axios.post(`${LOCAL_DOMAIN}/api/v1/client-logs`, body, { headers, timeout: 5000 });
        ok = true;
      } catch {
        /* local backend band — neeche live try */
      }
    }
    if (!ok && getAppMode() === "online" && navigator.onLine !== false) {
      const res = await axios.post(`${domain}/api/v1/client-logs`, body, { headers, timeout: 10000 });
      ok = !!res?.data?.success;
    }
  } catch {
    ok = false;
  } finally {
    if (ok) {
      // beech me naye logs aaye ho to wo bache rahein
      writeQueue(readQueue().slice(batch.length));
    }
    flushing = false;
  }
};

let installed = false;

// index.js me ek baar
export const installClientLogger = () => {
  if (installed || typeof window === "undefined") return;
  installed = true;

  window.addEventListener("error", (e) => {
    logClientError(e.error || e.message || "Script error", {});
  });
  window.addEventListener("unhandledrejection", (e) => {
    logClientError(e.reason || "Unhandled promise rejection", {});
  });

  const origError = console.error.bind(console);
  console.error = (...args) => {
    origError(...args);
    if (process.env.NODE_ENV !== "production") return; // dev ke React warnings nahi
    logClientError(
      args.map((a) => (a instanceof Error ? a.stack || a.message : typeof a === "string" ? a : safeJson(a))).join(" "),
      {}
    );
  };

  setInterval(flush, FLUSH_MS);
  setTimeout(flush, 5000);
  window.addEventListener("online", () => setTimeout(flush, 3000));
};

const safeJson = (v) => {
  try {
    return JSON.stringify(v).slice(0, 1000);
  } catch {
    return String(v);
  }
};
