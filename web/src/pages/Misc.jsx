import { useEffect } from "react";
import { useStore, session, navigate, Link } from "../lib.jsx";

// Shows children only to the right kind of account.
export function Gate({ role, children }) {
  const s = useStore(session);
  useEffect(() => { if (!s) navigate("/login?next=" + encodeURIComponent(location.pathname), { replace: true }); }, [s]);
  if (!s) return null;
  if (s.user.role !== role)
    return (
      <div className="wrap section narrow empty">
        <h1>This page is for {role === "vendor" ? "restaurants" : role === "rider" ? "riders" : "admins"}</h1>
        <p>You're logged in as {s.user.email}.</p>
        <Link className="btn btn--dark" to="/">Go to the home page</Link>
      </div>
    );
  return children(s.user);
}

export function Dash({ title, tabs, tab, setTab, aside, children }) {
  return (
    <div className="wrap section dash">
      <div className="dash__head">
        <h1>{title}</h1>
        {aside}
      </div>
      {tabs && (
        <div className="tabs" role="tablist">
          {tabs.map(([k, label]) => (
            <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{label}</button>
          ))}
        </div>
      )}
      {children}
    </div>
  );
}

export function Partner() {
  return (
    <div className="wrap section narrow prose">
      <h1>Sell and deliver with Quick Snacks</h1>
      <h2>For restaurants and home kitchens</h2>
      <ol>
        <li>Create a restaurant account and add your menu with prices.</li>
        <li>We check your kitchen and switch your page on.</li>
        <li>Orders arrive on your dashboard with a sound. Accept, cook, and mark the food ready.</li>
        <li>Turn on table and event bookings if you have space or do catering.</li>
      </ol>
      <p><Link className="btn btn--pepper" to="/signup?as=vendor">Add your restaurant</Link></p>
      <h2>For riders</h2>
      <p>Sign up, and we'll call you to check your bike papers and ID. Once approved, take any delivery waiting near you and keep the delivery fee.</p>
      <p><Link className="btn btn--dark" to="/signup?as=rider">Ride with us</Link></p>
    </div>
  );
}

export function NotFound() {
  return (
    <div className="wrap section narrow empty">
      <h1>This page isn't on the menu</h1>
      <Link className="btn btn--pepper" to="/">Go to restaurants</Link>
    </div>
  );
}
