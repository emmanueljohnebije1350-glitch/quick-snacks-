// Shared helpers: API calls, a tiny router, the signed-in user and the cart.
import { useEffect, useState, useSyncExternalStore, useCallback } from "react";

const API = (import.meta.env.VITE_API_URL || "").replace(/\/$/, "");

export const naira = (n) => "₦" + Number(n || 0).toLocaleString("en-NG");

// ---------- small store ----------
function store(key, initial) {
  let value = initial;
  try {
    const saved = localStorage.getItem(key);
    if (saved) value = JSON.parse(saved);
  } catch { /* ignore */ }
  const subs = new Set();
  return {
    get: () => value,
    set(next) {
      value = typeof next === "function" ? next(value) : next;
      try {
        if (value == null) localStorage.removeItem(key);
        else localStorage.setItem(key, JSON.stringify(value));
      } catch { /* ignore */ }
      subs.forEach((f) => f());
    },
    subscribe(f) {
      subs.add(f);
      return () => subs.delete(f);
    },
  };
}
export const session = store("qs.session", null); // { token, user }
export const cart = store("qs.cart", null); // { restaurant: {...}, lines: [{id,name,price,qty,emoji}] }
export const useStore = (s) => useSyncExternalStore(s.subscribe, s.get);

// ---------- API ----------
export async function api(path, { method = "GET", body } = {}) {
  const token = session.get()?.token;
  let r;
  try {
    r = await fetch(API + "/api" + path, {
      method,
      headers: { ...(body ? { "Content-Type": "application/json" } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error("No connection. Check your internet and try again.");
  }
  const data = await r.json().catch(() => ({}));
  if (r.status === 401 && token && path !== "/auth/login") session.set(null);
  if (!r.ok) throw new Error(data.error || "Something went wrong. Try again.");
  return data;
}

// Loads data for a screen; reload() fetches again.
export function useApi(path, deps = []) {
  const [state, setState] = useState({ data: null, error: null, loading: true });
  const load = useCallback(() => {
    if (!path) return;
    setState((s) => ({ ...s, loading: true }));
    api(path).then(
      (data) => setState({ data, error: null, loading: false }),
      (e) => setState({ data: null, error: e.message, loading: false })
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, ...deps]);
  useEffect(load, [load]);
  return { ...state, reload: load };
}

// Calls fn every ms while the screen is open (order tracking, dashboards).
export function usePoll(fn, ms) {
  useEffect(() => {
    const t = setInterval(() => document.visibilityState === "visible" && fn(), ms);
    return () => clearInterval(t);
  }, [fn, ms]);
}

// ---------- router ----------
const routeSubs = new Set();
export function navigate(to, { replace } = {}) {
  if (replace) history.replaceState(null, "", to);
  else history.pushState(null, "", to);
  routeSubs.forEach((f) => f());
  const hash = to.split("#")[1];
  if (hash) setTimeout(() => document.getElementById(hash)?.scrollIntoView({ behavior: "smooth" }), 60);
  else window.scrollTo(0, 0);
}
window.addEventListener("popstate", () => routeSubs.forEach((f) => f()));
export const useLocation = () =>
  useSyncExternalStore(
    (f) => (routeSubs.add(f), () => routeSubs.delete(f)),
    () => location.pathname + location.search
  );

export function Link({ to, children, ...rest }) {
  return (
    <a
      href={to}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
        e.preventDefault();
        navigate(to);
      }}
      {...rest}
    >
      {children}
    </a>
  );
}

// ---------- cart ----------
export function addToCart(restaurant, item) {
  const c = cart.get();
  if (c && c.restaurant.id !== restaurant.id && c.lines.length) {
    if (!confirm(`Your cart has food from ${c.restaurant.name}. Start a new cart from ${restaurant.name}?`)) return false;
  }
  const base = c && c.restaurant.id === restaurant.id ? c : { restaurant: pickR(restaurant), lines: [] };
  const lines = base.lines.some((l) => l.id === item.id)
    ? base.lines.map((l) => (l.id === item.id ? { ...l, qty: Math.min(50, l.qty + 1) } : l))
    : [...base.lines, { id: item.id, name: item.name, price: item.price, emoji: item.emoji, qty: 1 }];
  cart.set({ ...base, lines });
  return true;
}
const pickR = (r) => ({ id: r.id, name: r.name, slug: r.slug, emoji: r.emoji, color: r.color, delivery_fee: r.delivery_fee, min_order: r.min_order });
export function setQty(id, qty) {
  cart.set((c) => {
    if (!c) return c;
    const lines = c.lines.map((l) => (l.id === id ? { ...l, qty } : l)).filter((l) => l.qty > 0);
    return lines.length ? { ...c, lines } : null;
  });
}
export const cartCount = (c) => (c ? c.lines.reduce((s, l) => s + l.qty, 0) : 0);
export const cartSubtotal = (c) => (c ? c.lines.reduce((s, l) => s + l.qty * l.price, 0) : 0);

// ---------- words ----------
export const STATUS = {
  awaiting_payment: "Waiting for payment",
  placed: "Sent to the restaurant",
  accepted: "Restaurant accepted",
  preparing: "Being prepared",
  ready: "Ready",
  picked_up: "Rider is on the way",
  delivered: "Delivered",
  collected: "Collected",
  cancelled: "Cancelled",
  rejected: "Restaurant couldn't take it",
};
export const BOOKING_STATUS = {
  pending: "Waiting for the restaurant",
  confirmed: "Confirmed",
  declined: "Declined",
  cancelled: "Cancelled",
  completed: "Completed",
};
export const when = (iso) =>
  new Date(iso.replace(" ", "T") + (iso.includes("Z") ? "" : "Z")).toLocaleString("en-NG", {
    day: "numeric", month: "short", hour: "numeric", minute: "2-digit",
  });
export const niceDate = (d) => new Date(d + "T12:00:00").toLocaleDateString("en-NG", { weekday: "short", day: "numeric", month: "short" });
