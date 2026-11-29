// Demo data for trying the app and for the project defence. Every historical order is played through the
// real business rules on a moved clock, so the reports, ledger and balances agree with each other by
// construction. All people, addresses, prices and phone numbers here are made up.
import { rmSync, renameSync, existsSync, copyFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb } from './db.js';
import { createServices } from './services.js';
import { hashPassword } from './auth.js';
import { findStreet } from './geo.js';
import { setNow, now, localDate, localMinutes, localToDate, addDays, iso } from './lib.js';

// The starting password of every account made here. Never created when NODE_ENV=production.
export const DEMO_PASSWORD = 'waterbonia-demo';

// [username, name, phone, vehicle, capacity, weekdays on duty every week: Monday = 0 ... Sunday = 6]. Nobody works Sunday.
const DRIVER_ROWS = [
  ['ryan', 'Ryan Gabriel Laxamana', '0917 555 0303', 'Tricycle with sidecar', 20, [0, 1]], // Monday, Tuesday
  ['nathan', 'Nathan Daniel Perez', '0917 555 0304', 'Multicab van', 40, [2, 3]], // Wednesday, Thursday
  ['kasther', 'Kasther Troi Segarra', '0917 555 0305', 'Tricycle with sidecar', 20, [4, 5]], // Friday, Saturday
];
// what the station holds on the first day: [item, filled, empties]
const OPENING_STOCK = [['ROUND', 90, 30], ['SLIM', 80, 30], ['DISP', 12, 0], ['CAP_ROUND', 1500, 0], ['CAP_BIG', 1500, 0], ['CAP_INNER', 200, 0], ['CAP_SMALL', 200, 0], ['SEAL', 2400, 0], ['FAUCET', 30, 0]];

const peso = (n) => n * 100;
const HISTORY_DAYS = 70;

// AQUA GAB's own price list. A new gallon with refill (₱200) is the refill (₱30) plus the container (₱170).
const ITEMS = [
  { code: 'ROUND', name: 'Round gallon, 20 liters', short_name: 'Round', category: 'container', unit: 'gallon', low_at: 25, refillable: 1, orderable: 1, price: peso(30), container: peso(170) },
  { code: 'SLIM', name: 'Slim gallon, 20 liters', short_name: 'Slim', category: 'container', unit: 'gallon', low_at: 25, refillable: 1, orderable: 1, price: peso(30), container: peso(170) },
  // smaller refills are filled to order, into the customer's own container, so no stock count is kept
  { code: 'L10', name: 'Refill, 10 liters', short_name: '10 L', category: 'refill', unit: 'refill', low_at: 0, refillable: 0, orderable: 1, track: 0, price: peso(15), container: null },
  { code: 'L8', name: 'Refill, 8 liters', short_name: '8 L', category: 'refill', unit: 'refill', low_at: 0, refillable: 0, orderable: 1, track: 0, price: peso(10), container: null },
  { code: 'L7', name: 'Refill, 7 liters', short_name: '7 L', category: 'refill', unit: 'refill', low_at: 0, refillable: 0, orderable: 1, track: 0, price: peso(10), container: null },
  { code: 'L6', name: 'Refill, 6 liters', short_name: '6 L', category: 'refill', unit: 'refill', low_at: 0, refillable: 0, orderable: 1, track: 0, price: peso(5), container: null },
  { code: 'GAL_EMPTY', name: 'Gallon without refill', short_name: 'Empty gallon', category: 'container', unit: 'piece', low_at: 0, refillable: 0, orderable: 1, track: 0, price: peso(170), container: null },
  { code: 'FAUCET', name: 'Faucet (gripo)', short_name: 'Faucet', category: 'consumable', unit: 'piece', low_at: 10, refillable: 0, orderable: 1, price: peso(25), container: null },
  { code: 'CAP_INNER', name: 'Inner cap (transparent)', short_name: 'Inner cap', category: 'consumable', unit: 'piece', low_at: 50, refillable: 0, orderable: 1, price: peso(10), container: null },
  { code: 'CAP_ROUND', name: 'Round gallon cap', short_name: 'Round cap', category: 'consumable', unit: 'piece', low_at: 100, refillable: 0, orderable: 1, price: peso(10), container: null },
  { code: 'CAP_BIG', name: 'Big cap', short_name: 'Big cap', category: 'consumable', unit: 'piece', low_at: 100, refillable: 0, orderable: 1, price: peso(15), container: null },
  { code: 'CAP_SMALL', name: 'Small cap', short_name: 'Small cap', category: 'consumable', unit: 'piece', low_at: 50, refillable: 0, orderable: 1, price: peso(10), container: null },
  // used at the station, not on the price list
  { code: 'SEAL', name: 'Heat-shrink tubing', short_name: 'Heat-shrink', category: 'consumable', unit: 'piece', low_at: 200, refillable: 0, orderable: 0, price: null, container: null },
  { code: 'DISP', name: 'Bottle dispenser', short_name: 'Dispenser', category: 'equipment', unit: 'piece', low_at: 3, refillable: 0, orderable: 0, price: null, container: null },
];

export function seedBase(db) {
  const ins = db.prepare('INSERT INTO items (code, name, short_name, category, unit, low_at, refillable, orderable, track_stock, price_cents, container_price_cents) VALUES (?,?,?,?,?,?,?,?,?,?,?)');
  for (const i of ITEMS) ins.run(i.code, i.name, i.short_name, i.category, i.unit, i.low_at, i.refillable, i.orderable, i.track ?? 1, i.price, i.container);
}

// The streets are real streets of the barangay. The people, house numbers, gates and pins on them are made up.
const onStreet = (name, along = 0.5) => {
  const line = findStreet(name).lines.reduce((a, b) => (b.length > a.length ? b : a));
  const [lat, lng] = line[Math.floor((line.length - 1) * along)];
  return { street: name, lat, lng };
};
const CUSTOMERS = [
  { name: 'Christien Michael Jimenez', phone: '0917 555 0121', username: 'christien', addresses: [
    { label: 'Home', house_no: '14-C', ...onStreet('Sampaguita Street', 0.3), landmark: 'Green gate beside the sari-sari store' },
    { label: 'Shop', house_no: '220-A', ...onStreet('Queens Avenue', 0.4), landmark: 'Salon with a blue awning, across the basketball court' },
  ] },
  { name: 'Kusina ni Tess', phone: '0917 555 0132', addresses: [{ label: 'Eatery', house_no: '88-B', ...onStreet('Dahlia Street', 0.6), landmark: 'Corner lot with a yellow signboard' }] },
  { name: 'Arnel Bautista', phone: '0918 555 0143', addresses: [{ label: 'Home', house_no: 'Blk 40 Lot 12', ...onStreet('Emerald Street', 0.5), landmark: 'Third house from the corner, white fence' }] },
  { name: 'Dra. Liza Mendoza Clinic', phone: '0919 555 0154', addresses: [{ label: 'Clinic', house_no: '5-D', ...onStreet('North Street', 0.5), landmark: 'Second floor, above the pharmacy' }] },
  { name: 'Jun Pascual', phone: '0920 555 0165', addresses: [{ label: 'Home', house_no: '31-B', ...onStreet('Samonte Road', 0.3), landmark: 'Narrow alley behind the bakery, ask for Kuya Jun' }] },
  { name: 'Grace Fernandez', phone: '0921 555 0176', addresses: [{ label: 'Home', house_no: '70-A', ...onStreet('General Luis Street', 0.5), landmark: 'Orange gate, beside the hardware store' }] },
  { name: 'Tres Marias Dorm', phone: '0922 555 0187', addresses: [{ label: 'Dormitory', house_no: '102-E', ...onStreet('Ruby Street', 0.5), landmark: 'Four-storey pink building beside the printing shop' }] },
  { name: 'Ben Aquino', phone: '0923 555 0198', addresses: [{ label: 'Home', house_no: '19-F', ...onStreet('Luisito Street', 0.5), landmark: 'Beside the tricycle terminal' }] },
  { name: 'Nena Ramos', phone: '0925 555 0209', addresses: [{ label: 'Home', house_no: '63-G', ...onStreet('Topaz Street', 0.5), landmark: 'Red roof, end of the street' }] },
  { name: 'Coffee at Kanto', phone: '0926 555 0210', addresses: [{ label: 'Cafe', house_no: '1-H', ...onStreet('Queens Avenue', 0.7), landmark: 'Corner shop with the wooden door' }] },
  { name: 'Paolo Lim', phone: '0927 555 0221', addresses: [{ label: 'Home', house_no: 'Unit 3, 44-J', street: 'Samonte Road', landmark: 'Apartment behind the water pump', lat: null, lng: null }] },
  { name: 'Rosa Santiago', phone: '0928 555 0232', addresses: [{ label: 'Home', house_no: '9-K', ...onStreet('Saint Jude Street', 0.5), landmark: 'Beside the small chapel' }] },
];

// Small seeded generator, so re-seeding gives the same history.
function rng(seed) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

export function seedDemo(db) {
  seedBase(db);
  const realNow = now();
  const today = localDate(realNow);
  const svc = createServices(db);
  const rand = rng(20261104);
  const pick = (arr) => arr[Math.floor(rand() * arr.length)];
  const hash = hashPassword(DEMO_PASSWORD);
  const at = (date, minutes) => setNow(localToDate(date, minutes));

  const addUser = (username, fullName, phone, role) => Number(db.prepare('INSERT INTO users (username, password_hash, full_name, phone, role, created_at) VALUES (?,?,?,?,?,?)').run(username, hash, fullName, phone, role, iso()).lastInsertRowid);
  const start = addDays(today, -HISTORY_DAYS);
  at(start, 6 * 60);

  const manager = { id: addUser('manager', 'Admin', '0917 555 0301', 'manager'), role: 'manager' };
  const dispatcher = manager; // the admin takes the phone orders and sends out the drivers
  const drivers = DRIVER_ROWS.map(([username, name, phone, vehicle, capacity]) => {
    const id = addUser(username, name, phone, 'driver');
    db.prepare('INSERT INTO driver_profiles (user_id, vehicle, capacity_gallons) VALUES (?,?,?)').run(id, vehicle, capacity);
    return { id, role: 'driver', capacity };
  });

  const customers = CUSTOMERS.map((c) => {
    const userId = c.username ? addUser(c.username, c.name, c.phone, 'customer') : null;
    const customerId = Number(db.prepare('INSERT INTO customers (user_id, name, phone, created_at) VALUES (?,?,?,?)').run(userId, c.name, c.phone, iso()).lastInsertRowid);
    const addresses = c.addresses.map((a) => svc.createAddress(manager, { customer_id: customerId, contact_name: c.name, contact_phone: c.phone, ...a }));
    return { id: customerId, userId, name: c.name, addresses };
  });
  customers.forEach((c) => c.addresses.forEach((a) => svc.verifyAddress(dispatcher, a.id, { how: 'call' })));

  const itemId = Object.fromEntries(db.prepare('SELECT id, code FROM items').all().map((r) => [r.code, r.id]));
  const round = itemId.ROUND;
  const slim = itemId.SLIM;
  for (const [code, full, empty] of OPENING_STOCK) {
    const item = db.prepare('SELECT id FROM items WHERE code = ?').get(code);
    svc.receiveStock(manager, { item_id: item.id, qty: full, note: 'Opening count' });
    if (empty) svc.receiveStock(manager, { item_id: item.id, qty: empty, bucket: 'empty', note: 'Opening count' });
  }
  // gallons already sitting with customers when the system started
  svc.move(round, null, 'customer', 60, 'opening_count', { note: 'Opening count', actorId: manager.id });
  svc.move(slim, null, 'customer', 60, 'opening_count', { note: 'Opening count', actorId: manager.id });

  const makeLines = (c) => {
    const business = c.addresses[0].label !== 'Home';
    const big = () => (business ? 2 + Math.floor(rand() * 4) : 1 + Math.floor(rand() * 2));
    const roll = rand();
    if (roll < 0.42) return [{ item_id: round, qty: big() }];
    if (roll < 0.8) return [{ item_id: slim, qty: big() }];
    if (roll < 0.91) return [{ item_id: round, qty: 1 + Math.floor(rand() * 2) }, { item_id: slim, qty: 1 + Math.floor(rand() * 2) }];
    if (roll < 0.97) return [{ item_id: rand() < 0.5 ? itemId.L10 : itemId.L6, qty: 1 + Math.floor(rand() * 2) }];
    return [{ item_id: slim, qty: 1, new_containers: 1 }, { item_id: itemId.FAUCET, qty: 1 }];
  };

  // two addresses that keep going wrong, so the recurring-errors report has something real to surface
  const trouble = [customers[4].addresses[0], customers[10].addresses[0]];

  /* ---------- play back the past ten weeks ---------- */
  let nextDriver = 0;
  for (let back = HISTORY_DAYS; back >= 1; back -= 1) {
    const date = addDays(today, -back);
    const dow = new Date(`${date}T00:00:00Z`).getUTCDay();
    drivers.forEach((d, i) => {
      if (dow === 0 && i === 2) return;
      svc.setShift(manager, { driver_id: d.id, date, on: true });
    });
    if (dow === 0 && rand() < 0.5) continue;

    at(date, 6 * 60);
    // the station restocks through the weeks, as any real one would
    for (const item of svc.inventory()) {
      if (item.refillable && item.buckets.full + item.buckets.empty < 50) svc.receiveStock(manager, { item_id: item.id, qty: 30, note: 'New containers from the supplier' });
      if (!item.refillable && item.buckets.full <= item.low_at) svc.receiveStock(manager, { item_id: item.id, qty: item.low_at * 4, note: 'Supplier delivery' });
    }
    const inv = svc.inventory();
    for (const id of [round, slim]) {
      const item = inv.find((i) => i.id === id);
      const fill = Math.min(item.buckets.empty, Math.max(0, 70 - item.buckets.full));
      if (fill > 0) svc.refill(dispatcher, { item_id: id, qty: fill });
    }

    const count = 6 + Math.floor(rand() * 7);
    const plan = { morning: [], afternoon: [] };
    at(date, 6 * 60 + 30);
    for (let i = 0; i < count; i += 1) {
      const c = pick(customers);
      const address = pick(c.addresses);
      const win = rand() < 0.6 ? 'morning' : 'afternoon';
      const order = svc.createOrder(c.userId ? { id: c.userId, role: 'customer' } : dispatcher, {
        customer_id: c.id, address_id: address.id, delivery_date: date, time_window: win, items: makeLines(c),
      });
      if (db.prepare('SELECT status FROM addresses WHERE id = ?').get(address.id).status !== 'verified') {
        svc.verifyAddress(dispatcher, address.id, { how: 'call' });
      }
      svc.confirmOrder(dispatcher, order.id);
      plan[win].push(order);
    }

    for (const [win, orders] of Object.entries(plan)) {
      if (!orders.length) continue;
      const base = win === 'morning' ? 8 * 60 : 13 * 60;
      at(date, base - 15);
      // split into trucks by capacity
      const pool = [...orders];
      while (pool.length) {
        let driver = drivers[nextDriver % drivers.length];
        nextDriver += 1;
        if (dow === 0 && driver === drivers[2]) driver = drivers[0];
        const batch = [];
        let units = 0;
        while (pool.length && batch.length < 5 && units + pool[0].units <= driver.capacity) {
          const o = pool.shift();
          batch.push(o);
          units += o.units;
        }
        if (!batch.length) { batch.push(pool.shift()); }
        const run = svc.createRun(dispatcher, { driver_id: driver.id, order_ids: batch.map((o) => o.id) });
        const actor = { id: run.driver_id, role: 'driver' };
        svc.departRun(actor, run.id, {});
        let clock = base + 10 + Math.floor(rand() * 15);
        for (const stop of svc.runDetail(run.id).orders) {
          clock += 15 + Math.floor(rand() * 20);
          // about one in ten runs late
          const slip = rand() < 0.08 ? 150 + Math.floor(rand() * 80) : 0;
          at(date, clock + slip);
          const troubled = trouble.some((a) => a.id === stop.address.id);
          const roll = rand();
          if ((troubled && roll < 0.2) || roll < 0.04) {
            const reason = troubled ? pick(['cannot_find', 'wrong_address', 'cannot_find']) : pick(['customer_unavailable', 'customer_unavailable', 'cannot_find']);
            svc.failOrder(actor, stop.id, { reason, notes: reason === 'cannot_find' ? 'Landmark did not match what is there' : null });
          } else {
            const shortOne = rand() < 0.03 && stop.items[0].qty > 1;
            const method = rand();
            svc.deliverOrder(actor, stop.id, {
              lines: stop.items.map((it, k) => {
                const delivered = shortOne && k === 0 ? it.qty - 1 : it.qty;
                const swap = delivered - Math.min(it.new_containers, delivered);
                return { item_id: it.item_id, delivered_qty: delivered, empties_collected: it.refillable ? Math.max(0, swap - (rand() < 0.1 ? 1 : 0)) : 0 };
              }),
              payment: { method: method < 0.75 ? 'cash' : method < 0.93 ? 'gcash' : 'unpaid', reference: null },
            });
            if (rand() < 0.012) svc.reportIssue(manager, stop.id, { type: 'wrong_gallon_type', notes: 'Customer asked for slim, got round' });
          }
        }
        at(date, clock + 30);
        const final = svc.runDetail(run.id);
        const shortCount = rand() < 0.06;
        svc.closeRun(actor, run.id, {
          counts: final.loads.map((l, k) => {
            const use = final.need.find((n) => n.item_id === l.item_id);
            const full = l.loaded - (use?.delivered ?? 0);
            const empty = use?.empties ?? 0;
            return { item_id: l.item_id, full, empty: l.refillable ? Math.max(0, empty - (shortCount && k === 0 ? 1 : 0)) : 0 };
          }),
        });
      }
    }

    // the admin deals with yesterday's failures: fix the address, then either resend or close
    at(date, 18 * 60);
    for (const o of svc.listOrders(manager, { status: 'failed' })) {
      if (o.address.status !== 'verified') svc.verifyAddress(dispatcher, o.address.id, { how: 'call' });
      svc.cancelOrder(dispatcher, o.id, { reason: 'Customer will reorder' });
    }
    for (const issue of svc.listIssues(manager, { status: 'open' })) {
      svc.resolveIssue(manager, issue.id, { resolution: issue.type === 'inventory_variance' ? 'Recounted with the driver' : 'Called the customer and updated the record' });
    }
  }

  /* ---------- today, left in motion so every screen has work on it ---------- */
  const minutesNow = localMinutes(realNow);
  const activeWindow = minutesNow < 12 * 60 ? 'morning' : 'afternoon';
  const nextWindow = minutesNow < 12 * 60 ? 'afternoon' : 'morning';
  const nextDate = minutesNow < 12 * 60 ? today : addDays(today, 1);
  const windowStart = activeWindow === 'morning' ? 8 * 60 : 13 * 60;
  const earlier = (mins) => Math.min(mins, Math.max(minutesNow - 5, 6 * 60));

  for (let i = 0; i < 8; i += 1) {
    const date = addDays(today, i);
    drivers.forEach((d, k) => {
      if (new Date(`${date}T00:00:00Z`).getUTCDay() === 0 && k === 2) return;
      svc.setShift(manager, { driver_id: d.id, date, on: true });
    });
  }

  at(today, 6 * 60);
  for (const id of [round, slim]) {
    const item = svc.inventory().find((i) => i.id === id);
    const fill = Math.min(item.buckets.empty, Math.max(0, 60 - item.buckets.full));
    if (fill > 0) svc.refill(dispatcher, { item_id: id, qty: fill });
  }

  const place = (c, addressIndex, win, date, items, notes) => svc.createOrder(c.userId ? { id: c.userId, role: 'customer' } : dispatcher, {
    customer_id: c.id, address_id: c.addresses[addressIndex].id, delivery_date: date, time_window: win, items, notes,
  });

  at(today, earlier(windowStart - 60));
  // Ryan's run is out on the road, with Christien's stop still ahead of them
  const outOrders = [
    place(customers[1], 0, activeWindow, today, [{ item_id: slim, qty: 4 }]),
    place(customers[0], 0, activeWindow, today, [{ item_id: slim, qty: 2 }, { item_id: round, qty: 1 }], 'Please ring the bell twice'),
    place(customers[8], 0, activeWindow, today, [{ item_id: round, qty: 2 }]),
    place(customers[2], 0, activeWindow, today, [{ item_id: round, qty: 3 }]),
    place(customers[3], 0, activeWindow, today, [{ item_id: slim, qty: 3 }]),
  ];
  outOrders.forEach((o) => svc.confirmOrder(dispatcher, o.id));
  at(today, earlier(windowStart - 15));
  const outRun = svc.createRun(dispatcher, { driver_id: drivers[0].id, order_ids: outOrders.map((o) => o.id) });
  svc.setSequence(dispatcher, outRun.id, { order_ids: outOrders.map((o) => o.id) });
  svc.departRun({ id: drivers[0].id, role: 'driver' }, outRun.id, { spares: [{ item_id: slim, qty: 1 }] });
  at(today, earlier(windowStart + 20));
  svc.deliverOrder({ id: drivers[0].id, role: 'driver' }, outOrders[0].id, { lines: [{ item_id: slim, delivered_qty: 4, empties_collected: 4 }], payment: { method: 'cash' } });

  // Nathan has a planned run waiting to load
  const plannedOrders = [
    place(customers[6], 0, activeWindow, today, [{ item_id: round, qty: 6 }]),
    place(customers[7], 0, activeWindow, today, [{ item_id: slim, qty: 2 }]),
    place(customers[11], 0, activeWindow, today, [{ item_id: round, qty: 2 }]),
  ];
  plannedOrders.forEach((o) => svc.confirmOrder(dispatcher, o.id));
  svc.createRun(dispatcher, { driver_id: drivers[1].id, order_ids: plannedOrders.map((o) => o.id) });

  // confirmed and waiting: one batch big enough to go, one still consolidating
  const waiting = [
    place(customers[9], 0, activeWindow, today, [{ item_id: slim, qty: 6 }]),
    place(customers[0], 1, activeWindow, today, [{ item_id: slim, qty: 4 }]),
    place(customers[3], 0, activeWindow, today, [{ item_id: round, qty: 3 }]),
    place(customers[5], 0, activeWindow, today, [{ item_id: slim, qty: 2 }]),
  ];
  waiting.forEach((o) => svc.confirmOrder(dispatcher, o.id));

  // the morning's new orders that still need a person: a new customer whose address nobody has checked,
  // and one whose landmark a driver has just reported as wrong
  const newCustomer = svc.createCustomer(dispatcher, {
    name: 'Carlo Mercado', phone: '0929 555 0243',
    address: { label: 'Home', house_no: '27-L', street: 'Rosal Street', landmark: 'Near the water tank', lat: null, lng: null },
  });
  place({ id: newCustomer.id, userId: null, addresses: newCustomer.addresses }, 0, nextWindow, nextDate, [{ item_id: slim, qty: 2 }, { item_id: itemId.FAUCET, qty: 1 }]);
  place(customers[4], 0, nextWindow, nextDate, [{ item_id: round, qty: 2 }]);
  place(customers[11], 0, nextWindow, nextDate, [{ item_id: slim, qty: 1 }]);

  // one failed stop from this morning's other truck, waiting for a decision
  const failRunOrders = [place(customers[10], 0, activeWindow, today, [{ item_id: round, qty: 2 }])];
  failRunOrders.forEach((o) => svc.confirmOrder(dispatcher, o.id));
  const failRun = svc.createRun(dispatcher, { driver_id: drivers[2].id, order_ids: failRunOrders.map((o) => o.id) });
  svc.departRun({ id: drivers[2].id, role: 'driver' }, failRun.id, {});
  at(today, earlier(windowStart + 35));
  svc.failOrder({ id: drivers[2].id, role: 'driver' }, failRunOrders[0].id, { reason: 'cannot_find', notes: 'No water pump on that street. Customer phone did not answer.' });
  svc.closeRun({ id: drivers[2].id, role: 'driver' }, failRun.id, { counts: [{ item_id: round, full: 2, empty: 0 }] });
  // Jun's landmark was reported as wrong on an earlier run and is still waiting for a call
  db.prepare("UPDATE addresses SET status = 'needs_review' WHERE id = ?").run(customers[4].addresses[0].id);

  setNow(null);
}

// A brand-new station: the four logins, one verified customer, the opening stock and the drivers' schedule.
// No orders, trips, payments or history of any kind.
export function seedFresh(db) {
  seedBase(db);
  const svc = createServices(db);
  const hash = hashPassword(DEMO_PASSWORD);
  const addUser = (username, fullName, phone, role) => Number(db.prepare('INSERT INTO users (username, password_hash, full_name, phone, role, created_at) VALUES (?,?,?,?,?,?)').run(username, hash, fullName, phone, role, iso()).lastInsertRowid);

  const manager = { id: addUser('manager', 'Admin', '0917 555 0301', 'manager'), role: 'manager' };
  DRIVER_ROWS.forEach(([username, name, phone, vehicle, capacity, weekdays]) => {
    const id = addUser(username, name, phone, 'driver');
    db.prepare('INSERT INTO driver_profiles (user_id, vehicle, capacity_gallons) VALUES (?,?,?)').run(id, vehicle, capacity);
    // the weekly pattern repeats for ever, so there is nothing to renew later
    for (const day of weekdays) db.prepare('INSERT INTO driver_weekdays (driver_id, weekday) VALUES (?,?)').run(id, day);
  });

  const c = CUSTOMERS[0]; // the customer login: Christien, with a home and a shop address
  const userId = addUser(c.username, c.name, c.phone, 'customer');
  const customerId = Number(db.prepare('INSERT INTO customers (user_id, name, phone, created_at) VALUES (?,?,?,?)').run(userId, c.name, c.phone, iso()).lastInsertRowid);
  for (const a of c.addresses) {
    const address = svc.createAddress(manager, { customer_id: customerId, contact_name: c.name, contact_phone: c.phone, ...a });
    svc.verifyAddress(manager, address.id, { how: 'call' });
  }

  for (const [code, full, empty] of OPENING_STOCK) {
    const item = db.prepare('SELECT id FROM items WHERE code = ?').get(code);
    svc.receiveStock(manager, { item_id: item.id, qty: full, note: 'Opening count' });
    if (empty) svc.receiveStock(manager, { item_id: item.id, qty: empty, bucket: 'empty', note: 'Opening count' });
  }
  // gallons already sitting with customers when the system starts
  for (const code of ['ROUND', 'SLIM']) {
    const item = db.prepare('SELECT id FROM items WHERE code = ?').get(code);
    svc.move(item.id, null, 'customer', 60, 'opening_count', { note: 'Opening count', actorId: manager.id });
  }

}

// Builds in a temporary file and swaps it in at the end, so a failure can never leave a half-seeded database.
// The database being replaced is first copied to <name>.before-rebuild, so nothing is lost by a rebuild.
export function buildDemoDb(dbPath, seed = seedDemo) {
  const temp = `${dbPath}.building`;
  for (const suffix of ['', '-wal', '-shm']) rmSync(temp + suffix, { force: true });
  const db = openDb(temp);
  try {
    seed(db);
    db.exec('PRAGMA wal_checkpoint(TRUNCATE); PRAGMA journal_mode = DELETE;');
    const count = (t) => db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n;
    const summary = `${count('orders')} orders, ${count('runs')} runs and ${count('stock_movements')} stock movements`;
    db.close();
    if (existsSync(dbPath)) copyFileSync(dbPath, `${dbPath}.before-rebuild`);
    for (const suffix of ['', '-wal', '-shm']) rmSync(dbPath + suffix, { force: true });
    renameSync(temp, dbPath);
    return summary;
  } catch (err) {
    try { db.close(); } catch { /* already closed */ }
    for (const suffix of ['', '-wal', '-shm']) rmSync(temp + suffix, { force: true });
    throw err;
  }
}

export const buildFreshDb = (dbPath) => buildDemoDb(dbPath, seedFresh);

// npm run seed          a brand-new station, no orders
// npm run seed:history  the same station with ten weeks of past orders, for trying the reports
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const dbPath = process.env.WB_DB || join(dirname(fileURLToPath(import.meta.url)), '../data/waterbonia.db');
  const history = process.argv.includes('--history');
  try {
    console.log(`Created ${(history ? buildDemoDb : buildFreshDb)(dbPath)}.`);
  } catch (err) {
    if (err.code === 'EBUSY' || err.code === 'EPERM') console.error('The database is in use. Stop the server (Ctrl+C), then run this again.');
    else console.error(err);
    process.exit(1);
  }
}
