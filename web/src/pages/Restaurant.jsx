import { useMemo, useState } from "react";
import { useApi, Link, naira, addToCart, useStore, cart, setQty, session, api, navigate } from "../lib.jsx";
import { toast } from "../App.jsx";

export default function Restaurant({ slug }) {
  const { data, error, loading } = useApi(`/restaurants/${slug}`);
  const c = useStore(cart);
  const s = useStore(session);
  const [fav, setFav] = useState(null);
  const sections = useMemo(() => {
    const m = new Map();
    for (const it of data?.menu || []) m.set(it.section, [...(m.get(it.section) || []), it]);
    return [...m];
  }, [data]);

  if (loading && !data) return <div className="wrap section"><div className="rhead rcard--ghost" /></div>;
  if (error) return <div className="wrap section empty"><p>{error}</p><Link className="btn btn--dark" to="/">Back to restaurants</Link></div>;
  const r = data.restaurant;
  const qtyOf = (id) => (c && c.restaurant.id === r.id ? c.lines.find((l) => l.id === id)?.qty || 0 : 0);
  const isFav = fav ?? r.favourite;
  const popular = (data.menu || []).filter((i) => i.popular && i.available);

  async function toggleFav() {
    if (!s) return navigate(`/login?next=/r/${slug}`);
    try {
      const out = await api(`/favourites/${r.id}`, { method: "POST" });
      setFav(out.favourite);
      toast(out.favourite ? "Saved to your favourites" : "Removed from your favourites");
    } catch (e) { toast(e.message); }
  }

  return (
    <>
      <section className="rhead" style={{ "--c": r.color }}>
        <div className="wrap rhead__in">
          <span className="rhead__emoji" aria-hidden="true">{r.emoji}</span>
          <div className="rhead__text">
            <Link to="/" className="back">All restaurants</Link>
            <h1>{r.name}</h1>
            <p>{r.tagline}</p>
            <ul className="facts">
              {r.rating && <li>★ {r.rating} ({r.rating_count} ratings)</li>}
              <li>{r.eta_min}–{r.eta_max} min</li>
              <li>{naira(r.delivery_fee)} delivery</li>
              <li>Minimum {naira(r.min_order)}</li>
              <li className={r.open_now ? "open" : "closed"}>{r.open_now ? `Open until ${r.close_time}` : `Closed, opens ${r.open_time}`}</li>
            </ul>
            <div className="rhead__actions">
              {r.accepts_bookings && <Link className="btn btn--light" to={`/book/${r.slug}`}>Book a table</Link>}
              <button className="btn btn--outline-light" onClick={toggleFav} aria-pressed={isFav}>{isFav ? "♥ Saved" : "♡ Save"}</button>
            </div>
          </div>
        </div>
      </section>

      <div className="wrap menu-layout">
        <nav className="menu-nav" aria-label="Menu sections">
          {sections.map(([name]) => <a key={name} href={`#s-${name}`} onClick={(e) => { e.preventDefault(); document.getElementById(`s-${name}`)?.scrollIntoView({ behavior: "smooth", block: "start" }); }}>{name}</a>)}
        </nav>
        <div className="menu">
          {!r.open_now && <p className="notice">This kitchen is closed right now. You can look at the menu and order from {r.open_time}.</p>}
          {popular.length > 0 && (
            <section className="menu__sec">
              <h2>Most ordered</h2>
              <div className="popular">
                {popular.map((it) => (
                  <Item key={"p" + it.id} it={it} r={r} qty={qtyOf(it.id)} compact />
                ))}
              </div>
            </section>
          )}
          {sections.map(([name, items]) => (
            <section key={name} className="menu__sec" id={`s-${name}`}>
              <h2>{name}</h2>
              {items.map((it) => <Item key={it.id} it={it} r={r} qty={qtyOf(it.id)} />)}
            </section>
          ))}
          {data.reviews?.length > 0 && (
            <section className="menu__sec">
              <h2>What people say</h2>
              <ul className="reviews">
                {data.reviews.map((v, i) => (
                  <li key={i}><span className="stars">{"★".repeat(v.stars)}</span> “{v.comment}” <small>{v.name.split(" ")[0]}</small></li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </div>
    </>
  );
}

function Item({ it, r, qty, compact }) {
  const add = () => {
    if (addToCart(r, it)) toast(`${it.name} added`);
  };
  return (
    <article className={"item" + (compact ? " item--compact" : "") + (it.available ? "" : " item--out")}>
      <span className="item__emoji" aria-hidden="true">{it.emoji}</span>
      <div className="item__text">
        <h3>{it.name}</h3>
        {!compact && <p>{it.description}</p>}
        <b>{naira(it.price)}</b>
      </div>
      {!it.available ? (
        <span className="tag">Sold out</span>
      ) : qty ? (
        <div className="stepper" aria-label={`${it.name} quantity`}>
          <button onClick={() => setQty(it.id, qty - 1)} aria-label={`One less ${it.name}`}>−</button>
          <span aria-live="polite">{qty}</span>
          <button onClick={add} aria-label={`One more ${it.name}`}>+</button>
        </div>
      ) : (
        <button className="addbtn" onClick={add} aria-label={`Add ${it.name}`}>+</button>
      )}
    </article>
  );
}
