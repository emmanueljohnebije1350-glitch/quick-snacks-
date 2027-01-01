import { useEffect, useState } from "react";
import { useApi, api, useStore, session, navigate, Link, naira, STATUS, BOOKING_STATUS, when, niceDate, useLocation } from "../lib.jsx";
import { RestaurantCard } from "./Home.jsx";
import { toast } from "../App.jsx";

const TABS = [["orders", "Orders"], ["bookings", "Bookings"], ["favourites", "Saved"], ["profile", "Profile"]];

export default function Account() {
  const s = useStore(session);
  useLocation();
  const tab = new URLSearchParams(location.search).get("tab") || "orders";
  useEffect(() => { if (!s) navigate("/login?next=" + encodeURIComponent(location.pathname + location.search), { replace: true }); }, [s]);
  if (!s) return null;
  return (
    <div className="wrap section">
      <h1>Hello, {s.user.name.split(" ")[0]}</h1>
      <div className="tabs" role="tablist">
        {TABS.map(([k, label]) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => navigate(`/account?tab=${k}`, { replace: true })}>{label}</button>
        ))}
      </div>
      {tab === "orders" && <Orders />}
      {tab === "bookings" && <Bookings />}
      {tab === "favourites" && <Favs />}
      {tab === "profile" && <Profile user={s.user} />}
    </div>
  );
}

function Orders() {
  const { data, error } = useApi("/me/orders");
  if (error) return <p className="notice notice--bad">{error}</p>;
  if (!data) return <p className="hint">Loading…</p>;
  if (!data.orders.length) return <div className="empty"><p>No orders yet.</p><Link className="btn btn--pepper" to="/">Find food</Link></div>;
  return (
    <ul className="olist">
      {data.orders.map((o) => (
        <li key={o.code}>
          <Link to={`/orders/${o.code}`}>
            <span className="olist__emoji" style={{ background: o.restaurant.color }} aria-hidden="true">{o.restaurant.emoji}</span>
            <span className="olist__main"><b>{o.restaurant.name}</b><small>{o.items.map((i) => `${i.qty}× ${i.name}`).join(", ")}</small></span>
            <span className="olist__side"><b>{naira(o.total)}</b><small className={"st st--" + o.status}>{STATUS[o.status]}</small><small>{when(o.created_at)}</small></span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function Bookings() {
  const { data, error, reload } = useApi("/me/bookings");
  if (error) return <p className="notice notice--bad">{error}</p>;
  if (!data) return <p className="hint">Loading…</p>;
  if (!data.bookings.length) return <div className="empty"><p>No bookings yet.</p><Link className="btn btn--pepper" to="/#book">Book a table</Link></div>;
  async function cancel(code) {
    if (!confirm("Cancel this booking?")) return;
    try { await api(`/bookings/${code}/cancel`, { method: "POST" }); toast("Booking cancelled"); reload(); } catch (e) { toast(e.message); }
  }
  return (
    <ul className="olist">
      {data.bookings.map((b) => (
        <li key={b.code}>
          <div>
            <span className="olist__emoji" style={{ background: b.restaurant.color }} aria-hidden="true">{b.restaurant.emoji}</span>
            <span className="olist__main"><b>{b.restaurant.name}</b><small>{b.kind === "table" ? "Table" : "Event"} for {b.guests}, {niceDate(b.date)} at {b.time}</small></span>
            <span className="olist__side">
              <small className={"st st--" + b.status}>{BOOKING_STATUS[b.status]}</small>
              {["pending", "confirmed"].includes(b.status) && <button className="linkbtn" onClick={() => cancel(b.code)}>Cancel</button>}
            </span>
          </div>
        </li>
      ))}
    </ul>
  );
}

function Favs() {
  const { data } = useApi("/me/favourites");
  if (!data) return <p className="hint">Loading…</p>;
  if (!data.restaurants.length) return <div className="empty"><p>Tap ♡ Save on a restaurant to keep it here.</p></div>;
  return <div className="grid">{data.restaurants.map((r) => <RestaurantCard key={r.id} r={r} />)}</div>;
}

function Profile({ user }) {
  const [f, setF] = useState({ name: user.name, phone: user.phone, address: user.address });
  const [pw, setPw] = useState({ current: "", password: "" });
  const [del, setDel] = useState("");
  const save = async (e) => {
    e.preventDefault();
    try { const out = await api("/me", { method: "PATCH", body: f }); session.set((s) => ({ ...s, user: out.user })); toast("Profile saved"); }
    catch (e2) { toast(e2.message); }
  };
  const changePw = async (e) => {
    e.preventDefault();
    try { const out = await api("/me/password", { method: "POST", body: pw }); session.set((s) => ({ ...s, token: out.token })); setPw({ current: "", password: "" }); toast("Password changed"); }
    catch (e2) { toast(e2.message); }
  };
  const logout = async () => { await api("/auth/logout", { method: "POST" }).catch(() => {}); session.set(null); navigate("/"); };
  const remove = async (e) => {
    e.preventDefault();
    if (!confirm("Delete your account for good? This can't be undone.")) return;
    try { await api("/me", { method: "DELETE", body: { password: del } }); session.set(null); navigate("/"); toast("Your account was deleted"); }
    catch (e2) { toast(e2.message); }
  };
  return (
    <div className="profile">
      <form onSubmit={save} className="stack card">
        <h2>Your details</h2>
        <p className="hint">{user.email}</p>
        <label className="field"><span>Name</span><input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
        <label className="field"><span>Phone</span><input type="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></label>
        <label className="field"><span>Delivery address</span><textarea rows="2" value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} /></label>
        <button className="btn btn--dark">Save changes</button>
      </form>
      <form onSubmit={changePw} className="stack card">
        <h2>Password</h2>
        <label className="field"><span>Current password</span><input type="password" autoComplete="current-password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} required /></label>
        <label className="field"><span>New password</span><input type="password" autoComplete="new-password" minLength={8} value={pw.password} onChange={(e) => setPw({ ...pw, password: e.target.value })} required /></label>
        <button className="btn btn--dark">Change password</button>
      </form>
      <div className="stack card">
        <button className="btn btn--outline" onClick={logout}>Log out</button>
        <form onSubmit={remove} className="stack">
          <h2>Delete account</h2>
          <p className="hint">Removes your name, phone, address and saved restaurants. Past orders stay with the restaurant without your details.</p>
          <label className="field"><span>Password</span><input type="password" value={del} onChange={(e) => setDel(e.target.value)} required /></label>
          <button className="btn btn--danger">Delete my account</button>
        </form>
      </div>
    </div>
  );
}
