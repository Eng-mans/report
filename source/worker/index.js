const encoder = new TextEncoder();
const cookieName = "__Host-kbs-access";
const sessionAge = 7 * 24 * 60 * 60;
const attemptWindow = 15 * 60;
const maxAttempts = 8;

function reply(body, options = {}) {
  const headers = new Headers(options.headers);
  headers.set("Cache-Control", "private, no-store");
  headers.set("X-Robots-Tag", "noindex, nofollow");
  headers.set("X-Content-Type-Options", "nosniff");
  return new Response(body, {...options,headers});
}

function gate(message = "", status = 200) {
  return reply(`<!doctype html><html lang="ar" dir="rtl"><head>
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
  ${message ? '<p class="error" role="alert">' + message + '</p>' : ""}
  </main></body></html>`,{status,headers:{"Content-Type":"text/html; charset=utf-8"}});
}

const sign = (key, text) => crypto.subtle.sign("HMAC",key,encoder.encode(text));
const hex = bytes => Array.from(new Uint8Array(bytes),byte => byte.toString(16).padStart(2,"0")).join("");
const unhex = value => Uint8Array.from(value.match(/../g),byte => Number.parseInt(byte,16));
const sessionMessage = (pin, expires) => "session:" + pin + ":" + expires;

function redirect(cookie) {
  return reply(null,{status:303,headers:{
    Location:"/",
    "Set-Cookie":cookieName + "=" + cookie + "; Path=/; Secure; HttpOnly; SameSite=None; Partitioned",
  }});
}

async function authenticated(request,key,pin,now) {
  const value = request.headers.get("Cookie")?.split(/;\s*/).find(item => item.startsWith(cookieName + "="))?.slice(cookieName.length + 1);
  const match = /^(\d{1,12})\.([a-f0-9]{64})$/.exec(value ?? "");
  if (!match || Number(match[1]) <= now) return false;
  return crypto.subtle.verify("HMAC",key,unhex(match[2]),encoder.encode(sessionMessage(pin,match[1])));
}

async function login(request,env,key,now) {
  const origin = request.headers.get("Origin");
  if (origin && origin !== new URL(request.url).origin) return reply("Forbidden",{status:403});
  let candidate;
  try {
    const body = (await request.formData()).get("pin");
    candidate = typeof body === "string" ? body.trim().replace(/[٠-٩۰-۹]/g,digit => String(digit.charCodeAt(0) & 15)) : "";
  } catch {
    return gate("اكتب الباسورد المكوّن من أربع أرقام.",400);
  }
  if (!/^\d{4}$/.test(candidate)) return gate("اكتب الباسورد المكوّن من أربع أرقام.",400);

  const client = hex(await sign(key,"attempt:" + (request.headers.get("CF-Connecting-IP") || "unknown")));
  const attempt = await env.DB.prepare(`
    INSERT INTO login_attempts (client,attempts,expires) VALUES (?1,1,?2)
    ON CONFLICT(client) DO UPDATE SET
      attempts=CASE WHEN expires <= ?3 THEN 1 ELSE attempts+1 END,
      expires=CASE WHEN expires <= ?3 THEN ?2 ELSE expires END
    WHERE expires <= ?3 OR attempts < ?4
    RETURNING attempts
  `).bind(client,now+attemptWindow,now,maxAttempts).first();
  if (!attempt) return gate("محاولات كتير. جرّب تاني بعد ١٥ دقيقة.",429);

  const expected = await sign(key,"pin:" + env.KBS_SITE_PIN);
  const valid = await crypto.subtle.verify("HMAC",key,expected,encoder.encode("pin:" + candidate));
  if (!valid) return gate("الباسورد غير صحيح. جرّب تاني.",401);
  await env.DB.prepare("DELETE FROM login_attempts WHERE client = ?1 OR expires <= ?2").bind(client,now).run();
  const expires = now + sessionAge;
  const signature = hex(await sign(key,sessionMessage(env.KBS_SITE_PIN,expires)));
  return redirect(expires + "." + signature + "; Max-Age=" + sessionAge);
}

export default {
  async fetch(request,env) {
    const {pathname} = new URL(request.url);
    const method = request.method;
    const now = Math.floor(Date.now()/1000);
    if (!env.KBS_SITE_PIN || !env.KBS_SESSION_KEY || !env.DB) return reply("Service unavailable",{status:503});
    const key = await crypto.subtle.importKey("raw",encoder.encode(env.KBS_SESSION_KEY),{name:"HMAC",hash:"SHA-256"},false,["sign","verify"]);
    try {
      if (method === "POST" && pathname === "/access") return await login(request,env,key,now);
      if (method === "POST" && pathname === "/leave") return redirect("; Max-Age=0");
      if (method !== "GET" && method !== "HEAD") return reply("Method not allowed",{status:405});
      const path = pathname === "/" ? "/index.html" : pathname;
      if (!Object.hasOwn(assets,path)) return reply("Not found",{status:404});
      if (!await authenticated(request,key,env.KBS_SITE_PIN,now)) {
        if (path === "/index.html") return gate();
        return reply("Unauthorized",{status:401});
      }
      const type = path.endsWith(".js") ? "text/javascript" : path.endsWith(".css") ? "text/css" : "text/html";
      return reply(method === "HEAD" ? null : assets[path],{headers:{"Content-Type":type + "; charset=utf-8"}});
    } catch {
      return reply("Service unavailable",{status:503});
    }
  },
};
