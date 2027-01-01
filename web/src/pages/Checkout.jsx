import { useEffect, useState } from "react";
import { useStore, cart, session, setQty, naira, api, navigate, Link, cartSubtotal } from "../lib.jsx";

export default function Checkout() {
  const c = useStore(cart);
  const s = useStore(session);
  const [type, setType] = useState("delivery");
  const [address, setAddress] = useState(s?.user?.address || "");
  const [phone, setPhone] = useState(s?.user?.phone || "");
  const [note, setNote] = useState("");
  const [promo, setPromo] = useState("");
  const [promoApplied, setPromoApplied] = useState("");
  const [pay, setPay] = useState("cash");
  const [quote, setQuote] = useState(null);
  const [err, setErr] = useState("");
  const [promoErr, setPromoErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [cfg, setCfg] = useState({ paystack: false });

  useEffect(() => { api("/config").then(setCfg, () => {}); }, []);
  useEffect(() => {
    if (s?.user) {
      setAddress((a) => a || s.user.address || "");
      setPhone((p) => p || s.user.phone || "");
    }
  }, [s]);

  const lines = c?.lines || [];
  const body = c && { restaurant_id: c.restaurant.id, items: lines.map((l) => ({ id: l.id, qty: l.qty })), type, promo: promoApplied };
  const key = JSON.stringify(body);
  useEffect(() => {
    if (!body) return;
    let live = true;
    api("/quote", { method: "POST", body }).then(
      (q) => live && (setQuote(q), setErr("")),
      (e) => {
        if (!live) return;
        if (promoApplied) { setPromoApplied(""); setPromoErr(e.message); } else setErr(e.message);
      }
    );
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  if (!c || !lines.length)
    return (
      <div className="wrap section empty">
        <h1>Your cart is empty</h1>
        <p>Pick a restaurant and add something tasty.</p>
        <Link className="btn btn--pepper" to="/">Find food</Link>
      </div>
    );

  const subtotal = cartSubtotal(c);
  const short = quote ? Math.max(0, quote.min_order - subtotal) : 0;

  async function place(e) {
    e.preventDefault();
    if (!s) return navigate("/login?next=/checkout");
    setBusy(true);
    setErr("");
    try {
      const out = await api("/orders", { method: "POST", body: { ...body, address, phone, note, payment_method: pay } });
      cart.set(null);
      if (out.pay_url) location.href = out.pay_url;
      else navigate(`/orders/${out.order.code}?new=1`, { replace: true });
    } catch (e2) {
      setErr(e2.message);
      setBusy(false);
    }
  }

  return (
    <div className="wrap section checkout">
      <form className="checkout__main" onSubmit={place}>
        <h1>Checkout</h1>
        <div className="seg" role="radiogroup" aria-label="Delivery or pickup">
          <button type="button" role="radio" aria-checked={type === "delivery"} onClick={() => setType("delivery")}>Delivery</button>
          <button type="button" role="radio" aria-checked={type === "pickup"} onClick={() => setType("pickup")}>Pickup</button>
        </div>

        {type === "delivery" ? (
          <label className="field">
            <span>Delivery address</span>
            <textarea rows="2" value={address} onChange={(e) => setAddress(e.target.value)} placeholder="House number, street, area, landmark" required minLength={6} />
          </label>
        ) : (
          <p className="notice">You'll collect it from {c.restaurant.name}. We'll show you when it's ready.</p>
        )}
        <label className="field">
          <span>Phone number</span>
          <input type="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="0803 000 0000" required />
        </label>
        <label className="field">
          <span>Note for the kitchen or rider (optional)</span>
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Less pepper, call at the gate…" maxLength={300} />
        </label>

        <fieldset className="field">
          <legend>Payment</legend>
          <label className="radio">
            <input type="radio" name="pay" checked={pay === "cash"} onChange={() => setPay("cash")} />
            <span><b>Pay on {type === "delivery" ? "delivery" : "pickup"}</b><small>Cash or bank transfer</small></span>
          </label>
          <label className={"radio" + (cfg.paystack ? "" : " radio--off")}>
            <input type="radio" name="pay" disabled={!cfg.paystack} checked={pay === "card"} onChange={() => setPay("card")} />
            <span><b>Card, bank or USSD</b><small>{cfg.paystack ? "Secure payment with Paystack" : "Coming soon"}</small></span>
          </label>
        </fieldset>

        {err && <p className="notice notice--bad" role="alert">{err}</p>}
        <button className="btn btn--pepper btn--block" disabled={busy || short > 0 || (quote && !quote.open_now)}>
          {busy ? "Placing order…" : !s ? "Log in to order" : pay === "card" ? `Pay ${naira(quote?.total ?? 0)}` : `Place order, ${naira(quote?.total ?? 0)}`}
        </button>
        {quote && !quote.open_now && <p className="hint">{c.restaurant.name} is closed right now.</p>}
      </form>

      <aside className="summary" aria-label="Order summary">
        <h2><span aria-hidden="true">{c.restaurant.emoji}</span> {c.restaurant.name}</h2>
        <ul className="lines">
          {lines.map((l) => (
            <li key={l.id}>
              <div className="stepper stepper--sm">
                <button type="button" onClick={() => setQty(l.id, l.qty - 1)} aria-label={`One less ${l.name}`}>−</button>
                <span>{l.qty}</span>
                <button type="button" onClick={() => setQty(l.id, Math.min(50, l.qty + 1))} aria-label={`One more ${l.name}`}>+</button>
              </div>
              <span className="lines__name">{l.name}</span>
              <span>{naira(l.price * l.qty)}</span>
            </li>
          ))}
        </ul>
        <Link to={`/r/${c.restaurant.slug}`} className="linkbtn">Add more items</Link>
        <form className="promo" onSubmit={(e) => { e.preventDefault(); setPromoErr(""); setPromoApplied(promo.trim().toUpperCase()); }}>
          <label className="sr" htmlFor="promo">Promo code</label>
          <input id="promo" value={promo} onChange={(e) => setPromo(e.target.value)} placeholder="Promo code" />
          <button className="btn btn--sm btn--dark" disabled={!promo.trim()}>Apply</button>
        </form>
        {promoErr && <p className="notice notice--bad" role="alert">{promoErr}</p>}
        {quote && (
          <dl className="totals">
            <div><dt>Food</dt><dd>{naira(quote.subtotal)}</dd></div>
            {type === "delivery" && <div><dt>Delivery</dt><dd>{naira(quote.delivery_fee)}</dd></div>}
            <div><dt>Service fee</dt><dd>{naira(quote.service_fee)}</dd></div>
            {quote.discount > 0 && <div className="good"><dt>{quote.promo_code}</dt><dd>−{naira(quote.discount)}</dd></div>}
            <div className="totals__sum"><dt>Total</dt><dd>{naira(quote.total)}</dd></div>
          </dl>
        )}
        {short > 0 && <p className="notice">Add {naira(short)} more to reach this kitchen's minimum order.</p>}
      </aside>
    </div>
  );
}
