import { useEffect, useState } from "react";
import { useApi, api, useStore, session, navigate, Link, niceDate, BOOKING_STATUS } from "../lib.jsx";

const iso = (d) => d.toISOString().slice(0, 10);
const addDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return iso(d); };

export default function Book({ slug }) {
  const s = useStore(session);
  const { data, error } = useApi(`/restaurants/${slug}`);
  const [kind, setKind] = useState("table");
  const [date, setDate] = useState(addDays(0));
  const [slots, setSlots] = useState(null);
  const [time, setTime] = useState("");
  const [guests, setGuests] = useState(2);
  const [name, setName] = useState(s?.user?.name || "");
  const [phone, setPhone] = useState(s?.user?.phone || "");
  const [note, setNote] = useState("");
  const [err, setErr] = useState("");
  const [done, setDone] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (kind === "event") { setGuests((g) => Math.max(g, 20)); setDate((d) => (d < addDays(3) ? addDays(3) : d)); setTime((t) => t || "13:00"); }
    else setGuests((g) => Math.min(g, 20));
  }, [kind]);
  useEffect(() => {
    if (kind !== "table") return;
    setSlots(null);
    setTime("");
    api(`/restaurants/${slug}/slots?date=${date}`).then((o) => setSlots(o.slots), (e) => setErr(e.message));
  }, [slug, date, kind]);

  if (error) return <div className="wrap section empty"><p>{error}</p><Link className="btn btn--dark" to="/">Back</Link></div>;
  if (!data) return <div className="wrap section"><div className="rcard--ghost" style={{ height: 300 }} /></div>;
  const r = data.restaurant;

  if (done)
    return (
      <div className="wrap section narrow">
        <article className="ticket" style={{ "--c": r.color }}>
          <header className="ticket__head">
            <span className="ticket__emoji" aria-hidden="true">{r.emoji}</span>
            <div>
              <p className="ticket__code">Booking {done.code}</p>
              <h1>Request sent</h1>
              <p>{r.name} will call {done.phone} to confirm.</p>
            </div>
          </header>
          <dl className="totals">
            <div><dt>{done.kind === "table" ? "Table for" : "Event for"}</dt><dd>{done.guests} people</dd></div>
            <div><dt>When</dt><dd>{niceDate(done.date)}, {done.time}</dd></div>
            <div><dt>Status</dt><dd>{BOOKING_STATUS[done.status]}</dd></div>
          </dl>
          <div className="ticket__actions">
            <Link className="btn btn--dark" to="/account?tab=bookings">My bookings</Link>
            <Link className="btn btn--outline" to={`/r/${r.slug}`}>See the menu</Link>
          </div>
        </article>
      </div>
    );

  async function submit(e) {
    e.preventDefault();
    if (!s) return navigate(`/login?next=/book/${slug}`);
    setBusy(true);
    setErr("");
    try {
      const out = await api("/bookings", { method: "POST", body: { restaurant_id: r.id, kind, date, time, guests, name, phone, note } });
      setDone(out.booking);
    } catch (e2) { setErr(e2.message); }
    setBusy(false);
  }

  return (
    <div className="wrap section narrow">
      <Link to={`/r/${r.slug}`} className="back back--dark">{r.name}</Link>
      <h1>Book at {r.name}</h1>
      {!r.accepts_bookings ? (
        <p className="notice">{r.name} isn't taking bookings right now. You can still <Link to={`/r/${r.slug}`}>order food</Link>.</p>
      ) : (
        <form onSubmit={submit} className="stack">
          <div className="seg" role="radiogroup" aria-label="Kind of booking">
            <button type="button" role="radio" aria-checked={kind === "table"} onClick={() => setKind("table")}>A table</button>
            <button type="button" role="radio" aria-checked={kind === "event"} onClick={() => setKind("event")}>Event or catering</button>
          </div>
          <p className="hint">{kind === "table" ? `Tables for 1 to 20 people, today up to 60 days ahead. Open ${r.open_time} to ${r.close_time}.` : "For 20 to 1,000 guests. Book at least 3 days ahead; the kitchen will call to agree the menu and price."}</p>

          <div className="row2">
            <label className="field"><span>Date</span>
              <input type="date" value={date} min={kind === "table" ? addDays(0) : addDays(3)} max={kind === "table" ? addDays(60) : addDays(365)} onChange={(e) => setDate(e.target.value)} required />
            </label>
            <label className="field"><span>{kind === "table" ? "People" : "Guests"}</span>
              <input type="number" inputMode="numeric" min={kind === "table" ? 1 : 20} max={kind === "table" ? 20 : 1000} value={guests} onChange={(e) => setGuests(Number(e.target.value))} required />
            </label>
          </div>

          {kind === "table" ? (
            <fieldset className="field">
              <legend>Time</legend>
              {!slots ? <p className="hint">Loading times…</p> : !slots.length ? <p className="hint">No times left on this day. Try another date.</p> : (
                <div className="slots">
                  {slots.map((sl) => (
                    <button type="button" key={sl.time} disabled={!sl.left} aria-pressed={time === sl.time} onClick={() => setTime(sl.time)}>
                      {sl.time}{!sl.left && <small>Full</small>}
                    </button>
                  ))}
                </div>
              )}
            </fieldset>
          ) : (
            <label className="field"><span>Time the food is needed</span>
              <input type="time" value={time} onChange={(e) => setTime(e.target.value)} required />
            </label>
          )}

          <div className="row2">
            <label className="field"><span>Name for the booking</span><input value={name} onChange={(e) => setName(e.target.value)} required /></label>
            <label className="field"><span>Phone</span><input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="0803 000 0000" required /></label>
          </div>
          <label className="field"><span>{kind === "table" ? "Anything we should know? (optional)" : "Tell us about the event (optional)"}</span>
            <textarea rows="3" value={note} onChange={(e) => setNote(e.target.value)} placeholder={kind === "table" ? "Birthday, high chair, outside seat…" : "Birthday at the office, 80 guests, jollof and small chops…"} maxLength={400} />
          </label>
          {err && <p className="notice notice--bad" role="alert">{err}</p>}
          <button className="btn btn--pepper btn--block" disabled={busy || !time}>{busy ? "Sending…" : s ? "Send booking request" : "Log in to book"}</button>
        </form>
      )}
    </div>
  );
}
