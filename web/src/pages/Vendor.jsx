import { useCallback, useEffect, useRef, useState } from "react";
import { api, useApi, usePoll, naira, STATUS, BOOKING_STATUS, when, niceDate, Link } from "../lib.jsx";
import { Gate, Dash } from "./Misc.jsx";
import { toast } from "../App.jsx";

const NEXT = {
  placed: [["accepted", "Accept"], ["rejected", "Can't take it"]],
  accepted: [["preparing", "Start cooking"]],
  preparing: [["ready", "Food is ready"]],
  ready: [["collected", "Customer collected"]],
};

export default function Vendor() {
  return <Gate role="vendor">{() => <VendorDash />}</Gate>;
}

function VendorDash() {
  const [tab, setTab] = useState("orders");
  const ov = useApi("/vendor/overview");
  usePoll(ov.reload, 15000);
  const r = ov.data?.restaurant;
  return (
    <Dash
      title={r ? r.name : "My restaurant"}
      tabs={[["orders", `Orders${ov.data?.active_orders ? ` (${ov.data.active_orders})` : ""}`], ["menu", "Menu"], ["bookings", `Bookings${ov.data?.pending_bookings ? ` (${ov.data.pending_bookings})` : ""}`], ["settings", "Settings"]]}
      tab={tab}
      setTab={setTab}
      aside={r && (
        <div className="kpis">
          <div><small>Today's sales</small><b>{naira(ov.data.today.sales)}</b></div>
          <div><small>Finished today</small><b>{ov.data.today.orders}</b></div>
          <div><small>Kitchen</small><b className={r.open_now ? "ok" : "bad"}>{r.open_now ? "Open" : "Closed"}</b></div>
        </div>
      )}
    >
      {r?.status === "pending" && <p className="notice">Your restaurant is waiting for approval. Add your menu now; customers will see it once it's approved.</p>}
      {r?.status === "suspended" && <p className="notice notice--bad">Your restaurant is paused. Contact Quick Snacks support.</p>}
      {tab === "orders" && <Orders onChange={ov.reload} />}
      {tab === "menu" && <Menu slug={r?.slug} />}
      {tab === "bookings" && <Bookings onChange={ov.reload} />}
      {tab === "settings" && r && <Settings r={r} onSaved={ov.reload} />}
    </Dash>
  );
}

function beep() {
  try {
    const a = new AudioContext();
    const o = a.createOscillator();
    const g = a.createGain();
    o.frequency.value = 880;
    g.gain.setValueAtTime(0.2, a.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, a.currentTime + 0.6);
    o.connect(g).connect(a.destination);
    o.start();
    o.stop(a.currentTime + 0.6);
  } catch { /* no sound */ }
}

function Orders({ onChange }) {
  const [view, setView] = useState("active");
  const [list, setList] = useState(null);
  const seen = useRef(null);
  const load = useCallback(async () => {
    try {
      const out = await api(`/vendor/orders?view=${view}`);
      if (view === "active") {
        const placed = out.orders.filter((o) => o.status === "placed").map((o) => o.code);
        if (seen.current && placed.some((c) => !seen.current.has(c))) { beep(); toast("New order"); }
        seen.current = new Set(placed);
      }
      setList(out.orders);
    } catch (e) { toast(e.message); }
  }, [view]);
  useEffect(() => { setList(null); load(); }, [load]);
  usePoll(load, 8000);

  async function move(code, status) {
    let note = "";
    if (status === "rejected") {
      note = prompt("Tell the customer why (for example: jollof is finished)") ?? null;
      if (note === null) return;
    }
    try { await api(`/vendor/orders/${code}/status`, { method: "POST", body: { status, note } }); load(); onChange(); }
    catch (e) { toast(e.message); }
  }

  return (
    <>
      <div className="seg seg--inline" role="radiogroup" aria-label="Which orders">
        <button role="radio" aria-checked={view === "active"} onClick={() => setView("active")}>Live</button>
        <button role="radio" aria-checked={view === "past"} onClick={() => setView("past")}>Finished</button>
      </div>
      {!list ? <p className="hint">Loading…</p> : !list.length ? (
        <div className="empty"><p>{view === "active" ? "No live orders. New ones appear here with a sound." : "No finished orders yet."}</p></div>
      ) : (
        <div className="kanban">
          {list.map((o) => (
            <article key={o.code} className={"ocard ocard--" + o.status}>
              <header><b>{o.code}</b><span className={"st st--" + o.status}>{STATUS[o.status]}</span></header>
              <p className="ocard__who">{o.customer_name}, {o.type === "delivery" ? "delivery" : "pickup"} <small>{when(o.created_at)}</small></p>
              <ul>{o.items.map((i, k) => <li key={k}><b>{i.qty}×</b> {i.name}</li>)}</ul>
              {o.note && <p className="ocard__note">“{o.note}”</p>}
              <p className="ocard__sum">{naira(o.subtotal)} food, {o.payment_method === "card" ? "paid by card" : "pay on " + o.type}</p>
              {o.rider && <p className="hint">Rider: {o.rider.name}</p>}
              {o.type === "delivery" && o.status === "ready" && !o.rider && <p className="hint">Waiting for a rider to pick it up.</p>}
              <div className="ocard__actions">
                {(NEXT[o.status] || []).filter(([s]) => s !== "collected" || o.type === "pickup").map(([s, label]) => (
                  <button key={s} className={"btn btn--sm " + (s === "rejected" ? "btn--outline" : "btn--pepper")} onClick={() => move(o.code, s)}>{label}</button>
                ))}
                {o.phone && <a className="btn btn--sm btn--outline" href={`tel:${o.phone}`}>Call</a>}
              </div>
            </article>
          ))}
        </div>
      )}
    </>
  );
}

const blank = { section: "", name: "", description: "", price: "", emoji: "🍽️", popular: false };
function Menu({ slug }) {
  const { data, reload } = useApi("/vendor/menu");
  const [edit, setEdit] = useState(null); // null | item | blank
  async function save(e) {
    e.preventDefault();
    try {
      const body = { ...edit, price: Number(edit.price) };
      if (edit.id) await api(`/vendor/menu/${edit.id}`, { method: "PATCH", body });
      else await api("/vendor/menu", { method: "POST", body });
      toast(edit.id ? "Item saved" : "Item added");
      setEdit(null);
      reload();
    } catch (e2) { toast(e2.message); }
  }
  const toggle = async (it) => {
    try { await api(`/vendor/menu/${it.id}`, { method: "PATCH", body: { available: !it.available } }); reload(); } catch (e) { toast(e.message); }
  };
  const remove = async (it) => {
    if (!confirm(`Remove ${it.name} from the menu?`)) return;
    try { await api(`/vendor/menu/${it.id}`, { method: "DELETE" }); reload(); } catch (e) { toast(e.message); }
  };
  if (!data) return <p className="hint">Loading…</p>;
  const sections = [...new Set(data.menu.map((i) => i.section))];
  return (
    <>
      <div className="toolbar">
        <button className="btn btn--pepper btn--sm" onClick={() => setEdit({ ...blank, section: sections[0] || "Menu" })}>Add an item</button>
        {slug && <Link className="linkbtn" to={`/r/${slug}`}>See it as customers do</Link>}
      </div>
      {edit && (
        <form className="card stack editor" onSubmit={save}>
          <h2>{edit.id ? "Edit item" : "New item"}</h2>
          <div className="row3">
            <label className="field"><span>Picture</span><input value={edit.emoji} onChange={(e) => setEdit({ ...edit, emoji: e.target.value })} maxLength={8} /></label>
            <label className="field"><span>Name</span><input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} required /></label>
            <label className="field"><span>Price (₦)</span><input type="number" min="50" value={edit.price} onChange={(e) => setEdit({ ...edit, price: e.target.value })} required /></label>
          </div>
          <label className="field"><span>Section</span><input list="sections" value={edit.section} onChange={(e) => setEdit({ ...edit, section: e.target.value })} /></label>
          <datalist id="sections">{sections.map((s) => <option key={s} value={s} />)}</datalist>
          <label className="field"><span>Description</span><input value={edit.description} onChange={(e) => setEdit({ ...edit, description: e.target.value })} /></label>
          <label className="check"><input type="checkbox" checked={!!edit.popular} onChange={(e) => setEdit({ ...edit, popular: e.target.checked })} /> Show in “Most ordered”</label>
          <div className="toolbar"><button className="btn btn--dark">Save</button><button type="button" className="btn btn--outline" onClick={() => setEdit(null)}>Cancel</button></div>
        </form>
      )}
      {!data.menu.length && !edit && <div className="empty"><p>Your menu is empty. Add your first item.</p></div>}
      {sections.map((s) => (
        <section key={s} className="vmenu">
          <h3>{s}</h3>
          {data.menu.filter((i) => i.section === s).map((it) => (
            <div key={it.id} className={"vitem" + (it.available ? "" : " vitem--off")}>
              <span aria-hidden="true">{it.emoji}</span>
              <span className="vitem__name">{it.name}<small>{naira(it.price)}</small></span>
              <label className="switch"><input type="checkbox" checked={!!it.available} onChange={() => toggle(it)} /><span>{it.available ? "On sale" : "Sold out"}</span></label>
              <button className="linkbtn" onClick={() => setEdit({ ...it, popular: !!it.popular })}>Edit</button>
              <button className="linkbtn linkbtn--bad" onClick={() => remove(it)}>Remove</button>
            </div>
          ))}
        </section>
      ))}
    </>
  );
}

function Bookings({ onChange }) {
  const { data, reload } = useApi("/vendor/bookings");
  usePoll(reload, 20000);
  const move = async (code, status) => {
    try { await api(`/vendor/bookings/${code}/status`, { method: "POST", body: { status } }); reload(); onChange(); } catch (e) { toast(e.message); }
  };
  if (!data) return <p className="hint">Loading…</p>;
  if (!data.bookings.length) return <div className="empty"><p>No bookings yet. Customers book from your restaurant page.</p></div>;
  return (
    <div className="table-wrap">
      <table className="table">
        <thead><tr><th>When</th><th>Kind</th><th>Guests</th><th>Name</th><th>Note</th><th>Status</th><th /></tr></thead>
        <tbody>
          {data.bookings.map((b) => (
            <tr key={b.code}>
              <td>{niceDate(b.date)}, {b.time}</td>
              <td>{b.kind === "table" ? "Table" : "Event"}</td>
              <td>{b.guests}</td>
              <td>{b.name}<br /><a href={`tel:${b.phone}`}>{b.phone}</a></td>
              <td className="muted">{b.note}</td>
              <td><span className={"st st--" + b.status}>{BOOKING_STATUS[b.status]}</span></td>
              <td className="nowrap">
                {b.status === "pending" && <><button className="btn btn--sm btn--pepper" onClick={() => move(b.code, "confirmed")}>Confirm</button> <button className="btn btn--sm btn--outline" onClick={() => move(b.code, "declined")}>Decline</button></>}
                {b.status === "confirmed" && <><button className="btn btn--sm btn--dark" onClick={() => move(b.code, "completed")}>Done</button> <button className="linkbtn" onClick={() => move(b.code, "cancelled")}>Cancel</button></>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Settings({ r, onSaved }) {
  const [f, setF] = useState({
    name: r.name, tagline: r.tagline, emoji: r.emoji, area: r.area, address: r.address, phone: r.phone,
    open_time: r.open_time, close_time: r.close_time, is_open: r.is_open, accepts_bookings: r.accepts_bookings,
    delivery_fee: r.delivery_fee, min_order: r.min_order, eta_min: r.eta_min, eta_max: r.eta_max, tables: r.tables,
  });
  const set = (k, num) => (e) => setF({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : num ? Number(e.target.value) : e.target.value });
  const save = async (e) => {
    e.preventDefault();
    try { await api("/vendor/restaurant", { method: "PATCH", body: f }); toast("Settings saved"); onSaved(); } catch (e2) { toast(e2.message); }
  };
  return (
    <form className="card stack settings" onSubmit={save}>
      <label className="switch switch--big"><input type="checkbox" checked={f.is_open} onChange={set("is_open")} /><span>{f.is_open ? "Taking orders" : "Paused: not taking orders"}</span></label>
      <div className="row3">
        <label className="field"><span>Picture</span><input value={f.emoji} onChange={set("emoji")} maxLength={8} /></label>
        <label className="field"><span>Name</span><input value={f.name} onChange={set("name")} /></label>
        <label className="field"><span>Phone</span><input value={f.phone} onChange={set("phone")} /></label>
      </div>
      <label className="field"><span>Short description</span><input value={f.tagline} onChange={set("tagline")} /></label>
      <div className="row2">
        <label className="field"><span>Area</span><input value={f.area} onChange={set("area")} /></label>
        <label className="field"><span>Address</span><input value={f.address} onChange={set("address")} /></label>
      </div>
      <div className="row3">
        <label className="field"><span>Opens</span><input type="time" value={f.open_time} onChange={set("open_time")} /></label>
        <label className="field"><span>Closes</span><input type="time" value={f.close_time} onChange={set("close_time")} /></label>
        <label className="field"><span>Tables</span><input type="number" min="0" value={f.tables} onChange={set("tables", 1)} /></label>
      </div>
      <div className="row3">
        <label className="field"><span>Delivery fee (₦)</span><input type="number" min="0" value={f.delivery_fee} onChange={set("delivery_fee", 1)} /></label>
        <label className="field"><span>Minimum order (₦)</span><input type="number" min="0" value={f.min_order} onChange={set("min_order", 1)} /></label>
        <label className="field"><span>Delivery time (min)</span>
          <span className="pair"><input type="number" aria-label="From" value={f.eta_min} onChange={set("eta_min", 1)} /><input type="number" aria-label="To" value={f.eta_max} onChange={set("eta_max", 1)} /></span>
        </label>
      </div>
      <label className="check"><input type="checkbox" checked={f.accepts_bookings} onChange={set("accepts_bookings")} /> Take table and event bookings</label>
      <button className="btn btn--dark">Save settings</button>
    </form>
  );
}
