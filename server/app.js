// The HTTP layer: who may call what. Every rule about what may happen lives in services.js.
import express from 'express';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { createServices } from './services.js';
import { createAuth, COOKIE } from './auth.js';
import { getSettings } from './db.js';
import { AREA } from './geo.js';
import { HttpError, forbidden } from './lib.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

const readCookie = (req, name) => {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return v.join('=');
  }
  return null;
};

const originHost = (origin) => { try { return new URL(origin).host; } catch { return null; } };

// A CSV opened in Excel runs any cell that starts like a formula, so those cells are marked as text.
const csvCell = (v) => {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

export function createApp(db, { demoAccounts = null, shareDemo = false, secureCookies = false } = {}) {
  const app = express();
  const clients = new Set();

  // Live updates carry no data, only "something changed": the page refetches through the normal, checked routes.
  let changeCount = 0;
  const notify = ({ staff = false, driverId = null, customerId = null, customerIds = [] }) => {
    changeCount += 1;
    const customers = new Set([customerId, ...customerIds].filter(Boolean));
    for (const c of clients) {
      const { user, customer } = c;
      const wanted = ((user.role === 'manager' || user.role === 'dispatcher') && staff)
        || (user.role === 'driver' && user.id === driverId)
        || (user.role === 'customer' && customer && customers.has(customer.id));
      if (wanted) c.res.write('event: changed\ndata: {}\n\n');
    }
  };

  const svc = createServices(db, notify);
  const auth = createAuth(db);

  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.set({
      'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https://tile.openstreetmap.org; connect-src 'self'; font-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
      'X-Content-Type-Options': 'nosniff',
      // OpenStreetMap refuses map tiles when no Referer is sent, so other sites get the origin and nothing more
      'Referrer-Policy': 'strict-origin-when-cross-origin',
    });
    if (secureCookies) res.set('Strict-Transport-Security', 'max-age=15552000');
    next();
  });

  app.use('/vendor/leaflet', express.static(join(ROOT, 'node_modules/leaflet/dist')));
  app.use('/vendor/plex-sans', express.static(join(ROOT, 'node_modules/@fontsource/ibm-plex-sans/files')));
  app.use('/vendor/plex-mono', express.static(join(ROOT, 'node_modules/@fontsource/ibm-plex-mono/files')));
  app.use(express.static(join(ROOT, 'public')));

  const api = express.Router();
  api.use(express.json({ limit: '100kb' }));
  // answers hold names, phones and addresses: nothing is kept by the browser or anything in between
  api.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

  // Cookies are SameSite=Lax; on top of that, writes must be JSON from this site, which a form on another site cannot send.
  api.use((req, res, next) => {
    if (req.method === 'GET') return next();
    const origin = req.headers.origin;
    if (origin && originHost(origin) !== req.headers.host) return next(forbidden('Cross-site request refused.'));
    if (!req.is('application/json')) return next(new HttpError(415, 'json_required', 'Send JSON.'));
    next();
  });

  api.use((req, res, next) => {
    req.token = readCookie(req, COOKIE);
    req.user = auth.userFromToken(req.token);
    next();
  });

  // A starting password set by the manager opens nothing until its owner has replaced it.
  api.use((req, res, next) => {
    if (req.user?.must_change && req.path !== '/me' && !req.path.startsWith('/auth/')) {
      return next(new HttpError(403, 'password_change_required', 'Choose a new password to continue.'));
    }
    next();
  });

  // HTTPS-only whenever the request came over HTTPS, which includes a demo shared through a tunnel
  const setSession = (req, res, session) => res.cookie(COOKIE, session.token, { httpOnly: true, sameSite: 'lax', secure: secureCookies || req.secure, maxAge: session.maxAge, path: '/' });
  const signedIn = (req, res, next) => (req.user ? next() : next(new HttpError(401, 'not_signed_in', 'Please sign in.')));
  const only = (...roles) => (req, res, next) => {
    if (!req.user) return next(new HttpError(401, 'not_signed_in', 'Please sign in.'));
    if (!roles.includes(req.user.role)) return next(forbidden());
    next();
  };
  const staff = only('dispatcher', 'manager');
  const manager = only('manager');

  const me = (req) => {
    const s = getSettings(db);
    return {
      user: req.user,
      customer: req.user?.role === 'customer' ? svc.customerOfUser(req.user.id) : null,
      station: { name: s.station_name, address: s.station_address, phone: s.station_phone, phone2: s.station_phone_2, lat: Number(s.station_lat), lng: Number(s.station_lng), city: AREA.city, area: AREA.name },
    };
  };

  /* ---------- session ---------- */
  api.get('/me', (req, res) => res.json(me(req)));
  // The demo sign-in buttons carry passwords, so only the computer running the app is shown them,
  // unless the person running it has chosen to share them (WB_SHARE_DEMO=1).
  api.get('/demo-accounts', (req, res) => res.json(demoAccounts && (shareDemo || LOOPBACK.has(req.ip)) ? demoAccounts : []));
  api.post('/auth/login', async (req, res) => { setSession(req, res, await auth.login(req.body ?? {}, req.ip)); res.json({ ok: true }); });
  api.post('/auth/register', (req, res) => { setSession(req, res, auth.register(req.body ?? {}, req.ip)); res.status(201).json({ ok: true }); });
  api.post('/auth/logout', (req, res) => { auth.logout(req.token); res.clearCookie(COOKIE, { path: '/' }); res.json({ ok: true }); });
  api.post('/auth/password', signedIn, (req, res) => { setSession(req, res, auth.changePassword(req.user, req.body)); res.json({ ok: true }); });

  /* ---------- live updates ---------- */
  // The backup for networks that hold back the event stream: pages ask this now and then, and it says nothing but a number.
  api.get('/version', signedIn, (req, res) => { res.set('Cache-Control', 'no-store'); res.json({ v: changeCount }); });
  api.get('/events', signedIn, (req, res) => {
    res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store, no-transform', Connection: 'keep-alive' });
    res.flushHeaders();
    res.write('retry: 3000\n\n');
    const client = { res, user: req.user, customer: req.user.role === 'customer' ? svc.customerOfUser(req.user.id) : null };
    clients.add(client);
    const beat = setInterval(() => {
      // a signed-out or deactivated account stops receiving updates
      if (!auth.userFromToken(req.token)) { res.end(); return; }
      res.write(': keep-alive\n\n');
    }, 25000);
    req.on('close', () => { clearInterval(beat); clients.delete(client); });
  });

  /* ---------- catalogue, addresses, customers ---------- */
  api.get('/catalog', signedIn, (req, res) => res.json(svc.catalog()));
  api.get('/addresses', signedIn, (req, res) => res.json(svc.listAddresses(req.user, req.query.customer_id)));
  api.get('/addresses/:id', signedIn, (req, res) => res.json(svc.getAddress(req.user, req.params.id)));
  api.post('/addresses', signedIn, (req, res) => res.status(201).json(svc.createAddress(req.user, req.body)));
  api.patch('/addresses/:id', signedIn, (req, res) => res.json(svc.updateAddress(req.user, req.params.id, req.body)));
  api.post('/addresses/:id/archive', signedIn, (req, res) => res.json(svc.archiveAddress(req.user, req.params.id)));
  api.post('/addresses/:id/verify', staff, (req, res) => res.json(svc.verifyAddress(req.user, req.params.id, req.body)));
  api.get('/customers', staff, (req, res) => res.json(svc.listCustomers(req.user, req.query)));
  api.post('/customers', staff, (req, res) => res.status(201).json(svc.createCustomer(req.user, req.body)));
  api.patch('/customers/:id/login', manager, (req, res) => res.json(auth.updateCustomerLogin(req.user, req.params.id, req.body)));

  /* ---------- orders ---------- */
  api.get('/orders', signedIn, (req, res) => res.json(svc.listOrders(req.user, req.query)));
  api.post('/orders', only('customer', 'dispatcher', 'manager'), (req, res) => res.status(201).json(svc.createOrder(req.user, req.body)));
  api.get('/orders/:id', signedIn, (req, res) => res.json(svc.orderDetail(req.user, req.params.id)));
  api.post('/orders/:id/confirm', staff, (req, res) => res.json(svc.confirmOrder(req.user, req.params.id)));
  api.post('/orders/:id/cancel', signedIn, (req, res) => res.json(svc.cancelOrder(req.user, req.params.id, req.body)));
  api.post('/orders/:id/requeue', staff, (req, res) => res.json(svc.requeueOrder(req.user, req.params.id, req.body)));
  api.post('/orders/:id/payment', staff, (req, res) => res.json(svc.recordPayment(req.user, req.params.id, req.body)));
  api.post('/orders/:id/deliver', only('driver', 'dispatcher', 'manager'), (req, res) => res.json(svc.deliverOrder(req.user, req.params.id, req.body)));
  api.post('/orders/:id/fail', only('driver', 'dispatcher', 'manager'), (req, res) => res.json(svc.failOrder(req.user, req.params.id, req.body)));
  api.post('/orders/:id/issues', signedIn, (req, res) => res.status(201).json(svc.reportIssue(req.user, req.params.id, req.body)));

  /* ---------- dispatch and runs ---------- */
  api.get('/dispatch', staff, (req, res) => res.json(svc.dispatchBoard(req.user)));
  api.get('/my-runs', only('driver'), (req, res) => res.json(svc.myRuns(req.user)));
  api.post('/runs', staff, (req, res) => res.status(201).json(svc.createRun(req.user, req.body)));
  api.get('/runs/:id', only('driver', 'dispatcher', 'manager'), (req, res) => {
    const run = svc.loadRun(req.params.id);
    svc.assertCanRun(req.user, run);
    res.json(svc.runDetail(run.id));
  });
  api.post('/runs/:id/orders', staff, (req, res) => res.json(svc.addToRun(req.user, req.params.id, req.body)));
  api.delete('/runs/:id/orders/:orderId', staff, (req, res) => res.json(svc.removeFromRun(req.user, req.params.id, req.params.orderId)));
  api.post('/runs/:id/sequence', only('driver', 'dispatcher', 'manager'), (req, res) => res.json(svc.setSequence(req.user, req.params.id, req.body)));
  api.post('/runs/:id/depart', only('driver', 'dispatcher', 'manager'), (req, res) => res.json(svc.departRun(req.user, req.params.id, req.body)));
  api.post('/runs/:id/close', only('driver', 'dispatcher', 'manager'), (req, res) => res.json(svc.closeRun(req.user, req.params.id, req.body)));
  api.post('/runs/:id/cancel', staff, (req, res) => res.json(svc.cancelRun(req.user, req.params.id)));

  /* ---------- schedule ---------- */
  api.get('/schedule', only('driver', 'dispatcher', 'manager'), (req, res) => res.json(svc.schedule(req.user, req.query)));
  api.post('/schedule', staff, (req, res) => res.json(svc.setShift(req.user, req.body)));

  /* ---------- inventory ---------- */
  api.get('/inventory', staff, (req, res) => res.json(svc.inventory()));
  api.get('/inventory/movements', staff, (req, res) => res.json(svc.movements(req.query)));
  api.post('/inventory/refill', staff, (req, res) => res.json(svc.refill(req.user, req.body)));
  api.post('/inventory/receive', manager, (req, res) => res.json(svc.receiveStock(req.user, req.body)));
  api.post('/inventory/adjust', manager, (req, res) => res.json(svc.adjustStock(req.user, req.body)));
  api.get('/price-list', manager, (req, res) => res.json(svc.priceList()));
  api.patch('/items/:id', manager, (req, res) => res.json(svc.updateItem(req.user, req.params.id, req.body)));

  /* ---------- issues, overview, reports ---------- */
  api.get('/issues', staff, (req, res) => res.json(svc.listIssues(req.user, req.query)));
  api.post('/issues/:id/resolve', staff, (req, res) => res.json(svc.resolveIssue(req.user, req.params.id, req.body)));
  api.get('/overview', staff, (req, res) => res.json(svc.overview(req.user)));
  api.get('/counts', staff, (req, res) => res.json(svc.counts(req.user)));
  api.get('/reports', manager, (req, res) => res.json(svc.reports(req.user, req.query)));
  api.get('/reports/export', manager, (req, res) => {
    const { columns, rows } = svc.exportRows(req.user, req.query);
    const body = [columns, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n');
    res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="waterbonia-${String(req.query.type).replace(/[^a-z]/g, '')}.csv"` });
    res.send(`﻿${body}`);
  });

  /* ---------- team and settings ---------- */
  api.get('/team', manager, (req, res) => res.json(auth.listTeam(req.user)));
  api.post('/team', manager, (req, res) => res.status(201).json(auth.createStaff(req.user, req.body)));
  api.patch('/team/:id', manager, (req, res) => res.json(auth.updateStaff(req.user, req.params.id, req.body)));
  api.get('/settings', staff, (req, res) => res.json(getSettings(db)));
  api.patch('/settings', manager, (req, res) => res.json(svc.updateSettings(req.user, req.body)));

  api.use((req, res, next) => next(new HttpError(404, 'not_found', 'Not found.')));

  // Known errors say what to fix. Anything else is logged here and stays out of the response.
  api.use((err, req, res, next) => {
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.code, message: err.message, details: err.details });
    if (err.type === 'entity.parse.failed' || err.type === 'entity.too.large') return res.status(400).json({ error: 'bad_body', message: 'That request could not be read.' });
    console.error(`${req.method} ${req.path} failed:`, err);
    res.status(500).json({ error: 'server_error', message: 'Something went wrong on the server. Please try again.' });
  });

  app.use('/api', api);
  return { app, svc, auth };
}
