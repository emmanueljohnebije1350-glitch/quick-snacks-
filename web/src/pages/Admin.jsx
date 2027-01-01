import { useState } from "react";
import { api, useApi, naira, STATUS, when, Link } from "../lib.jsx";
import { Gate, Dash } from "./Misc.jsx";
import { toast } from "../App.jsx";

export default function Admin() {
  return <Gate role="admin">{() => <AdminDash />}</Gate>;
}

function AdminDash() {
  const [tab, setTab] = useState("overview");
  const ov = useApi("/admin/overview");
  const d = ov.data;
  return (
    <Dash
      title="Admin"
      tabs={[["overview", "Overview"], ["restaurants", `Restaurants${d?.pending_restaurants ? ` (${d.pending_restaurants} new)` : ""}`], ["users", `People${d?.pending_riders ? ` (${d.pending_riders} riders)` : ""}`], ["orders", "Orders"], ["promos", "Promo codes"]]}
      tab={tab}
      setTab={setTab}
    >
      {tab === "overview" && d && (
        <>
          <div className="kpis kpis--wide">
            <div><small>Orders today</small><b>{d.orders_today}</b></div>
            <div><small>Sales today</small><b>{naira(d.gmv_today)}</b></div>
            <div><small>All-time sales</small><b>{naira(d.gmv_total)}</b></div>
            <div><small>Service fees earned</small><b>{naira(d.service_fees)}</b></div>
            <div><small>Customers</small><b>{d.users}</b></div>
            <div><small>Live restaurants</small><b>{d.restaurants}</b></div>
            <div><small>Upcoming bookings</small><b>{d.bookings_upcoming}</b></div>
            <div><small>Refunds to send</small><b className={d.refunds_due ? "bad" : ""}>{d.refunds_due}</b></div>
          </div>
          <h2>Orders by status</h2>
          <ul className="bars">
            {d.by_status.map((s) => (
              <li key={s.status}><span>{STATUS[s.status] || s.status}</span><b>{s.n}</b></li>
            ))}
          </ul>
        </>
      )}
      {tab === "restaurants" && <Restaurants onChange={ov.reload} />}
      {tab === "users" && <Users onChange={ov.reload} />}
      {tab === "orders" && <Orders onChange={ov.reload} />}
      {tab === "promos" && <Promos />}
    </Dash>
  );
}

function Restaurants({ onChange }) {
  const { data, reload } = useApi("/admin/restaurants");
  const set = async (id, status) => {
    try { await api(`/admin/restaurants/${id}`, { method: "PATCH", body: { status } }); reload(); onChange(); toast("Saved"); } catch (e) { toast(e.message); }
  };
  if (!data) return <p className="hint">Loading…</p>;
  return (
    <div className="table-wrap">
      <table className="table">
        <thead><tr><th>Restaurant</th><th>Owner</th><th>Area</th><th>Status</th><th /></tr></thead>
        <tbody>
          {data.restaurants.map((r) => (
            <tr key={r.id}>
              <td><span aria-hidden="true">{r.emoji}</span> <Link to={`/r/${r.slug}`}>{r.name}</Link><br /><small className="muted">{r.category}</small></td>
              <td>{r.owner_name || <span className="muted">None</span>}<br /><small className="muted">{r.owner_email}</small></td>
              <td>{r.area}</td>
              <td><span className={"st st--" + r.status}>{r.status}</span></td>
              <td className="nowrap">
                {r.status !== "approved" && <button className="btn btn--sm btn--pepper" onClick={() => set(r.id, "approved")}>Approve</button>}{" "}
                {r.status !== "suspended" && <button className="btn btn--sm btn--outline" onClick={() => set(r.id, "suspended")}>Pause</button>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Users({ onChange }) {
  const [role, setRole] = useState("");
  const { data, reload } = useApi(`/admin/users?role=${role}`);
  const set = async (id, status) => {
    try { await api(`/admin/users/${id}`, { method: "PATCH", body: { status } }); reload(); onChange(); toast("Saved"); } catch (e) { toast(e.message); }
  };
  return (
    <>
      <div className="seg seg--inline" role="radiogroup" aria-label="Filter">
        {[["", "Everyone"], ["customer", "Customers"], ["vendor", "Restaurants"], ["rider", "Riders"]].map(([k, l]) => (
          <button key={k} role="radio" aria-checked={role === k} onClick={() => setRole(k)}>{l}</button>
        ))}
      </div>
      {!data ? <p className="hint">Loading…</p> : (
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Name</th><th>Email</th><th>Phone</th><th>Type</th><th>Status</th><th /></tr></thead>
            <tbody>
              {data.users.map((u) => (
                <tr key={u.id}>
                  <td>{u.name}</td><td>{u.email}</td><td>{u.phone}</td><td>{u.role}</td>
                  <td><span className={"st st--" + u.status}>{u.status}</span></td>
                  <td className="nowrap">
                    {u.role !== "admin" && u.status !== "active" && <button className="btn btn--sm btn--pepper" onClick={() => set(u.id, "active")}>{u.status === "pending" ? "Approve" : "Restore"}</button>}
                    {u.role !== "admin" && u.status === "active" && <button className="btn btn--sm btn--outline" onClick={() => set(u.id, "suspended")}>Suspend</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

function Orders({ onChange }) {
  const { data, reload } = useApi("/admin/orders");
  const refunded = async (code) => {
    if (!confirm("Have you sent this refund on Paystack?")) return;
    try { await api(`/admin/orders/${code}/refunded`, { method: "POST" }); reload(); onChange(); } catch (e) { toast(e.message); }
  };
  const cancel = async (code) => {
    if (!confirm("Cancel this order for the customer?")) return;
    try { await api(`/orders/${code}/cancel`, { method: "POST" }); reload(); onChange(); } catch (e) { toast(e.message); }
  };
  if (!data) return <p className="hint">Loading…</p>;
  return (
    <div className="table-wrap">
      <table className="table">
        <thead><tr><th>Order</th><th>Restaurant</th><th>Customer</th><th>Total</th><th>Status</th><th>Payment</th><th /></tr></thead>
        <tbody>
          {data.orders.map((o) => (
            <tr key={o.code}>
              <td><Link to={`/orders/${o.code}`}>{o.code}</Link><br /><small className="muted">{when(o.created_at)}</small></td>
              <td>{o.restaurant.name}</td>
              <td>{o.customer_name}</td>
              <td>{naira(o.total)}</td>
              <td><span className={"st st--" + o.status}>{STATUS[o.status]}</span></td>
              <td>{o.payment_method}, {o.payment_status.replace("_", " ")}</td>
              <td className="nowrap">
                {o.payment_status === "refund_due" && <button className="btn btn--sm btn--pepper" onClick={() => refunded(o.code)}>Mark refunded</button>}
                {!["delivered", "collected", "cancelled", "rejected"].includes(o.status) && <button className="linkbtn" onClick={() => cancel(o.code)}>Cancel</button>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Promos() {
  const { data, reload } = useApi("/admin/promos");
  const [f, setF] = useState({ code: "", percent: 10, max_discount: 1000, min_order: 2000, max_uses: 0, first_order_only: false });
  const add = async (e) => {
    e.preventDefault();
    try { await api("/admin/promos", { method: "POST", body: f }); toast("Promo saved"); reload(); } catch (e2) { toast(e2.message); }
  };
  const toggle = async (p) => {
    try { await api(`/admin/promos/${p.code}`, { method: "PATCH", body: { active: !p.active } }); reload(); } catch (e) { toast(e.message); }
  };
  const num = (k) => (e) => setF({ ...f, [k]: Number(e.target.value) });
  return (
    <>
      <form className="card stack" onSubmit={add}>
        <h2>New promo code</h2>
        <div className="row3">
          <label className="field"><span>Code</span><input value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase() })} required /></label>
          <label className="field"><span>Discount %</span><input type="number" min="1" max="90" value={f.percent} onChange={num("percent")} /></label>
          <label className="field"><span>Most off (₦)</span><input type="number" min="0" value={f.max_discount} onChange={num("max_discount")} /></label>
        </div>
        <div className="row3">
          <label className="field"><span>Minimum food order (₦)</span><input type="number" min="0" value={f.min_order} onChange={num("min_order")} /></label>
          <label className="field"><span>Times it can be used (0 = no limit)</span><input type="number" min="0" value={f.max_uses} onChange={num("max_uses")} /></label>
          <label className="check"><input type="checkbox" checked={f.first_order_only} onChange={(e) => setF({ ...f, first_order_only: e.target.checked })} /> First order only</label>
        </div>
        <button className="btn btn--dark">Save promo</button>
      </form>
      {data && (
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Code</th><th>Discount</th><th>Minimum</th><th>Used</th><th>Status</th><th /></tr></thead>
            <tbody>
              {data.promos.map((p) => (
                <tr key={p.code}>
                  <td><b>{p.code}</b>{p.first_order_only ? <small className="muted"> first order</small> : null}</td>
                  <td>{p.percent}% up to {naira(p.max_discount)}</td>
                  <td>{naira(p.min_order)}</td>
                  <td>{p.uses}{p.max_uses ? ` of ${p.max_uses}` : ""}</td>
                  <td>{p.active ? "On" : "Off"}</td>
                  <td><button className="linkbtn" onClick={() => toggle(p)}>{p.active ? "Turn off" : "Turn on"}</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
