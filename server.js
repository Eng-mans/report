import crypto from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const webDir = path.join(__dirname, "source", "web");

const PORT = Number(process.env.PORT) || 3000;
const HOST = "0.0.0.0";
const SITE_PIN = process.env.KBS_SITE_PIN || "";
const SESSION_KEY = process.env.KBS_SESSION_KEY || "";
const authEnabled = Boolean(SITE_PIN && SESSION_KEY);

const SESSION_AGE = 7 * 24 * 60 * 60;
const ATTEMPT_WINDOW = 15 * 60;
const MAX_ATTEMPTS = 8;

// In-memory store replacing Cloudflare D1 login_attempts table
const loginAttempts = new Map();

function hmacHex(text) {
  return crypto.createHmac("sha256", SESSION_KEY).update(text).digest("hex");
}

function safeEqualHex(a, b) {
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));
}

function sessionMessage(pin, expires) {
  return `session:${pin}:${expires}`;
}

function isSecureRequest(req) {
  return req.secure || req.get("x-forwarded-proto") === "https";
}

function cookieNameFor(req) {
  return isSecureRequest(req) ? "__Host-kbs-access" : "kbs-access";
}

function escapeHtml(text) {
  return String(text)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function gateHtml(message = "") {
  return `<!doctype html><html lang="ar" dir="rtl"><head>
  <meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
  <title>الدخول إلى تقرير الإنتاج | KBS</title>
  <style>
  *{box-sizing:border-box}body{margin:0;min-height:100dvh;display:grid;place-items:center;background:#edf5fb;color:#173650;font-family:Tahoma,"Segoe UI",sans-serif;padding:16px}
  main{width:min(100%,400px);background:white;border:1px solid #d7e7f4;border-radius:20px;padding:25px;box-shadow:0 14px 42px #164b7c14}
  h1{font-size:24px;margin:14px 0 7px}p{font-size:14px;line-height:1.6;margin:0 0 18px;color:#4c6378}
  b{display:inline-block;background:#124f97;color:white;border-radius:8px;padding:8px 10px}
  label{display:block;font-size:14px;font-weight:bold;margin-bottom:7px}input,button{width:100%;min-height:45px;border-radius:9px;font:inherit}
  input{border:1px solid #b9cede;background:#f8fbfe;text-align:center;letter-spacing:.25em;color:#173650}button{margin-top:10px;background:#155ca7;color:white;border:0;font-weight:bold;cursor:pointer}
  :focus-visible{outline:2px solid #3587d5;outline-offset:2px}.error{margin-top:10px;color:#9f2424}
  </style></head><body><main><b dir="ltr">KBS</b>
  <h1>تقرير الإنتاج الشهري</h1><p>اكتب باسورد الموقع لفتح التقرير.</p>
  <form action="/access" method="post"><label for="pin">باسورد الموقع</label>
  <input id="pin" name="pin" type="password" inputmode="numeric" autocomplete="current-password" required maxlength="4" dir="ltr">
  <button type="submit">دخول</button></form>
  ${message ? `<p class="error" role="alert">${escapeHtml(message)}</p>` : ""}
  </main></body></html>`;
}

function setSessionCookie(req, res, value, maxAge) {
  const secure = isSecureRequest(req);
  const parts = [
    `${cookieNameFor(req)}=${value}`,
    "Path=/",
    "HttpOnly",
    `Max-Age=${maxAge}`,
  ];
  if (secure) {
    parts.push("Secure", "SameSite=None", "Partitioned");
  } else {
    parts.push("SameSite=Lax");
  }
  res.setHeader("Set-Cookie", parts.join("; "));
}

function isAuthenticated(req, now) {
  const name = cookieNameFor(req);
  const rawCookie = req.headers.cookie || "";
  const entry = rawCookie
    .split(/;\s*/)
    .find((item) => item.startsWith(`${name}=`));
  const value = entry ? entry.slice(name.length + 1) : "";
  const match = /^(\d{1,12})\.([a-f0-9]{64})$/.exec(value);
  if (!match || Number(match[1]) <= now) return false;
  const expected = hmacHex(sessionMessage(SITE_PIN, match[1]));
  return safeEqualHex(match[2], expected);
}

const app = express();
app.set("trust proxy", true);
app.use(express.urlencoded({ extended: false }));

app.use((req, res, next) => {
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("X-Robots-Tag", "noindex, nofollow");
  res.setHeader("X-Content-Type-Options", "nosniff");
  next();
});

app.post("/access", (req, res) => {
  if (!authEnabled) {
    return res.redirect(303, "/");
  }
  const now = Math.floor(Date.now() / 1000);
  const rawPin = typeof req.body?.pin === "string" ? req.body.pin : "";
  const candidate = rawPin
    .trim()
    .replace(/[٠-٩۰-۹]/g, (digit) => String(digit.charCodeAt(0) & 15));

  if (!/^\d{4}$/.test(candidate)) {
    return res
      .status(400)
      .type("html")
      .send(gateHtml("اكتب الباسورد المكوّن من أربع أرقام."));
  }

  const clientKey = hmacHex(`attempt:${req.ip || "unknown"}`);
  const record = loginAttempts.get(clientKey);
  let attempts = 1;
  let expires = now + ATTEMPT_WINDOW;
  if (record && record.expires > now) {
    if (record.attempts >= MAX_ATTEMPTS) {
      return res
        .status(429)
        .type("html")
        .send(gateHtml("محاولات كتير. جرّب تاني بعد ١٥ دقيقة."));
    }
    attempts = record.attempts + 1;
    expires = record.expires;
  }
  loginAttempts.set(clientKey, { attempts, expires });

  const expectedHash = hmacHex(`pin:${SITE_PIN}`);
  const candidateHash = hmacHex(`pin:${candidate}`);
  if (!safeEqualHex(expectedHash, candidateHash)) {
    return res
      .status(401)
      .type("html")
      .send(gateHtml("الباسورد غير صحيح. جرّب تاني."));
  }

  loginAttempts.delete(clientKey);
  const sessionExpires = now + SESSION_AGE;
  const signature = hmacHex(sessionMessage(SITE_PIN, sessionExpires));
  setSessionCookie(req, res, `${sessionExpires}.${signature}`, SESSION_AGE);
  return res.redirect(303, "/");
});

app.post("/leave", (req, res) => {
  setSessionCookie(req, res, "", 0);
  return res.redirect(303, "/");
});

app.use((req, res, next) => {
  if (!authEnabled) return next();
  if (req.method !== "GET" && req.method !== "HEAD") {
    return res.status(405).send("Method not allowed");
  }
  const now = Math.floor(Date.now() / 1000);
  if (isAuthenticated(req, now)) return next();
  if (req.path === "/" || req.path === "/index.html") {
    return res.status(200).type("html").send(gateHtml());
  }
  return res.status(401).send("Unauthorized");
});

app.get("/firebase-applet-config.json", (req, res) => {
  res.sendFile(path.join(__dirname, "firebase-applet-config.json"));
});

app.use(express.static(webDir, { index: "index.html" }));

app.listen(PORT, HOST, () => {
  console.log(`KBS Production Workspace running at http://${HOST}:${PORT}`);
});
