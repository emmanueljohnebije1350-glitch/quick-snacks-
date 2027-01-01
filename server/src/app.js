// Quick Snacks API: restaurants, menus, orders with live status, table/event bookings,
// and dashboards for restaurants (vendors), riders and admins. Prices are always worked out here,
// never trusted from the app.
import express from "express";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { tx } from "./db.js";
import { hashPassword, checkPassword, newSession, endSession, userFromToken, limiter } from "./auth.js";

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const fail = (status, message) => {
  throw new HttpError(status, message);
};

export const FLOW = {
  delivery: ["placed", "accepted", "preparing", "ready", "picked_up", "delivered"],
  pickup: ["placed", "accepted", "preparing", "ready", "collected"],
};
const DONE = new Set(["delivered", "collected", "cancelled", "rejected"]);

// ---------- small helpers ----------
const str = (v, max = 200) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const int = (v) => (Number.isInteger(Number(v)) ? Number(v) : NaN);
const emailOk = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e);
const cleanPhone = (p) => str(p, 30).replace(/[\s()-]/g, "");
const phoneOk = (p) => /^\+?\d{10,14}$/.test(p);
const timeOk = (t) => /^([01]\d|2[0-3]):[0-5]\d$/.test(t);
const CODE_CHARS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const code = (prefix) => prefix + "-" + Array.from(randomBytes(6), (b) => CODE_CHARS[b % CODE_CHARS.length]).join("");
const slugify = (s) =>
  s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 50) || "shop";

// Lagos clock (the app works in Nigeria time whatever the server's own timezone is).
export function lagosNow(d = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Africa/Lagos", year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    }).formatToParts(d).map((p) => [p.type, p.value])
  );
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
}
const addDays = (date, n) => {
  const d = new Date(date + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const within = (t, open, close) => (open === close ? true : open < close ? t >= open && t < close : t >= open || t < close);
export const isOpenNow = (r, now = lagosNow()) => !!r.is_open && within(now.time, r.open_time, r.close_time);

export function createApp({ db, env = process.env, fetchImpl = globalThis.fetch, webDir } = {}) {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", env.TRUST_PROXY === "0" ? false : 1);

  const SERVICE_PERCENT = Number(env.SERVICE_PERCENT || 3);
  const SERVICE_MAX = Number(env.SERVICE_MAX || 500);
  const PAYSTACK = env.PAYSTACK_SECRET_KEY || "";
  const APP_URL = (env.APP_URL || "http://localhost:5180").replace(/\/$/, "");
  const loginLimit = limiter(8, 15 * 60e3);
  const ipLimit = limiter(60, 15 * 60e3);
  const signupLimit = limiter(10, 60 * 60e3);

  // ---------- security headers ----------
  app.use((req, res, next) => {
    res.set({
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "strict-origin-when-cross-origin",
      "X-Frame-Options": "DENY",
      "Permissions-Policy": "camera=(), microphone=(), geolocation=(self)",
    });
    next();
  });

  // The phone app (Capacitor) calls the API from its own origin, so allow it (and any origins in CORS_ORIGINS).
  const origins = new Set((env.CORS_ORIGINS || "https://localhost,capacitor://localhost,http://localhost").split(",").map((o) => o.trim()).filter(Boolean));
  app.use("/api", (req, res, next) => {
    const o = req.get("origin");
    if (o && origins.has(o)) {
      res.set({ "Access-Control-Allow-Origin": o, "Access-Control-Allow-Headers": "Authorization, Content-Type",
        "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE", "Access-Control-Max-Age": "600", Vary: "Origin" });
      if (req.method === "OPTIONS") return res.sendStatus(204);
    }
    next();
  });

  // Paystack webhook needs the raw body to check its signature, so it comes before express.json.
  app.post("/api/payments/paystack-webhook", express.raw({ type: "*/*", limit: "200kb" }), (req, res) => {
    if (!PAYSTACK) return res.sendStatus(404);
    const sig = String(req.get("x-paystack-signature") || "");
    const want = createHmac("sha512", PAYSTACK).update(req.body).digest("hex");
    if (sig.length !== want.length || !timingSafeEqual(Buffer.from(sig), Buffer.from(want))) return res.sendStatus(401);
    let event;
    try {
      event = JSON.parse(req.body.toString("utf8"));
    } catch {
      return res.sendStatus(400);
    }
    if (event?.event === "charge.success") markPaid(event.data);
    res.sendStatus(200);
  });

  app.use(express.json({ limit: "100kb" }));

  // who is calling (Bearer token from the app)
  app.use((req, _res, next) => {
    const h = req.get("authorization") || "";
    req.token = h.startsWith("Bearer ") ? h.slice(7) : "";
    req.user = userFromToken(db, req.token);
    next();
  });
  const need = (...roles) => (req, _res, next) => {
    if (!req.user) fail(401, "Please log in first.");
    if (req.user.status === "suspended") fail(403, "This account is suspended. Contact support.");
    if (roles.length && !roles.includes(req.user.role)) fail(403, "You don't have access to this page.");
    next();
  };

  // ---------- shared readers ----------
  const restaurantRow = (r, userId) => {
    const rating = db
      .prepare("SELECT ROUND(AVG(stars),1) avg, COUNT(*) n FROM reviews WHERE restaurant_id = ?")
      .get(r.id);
    const fav = userId
      ? !!db.prepare("SELECT 1 FROM favourites WHERE user_id = ? AND restaurant_id = ?").get(userId, r.id)
      : false;
    return {
      id: r.id, name: r.name, slug: r.slug, category: r.category, tagline: r.tagline, emoji: r.emoji,
      color: r.color, area: r.area, address: r.address, eta_min: r.eta_min, eta_max: r.eta_max,
      delivery_fee: r.delivery_fee, min_order: r.min_order, open_time: r.open_time, close_time: r.close_time,
      open_now: isOpenNow(r), accepts_bookings: !!r.accepts_bookings, status: r.status,
      rating: rating.avg ?? null, rating_count: rating.n, favourite: fav,
    };
  };
  const orderView = (o) => {
    const r = db.prepare("SELECT name, slug, emoji, color, phone, address FROM restaurants WHERE id = ?").get(o.restaurant_id);
    const items = db.prepare("SELECT item_id, name, price, qty FROM order_items WHERE order_id = ? ORDER BY id").all(o.id);
    const events = db.prepare("SELECT status, note, at FROM order_events WHERE order_id = ? ORDER BY id").all(o.id);
    const rider = o.rider_id ? db.prepare("SELECT name, phone FROM users WHERE id = ?").get(o.rider_id) : null;
    const customer = db.prepare("SELECT name FROM users WHERE id = ?").get(o.user_id);
    const review = db.prepare("SELECT stars, comment FROM reviews WHERE order_id = ?").get(o.id) || null;
    return {
      code: o.code, type: o.type, status: o.status, subtotal: o.subtotal, delivery_fee: o.delivery_fee,
      service_fee: o.service_fee, discount: o.discount, total: o.total, promo_code: o.promo_code,
      address: o.address, phone: o.phone, note: o.note, payment_method: o.payment_method,
      payment_status: o.payment_status, created_at: o.created_at, updated_at: o.updated_at,
      restaurant: r, items, events, rider, customer_name: customer?.name || "", review, flow: FLOW[o.type],
    };
  };
  const bookingView = (b) => ({
    code: b.code, kind: b.kind, date: b.date, time: b.time, guests: b.guests, name: b.name, phone: b.phone,
    note: b.note, status: b.status, created_at: b.created_at,
    restaurant: db.prepare("SELECT name, slug, emoji, color, address, phone FROM restaurants WHERE id = ?").get(b.restaurant_id),
  });
  const setStatus = (o, status, note = "") => {
    let pay = o.payment_status;
    if ((status === "cancelled" || status === "rejected") && pay === "paid") pay = "refund_due";
    db.prepare("UPDATE orders SET status = ?, payment_status = ?, updated_at = datetime('now') WHERE id = ?").run(status, pay, o.id);
    db.prepare("INSERT INTO order_events (order_id, status, note) VALUES (?, ?, ?)").run(o.id, status, note);
  };
  const findOrder = (c) => db.prepare("SELECT * FROM orders WHERE code = ?").get(String(c)) || fail(404, "Order not found.");

  // ---------- config ----------
  app.get("/api/config", (_req, res) => {
    res.json({ paystack: !!PAYSTACK, service_percent: SERVICE_PERCENT, service_max: SERVICE_MAX, now: lagosNow() });
  });
  app.get("/api/health", (_req, res) => res.json({ ok: true }));

  // ---------- accounts ----------
  app.post("/api/auth/signup", (req, res) => {
    if (!signupLimit(req.ip)) fail(429, "Too many sign-ups from this connection. Try again in an hour.");
    const name = str(req.body.name, 80);
    const email = str(req.body.email, 120).toLowerCase();
    const phone = cleanPhone(req.body.phone);
    const password = typeof req.body.password === "string" ? req.body.password : "";
    const role = ["customer", "vendor", "rider"].includes(req.body.role) ? req.body.role : "customer";
    if (name.length < 2) fail(400, "Enter your name.");
    if (!emailOk(email)) fail(400, "Enter a valid email address.");
    if (!phoneOk(phone)) fail(400, "Enter a phone number like 0803 000 0000.");
    if (password.length < 8) fail(400, "Use a password of at least 8 characters.");
    if (db.prepare("SELECT 1 FROM users WHERE email = ?").get(email)) fail(409, "That email already has an account. Log in instead.");
    let restName = "";
    if (role === "vendor") {
      restName = str(req.body.restaurant_name, 80);
      if (restName.length < 2) fail(400, "Enter your restaurant's name.");
    }
    const user = tx(db, () => {
      const status = role === "rider" ? "pending" : "active";
      const id = Number(
        db.prepare("INSERT INTO users (name, email, phone, password_hash, role, status) VALUES (?, ?, ?, ?, ?, ?)")
          .run(name, email, phone, hashPassword(password), role, status).lastInsertRowid
      );
      if (role === "vendor") {
        let slug = slugify(restName);
        while (db.prepare("SELECT 1 FROM restaurants WHERE slug = ?").get(slug)) slug = slugify(restName) + "-" + randomBytes(2).toString("hex");
        db.prepare(
          `INSERT INTO restaurants (owner_id, name, slug, category, area, address, phone, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'pending')`
        ).run(id, restName, slug, str(req.body.category, 40) || "Snacks", str(req.body.area, 60), str(req.body.address, 160), phone);
      }
      return id;
    });
    const token = newSession(db, user);
    res.status(201).json({ token, user: userFromToken(db, token) });
  });

  app.post("/api/auth/login", (req, res) => {
    const email = str(req.body.email, 120).toLowerCase();
    if (!ipLimit(req.ip) || !loginLimit(email)) fail(429, "Too many tries. Wait 15 minutes and try again.");
    const row = db.prepare("SELECT id, password_hash, status FROM users WHERE email = ?").get(email);
    if (!row || !checkPassword(String(req.body.password || ""), row.password_hash)) fail(401, "Email or password is wrong.");
    if (row.status === "suspended") fail(403, "This account is suspended. Contact support.");
    const token = newSession(db, row.id);
    res.json({ token, user: userFromToken(db, token) });
  });

  app.post("/api/auth/logout", (req, res) => {
    endSession(db, req.token);
    res.json({ ok: true });
  });

  app.get("/api/me", need(), (req, res) => res.json({ user: req.user }));

  app.patch("/api/me", need(), (req, res) => {
    const name = req.body.name !== undefined ? str(req.body.name, 80) : req.user.name;
    const phone = req.body.phone !== undefined ? cleanPhone(req.body.phone) : req.user.phone;
    const address = req.body.address !== undefined ? str(req.body.address, 200) : req.user.address;
    if (name.length < 2) fail(400, "Enter your name.");
    if (phone && !phoneOk(phone)) fail(400, "Enter a phone number like 0803 000 0000.");
    db.prepare("UPDATE users SET name = ?, phone = ?, address = ? WHERE id = ?").run(name, phone, address, req.user.id);
    res.json({ user: userFromToken(db, req.token) });
  });

  app.post("/api/me/password", need(), (req, res) => {
    const row = db.prepare("SELECT password_hash FROM users WHERE id = ?").get(req.user.id);
    if (!checkPassword(String(req.body.current || ""), row.password_hash)) fail(400, "Your current password is wrong.");
    const next = String(req.body.password || "");
    if (next.length < 8) fail(400, "Use a password of at least 8 characters.");
    db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(hashPassword(next), req.user.id);
    db.prepare("DELETE FROM sessions WHERE user_id = ?").run(req.user.id);
    const token = newSession(db, req.user.id);
    res.json({ token });
  });

  // Delete my account: personal details are wiped; past orders stay (without the name) for the restaurant's records.
  app.delete("/api/me", need(), (req, res) => {
    const row = db.prepare("SELECT password_hash FROM users WHERE id = ?").get(req.user.id);
    if (!checkPassword(String(req.body?.password || ""), row.password_hash)) fail(400, "Enter your password to delete the account.");
    if (req.user.role === "admin") fail(400, "Admin accounts can't be deleted here.");
    tx(db, () => {
      const u = req.user.id;
      db.prepare("DELETE FROM sessions WHERE user_id = ?").run(u);
      db.prepare("DELETE FROM favourites WHERE user_id = ?").run(u);
      db.prepare("UPDATE orders SET address = '', phone = '', note = '' WHERE user_id = ?").run(u);
      db.prepare("UPDATE bookings SET name = 'Deleted user', phone = '', note = '' WHERE user_id = ?").run(u);
      db.prepare("UPDATE restaurants SET status = 'suspended', owner_id = NULL WHERE owner_id = ?").run(u);
      db.prepare(
        "UPDATE users SET name = 'Deleted user', email = ?, phone = '', address = '', password_hash = 'x', status = 'suspended' WHERE id = ?"
      ).run(`deleted-${u}-${randomBytes(4).toString("hex")}@deleted.invalid`, u);
    });
    res.json({ ok: true });
  });

  // ---------- browsing ----------
  app.get("/api/restaurants", (req, res) => {
    const q = str(req.query.q, 60).toLowerCase();
    const cat = str(req.query.category, 40);
    let rows = db.prepare("SELECT * FROM restaurants WHERE status = 'approved' ORDER BY id").all();
    if (cat) rows = rows.filter((r) => r.category === cat);
    if (q) {
      const hasItem = db.prepare("SELECT 1 FROM menu_items WHERE restaurant_id = ? AND (lower(name) LIKE ? OR lower(description) LIKE ?)");
      rows = rows.filter(
        (r) => [r.name, r.category, r.tagline, r.area].some((s) => s.toLowerCase().includes(q)) || hasItem.get(r.id, `%${q}%`, `%${q}%`)
      );
    }
    const list = rows.map((r) => restaurantRow(r, req.user?.id));
    list.sort((a, b) => Number(b.open_now) - Number(a.open_now));
    const categories = db.prepare("SELECT category, COUNT(*) n FROM restaurants WHERE status = 'approved' GROUP BY category ORDER BY n DESC").all();
    res.json({ restaurants: list, categories });
  });

  app.get("/api/restaurants/:slug", (req, res) => {
    const r = db.prepare("SELECT * FROM restaurants WHERE slug = ?").get(req.params.slug);
    const mine = r && req.user && (req.user.role === "admin" || r.owner_id === req.user.id);
    if (!r || (r.status !== "approved" && !mine)) fail(404, "Restaurant not found.");
    const menu = db
      .prepare("SELECT id, section, name, description, price, emoji, available, popular FROM menu_items WHERE restaurant_id = ? ORDER BY sort, id")
      .all(r.id);
    const reviews = db
      .prepare(
        `SELECT v.stars, v.comment, v.created_at, u.name FROM reviews v JOIN users u ON u.id = v.user_id
         WHERE v.restaurant_id = ? AND v.comment != '' ORDER BY v.id DESC LIMIT 6`
      )
      .all(r.id);
    res.json({ restaurant: restaurantRow(r, req.user?.id), menu, reviews });
  });

  app.post("/api/favourites/:id", need(), (req, res) => {
    const id = int(req.params.id);
    if (!db.prepare("SELECT 1 FROM restaurants WHERE id = ? AND status = 'approved'").get(id)) fail(404, "Restaurant not found.");
    const has = db.prepare("SELECT 1 FROM favourites WHERE user_id = ? AND restaurant_id = ?").get(req.user.id, id);
    if (has) db.prepare("DELETE FROM favourites WHERE user_id = ? AND restaurant_id = ?").run(req.user.id, id);
    else db.prepare("INSERT INTO favourites (user_id, restaurant_id) VALUES (?, ?)").run(req.user.id, id);
    res.json({ favourite: !has });
  });

  app.get("/api/me/favourites", need(), (req, res) => {
    const rows = db
      .prepare("SELECT r.* FROM favourites f JOIN restaurants r ON r.id = f.restaurant_id WHERE f.user_id = ? AND r.status = 'approved'")
      .all(req.user.id);
    res.json({ restaurants: rows.map((r) => restaurantRow(r, req.user.id)) });
  });

  // ---------- pricing ----------
  function promoFor(codeIn, subtotal, userId) {
    const c = str(codeIn, 30).toUpperCase();
    if (!c) return { discount: 0, code: null };
    const p = db.prepare("SELECT * FROM promos WHERE code = ? AND active = 1").get(c);
    if (!p) fail(400, "That promo code isn't valid.");
    if (p.max_uses && p.uses >= p.max_uses) fail(400, "That promo code has been used up.");
    if (subtotal < p.min_order) fail(400, `That code needs an order of at least ₦${p.min_order.toLocaleString("en-NG")}.`);
    if (p.first_order_only && userId) {
      const had = db.prepare("SELECT 1 FROM orders WHERE user_id = ? AND status NOT IN ('cancelled','rejected','awaiting_payment')").get(userId);
      if (had) fail(400, "That code is for your first order only.");
    }
    return { discount: Math.min(p.max_discount, Math.round((subtotal * p.percent) / 100)), code: c };
  }
  const serviceFee = (subtotal) => Math.min(SERVICE_MAX, Math.round((subtotal * SERVICE_PERCENT) / 100));

  function quote(body, userId) {
    const rid = int(body.restaurant_id);
    const r = db.prepare("SELECT * FROM restaurants WHERE id = ? AND status = 'approved'").get(rid) || fail(404, "Restaurant not found.");
    const type = body.type === "pickup" ? "pickup" : "delivery";
    const lines = Array.isArray(body.items) ? body.items.slice(0, 60) : [];
    if (!lines.length) fail(400, "Your cart is empty.");
    const getItem = db.prepare("SELECT * FROM menu_items WHERE id = ? AND restaurant_id = ?");
    const merged = new Map();
    for (const l of lines) {
      const id = int(l?.id);
      const qty = int(l?.qty);
      if (!(qty >= 1 && qty <= 50)) fail(400, "Each item can be ordered 1 to 50 times.");
      merged.set(id, (merged.get(id) || 0) + qty);
    }
    const items = [];
    for (const [id, qty] of merged) {
      const it = getItem.get(id, r.id);
      if (!it) fail(400, "An item in your cart is no longer on the menu. Remove it and try again.");
      if (!it.available) fail(400, `${it.name} is sold out right now. Remove it to continue.`);
      items.push({ item_id: it.id, name: it.name, price: it.price, qty: Math.min(qty, 50) });
    }
    const subtotal = items.reduce((s, i) => s + i.price * i.qty, 0);
    const delivery_fee = type === "delivery" ? r.delivery_fee : 0;
    const service_fee = serviceFee(subtotal);
    const promo = promoFor(body.promo, subtotal, userId);
    const total = Math.max(0, subtotal + delivery_fee + service_fee - promo.discount);
    return { r, type, items, subtotal, delivery_fee, service_fee, discount: promo.discount, promo_code: promo.code, total };
  }

  app.post("/api/quote", (req, res) => {
    const q = quote(req.body, req.user?.id);
    res.json({
      subtotal: q.subtotal, delivery_fee: q.delivery_fee, service_fee: q.service_fee, discount: q.discount,
      promo_code: q.promo_code, total: q.total, min_order: q.r.min_order, open_now: isOpenNow(q.r),
    });
  });

  // ---------- orders ----------
  app.post("/api/orders", need("customer", "admin"), async (req, res) => {
    const q = quote(req.body, req.user.id);
    if (!isOpenNow(q.r)) fail(400, `${q.r.name} is closed now. It opens at ${q.r.open_time}.`);
    if (q.subtotal < q.r.min_order) fail(400, `${q.r.name} needs an order of at least ₦${q.r.min_order.toLocaleString("en-NG")}.`);
    const phone = cleanPhone(req.body.phone || req.user.phone);
    if (!phoneOk(phone)) fail(400, "Enter a phone number the rider can call.");
    const address = str(req.body.address, 200);
    if (q.type === "delivery" && address.length < 6) fail(400, "Enter your delivery address.");
    const method = req.body.payment_method === "card" ? "card" : "cash";
    if (method === "card" && !PAYSTACK) fail(400, "Card payment isn't switched on yet. Choose pay on delivery.");

    const order = tx(db, () => {
      const c = code("QS");
      const status = method === "card" ? "awaiting_payment" : "placed";
      const id = Number(
        db.prepare(
          `INSERT INTO orders (code, user_id, restaurant_id, type, status, subtotal, delivery_fee, service_fee, discount, total,
             promo_code, address, phone, note, payment_method, pay_ref)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(c, req.user.id, q.r.id, q.type, status, q.subtotal, q.delivery_fee, q.service_fee, q.discount, q.total,
          q.promo_code, q.type === "delivery" ? address : "", phone, str(req.body.note, 300), method,
          method === "card" ? c + "-" + randomBytes(3).toString("hex") : null).lastInsertRowid
      );
      const add = db.prepare("INSERT INTO order_items (order_id, item_id, name, price, qty) VALUES (?, ?, ?, ?, ?)");
      for (const i of q.items) add.run(id, i.item_id, i.name, i.price, i.qty);
      db.prepare("INSERT INTO order_events (order_id, status) VALUES (?, ?)").run(id, status);
      if (q.promo_code) db.prepare("UPDATE promos SET uses = uses + 1 WHERE code = ?").run(q.promo_code);
      if (q.type === "delivery" && !req.user.address) db.prepare("UPDATE users SET address = ? WHERE id = ?").run(address, req.user.id);
      if (!req.user.phone) db.prepare("UPDATE users SET phone = ? WHERE id = ?").run(phone, req.user.id);
      return db.prepare("SELECT * FROM orders WHERE id = ?").get(id);
    });

    let pay_url = null;
    if (method === "card") {
      const r = await fetchImpl("https://api.paystack.co/transaction/initialize", {
        method: "POST",
        headers: { Authorization: `Bearer ${PAYSTACK}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          email: req.user.email, amount: order.total * 100, currency: "NGN", reference: order.pay_ref,
          callback_url: `${APP_URL}/orders/${order.code}?paid=1`, metadata: { order: order.code },
        }),
      }).catch(() => null);
      const data = r && r.ok ? await r.json().catch(() => null) : null;
      if (!data?.status || !data.data?.authorization_url) {
        setStatus(order, "cancelled", "Card payment couldn't start");
        fail(502, "Card payment couldn't start. Try again or choose pay on delivery.");
      }
      pay_url = data.data.authorization_url;
    }
    res.status(201).json({ order: orderView(db.prepare("SELECT * FROM orders WHERE id = ?").get(order.id)), pay_url });
  });

  // Payment confirmed (from the webhook or the verify call): only if the amount matches.
  function markPaid(data) {
    const o = data?.reference && db.prepare("SELECT * FROM orders WHERE pay_ref = ?").get(String(data.reference));
    if (!o || o.payment_status !== "unpaid") return o;
    if (data.status !== "success" || Number(data.amount) !== o.total * 100 || (data.currency && data.currency !== "NGN")) return o;
    tx(db, () => {
      db.prepare("UPDATE orders SET payment_status = 'paid', updated_at = datetime('now') WHERE id = ?").run(o.id);
      if (o.status === "awaiting_payment") setStatus({ ...o, payment_status: "paid" }, "placed", "Paid by card");
      else if (o.status === "cancelled") db.prepare("UPDATE orders SET payment_status = 'refund_due' WHERE id = ?").run(o.id);
    });
    return db.prepare("SELECT * FROM orders WHERE id = ?").get(o.id);
  }

  app.post("/api/orders/:code/verify-payment", need(), async (req, res) => {
    const o = findOrder(req.params.code);
    if (o.user_id !== req.user.id && req.user.role !== "admin") fail(404, "Order not found.");
    if (o.payment_method === "card" && o.payment_status === "unpaid" && PAYSTACK) {
      const r = await fetchImpl(`https://api.paystack.co/transaction/verify/${encodeURIComponent(o.pay_ref)}`, {
        headers: { Authorization: `Bearer ${PAYSTACK}` },
      }).catch(() => null);
      const data = r && r.ok ? await r.json().catch(() => null) : null;
      if (data?.data) markPaid(data.data);
    }
    res.json({ order: orderView(findOrder(req.params.code)) });
  });

  app.get("/api/me/orders", need(), (req, res) => {
    const rows = db.prepare("SELECT * FROM orders WHERE user_id = ? ORDER BY id DESC LIMIT 50").all(req.user.id);
    res.json({ orders: rows.map(orderView) });
  });

  const canSee = (user, o) => {
    if (user.role === "admin" || o.user_id === user.id || (o.rider_id && o.rider_id === user.id)) return true;
    if (user.role === "vendor") return !!db.prepare("SELECT 1 FROM restaurants WHERE id = ? AND owner_id = ?").get(o.restaurant_id, user.id);
    if (user.role === "rider" && user.status === "active") return o.type === "delivery" && !o.rider_id && ["accepted", "preparing", "ready"].includes(o.status);
    return false;
  };

  app.get("/api/orders/:code", need(), (req, res) => {
    const o = findOrder(req.params.code);
    if (!canSee(req.user, o)) fail(404, "Order not found.");
    res.json({ order: orderView(o) });
  });

  app.post("/api/orders/:code/cancel", need(), (req, res) => {
    const o = findOrder(req.params.code);
    if (o.user_id !== req.user.id && req.user.role !== "admin") fail(404, "Order not found.");
    const allowed = req.user.role === "admin" ? !DONE.has(o.status) : ["placed", "awaiting_payment"].includes(o.status);
    if (!allowed) fail(400, "The restaurant has started on this order, so it can't be cancelled here. Call the restaurant.");
    setStatus(o, "cancelled", req.user.role === "admin" ? "Cancelled by support" : "Cancelled by customer");
    res.json({ order: orderView(findOrder(o.code)) });
  });

  app.post("/api/orders/:code/review", need(), (req, res) => {
    const o = findOrder(req.params.code);
    if (o.user_id !== req.user.id) fail(404, "Order not found.");
    if (!["delivered", "collected"].includes(o.status)) fail(400, "You can rate an order once you have it.");
    const stars = int(req.body.stars);
    if (!(stars >= 1 && stars <= 5)) fail(400, "Choose 1 to 5 stars.");
    if (db.prepare("SELECT 1 FROM reviews WHERE order_id = ?").get(o.id)) fail(409, "You've already rated this order.");
    db.prepare("INSERT INTO reviews (order_id, user_id, restaurant_id, stars, comment) VALUES (?, ?, ?, ?, ?)")
      .run(o.id, req.user.id, o.restaurant_id, stars, str(req.body.comment, 400));
    res.status(201).json({ order: orderView(o) });
  });

  // ---------- bookings ----------
  app.get("/api/restaurants/:slug/slots", (req, res) => {
    const r = db.prepare("SELECT * FROM restaurants WHERE slug = ? AND status = 'approved'").get(req.params.slug) || fail(404, "Restaurant not found.");
    const date = str(req.query.date, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) fail(400, "Choose a date.");
    res.json({ slots: slotsFor(r, date) });
  });

  function slotsFor(r, date) {
    const now = lagosNow();
    const taken = db.prepare(
      "SELECT time, COUNT(*) n FROM bookings WHERE restaurant_id = ? AND date = ? AND kind = 'table' AND status IN ('pending','confirmed') GROUP BY time"
    ).all(r.id, date);
    const used = Object.fromEntries(taken.map((t) => [t.time, t.n]));
    const out = [];
    for (let m = 0; m < 24 * 60; m += 30) {
      const t = `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
      if (!within(t, r.open_time, r.close_time)) continue;
      // last table 1 hour before closing
      const lastM = (Number(r.close_time.slice(0, 2)) * 60 + Number(r.close_time.slice(3)) - 60 + 1440) % 1440;
      if (r.open_time <= r.close_time && m > lastM) continue;
      if (date === now.date && t <= now.time) continue;
      out.push({ time: t, left: Math.max(0, r.tables - (used[t] || 0)) });
    }
    return out;
  }

  app.post("/api/bookings", need("customer", "admin"), (req, res) => {
    const r = db.prepare("SELECT * FROM restaurants WHERE id = ? AND status = 'approved'").get(int(req.body.restaurant_id)) || fail(404, "Restaurant not found.");
    if (!r.accepts_bookings) fail(400, `${r.name} isn't taking bookings right now.`);
    const kind = req.body.kind === "event" ? "event" : "table";
    const date = str(req.body.date, 10);
    const time = str(req.body.time, 5);
    const guests = int(req.body.guests);
    const name = str(req.body.name, 80) || req.user.name;
    const phone = cleanPhone(req.body.phone || req.user.phone);
    const today = lagosNow().date;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) fail(400, "Choose a date.");
    if (!timeOk(time)) fail(400, "Choose a time.");
    if (!phoneOk(phone)) fail(400, "Enter a phone number the restaurant can call.");
    if (kind === "table") {
      if (!(guests >= 1 && guests <= 20)) fail(400, "Tables are for 1 to 20 people. For more, book an event.");
      if (date < today || date > addDays(today, 60)) fail(400, "Choose a date from today up to 60 days ahead.");
      const slot = slotsFor(r, date).find((s) => s.time === time);
      if (!slot) fail(400, "That time isn't available. Pick one of the listed times.");
      if (slot.left < 1) fail(409, "That time is fully booked. Pick another time.");
    } else {
      if (!(guests >= 20 && guests <= 1000)) fail(400, "Events and catering are for 20 to 1,000 guests.");
      if (date < addDays(today, 3) || date > addDays(today, 365)) fail(400, "Book events at least 3 days ahead.");
    }
    const c = code("BK");
    db.prepare("INSERT INTO bookings (code, user_id, restaurant_id, kind, date, time, guests, name, phone, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .run(c, req.user.id, r.id, kind, date, time, guests, name, phone, str(req.body.note, 400));
    res.status(201).json({ booking: bookingView(db.prepare("SELECT * FROM bookings WHERE code = ?").get(c)) });
  });

  app.get("/api/me/bookings", need(), (req, res) => {
    const rows = db.prepare("SELECT * FROM bookings WHERE user_id = ? ORDER BY date DESC, time DESC LIMIT 50").all(req.user.id);
    res.json({ bookings: rows.map(bookingView) });
  });

  app.post("/api/bookings/:code/cancel", need(), (req, res) => {
    const b = db.prepare("SELECT * FROM bookings WHERE code = ?").get(req.params.code);
    if (!b || (b.user_id !== req.user.id && req.user.role !== "admin")) fail(404, "Booking not found.");
    if (!["pending", "confirmed"].includes(b.status)) fail(400, "This booking can't be cancelled.");
    db.prepare("UPDATE bookings SET status = 'cancelled' WHERE id = ?").run(b.id);
    res.json({ booking: bookingView({ ...b, status: "cancelled" }) });
  });

  // ---------- restaurant (vendor) dashboard ----------
  const myRestaurant = (req) =>
    db.prepare("SELECT * FROM restaurants WHERE owner_id = ? ORDER BY id LIMIT 1").get(req.user.id) || fail(404, "No restaurant on this account.");

  app.get("/api/vendor/overview", need("vendor"), (req, res) => {
    const r = myRestaurant(req);
    const today = lagosNow().date;
    const sales = db.prepare(
      `SELECT COUNT(*) n, COALESCE(SUM(subtotal),0) total FROM orders WHERE restaurant_id = ?
       AND status IN ('delivered','collected') AND date(created_at, '+1 hour') = ?`
    ).get(r.id, today);
    const active = db.prepare("SELECT COUNT(*) n FROM orders WHERE restaurant_id = ? AND status IN ('placed','accepted','preparing','ready','picked_up')").get(r.id);
    const pending = db.prepare("SELECT COUNT(*) n FROM bookings WHERE restaurant_id = ? AND status = 'pending'").get(r.id);
    res.json({ restaurant: { ...restaurantRow(r), phone: r.phone, is_open: !!r.is_open, tables: r.tables },
      today: { orders: sales.n, sales: sales.total }, active_orders: active.n, pending_bookings: pending.n });
  });

  app.patch("/api/vendor/restaurant", need("vendor"), (req, res) => {
    const r = myRestaurant(req);
    const b = req.body;
    const next = {
      name: b.name !== undefined ? str(b.name, 80) : r.name,
      tagline: b.tagline !== undefined ? str(b.tagline, 120) : r.tagline,
      category: b.category !== undefined ? str(b.category, 40) : r.category,
      emoji: b.emoji !== undefined ? str(b.emoji, 8) || "🍽️" : r.emoji,
      area: b.area !== undefined ? str(b.area, 60) : r.area,
      address: b.address !== undefined ? str(b.address, 160) : r.address,
      phone: b.phone !== undefined ? cleanPhone(b.phone) : r.phone,
      open_time: b.open_time !== undefined ? str(b.open_time, 5) : r.open_time,
      close_time: b.close_time !== undefined ? str(b.close_time, 5) : r.close_time,
      is_open: b.is_open !== undefined ? (b.is_open ? 1 : 0) : r.is_open,
      accepts_bookings: b.accepts_bookings !== undefined ? (b.accepts_bookings ? 1 : 0) : r.accepts_bookings,
      delivery_fee: b.delivery_fee !== undefined ? int(b.delivery_fee) : r.delivery_fee,
      min_order: b.min_order !== undefined ? int(b.min_order) : r.min_order,
      eta_min: b.eta_min !== undefined ? int(b.eta_min) : r.eta_min,
      eta_max: b.eta_max !== undefined ? int(b.eta_max) : r.eta_max,
      tables: b.tables !== undefined ? int(b.tables) : r.tables,
    };
    if (next.name.length < 2) fail(400, "Enter the restaurant's name.");
    if (!timeOk(next.open_time) || !timeOk(next.close_time)) fail(400, "Enter opening and closing times like 08:00.");
    for (const k of ["delivery_fee", "min_order"]) if (!(next[k] >= 0 && next[k] <= 100000)) fail(400, "Fees must be between ₦0 and ₦100,000.");
    if (!(next.eta_min >= 5 && next.eta_max >= next.eta_min && next.eta_max <= 180)) fail(400, "Delivery time must be 5 to 180 minutes.");
    if (!(next.tables >= 0 && next.tables <= 200)) fail(400, "Tables must be 0 to 200.");
    if (next.phone && !phoneOk(next.phone)) fail(400, "Enter a phone number like 0803 000 0000.");
    db.prepare(
      `UPDATE restaurants SET name=?, tagline=?, category=?, emoji=?, area=?, address=?, phone=?, open_time=?, close_time=?,
       is_open=?, accepts_bookings=?, delivery_fee=?, min_order=?, eta_min=?, eta_max=?, tables=? WHERE id=?`
    ).run(next.name, next.tagline, next.category, next.emoji, next.area, next.address, next.phone, next.open_time, next.close_time,
      next.is_open, next.accepts_bookings, next.delivery_fee, next.min_order, next.eta_min, next.eta_max, next.tables, r.id);
    res.json({ ok: true });
  });

  app.get("/api/vendor/menu", need("vendor"), (req, res) => {
    const r = myRestaurant(req);
    res.json({ menu: db.prepare("SELECT * FROM menu_items WHERE restaurant_id = ? ORDER BY sort, id").all(r.id) });
  });

  const menuFields = (b, old = {}) => {
    const it = {
      section: b.section !== undefined ? str(b.section, 40) || "Menu" : old.section || "Menu",
      name: b.name !== undefined ? str(b.name, 80) : old.name,
      description: b.description !== undefined ? str(b.description, 240) : old.description || "",
      price: b.price !== undefined ? int(b.price) : old.price,
      emoji: b.emoji !== undefined ? str(b.emoji, 8) || "🍽️" : old.emoji || "🍽️",
      available: b.available !== undefined ? (b.available ? 1 : 0) : old.available ?? 1,
      popular: b.popular !== undefined ? (b.popular ? 1 : 0) : old.popular ?? 0,
    };
    if (!it.name || it.name.length < 2) fail(400, "Enter the item's name.");
    if (!(it.price >= 50 && it.price <= 1000000)) fail(400, "Enter a price from ₦50.");
    return it;
  };

  app.post("/api/vendor/menu", need("vendor"), (req, res) => {
    const r = myRestaurant(req);
    const it = menuFields(req.body);
    const id = db.prepare(
      "INSERT INTO menu_items (restaurant_id, section, name, description, price, emoji, available, popular, sort) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
    ).run(r.id, it.section, it.name, it.description, it.price, it.emoji, it.available, it.popular, Date.now() % 1e9).lastInsertRowid;
    res.status(201).json({ item: db.prepare("SELECT * FROM menu_items WHERE id = ?").get(id) });
  });

  app.patch("/api/vendor/menu/:id", need("vendor"), (req, res) => {
    const r = myRestaurant(req);
    const old = db.prepare("SELECT * FROM menu_items WHERE id = ? AND restaurant_id = ?").get(int(req.params.id), r.id) || fail(404, "Item not found.");
    const it = menuFields(req.body, old);
    db.prepare("UPDATE menu_items SET section=?, name=?, description=?, price=?, emoji=?, available=?, popular=? WHERE id=?")
      .run(it.section, it.name, it.description, it.price, it.emoji, it.available, it.popular, old.id);
    res.json({ item: db.prepare("SELECT * FROM menu_items WHERE id = ?").get(old.id) });
  });

  app.delete("/api/vendor/menu/:id", need("vendor"), (req, res) => {
    const r = myRestaurant(req);
    const out = db.prepare("DELETE FROM menu_items WHERE id = ? AND restaurant_id = ?").run(int(req.params.id), r.id);
    if (!out.changes) fail(404, "Item not found.");
    res.json({ ok: true });
  });

  app.get("/api/vendor/orders", need("vendor"), (req, res) => {
    const r = myRestaurant(req);
    const active = req.query.view !== "past";
    const rows = db.prepare(
      `SELECT * FROM orders WHERE restaurant_id = ? AND status ${active ? "IN" : "NOT IN"} ('placed','accepted','preparing','ready','picked_up')
       AND status != 'awaiting_payment' ORDER BY id DESC LIMIT 100`
    ).all(r.id);
    res.json({ orders: rows.map(orderView) });
  });

  const VENDOR_MOVES = { placed: ["accepted", "rejected"], accepted: ["preparing"], preparing: ["ready"], ready: ["collected"] };
  app.post("/api/vendor/orders/:code/status", need("vendor"), (req, res) => {
    const r = myRestaurant(req);
    const o = findOrder(req.params.code);
    if (o.restaurant_id !== r.id) fail(404, "Order not found.");
    const to = String(req.body.status || "");
    if (!(VENDOR_MOVES[o.status] || []).includes(to) || (to === "collected" && o.type !== "pickup"))
      fail(400, "That step isn't possible for this order now.");
    setStatus(o, to, to === "rejected" ? str(req.body.note, 200) || "The restaurant couldn't take this order" : "");
    res.json({ order: orderView(findOrder(o.code)) });
  });

  app.get("/api/vendor/bookings", need("vendor"), (req, res) => {
    const r = myRestaurant(req);
    const rows = db.prepare("SELECT * FROM bookings WHERE restaurant_id = ? ORDER BY (status = 'pending') DESC, date, time LIMIT 200").all(r.id);
    res.json({ bookings: rows.map(bookingView) });
  });

  const BOOKING_MOVES = { pending: ["confirmed", "declined"], confirmed: ["completed", "cancelled"] };
  app.post("/api/vendor/bookings/:code/status", need("vendor"), (req, res) => {
    const r = myRestaurant(req);
    const b = db.prepare("SELECT * FROM bookings WHERE code = ? AND restaurant_id = ?").get(req.params.code, r.id) || fail(404, "Booking not found.");
    const to = String(req.body.status || "");
    if (!(BOOKING_MOVES[b.status] || []).includes(to)) fail(400, "That step isn't possible for this booking now.");
    db.prepare("UPDATE bookings SET status = ? WHERE id = ?").run(to, b.id);
    res.json({ booking: bookingView({ ...b, status: to }) });
  });

  // ---------- rider dashboard ----------
  const activeRider = (req) => {
    if (req.user.status !== "active") fail(403, "Your rider account is waiting for approval.");
  };
  app.get("/api/rider/jobs", need("rider"), (req, res) => {
    activeRider(req);
    const open = db.prepare(
      "SELECT * FROM orders WHERE type = 'delivery' AND rider_id IS NULL AND status IN ('accepted','preparing','ready') ORDER BY id LIMIT 30"
    ).all();
    const mine = db.prepare("SELECT * FROM orders WHERE rider_id = ? AND status IN ('accepted','preparing','ready','picked_up') ORDER BY id").all(req.user.id);
    const done = db.prepare(
      "SELECT COUNT(*) n, COALESCE(SUM(delivery_fee),0) fees FROM orders WHERE rider_id = ? AND status = 'delivered'"
    ).get(req.user.id);
    res.json({ open: open.map(orderView), mine: mine.map(orderView), delivered: done.n, earned: done.fees });
  });

  app.post("/api/rider/jobs/:code/claim", need("rider"), (req, res) => {
    activeRider(req);
    const o = findOrder(req.params.code);
    const busy = db.prepare("SELECT COUNT(*) n FROM orders WHERE rider_id = ? AND status IN ('accepted','preparing','ready','picked_up')").get(req.user.id);
    if (busy.n >= 3) fail(400, "Finish a delivery before taking another (3 at a time).");
    const out = db.prepare(
      "UPDATE orders SET rider_id = ?, updated_at = datetime('now') WHERE id = ? AND rider_id IS NULL AND type = 'delivery' AND status IN ('accepted','preparing','ready')"
    ).run(req.user.id, o.id);
    if (!out.changes) fail(409, "Another rider took this delivery.");
    db.prepare("INSERT INTO order_events (order_id, status, note) VALUES (?, ?, ?)").run(o.id, o.status, `Rider ${req.user.name} assigned`);
    res.json({ order: orderView(findOrder(o.code)) });
  });

  const RIDER_MOVES = { ready: "picked_up", picked_up: "delivered" };
  app.post("/api/rider/jobs/:code/status", need("rider"), (req, res) => {
    activeRider(req);
    const o = findOrder(req.params.code);
    if (o.rider_id !== req.user.id) fail(404, "Order not found.");
    const to = String(req.body.status || "");
    if (RIDER_MOVES[o.status] !== to) fail(400, o.status === "picked_up" ? "That step isn't possible now." : "Wait until the restaurant marks the food ready.");
    setStatus(o, to);
    if (to === "delivered" && o.payment_method === "cash")
      db.prepare("UPDATE orders SET payment_status = 'paid' WHERE id = ?").run(o.id);
    res.json({ order: orderView(findOrder(o.code)) });
  });

  // ---------- admin ----------
  app.get("/api/admin/overview", need("admin"), (_req, res) => {
    const today = lagosNow().date;
    const one = (sql, ...a) => db.prepare(sql).get(...a);
    res.json({
      users: one("SELECT COUNT(*) n FROM users WHERE role = 'customer'").n,
      restaurants: one("SELECT COUNT(*) n FROM restaurants WHERE status = 'approved'").n,
      pending_restaurants: one("SELECT COUNT(*) n FROM restaurants WHERE status = 'pending'").n,
      pending_riders: one("SELECT COUNT(*) n FROM users WHERE role = 'rider' AND status = 'pending'").n,
      orders_today: one("SELECT COUNT(*) n FROM orders WHERE date(created_at, '+1 hour') = ? AND status != 'awaiting_payment'", today).n,
      gmv_today: one("SELECT COALESCE(SUM(total),0) n FROM orders WHERE date(created_at, '+1 hour') = ? AND status IN ('delivered','collected')", today).n,
      gmv_total: one("SELECT COALESCE(SUM(total),0) n FROM orders WHERE status IN ('delivered','collected')").n,
      service_fees: one("SELECT COALESCE(SUM(service_fee),0) n FROM orders WHERE status IN ('delivered','collected')").n,
      refunds_due: one("SELECT COUNT(*) n FROM orders WHERE payment_status = 'refund_due'").n,
      bookings_upcoming: one("SELECT COUNT(*) n FROM bookings WHERE date >= ? AND status IN ('pending','confirmed')", today).n,
      by_status: db.prepare("SELECT status, COUNT(*) n FROM orders GROUP BY status").all(),
    });
  });

  app.get("/api/admin/restaurants", need("admin"), (_req, res) => {
    const rows = db.prepare(
      "SELECT r.*, u.name owner_name, u.email owner_email FROM restaurants r LEFT JOIN users u ON u.id = r.owner_id ORDER BY (r.status = 'pending') DESC, r.id"
    ).all();
    res.json({ restaurants: rows.map((r) => ({ ...restaurantRow(r), owner_name: r.owner_name, owner_email: r.owner_email })) });
  });

  app.patch("/api/admin/restaurants/:id", need("admin"), (req, res) => {
    const status = String(req.body.status || "");
    if (!["approved", "suspended", "pending"].includes(status)) fail(400, "Unknown status.");
    const out = db.prepare("UPDATE restaurants SET status = ? WHERE id = ?").run(status, int(req.params.id));
    if (!out.changes) fail(404, "Restaurant not found.");
    res.json({ ok: true });
  });

  app.get("/api/admin/users", need("admin"), (req, res) => {
    const role = ["customer", "vendor", "rider", "admin"].includes(req.query.role) ? req.query.role : null;
    const rows = db.prepare(
      `SELECT id, name, email, phone, role, status, created_at FROM users ${role ? "WHERE role = ?" : ""} ORDER BY (status = 'pending') DESC, id DESC LIMIT 300`
    ).all(...(role ? [role] : []));
    res.json({ users: rows });
  });

  app.patch("/api/admin/users/:id", need("admin"), (req, res) => {
    const status = String(req.body.status || "");
    if (!["active", "suspended"].includes(status)) fail(400, "Unknown status.");
    const id = int(req.params.id);
    if (id === req.user.id) fail(400, "You can't change your own account here.");
    const out = db.prepare("UPDATE users SET status = ? WHERE id = ? AND role != 'admin'").run(status, id);
    if (!out.changes) fail(404, "User not found.");
    if (status === "suspended") db.prepare("DELETE FROM sessions WHERE user_id = ?").run(id);
    res.json({ ok: true });
  });

  app.get("/api/admin/orders", need("admin"), (_req, res) => {
    const rows = db.prepare("SELECT * FROM orders WHERE status != 'awaiting_payment' ORDER BY id DESC LIMIT 100").all();
    res.json({ orders: rows.map(orderView) });
  });

  app.post("/api/admin/orders/:code/refunded", need("admin"), (req, res) => {
    const o = findOrder(req.params.code);
    if (o.payment_status !== "refund_due") fail(400, "This order has no refund waiting.");
    db.prepare("UPDATE orders SET payment_status = 'refunded' WHERE id = ?").run(o.id);
    res.json({ ok: true });
  });

  app.get("/api/admin/promos", need("admin"), (_req, res) => res.json({ promos: db.prepare("SELECT * FROM promos ORDER BY code").all() }));

  app.post("/api/admin/promos", need("admin"), (req, res) => {
    const c = str(req.body.code, 30).toUpperCase().replace(/[^A-Z0-9]/g, "");
    const percent = int(req.body.percent);
    if (c.length < 3) fail(400, "Use a code of at least 3 letters or numbers.");
    if (!(percent >= 1 && percent <= 90)) fail(400, "Discount must be 1% to 90%.");
    db.prepare(
      `INSERT INTO promos (code, percent, max_discount, min_order, first_order_only, max_uses, active) VALUES (?, ?, ?, ?, ?, ?, 1)
       ON CONFLICT(code) DO UPDATE SET percent=excluded.percent, max_discount=excluded.max_discount, min_order=excluded.min_order,
       first_order_only=excluded.first_order_only, max_uses=excluded.max_uses, active=1`
    ).run(c, percent, Math.max(0, int(req.body.max_discount) || 1000), Math.max(0, int(req.body.min_order) || 0),
      req.body.first_order_only ? 1 : 0, Math.max(0, int(req.body.max_uses) || 0));
    res.status(201).json({ promo: db.prepare("SELECT * FROM promos WHERE code = ?").get(c) });
  });

  app.patch("/api/admin/promos/:code", need("admin"), (req, res) => {
    const out = db.prepare("UPDATE promos SET active = ? WHERE code = ?").run(req.body.active ? 1 : 0, String(req.params.code));
    if (!out.changes) fail(404, "Promo not found.");
    res.json({ ok: true });
  });

  app.use("/api", (_req, _res) => fail(404, "Not found."));

  // ---------- the website (built React app) ----------
  const dir = webDir || resolve(process.cwd(), "../web/dist");
  if (existsSync(dir)) {
    app.use(express.static(dir, { index: false, maxAge: "1h", setHeaders: (res, p) => {
      if (p.includes(`${"assets"}`)) res.set("Cache-Control", "public, max-age=31536000, immutable");
    } }));
    app.get(/.*/, (_req, res) => {
      res.set("Content-Security-Policy",
        "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'");
      res.sendFile(resolve(dir, "index.html"));
    });
  }

  // errors → {error}
  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
    if (err?.type === "entity.parse.failed") return res.status(400).json({ error: "Bad request." });
    console.error(err);
    res.status(500).json({ error: "Something went wrong on our side. Try again." });
  });

  return app;
}
