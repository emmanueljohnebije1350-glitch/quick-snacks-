import { useCallback, useEffect, useState } from "react";
import { api, naira, STATUS, usePoll, Link, when, useStore, session, navigate } from "../lib.jsx";
import { toast } from "../App.jsx";

const STEP_WORDS = {
  placed: "Order sent", accepted: "Accepted", preparing: "Cooking", ready: "Ready",
  picked_up: "On the way", delivered: "Delivered", collected: "Collected",
};

export default function Order({ code }) {
  const s = useStore(session);
  const [o, setO] = useState(null);
  const [err, setErr] = useState("");
  const params = new URLSearchParams(location.search);

  const load = useCallback(async () => {
    try {
      const paid = params.get("paid") || params.get("reference");
      const out = paid
        ? await api(`/orders/${code}/verify-payment`, { method: "POST" })
        : await api(`/orders/${code}`);
      setO(out.order);
    } catch (e) { setErr(e.message); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code]);
  useEffect(() => {
    if (!s) navigate(`/login?next=/orders/${code}`, { replace: true });
    else load();
  }, [s, code, load]);
  usePoll(load, 6000);

  if (err) return <div className="wrap section empty"><p>{err}</p><Link className="btn btn--dark" to="/account">My orders</Link></div>;
  if (!o) return <div className="wrap section"><div className="ticket rcard--ghost" style={{ height: 320 }} /></div>;

  const stopped = ["cancelled", "rejected"].includes(o.status);
  const at = o.flow.indexOf(o.status);
  const finished = ["delivered", "collected"].includes(o.status);

  async function cancel() {
    if (!confirm("Cancel this order?")) return;
    try { setO((await api(`/orders/${o.code}/cancel`, { method: "POST" })).order); toast("Order cancelled"); }
    catch (e) { toast(e.message); }
  }

  return (
    <div className="wrap section order">
      {params.get("new") && !stopped && <p className="notice notice--good" role="status">Order placed. {o.restaurant.name} has it now.</p>}
      <article className="ticket" style={{ "--c": o.restaurant.color }}>
        <header className="ticket__head">
          <span className="ticket__emoji" aria-hidden="true">{o.restaurant.emoji}</span>
          <div>
            <p className="ticket__code">Order {o.code}</p>
            <h1 aria-live="polite">{STATUS[o.status]}</h1>
            <p>{o.restaurant.name}, {o.type === "delivery" ? "delivery" : "pickup"}</p>
          </div>
        </header>

        {o.status === "awaiting_payment" && (
          <p className="notice">We haven't received your card payment yet. If you paid, this updates within a minute.</p>
        )}

        {!stopped && o.status !== "awaiting_payment" && (
          <ol className="track" aria-label="Progress">
            {o.flow.map((st, i) => (
              <li key={st} data-state={i < at ? "done" : i === at ? "now" : "next"}>
                <span className="track__dot" aria-hidden="true" />
                <span>{STEP_WORDS[st]}</span>
                {i === at && <span className="sr">(current step)</span>}
              </li>
            ))}
          </ol>
        )}
        {stopped && <p className="notice notice--bad">{o.events.at(-1)?.note || STATUS[o.status]}{o.payment_status === "refund_due" && ". Your card payment will be refunded."}</p>}

        {o.rider && o.type === "delivery" && !finished && (
          <div className="rider">
            <span aria-hidden="true">🛵</span>
            <div><b>{o.rider.name}</b> is your rider</div>
            {o.rider.phone && <a className="btn btn--sm btn--dark" href={`tel:${o.rider.phone}`}>Call</a>}
          </div>
        )}

        <div className="ticket__tear" aria-hidden="true" />
        <ul className="lines lines--plain">
          {o.items.map((l, i) => <li key={i}><span>{l.qty}×</span><span className="lines__name">{l.name}</span><span>{naira(l.price * l.qty)}</span></li>)}
        </ul>
        <dl className="totals">
          <div><dt>Food</dt><dd>{naira(o.subtotal)}</dd></div>
          {o.delivery_fee > 0 && <div><dt>Delivery</dt><dd>{naira(o.delivery_fee)}</dd></div>}
          <div><dt>Service fee</dt><dd>{naira(o.service_fee)}</dd></div>
          {o.discount > 0 && <div className="good"><dt>{o.promo_code}</dt><dd>−{naira(o.discount)}</dd></div>}
          <div className="totals__sum"><dt>Total</dt><dd>{naira(o.total)}</dd></div>
        </dl>
        <p className="hint">
          {o.payment_method === "card" ? "Card" : "Pay on " + o.type} ({o.payment_status.replace("_", " ")}). Placed {when(o.created_at)}.
          {o.address && <> Delivering to {o.address}.</>}
        </p>
        <div className="ticket__actions">
          {["placed", "awaiting_payment"].includes(o.status) && <button className="btn btn--outline" onClick={cancel}>Cancel order</button>}
          {o.restaurant.phone && <a className="btn btn--outline" href={`tel:${o.restaurant.phone}`}>Call the restaurant</a>}
          <Link className="btn btn--dark" to={`/r/${o.restaurant.slug}`}>Order again</Link>
        </div>
      </article>

      {finished && !o.review && <Rate code={o.code} onDone={setO} />}
      {o.review && <p className="notice notice--good">You rated this {"★".repeat(o.review.stars)}. Thank you.</p>}
    </div>
  );
}

function Rate({ code, onDone }) {
  const [stars, setStars] = useState(0);
  const [comment, setComment] = useState("");
  const [err, setErr] = useState("");
  async function send(e) {
    e.preventDefault();
    try {
      await api(`/orders/${code}/review`, { method: "POST", body: { stars, comment } });
      onDone((await api(`/orders/${code}`)).order);
      toast("Thanks for rating");
    } catch (e2) { setErr(e2.message); }
  }
  return (
    <form className="rate" onSubmit={send}>
      <h2>How was it?</h2>
      <div className="rate__stars" role="radiogroup" aria-label="Stars">
        {[1, 2, 3, 4, 5].map((n) => (
          <button type="button" key={n} role="radio" aria-checked={stars === n} aria-label={`${n} star${n > 1 ? "s" : ""}`} className={n <= stars ? "on" : ""} onClick={() => setStars(n)}>★</button>
        ))}
      </div>
      <input value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Tell others what you liked (optional)" maxLength={400} />
      {err && <p className="notice notice--bad">{err}</p>}
      <button className="btn btn--pepper" disabled={!stars}>Send rating</button>
    </form>
  );
}
