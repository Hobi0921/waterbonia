// Accounts and sessions. Passwords are stored as salted scrypt hashes; a session cookie holds a random
// token and the database keeps only its hash, so a leaked database cannot be replayed as a login.
import { scrypt, scryptSync, randomBytes, timingSafeEqual, createHash } from 'node:crypto';
import { tx } from './db.js';
import { HttpError, bad, conflict, forbidden, notFound, iso, now, str, int, phone, oneOf } from './lib.js';

const SESSION_DAYS = 7;
export const COOKIE = 'wb_session';

export function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, 64);
  return `scrypt:${salt.toString('hex')}:${hash.toString('hex')}`;
}
export function checkPassword(password, stored) {
  const [, saltHex, hashHex] = stored.split(':');
  const expected = Buffer.from(hashHex, 'hex');
  const actual = scryptSync(password, Buffer.from(saltHex, 'hex'), expected.length);
  return timingSafeEqual(actual, expected);
}
// Sign-in hashes off the main thread, so a burst of attempts cannot hold up everybody else's requests.
export function checkPasswordAsync(password, stored) {
  const [, saltHex, hashHex] = stored.split(':');
  const expected = Buffer.from(hashHex, 'hex');
  return new Promise((resolve, reject) => {
    scrypt(password, Buffer.from(saltHex, 'hex'), expected.length, (err, actual) => (err ? reject(err) : resolve(timingSafeEqual(actual, expected))));
  });
}
// Verified against when the username does not exist, so both answers take the same time.
const DUMMY_HASH = hashPassword(randomBytes(16).toString('hex'));
const tokenHash = (token) => createHash('sha256').update(token).digest('hex');

function readPassword(value, name = 'Password') {
  if (typeof value !== 'string') throw bad(`${name} is required.`);
  if (value.length < 8) throw bad(`${name} must be at least 8 characters.`);
  if (value.length > 200) throw bad(`${name} is too long.`);
  return value;
}
function readUsername(value) {
  const name = str(value, 'Username', { min: 3, max: 40 });
  if (!/^[a-zA-Z0-9._-]+$/.test(name)) throw bad('Username can only use letters, numbers, dots, dashes and underscores.');
  return name;
}

// A small in-memory limiter: enough to slow password guessing on a single-server deployment.
class Limiter {
  constructor(max, windowMs) { this.max = max; this.windowMs = windowMs; this.hits = new Map(); }
  blocked(key) {
    const e = this.hits.get(key);
    if (!e) return false;
    if (Date.now() - e.first > this.windowMs) { this.hits.delete(key); return false; }
    return e.count >= this.max;
  }
  hit(key) {
    const e = this.hits.get(key);
    if (!e || Date.now() - e.first > this.windowMs) this.hits.set(key, { first: Date.now(), count: 1 });
    else e.count += 1;
    if (this.hits.size > 10000) this.trim();
  }
  // Drops what has expired, then the oldest. Never everything at once: that would hand a flood of made-up names a clean slate.
  trim() {
    const cutoff = Date.now() - this.windowMs;
    for (const [k, e] of this.hits) if (e.first < cutoff) this.hits.delete(k);
    for (const k of this.hits.keys()) { if (this.hits.size <= 8000) break; this.hits.delete(k); }
  }
  clear(key) { this.hits.delete(key); }
}

export function createAuth(db) {
  const q = (sql) => db.prepare(sql);
  // Three counts of failed sign-ins: one connection on one account, one connection on any account,
  // and one account from any connection.
  const loginLimit = new Limiter(8, 15 * 60 * 1000);
  const ipLimit = new Limiter(40, 15 * 60 * 1000);
  const accountLimit = new Limiter(25, 15 * 60 * 1000);
  const MAX_CHECKS = 8; // password checks in flight at once
  let checking = 0;
  const registerLimit = new Limiter(20, 60 * 60 * 1000);

  function startSession(userId) {
    const token = randomBytes(32).toString('base64url');
    const expires = new Date(now().getTime() + SESSION_DAYS * 86400000).toISOString();
    q('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?,?,?)').run(tokenHash(token), userId, expires);
    q('DELETE FROM sessions WHERE expires_at < ?').run(iso());
    return { token, maxAge: SESSION_DAYS * 86400000 };
  }

  function userFromToken(token) {
    if (!token) return null;
    const row = q(`SELECT u.id, u.username, u.full_name, u.phone, u.role, u.must_change_password FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ? AND s.expires_at > ? AND u.active = 1`).get(tokenHash(token), iso());
    if (!row) return null;
    const { must_change_password: mustChange, ...user } = row;
    return { ...user, must_change: !!mustChange };
  }

  async function login(body, ip) {
    const username = typeof body.username === 'string' ? body.username.trim().toLowerCase().slice(0, 40) : '';
    const password = typeof body.password === 'string' ? body.password.slice(0, 200) : '';
    const key = `${ip}|${username}`;
    if (loginLimit.blocked(key) || ipLimit.blocked(ip) || accountLimit.blocked(username)) {
      throw new HttpError(429, 'too_many_attempts', 'Too many attempts. Wait 15 minutes and try again.');
    }
    if (checking >= MAX_CHECKS) throw new HttpError(503, 'busy', 'Sign-in is busy. Try again in a moment.');
    const user = q('SELECT * FROM users WHERE username = ? AND active = 1').get(username);
    let ok;
    checking += 1;
    try { ok = await checkPasswordAsync(password, user ? user.password_hash : DUMMY_HASH); } finally { checking -= 1; }
    if (!user || !ok) {
      loginLimit.hit(key);
      ipLimit.hit(ip);
      accountLimit.hit(username);
      throw new HttpError(401, 'bad_credentials', 'That username and password do not match.');
    }
    loginLimit.clear(key);
    accountLimit.clear(username);
    return startSession(user.id);
  }

  function logout(token) {
    if (token) q('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash(token));
  }

  // Sign-up only ever creates a customer. Staff accounts are made by the manager.
  function register(body, ip) {
    if (registerLimit.blocked(ip)) throw new HttpError(429, 'too_many_attempts', 'Too many sign-ups from this connection. Try again later.');
    const name = str(body.full_name, 'Full name', { max: 80 });
    const tel = phone(body.phone);
    const username = readUsername(body.username);
    const password = readPassword(body.password);
    if (q('SELECT id FROM users WHERE username = ?').get(username)) throw conflict('username_taken', 'That username is taken.');
    registerLimit.hit(ip);
    const hash = hashPassword(password);
    const userId = tx(db, () => {
      const { lastInsertRowid } = q(`INSERT INTO users (username, password_hash, full_name, phone, role, created_at) VALUES (?,?,?,?,'customer',?)`).run(username, hash, name, tel, iso());
      const id = Number(lastInsertRowid);
      q('INSERT INTO customers (user_id, name, phone, created_at) VALUES (?,?,?,?)').run(id, name, tel, iso());
      return id;
    });
    return startSession(userId);
  }

  function changePassword(user, body = {}) {
    const row = q('SELECT password_hash FROM users WHERE id = ?').get(user.id);
    if (typeof body.current !== 'string' || !checkPassword(body.current, row.password_hash)) throw bad('Your current password is not right.');
    const next = readPassword(body.next, 'New password');
    if (next === body.current) throw bad('Choose a password different from the current one.');
    q('UPDATE users SET password_hash = ?, must_change_password = 0 WHERE id = ?').run(hashPassword(next), user.id);
    q('DELETE FROM sessions WHERE user_id = ?').run(user.id);
    return startSession(user.id);
  }

  /* ---------- the manager's team page ---------- */

  function listTeam(actor) {
    if (actor.role !== 'manager') throw forbidden();
    return q(`SELECT u.id, u.username, u.full_name, u.phone, u.role, u.active, p.vehicle, p.capacity_gallons
      FROM users u LEFT JOIN driver_profiles p ON p.user_id = u.id WHERE u.role != 'customer' ORDER BY u.active DESC, u.role, u.full_name`).all()
      .map((u) => ({ ...u, active: !!u.active }));
  }

  function createStaff(actor, body) {
    if (actor.role !== 'manager') throw forbidden();
    const role = oneOf(body.role, 'Role', ['dispatcher', 'driver', 'manager']);
    const username = readUsername(body.username);
    const fullName = str(body.full_name, 'Full name', { max: 80 });
    const tel = phone(body.phone);
    const password = readPassword(body.password, 'Starting password');
    if (q('SELECT id FROM users WHERE username = ?').get(username)) throw conflict('username_taken', 'That username is taken.');
    const vehicle = role === 'driver' ? str(body.vehicle, 'Vehicle', { max: 60 }) : null;
    const capacity = role === 'driver' ? int(Number(body.capacity_gallons), 'Vehicle capacity', { min: 1, max: 500 }) : null;
    const hash = hashPassword(password);
    const id = tx(db, () => {
      // the manager chose this password, so the new person replaces it at their first sign-in
      const { lastInsertRowid } = q('INSERT INTO users (username, password_hash, full_name, phone, role, must_change_password, created_at) VALUES (?,?,?,?,?,1,?)').run(username, hash, fullName, tel, role, iso());
      const userId = Number(lastInsertRowid);
      if (role === 'driver') q('INSERT INTO driver_profiles (user_id, vehicle, capacity_gallons) VALUES (?,?,?)').run(userId, vehicle, capacity);
      return userId;
    });
    return listTeam(actor).find((u) => u.id === id);
  }

  function updateStaff(actor, id, body) {
    if (actor.role !== 'manager') throw forbidden();
    const userId = int(Number(id), 'Staff member', { min: 1 });
    const user = q("SELECT * FROM users WHERE id = ? AND role != 'customer'").get(userId);
    if (!user) throw notFound('Staff member');
    tx(db, () => {
      if (body.active !== undefined) {
        if (userId === actor.id && !body.active) throw bad('You cannot deactivate your own account.');
        q('UPDATE users SET active = ? WHERE id = ?').run(body.active ? 1 : 0, userId);
        if (!body.active) q('DELETE FROM sessions WHERE user_id = ?').run(userId);
      }
      if (body.password !== undefined) {
        q('UPDATE users SET password_hash = ?, must_change_password = ? WHERE id = ?').run(hashPassword(readPassword(body.password, 'New password')), userId === actor.id ? 0 : 1, userId);
        q('DELETE FROM sessions WHERE user_id = ?').run(userId);
        accountLimit.clear(user.username.toLowerCase());
      }
      if (user.role === 'driver' && (body.vehicle !== undefined || body.capacity_gallons !== undefined)) {
        const p = q('SELECT * FROM driver_profiles WHERE user_id = ?').get(userId);
        const vehicle = body.vehicle === undefined ? p.vehicle : str(body.vehicle, 'Vehicle', { max: 60 });
        const capacity = body.capacity_gallons === undefined ? p.capacity_gallons : int(Number(body.capacity_gallons), 'Vehicle capacity', { min: 1, max: 500 });
        q('UPDATE driver_profiles SET vehicle = ?, capacity_gallons = ? WHERE user_id = ?').run(vehicle, capacity, userId);
      }
    });
    return listTeam(actor).find((u) => u.id === userId);
  }

  // A customer who forgot their password calls the station; the manager can also switch a login off.
  function updateCustomerLogin(actor, customerId, body = {}) {
    if (actor.role !== 'manager') throw forbidden();
    const id = int(Number(customerId), 'Customer', { min: 1 });
    const customer = q('SELECT id, user_id FROM customers WHERE id = ?').get(id);
    if (!customer) throw notFound('Customer');
    const user = customer.user_id ? q("SELECT id, username, active FROM users WHERE id = ? AND role = 'customer'").get(customer.user_id) : null;
    if (!user) throw bad('This customer orders by phone and has no login.');
    tx(db, () => {
      if (body.active !== undefined) {
        q('UPDATE users SET active = ? WHERE id = ?').run(body.active ? 1 : 0, user.id);
        if (!body.active) q('DELETE FROM sessions WHERE user_id = ?').run(user.id);
      }
      if (body.password !== undefined) {
        q('UPDATE users SET password_hash = ?, must_change_password = 1 WHERE id = ?').run(hashPassword(readPassword(body.password, 'New password')), user.id);
        q('DELETE FROM sessions WHERE user_id = ?').run(user.id);
        accountLimit.clear(user.username.toLowerCase());
      }
    });
    const after = q('SELECT username, active FROM users WHERE id = ?').get(user.id);
    return { customer_id: id, username: after.username, login_active: !!after.active };
  }

  return { startSession, userFromToken, login, logout, register, changePassword, listTeam, createStaff, updateStaff, updateCustomerLogin };
}
