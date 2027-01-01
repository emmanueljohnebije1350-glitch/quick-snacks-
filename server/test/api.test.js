// End-to-end API tests on an in-memory database. Paystack is faked (no real calls).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { openDb } from "../src/db.js";
import { seed, DEMO_PASSWORD } from "../src/seed.js";
import { createApp, lagosNow } from "../src/app.js";

const SECRET = "sk_test_fake";
let server, base, db;
const paystackCalls = [];
const fakeFetch = async (url, opts = {}) => {
  paystackCalls.push({ url, body: opts.body && JSON.parse(opts.body) });
  if (url.endsWith("/transaction/initialize")) {
    const b = JSON.parse(opts.body);
    return new Response(JSON.stringify({ status: true, data: { authorization_url: "https://checkout.paystack.test/x", reference: b.reference } }));
  }
  const ref = decodeURIComponent(url.split("/").pop());
  const o = db.prepare("SELECT total FROM orders WHERE pay_ref = ?").get(ref);
  return new Response(JSON.stringify({ status: true, data: { reference: ref, status: "success", amount: o.total * 100, currency: "NGN" } }));
};

before(async () => {
  db = openDb(":memory:");
  seed(db, { SEED_DEMO: "1" });
  db.exec("UPDATE restaurants SET open_time = '00:00', close_time = '00:00'"); // always open for tests
  const app = createApp({ db, env: { PAYSTACK_SECRET_KEY: SECRET, TRUST_PROXY: "0" }, fetchImpl: fakeFetch, webDir: "none" });
  await new Promise((r) => (server = app.listen(0, "127.0.0.1", r)));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

const call = async (method, path, body, token) => {
  const r = await fetch(base + path, {
    method,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, body: await r.json().catch(() => null) };
};
const login = async (email) => (await call("POST", "/api/auth/login", { email, password: DEMO_PASSWORD })).body.token;

test("browse restaurants, search by dish, open a menu", async () => {
  const all = await call("GET", "/api/restaurants");
  assert.equal(all.body.restaurants.length, 8);
  assert.ok(all.body.restaurants[0].rating >= 4);
  const s = await call("GET", "/api/restaurants?q=suya");
  assert.deepEqual(s.body.restaurants.map((r) => r.slug), ["ember-suya-house"]);
  const m = await call("GET", "/api/restaurants/mama-put-corner");
  assert.ok(m.body.menu.length >= 5);
});

test("sign up checks input and refuses a second account with the same email", async () => {
  assert.equal((await call("POST", "/api/auth/signup", { name: "A", email: "x", phone: "1", password: "1" })).status, 400);
  const ok = await call("POST", "/api/auth/signup", { name: "Bola", email: "bola@example.com", phone: "0803 111 2222", password: "longpassword" });
  assert.equal(ok.status, 201);
  assert.equal(ok.body.user.role, "customer");
  assert.equal((await call("POST", "/api/auth/signup", { name: "Bola", email: "BOLA@example.com", phone: "08031112222", password: "longpassword" })).status, 409);
  assert.equal((await call("POST", "/api/auth/login", { email: "bola@example.com", password: "wrong-one" })).status, 401);
});

test("cash delivery order: prices from the server, promo, full restaurant → rider → delivered flow, review", async () => {
  const token = (await call("POST", "/api/auth/signup", { name: "Chi", email: "chi@example.com", phone: "08032223333", password: "longpassword" })).body.token;
  const { body: menu } = await call("GET", "/api/restaurants/quick-snacks-kitchen");
  const burger = menu.menu.find((i) => i.name === "Classic beef burger");
  const order = await call("POST", "/api/orders", {
    restaurant_id: menu.restaurant.id, items: [{ id: burger.id, qty: 2, price: 1 }], type: "delivery",
    address: "5 Akoka Road, Yaba", phone: "08032223333", payment_method: "cash", promo: "welcome10",
  }, token);
  assert.equal(order.status, 201, JSON.stringify(order.body));
  const o = order.body.order;
  assert.equal(o.subtotal, 9000); // price sent by the app (1) is ignored
  assert.equal(o.delivery_fee, 700);
  assert.equal(o.service_fee, 270);
  assert.equal(o.discount, 900);
  assert.equal(o.total, 9000 + 700 + 270 - 900);
  assert.equal(o.status, "placed");

  // second order can't use the first-order code
  const again = await call("POST", "/api/quote", { restaurant_id: menu.restaurant.id, items: [{ id: burger.id, qty: 1 }], promo: "WELCOME10" }, token);
  assert.equal(again.status, 400);

  const vendor = await login("restaurant@demo.quicksnacks.ng");
  const rider = await login("rider@demo.quicksnacks.ng");
  const other = await login("customer@demo.quicksnacks.ng");
  assert.equal((await call("GET", `/api/orders/${o.code}`, null, other)).status, 404, "another customer can't see it");
  assert.equal((await call("POST", `/api/vendor/orders/${o.code}/status`, { status: "ready" }, vendor)).status, 400, "can't skip steps");
  for (const s of ["accepted", "preparing"]) assert.equal((await call("POST", `/api/vendor/orders/${o.code}/status`, { status: s }, vendor)).status, 200);
  assert.equal((await call("POST", `/api/orders/${o.code}/cancel`, null, token)).status, 400, "too late to cancel");

  const jobs = await call("GET", "/api/rider/jobs", null, rider);
  assert.ok(jobs.body.open.some((j) => j.code === o.code));
  assert.equal((await call("POST", `/api/rider/jobs/${o.code}/claim`, null, rider)).status, 200);
  assert.equal((await call("POST", `/api/rider/jobs/${o.code}/status`, { status: "picked_up" }, rider)).status, 400, "not ready yet");
  await call("POST", `/api/vendor/orders/${o.code}/status`, { status: "ready" }, vendor);
  assert.equal((await call("POST", `/api/rider/jobs/${o.code}/status`, { status: "picked_up" }, rider)).status, 200);
  const done = await call("POST", `/api/rider/jobs/${o.code}/status`, { status: "delivered" }, rider);
  assert.equal(done.body.order.status, "delivered");
  assert.equal(done.body.order.payment_status, "paid");
  assert.deepEqual(done.body.order.events.map((e) => e.status), ["placed", "accepted", "preparing", "preparing", "ready", "picked_up", "delivered"]);

  assert.equal((await call("POST", `/api/orders/${o.code}/review`, { stars: 5, comment: "Hot!" }, token)).status, 201);
  assert.equal((await call("POST", `/api/orders/${o.code}/review`, { stars: 5 }, token)).status, 409);
});

test("card order waits for payment; webhook with a bad signature is refused; good one places it", async () => {
  const token = await login("customer@demo.quicksnacks.ng");
  const { body: menu } = await call("GET", "/api/restaurants/shawarma-street");
  const it = menu.menu[0];
  const r = await call("POST", "/api/orders", {
    restaurant_id: menu.restaurant.id, items: [{ id: it.id, qty: 1 }], type: "pickup", phone: "08030000001", payment_method: "card",
  }, token);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.pay_url, "https://checkout.paystack.test/x");
  assert.equal(r.body.order.status, "awaiting_payment");
  const init = paystackCalls.find((c) => c.url.endsWith("/initialize"));
  assert.equal(init.body.amount, r.body.order.total * 100);

  const vendor = await login("restaurant@demo.quicksnacks.ng");
  // shawarma street isn't the demo vendor's shop
  assert.equal((await call("POST", `/api/vendor/orders/${r.body.order.code}/status`, { status: "accepted" }, vendor)).status, 404);

  const ref = db.prepare("SELECT pay_ref FROM orders WHERE code = ?").get(r.body.order.code).pay_ref;
  const payload = JSON.stringify({ event: "charge.success", data: { reference: ref, status: "success", amount: r.body.order.total * 100, currency: "NGN" } });
  const bad = await fetch(base + "/api/payments/paystack-webhook", { method: "POST", headers: { "x-paystack-signature": "0".repeat(128) }, body: payload });
  assert.equal(bad.status, 401);
  const sig = createHmac("sha512", SECRET).update(payload).digest("hex");
  const good = await fetch(base + "/api/payments/paystack-webhook", { method: "POST", headers: { "x-paystack-signature": sig }, body: payload });
  assert.equal(good.status, 200);
  const after = await call("GET", `/api/orders/${r.body.order.code}`, null, token);
  assert.equal(after.body.order.status, "placed");
  assert.equal(after.body.order.payment_status, "paid");
  // cancelling a paid order marks a refund as due
  const c = await call("POST", `/api/orders/${r.body.order.code}/cancel`, null, token);
  assert.equal(c.body.order.payment_status, "refund_due");
});

test("card order paid via the verify call (customer returns from Paystack)", async () => {
  const token = await login("customer@demo.quicksnacks.ng");
  const { body: menu } = await call("GET", "/api/restaurants/puff-and-pie-bakery");
  const r = await call("POST", "/api/orders", {
    restaurant_id: menu.restaurant.id, items: [{ id: menu.menu[0].id, qty: 2 }], type: "pickup", phone: "08030000001", payment_method: "card",
  }, token);
  const v = await call("POST", `/api/orders/${r.body.order.code}/verify-payment`, null, token);
  assert.equal(v.body.order.status, "placed");
  assert.equal(v.body.order.payment_status, "paid");
});

test("orders below the minimum or with unknown items are refused", async () => {
  const token = await login("customer@demo.quicksnacks.ng");
  const { body: menu } = await call("GET", "/api/restaurants/ember-suya-house");
  const low = await call("POST", "/api/orders", { restaurant_id: menu.restaurant.id, items: [{ id: menu.menu[0].id, qty: 0 }], type: "pickup", phone: "08030000001" }, token);
  assert.equal(low.status, 400);
  const foreign = await call("POST", "/api/orders", { restaurant_id: menu.restaurant.id, items: [{ id: 1, qty: 1 }], type: "pickup", phone: "08030000001" }, token);
  assert.equal(foreign.status, 400);
  const addr = await call("POST", "/api/orders", { restaurant_id: menu.restaurant.id, items: [{ id: menu.menu[0].id, qty: 1 }], type: "delivery", phone: "08030000001", address: "" }, token);
  assert.match(addr.body.error, /address/);
});

test("table bookings fill up by slot; events need 3 days' notice; restaurant confirms", async () => {
  db.exec("UPDATE restaurants SET tables = 1 WHERE slug = 'mama-put-corner'");
  const rid = db.prepare("SELECT id FROM restaurants WHERE slug = 'mama-put-corner'").get().id;
  const a = await login("customer@demo.quicksnacks.ng");
  const d = new Date(Date.now() + 2 * 864e5).toISOString().slice(0, 10);
  const slots = await call("GET", `/api/restaurants/mama-put-corner/slots?date=${d}`);
  const t = slots.body.slots[3].time;
  const b1 = await call("POST", "/api/bookings", { restaurant_id: rid, kind: "table", date: d, time: t, guests: 4, phone: "08030000001" }, a);
  assert.equal(b1.status, 201, JSON.stringify(b1.body));
  const b2 = await call("POST", "/api/bookings", { restaurant_id: rid, kind: "table", date: d, time: t, guests: 2, phone: "08030000001" }, a);
  assert.equal(b2.status, 409);
  const off = await call("POST", "/api/bookings", { restaurant_id: rid, kind: "table", date: d, time: "03:15", guests: 2, phone: "08030000001" }, a);
  assert.equal(off.status, 400);
  const soon = await call("POST", "/api/bookings", { restaurant_id: rid, kind: "event", date: lagosNow().date, time: "14:00", guests: 50, phone: "08030000001" }, a);
  assert.equal(soon.status, 400);

  // Quick Snacks Kitchen belongs to the demo vendor
  const qsk = db.prepare("SELECT id FROM restaurants WHERE slug = 'quick-snacks-kitchen'").get().id;
  const later = new Date(Date.now() + 10 * 864e5).toISOString().slice(0, 10);
  const ev = await call("POST", "/api/bookings", { restaurant_id: qsk, kind: "event", date: later, time: "14:00", guests: 80, phone: "08030000001", note: "Birthday" }, a);
  assert.equal(ev.status, 201);
  const vendor = await login("restaurant@demo.quicksnacks.ng");
  const list = await call("GET", "/api/vendor/bookings", null, vendor);
  assert.ok(list.body.bookings.some((b) => b.code === ev.body.booking.code));
  const conf = await call("POST", `/api/vendor/bookings/${ev.body.booking.code}/status`, { status: "confirmed" }, vendor);
  assert.equal(conf.body.booking.status, "confirmed");
  const mine = await call("GET", "/api/me/bookings", null, a);
  assert.equal(mine.body.bookings.find((b) => b.code === ev.body.booking.code).status, "confirmed");
});

test("new restaurant waits for admin approval; rider waits too; roles are enforced", async () => {
  const v = await call("POST", "/api/auth/signup", {
    name: "Efe", email: "efe@example.com", phone: "08035556666", password: "longpassword", role: "vendor", restaurant_name: "Efe's Kitchen", category: "Rice & stews",
  });
  assert.equal(v.status, 201);
  assert.equal((await call("GET", "/api/restaurants/efe-s-kitchen")).status, 404, "hidden until approved");
  const vt = v.body.token;
  assert.equal((await call("POST", "/api/vendor/menu", { name: "Jollof", price: 3000 }, vt)).status, 201);
  assert.equal((await call("GET", "/api/admin/overview", null, vt)).status, 403);

  const admin = await login("admin@demo.quicksnacks.ng");
  const ov = await call("GET", "/api/admin/overview", null, admin);
  assert.equal(ov.body.pending_restaurants, 1);
  const rest = (await call("GET", "/api/admin/restaurants", null, admin)).body.restaurants.find((r) => r.slug === "efe-s-kitchen");
  await call("PATCH", `/api/admin/restaurants/${rest.id}`, { status: "approved" }, admin);
  assert.equal((await call("GET", "/api/restaurants/efe-s-kitchen")).status, 200);

  const rd = await call("POST", "/api/auth/signup", { name: "Sani", email: "sani@example.com", phone: "08037778888", password: "longpassword", role: "rider" });
  assert.equal((await call("GET", "/api/rider/jobs", null, rd.body.token)).status, 403);
  await call("PATCH", `/api/admin/users/${rd.body.user.id}`, { status: "active" }, admin);
  assert.equal((await call("GET", "/api/rider/jobs", null, rd.body.token)).status, 200);
});

test("delete my account wipes personal details and signs out", async () => {
  const s = await call("POST", "/api/auth/signup", { name: "Del", email: "del@example.com", phone: "08039990000", password: "longpassword" });
  assert.equal((await call("DELETE", "/api/me", { password: "nope" }, s.body.token)).status, 400);
  assert.equal((await call("DELETE", "/api/me", { password: "longpassword" }, s.body.token)).status, 200);
  assert.equal((await call("GET", "/api/me", null, s.body.token)).status, 401);
  assert.equal((await call("POST", "/api/auth/login", { email: "del@example.com", password: "longpassword" })).status, 401);
});

test("the phone app's origin may call the API; other sites may not", async () => {
  const ok = await fetch(base + "/api/restaurants", { method: "OPTIONS", headers: { Origin: "https://localhost", "Access-Control-Request-Method": "POST" } });
  assert.equal(ok.status, 204);
  assert.equal(ok.headers.get("access-control-allow-origin"), "https://localhost");
  const bad = await fetch(base + "/api/restaurants", { headers: { Origin: "https://evil.example" } });
  assert.equal(bad.headers.get("access-control-allow-origin"), null);
});
