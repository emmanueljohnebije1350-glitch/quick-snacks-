import { useCallback, useEffect, useState } from "react";
import { api, usePoll, naira, STATUS } from "../lib.jsx";
import { Gate, Dash } from "./Misc.jsx";
import { toast } from "../App.jsx";

export default function Rider() {
  return <Gate role="rider">{(user) => user.status === "pending" ? <Waiting /> : <RiderDash />}</Gate>;
}

function Waiting() {
  return (
    <div className="wrap section narrow empty">
      <h1>Thanks for signing up</h1>
      <p>We'll call you to check your bike papers and ID. Deliveries show here once your account is approved.</p>
    </div>
  );
}

function RiderDash() {
  const [data, setData] = useState(null);
  const load = useCallback(() => api("/rider/jobs").then(setData, (e) => toast(e.message)), []);
  useEffect(() => { load(); }, [load]);
  usePoll(load, 8000);

  const act = async (path, msg) => {
    try { await api(path, { method: "POST", body: path.endsWith("/status") ? undefined : undefined }); toast(msg); load(); } catch (e) { toast(e.message); }
  };
  const step = async (code, status) => {
    try { await api(`/rider/jobs/${code}/status`, { method: "POST", body: { status } }); toast(status === "delivered" ? "Delivered. Well done!" : "Picked up"); load(); }
    catch (e) { toast(e.message); }
  };

  return (
    <Dash
      title="Deliveries"
      aside={data && (
        <div className="kpis">
          <div><small>Delivered</small><b>{data.delivered}</b></div>
          <div><small>Fees earned</small><b>{naira(data.earned)}</b></div>
        </div>
      )}
    >
      {!data ? <p className="hint">Loading…</p> : (
        <>
          <h2>My deliveries</h2>
          {!data.mine.length && <p className="hint">You have no delivery right now. Take one below.</p>}
          <div className="kanban">
            {data.mine.map((o) => (
              <article key={o.code} className="ocard">
                <header><b>{o.code}</b><span className={"st st--" + o.status}>{STATUS[o.status]}</span></header>
                <p><b>Collect from</b> {o.restaurant.name}<br /><small>{o.restaurant.address}</small></p>
                <p><b>Deliver to</b> {o.customer_name}<br /><small>{o.address}</small></p>
                {o.note && <p className="ocard__note">“{o.note}”</p>}
                <p className="ocard__sum">{o.payment_method === "cash" && o.payment_status !== "paid" ? `Collect ${naira(o.total)} from the customer` : "Already paid"}. Your fee: {naira(o.delivery_fee)}</p>
                <div className="ocard__actions">
                  {o.status === "ready" && <button className="btn btn--sm btn--pepper" onClick={() => step(o.code, "picked_up")}>I've picked it up</button>}
                  {o.status === "picked_up" && <button className="btn btn--sm btn--pepper" onClick={() => step(o.code, "delivered")}>Delivered</button>}
                  {["accepted", "preparing"].includes(o.status) && <span className="hint">The kitchen is still cooking.</span>}
                  <a className="btn btn--sm btn--outline" href={`tel:${o.phone}`}>Call customer</a>
                  {o.restaurant.phone && <a className="btn btn--sm btn--outline" href={`tel:${o.restaurant.phone}`}>Call kitchen</a>}
                </div>
              </article>
            ))}
          </div>

          <h2>Waiting for a rider</h2>
          {!data.open.length && <p className="hint">No deliveries waiting. This list refreshes by itself.</p>}
          <div className="kanban">
            {data.open.map((o) => (
              <article key={o.code} className="ocard">
                <header><b>{o.restaurant.name}</b><span className={"st st--" + o.status}>{STATUS[o.status]}</span></header>
                <p><small>{o.restaurant.address}</small></p>
                <p>To: <small>{o.address}</small></p>
                <p className="ocard__sum">Your fee: {naira(o.delivery_fee)}</p>
                <div className="ocard__actions">
                  <button className="btn btn--sm btn--dark" onClick={() => act(`/rider/jobs/${o.code}/claim`, "Delivery is yours")}>Take this delivery</button>
                </div>
              </article>
            ))}
          </div>
        </>
      )}
    </Dash>
  );
}
