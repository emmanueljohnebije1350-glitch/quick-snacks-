# Quick Snacks

Food ordering and table booking for Lagos: customers order from many restaurants (delivery or pickup), follow the order live, and book tables or event catering. Restaurants, riders and admins each get their own dashboard.

One backend serves the website and the Android app. The app uses the same screens as the website.

```
server/   Node.js API (Express + SQLite built into Node). Also serves the built website.
web/      React screens (Vite). Website and phone app.
web/android/  Android app project (Capacitor)
```

## What it does

**Customers**
- Browse restaurants by kind of food, search by dish ("suya", "jollof"), see only kitchens that are open now.
- Menu with "Most ordered", add to cart, change quantities, one restaurant per cart.
- Checkout: delivery or pickup, address, phone, note, promo code. The server works out every price; the app's prices are never trusted.
- Pay on delivery, or by card/bank/USSD through Paystack (switched on by setting `PAYSTACK_SECRET_KEY`).
- Live order tracking: sent → accepted → cooking → ready → on the way → delivered, the rider's name and a Call button. Cancel while the kitchen hasn't accepted. Rate the order afterwards.
- Book a table (1–20 people, 30-minute slots, limited by the restaurant's number of tables) or event catering (20–1,000 guests, at least 3 days ahead).
- Account: orders, bookings, saved restaurants, profile, change password, delete account.

**Restaurants** (`/vendor`)
- Live orders with a sound for new ones; Accept / Can't take it / Start cooking / Food is ready / Customer collected.
- Menu editor: add, edit, remove, mark sold out, choose "Most ordered".
- Bookings: confirm, decline, mark done.
- Settings: open/paused, opening hours, delivery fee, minimum order, delivery time, tables, bookings on/off.
- New restaurants stay hidden until an admin approves them.

**Riders** (`/rider`)
- Deliveries waiting for a rider; take up to 3 at a time; "picked up" and "delivered"; cash to collect; fees earned.
- New riders wait for admin approval.

**Admin** (`/admin`)
- Today's orders and sales, all-time sales, service fees earned, refunds to send, upcoming bookings.
- Approve or pause restaurants; approve, suspend or restore riders and customers.
- All orders; cancel; mark a card refund as sent.
- Promo codes (percent off, cap, minimum order, first order only, use limit). `WELCOME10` is created on first start.

## Run it on your computer

Needs Node.js 22.13 or newer.

```bash
npm run install:all
npm run build                 # builds the website into web/dist
cd server && npm run dev      # http://127.0.0.1:5180 with demo restaurants
```

For live editing of the screens run `cd web && npm run dev` as well and open http://localhost:5173.

Demo logins (only when started with demo data, password `QuickDemo2027`):

| Account | Email |
|---|---|
| Customer | customer@demo.quicksnacks.ng |
| Restaurant (Quick Snacks Kitchen) | restaurant@demo.quicksnacks.ng |
| Rider | rider@demo.quicksnacks.ng |
| Admin | admin@demo.quicksnacks.ng |

The demo restaurants, menus and reviews are made up. Never start the real site with demo data.

## Put it live

1. Copy `server/.env.example` to `server/.env` and fill it in: `APP_URL`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` (creates the first admin), and later `PAYSTACK_SECRET_KEY`.
2. `npm run install:all && npm run build`, then `npm start` (keep it running with systemd or pm2) behind nginx/Cloudflare with HTTPS.
3. In the Paystack dashboard set the webhook URL to `https://<your domain>/api/payments/paystack-webhook`.
4. Back up `server/data/quick-snacks.db` every day.

## Android app

```bash
cd web
VITE_API_URL=https://<your domain> npm run build
npx cap sync android
npx cap open android          # build the APK / AAB in Android Studio
```

`VITE_API_URL` points the app at the live server. The phone app's origin is already allowed by the server (`CORS_ORIGINS`). The Android project uses the app ID `ng.quicksnacks.app`; change it in `web/capacitor.config.json` before the first Play Store upload if the owner wants another.

An iPhone app can be added later with `npx cap add ios` (needs a Mac and an Apple developer account).

## Tests

```bash
npm test
```

They cover ordering, prices and promo codes, the restaurant → rider → delivered flow, Paystack (faked, with the webhook signature check), bookings and their limits, approvals, who may see what, and deleting an account.

## Not built yet

- Password reset by email, and order/booking emails or SMS: need an email/SMS provider account.
- Map with the rider's live position: needs a maps account (Google Maps or Mapbox).
- Real food photos: each menu item shows an emoji picture for now. Photos need upload storage.
- Push notifications in the phone app.
