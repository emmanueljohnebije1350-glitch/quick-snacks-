import { useState } from "react";
import { api, session, navigate, Link } from "../lib.jsx";

const CATEGORIES = ["Burgers & fries", "Rice & stews", "Grills & suya", "Small chops", "Shawarma & wraps", "Pastries", "Soups & swallow", "Drinks"];

export default function Auth({ mode }) {
  const params = new URLSearchParams(location.search);
  const next = params.get("next") || "";
  const [role, setRole] = useState(["vendor", "rider"].includes(params.get("as")) ? params.get("as") : "customer");
  const [f, setF] = useState({ name: "", email: "", phone: "", password: "", restaurant_name: "", category: CATEGORIES[0], area: "", address: "" });
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [show, setShow] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    try {
      const out = mode === "login"
        ? await api("/auth/login", { method: "POST", body: { email: f.email, password: f.password } })
        : await api("/auth/signup", { method: "POST", body: { ...f, role } });
      session.set({ token: out.token, user: out.user });
      const home = { vendor: "/vendor", rider: "/rider", admin: "/admin" }[out.user.role];
      navigate(next && next.startsWith("/") && !next.startsWith("//") ? next : home || "/", { replace: true });
    } catch (e2) {
      setErr(e2.message);
      setBusy(false);
    }
  }

  const login = mode === "login";
  return (
    <div className="wrap section auth">
      <h1>{login ? "Log in" : role === "vendor" ? "Add your restaurant" : role === "rider" ? "Ride with Quick Snacks" : "Create your account"}</h1>
      {!login && (
        <div className="seg seg--3" role="radiogroup" aria-label="Account type">
          <button type="button" role="radio" aria-checked={role === "customer"} onClick={() => setRole("customer")}>I'm ordering</button>
          <button type="button" role="radio" aria-checked={role === "vendor"} onClick={() => setRole("vendor")}>I own a kitchen</button>
          <button type="button" role="radio" aria-checked={role === "rider"} onClick={() => setRole("rider")}>I deliver</button>
        </div>
      )}
      <form onSubmit={submit} className="stack">
        {!login && <label className="field"><span>Your name</span><input value={f.name} onChange={set("name")} autoComplete="name" required /></label>}
        <label className="field"><span>Email</span><input type="email" value={f.email} onChange={set("email")} autoComplete="email" required /></label>
        {!login && <label className="field"><span>Phone</span><input type="tel" value={f.phone} onChange={set("phone")} autoComplete="tel" placeholder="0803 000 0000" required /></label>}
        <label className="field">
          <span>Password</span>
          <div className="pw">
            <input type={show ? "text" : "password"} value={f.password} onChange={set("password")} autoComplete={login ? "current-password" : "new-password"} minLength={login ? 1 : 8} required />
            <button type="button" className="linkbtn" onClick={() => setShow(!show)} aria-pressed={show}>{show ? "Hide" : "Show"}</button>
          </div>
          {!login && <small>At least 8 characters.</small>}
        </label>
        {!login && role === "vendor" && (
          <>
            <label className="field"><span>Restaurant name</span><input value={f.restaurant_name} onChange={set("restaurant_name")} required /></label>
            <div className="row2">
              <label className="field"><span>Kind of food</span>
                <select value={f.category} onChange={set("category")}>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select>
              </label>
              <label className="field"><span>Area</span><input value={f.area} onChange={set("area")} placeholder="Yaba, Lekki, Ikeja…" /></label>
            </div>
            <label className="field"><span>Kitchen address</span><input value={f.address} onChange={set("address")} /></label>
            <p className="hint">We check every new restaurant before it shows to customers. You can add your menu straight away.</p>
          </>
        )}
        {!login && role === "rider" && <p className="hint">We'll call you to check your bike papers and ID before your first delivery.</p>}
        {err && <p className="notice notice--bad" role="alert">{err}</p>}
        <button className="btn btn--pepper btn--block" disabled={busy}>{busy ? "Please wait…" : login ? "Log in" : "Create account"}</button>
      </form>
      <p className="auth__switch">
        {login ? <>New here? <Link to={"/signup" + location.search}>Create an account</Link></> : <>Have an account? <Link to={"/login" + (next ? "?next=" + encodeURIComponent(next) : "")}>Log in</Link></>}
      </p>
    </div>
  );
}
