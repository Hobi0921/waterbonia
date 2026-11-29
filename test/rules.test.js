// The rules the proposal depends on, tested through the HTTP API with a real (in-memory) database.
import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../server/db.js';
import { createApp } from '../server/app.js';
import { seedBase, seedFresh, buildFreshDb } from '../server/seed.js';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { hashPassword } from '../server/auth.js';
import { suggestBatches, orderStops } from '../server/dispatch.js';
import { AREA, findStreet, insideArea, zoneOf } from '../server/geo.js';
import { setNow, localDate, addDays, localToDate } from '../server/lib.js';

const PASSWORD = 'test-password-1';
let server;
let base;
let db;
let today;
let ids;

// one signed-in user: a cookie jar around fetch
function client() {
  let cookie = '';
  const call = async (method, path, body) => {
    const res = await fetch(`${base}/api${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
      body: method === 'GET' ? undefined : JSON.stringify(body ?? {}),
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    const data = res.headers.get('content-type')?.includes('json') ? await res.json() : await res.text();
    return { status: res.status, data };
  };
  return { get: (p) => call('GET', p), post: (p, b) => call('POST', p, b), patch: (p, b) => call('PATCH', p, b), del: (p) => call('DELETE', p) };
}
async function as(username) {
  const c = client();
  const r = await c.post('/auth/login', { username, password: PASSWORD });
  assert.equal(r.status, 200, `login ${username}`);
  return c;
}

function freshDb() {
  db = openDb(':memory:');
  seedBase(db);
  const hash = hashPassword(PASSWORD);
  const user = (username, role) => Number(db.prepare('INSERT INTO users (username, password_hash, full_name, phone, role, created_at) VALUES (?,?,?,?,?,?)').run(username, hash, username, '0917 555 0000', role, new Date().toISOString()).lastInsertRowid);
  const manager = user('boss', 'manager');
  user('desk', 'manager'); // the admin at the order desk
  const driver = user('drive', 'driver');
  const driver2 = user('drive2', 'driver');
  db.prepare('INSERT INTO driver_profiles (user_id, vehicle, capacity_gallons) VALUES (?,?,?)').run(driver, 'Tricycle', 10);
  db.prepare('INSERT INTO driver_profiles (user_id, vehicle, capacity_gallons) VALUES (?,?,?)').run(driver2, 'Van', 40);
  // both drivers work every day of the week; a trip can only go to a driver on duty
  const everyDay = db.prepare('INSERT INTO driver_weekdays (driver_id, weekday) VALUES (?,?)');
  for (let d = 0; d <= 6; d += 1) for (const id of [driver, driver2]) everyDay.run(id, d);
  const custUser = user('ana', 'customer');
  const custUser2 = user('ben', 'customer');
  const insCust = db.prepare('INSERT INTO customers (user_id, name, phone, created_at) VALUES (?,?,?,?)');
  const customer = Number(insCust.run(custUser, 'Ana', '0917 555 1111', new Date().toISOString()).lastInsertRowid);
  const customer2 = Number(insCust.run(custUser2, 'Ben', '0917 555 2222', new Date().toISOString()).lastInsertRowid);
  const items = Object.fromEntries(db.prepare('SELECT id, code FROM items').all().map((r) => [r.code, r.id]));
  ids = { manager, driver, driver2, customer, customer2, items };
}

async function startServer() {
  const { app } = createApp(db);
  await new Promise((resolve) => { server = app.listen(0, resolve); });
  base = `http://127.0.0.1:${server.address().port}`;
}
async function stopServer() {
  server.closeAllConnections?.();
  await new Promise((resolve) => server.close(resolve));
}

const STREET = findStreet('Sampaguita Street');
const addr = (extra = {}) => ({ label: 'Home', house_no: '1', street: STREET.name, landmark: 'Green gate', contact_name: 'Ana', contact_phone: '0917 555 1111', lat: STREET.mid[0], lng: STREET.mid[1], ...extra });

// a stocked station and an address that is ready to deliver to
async function ready() {
  const boss = await as('boss');
  const desk = await as('desk');
  const ana = await as('ana');
  for (const [code, qty] of [['ROUND', 50], ['SLIM', 50], ['CAP_ROUND', 200], ['CAP_BIG', 200], ['SEAL', 200]]) {
    await boss.post('/inventory/receive', { item_id: ids.items[code], qty });
  }
  await boss.post('/inventory/receive', { item_id: ids.items.ROUND, qty: 20, bucket: 'empty' });
  db.prepare("INSERT INTO stock_movements (item_id, to_bucket, qty, reason, created_at) VALUES (?, 'customer', 40, 'opening_count', ?)").run(ids.items.SLIM, new Date().toISOString());
  const address = (await ana.post('/addresses', addr())).data;
  await desk.post(`/addresses/${address.id}/verify`, { how: 'call' });
  return { boss, desk, ana, address };
}

const orderBody = (address, items, extra = {}) => ({ address_id: address.id, delivery_date: today, time_window: 'morning', items, ...extra });

async function confirmedOrder(ctx, items) {
  const o = (await ctx.ana.post('/orders', orderBody(ctx.address, items))).data;
  await ctx.desk.post(`/orders/${o.id}/confirm`);
  return o;
}
const level = (rows, code, bucket) => rows.find((r) => r.code === code).buckets[bucket];

before(() => {
  // a fixed morning, so delivery-time rules do not depend on when the tests run
  today = localDate(new Date());
  setNow(localToDate(today, 9 * 60));
});
after(() => setNow(null));
beforeEach(async () => { freshDb(); await startServer(); });
test.afterEach(stopServer);

/* ---------- objective 1: orders record the exact gallon, and price is the server's ---------- */
test('an order keeps its gallon type and quantity, priced on the server', async () => {
  const c = await ready();
  const r = await c.ana.post('/orders', orderBody(c.address, [{ item_id: ids.items.SLIM, qty: 2, new_containers: 1, unit_price_cents: 1 }, { item_id: ids.items.ROUND, qty: 1 }]));
  assert.equal(r.status, 201);
  assert.equal(r.data.items.find((i) => i.code === 'SLIM').qty, 2);
  assert.equal(r.data.items.find((i) => i.code === 'ROUND').qty, 1);
  assert.equal(r.data.total_cents, 2 * 3000 + 17000 + 3000); // the price sent by the client is ignored
});

test('a double tap with the same key makes one order', async () => {
  const c = await ready();
  const body = orderBody(c.address, [{ item_id: ids.items.SLIM, qty: 1 }], { idem_key: 'tap-1' });
  const a = await c.ana.post('/orders', body);
  const b = await c.ana.post('/orders', body);
  assert.equal(a.data.id, b.data.id);
  assert.equal((await c.ana.get('/orders')).data.length, 1);
});

test('bad orders are refused', async () => {
  const c = await ready();
  const line = [{ item_id: ids.items.SLIM, qty: 1 }];
  assert.equal((await c.ana.post('/orders', orderBody(c.address, []))).status, 400);
  assert.equal((await c.ana.post('/orders', orderBody(c.address, [{ item_id: ids.items.SLIM, qty: 0 }]))).status, 400);
  assert.equal((await c.ana.post('/orders', orderBody(c.address, [{ item_id: ids.items.SEAL, qty: 1 }]))).status, 400);
  assert.equal((await c.ana.post('/orders', orderBody(c.address, line, { delivery_date: addDays(today, -1) }))).status, 400);
  assert.equal((await c.ana.post('/orders', orderBody(c.address, [{ item_id: ids.items.SLIM, qty: 1, new_containers: 2 }]))).status, 400);
});

/* ---------- objective 2: nothing leaves without a verified address ---------- */
test('an order cannot be confirmed until its address is verified', async () => {
  const c = await ready();
  const fresh = (await c.ana.post('/addresses', addr({ house_no: '2' }))).data;
  assert.equal(fresh.status, 'unverified');
  const o = (await c.ana.post('/orders', orderBody(fresh, [{ item_id: ids.items.SLIM, qty: 1 }]))).data;
  const blocked = await c.desk.post(`/orders/${o.id}/confirm`);
  assert.equal(blocked.status, 409);
  assert.equal(blocked.data.error, 'address_unverified');
  await c.desk.post(`/addresses/${fresh.id}/verify`, { how: 'call' });
  assert.equal((await c.desk.post(`/orders/${o.id}/confirm`)).status, 200);
});

test('editing where an address is cancels its verification and re-checks waiting orders', async () => {
  const c = await ready();
  const o = await confirmedOrder(c, [{ item_id: ids.items.SLIM, qty: 1 }]);
  const edited = (await c.ana.patch(`/addresses/${c.address.id}`, addr({ landmark: 'Blue gate now' }))).data;
  assert.equal(edited.status, 'unverified');
  assert.equal((await c.ana.get(`/orders/${o.id}`)).data.status, 'pending');
});

test('renaming an address keeps its verification', async () => {
  const c = await ready();
  const edited = (await c.ana.patch(`/addresses/${c.address.id}`, addr({ label: 'Bahay' }))).data;
  assert.equal(edited.status, 'verified');
});

test('a wrong-address failure sends the address back for review and logs the problem', async () => {
  const c = await ready();
  const o = await confirmedOrder(c, [{ item_id: ids.items.SLIM, qty: 1 }]);
  const drive = await as('drive');
  const run = (await c.desk.post('/runs', { driver_id: ids.driver, order_ids: [o.id] })).data;
  await drive.post(`/runs/${run.id}/depart`, {});
  assert.equal((await drive.post(`/orders/${o.id}/fail`, { reason: 'cannot_find', notes: 'No gate' })).status, 200);
  assert.equal((await c.ana.get(`/addresses/${c.address.id}`)).data.status, 'needs_review');
  const issues = (await c.desk.get('/issues')).data;
  assert.equal(issues.length, 1);
  assert.equal(issues[0].type, 'cannot_find');
  // and it cannot be sent again until somebody fixes it
  assert.equal((await c.desk.post(`/orders/${o.id}/requeue`, { delivery_date: today, time_window: 'afternoon' })).data.error, 'address_unverified');
  await c.desk.post(`/addresses/${c.address.id}/verify`, { how: 'call' });
  assert.equal((await c.desk.post(`/orders/${o.id}/requeue`, { delivery_date: today, time_window: 'afternoon' })).data.status, 'confirmed');
});

/* ---------- AQUA GAB's own price list and station ---------- */
test('the prices match the station\'s price list', async () => {
  const c = await ready();
  const prices = Object.fromEntries((await c.ana.get('/catalog')).data.map((i) => [i.code, i.price_cents / 100]));
  assert.deepEqual(prices, {
    ROUND: 30, SLIM: 30, L10: 15, L8: 10, L7: 10, L6: 5, GAL_EMPTY: 170, FAUCET: 25, CAP_INNER: 10, CAP_ROUND: 10, CAP_BIG: 15, CAP_SMALL: 10,
  });
  // "Gallon with Refill (New)" on the list is ₱200
  const fresh = await c.ana.post('/orders', orderBody(c.address, [{ item_id: ids.items.SLIM, qty: 1, new_containers: 1 }]));
  assert.equal(fresh.data.total_cents, 20000);
});

test('the station is at its real address, inside the barangay', async () => {
  const c = await ready();
  const s = (await c.boss.get('/settings')).data;
  assert.match(s.station_address, /#28 Pasacola/);
  assert.equal(s.station_phone, '0968 621 9684');
  assert.equal(s.station_phone_2, '0993 800 4511');
  assert.ok(insideArea(Number(s.station_lat), Number(s.station_lng)));
});

test('a small refill goes through without any stock count, and a cap does not take up vehicle room', async () => {
  const c = await ready();
  const drive = await as('drive');
  await c.boss.post('/inventory/receive', { item_id: ids.items.CAP_SMALL, qty: 5 });
  const o = await confirmedOrder(c, [{ item_id: ids.items.L10, qty: 2 }, { item_id: ids.items.CAP_SMALL, qty: 1 }]);
  assert.equal(o.total_cents, 2 * 1500 + 1000);
  const run = (await c.desk.post('/runs', { driver_id: ids.driver, order_ids: [o.id] })).data;
  assert.equal(run.units, 2);
  assert.equal((await drive.post(`/runs/${run.id}/depart`, {})).status, 200);
  const done = await drive.post(`/orders/${o.id}/deliver`, { lines: [{ item_id: ids.items.L10, delivered_qty: 2 }, { item_id: ids.items.CAP_SMALL, delivered_qty: 1 }], payment: { method: 'cash' } });
  assert.equal(done.data.status, 'delivered');
  const back = (await drive.get(`/runs/${run.id}`)).data;
  assert.deepEqual(back.loads.map((l) => l.code), ['CAP_SMALL'], 'only what the station counts is counted back');
  assert.equal((await drive.post(`/runs/${run.id}/close`, { counts: [{ item_id: ids.items.CAP_SMALL, full: 0 }] })).data.variances.length, 0);
  const codes = (await c.boss.get('/inventory')).data.map((i) => i.code);
  assert.ok(!codes.includes('L10') && codes.includes('CAP_SMALL'));
});

/* ---------- the service area: Barangay Nagkaisang Nayon ---------- */
test('the barangay data is usable: the default station and every street midpoint are inside it', () => {
  assert.equal(AREA.name, 'Nagkaisang Nayon');
  assert.ok(insideArea(AREA.center.lat, AREA.center.lng), 'the default station spot is inside');
  assert.ok(AREA.streets.length > 100);
  for (const s of AREA.streets) assert.ok(insideArea(s.mid[0], s.mid[1]), s.name);
  assert.ok(!insideArea(14.6760, 121.0437), 'a point elsewhere in Quezon City is outside');
});

test('a pin outside the barangay is refused, for customers and for the station', async () => {
  const c = await ready();
  const outside = await c.ana.post('/addresses', addr({ lat: 14.6760, lng: 121.0437 }));
  assert.equal(outside.status, 400);
  assert.equal(outside.data.error, 'outside_service_area');
  assert.equal((await c.boss.patch('/settings', { station_lat: 14.6760, station_lng: 121.0437 })).data.error, 'outside_service_area');
  assert.equal((await c.boss.patch('/settings', { station_lat: STREET.mid[0], station_lng: STREET.mid[1] })).status, 200);
});

test('a street must be real, unless a pin inside the barangay shows where it is', async () => {
  const c = await ready();
  const unknown = await c.ana.post('/addresses', addr({ street: 'Aurora Boulevard', lat: null, lng: null }));
  assert.equal(unknown.data.error, 'unknown_street');
  const pinned = await c.ana.post('/addresses', addr({ street: 'Brand New Street' }));
  assert.equal(pinned.status, 201);
  assert.equal(pinned.data.street, 'Brand New Street');
});

test('barangay and city cannot be chosen by the request, and street names are matched to the real one', async () => {
  const c = await ready();
  const saved = (await c.ana.post('/addresses', addr({ street: 'sampaguita street', barangay: 'Somewhere Else', city: 'Manila', lat: null, lng: null }))).data;
  assert.equal(saved.barangay, 'Nagkaisang Nayon');
  assert.equal(saved.city, 'Quezon City');
  assert.equal(saved.street, 'Sampaguita Street');
  assert.equal(saved.house_street, '1 Sampaguita Street');
  assert.equal(saved.zone, zoneOf(STREET.mid[0], STREET.mid[1]));
});

test('a driver GPS fix outside the barangay does not stop the delivery, and is not saved', async () => {
  const c = await ready();
  const o = await confirmedOrder(c, [{ item_id: ids.items.SLIM, qty: 1 }]);
  const drive = await as('drive');
  const run = (await c.desk.post('/runs', { driver_id: ids.driver, order_ids: [o.id] })).data;
  await drive.post(`/runs/${run.id}/depart`, {});
  const done = await drive.post(`/orders/${o.id}/deliver`, { lines: [{ item_id: ids.items.SLIM, delivered_qty: 1, empties_collected: 1 }], payment: { method: 'cash' }, confirm_address: true, lat: 14.6760, lng: 121.0437 });
  assert.equal(done.data.status, 'delivered');
  assert.equal((await c.ana.get(`/addresses/${c.address.id}`)).data.lat, STREET.mid[0]);
});

test('dispatch batches by area inside the barangay, and an address with no pin routes by its street', async () => {
  const c = await ready();
  const north = findStreet('Sampaguita Street');
  const south = findStreet('Samonte Road');
  const a1 = (await c.desk.post('/addresses', addr({ customer_id: ids.customer, house_no: '5', lat: null, lng: null }))).data;
  const a2 = (await c.desk.post('/addresses', addr({ customer_id: ids.customer, house_no: '6', street: south.name, lat: null, lng: null }))).data;
  assert.notEqual(zoneOf(north.mid[0], north.mid[1]), zoneOf(south.mid[0], south.mid[1]));
  const ids2 = [];
  for (const a of [a1, a2]) {
    await c.desk.post(`/addresses/${a.id}/verify`, { how: 'call' });
    const made = (await c.ana.post('/orders', orderBody(a, [{ item_id: ids.items.SLIM, qty: 1 }]))).data;
    await c.desk.post(`/orders/${made.id}/confirm`);
    ids2.push(made.id);
  }
  const board = (await c.desk.get('/dispatch')).data;
  assert.equal(board.batches.length, 2);
  assert.deepEqual(board.batches.map((b) => b.zone).sort(), [a1.zone, a2.zone].sort());
  const run = (await c.desk.post('/runs', { driver_id: ids.driver2, order_ids: ids2 })).data;
  assert.deepEqual(run.orders.map((x) => x.stop_seq), [1, 2]);
  assert.equal(run.orders[0].address.lat, null);
});

/* ---------- objective 3: assignment and tracking ---------- */
test('a run cannot hold more gallons than the vehicle carries', async () => {
  const c = await ready();
  const o = await confirmedOrder(c, [{ item_id: ids.items.SLIM, qty: 11 }]);
  const r = await c.desk.post('/runs', { driver_id: ids.driver, order_ids: [o.id] });
  assert.equal(r.status, 409);
  assert.equal(r.data.error, 'over_capacity');
  assert.equal((await c.desk.post('/runs', { driver_id: ids.driver2, order_ids: [o.id] })).status, 201);
});

test('a truck cannot leave without the gallons on record', async () => {
  const c = await ready();
  const o = await confirmedOrder(c, [{ item_id: ids.items.FAUCET, qty: 1 }]);
  const run = (await c.desk.post('/runs', { driver_id: ids.driver, order_ids: [o.id] })).data;
  const r = await c.desk.post(`/runs/${run.id}/depart`, {});
  assert.equal(r.data.error, 'insufficient_stock');
  assert.equal((await c.desk.get(`/orders/${o.id}`)).data.status, 'assigned'); // the failed departure changed nothing
});

test('status follows the order from placement to delivery, and steps cannot be skipped', async () => {
  const c = await ready();
  const o = (await c.ana.post('/orders', orderBody(c.address, [{ item_id: ids.items.SLIM, qty: 2 }]))).data;
  const drive = await as('drive');
  assert.equal((await c.desk.post('/runs', { driver_id: ids.driver, order_ids: [o.id] })).status, 409); // not confirmed yet
  await c.desk.post(`/orders/${o.id}/confirm`);
  const run = (await c.desk.post('/runs', { driver_id: ids.driver, order_ids: [o.id] })).data;
  assert.equal((await drive.post(`/orders/${o.id}/deliver`, { lines: [], payment: { method: 'cash' } })).status, 409); // not out yet
  await drive.post(`/runs/${run.id}/depart`, {});
  const done = await drive.post(`/orders/${o.id}/deliver`, { lines: [{ item_id: ids.items.SLIM, delivered_qty: 2, empties_collected: 2 }], payment: { method: 'cash' } });
  assert.equal(done.data.status, 'delivered');
  const again = await drive.post(`/orders/${o.id}/deliver`, { lines: [{ item_id: ids.items.SLIM, delivered_qty: 2, empties_collected: 2 }], payment: { method: 'cash' } });
  assert.equal(again.status, 409); // a retried tap cannot deliver twice
  const seen = (await c.ana.get(`/orders/${o.id}`)).data;
  assert.deepEqual(seen.events.map((e) => e.status), ['pending', 'confirmed', 'assigned', 'out_for_delivery', 'delivered']);
  assert.match(seen.payment.receipt_no, /^R-/);
  assert.equal(seen.payment.amount_cents, 6000);
});

test('a short delivery bills only what arrived, and logs the problem', async () => {
  const c = await ready();
  const o = await confirmedOrder(c, [{ item_id: ids.items.SLIM, qty: 3 }]);
  const drive = await as('drive');
  const run = (await c.desk.post('/runs', { driver_id: ids.driver, order_ids: [o.id] })).data;
  await drive.post(`/runs/${run.id}/depart`, {});
  const done = await drive.post(`/orders/${o.id}/deliver`, { lines: [{ item_id: ids.items.SLIM, delivered_qty: 2, empties_collected: 2 }], payment: { method: 'gcash', reference: '1234' } });
  assert.equal(done.data.total_cents, 6000);
  assert.equal((await c.desk.get('/issues')).data[0].type, 'short_delivery');
  assert.equal((await drive.post(`/orders/${o.id}/deliver`, { lines: [{ item_id: ids.items.SLIM, delivered_qty: 9 }], payment: { method: 'cash' } })).status, 409);
});

test('a delivery alone does not re-verify an address, and staff can list one customer\'s orders', async () => {
  const c = await ready();
  const o = await confirmedOrder(c, [{ item_id: ids.items.SLIM, qty: 1 }]);
  const drive = await as('drive');
  const run = (await c.desk.post('/runs', { driver_id: ids.driver, order_ids: [o.id] })).data;
  await drive.post(`/runs/${run.id}/depart`, {});
  await drive.post(`/orders/${o.id}/deliver`, { lines: [{ item_id: ids.items.SLIM, delivered_qty: 1, empties_collected: 1 }], payment: { method: 'cash' }, confirm_address: false });
  assert.equal((await c.ana.get(`/addresses/${c.address.id}`)).data.verified_how, 'call', 'still as the dispatcher verified it');
  const mine = (await c.desk.get(`/orders?customer_id=${ids.customer}`)).data;
  assert.equal(mine.length, 1);
  assert.equal((await c.desk.get(`/orders?customer_id=${ids.customer2}`)).data.length, 0);
  // a customer's own filter cannot widen what they see
  const ben = await as('ben');
  assert.equal((await ben.get(`/orders?customer_id=${ids.customer}`)).data.length, 0);
});

test('a failed order in the list says why it failed', async () => {
  const c = await ready();
  const o = await confirmedOrder(c, [{ item_id: ids.items.SLIM, qty: 1 }]);
  const drive = await as('drive');
  const run = (await c.desk.post('/runs', { driver_id: ids.driver, order_ids: [o.id] })).data;
  await drive.post(`/runs/${run.id}/depart`, {});
  await drive.post(`/orders/${o.id}/fail`, { reason: 'cannot_find', notes: 'No gate' });
  const row = (await c.desk.get('/orders?status=failed')).data[0];
  assert.match(row.fail_note, /Could not find the address: No gate/);
});

/* ---------- the manager's to-do list ---------- */
test('Today lists each job once, and deciding a failed delivery closes its problem', async () => {
  const c = await ready();
  const drive = await as('drive');
  const o = await confirmedOrder(c, [{ item_id: ids.items.SLIM, qty: 1 }]);
  const waiting = (await c.ana.post('/orders', orderBody(c.address, [{ item_id: ids.items.ROUND, qty: 1 }]))).data;
  const run = (await c.desk.post('/runs', { driver_id: ids.driver, order_ids: [o.id] })).data;
  await drive.post(`/runs/${run.id}/depart`, {});
  await drive.post(`/orders/${o.id}/fail`, { reason: 'customer_unavailable' });

  const before = (await c.boss.get('/overview')).data.todo;
  assert.equal(before.failed, 1);
  assert.deepEqual(before.confirm_ids, [waiting.id]);
  assert.equal(before.problems, 0, 'the failed delivery is not also listed as a problem');
  assert.equal((await c.boss.get('/counts')).data.confirm, 2);
  assert.equal((await c.boss.get('/issues?active=1')).data.length, 0);
  assert.equal((await c.boss.get('/issues')).data.length, 1);

  await c.desk.post(`/orders/${o.id}/cancel`, {});
  assert.equal((await c.boss.get('/overview')).data.todo.failed, 0);
  assert.equal((await c.boss.get('/issues')).data.length, 0, 'its problem closed with the decision');
});

/* ---------- objective 4: the ledger and reconciliation ---------- */
test('every gallon is accounted for through the day, and a short count is logged', async () => {
  const c = await ready();
  const o = await confirmedOrder(c, [{ item_id: ids.items.SLIM, qty: 4, new_containers: 1 }]);
  const drive = await as('drive');
  const run = (await c.desk.post('/runs', { driver_id: ids.driver, order_ids: [o.id] })).data;
  await drive.post(`/runs/${run.id}/depart`, { spares: [{ item_id: ids.items.SLIM, qty: 2 }] });
  let inv = (await c.boss.get('/inventory')).data;
  assert.equal(level(inv, 'SLIM', 'full'), 44);
  assert.equal(level(inv, 'SLIM', 'truck_full'), 6);

  // an open stop blocks the end-of-run count
  assert.equal((await drive.post(`/runs/${run.id}/close`, { counts: [] })).data.error, 'stops_remaining');

  await drive.post(`/orders/${o.id}/deliver`, { lines: [{ item_id: ids.items.SLIM, delivered_qty: 4, empties_collected: 3 }], payment: { method: 'cash' } });
  inv = (await c.boss.get('/inventory')).data;
  assert.equal(level(inv, 'SLIM', 'truck_full'), 2);
  assert.equal(level(inv, 'SLIM', 'truck_empty'), 3);
  assert.equal(level(inv, 'SLIM', 'customer'), 41);

  // the driver comes back one full gallon short
  const closed = (await drive.post(`/runs/${run.id}/close`, { counts: [{ item_id: ids.items.SLIM, full: 1, empty: 3 }] })).data;
  assert.equal(closed.variances.length, 1);
  inv = (await c.boss.get('/inventory')).data;
  assert.equal(level(inv, 'SLIM', 'truck_full'), 0);
  assert.equal(level(inv, 'SLIM', 'truck_empty'), 0);
  assert.equal(level(inv, 'SLIM', 'full'), 45);
  assert.equal(level(inv, 'SLIM', 'empty'), 3);
  assert.equal(level(inv, 'SLIM', 'write_off'), 1);
  assert.equal((await c.desk.get('/issues')).data[0].type, 'inventory_variance');

  // the system's total of slim containers has not changed: 50 received + 40 with customers
  const s = inv.find((i) => i.code === 'SLIM').buckets;
  assert.equal(s.full + s.empty + s.truck_full + s.truck_empty + s.customer + s.write_off, 90);
});

test('filling empties uses caps and seals, and refuses to fill what is not there', async () => {
  const c = await ready();
  await c.desk.post('/inventory/refill', { item_id: ids.items.ROUND, qty: 5 });
  const inv = (await c.boss.get('/inventory')).data;
  assert.equal(level(inv, 'ROUND', 'empty'), 15);
  assert.equal(level(inv, 'ROUND', 'full'), 55);
  assert.equal(level(inv, 'CAP_ROUND', 'full'), 195);
  assert.equal(level(inv, 'CAP_BIG', 'full'), 200, 'a round gallon does not use the slim cap');
  assert.equal(level(inv, 'SEAL', 'full'), 195);
  assert.equal((await c.desk.post('/inventory/refill', { item_id: ids.items.ROUND, qty: 16 })).data.error, 'insufficient_stock');
});

test('reports count deliveries, failures and repeat addresses, and CSV cells cannot run formulas', async () => {
  const c = await ready();
  const drive = await as('drive');
  const good = await confirmedOrder(c, [{ item_id: ids.items.SLIM, qty: 1 }]);
  const bad = await confirmedOrder(c, [{ item_id: ids.items.SLIM, qty: 1 }]);
  const run = (await c.desk.post('/runs', { driver_id: ids.driver, order_ids: [good.id, bad.id] })).data;
  await drive.post(`/runs/${run.id}/depart`, {});
  await drive.post(`/orders/${good.id}/deliver`, { lines: [{ item_id: ids.items.SLIM, delivered_qty: 1, empties_collected: 1 }], payment: { method: 'cash' } });
  await drive.post(`/orders/${bad.id}/fail`, { reason: 'cannot_find', notes: '=HYPERLINK("http://bad")' });
  const r = (await c.boss.get(`/reports?from=${today}&to=${today}`)).data;
  assert.equal(r.current.delivered, 1);
  assert.equal(r.current.failed, 1);
  assert.equal(r.current.success_rate, 0.5);
  assert.equal(r.current.address_errors, 1);
  assert.equal(r.current.revenue_cents, 3000);
  const csv = await c.boss.get(`/reports/export?type=issues&from=${today}&to=${today}`);
  assert.ok(csv.data.includes(`"'=HYPERLINK`), 'formula cell is neutralised');
});

/* ---------- access ---------- */
test('customers only ever see their own records', async () => {
  const c = await ready();
  const ben = await as('ben');
  const o = await confirmedOrder(c, [{ item_id: ids.items.SLIM, qty: 1 }]);
  assert.equal((await ben.get(`/orders/${o.id}`)).status, 404);
  assert.equal((await ben.post(`/orders/${o.id}/cancel`, {})).status, 404);
  assert.equal((await ben.post(`/orders/${o.id}/issues`, { type: 'other' })).status, 404);
  assert.equal((await ben.get(`/addresses/${c.address.id}`)).status, 404);
  assert.equal((await ben.patch(`/addresses/${c.address.id}`, addr({ landmark: 'Hijacked' }))).status, 404);
  assert.equal((await ben.get('/orders')).data.length, 0);
  // an order cannot be placed against somebody else's address, even by naming their customer id
  assert.equal((await ben.post('/orders', orderBody(c.address, [{ item_id: ids.items.SLIM, qty: 1 }], { customer_id: ids.customer }))).status, 400);
});

test('a driver only touches their own run', async () => {
  const c = await ready();
  const other = await as('drive2');
  const o = await confirmedOrder(c, [{ item_id: ids.items.SLIM, qty: 1 }]);
  const run = (await c.desk.post('/runs', { driver_id: ids.driver, order_ids: [o.id] })).data;
  assert.equal((await other.post(`/runs/${run.id}/depart`, {})).status, 404);
  assert.equal((await other.get(`/orders/${o.id}`)).status, 404);
  assert.equal((await other.post(`/orders/${o.id}/deliver`, { lines: [], payment: { method: 'cash' } })).status, 404);
});

test('roles are enforced, and anonymous requests are refused', async () => {
  const c = await ready();
  const anon = client();
  assert.equal((await anon.get('/orders')).status, 401);
  assert.equal((await anon.get('/customers')).status, 401);
  assert.equal((await c.ana.get('/customers')).status, 403);
  assert.equal((await c.ana.get('/overview')).status, 403);
  assert.equal((await c.ana.post(`/addresses/${c.address.id}/verify`, { how: 'call' })).status, 403);
  assert.equal((await c.ana.post('/inventory/refill', { item_id: ids.items.ROUND, qty: 1 })).status, 403);
  const driver = await as('drive');
  assert.equal((await driver.get('/reports')).status, 403);
  assert.equal((await driver.get('/customers')).status, 403);
  assert.equal((await driver.post('/team', {})).status, 403);
  assert.equal((await driver.patch('/settings', { batch_min_gallons: 1 })).status, 403);
  assert.equal((await driver.post('/inventory/adjust', { item_id: ids.items.ROUND, bucket: 'full', delta: 5, note: 'x' })).status, 403);
});

test('sign-up only makes customers, and sessions end when an account is deactivated', async () => {
  const anon = client();
  const r = await anon.post('/auth/register', { full_name: 'New Person', phone: '0917 555 3333', username: 'newbie', password: 'long-enough-1', role: 'manager' });
  assert.equal(r.status, 201);
  assert.equal((await anon.get('/me')).data.user.role, 'customer');
  assert.equal((await anon.post('/auth/register', { full_name: 'x', phone: '0917 555 3334', username: 'newbie', password: 'long-enough-1' })).status, 409);

  const boss = await as('boss');
  const desk = await as('desk');
  const team = (await boss.get('/team')).data;
  await boss.patch(`/team/${team.find((u) => u.username === 'desk').id}`, { active: false });
  assert.equal((await desk.get('/orders')).status, 401);
});

test('passwords are never stored or returned in the open, and logins slow down after failures', async () => {
  const row = db.prepare("SELECT password_hash FROM users WHERE username = 'boss'").get();
  assert.ok(row.password_hash.startsWith('scrypt:') && !row.password_hash.includes(PASSWORD));
  const boss = await as('boss');
  assert.ok(!JSON.stringify((await boss.get('/team')).data).includes('scrypt:'));
  const anon = client();
  for (let i = 0; i < 8; i += 1) assert.equal((await anon.post('/auth/login', { username: 'desk', password: 'wrong' })).status, 401);
  assert.equal((await anon.post('/auth/login', { username: 'desk', password: PASSWORD })).status, 429);
});

test('a flood of made-up usernames from one connection is cut off, and so is guessing at one account', async () => {
  const anon = client();
  let last;
  for (let i = 0; i < 41; i += 1) last = await anon.post('/auth/login', { username: `nobody${i}`, password: 'wrong' });
  assert.equal(last.status, 429);
  assert.equal((await anon.post('/auth/login', { username: 'boss', password: PASSWORD })).status, 429);
});

test('a password set by the manager must be replaced before it opens anything', async () => {
  const boss = await as('boss');
  const made = await boss.post('/team', { role: 'manager', username: 'newdesk', full_name: 'New Desk', phone: '0917 555 4444', password: 'starting-pass-1' });
  assert.equal(made.status, 201);
  const desk = client();
  assert.equal((await desk.post('/auth/login', { username: 'newdesk', password: 'starting-pass-1' })).status, 200);
  assert.equal((await desk.get('/me')).data.user.must_change, true);
  assert.equal((await desk.get('/customers')).status, 403);
  assert.equal((await desk.post('/auth/password', { current: 'starting-pass-1', next: 'starting-pass-1' })).status, 400);
  assert.equal((await desk.post('/auth/password', { current: 'starting-pass-1', next: 'my-own-pass-22' })).status, 200);
  assert.equal((await desk.get('/me')).data.user.must_change, false);
  assert.equal((await desk.get('/customers')).status, 200);
});

test('the manager, and only the manager, can reset or switch off a customer login', async () => {
  const boss = await as('boss');
  const desk = await as('drive');
  const ana = await as('ana');
  assert.equal((await desk.patch(`/customers/${ids.customer}/login`, { password: 'reset-pass-123' })).status, 403);
  assert.equal((await ana.patch(`/customers/${ids.customer2}/login`, { active: false })).status, 403);

  assert.equal((await boss.patch(`/customers/${ids.customer}/login`, { password: 'reset-pass-123' })).status, 200);
  assert.equal((await ana.get('/orders')).status, 401); // the old session is gone
  const again = client();
  assert.equal((await again.post('/auth/login', { username: 'ana', password: PASSWORD })).status, 401);
  assert.equal((await again.post('/auth/login', { username: 'ana', password: 'reset-pass-123' })).status, 200);
  assert.equal((await again.get('/orders')).status, 403); // until Ana picks her own

  const off = await boss.patch(`/customers/${ids.customer2}/login`, { active: false });
  assert.equal(off.data.login_active, false);
  assert.equal((await client().post('/auth/login', { username: 'ben', password: PASSWORD })).status, 401);
});

test('no sign-in details are offered, answers are not cached, and HTTPS marks the cookie', async () => {
  const start = async (opts) => {
    const { app } = createApp(db, opts);
    app.set('trust proxy', 'loopback');
    const s = await new Promise((resolve) => { const x = app.listen(0, () => resolve(x)); });
    return { s, url: `http://127.0.0.1:${s.address().port}/api` };
  };
  const stop = (s) => { s.closeAllConnections?.(); return new Promise((resolve) => s.close(resolve)); };
  const remote = { 'X-Forwarded-For': '203.0.113.9', 'X-Forwarded-Proto': 'https' };

  const a = await start({});
  assert.equal((await fetch(`${a.url}/demo-accounts`)).status, 404); // there is no list of logins to read
  assert.equal((await fetch(`${a.url}/me`)).headers.get('cache-control'), 'no-store');
  const viaHttps = await fetch(`${a.url}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...remote }, body: JSON.stringify({ username: 'boss', password: PASSWORD }) });
  assert.match(viaHttps.headers.get('set-cookie'), /; Secure/);
  await stop(a.s);
});

test('there is no dispatcher: none can be made, and an old dispatcher login is switched off', async () => {
  const boss = await as('boss');
  assert.equal((await boss.post('/team', { role: 'dispatcher', username: 'olddesk', full_name: 'Old Desk', phone: '0917 555 5555', password: 'starting-pass-1' })).status, 400);

  // a database from before the change, opened again
  const { mkdtempSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = mkdtempSync(join(tmpdir(), 'wb-'));
  const file = join(dir, 'old.db');
  const first = openDb(file);
  first.prepare("INSERT INTO users (username, password_hash, full_name, phone, role, created_at) VALUES ('olddesk', ?, 'Old Desk', '', 'dispatcher', ?)").run(hashPassword(PASSWORD), new Date().toISOString());
  first.close();
  const again = openDb(file);
  assert.equal(again.prepare("SELECT active FROM users WHERE username = 'olddesk'").get().active, 0);
  again.close();
  rmSync(dir, { recursive: true, force: true });
});

test('pages send the Referer that OpenStreetMap requires for map tiles, and allow its images', async () => {
  const res = await fetch(`${base}/`);
  assert.equal(res.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
  assert.match(res.headers.get('content-security-policy'), /img-src[^;]*https:\/\/tile\.openstreetmap\.org/);
});

test('the change counter moves when something changes, and needs a sign-in', async () => {
  const c = await ready();
  assert.equal((await client().get('/version')).status, 401);
  const before = (await c.ana.get('/version')).data.v;
  await c.ana.post('/orders', orderBody(c.address, [{ item_id: ids.items.SLIM, qty: 1 }]));
  assert.ok((await c.ana.get('/version')).data.v > before);
});

test('writes must be JSON from this site', async () => {
  const form = await fetch(`${base}/api/auth/logout`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'a=1' });
  assert.equal(form.status, 415);
  const cross = await fetch(`${base}/api/auth/logout`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example' }, body: '{}' });
  assert.equal(cross.status, 403);
});

/* ---------- the dispatch rules from Aram (2024) ---------- */
const clock = (hhmm) => ({ today: '2026-11-04', minutes: hhmm });
const rules = { minGallons: 12, cutoffMinutes: 120 };
const o = (id, gallons, zone = 'A', time_window = 'morning', delivery_date = '2026-11-04') => ({ id, gallons, zone, time_window, delivery_date });

test('a batch holds until it has enough gallons', () => {
  const [b] = suggestBatches([o(1, 5), o(2, 3)], rules, clock(8 * 60));
  assert.equal(b.decision, 'hold');
  assert.equal(b.gallons, 8);
  assert.equal(b.gallons_short, 4);
});
test('a batch goes as soon as it reaches the quantity', () => {
  assert.equal(suggestBatches([o(1, 7), o(2, 5)], rules, clock(8 * 60))[0].decision, 'ready_quantity');
});
test('a small batch still goes by the deadline', () => {
  assert.equal(suggestBatches([o(1, 1)], rules, clock(9 * 60 + 59))[0].decision, 'hold');
  assert.equal(suggestBatches([o(1, 1)], rules, clock(10 * 60))[0].decision, 'ready_deadline');
});
test('a batch past its window, or from an earlier day, is overdue and comes first', () => {
  const list = suggestBatches([o(1, 20, 'B'), o(2, 1, 'A', 'morning', '2026-11-03')], rules, clock(8 * 60));
  assert.equal(list[0].decision, 'overdue');
  assert.equal(suggestBatches([o(1, 1)], rules, clock(12 * 60))[0].decision, 'overdue');
});
test('tomorrow is scheduled, and areas and windows batch apart', () => {
  assert.equal(suggestBatches([o(1, 50, 'A', 'morning', '2026-11-05')], rules, clock(8 * 60))[0].decision, 'scheduled');
  assert.equal(suggestBatches([o(1, 1, 'A'), o(2, 1, 'B'), o(3, 1, 'A', 'afternoon')], rules, clock(8 * 60)).length, 3);
});
test('stops run nearest-next from the station, with unpinned stops last', () => {
  const station = { lat: 0, lng: 0 };
  const route = orderStops([{ id: 'far', lat: 0, lng: 3 }, { id: 'none', lat: null, lng: null }, { id: 'near', lat: 0, lng: 1 }, { id: 'mid', lat: 0, lng: 2 }], station);
  assert.deepEqual(route.map((s) => s.id), ['near', 'mid', 'far', 'none']);
});

test('a fresh station has its logins, stock and drivers on duty, and not one order', async () => {
  const { mkdtempSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = mkdtempSync(join(tmpdir(), 'wb-fresh-'));
  try {
    const file = join(dir, 'fresh.db');
    buildFreshDb(file);
    const f = openDb(file);
    const n = (table) => f.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;
    for (const table of ['orders', 'order_items', 'order_events', 'runs', 'run_loads', 'payments', 'issues']) assert.equal(n(table), 0, `${table} should be empty`);
    assert.deepEqual(f.prepare('SELECT username FROM users ORDER BY username').all().map((u) => u.username), ['christien', 'kasther', 'manager', 'nathan', 'ryan']);
    assert.equal(n('customers'), 1);
    assert.equal(f.prepare("SELECT COUNT(*) AS n FROM addresses WHERE status = 'verified'").get().n, 2);
    assert.equal(n('driver_weekdays'), 6); // each of the three drivers works two days a week
    // the only stock movements are the opening counts
    assert.equal(f.prepare("SELECT COUNT(*) AS n FROM stock_movements WHERE reason != 'opening_count' AND note != 'Opening count'").get().n, 0);
    f.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

/* ---------- the driver schedule is enforced ---------- */
test('a driver who is off duty that day cannot be sent out, and can once marked on', async () => {
  const c = await ready();
  const o = await confirmedOrder(c, [{ item_id: ids.items.ROUND, qty: 2 }]);
  db.prepare('DELETE FROM driver_weekdays WHERE driver_id = ?').run(ids.driver);
  const refused = await c.desk.post('/runs', { driver_id: ids.driver, order_ids: [o.id] });
  assert.equal(refused.status, 409);
  assert.equal(refused.data.error, 'driver_off_duty');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM runs').get().n, 0);
  assert.equal((await c.desk.post('/schedule', { driver_id: ids.driver, date: o.delivery_date, on: true })).status, 200);
  assert.equal((await c.desk.post('/runs', { driver_id: ids.driver, order_ids: [o.id] })).status, 201);
});

test('a driver with an open trip that day cannot be taken off duty until it is cancelled', async () => {
  const c = await ready();
  const o = await confirmedOrder(c, [{ item_id: ids.items.ROUND, qty: 2 }]);
  const run = (await c.desk.post('/runs', { driver_id: ids.driver, order_ids: [o.id] })).data;
  const { run_date: day } = db.prepare('SELECT run_date FROM runs WHERE id = ?').get(run.id);
  const blocked = await c.desk.post('/schedule', { driver_id: ids.driver, date: day, on: false });
  assert.equal(blocked.status, 409);
  assert.equal(blocked.data.error, 'driver_has_trip');
  assert.equal((await c.desk.post(`/runs/${run.id}/cancel`)).status, 200);
  assert.equal((await c.desk.post('/schedule', { driver_id: ids.driver, date: day, on: false })).status, 200);
});

test('the dispatch board lists the days each driver is on duty, so a later trip is checked against its own day', async () => {
  const c = await ready();
  const tomorrow = addDays(localDate(), 1);
  await c.desk.post('/schedule', { driver_id: ids.driver, date: tomorrow, on: false });
  const board = (await c.desk.get('/dispatch')).data;
  const one = board.drivers.find((d) => d.id === ids.driver);
  const two = board.drivers.find((d) => d.id === ids.driver2);
  assert.ok(one.shift_days.includes(board.today));
  assert.ok(!one.shift_days.includes(tomorrow));
  assert.ok(two.shift_days.includes(tomorrow));
});

/* ---------- the weekly pattern: set once, repeats every week ---------- */
const weekdayIndex = (d) => (new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7;
// the Monday of a week some way ahead, so the test has nothing in it yet
const mondayAhead = (weeks) => { const d = addDays(localDate(), weeks * 7); return addDays(d, -weekdayIndex(d)); };

test('a weekly pattern repeats every week, and one date can be changed without touching the rest', async () => {
  const c = await ready();
  // Monday and Tuesday every week
  assert.equal((await c.desk.post('/schedule/weekdays', { driver_id: ids.driver2, days: [0, 1] })).status, 200);
  const first = mondayAhead(10);
  const later = mondayAhead(30);
  const week = async (start) => (await c.desk.get(`/schedule?start=${start}`)).data.drivers.find((d) => d.id === ids.driver2);
  assert.deepEqual((await week(first)).shifts, [first, addDays(first, 1)]);
  assert.deepEqual((await week(later)).shifts, [later, addDays(later, 1)]); // months on, no renewing
  assert.deepEqual((await week(first)).weekdays, [0, 1]);

  // that Monday only: off
  await c.desk.post('/schedule', { driver_id: ids.driver2, date: first, on: false });
  assert.deepEqual((await week(first)).shifts, [addDays(first, 1)]);
  assert.deepEqual((await week(addDays(first, 7))).shifts, [addDays(first, 7), addDays(first, 8)]); // next Monday is untouched
  // and back on again
  await c.desk.post('/schedule', { driver_id: ids.driver2, date: first, on: true });
  assert.deepEqual((await week(first)).shifts, [first, addDays(first, 1)]);

  // an extra day, that Friday only
  const friday = addDays(first, 4);
  await c.desk.post('/schedule', { driver_id: ids.driver2, date: friday, on: true });
  assert.deepEqual((await week(first)).shifts, [first, addDays(first, 1), friday]);
  assert.deepEqual((await week(addDays(first, 7))).shifts, [addDays(first, 7), addDays(first, 8)]);
});

test('the weekly pattern decides who can be sent out, and a pattern that would strand a trip is refused', async () => {
  const c = await ready();
  const today0 = weekdayIndex(localDate());
  const other = (today0 + 3) % 7;
  // the driver works only a day that is not today: they cannot be sent out today
  await c.desk.post('/schedule/weekdays', { driver_id: ids.driver, days: [other] });
  const o = await confirmedOrder(c, [{ item_id: ids.items.ROUND, qty: 2 }]);
  assert.equal((await c.desk.post('/runs', { driver_id: ids.driver, order_ids: [o.id] })).data.error, 'driver_off_duty');
  // working today, they can; then today cannot be dropped from the pattern while the trip is open
  await c.desk.post('/schedule/weekdays', { driver_id: ids.driver, days: [other, today0] });
  assert.equal((await c.desk.post('/runs', { driver_id: ids.driver, order_ids: [o.id] })).status, 201);
  const refused = await c.desk.post('/schedule/weekdays', { driver_id: ids.driver, days: [other] });
  assert.equal(refused.status, 409);
  assert.equal(refused.data.error, 'driver_has_trip');
  assert.deepEqual((await c.desk.get('/schedule')).data.drivers.find((d) => d.id === ids.driver).weekdays, [Math.min(other, today0), Math.max(other, today0)]);
  // only the order desk can set it, and the days must be real
  assert.equal((await (await as('drive')).post('/schedule/weekdays', { driver_id: ids.driver, days: [0] })).status, 403);
  assert.equal((await c.desk.post('/schedule/weekdays', { driver_id: ids.driver, days: [7] })).status, 400);
});

test('a fresh station has the three drivers on their weekly days, and nobody on Sunday', () => {
  const dir = mkdtempSync(join(tmpdir(), 'wb-week-'));
  try {
    const f = openDb(join(dir, 'w.db'));
    seedFresh(f);
    const days = Object.fromEntries(f.prepare('SELECT u.username, group_concat(w.weekday) AS d FROM driver_weekdays w JOIN users u ON u.id = w.driver_id GROUP BY u.username').all().map((r) => [r.username, r.d.split(',').map(Number).sort()]));
    assert.deepEqual(days, { ryan: [0, 1], nathan: [2, 3], kasther: [4, 5] });
    f.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
