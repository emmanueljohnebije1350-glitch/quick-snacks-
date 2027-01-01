import { useEffect, useState } from "react";
import { useLocation, Link, useStore, session, cart, cartCount, cartSubtotal, naira, navigate } from "./lib.jsx";
import Home from "./pages/Home.jsx";
import Restaurant from "./pages/Restaurant.jsx";
import Checkout from "./pages/Checkout.jsx";
import Order from "./pages/Order.jsx";
import Book from "./pages/Book.jsx";
import Auth from "./pages/Auth.jsx";
import Account from "./pages/Account.jsx";
import Vendor from "./pages/Vendor.jsx";
import Rider from "./pages/Rider.jsx";
import Admin from "./pages/Admin.jsx";
import { Partner, NotFound } from "./pages/Misc.jsx";

function route(path) {
  const p = path.split("?")[0].replace(/\/+$/, "") || "/";
  let m;
  if (p === "/") return <Home />;
  if ((m = p.match(/^\/r\/([\w-]+)$/))) return <Restaurant slug={m[1]} />;
  if ((m = p.match(/^\/book\/([\w-]+)$/))) return <Book slug={m[1]} />;
  if ((m = p.match(/^\/orders\/([\w-]+)$/))) return <Order code={m[1]} />;
  if (p === "/checkout") return <Checkout />;
  if (p === "/login") return <Auth mode="login" />;
  if (p === "/signup") return <Auth mode="signup" />;
  if (p === "/account") return <Account />;
  if (p === "/partner") return <Partner />;
  if (p === "/vendor") return <Vendor />;
  if (p === "/rider") return <Rider />;
  if (p === "/admin") return <Admin />;
  return <NotFound />;
}

export function Logo() {
  return (
    <Link to="/" className="logo" aria-label="Quick Snacks home">
      <svg viewBox="0 0 64 64" aria-hidden="true">
        <circle cx="32" cy="32" r="26" fill="#E4412B" />
        <path d="M19 34c0-8 6-13.5 13-13.5S45 26 45 34" fill="none" stroke="#fff" strokeWidth="6" strokeLinecap="round" />
        <path d="M14 41h36" stroke="#F2A516" strokeWidth="6" strokeLinecap="round" />
      </svg>
      <span>quick snacks</span>
    </Link>
  );
}

function dashFor(user) {
  if (!user) return null;
  return { vendor: ["/vendor", "My restaurant"], rider: ["/rider", "Deliveries"], admin: ["/admin", "Admin"] }[user.role] || null;
}

export default function App() {
  const path = useLocation();
  const s = useStore(session);
  const c = useStore(cart);
  const count = cartCount(c);
  const dash = dashFor(s?.user);
  const bare = /^\/(vendor|rider|admin)/.test(path);
  const showCartBar = count > 0 && !/^\/(checkout|vendor|rider|admin)/.test(path);
  const [, force] = useState(0);
  useEffect(() => {
    const f = () => force((n) => n + 1);
    window.addEventListener("qs-toast", f);
    return () => window.removeEventListener("qs-toast", f);
  }, []);

  return (
    <>
      <a className="skip" href="#main">Skip to content</a>
      <header className={"top" + (bare ? " top--dash" : "")}>
        <div className="wrap top__row">
          <Logo />
          <nav className="top__nav" aria-label="Main">
            <Link to="/" aria-current={path === "/" ? "page" : undefined}>Order food</Link>
            <Link to="/#book">Book a table</Link>
            <Link to="/partner" aria-current={path === "/partner" ? "page" : undefined}>Partner with us</Link>
            {dash && <Link to={dash[0]} aria-current={path.startsWith(dash[0]) ? "page" : undefined}>{dash[1]}</Link>}
          </nav>
          <div className="top__actions">
            <Link to="/checkout" className="cartbtn" aria-label={`Cart, ${count} items`}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 4h2l2.4 11.2a1.5 1.5 0 0 0 1.5 1.3h8.4a1.5 1.5 0 0 0 1.5-1.2L20.5 8H6.2" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/><circle cx="9.5" cy="20" r="1.4" fill="currentColor"/><circle cx="17" cy="20" r="1.4" fill="currentColor"/></svg>
              {count > 0 && <b>{count}</b>}
            </Link>
            {s?.user ? (
              <Link to="/account" className="btn btn--ghost btn--sm">{s.user.name.split(" ")[0]}</Link>
            ) : (
              <Link to={"/login?next=" + encodeURIComponent(path)} className="btn btn--dark btn--sm">Log in</Link>
            )}
          </div>
        </div>
      </header>

      <main id="main">{route(path)}</main>

      {!bare && (
        <footer className="foot">
          <div className="wrap foot__grid">
            <div>
              <Logo />
              <p>Snacks, meals and drinks from kitchens near you, delivered fast or ready for pickup. Book a table or cater your next event.</p>
            </div>
            <div>
              <h4>Order</h4>
              <Link to="/">Restaurants</Link>
              <Link to="/account">My orders</Link>
              <Link to="/account?tab=bookings">My bookings</Link>
            </div>
            <div>
              <h4>Work with us</h4>
              <Link to="/signup?as=vendor">Add your restaurant</Link>
              <Link to="/signup?as=rider">Ride with us</Link>
              <Link to="/partner">How it works for partners</Link>
            </div>
          </div>
          <div className="wrap foot__base">© {new Date().getFullYear()} Quick Snacks. Lagos, Nigeria.</div>
        </footer>
      )}

      {showCartBar && (
        <button className="cartbar" onClick={() => navigate("/checkout")}>
          <span className="cartbar__n">{count}</span>
          <span>View cart from {c.restaurant.name}</span>
          <strong>{naira(cartSubtotal(c))}</strong>
        </button>
      )}

      <nav className="tabbar" aria-label="App">
        <Link to="/" aria-current={path === "/" ? "page" : undefined}><TabIcon d="M3 11 12 4l9 7v9H14v-6h-4v6H3z" />Home</Link>
        <Link to="/account" aria-current={path.startsWith("/account") && !path.includes("tab=") ? "page" : undefined}><TabIcon d="M6 4h12v16l-3-2-3 2-3-2-3 2zM9 9h6M9 13h6" />Orders</Link>
        <Link to="/account?tab=bookings" aria-current={path.includes("tab=bookings") ? "page" : undefined}><TabIcon d="M4 6h16v14H4zM4 10h16M9 3v5M15 3v5" />Bookings</Link>
        {dash ? (
          <Link to={dash[0]} aria-current={path.startsWith(dash[0]) ? "page" : undefined}><TabIcon d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z" />{dash[1].split(" ").pop()}</Link>
        ) : (
          <Link to={s?.user ? "/account?tab=profile" : "/login"} aria-current={path.includes("tab=profile") || path === "/login" ? "page" : undefined}><TabIcon d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c1-4 4.5-6 8-6s7 2 8 6" />{s?.user ? "Me" : "Log in"}</Link>
        )}
      </nav>

      <Toast />
    </>
  );
}

function TabIcon({ d }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d={d} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

let toastMsg = null;
let toastTimer;
export function toast(msg) {
  toastMsg = msg;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastMsg = null;
    window.dispatchEvent(new Event("qs-toast"));
  }, 3200);
  window.dispatchEvent(new Event("qs-toast"));
}
function Toast() {
  return (
    <div className="toast" role="status" aria-live="polite" data-show={toastMsg ? "1" : "0"}>
      {toastMsg}
    </div>
  );
}
