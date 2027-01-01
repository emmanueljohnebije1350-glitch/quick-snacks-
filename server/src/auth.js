// Passwords (scrypt) and sign-in sessions (random token, only its hash is stored).
import { randomBytes, scryptSync, timingSafeEqual, createHash } from "node:crypto";

const SESSION_DAYS = 30;

export function hashPassword(pw) {
  const salt = randomBytes(16);
  const key = scryptSync(pw, salt, 32);
  return `s1$${salt.toString("hex")}$${key.toString("hex")}`;
}

export function checkPassword(pw, stored) {
  const [v, saltHex, keyHex] = String(stored).split("$");
  if (v !== "s1" || !saltHex || !keyHex) return false;
  const key = scryptSync(pw, Buffer.from(saltHex, "hex"), 32);
  const want = Buffer.from(keyHex, "hex");
  return want.length === key.length && timingSafeEqual(key, want);
}

const sha = (t) => createHash("sha256").update(t).digest("hex");

export function newSession(db, userId) {
  const token = randomBytes(32).toString("base64url");
  const expires = new Date(Date.now() + SESSION_DAYS * 864e5).toISOString();
  db.prepare("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)").run(sha(token), userId, expires);
  return token;
}

export function endSession(db, token) {
  if (token) db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(sha(token));
}

export function userFromToken(db, token) {
  if (!token) return null;
  const row = db
    .prepare(
      `SELECT u.id, u.name, u.email, u.phone, u.role, u.status, u.address, s.expires_at
       FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?`
    )
    .get(sha(token));
  if (!row) return null;
  if (row.expires_at < new Date().toISOString()) {
    endSession(db, token);
    return null;
  }
  delete row.expires_at;
  return row;
}

// Simple in-memory limit: at most `max` hits per key in `ms`.
export function limiter(max, ms) {
  const hits = new Map();
  return (key) => {
    const now = Date.now();
    const list = (hits.get(key) || []).filter((t) => now - t < ms);
    if (list.length >= max) {
      hits.set(key, list);
      return false;
    }
    list.push(now);
    hits.set(key, list);
    if (hits.size > 5000) for (const [k, v] of hits) if (!v.some((t) => now - t < ms)) hits.delete(k);
    return true;
  };
}
