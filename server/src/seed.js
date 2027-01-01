// Starting data. The first admin comes from ADMIN_EMAIL + ADMIN_PASSWORD.
// SEED_DEMO=1 adds made-up restaurants, menus and demo logins for showing the app. Don't use it on the real site.
import { hashPassword } from "./auth.js";
import { tx } from "./db.js";

export const DEMO_PASSWORD = "QuickDemo2027";
export const DEMO_USERS = [
  { name: "Ada Okafor", email: "customer@demo.quicksnacks.ng", phone: "08030000001", role: "customer", address: "12 Herbert Macaulay Way, Yaba" },
  { name: "Tunde (Quick Snacks Kitchen)", email: "restaurant@demo.quicksnacks.ng", phone: "08030000002", role: "vendor" },
  { name: "Musa Bello", email: "rider@demo.quicksnacks.ng", phone: "08030000003", role: "rider" },
  { name: "Admin", email: "admin@demo.quicksnacks.ng", phone: "08030000004", role: "admin" },
];

const R = (name, slug, category, emoji, color, area, tagline, fee, min, eta, hours, menu) => ({
  name, slug, category, emoji, color, area, tagline, fee, min, eta, hours, menu,
});
// [section, name, description, price, emoji, popular]
export const DEMO_RESTAURANTS = [
  R("Quick Snacks Kitchen", "quick-snacks-kitchen", "Burgers & fries", "🍔", "#E23D28", "Yaba", "Our own kitchen: burgers, loaded fries and wings", 700, 2000, [20, 30], ["08:00", "23:00"], [
    ["Burgers", "Classic beef burger", "Beef patty, cheese, lettuce, tomato, house sauce", 4500, "🍔", 1],
    ["Burgers", "Spicy chicken burger", "Crispy chicken thigh, pepper mayo, slaw", 4800, "🍔", 0],
    ["Sides", "Loaded fries", "Fries, minced beef, cheese sauce, scotch bonnet", 3500, "🍟", 1],
    ["Sides", "Plantain fries (dodo)", "Sweet ripe plantain, fried crisp", 1500, "🍌", 0],
    ["Wings", "Peppered wings (6)", "Tossed in ata rodo pepper glaze", 4200, "🍗", 1],
    ["Drinks", "Chapman", "Our house mix, served cold", 1800, "🍹", 0],
  ]),
  R("Mama Put Corner", "mama-put-corner", "Rice & stews", "🍛", "#B5651D", "Yaba", "Jollof, fried rice and ofada like home", 800, 2500, [25, 40], ["07:30", "21:00"], [
    ["Rice", "Party jollof + chicken", "Smoky jollof rice, fried chicken, plantain", 4500, "🍛", 1],
    ["Rice", "Fried rice + turkey", "Nigerian fried rice with liver and turkey", 5500, "🍚", 0],
    ["Rice", "Ofada rice + ayamase", "Local rice with green pepper stew, assorted meat", 5000, "🍲", 1],
    ["Extras", "Moin moin", "Steamed bean pudding with egg", 1200, "🥚", 0],
    ["Extras", "Coleslaw", "Fresh and creamy", 800, "🥗", 0],
  ]),
  R("Ember Suya House", "ember-suya-house", "Grills & suya", "🍢", "#7A2E1C", "Lekki Phase 1", "Beef, chicken and ram suya off the open grill", 1000, 3000, [30, 45], ["16:00", "02:00"], [
    ["Suya", "Beef suya (full)", "Thin-sliced beef, yaji spice, onions, tomato", 5000, "🍢", 1],
    ["Suya", "Chicken suya", "Boneless thigh, yaji, cabbage", 4500, "🍗", 0],
    ["Suya", "Ram suya", "Tender ram, extra yaji", 6500, "🥩", 0],
    ["Grills", "Asun", "Spicy grilled goat meat with peppers", 5500, "🌶️", 1],
    ["Grills", "Grilled fish (croaker)", "Whole croaker, pepper sauce, chips", 9500, "🐟", 0],
  ]),
  R("Small Chops Studio", "small-chops-studio", "Small chops", "🥟", "#D4A017", "Surulere", "Party packs and small chops for one", 900, 2000, [25, 35], ["09:00", "20:00"], [
    ["Packs", "Small chops pack (1 person)", "Puff-puff, samosa, spring rolls, gizzard, 2 chicken wings", 3800, "🥟", 1],
    ["Packs", "Party tray (10 people)", "Everything, times ten. Order a day ahead for events", 32000, "🎉", 0],
    ["Singles", "Puff-puff (10)", "Soft, sugared, warm", 1500, "🍩", 1],
    ["Singles", "Samosa (4)", "Minced beef and vegetables", 2000, "🥟", 0],
    ["Singles", "Peppered gizzard", "Gizzard and plantain in pepper sauce (gizdodo)", 3500, "🌶️", 0],
  ]),
  R("Shawarma Street", "shawarma-street", "Shawarma & wraps", "🌯", "#2F6B3F", "Ikeja GRA", "Chicken and beef shawarma, extra sausage on request", 800, 2500, [20, 35], ["11:00", "23:59"], [
    ["Shawarma", "Chicken shawarma", "Chicken, slaw, sausage, garlic cream", 3500, "🌯", 1],
    ["Shawarma", "Beef shawarma", "Beef, slaw, sausage, pepper", 3800, "🌯", 0],
    ["Shawarma", "Jumbo mix shawarma", "Chicken and beef, double sausage", 5500, "🌯", 1],
    ["Drinks", "Zobo (50cl)", "Hibiscus, ginger, pineapple", 1000, "🍷", 0],
  ]),
  R("Puff & Pie Bakery", "puff-and-pie-bakery", "Pastries", "🥐", "#A0522D", "Gbagada", "Meat pies, sausage rolls and fresh bread each morning", 700, 1500, [20, 30], ["06:30", "19:00"], [
    ["Pies", "Meat pie", "Buttery crust, minced beef and potato", 1200, "🥧", 1],
    ["Pies", "Chicken pie", "Creamy chicken filling", 1400, "🥧", 0],
    ["Rolls", "Sausage roll", "Flaky, peppered", 900, "🌭", 0],
    ["Bread", "Agege bread loaf", "Soft and fresh", 1500, "🍞", 1],
    ["Cakes", "Chin chin (jar)", "Crunchy, lightly sweet", 2500, "🍪", 0],
  ]),
  R("Amala Junction", "amala-junction", "Soups & swallow", "🍲", "#3D2B1F", "Ikorodu Road", "Amala, ewedu, gbegiri and every soup you miss", 900, 2500, [30, 45], ["10:00", "21:00"], [
    ["Swallow", "Amala + ewedu + gbegiri", "With beef and ponmo", 3800, "🍲", 1],
    ["Swallow", "Pounded yam + egusi", "With assorted meat", 5000, "🥣", 1],
    ["Swallow", "Eba + okra soup", "With fish", 4000, "🍲", 0],
    ["Soups", "Goat meat pepper soup", "Hot and spicy", 4500, "🍜", 0],
  ]),
  R("Chapman & Zobo Bar", "chapman-and-zobo-bar", "Drinks", "🥤", "#C2185B", "Victoria Island", "Cold drinks, smoothies and parfaits", 600, 1500, [15, 25], ["10:00", "22:00"], [
    ["Drinks", "Chapman (large)", "Classic Nigerian cocktail, no alcohol", 2500, "🍹", 1],
    ["Drinks", "Zobo (1 litre)", "Hibiscus with ginger and cloves", 1800, "🍷", 1],
    ["Drinks", "Kunu aya", "Tiger nut milk", 2000, "🥛", 0],
    ["Treats", "Fruit parfait", "Yoghurt, granola, fresh fruit", 3000, "🍓", 0],
  ]),
];

export function seed(db, env = process.env) {
  tx(db, () => {
    if (env.ADMIN_EMAIL && env.ADMIN_PASSWORD) {
      const email = env.ADMIN_EMAIL.trim().toLowerCase();
      if (!db.prepare("SELECT 1 FROM users WHERE email = ?").get(email))
        db.prepare("INSERT INTO users (name, email, password_hash, role) VALUES ('Admin', ?, ?, 'admin')").run(email, hashPassword(env.ADMIN_PASSWORD));
    }
    if (!db.prepare("SELECT 1 FROM promos WHERE code = 'WELCOME10'").get())
      db.prepare("INSERT INTO promos (code, percent, max_discount, min_order, first_order_only) VALUES ('WELCOME10', 10, 1000, 2000, 1)").run();

    if (env.SEED_DEMO !== "1" || db.prepare("SELECT 1 FROM restaurants LIMIT 1").get()) return;

    const pw = hashPassword(DEMO_PASSWORD);
    const ids = {};
    for (const u of DEMO_USERS) {
      ids[u.role] = Number(
        db.prepare("INSERT INTO users (name, email, phone, password_hash, role, address) VALUES (?, ?, ?, ?, ?, ?)")
          .run(u.name, u.email, u.phone, pw, u.role, u.address || "").lastInsertRowid
      );
    }
    const addR = db.prepare(
      `INSERT INTO restaurants (owner_id, name, slug, category, tagline, emoji, color, area, address, phone, eta_min, eta_max,
        delivery_fee, min_order, open_time, close_time, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'approved')`
    );
    const addM = db.prepare(
      "INSERT INTO menu_items (restaurant_id, section, name, description, price, emoji, popular, sort) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
    );
    DEMO_RESTAURANTS.forEach((r, i) => {
      const rid = Number(
        addR.run(i === 0 ? ids.vendor : null, r.name, r.slug, r.category, r.tagline, r.emoji, r.color, r.area, `${r.area}, Lagos`,
          "0803000010" + i, r.eta[0], r.eta[1], r.fee, r.min, r.hours[0], r.hours[1]).lastInsertRowid
      );
      r.menu.forEach((m, j) => addM.run(rid, m[0], m[1], m[2], m[3], m[4], m[5], j));
      // a couple of finished orders with reviews so ratings aren't empty
      const stars = [5, 4, 5, 4, 5, 4, 5, 5][i];
      for (let k = 0; k < 2; k++) {
        const first = db.prepare("SELECT id, name, price FROM menu_items WHERE restaurant_id = ? ORDER BY id LIMIT 1").get(rid);
        const oid = Number(
          db.prepare(
            `INSERT INTO orders (code, user_id, restaurant_id, type, status, subtotal, delivery_fee, service_fee, total, payment_method, payment_status, created_at, updated_at)
             VALUES (?, ?, ?, 'pickup', 'collected', ?, 0, 0, ?, 'cash', 'paid', datetime('now', ?), datetime('now', ?))`
          ).run(`QS-DEMO${i}${k}`, ids.customer, rid, first.price, first.price, `-${3 + k} days`, `-${3 + k} days`).lastInsertRowid
        );
        db.prepare("INSERT INTO order_items (order_id, item_id, name, price, qty) VALUES (?, ?, ?, ?, 1)").run(oid, first.id, first.name, first.price);
        db.prepare("INSERT INTO reviews (order_id, user_id, restaurant_id, stars, comment) VALUES (?, ?, ?, ?, ?)")
          .run(oid, ids.customer, rid, k ? stars : 5, k ? "" : ["Hot and quick. Will order again.", "Tasted like home.", "The yaji is proper.", "Packed well for a party.", "Generous with the sausage.", "Fresh this morning.", "Ewedu was perfect.", "So refreshing."][i]);
      }
    });
  });
}
