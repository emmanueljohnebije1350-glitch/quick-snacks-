import { useEffect, useMemo, useState } from "react";
import { useApi, Link, naira, useStore, session } from "../lib.jsx";

const PLATE_EMOJI = {
  "Burgers & fries": "🍔", "Rice & stews": "🍛", "Grills & suya": "🍢", "Small chops": "🥟",
  "Shawarma & wraps": "🌯", Pastries: "🥐", "Soups & swallow": "🍲", Drinks: "🥤",
};

export default function Home() {
  const [q, setQ] = useState("");
  const [typed, setTyped] = useState("");
  const [cat, setCat] = useState("");
  const [openOnly, setOpenOnly] = useState(false);
  const s = useStore(session);
  const path = `/restaurants?q=${encodeURIComponent(q)}&category=${encodeURIComponent(cat)}`;
  const { data, error, loading, reload } = useApi(path);
  const all = useApi("/restaurants");

  useEffect(() => {
    const t = setTimeout(() => setQ(typed.trim()), 250);
    return () => clearTimeout(t);
  }, [typed]);
  useEffect(() => {
    if (location.hash) setTimeout(() => document.getElementById(location.hash.slice(1))?.scrollIntoView(), 200);
  }, []);

  const list = useMemo(() => (data?.restaurants || []).filter((r) => !openOnly || r.open_now), [data, openOnly]);
  const bookable = (all.data?.restaurants || []).filter((r) => r.accepts_bookings);
  const cats = all.data?.categories || [];

  return (
    <>
      <section className="hero">
        <div className="wrap">
          <h1 className="hero__title">
            {s?.user ? `${s.user.name.split(" ")[0]}, what are you eating today?` : "Hot food from kitchens near you, at your door fast."}
          </h1>
          <form className="search" role="search" onSubmit={(e) => { e.preventDefault(); setQ(typed.trim()); document.getElementById("list")?.scrollIntoView({ behavior: "smooth" }); }}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" strokeWidth="2.2"/><path d="m20 20-3.5-3.5" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"/></svg>
            <label className="sr" htmlFor="q">Search for food or restaurants</label>
            <input id="q" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Jollof, suya, shawarma, puff-puff…" autoComplete="off" />
            <button className="btn btn--pepper">Find food</button>
          </form>
          <div className="plates" role="group" aria-label="Choose a kind of food">
            {cats.map((c) => (
              <button key={c.category} className="plate" aria-pressed={cat === c.category} onClick={() => setCat(cat === c.category ? "" : c.category)}>
                <span className="plate__dish" aria-hidden="true">{PLATE_EMOJI[c.category] || "🍽️"}</span>
                <span className="plate__name">{c.category}</span>
              </button>
            ))}
          </div>
        </div>
      </section>

      <section className="wrap section" id="list">
        <div className="section__head">
          <h2>{cat || (q ? `Results for “${q}”` : "Restaurants near you")}</h2>
          <label className="switch">
            <input type="checkbox" checked={openOnly} onChange={(e) => setOpenOnly(e.target.checked)} />
            <span>Open now</span>
          </label>
          {(cat || q) && <button className="linkbtn" onClick={() => { setCat(""); setTyped(""); setQ(""); }}>Show all</button>}
        </div>
        {error && <p className="notice notice--bad">{error} <button className="linkbtn" onClick={reload}>Try again</button></p>}
        {loading && !data && <div className="grid">{[0, 1, 2, 3].map((i) => <div key={i} className="rcard rcard--ghost" />)}</div>}
        {data && !list.length && !q && !cat && !openOnly && (
          <div className="empty">
            <p>Kitchens are joining Quick Snacks now. Check back soon.</p>
            <Link className="btn btn--pepper" to="/signup?as=vendor">Own a kitchen? Add your restaurant</Link>
          </div>
        )}
        {data && !list.length && (q || cat || openOnly) && (
          <div className="empty">
            <p>No restaurant matches that{openOnly ? " and is open now" : ""}.</p>
            <button className="btn btn--dark" onClick={() => { setCat(""); setTyped(""); setQ(""); setOpenOnly(false); }}>See every restaurant</button>
          </div>
        )}
        <div className="grid">
          {list.map((r) => <RestaurantCard key={r.id} r={r} />)}
        </div>
      </section>

      <section className="booking-band" id="book">
        <div className="wrap booking-band__in">
          <div>
            <h2>Eat in, or feed the whole party</h2>
            <p>Book a table for up to 20 people, or order catering for birthdays, office days and owambe from 20 to 1,000 guests. The restaurant confirms by phone.</p>
          </div>
          {bookable.length > 0 && <ul className="booklist">
            {bookable.slice(0, 6).map((r) => (
              <li key={r.id}>
                <span className="booklist__emoji" style={{ background: r.color }} aria-hidden="true">{r.emoji}</span>
                <span className="booklist__name">{r.name}<small>{r.area}</small></span>
                <Link className="btn btn--sm btn--light" to={`/book/${r.slug}`}>Book</Link>
              </li>
            ))}
          </ul>}
        </div>
      </section>

      <section className="wrap section steps">
        <h2>How ordering works</h2>
        <ol>
          <li><b>Pick a kitchen and your food.</b> Prices include everything the restaurant charges; you see the delivery fee before you pay.</li>
          <li><b>Pay by card or on delivery.</b> Card payments go through Paystack. Cash and transfer are paid to the rider.</li>
          <li><b>Follow it live.</b> See when the kitchen starts cooking and when the rider leaves, then rate your meal.</li>
        </ol>
      </section>

      <section className="wrap section partner-cta">
        <div className="pcard">
          <h3>Own a kitchen?</h3>
          <p>List your menu, get orders and table bookings, and see your sales each day.</p>
          <Link className="btn btn--pepper" to="/signup?as=vendor">Add your restaurant</Link>
        </div>
        <div className="pcard pcard--green">
          <h3>Have a bike?</h3>
          <p>Deliver for Quick Snacks and keep the delivery fee on every trip you finish.</p>
          <Link className="btn btn--light" to="/signup?as=rider">Ride with us</Link>
        </div>
      </section>
    </>
  );
}

export function RestaurantCard({ r }) {
  return (
    <Link to={`/r/${r.slug}`} className={"rcard" + (r.open_now ? "" : " rcard--closed")}>
      <div className="rcard__art" style={{ "--c": r.color }}>
        <span aria-hidden="true">{r.emoji}</span>
        {!r.open_now && <em>Opens {r.open_time}</em>}
      </div>
      <div className="rcard__body">
        <h3>{r.name}</h3>
        <p>{r.tagline}</p>
        <div className="rcard__meta">
          {r.rating && <span className="stars" aria-label={`Rated ${r.rating} out of 5`}>★ {r.rating} <small>({r.rating_count})</small></span>}
          <span>{r.eta_min}–{r.eta_max} min</span>
          <span>{r.delivery_fee ? `${naira(r.delivery_fee)} delivery` : "Free delivery"}</span>
        </div>
      </div>
    </Link>
  );
}
