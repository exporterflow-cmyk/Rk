// Events by Yash live dashboard backend.
// Zero dependencies. Stores published content + uploaded photos in GitHub.
// The public static site reads content.json from raw.githubusercontent.com,
// so Publish changes the live site without a Render redeploy.
//
// Required env: ADMIN_PASSWORD, SESSION_SECRET, GITHUB_TOKEN
// Optional env: GITHUB_REPO (owner/repo), GITHUB_BRANCH, CONTENT_PATH,
//               UPLOAD_DIR, GITHUB_API_BASE (tests), PORT
"use strict";
const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const PORT = process.env.PORT || 3000;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "";
const SESSION_SECRET = process.env.SESSION_SECRET || "";
const GITHUB_TOKEN = process.env.GITHUB_TOKEN || "";
const GITHUB_REPO = process.env.GITHUB_REPO || "exporterflow-cmyk/Rk";
const GITHUB_BRANCH = process.env.GITHUB_BRANCH || "main";
const CONTENT_PATH = process.env.CONTENT_PATH || "eventsbyyash/content.json";
const UPLOAD_DIR = process.env.UPLOAD_DIR || "eventsbyyash/uploads";
const API_BASE = (process.env.GITHUB_API_BASE || "https://api.github.com").replace(/\/$/, "");
const ADMIN_HTML = fs.readFileSync(path.join(__dirname, "admin.html"), "utf8");

function send(res, code, body, type) {
  const data = typeof body === "string" ? body : JSON.stringify(body);
  res.writeHead(code, {
    "Content-Type": type || "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(data);
}
function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on("data", (c) => { size += c.length; if (size > limit) { reject(new Error("too large")); req.destroy(); } else chunks.push(c); });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}
function sign(payload) {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = crypto.createHmac("sha256", SESSION_SECRET).update(body).digest("base64url");
  return body + "." + sig;
}
function verify(token) {
  if (!token || !SESSION_SECRET) return false;
  const [body, sig] = String(token).split(".");
  if (!body || !sig) return false;
  const expect = crypto.createHmac("sha256", SESSION_SECRET).update(body).digest("base64url");
  if (sig.length !== expect.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expect))) return false;
  try { return JSON.parse(Buffer.from(body, "base64url").toString()).exp > Date.now(); } catch { return false; }
}
function authed(req) {
  const h = req.headers.authorization || "";
  return verify(h.startsWith("Bearer ") ? h.slice(7) : "");
}
const loginHits = new Map();
function loginBlocked(ip) {
  const now = Date.now();
  const hits = (loginHits.get(ip) || []).filter((t) => now - t < 15 * 60 * 1000);
  loginHits.set(ip, hits);
  return hits.length >= 10;
}

async function gh(pathname, options) {
  const r = await fetch(API_BASE + pathname, {
    ...options,
    headers: {
      Authorization: "Bearer " + GITHUB_TOKEN,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "eby-dashboard",
      ...(options && options.headers ? options.headers : {}),
    },
  });
  const text = await r.text();
  let json = null; try { json = JSON.parse(text); } catch {}
  return { status: r.status, json, text };
}
async function getFileSha(filePath) {
  const r = await gh(`/repos/${GITHUB_REPO}/contents/${filePath}?ref=${encodeURIComponent(GITHUB_BRANCH)}`);
  if (r.status === 200 && r.json && r.json.sha) return r.json.sha;
  if (r.status === 404) return null;
  throw new Error("GitHub read failed (" + r.status + ")");
}
async function putFile(filePath, base64, message) {
  const sha = await getFileSha(filePath);
  const body = { message, content: base64, branch: GITHUB_BRANCH };
  if (sha) body.sha = sha;
  const r = await gh(`/repos/${GITHUB_REPO}/contents/${filePath}`, {
    method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  if (r.status !== 200 && r.status !== 201) throw new Error("GitHub write failed (" + r.status + ")");
  return r.json;
}
function rawUrl(filePath) {
  return `https://raw.githubusercontent.com/${GITHUB_REPO}/${GITHUB_BRANCH}/${filePath}`;
}
function cleanContent(c) {
  if (!c || typeof c !== "object") throw new Error("content missing");
  const str = (v, max) => String(v == null ? "" : v).slice(0, max || 500);
  const out = {
    announcement: str(c.announcement, 160),
    heading: str(c.heading, 120),
    headingAccent: str(c.headingAccent, 120),
    heroText: str(c.heroText, 600),
    phone: str(c.phone, 24),
    instagram: str(c.instagram, 60).replace(/^@/, ""),
    address: str(c.address, 300),
    hours: str(c.hours, 120),
    services: (Array.isArray(c.services) ? c.services : []).slice(0, 20).map((s) => ({
      name: str(s && s.name, 90), desc: str(s && s.desc, 400),
    })).filter((s) => s.name),
    gallery: (Array.isArray(c.gallery) ? c.gallery : []).slice(0, 10).map((g) => ({
      caption: str(g && g.caption, 90),
      url: /^https:\/\/raw\.githubusercontent\.com\//.test(String((g && g.url) || "")) ? String(g.url) : "",
    })),
    heroPhotos: (Array.isArray(c.heroPhotos) ? c.heroPhotos : []).slice(0, 4).map((g) => ({
      caption: str(g && g.caption, 90),
      url: /^https:\/\/raw\.githubusercontent\.com\//.test(String((g && g.url) || "")) ? String(g.url) : "",
    })),
    publishedAt: new Date().toISOString(),
  };
  if (!out.heading || !out.phone) throw new Error("heading and phone are required");
  return out;
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://localhost");
    if (req.method === "GET" && (url.pathname === "/" || url.pathname === "/admin")) {
      return send(res, 200, ADMIN_HTML, "text/html; charset=utf-8");
    }
    if (req.method === "GET" && url.pathname === "/health") {
      return send(res, 200, { ok: true, configured: Boolean(ADMIN_PASSWORD && SESSION_SECRET && GITHUB_TOKEN) });
    }
    if (req.method === "POST" && url.pathname === "/api/login") {
      const ip = req.headers["x-forwarded-for"] || req.socket.remoteAddress || "?";
      if (loginBlocked(ip)) return send(res, 429, { error: "Too many tries. Wait 15 minutes." });
      const { password } = JSON.parse(await readBody(req, 4096) || "{}");
      const ok = ADMIN_PASSWORD && typeof password === "string" &&
        password.length === ADMIN_PASSWORD.length &&
        crypto.timingSafeEqual(Buffer.from(password), Buffer.from(ADMIN_PASSWORD));
      if (!ok) {
        const hits = loginHits.get(ip) || []; hits.push(Date.now()); loginHits.set(ip, hits);
        return send(res, 401, { error: "Wrong password" });
      }
      return send(res, 200, { token: sign({ exp: Date.now() + 12 * 60 * 60 * 1000 }) });
    }
    if (url.pathname.startsWith("/api/") && !authed(req)) return send(res, 401, { error: "Login required" });

    if (req.method === "GET" && url.pathname === "/api/content") {
      const r = await gh(`/repos/${GITHUB_REPO}/contents/${CONTENT_PATH}?ref=${encodeURIComponent(GITHUB_BRANCH)}`);
      if (r.status === 404) return send(res, 200, { content: null });
      if (r.status !== 200) return send(res, 502, { error: "Could not read current content" });
      const content = JSON.parse(Buffer.from(r.json.content, "base64").toString("utf8"));
      return send(res, 200, { content });
    }
    if (req.method === "POST" && url.pathname === "/api/upload") {
      const { dataUrl } = JSON.parse(await readBody(req, 3 * 1024 * 1024) || "{}");
      const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ""));
      if (!m) return send(res, 400, { error: "Photo must be a JPEG image" });
      if (m[1].length > 2 * 1024 * 1024) return send(res, 400, { error: "Photo too large after resize" });
      const name = "photo-" + Date.now() + "-" + crypto.randomBytes(3).toString("hex") + ".jpg";
      const filePath = UPLOAD_DIR + "/" + name;
      await putFile(filePath, m[1], "Dashboard photo upload " + name);
      return send(res, 200, { url: rawUrl(filePath) });
    }
    if (req.method === "POST" && url.pathname === "/api/publish") {
      const body = JSON.parse(await readBody(req, 256 * 1024) || "{}");
      const content = cleanContent(body.content);
      const base64 = Buffer.from(JSON.stringify(content, null, 2)).toString("base64");
      await putFile(CONTENT_PATH, base64, "Publish website content from dashboard");
      return send(res, 200, { ok: true, publishedAt: content.publishedAt, contentUrl: rawUrl(CONTENT_PATH) });
    }
    return send(res, 404, { error: "Not found" });
  } catch (e) {
    return send(res, 500, { error: String(e && e.message ? e.message : e) });
  }
});
server.listen(PORT, () => console.log("EBY dashboard listening on " + PORT));
