// Interactive Quote Dashboard — deployable Render version.
// Zero dependencies (Node >= 18). Client page at /quote/:slug shows ONLY
// the client preview. The dashboard is a hidden page: no username, no
// password — it opens only from the secret admin link /admin/<token>
// (token from env, never in code/data), which sets a signed cookie and
// redirects to /dashboard. /admin and /dashboard without the cookie
// return a plain 404. Every component (including link slug + title +
// WhatsApp preview) is editable in the dashboard.
//
// Required env: ADMIN_LINK_TOKEN (long random secret), SESSION_SECRET
// Persistence env: GITHUB_TOKEN (Contents read/write, repo-scoped).
//   Without it, data falls back to a local file (ephemeral on Render free
//   tier) and the dashboard shows a clear warning.
// Optional env: GITHUB_REPO, GITHUB_BRANCH, DATA_PATH, DATA_FILE,
//               PUBLIC_BASE_URL, GITHUB_API_BASE (tests), PORT
"use strict";
const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const PORT = process.env.PORT || 3000;
const ADMIN_LINK_TOKEN = process.env.ADMIN_LINK_TOKEN || "";
const SESSION_SECRET = process.env.SESSION_SECRET || "";
const GITHUB_TOKEN = process.env.GITHUB_TOKEN || "";
const GITHUB_REPO = process.env.GITHUB_REPO || "exporterflow-cmyk/Rk";
const GITHUB_BRANCH = process.env.GITHUB_BRANCH || "main";
const DATA_PATH = process.env.DATA_PATH || "interactive-quote/data.json";
const DATA_FILE = process.env.DATA_FILE || path.join(__dirname, "data.local.json");
const PUBLIC_BASE_URL = (process.env.PUBLIC_BASE_URL || "").replace(/\/$/, "");
const API_BASE = (process.env.GITHUB_API_BASE || "https://api.github.com").replace(/\/$/, "");
const ADMIN_HTML = fs.readFileSync(path.join(__dirname, "admin.html"), "utf8");
const CLIENT_HTML = fs.readFileSync(path.join(__dirname, "client.html"), "utf8");

/* ---------------- defaults (Deva's own edited Space values) ---------------- */
const DEFAULTS = {
  link: {
    slug: "visionary",
    title: "Visionary Properties — your website quote",
    ogTitle: "Hi Visionary Properties, here's your website",
    ogDescription: "Scroll through your website, pick your package and see your quote.",
    ogImage: "",
  },
  clientName: "Visionary Properties",
  websiteUrl: "https://visionary-properties.onrender.com",
  previewHeightVh: 62,
  texts: {
    eyebrow: "YOUR WEBSITE QUOTE",
    greeting: "Hi Visionary Properties, here's your website",
    greetingSub: "Here is your website scroll through it pick your package which suits",
    openFullWebsite: "Open full website",
    embedBlocked: "This website blocks preview here.",
    packagesHeading: "Select Package",
    packagesSub: "Pick the package that suits you. The price updates as you choose.",
    addonsHeading: "Add-ons",
    addonsSub: "Extra options. Some are already free with your package.",
    paymentHeading: "Payment",
    selectPrompt: "Select a package",
    selectPromptSub: "Choose a package above to see your total.",
    totalLabel: "TOTAL QUOTE",
    advanceLabel: "Advance to get started",
    balanceLabel: "Balance on go-live",
    validity: "This quote is valid for 7 days.",
    payButton: "Pay {advance} advance",
    acceptButton: "Accept quote",
    acceptedButton: "Quote accepted",
    freeLabel: "FREE",
    includedWith: "Included with {package}",
    freeWith: "Free with {package}",
    whatsappLine: "Questions about anything here? Reply on WhatsApp and we'll walk you through it.",
    terms: "By accepting, you accept this quote. The advance confirms your booking and work begins right away. The balance is due when your website goes live. Your domain and email are registered in your name.",
    paySheetTitle: "Amount due",
    paySheetNote: "Payment details will be confirmed with you directly. No payment has been taken on this page.",
    paperworkHeading: "Your quote summary",
  },
  packages: [
    { id: "minimum", name: "Minimum", price: 3200, tagline: "Everything you need to go live", badge: "",
      inclusions: ["Custom website design and development", ".in domain included", "Professional email included", "WhatsApp enquiry setup included", "Monthly updates included"] },
    { id: "middle", name: "Middle", price: 0, tagline: "More pages, more polish", badge: "Most chosen",
      inclusions: ["Everything in Minimum", "Self-update dashboard for routine changes", "Extra landing page", "Priority support"] },
    { id: "signature", name: "Signature", price: 15000, tagline: "The complete package", badge: "",
      inclusions: ["Everything in Middle", "Premium design and animations", "Weekly updates uploaded", "Monthly blogs"] },
  ],
  addons: [
    { id: "domain", name: ".in domain", subtext: "Your own website address", price: 899, period: "/year", includedIn: ["minimum", "middle", "signature"], defaultOn: false },
    { id: "email", name: "Professional email", subtext: "For receiving enquiries", price: 1299, period: "/year", includedIn: ["minimum", "middle", "signature"], defaultOn: false },
    { id: "whatsapp", name: "WhatsApp enquiry setup", subtext: "Enquiries straight to your WhatsApp", price: 999, period: "", includedIn: ["minimum", "middle", "signature"], defaultOn: false },
    { id: "updates", name: "Monthly updates", subtext: "Small changes done for you", price: 999, period: "/month", includedIn: ["minimum", "middle", "signature"], defaultOn: false },
  ],
  advance: { mode: "percent", value: 50 },
  paymentLink: "",
};

/* ---------------- helpers ---------------- */
function send(res, code, body, type, extraHeaders) {
  const data = typeof body === "string" ? body : JSON.stringify(body);
  res.writeHead(code, {
    "Content-Type": type || "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    ...(extraHeaders || {}),
  });
  res.end(data);
}
function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on("data", (c) => { size += c.length; if (size > limit) { const e = new Error("too large"); e.status = 413; reject(e); req.destroy(); } else chunks.push(c); });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}
const esc = (s) => String(s == null ? "" : s)
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
const str = (v, max) => String(v == null ? "" : v).slice(0, max || 500);
const bad = (msg) => { const e = new Error(msg); e.status = 400; return e; };
function cleanUrl(v, field) {
  const s = str(v, 600).trim();
  if (!s) return "";
  let u; try { u = new URL(s); } catch { throw bad(field + " is not a valid link."); }
  if (u.protocol !== "https:" && u.protocol !== "http:") throw bad(field + " must start with https://");
  return u.toString();
}
const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

function cleanSettings(c) {
  if (!c || typeof c !== "object") throw bad("Settings missing.");
  const link = c.link || {};
  const slug = str(link.slug, 60).trim().toLowerCase();
  if (!SLUG_RE.test(slug)) throw bad("Link slug must be lowercase letters, numbers and hyphens only, like visionary-properties.");
  const texts = {};
  for (const k of Object.keys(DEFAULTS.texts)) texts[k] = str((c.texts || {})[k], k === "terms" ? 1200 : 400);
  const pkgsIn = Array.isArray(c.packages) ? c.packages.slice(0, 6) : [];
  if (!pkgsIn.length) throw bad("Add at least one package.");
  const packages = pkgsIn.map((p, i) => ({
    id: SLUG_RE.test(str(p && p.id, 40)) ? str(p.id, 40) : "package-" + (i + 1),
    name: str(p && p.name, 60) || "Package " + (i + 1),
    price: Math.max(0, Math.round(Number(p && p.price) || 0)),
    tagline: str(p && p.tagline, 160),
    badge: str(p && p.badge, 40),
    inclusions: (Array.isArray(p && p.inclusions) ? p.inclusions : []).slice(0, 20).map((x) => str(x, 160)).filter(Boolean),
  }));
  const pkgIds = new Set(packages.map((p) => p.id));
  const addons = (Array.isArray(c.addons) ? c.addons.slice(0, 30) : []).map((a, i) => ({
    id: SLUG_RE.test(str(a && a.id, 40)) ? str(a.id, 40) : "addon-" + (i + 1),
    name: str(a && a.name, 80),
    subtext: str(a && a.subtext, 200),
    price: Math.max(0, Math.round(Number(a && a.price) || 0)),
    period: ["", "/year", "/month"].includes(str(a && a.period, 10)) ? str(a.period, 10) : "",
    includedIn: (Array.isArray(a && a.includedIn) ? a.includedIn : []).filter((id) => pkgIds.has(id)),
    defaultOn: Boolean(a && a.defaultOn),
  })).filter((a) => a.name);
  const adv = c.advance || {};
  return {
    link: {
      slug,
      title: str(link.title, 140) || DEFAULTS.link.title,
      ogTitle: str(link.ogTitle, 140),
      ogDescription: str(link.ogDescription, 300),
      ogImage: cleanUrl(link.ogImage, "WhatsApp preview image"),
    },
    clientName: str(c.clientName, 100),
    websiteUrl: cleanUrl(c.websiteUrl, "Website link"),
    previewHeightVh: Math.min(95, Math.max(30, Math.round(Number(c.previewHeightVh) || 62))),
    texts, packages, addons,
    advance: {
      mode: adv.mode === "fixed" ? "fixed" : "percent",
      value: Math.max(0, Math.round(Number(adv.value) || 0)),
    },
    paymentLink: cleanUrl(c.paymentLink, "Payment link"),
  };
}
function publicSettings(s) {
  // Everything the client page needs; nothing dashboard-only.
  return {
    clientName: s.clientName, websiteUrl: s.websiteUrl,
    previewHeightVh: s.previewHeightVh, texts: s.texts,
    packages: s.packages, addons: s.addons,
    advance: s.advance, paymentLink: s.paymentLink, slug: s.link.slug,
  };
}

/* ---------------- persistence ---------------- */
let state = null;          // { settings, activity: [] }
let stateLoaded = false;
let saveQueue = Promise.resolve();
let activitySaveTimer = null;
const persistenceMode = () => (GITHUB_TOKEN ? "github" : "local");

async function gh(pathname, options) {
  const r = await fetch(API_BASE + pathname, {
    ...options,
    headers: {
      Authorization: "Bearer " + GITHUB_TOKEN,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "interactive-quote-dashboard",
      ...(options && options.headers ? options.headers : {}),
    },
  });
  const text = await r.text();
  let json = null; try { json = JSON.parse(text); } catch {}
  return { status: r.status, json, text };
}
async function loadState() {
  if (stateLoaded) return state;
  let loaded = null;
  if (GITHUB_TOKEN) {
    try {
      const r = await gh(`/repos/${GITHUB_REPO}/contents/${DATA_PATH}?ref=${encodeURIComponent(GITHUB_BRANCH)}`);
      if (r.status === 200 && r.json && r.json.content)
        loaded = JSON.parse(Buffer.from(r.json.content, "base64").toString("utf8"));
    } catch (e) { console.error("GitHub load failed:", e.message); }
  }
  if (!loaded) {
    try { loaded = JSON.parse(fs.readFileSync(DATA_FILE, "utf8")); } catch {}
  }
  state = {
    settings: loaded && loaded.settings ? cleanSettings(loaded.settings) : structuredClone(DEFAULTS),
    activity: loaded && Array.isArray(loaded.activity) ? loaded.activity.slice(0, 500) : [],
  };
  stateLoaded = true;
  return state;
}
function persist(reason) {
  const snapshot = JSON.stringify(state, null, 2);
  saveQueue = saveQueue.then(async () => {
    if (GITHUB_TOKEN) {
      const get = await gh(`/repos/${GITHUB_REPO}/contents/${DATA_PATH}?ref=${encodeURIComponent(GITHUB_BRANCH)}`);
      const body = {
        message: "Quote dashboard: " + reason,
        content: Buffer.from(snapshot).toString("base64"),
        branch: GITHUB_BRANCH,
      };
      if (get.status === 200 && get.json && get.json.sha) body.sha = get.json.sha;
      const put = await gh(`/repos/${GITHUB_REPO}/contents/${DATA_PATH}`, {
        method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
      });
      if (put.status !== 200 && put.status !== 201) throw new Error("GitHub write failed (" + put.status + ")");
    } else {
      fs.writeFileSync(DATA_FILE, snapshot);
    }
  }).catch((e) => { console.error("Persist failed:", e.message); throw e; });
  return saveQueue;
}
function persistActivitySoon() {
  if (activitySaveTimer) return;
  activitySaveTimer = setTimeout(() => { activitySaveTimer = null; persist("activity").catch(() => {}); }, 20000);
  if (activitySaveTimer.unref) activitySaveTimer.unref();
}

/* ---------------- hidden admin link auth ----------------
   No username/password. The dashboard opens only from the secret link
   /admin/<ADMIN_LINK_TOKEN>, which sets a signed cookie and redirects to
   /dashboard. Everything admin-shaped returns a plain 404 without it. */
const sha256 = (v) => crypto.createHash("sha256").update(String(v)).digest();
const adminConfigured = () => Boolean(ADMIN_LINK_TOKEN);
// Cookie signing key: SESSION_SECRET when set, else derived from the
// admin token hash so rotating the token also invalidates old cookies.
const signingKey = () => SESSION_SECRET || sha256("iq-session:" + ADMIN_LINK_TOKEN).toString("hex");
const tokenFingerprint = () => sha256(ADMIN_LINK_TOKEN).toString("hex").slice(0, 16);
function sign(payload) {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = crypto.createHmac("sha256", signingKey()).update(body).digest("base64url");
  return body + "." + sig;
}
function verify(token) {
  if (!token || !adminConfigured()) return false;
  const [body, sig] = String(token).split(".");
  if (!body || !sig) return false;
  const expect = crypto.createHmac("sha256", signingKey()).update(body).digest("base64url");
  if (sig.length !== expect.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expect))) return false;
  try {
    const p = JSON.parse(Buffer.from(body, "base64url").toString());
    return p.exp > Date.now() && p.fp === tokenFingerprint();
  } catch { return false; }
}
function tokenMatches(candidate) {
  if (!adminConfigured() || !candidate) return false;
  // Hash both sides first: timing-safe and independent of token length.
  return crypto.timingSafeEqual(sha256(candidate), sha256(ADMIN_LINK_TOKEN));
}
function cookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}
const authed = (req) => verify(cookies(req).iq_session || "");
const clientIp = (req) => String(req.headers["x-forwarded-for"] || req.socket.remoteAddress || "?").split(",")[0].trim();
const isHttps = (req) => String(req.headers["x-forwarded-proto"] || "").split(",")[0].trim() === "https";
function sessionCookie(req, maxAgeSeconds) {
  const value = maxAgeSeconds > 0
    ? sign({ exp: Date.now() + maxAgeSeconds * 1000, fp: tokenFingerprint() }) : "";
  return "iq_session=" + encodeURIComponent(value) +
    "; Path=/; HttpOnly; SameSite=Lax; Max-Age=" + maxAgeSeconds +
    (isHttps(req) ? "; Secure" : "");
}
const NOT_FOUND_HTML = "<!DOCTYPE html><html><head><meta charset=\"UTF-8\">" +
  "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">" +
  "<meta name=\"robots\" content=\"noindex\"><title>Not found</title></head>" +
  "<body style=\"font-family:-apple-system,Roboto,Arial,sans-serif;background:#f4eee1;color:#1d2a20;" +
  "display:grid;place-items:center;min-height:100dvh;margin:0;padding:16px;text-align:center\">" +
  "<p>Not found.</p></body></html>";
const notFound = (res) => send(res, 404, NOT_FOUND_HTML, "text/html; charset=utf-8");
const notFoundJson = (res) => send(res, 404, { error: "Not found." });

function rateLimited(map, ip, max, windowMs) {
  const now = Date.now();
  const hits = (map.get(ip) || []).filter((t) => now - t < windowMs);
  hits.push(now); map.set(ip, hits);
  return hits.length > max;
}
const adminLinkHits = new Map();
const activityHits = new Map();

/* ---------------- client page rendering ---------------- */
function baseUrl(req) {
  if (PUBLIC_BASE_URL) return PUBLIC_BASE_URL;
  const proto = String(req.headers["x-forwarded-proto"] || "http").split(",")[0].trim();
  return proto + "://" + (req.headers.host || "localhost");
}
function renderClient(req, settings) {
  const link = settings.link;
  const url = baseUrl(req) + "/quote/" + link.slug;
  const payload = JSON.stringify(publicSettings(settings)).replace(/</g, "\\u003c");
  return CLIENT_HTML
    .replaceAll("{{TITLE}}", esc(link.title))
    .replaceAll("{{OG_TITLE}}", esc(link.ogTitle || link.title))
    .replaceAll("{{OG_DESCRIPTION}}", esc(link.ogDescription))
    .replaceAll("{{OG_IMAGE}}", esc(link.ogImage))
    .replaceAll("{{OG_URL}}", esc(url))
    .replace("{{SETTINGS_JSON}}", payload);
}

const ACTIVITY_TYPES = new Set([
  "opened", "packages_viewed", "package_selected", "addon_toggled",
  "pay_clicked", "accept_clicked", "accepted", "paperwork_downloaded",
]);

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://localhost");
    const { settings } = await loadState();

    if (req.method === "GET" && url.pathname === "/health") {
      return send(res, 200, {
        ok: true,
        adminConfigured: adminConfigured(),
        persistence: persistenceMode(),
      });
    }
    if (req.method === "GET" && url.pathname === "/") {
      return send(res, 200,
        "<!DOCTYPE html><html><head><meta charset=\"UTF-8\"><meta name=\"viewport\" content=\"width=device-width, initial-scale=1\"><title>Quote</title></head>" +
        "<body style=\"font-family:-apple-system,Roboto,Arial,sans-serif;background:#f4eee1;color:#1d2a20;display:grid;place-items:center;min-height:100dvh;margin:0;padding:16px;text-align:center\">" +
        "<p>Please open the quote link that was sent to you.</p></body></html>",
        "text/html; charset=utf-8");
    }

    /* client page — client preview only, no dashboard anything */
    const quoteMatch = /^\/quote\/([a-z0-9-]+)$/.exec(url.pathname);
    if (req.method === "GET" && quoteMatch) {
      if (quoteMatch[1] !== settings.link.slug) {
        return send(res, 404,
          "<!DOCTYPE html><html><head><meta charset=\"UTF-8\"><meta name=\"viewport\" content=\"width=device-width, initial-scale=1\"><title>Quote not found</title></head>" +
          "<body style=\"font-family:-apple-system,Roboto,Arial,sans-serif;background:#f4eee1;color:#1d2a20;display:grid;place-items:center;min-height:100dvh;margin:0;padding:16px;text-align:center\">" +
          "<p>This quote link is not active. Please ask for the latest link.</p></body></html>",
          "text/html; charset=utf-8");
      }
      return send(res, 200, renderClient(req, settings), "text/html; charset=utf-8");
    }

    /* hidden dashboard — secret link only, plain 404 otherwise */
    if (url.pathname === "/admin" || url.pathname === "/dashboard") {
      if (req.method === "GET" && url.pathname === "/dashboard" && authed(req))
        return send(res, 200, ADMIN_HTML, "text/html; charset=utf-8",
          { "X-Robots-Tag": "noindex" });
      return notFound(res);
    }
    const adminLinkMatch = /^\/admin\/([A-Za-z0-9_-]+)$/.exec(url.pathname);
    if (adminLinkMatch) {
      const ip = clientIp(req);
      let candidate = "";
      try { candidate = decodeURIComponent(adminLinkMatch[1]); } catch {}
      if (req.method !== "GET" || !tokenMatches(candidate)) {
        // Rate-limit failed guesses only; Deva's own link never locks him out.
        rateLimited(adminLinkHits, ip, 20, 15 * 60 * 1000);
        return notFound(res);
      }
      const recentFails = (adminLinkHits.get(ip) || [])
        .filter((t) => Date.now() - t < 15 * 60 * 1000).length;
      if (recentFails > 20) return notFound(res);
      // Token leaves the address bar: cookie + redirect to /dashboard.
      return send(res, 302,
        "<!DOCTYPE html><html><head><meta charset=\"UTF-8\"><title>Opening</title></head><body></body></html>",
        "text/html; charset=utf-8",
        { Location: "/dashboard", "Set-Cookie": sessionCookie(req, 30 * 24 * 60 * 60),
          "X-Robots-Tag": "noindex" });
    }
    if (url.pathname.startsWith("/admin/")) return notFound(res);

    /* client activity (public, guarded) */
    if (req.method === "POST" && url.pathname === "/api/activity") {
      const ip = clientIp(req);
      if (rateLimited(activityHits, ip, 60, 60 * 1000))
        return send(res, 429, { error: "Too many events." });
      const body = JSON.parse((await readBody(req, 4096)) || "{}");
      if (!ACTIVITY_TYPES.has(body.type)) return send(res, 400, { error: "Unknown event." });
      if (body.slug !== settings.link.slug) return send(res, 404, { error: "Unknown quote." });
      const event = {
        type: body.type,
        detail: str(body.detail, 200),
        clientName: settings.clientName,
        at: new Date().toISOString(),
      };
      state.activity.unshift(event);
      state.activity = state.activity.slice(0, 500);
      if (body.type === "accepted" || body.type === "pay_clicked") persist("activity: " + body.type).catch(() => {});
      else persistActivitySoon();
      return send(res, 200, { ok: true });
    }

    /* dashboard API (secret-link cookie required; hidden otherwise) */
    if (url.pathname.startsWith("/api/admin/")) {
      if (!authed(req)) return notFoundJson(res);
      if (req.method === "POST" && url.pathname === "/api/admin/logout") {
        return send(res, 200, { ok: true }, undefined,
          { "Set-Cookie": sessionCookie(req, 0) });
      }
      if (req.method === "GET" && url.pathname === "/api/admin/state") {
        return send(res, 200, {
          settings: state.settings,
          activity: state.activity,
          persistence: persistenceMode(),
          clientLink: baseUrl(req) + "/quote/" + state.settings.link.slug,
        });
      }
      if (req.method === "POST" && url.pathname === "/api/admin/settings") {
        const body = JSON.parse((await readBody(req, 256 * 1024)) || "{}");
        state.settings = cleanSettings(body.settings);
        await persist("settings updated");
        return send(res, 200, {
          ok: true,
          settings: state.settings,
          clientLink: baseUrl(req) + "/quote/" + state.settings.link.slug,
        });
      }
      if (req.method === "POST" && url.pathname === "/api/admin/activity/clear") {
        state.activity = [];
        await persist("activity cleared");
        return send(res, 200, { ok: true });
      }
      return notFoundJson(res);
    }

    return notFoundJson(res);
  } catch (e) {
    return send(res, (e && e.status) || 500, { error: String(e && e.message ? e.message : e) });
  }
});

if (require.main === module) {
  loadState().then(() => {
    server.listen(PORT, () => console.log(
      "Interactive Quote Dashboard on " + PORT +
      " (persistence: " + persistenceMode() + ", slug: " + state.settings.link.slug + ")"));
  });
}
module.exports = { server, cleanSettings, DEFAULTS };
