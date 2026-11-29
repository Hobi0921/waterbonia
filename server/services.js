// The business rules of Waterbonia. Routes check who is asking; these functions enforce what may happen.
import { tx, getSettings } from './db.js';
import { suggestBatches, orderStops } from './dispatch.js';
import { AREA, findStreet, insideArea, zoneOf, spotOf } from './geo.js';
import {
  iso, now, localDate, localMinutes, addDays, WINDOWS, HttpError, bad, forbidden, notFound, conflict,
  str, int, oneOf, dateStr, phone, coords, orderCode, receiptNo,
} from './lib.js';

const FAIL_REASONS = ['wrong_address', 'cannot_find', 'customer_unavailable', 'customer_refused', 'vehicle_problem', 'other'];
const CUSTOMER_REPORTABLE = ['wrong_gallon_type', 'short_delivery', 'damaged_container', 'other'];
const ACTIVE_ORDER = ['pending', 'confirmed', 'assigned', 'out_for_delivery'];
const MAX_QTY = 50;
// which cap each gallon type takes when it is filled at the station
const FILL_CAP = { ROUND: 'CAP_ROUND', SLIM: 'CAP_BIG' };
const isStaff = (u) => u.role === 'manager';

const ORDER_SELECT = `
  SELECT o.*, c.name AS customer_name, c.phone AS customer_phone,
    a.label AS a_label, a.house_no AS a_house_no, a.street AS a_street, a.zone AS a_zone,
    a.house_street AS a_house_street, a.barangay AS a_barangay, a.city AS a_city,
    a.landmark AS a_landmark, a.contact_name AS a_contact_name, a.contact_phone AS a_contact_phone,
    a.lat AS a_lat, a.lng AS a_lng, a.status AS a_status, a.verified_how AS a_verified_how,
    r.driver_id, r.status AS run_status, d.full_name AS driver_name, d.phone AS driver_phone,
    p.id AS payment_id, p.amount_cents AS paid_cents, p.method AS payment_method,
    p.reference AS payment_reference, p.received_at AS payment_at
  FROM orders o
  JOIN customers c ON c.id = o.customer_id
  JOIN addresses a ON a.id = o.address_id
  LEFT JOIN runs r ON r.id = o.run_id
  LEFT JOIN users d ON d.id = r.driver_id
  LEFT JOIN payments p ON p.order_id = o.id`;

export function createServices(db, notify = () => {}) {
  const q = (sql) => db.prepare(sql);
  const placeholders = (arr) => arr.map(() => '?').join(',');

  /* ---------- inventory ledger ---------- */

  const STOCK_CHECKED = new Set(['full', 'empty', 'truck_full', 'truck_empty']);

  function levelOf(itemId, bucket) {
    const row = q(`SELECT COALESCE(SUM(CASE WHEN to_bucket = ? THEN qty ELSE 0 END), 0) - COALESCE(SUM(CASE WHEN from_bucket = ? THEN qty ELSE 0 END), 0) AS n
      FROM stock_movements WHERE item_id = ?`).get(bucket, bucket, itemId);
    return row.n;
  }

  function move(itemId, from, to, qty, reason, { orderId = null, runId = null, note = null, actorId = null } = {}) {
    if (qty === 0) return;
    if (from && STOCK_CHECKED.has(from)) {
      const have = levelOf(itemId, from);
      if (have < qty) {
        const item = q('SELECT name FROM items WHERE id = ?').get(itemId);
        throw conflict('insufficient_stock', `Not enough ${item.name} (${BUCKET_WORDS[from]}): ${have} on record, ${qty} needed.`, { item_id: itemId, have, needed: qty });
      }
    }
    q(`INSERT INTO stock_movements (item_id, from_bucket, to_bucket, qty, reason, order_id, run_id, note, created_by, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?)`).run(itemId, from, to, qty, reason, orderId, runId, note, actorId, iso());
  }

  function inventory() {
    // refills are filled to order, so only things the station keeps a count of appear here
    const items = q('SELECT * FROM items WHERE track_stock = 1 ORDER BY id').all();
    const rows = q(`SELECT item_id, bucket, SUM(delta) AS n FROM (
        SELECT item_id, to_bucket AS bucket, qty AS delta FROM stock_movements WHERE to_bucket IS NOT NULL
        UNION ALL SELECT item_id, from_bucket, -qty FROM stock_movements WHERE from_bucket IS NOT NULL
      ) GROUP BY item_id, bucket`).all();
    const reserved = q(`SELECT oi.item_id, SUM(oi.qty) AS n FROM order_items oi JOIN orders o ON o.id = oi.order_id
      WHERE o.status IN ('confirmed','assigned') GROUP BY oi.item_id`).all();
    const reservedBy = Object.fromEntries(reserved.map((r) => [r.item_id, r.n]));
    return items.map((item) => {
      const buckets = { full: 0, empty: 0, truck_full: 0, truck_empty: 0, customer: 0, write_off: 0 };
      for (const r of rows) if (r.item_id === item.id) buckets[r.bucket] = r.n;
      const held = reservedBy[item.id] ?? 0;
      return { ...item, refillable: !!item.refillable, orderable: !!item.orderable, buckets, reserved: held, available: buckets.full - held, low: buckets.full <= item.low_at };
    });
  }

  function refill(actor, body) {
    const itemId = int(body.item_id, 'Container', { min: 1 });
    const qty = int(body.qty, 'Quantity', { min: 1, max: 1000 });
    const item = q('SELECT * FROM items WHERE id = ?').get(itemId);
    if (!item || !item.refillable) throw bad('Only refillable containers can be filled.');
    const cap = q('SELECT id FROM items WHERE code = ?').get(FILL_CAP[item.code]);
    const seal = q("SELECT id FROM items WHERE code = 'SEAL'").get();
    tx(db, () => {
      move(itemId, 'empty', 'full', qty, 'refill', { actorId: actor.id });
      // each filled gallon uses one cap and one heat-shrink seal
      move(cap.id, 'full', null, qty, 'used_on_refill', { actorId: actor.id });
      move(seal.id, 'full', null, qty, 'used_on_refill', { actorId: actor.id });
    });
    notify({ staff: true });
    return inventory();
  }

  function receiveStock(actor, body) {
    const itemId = int(body.item_id, 'Item', { min: 1 });
    const qty = int(body.qty, 'Quantity', { min: 1, max: 10000 });
    if (!q('SELECT id FROM items WHERE id = ?').get(itemId)) throw notFound('Item');
    const bucket = oneOf(body.bucket ?? 'full', 'Stock type', ['full', 'empty']);
    const note = str(body.note, 'Note', { optional: true, max: 200 });
    tx(db, () => move(itemId, null, bucket, qty, 'received', { note, actorId: actor.id }));
    notify({ staff: true });
    return inventory();
  }

  function adjustStock(actor, body) {
    const itemId = int(body.item_id, 'Item', { min: 1 });
    if (!q('SELECT id FROM items WHERE id = ?').get(itemId)) throw notFound('Item');
    const bucket = oneOf(body.bucket, 'Stock type', ['full', 'empty']);
    const delta = int(body.delta, 'Change', { min: -10000, max: 10000 });
    if (delta === 0) throw bad('Change cannot be zero.');
    const note = str(body.note, 'Reason for the adjustment');
    tx(db, () => {
      if (delta < 0) move(itemId, bucket, 'write_off', -delta, 'adjustment', { note, actorId: actor.id });
      else move(itemId, null, bucket, delta, 'adjustment', { note, actorId: actor.id });
    });
    notify({ staff: true });
    return inventory();
  }

  function movements({ item_id, limit = 100 } = {}) {
    const lim = Math.min(int(Number(limit), 'Limit', { min: 1, max: 500 }), 500);
    const where = item_id ? 'WHERE m.item_id = ?' : '';
    const params = item_id ? [int(Number(item_id), 'Item', { min: 1 }), lim] : [lim];
    return q(`SELECT m.*, i.name AS item_name, i.short_name, u.full_name AS actor_name FROM stock_movements m
      JOIN items i ON i.id = m.item_id LEFT JOIN users u ON u.id = m.created_by
      ${where} ORDER BY m.id DESC LIMIT ?`).all(...params);
  }

  /* ---------- customers and addresses ---------- */

  const customerOfUser = (userId) => q('SELECT * FROM customers WHERE user_id = ?').get(userId);

  function customerIdFor(actor, requested) {
    if (actor.role === 'customer') {
      const c = customerOfUser(actor.id);
      if (!c) throw forbidden();
      return c.id;
    }
    if (!isStaff(actor)) throw forbidden();
    const id = int(Number(requested), 'Customer', { min: 1 });
    if (!q('SELECT id FROM customers WHERE id = ?').get(id)) throw notFound('Customer');
    return id;
  }

  const addressRow = (a) => ({ ...a, archived: !!a.archived });

  function listAddresses(actor, requestedCustomer) {
    const customerId = customerIdFor(actor, requestedCustomer);
    return q('SELECT * FROM addresses WHERE customer_id = ? AND archived = 0 ORDER BY id').all(customerId).map(addressRow);
  }

  // The station only delivers inside its barangay. Barangay and city are set here, never taken from the request.
  function readAddressBody(body) {
    const houseNo = str(body.house_no, 'House, block or lot number', { max: 40 });
    const typed = str(body.street, 'Street', { max: 120 });
    const pin = coords(body.lat, body.lng);
    if (pin.lat != null && !insideArea(pin.lat, pin.lng)) {
      throw bad(`That map pin is outside Barangay ${AREA.name}. We only deliver inside the barangay.`, 'outside_service_area');
    }
    const known = findStreet(typed);
    // the map may be missing a new street, so a pin inside the barangay also proves the address is ours
    if (!known && pin.lat == null) {
      throw bad(`We could not find "${typed}" in Barangay ${AREA.name}. Choose a street from the list, or pin your gate on the map.`, 'unknown_street');
    }
    const street = known?.name ?? typed;
    const spot = spotOf({ ...pin, street });
    return {
      label: str(body.label, 'Label', { max: 40 }),
      house_no: houseNo,
      street,
      house_street: `${houseNo} ${street}`,
      barangay: AREA.name,
      city: AREA.city,
      zone: zoneOf(spot.lat, spot.lng),
      landmark: str(body.landmark, 'Landmark', { min: 4, max: 240 }),
      contact_name: str(body.contact_name, 'Contact name', { max: 80 }),
      contact_phone: phone(body.contact_phone, 'Contact phone'),
      ...pin,
    };
  }

  function insertAddress(customerId, a) {
    const t = iso();
    const { lastInsertRowid } = q(`INSERT INTO addresses (customer_id, label, house_no, street, zone, house_street, barangay, city, landmark, contact_name, contact_phone, lat, lng, created_at, updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(customerId, a.label, a.house_no, a.street, a.zone, a.house_street, a.barangay, a.city, a.landmark, a.contact_name, a.contact_phone, a.lat, a.lng, t, t);
    return Number(lastInsertRowid);
  }

  function createAddress(actor, body) {
    const customerId = customerIdFor(actor, body.customer_id);
    const a = readAddressBody(body);
    const id = insertAddress(customerId, a);
    notify({ staff: true });
    return addressRow(q('SELECT * FROM addresses WHERE id = ?').get(id));
  }

  function loadAddressFor(actor, id) {
    const addr = q('SELECT * FROM addresses WHERE id = ? AND archived = 0').get(int(Number(id), 'Address', { min: 1 }));
    if (!addr) throw notFound('Address');
    if (actor.role === 'customer') {
      const c = customerOfUser(actor.id);
      if (!c || c.id !== addr.customer_id) throw notFound('Address');
    } else if (!isStaff(actor)) throw forbidden();
    return addr;
  }

  const getAddress = (actor, id) => addressRow(loadAddressFor(actor, id));

  // Changing where the customer is throws away the old verification: the point of "verified" is that
  // somebody checked these exact details.
  function updateAddress(actor, id, body) {
    const addr = loadAddressFor(actor, id);
    const a = readAddressBody({ ...addr, ...body, lat: body.lat === undefined ? addr.lat : body.lat, lng: body.lng === undefined ? addr.lng : body.lng });
    const moved = ['house_no', 'street', 'landmark'].some((k) => a[k] !== addr[k]) || a.lat !== addr.lat || a.lng !== addr.lng;
    tx(db, () => {
      if (moved) {
        const busy = q("SELECT COUNT(*) AS n FROM orders WHERE address_id = ? AND status IN ('assigned','out_for_delivery')").get(addr.id).n;
        if (busy) throw conflict('address_in_use', 'A driver already has an order for this address. Call the station to change it.');
      }
      q(`UPDATE addresses SET label=?, house_no=?, street=?, zone=?, house_street=?, barangay=?, city=?, landmark=?, contact_name=?, contact_phone=?, lat=?, lng=?, updated_at=?,
         status = CASE WHEN ? THEN 'unverified' ELSE status END,
         verified_by = CASE WHEN ? THEN NULL ELSE verified_by END,
         verified_at = CASE WHEN ? THEN NULL ELSE verified_at END,
         verified_how = CASE WHEN ? THEN NULL ELSE verified_how END
         WHERE id = ?`).run(a.label, a.house_no, a.street, a.zone, a.house_street, a.barangay, a.city, a.landmark, a.contact_name, a.contact_phone, a.lat, a.lng, iso(), moved ? 1 : 0, moved ? 1 : 0, moved ? 1 : 0, moved ? 1 : 0, addr.id);
      if (moved) {
        for (const o of q("SELECT id FROM orders WHERE address_id = ? AND status = 'confirmed'").all(addr.id)) {
          q("UPDATE orders SET status = 'pending' WHERE id = ?").run(o.id);
          addEvent(o.id, 'pending', 'Address changed, needs checking again', actor.id);
        }
      }
    });
    notify({ staff: true, customerId: addr.customer_id });
    return addressRow(q('SELECT * FROM addresses WHERE id = ?').get(addr.id));
  }

  function archiveAddress(actor, id) {
    const addr = loadAddressFor(actor, id);
    const open = q(`SELECT COUNT(*) AS n FROM orders WHERE address_id = ? AND status IN (${placeholders(ACTIVE_ORDER)})`).get(addr.id, ...ACTIVE_ORDER).n;
    if (open) throw conflict('address_in_use', 'This address has an active order.');
    q('UPDATE addresses SET archived = 1, updated_at = ? WHERE id = ?').run(iso(), addr.id);
    notify({ staff: true });
    return { ok: true };
  }

  function verifyAddress(actor, id, body) {
    if (!isStaff(actor)) throw forbidden();
    const addr = loadAddressFor(actor, id);
    const how = oneOf(body.how, 'Verification method', ['call', 'site']);
    q("UPDATE addresses SET status = 'verified', verified_by = ?, verified_at = ?, verified_how = ?, updated_at = ? WHERE id = ?")
      .run(actor.id, iso(), how, iso(), addr.id);
    notify({ staff: true, customerId: addr.customer_id });
    return addressRow(q('SELECT * FROM addresses WHERE id = ?').get(addr.id));
  }

  function customerBalances(customerIds) {
    if (!customerIds.length) return {};
    const rows = q(`SELECT o.customer_id, oi.item_id, i.short_name,
        SUM(COALESCE(oi.delivered_qty, 0) - MIN(oi.new_containers, COALESCE(oi.delivered_qty, 0)) - COALESCE(oi.empties_collected, 0)) AS owed
      FROM order_items oi JOIN orders o ON o.id = oi.order_id JOIN items i ON i.id = oi.item_id
      WHERE i.refillable = 1 AND o.status = 'delivered' AND o.customer_id IN (${placeholders(customerIds)})
      GROUP BY o.customer_id, oi.item_id`).all(...customerIds);
    const out = {};
    for (const r of rows) if (r.owed > 0) (out[r.customer_id] ??= []).push({ item_id: r.item_id, short_name: r.short_name, owed: r.owed });
    return out;
  }

  function listCustomers(actor, { q: search = '', needs = '' } = {}) {
    if (!isStaff(actor)) throw forbidden();
    const term = `%${String(search).trim().slice(0, 60).replace(/[%_]/g, '')}%`;
    const customers = q(`SELECT c.*, u.username IS NOT NULL AS has_login, u.username, u.active AS login_active,
        (SELECT COUNT(*) FROM orders o WHERE o.customer_id = c.id) AS order_count,
        (SELECT MAX(o.created_at) FROM orders o WHERE o.customer_id = c.id) AS last_order_at
      FROM customers c LEFT JOIN users u ON u.id = c.user_id
      WHERE c.name LIKE ? OR c.phone LIKE ? OR EXISTS (SELECT 1 FROM addresses a WHERE a.customer_id = c.id AND a.archived = 0 AND (a.house_street LIKE ? OR a.zone LIKE ? OR a.landmark LIKE ?))
      ORDER BY c.name LIMIT 200`).all(term, term, term, term, term);
    const ids = customers.map((c) => c.id);
    const addresses = ids.length ? q(`SELECT a.*, (SELECT COUNT(*) FROM issues i WHERE i.address_id = a.id AND i.type IN ('wrong_address','cannot_find')) AS error_count
      FROM addresses a WHERE a.archived = 0 AND a.customer_id IN (${placeholders(ids)}) ORDER BY a.id`).all(...ids) : [];
    const balances = customerBalances(ids);
    let result = customers.map((c) => ({ ...c, has_login: !!c.has_login, login_active: !!c.login_active, addresses: addresses.filter((a) => a.customer_id === c.id).map(addressRow), balances: balances[c.id] ?? [] }));
    if (needs === 'verification') result = result.filter((c) => c.addresses.some((a) => a.status !== 'verified'));
    return result;
  }

  function createCustomer(actor, body) {
    if (!isStaff(actor)) throw forbidden();
    const name = str(body.name, 'Customer name', { max: 80 });
    const tel = phone(body.phone);
    const a = readAddressBody({ ...body.address, contact_name: body.address?.contact_name || name, contact_phone: body.address?.contact_phone || tel });
    const id = tx(db, () => {
      const { lastInsertRowid } = q('INSERT INTO customers (name, phone, created_at) VALUES (?,?,?)').run(name, tel, iso());
      insertAddress(Number(lastInsertRowid), a);
      return Number(lastInsertRowid);
    });
    notify({ staff: true });
    return listCustomers(actor, { q: tel }).find((c) => c.id === id);
  }

  /* ---------- orders ---------- */

  function addEvent(orderId, status, note, actorId) {
    q('INSERT INTO order_events (order_id, status, note, actor_id, created_at) VALUES (?,?,?,?,?)').run(orderId, status, note ?? null, actorId ?? null, iso());
  }

  function hydrate(rows) {
    if (!rows.length) return [];
    const ids = rows.map((r) => r.id);
    const lines = q(`SELECT oi.*, i.code, i.name, i.short_name, i.refillable, i.track_stock, i.category FROM order_items oi JOIN items i ON i.id = oi.item_id
      WHERE oi.order_id IN (${placeholders(ids)}) ORDER BY oi.item_id`).all(...ids);
    const byOrder = new Map();
    for (const l of lines) {
      if (!byOrder.has(l.order_id)) byOrder.set(l.order_id, []);
      byOrder.get(l.order_id).push({ ...l, refillable: !!l.refillable, track_stock: !!l.track_stock });
    }
    const failedIds = rows.filter((r) => r.status === 'failed').map((r) => r.id);
    const failNotes = new Map(failedIds.length ? q(`SELECT order_id, note FROM order_events WHERE status = 'failed' AND order_id IN (${placeholders(failedIds)}) ORDER BY id`).all(...failedIds).map((e) => [e.order_id, e.note]) : []);
    const today = localDate();
    const minutes = localMinutes();
    return rows.map((r) => {
      const items = byOrder.get(r.id) ?? [];
      const finished = ['delivered', 'failed', 'cancelled'].includes(r.status);
      const snap = finished && r.address_snapshot ? JSON.parse(r.address_snapshot) : null;
      return {
        id: r.id,
        code: orderCode(r.id),
        status: r.status,
        delivery_date: r.delivery_date,
        time_window: r.time_window,
        notes: r.notes,
        source: r.source,
        total_cents: r.total_cents,
        created_at: r.created_at,
        delivered_at: r.delivered_at,
        was_late: r.was_late == null ? null : !!r.was_late,
        overdue: ACTIVE_ORDER.includes(r.status) && (r.delivery_date < today || (r.delivery_date === today && minutes >= WINDOWS[r.time_window].end)),
        run_id: r.run_id,
        stop_seq: r.stop_seq,
        fail_note: failNotes.get(r.id) ?? null,
        customer: { id: r.customer_id, name: r.customer_name, phone: r.customer_phone },
        address: {
          id: r.address_id,
          status: r.a_status,
          verified_how: r.a_verified_how,
          label: snap?.label ?? r.a_label,
          house_no: snap?.house_no ?? r.a_house_no,
          street: snap?.street ?? r.a_street,
          zone: snap?.zone ?? r.a_zone,
          house_street: snap?.house_street ?? r.a_house_street,
          barangay: snap?.barangay ?? r.a_barangay,
          city: snap?.city ?? r.a_city,
          landmark: snap?.landmark ?? r.a_landmark,
          contact_name: snap?.contact_name ?? r.a_contact_name,
          contact_phone: snap?.contact_phone ?? r.a_contact_phone,
          lat: snap?.lat ?? r.a_lat,
          lng: snap?.lng ?? r.a_lng,
        },
        driver: r.driver_id ? { id: r.driver_id, name: r.driver_name, phone: r.driver_phone } : null,
        payment: r.payment_id ? { receipt_no: receiptNo(r.payment_id), amount_cents: r.paid_cents, method: r.payment_method, reference: r.payment_reference, received_at: r.payment_at } : null,
        items,
        gallons: items.filter((i) => i.refillable).reduce((n, i) => n + i.qty, 0),
        // what takes up room on the vehicle: a cap or a faucet does not
        units: items.filter((i) => i.category !== 'consumable').reduce((n, i) => n + i.qty, 0),
      };
    });
  }

  const orderById = (id) => hydrate([q(`${ORDER_SELECT} WHERE o.id = ?`).get(id)].filter(Boolean))[0];

  function snapshotAddress(orderId) {
    const a = q('SELECT a.label, a.house_no, a.street, a.zone, a.house_street, a.barangay, a.city, a.landmark, a.contact_name, a.contact_phone, a.lat, a.lng FROM orders o JOIN addresses a ON a.id = o.address_id WHERE o.id = ?').get(orderId);
    q('UPDATE orders SET address_snapshot = ? WHERE id = ?').run(JSON.stringify(a), orderId);
  }

  function assertCanSee(actor, order) {
    if (isStaff(actor)) return;
    if (actor.role === 'customer') {
      const c = customerOfUser(actor.id);
      if (c && c.id === order.customer.id) return;
    } else if (actor.role === 'driver' && order.driver?.id === actor.id) return;
    throw notFound('Order'); // same answer as a missing order, so ids cannot be probed
  }

  function createOrder(actor, body) {
    const customerId = customerIdFor(actor, body.customer_id);
    const addressId = int(Number(body.address_id), 'Delivery address', { min: 1 });
    const addr = q('SELECT * FROM addresses WHERE id = ? AND archived = 0').get(addressId);
    if (!addr || addr.customer_id !== customerId) throw bad('Choose one of this customer\'s saved addresses.');

    const date = dateStr(body.delivery_date, 'Delivery date');
    const win = oneOf(body.time_window, 'Delivery time', Object.keys(WINDOWS));
    const today = localDate();
    if (date < today) throw bad('Delivery date is in the past.');
    if (date > addDays(today, 14)) throw bad('Orders can be placed up to 14 days ahead.');
    if (date === today && localMinutes() >= WINDOWS[win].end) throw bad('That delivery time has already passed today. Choose a later one.');

    if (!Array.isArray(body.items) || !body.items.length) throw bad('Choose at least one gallon type.');
    const seen = new Set();
    const lines = body.items.map((line) => {
      const itemId = int(Number(line.item_id), 'Item', { min: 1 });
      if (seen.has(itemId)) throw bad('Each gallon type can only appear once.');
      seen.add(itemId);
      const item = q('SELECT * FROM items WHERE id = ? AND orderable = 1').get(itemId);
      if (!item) throw bad('That item cannot be ordered.');
      const qty = int(Number(line.qty), `${item.name} quantity`, { min: 1, max: MAX_QTY });
      const newContainers = item.refillable ? int(Number(line.new_containers ?? 0), 'New containers', { min: 0, max: qty }) : 0;
      return { item, qty, newContainers };
    });

    const notes = str(body.notes, 'Delivery notes', { optional: true, max: 300 });
    const key = body.idem_key == null ? null : str(body.idem_key, 'Request key', { max: 64 });
    const total = lines.reduce((sum, l) => sum + l.qty * l.item.price_cents + l.newContainers * (l.item.container_price_cents ?? 0), 0);

    const id = tx(db, () => {
      // a double tap or a retry after a dropped connection returns the first order instead of a second truckload
      if (key) {
        const dup = q('SELECT id FROM orders WHERE placed_by = ? AND idem_key = ?').get(actor.id, key);
        if (dup) return dup.id;
      }
      const source = actor.role === 'customer' ? 'customer' : 'dispatcher'; // 'dispatcher' is the stored word for an order taken at the station
      const { lastInsertRowid } = q(`INSERT INTO orders (customer_id, address_id, delivery_date, time_window, status, notes, source, placed_by, idem_key, total_cents, created_at)
        VALUES (?,?,?,?,'pending',?,?,?,?,?,?)`).run(customerId, addressId, date, win, notes, source, actor.id, key, total, iso());
      const orderId = Number(lastInsertRowid);
      for (const l of lines) {
        q('INSERT INTO order_items (order_id, item_id, qty, new_containers, unit_price_cents, container_price_cents) VALUES (?,?,?,?,?,?)')
          .run(orderId, l.item.id, l.qty, l.newContainers, l.item.price_cents, l.item.container_price_cents ?? 0);
      }
      addEvent(orderId, 'pending', source === 'dispatcher' ? 'Taken by phone at the station' : 'Placed online', actor.id);
      return orderId;
    });
    notify({ staff: true, customerId });
    return orderById(id);
  }

  function listOrders(actor, { status, date, limit = 200, customer_id: customerId } = {}) {
    const where = [];
    const params = [];
    if (actor.role === 'customer') {
      const c = customerOfUser(actor.id);
      if (!c) return [];
      where.push('o.customer_id = ?');
      params.push(c.id);
    } else if (actor.role === 'driver') {
      where.push('r.driver_id = ?');
      params.push(actor.id);
    } else if (customerId) {
      where.push('o.customer_id = ?');
      params.push(int(Number(customerId), 'Customer', { min: 1 }));
    }
    if (status) {
      const list = String(status).split(',').map((s) => oneOf(s, 'Status', ['pending', 'confirmed', 'assigned', 'out_for_delivery', 'delivered', 'failed', 'cancelled']));
      where.push(`o.status IN (${placeholders(list)})`);
      params.push(...list);
    }
    if (date) {
      where.push('o.delivery_date = ?');
      params.push(dateStr(date, 'Date'));
    }
    const lim = int(Number(limit), 'Limit', { min: 1, max: 500 });
    const rows = q(`${ORDER_SELECT} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY o.delivery_date DESC, o.id DESC LIMIT ?`).all(...params, lim);
    return hydrate(rows);
  }

  function orderDetail(actor, id) {
    const order = orderById(int(Number(id), 'Order', { min: 1 }));
    if (!order) throw notFound('Order');
    assertCanSee(actor, order);
    order.events = q(`SELECT e.status, e.note, e.created_at, u.full_name AS actor_name, u.role AS actor_role FROM order_events e
      LEFT JOIN users u ON u.id = e.actor_id WHERE e.order_id = ? ORDER BY e.id`).all(order.id);
    order.issues = q('SELECT id, type, notes, status, resolution, created_at FROM issues WHERE order_id = ? ORDER BY id').all(order.id);
    if (['assigned', 'out_for_delivery'].includes(order.status) && order.run_id) {
      order.stops_before = q("SELECT COUNT(*) AS n FROM orders WHERE run_id = ? AND stop_seq < ? AND status = 'out_for_delivery'").get(order.run_id, order.stop_seq ?? 0).n;
    }
    return order;
  }

  function loadOrder(id) {
    const row = q('SELECT * FROM orders WHERE id = ?').get(int(Number(id), 'Order', { min: 1 }));
    if (!row) throw notFound('Order');
    return row;
  }

  // The rule the research asks for: nothing goes on a truck until somebody has checked where it is going.
  function confirmOrder(actor, id) {
    if (!isStaff(actor)) throw forbidden();
    const order = loadOrder(id);
    if (order.status !== 'pending') throw conflict('wrong_status', 'Only a new order can be confirmed.');
    const addr = q('SELECT status FROM addresses WHERE id = ?').get(order.address_id);
    if (addr.status !== 'verified') throw conflict('address_unverified', 'Verify the delivery address before confirming this order.');
    tx(db, () => {
      q("UPDATE orders SET status = 'confirmed' WHERE id = ?").run(order.id);
      addEvent(order.id, 'confirmed', null, actor.id);
    });
    notify({ staff: true, customerId: order.customer_id });
    return orderById(order.id);
  }

  // A failed delivery is one job, not two: deciding what to do with it also closes its problem.
  function closeOrderIssues(orderId, actorId, resolution) {
    q("UPDATE issues SET status = 'resolved', resolution = ?, resolved_by = ?, resolved_at = ? WHERE order_id = ? AND status = 'open'").run(resolution, actorId, iso(), orderId);
  }

  function cancelOrder(actor, id, body) {
    const order = loadOrder(id);
    assertCanSee(actor, orderById(order.id));
    if (actor.role === 'driver') throw forbidden();
    const allowed = actor.role === 'customer' ? ['pending', 'confirmed'] : ['pending', 'confirmed', 'failed'];
    if (!allowed.includes(order.status)) {
      throw conflict('wrong_status', actor.role === 'customer' ? 'This order is already with a driver. Call the station to change it.' : 'Take this order off its trip before cancelling it.');
    }
    const reason = str(body?.reason, 'Reason', { optional: true, max: 200 });
    tx(db, () => {
      q("UPDATE orders SET status = 'cancelled', run_id = NULL, stop_seq = NULL WHERE id = ?").run(order.id);
      snapshotAddress(order.id);
      addEvent(order.id, 'cancelled', reason, actor.id);
      if (order.status === 'failed') closeOrderIssues(order.id, actor.id, 'Order cancelled');
    });
    notify({ staff: true, customerId: order.customer_id });
    return orderById(order.id);
  }

  function requeueOrder(actor, id, body) {
    if (!isStaff(actor)) throw forbidden();
    const order = loadOrder(id);
    if (order.status !== 'failed') throw conflict('wrong_status', 'Only a failed delivery can be sent again.');
    const date = dateStr(body.delivery_date, 'Delivery date');
    const win = oneOf(body.time_window, 'Delivery time', Object.keys(WINDOWS));
    if (date < localDate()) throw bad('Delivery date is in the past.');
    const addr = q('SELECT status FROM addresses WHERE id = ?').get(order.address_id);
    if (addr.status !== 'verified') throw conflict('address_unverified', 'Verify the delivery address before sending this order again.');
    tx(db, () => {
      q("UPDATE orders SET status = 'confirmed', delivery_date = ?, time_window = ?, run_id = NULL, stop_seq = NULL, address_snapshot = NULL WHERE id = ?").run(date, win, order.id);
      addEvent(order.id, 'confirmed', 'Sent again after a failed delivery', actor.id);
      closeOrderIssues(order.id, actor.id, 'Sent again');
    });
    notify({ staff: true, customerId: order.customer_id });
    return orderById(order.id);
  }

  function recordPayment(actor, id, body) {
    if (!isStaff(actor)) throw forbidden();
    const order = loadOrder(id);
    if (order.status !== 'delivered') throw conflict('wrong_status', 'Only a delivered order can be paid.');
    if (q('SELECT id FROM payments WHERE order_id = ?').get(order.id)) throw conflict('already_paid', 'This order is already paid.');
    const method = oneOf(body.method, 'Payment method', ['cash', 'gcash']);
    const reference = str(body.reference, 'Reference number', { optional: true, max: 40 });
    q('INSERT INTO payments (order_id, amount_cents, method, reference, received_by, received_at) VALUES (?,?,?,?,?,?)').run(order.id, order.total_cents, method, reference, actor.id, iso());
    notify({ staff: true, customerId: order.customer_id });
    return orderById(order.id);
  }

  /* ---------- issues ---------- */

  function addIssue({ type, orderId = null, runId = null, addressId = null, driverId = null, notes = null, reportedBy = null }) {
    q(`INSERT INTO issues (type, order_id, run_id, address_id, driver_id, notes, reported_by, created_at) VALUES (?,?,?,?,?,?,?,?)
       ON CONFLICT (order_id, type) WHERE order_id IS NOT NULL DO NOTHING`).run(type, orderId, runId, addressId, driverId, notes, reportedBy, iso());
  }

  function reportIssue(actor, orderId, body) {
    const order = orderById(int(Number(orderId), 'Order', { min: 1 }));
    if (!order) throw notFound('Order');
    assertCanSee(actor, order);
    if (order.status !== 'delivered') throw conflict('wrong_status', 'A problem can be reported once the order is delivered.');
    const type = oneOf(body.type, 'Problem', CUSTOMER_REPORTABLE);
    const notes = str(body.notes, 'Details', { optional: true, max: 400 });
    addIssue({ type, orderId: order.id, runId: order.run_id, addressId: order.address.id, driverId: order.driver?.id ?? null, notes, reportedBy: actor.id });
    notify({ staff: true, customerId: order.customer.id });
    return orderDetail(actor, order.id);
  }

  function listIssues(actor, { status = 'open', active } = {}) {
    if (!isStaff(actor)) throw forbidden();
    const st = oneOf(status, 'Status', ['open', 'resolved']);
    const rows = q(`SELECT i.*, a.house_street, a.zone, a.landmark, a.status AS address_status, d.full_name AS driver_name, c.name AS customer_name, c.phone AS customer_phone,
        (SELECT COUNT(*) FROM issues x WHERE x.address_id = i.address_id AND x.type = i.type) AS repeat_count
      FROM issues i
      LEFT JOIN addresses a ON a.id = i.address_id
      LEFT JOIN users d ON d.id = i.driver_id
      LEFT JOIN orders o ON o.id = i.order_id
      LEFT JOIN customers c ON c.id = o.customer_id
      WHERE i.status = ? AND (? = 0 OR o.id IS NULL OR o.status != 'failed') ORDER BY i.id DESC LIMIT 200`).all(st, active ? 1 : 0);
    return rows.map((r) => ({ ...r, order_code: r.order_id ? orderCode(r.order_id) : null }));
  }

  function resolveIssue(actor, id, body) {
    if (!isStaff(actor)) throw forbidden();
    const issue = q('SELECT * FROM issues WHERE id = ?').get(int(Number(id), 'Issue', { min: 1 }));
    if (!issue) throw notFound('Issue');
    const resolution = str(body.resolution, 'What was done', { max: 300 });
    q("UPDATE issues SET status = 'resolved', resolution = ?, resolved_by = ?, resolved_at = ? WHERE id = ?").run(resolution, actor.id, iso(), issue.id);
    notify({ staff: true });
    return { ok: true };
  }

  /* ---------- runs ---------- */

  const station = () => {
    const s = getSettings(db);
    return { lat: Number(s.station_lat), lng: Number(s.station_lng) };
  };

  function runDetail(id) {
    const run = q(`SELECT r.*, u.full_name AS driver_name, u.phone AS driver_phone, p.vehicle, p.capacity_gallons
      FROM runs r JOIN users u ON u.id = r.driver_id LEFT JOIN driver_profiles p ON p.user_id = r.driver_id WHERE r.id = ?`).get(id);
    if (!run) return null;
    const orders = hydrate(q(`${ORDER_SELECT} WHERE o.run_id = ? ORDER BY o.stop_seq, o.id`).all(id));
    const loads = q(`SELECT l.*, i.code, i.name, i.short_name, i.refillable FROM run_loads l JOIN items i ON i.id = l.item_id WHERE l.run_id = ? ORDER BY l.item_id`).all(id);
    // what the truck has to carry, worked out from the stops
    const need = new Map();
    for (const o of orders) {
      for (const i of o.items) {
        const cur = need.get(i.item_id) ?? { item_id: i.item_id, code: i.code, name: i.name, short_name: i.short_name, refillable: i.refillable, track_stock: i.track_stock, qty: 0, delivered: 0, empties: 0 };
        cur.qty += i.qty;
        cur.delivered += i.delivered_qty ?? 0;
        cur.empties += i.empties_collected ?? 0;
        need.set(i.item_id, cur);
      }
    }
    const remaining = orders.filter((o) => o.status === 'out_for_delivery').length;
    return { ...run, orders, loads: loads.map((l) => ({ ...l, refillable: !!l.refillable })), need: [...need.values()], units: orders.reduce((n, o) => n + o.units, 0), remaining };
  }

  function assertCanRun(actor, run) {
    if (isStaff(actor)) return;
    if (actor.role === 'driver' && run.driver_id === actor.id) return;
    throw notFound('Trip');
  }
  function loadRun(id) {
    const run = q('SELECT * FROM runs WHERE id = ?').get(int(Number(id), 'Run', { min: 1 }));
    if (!run) throw notFound('Trip');
    return run;
  }

  function readOrderIds(list) {
    if (!Array.isArray(list) || !list.length) throw bad('Choose at least one order.');
    const ids = [...new Set(list.map((v) => int(Number(v), 'Order', { min: 1 })))];
    const orders = hydrate(q(`${ORDER_SELECT} WHERE o.id IN (${placeholders(ids)})`).all(...ids));
    if (orders.length !== ids.length) throw notFound('Order');
    for (const o of orders) if (o.status !== 'confirmed') throw conflict('wrong_status', `${o.code} is not ready for a trip.`);
    return orders;
  }

  function resequence(runId) {
    const stops = q(`SELECT o.id, a.lat, a.lng, a.street FROM orders o JOIN addresses a ON a.id = o.address_id WHERE o.run_id = ? ORDER BY o.id`).all(runId)
      .map((s) => ({ id: s.id, ...spotOf(s) })); // an address with no pin yet routes by the middle of its street
    orderStops(stops, station()).forEach((s, i) => q('UPDATE orders SET stop_seq = ? WHERE id = ?').run(i + 1, s.id));
  }

  function checkCapacity(driverId, units) {
    const p = q('SELECT capacity_gallons FROM driver_profiles WHERE user_id = ?').get(driverId);
    if (p && units > p.capacity_gallons) throw conflict('over_capacity', `This trip holds ${units} gallons but the vehicle carries ${p.capacity_gallons}.`);
  }

  function attachOrders(run, orders, actor) {
    for (const o of orders) {
      q("UPDATE orders SET status = 'assigned', run_id = ? WHERE id = ?").run(run.id, o.id);
      addEvent(o.id, 'assigned', null, actor.id);
    }
    resequence(run.id);
  }

  function createRun(actor, body) {
    if (!isStaff(actor)) throw forbidden();
    const driverId = int(Number(body.driver_id), 'Driver', { min: 1 });
    const driver = q("SELECT id, full_name FROM users WHERE id = ? AND role = 'driver' AND active = 1").get(driverId);
    if (!driver) throw bad('Choose an active driver.');
    const orders = readOrderIds(body.order_ids);
    const date = orders[0].delivery_date < localDate() ? localDate() : orders[0].delivery_date;
    if (orders.some((o) => o.delivery_date !== orders[0].delivery_date)) throw bad('A trip can only hold orders for one delivery date.');
    // only a driver on duty that day can be sent out (the admin sets this under Settings, Driver schedule)
    if (!isOnDuty(driverId, date)) {
      throw conflict('driver_off_duty', `${driver.full_name} is off duty on that day. Mark them On in Settings, Driver schedule, or choose another driver.`);
    }
    checkCapacity(driverId, orders.reduce((n, o) => n + o.units, 0));
    const runId = tx(db, () => {
      const { lastInsertRowid } = q('INSERT INTO runs (driver_id, run_date, created_by, created_at) VALUES (?,?,?,?)').run(driverId, date, actor.id, iso());
      const run = { id: Number(lastInsertRowid) };
      attachOrders(run, orders, actor);
      return run.id;
    });
    notify({ staff: true, driverId, customerIds: orders.map((o) => o.customer.id) });
    return runDetail(runId);
  }

  function addToRun(actor, id, body) {
    if (!isStaff(actor)) throw forbidden();
    const run = loadRun(id);
    if (run.status !== 'planned') throw conflict('wrong_status', 'Orders can only be added before the driver leaves.');
    const orders = readOrderIds(body.order_ids);
    const current = runDetail(run.id).units;
    checkCapacity(run.driver_id, current + orders.reduce((n, o) => n + o.units, 0));
    tx(db, () => attachOrders(run, orders, actor));
    notify({ staff: true, driverId: run.driver_id, customerIds: orders.map((o) => o.customer.id) });
    return runDetail(run.id);
  }

  function removeFromRun(actor, id, orderId) {
    if (!isStaff(actor)) throw forbidden();
    const run = loadRun(id);
    if (run.status !== 'planned') throw conflict('wrong_status', 'The driver has left. Mark the stop as not delivered instead.');
    const order = loadOrder(orderId);
    if (order.run_id !== run.id) throw notFound('Order');
    tx(db, () => {
      q("UPDATE orders SET status = 'confirmed', run_id = NULL, stop_seq = NULL WHERE id = ?").run(order.id);
      addEvent(order.id, 'confirmed', 'Taken off the trip', actor.id);
      if (!q('SELECT COUNT(*) AS n FROM orders WHERE run_id = ?').get(run.id).n) q("UPDATE runs SET status = 'cancelled' WHERE id = ?").run(run.id);
    });
    notify({ staff: true, driverId: run.driver_id, customerId: order.customer_id });
    return runDetail(run.id);
  }

  function setSequence(actor, id, body) {
    const run = loadRun(id);
    assertCanRun(actor, run);
    if (!['planned', 'out'].includes(run.status)) throw conflict('wrong_status', 'This trip is finished.');
    const ids = (body.order_ids ?? []).map((v) => int(Number(v), 'Order', { min: 1 }));
    const current = q('SELECT id FROM orders WHERE run_id = ?').all(run.id).map((r) => r.id);
    if (ids.length !== current.length || new Set(ids).size !== ids.length || !ids.every((i) => current.includes(i))) throw bad('The stop list has changed. Reload and try again.');
    tx(db, () => ids.forEach((orderId, i) => q('UPDATE orders SET stop_seq = ? WHERE id = ?').run(i + 1, orderId)));
    notify({ staff: true, driverId: run.driver_id });
    return runDetail(run.id);
  }

  function departRun(actor, id, body = {}) {
    const run = loadRun(id);
    assertCanRun(actor, run);
    if (run.status !== 'planned') throw conflict('wrong_status', 'This trip has already started.');
    if (q("SELECT id FROM runs WHERE driver_id = ? AND status = 'out'").get(run.driver_id)) throw conflict('run_already_out', 'This driver has a trip still out. Finish it first.');
    const detail = runDetail(run.id);
    if (!detail.orders.length) throw conflict('empty_run', 'This trip has no stops.');
    const spares = new Map();
    for (const s of body.spares ?? []) {
      const qty = int(Number(s.qty), 'Spare gallons', { min: 0, max: 50 });
      if (qty) spares.set(int(Number(s.item_id), 'Item', { min: 1 }), qty);
    }
    const spareTotal = [...spares.values()].reduce((a, b) => a + b, 0);
    checkCapacity(run.driver_id, detail.units + spareTotal);
    tx(db, () => {
      const load = new Map(detail.need.filter((n) => n.track_stock).map((n) => [n.item_id, n.qty]));
      for (const [itemId, qty] of spares) load.set(itemId, (load.get(itemId) ?? 0) + qty);
      for (const [itemId, qty] of load) {
        move(itemId, 'full', 'truck_full', qty, 'loaded', { runId: run.id, actorId: actor.id });
        q('INSERT INTO run_loads (run_id, item_id, loaded) VALUES (?,?,?)').run(run.id, itemId, qty);
      }
      q("UPDATE runs SET status = 'out', departed_at = ? WHERE id = ?").run(iso(), run.id);
      for (const o of detail.orders) {
        q("UPDATE orders SET status = 'out_for_delivery' WHERE id = ?").run(o.id);
        addEvent(o.id, 'out_for_delivery', null, actor.id);
      }
    });
    notify({ staff: true, driverId: run.driver_id, customerIds: detail.orders.map((o) => o.customer.id) });
    return runDetail(run.id);
  }

  function cancelRun(actor, id) {
    if (!isStaff(actor)) throw forbidden();
    const run = loadRun(id);
    if (run.status !== 'planned') throw conflict('wrong_status', 'Only a trip that has not started can be cancelled.');
    const orders = q('SELECT id, customer_id FROM orders WHERE run_id = ?').all(run.id);
    tx(db, () => {
      for (const o of orders) {
        q("UPDATE orders SET status = 'confirmed', run_id = NULL, stop_seq = NULL WHERE id = ?").run(o.id);
        addEvent(o.id, 'confirmed', 'Trip cancelled', actor.id);
      }
      q("UPDATE runs SET status = 'cancelled' WHERE id = ?").run(run.id);
    });
    notify({ staff: true, driverId: run.driver_id, customerIds: orders.map((o) => o.customer_id) });
    return { ok: true };
  }

  /* The driver at the door: what went down, what came back, how it was paid, and whether the address was right. */
  function deliverOrder(actor, id, body) {
    const order = loadOrder(id);
    if (!order.run_id) throw conflict('wrong_status', 'This order is not on a trip.');
    const run = loadRun(order.run_id);
    assertCanRun(actor, run);
    if (order.status !== 'out_for_delivery') throw conflict('wrong_status', 'This stop has already been completed.');
    const lines = q('SELECT oi.*, i.refillable, i.track_stock, i.name FROM order_items oi JOIN items i ON i.id = oi.item_id WHERE oi.order_id = ?').all(order.id);
    if (!Array.isArray(body.lines)) throw bad('Enter what was delivered.');
    const given = new Map(body.lines.map((l) => [Number(l.item_id), l]));
    const results = lines.map((line) => {
      const g = given.get(line.item_id);
      if (!g) throw bad(`Enter what was delivered for ${line.name}.`);
      const delivered = int(Number(g.delivered_qty), `${line.name} delivered`, { min: 0, max: line.qty });
      const empties = line.refillable ? int(Number(g.empties_collected ?? 0), `${line.name} empties collected`, { min: 0, max: 200 }) : 0;
      return { line, delivered, empties };
    });
    if (results.every((r) => r.delivered === 0)) throw bad('Nothing was delivered. Mark this stop as failed instead.');
    const payMethod = oneOf(body.payment?.method, 'Payment', ['cash', 'gcash', 'unpaid']);
    const reference = str(body.payment?.reference, 'Reference number', { optional: true, max: 40 });
    if (body.landmark_note != null && body.landmark_note !== '') str(body.landmark_note, 'Landmark note', { max: 240 });
    let pin = body.confirm_address && body.lat != null ? coords(body.lat, body.lng) : null;
    // a weak GPS fix at the barangay's edge is dropped, because it must not stop a delivery that really happened
    if (pin && !insideArea(pin.lat, pin.lng)) pin = null;

    const total = results.reduce((sum, r) => sum + r.delivered * r.line.unit_price_cents + Math.min(r.line.new_containers, r.delivered) * r.line.container_price_cents, 0);
    const t = now();
    const late = localDate(t) > order.delivery_date || (localDate(t) === order.delivery_date && localMinutes(t) > WINDOWS[order.time_window].end);

    tx(db, () => {
      for (const { line, delivered, empties } of results) {
        q('UPDATE order_items SET delivered_qty = ?, empties_collected = ? WHERE order_id = ? AND item_id = ?').run(delivered, empties, order.id, line.item_id);
        if (line.track_stock) move(line.item_id, 'truck_full', 'customer', delivered, 'delivered', { orderId: order.id, runId: run.id, actorId: actor.id });
        if (empties) {
          move(line.item_id, 'customer', 'truck_empty', empties, 'empties_collected', { orderId: order.id, runId: run.id, actorId: actor.id });
          q('INSERT OR IGNORE INTO run_loads (run_id, item_id, loaded) VALUES (?,?,0)').run(run.id, line.item_id);
        }
      }
      if (body.confirm_address) {
        q("UPDATE addresses SET status = 'verified', verified_by = ?, verified_at = ?, verified_how = 'driver', lat = COALESCE(?, lat), lng = COALESCE(?, lng), zone = COALESCE(?, zone), updated_at = ? WHERE id = ?")
          .run(actor.id, iso(), pin?.lat ?? null, pin?.lng ?? null, pin ? zoneOf(pin.lat, pin.lng) : null, iso(), order.address_id);
      }
      if (body.landmark_note) {
        const note = str(body.landmark_note, 'Landmark note', { max: 240 });
        const cur = q('SELECT landmark FROM addresses WHERE id = ?').get(order.address_id);
        q('UPDATE addresses SET landmark = ?, updated_at = ? WHERE id = ?').run(`${cur.landmark}. Driver note: ${note}`.slice(0, 480), iso(), order.address_id);
      }
      snapshotAddress(order.id);
      q("UPDATE orders SET status = 'delivered', total_cents = ?, delivered_at = ?, was_late = ? WHERE id = ?").run(total, t.toISOString(), late ? 1 : 0, order.id);
      addEvent(order.id, 'delivered', late ? 'Delivered after the promised time' : null, actor.id);
      if (results.some((r) => r.delivered < r.line.qty)) {
        const short = results.filter((r) => r.delivered < r.line.qty).map((r) => `${r.line.name}: ${r.delivered} of ${r.line.qty}`).join('; ');
        addIssue({ type: 'short_delivery', orderId: order.id, runId: run.id, addressId: order.address_id, driverId: run.driver_id, notes: short, reportedBy: actor.id });
      }
      if (payMethod !== 'unpaid') {
        q('INSERT INTO payments (order_id, amount_cents, method, reference, received_by, received_at) VALUES (?,?,?,?,?,?)').run(order.id, total, payMethod, reference, actor.id, iso());
      }
    });
    notify({ staff: true, driverId: run.driver_id, customerId: order.customer_id });
    return orderById(order.id);
  }

  function failOrder(actor, id, body) {
    const order = loadOrder(id);
    if (!order.run_id) throw conflict('wrong_status', 'This order is not on a trip.');
    const run = loadRun(order.run_id);
    assertCanRun(actor, run);
    if (order.status !== 'out_for_delivery') throw conflict('wrong_status', 'This stop has already been completed.');
    const reason = oneOf(body.reason, 'Reason', FAIL_REASONS);
    const notes = str(body.notes, 'Details', { optional: true, max: 400 });
    if (reason === 'other' && !notes) throw bad('Say what happened.');
    tx(db, () => {
      snapshotAddress(order.id);
      q("UPDATE orders SET status = 'failed' WHERE id = ?").run(order.id);
      addEvent(order.id, 'failed', [ISSUE_WORDS[reason], notes].filter(Boolean).join(': '), actor.id);
      addIssue({ type: reason, orderId: order.id, runId: run.id, addressId: order.address_id, driverId: run.driver_id, notes, reportedBy: actor.id });
      // a bad address goes back to the station to fix, so the next driver does not lose time on it too
      if (reason === 'wrong_address' || reason === 'cannot_find') {
        q("UPDATE addresses SET status = 'needs_review', updated_at = ? WHERE id = ?").run(iso(), order.address_id);
      }
    });
    notify({ staff: true, driverId: run.driver_id, customerId: order.customer_id });
    return orderById(order.id);
  }

  /* End of day: the paper reconciliation the study describes, as a count against what the ledger expects. */
  function closeRun(actor, id, body) {
    const run = loadRun(id);
    assertCanRun(actor, run);
    if (run.status !== 'out') throw conflict('wrong_status', 'Only a trip that is out can be closed.');
    const detail = runDetail(run.id);
    if (detail.remaining) throw conflict('stops_remaining', `${detail.remaining} stop${detail.remaining === 1 ? ' is' : 's are'} still open on this trip.`);
    if (!Array.isArray(body.counts)) throw bad('Enter the gallons you counted.');
    const given = new Map(body.counts.map((c) => [Number(c.item_id), c]));
    const variances = [];
    tx(db, () => {
      for (const load of detail.loads) {
        const use = detail.need.find((n) => n.item_id === load.item_id);
        const expectedFull = load.loaded - (use?.delivered ?? 0);
        const expectedEmpty = use?.empties ?? 0;
        const c = given.get(load.item_id);
        if (!c) throw bad(`Enter a count for ${load.name}.`);
        const countedFull = int(Number(c.full), `${load.name} full`, { min: 0, max: 1000 });
        const countedEmpty = load.refillable ? int(Number(c.empty ?? 0), `${load.name} empty`, { min: 0, max: 1000 }) : 0;
        settle(load.item_id, 'truck_full', 'full', expectedFull, countedFull, run, actor);
        settle(load.item_id, 'truck_empty', 'empty', expectedEmpty, countedEmpty, run, actor);
        q('UPDATE run_loads SET expected_full = ?, expected_empty = ?, counted_full = ?, counted_empty = ? WHERE run_id = ? AND item_id = ?')
          .run(expectedFull, expectedEmpty, countedFull, countedEmpty, run.id, load.item_id);
        if (countedFull !== expectedFull) variances.push(`${load.short_name} full: expected ${expectedFull}, counted ${countedFull}`);
        if (countedEmpty !== expectedEmpty) variances.push(`${load.short_name} empty: expected ${expectedEmpty}, counted ${countedEmpty}`);
      }
      q("UPDATE runs SET status = 'closed', closed_at = ? WHERE id = ?").run(iso(), run.id);
      if (variances.length) addIssue({ type: 'inventory_variance', runId: run.id, driverId: run.driver_id, notes: variances.join('; '), reportedBy: actor.id });
    });
    notify({ staff: true, driverId: run.driver_id });
    return { ...runDetail(run.id), variances };
  }

  function settle(itemId, truckBucket, stationBucket, expected, counted, run, actor) {
    const back = Math.min(expected, counted);
    move(itemId, truckBucket, stationBucket, back, 'returned', { runId: run.id, actorId: actor.id });
    if (counted < expected) move(itemId, truckBucket, 'write_off', expected - counted, 'count_short', { runId: run.id, actorId: actor.id });
    if (counted > expected) move(itemId, null, stationBucket, counted - expected, 'count_over', { runId: run.id, actorId: actor.id });
  }

  function myRuns(actor) {
    if (actor.role !== 'driver') throw forbidden();
    const today = localDate();
    const ids = q(`SELECT id FROM runs WHERE driver_id = ? AND (status IN ('planned','out') OR (status = 'closed' AND date(closed_at, '+8 hours') = ?)) ORDER BY status = 'out' DESC, run_date, id`).all(actor.id, today).map((r) => r.id);
    return ids.map(runDetail);
  }

  function dispatchBoard(actor) {
    if (!isStaff(actor)) throw forbidden();
    const s = getSettings(db);
    const today = localDate();
    const minutes = localMinutes();
    const waiting = hydrate(q(`${ORDER_SELECT} WHERE o.status = 'confirmed' ORDER BY o.delivery_date, o.id`).all());
    const rules = { minGallons: Number(s.batch_min_gallons), cutoffMinutes: Number(s.dispatch_cutoff_minutes) };
    const batches = suggestBatches(waiting.map((o) => ({ id: o.id, delivery_date: o.delivery_date, time_window: o.time_window, zone: o.address.zone, gallons: o.gallons })), rules, { today, minutes })
      .map((b) => ({ ...b, orders: b.order_ids.map((id) => waiting.find((o) => o.id === id)) }));
    const runIds = q(`SELECT id FROM runs WHERE status IN ('planned','out') OR (status = 'closed' AND date(closed_at, '+8 hours') = ?) ORDER BY status = 'out' DESC, status = 'planned' DESC, id`).all(today).map((r) => r.id);
    const runs = runIds.map(runDetail);
    const drivers = q(`SELECT u.id, u.full_name, u.phone, p.vehicle, p.capacity_gallons,
        EXISTS (SELECT 1 FROM runs r WHERE r.driver_id = u.id AND r.status = 'out') AS is_out
      FROM users u JOIN driver_profiles p ON p.user_id = u.id WHERE u.role = 'driver' AND u.active = 1`).all();
    // the days each driver is on duty, today and the week ahead, so a trip for a later day is checked against its own day
    const duty = dutyDates(today, addDays(today, 7));
    return {
      batches, runs, rules, today, minutes,
      drivers: drivers
        .map((d) => ({ ...d, is_out: !!d.is_out, shift_days: [...(duty.get(d.id) ?? [])].sort(), on_shift: duty.get(d.id)?.has(today) ?? false }))
        .sort((a, b) => Number(b.on_shift) - Number(a.on_shift) || a.full_name.localeCompare(b.full_name)),
    };
  }

  /* ---------- schedule ---------- */

  // A driver is on duty on a date when it is one of their weekly days (unless that one date was switched off),
  // or when that one date was switched on. Returns driver id -> the set of dates, for the dates from..to.
  function dutyDates(from, to) {
    const dates = [];
    for (let d = from; d <= to; d = addDays(d, 1)) dates.push(d);
    const off = new Set(q('SELECT driver_id, off_date FROM driver_days_off WHERE off_date >= ? AND off_date <= ?').all(from, to).map((r) => `${r.driver_id}|${r.off_date}`));
    const duty = new Map();
    const add = (id, day) => { if (!duty.has(id)) duty.set(id, new Set()); duty.get(id).add(day); };
    for (const w of q('SELECT driver_id, weekday FROM driver_weekdays').all()) {
      for (const day of dates) if (weekdayOf(day) === w.weekday && !off.has(`${w.driver_id}|${day}`)) add(w.driver_id, day);
    }
    for (const e of q('SELECT driver_id, shift_date FROM driver_shifts WHERE shift_date >= ? AND shift_date <= ?').all(from, to)) add(e.driver_id, e.shift_date);
    return duty;
  }
  const isOnDuty = (driverId, date) => dutyDates(date, date).get(driverId)?.has(date) ?? false;

  function schedule(actor, { start } = {}) {
    const from = start ? dateStr(start, 'Start date') : mondayOf(localDate());
    const days = Array.from({ length: 7 }, (_, i) => addDays(from, i));
    const duty = dutyDates(days[0], days[6]);
    const weekly = q('SELECT driver_id, weekday FROM driver_weekdays ORDER BY weekday').all();
    let drivers = q(`SELECT u.id, u.full_name, p.vehicle, p.capacity_gallons FROM users u JOIN driver_profiles p ON p.user_id = u.id WHERE u.role = 'driver' AND u.active = 1 ORDER BY u.full_name`).all();
    if (actor.role === 'driver') drivers = drivers.filter((d) => d.id === actor.id);
    else if (!isStaff(actor)) throw forbidden();
    const runs = q(`SELECT r.driver_id, r.run_date, COUNT(o.id) AS stops FROM runs r LEFT JOIN orders o ON o.run_id = r.id
      WHERE r.run_date >= ? AND r.run_date <= ? AND r.status != 'cancelled' GROUP BY r.driver_id, r.run_date`).all(days[0], days[6]);
    return {
      days, today: localDate(),
      drivers: drivers.map((d) => ({
        ...d,
        shifts: days.filter((day) => duty.get(d.id)?.has(day)),
        weekdays: weekly.filter((w) => w.driver_id === d.id).map((w) => w.weekday),
        stops: Object.fromEntries(runs.filter((r) => r.driver_id === d.id).map((r) => [r.run_date, r.stops])),
      })),
    };
  }

  function setShift(actor, body) {
    if (!isStaff(actor)) throw forbidden();
    const driverId = int(Number(body.driver_id), 'Driver', { min: 1 });
    if (!q("SELECT id FROM users WHERE id = ? AND role = 'driver'").get(driverId)) throw notFound('Driver');
    const date = dateStr(body.date, 'Date');
    // this changes one date only; the driver's weekly days stay as they are
    const weekly = !!q('SELECT 1 FROM driver_weekdays WHERE driver_id = ? AND weekday = ?').get(driverId, weekdayOf(date));
    if (body.on) {
      q('DELETE FROM driver_days_off WHERE driver_id = ? AND off_date = ?').run(driverId, date);
      if (!weekly) q('INSERT OR IGNORE INTO driver_shifts (driver_id, shift_date) VALUES (?,?)').run(driverId, date);
    } else {
      // a driver with an open trip that day cannot be taken off duty, or the trip would be stranded
      if (q("SELECT 1 FROM runs WHERE driver_id = ? AND run_date = ? AND status IN ('planned','out')").get(driverId, date)) {
        throw conflict('driver_has_trip', 'This driver has a trip on that day. Finish or cancel it first.');
      }
      q('DELETE FROM driver_shifts WHERE driver_id = ? AND shift_date = ?').run(driverId, date);
      if (weekly) q('INSERT OR IGNORE INTO driver_days_off (driver_id, off_date) VALUES (?,?)').run(driverId, date);
    }
    notify({ staff: true, driverId });
    return { ok: true };
  }

  // The days a driver works every week, repeating for ever. Monday is 0 and Sunday is 6.
  function setWeekdays(actor, body) {
    if (!isStaff(actor)) throw forbidden();
    const driverId = int(Number(body.driver_id), 'Driver', { min: 1 });
    if (!q("SELECT id FROM users WHERE id = ? AND role = 'driver'").get(driverId)) throw notFound('Driver');
    if (!Array.isArray(body.days)) throw bad('Choose the days of the week.');
    const days = [...new Set(body.days.map((d) => int(Number(d), 'Day', { min: 0, max: 6 })))];
    tx(db, () => {
      q('DELETE FROM driver_weekdays WHERE driver_id = ?').run(driverId);
      for (const d of days) q('INSERT INTO driver_weekdays (driver_id, weekday) VALUES (?,?)').run(driverId, d);
      // a trip already planned must still fall on a day the driver is on duty, or the change is refused
      for (const { run_date: date } of q("SELECT DISTINCT run_date FROM runs WHERE driver_id = ? AND status IN ('planned','out') AND run_date >= ?").all(driverId, localDate())) {
        if (!isOnDuty(driverId, date)) throw conflict('driver_has_trip', `This driver has a trip on ${date}, which would no longer be a duty day. Finish or cancel it first.`);
      }
    });
    notify({ staff: true, driverId });
    return { ok: true };
  }

  /* ---------- overview ---------- */

  function counts(actor) {
    if (!isStaff(actor)) throw forbidden();
    const n = (sql) => q(sql).get().n;
    return {
      confirm: n("SELECT COUNT(*) AS n FROM orders WHERE status IN ('pending','failed')"),
      send: n("SELECT COUNT(*) AS n FROM orders WHERE status = 'confirmed'"),
      road: n("SELECT COUNT(*) AS n FROM orders WHERE status IN ('assigned','out_for_delivery')"),
      problems: n("SELECT COUNT(*) AS n FROM issues i LEFT JOIN orders o ON o.id = i.order_id WHERE i.status = 'open' AND (o.id IS NULL OR o.status != 'failed')"),
    };
  }

  function overview(actor) {
    if (!isStaff(actor)) throw forbidden();
    const today = localDate();
    const dayCounts = Object.fromEntries(q('SELECT status, COUNT(*) AS n FROM orders WHERE delivery_date = ? GROUP BY status').all(today).map((r) => [r.status, r.n]));
    const collected = q("SELECT COALESCE(SUM(amount_cents), 0) AS n FROM payments WHERE date(received_at, '+8 hours') = ?").get(today).n;
    const unpaid = q("SELECT COALESCE(SUM(o.total_cents), 0) AS n FROM orders o LEFT JOIN payments p ON p.order_id = o.id WHERE o.status = 'delivered' AND p.id IS NULL AND o.delivery_date = ?").get(today).n;
    const board = dispatchBoard(actor);
    const pending = q("SELECT o.id, a.status FROM orders o JOIN addresses a ON a.id = o.address_id WHERE o.status = 'pending'").all();
    const c = counts(actor);
    return {
      today,
      counts: { delivered: 0, ...dayCounts },
      total: Object.entries(dayCounts).reduce((sum, [k, v]) => (k === 'cancelled' ? sum : sum + v), 0),
      collected_cents: collected,
      unpaid_cents: unpaid,
      runs: board.runs,
      inventory: inventory(),
      todo: {
        failed: c.confirm - pending.length,
        verify: pending.filter((p) => p.status !== 'verified').length,
        confirm_ids: pending.filter((p) => p.status === 'verified').map((p) => p.id),
        send: board.batches.filter((b) => ['overdue', 'ready_deadline', 'ready_quantity'].includes(b.decision)).length,
        problems: c.problems,
      },
    };
  }

  /* ---------- reports ---------- */

  function reports(actor, { from, to } = {}) {
    if (!isStaff(actor)) throw forbidden();
    const end = to ? dateStr(to, 'To date') : localDate();
    const start = from ? dateStr(from, 'From date') : addDays(end, -29);
    if (start > end) throw bad('The start date is after the end date.');
    const span = Math.round((Date.parse(end) - Date.parse(start)) / 86400000) + 1;
    if (span > 366) throw bad('Choose a range of one year or less.');
    const prevEnd = addDays(start, -1);
    const prevStart = addDays(prevEnd, -(span - 1));

    const period = (a, b) => {
      const local = "date(created_at, '+8 hours') BETWEEN ? AND ?";
      const delivered = q(`SELECT COUNT(*) AS n FROM order_events WHERE status = 'delivered' AND ${local}`).get(a, b).n;
      const failed = q(`SELECT COUNT(*) AS n FROM order_events WHERE status = 'failed' AND ${local}`).get(a, b).n;
      const late = q(`SELECT COUNT(*) AS n FROM orders WHERE status = 'delivered' AND was_late = 1 AND date(delivered_at, '+8 hours') BETWEEN ? AND ?`).get(a, b).n;
      const addressErrors = q(`SELECT COUNT(*) AS n FROM issues WHERE type IN ('wrong_address','cannot_find') AND ${local}`).get(a, b).n;
      const mismatches = q(`SELECT COUNT(*) AS n FROM issues WHERE type IN ('wrong_gallon_type','short_delivery') AND ${local}`).get(a, b).n;
      const revenue = q(`SELECT COALESCE(SUM(amount_cents), 0) AS n FROM payments WHERE date(received_at, '+8 hours') BETWEEN ? AND ?`).get(a, b).n;
      const attempts = delivered + failed;
      return {
        delivered, failed, late, attempts,
        address_errors: addressErrors,
        mismatches,
        revenue_cents: revenue,
        success_rate: attempts ? delivered / attempts : null,
        on_time_rate: delivered ? (delivered - late) / delivered : null,
      };
    };

    const days = Array.from({ length: span }, (_, i) => addDays(start, i));
    const dayRows = (status) => Object.fromEntries(q(`SELECT date(created_at, '+8 hours') AS d, COUNT(*) AS n FROM order_events WHERE status = ? AND date(created_at, '+8 hours') BETWEEN ? AND ? GROUP BY d`).all(status, start, end).map((r) => [r.d, r.n]));
    const deliveredByDay = dayRows('delivered');
    const failedByDay = dayRows('failed');
    const revenueByDay = Object.fromEntries(q(`SELECT date(received_at, '+8 hours') AS d, SUM(amount_cents) AS n FROM payments WHERE date(received_at, '+8 hours') BETWEEN ? AND ? GROUP BY d`).all(start, end).map((r) => [r.d, r.n]));

    const inRange = "date(i.created_at, '+8 hours') BETWEEN ? AND ?";
    const errorsByType = q(`SELECT i.type, COUNT(*) AS n FROM issues i WHERE ${inRange} GROUP BY i.type ORDER BY n DESC`).all(start, end);
    const repeatAddresses = q(`SELECT i.address_id, a.house_street, a.zone, a.landmark, a.status, c.name AS customer_name, COUNT(*) AS n, MAX(i.created_at) AS last_at
      FROM issues i JOIN addresses a ON a.id = i.address_id JOIN customers c ON c.id = a.customer_id
      WHERE ${inRange} AND i.type IN ('wrong_address','cannot_find','customer_unavailable') GROUP BY i.address_id HAVING n >= 2 ORDER BY n DESC, last_at DESC LIMIT 8`).all(start, end);
    const byArea = q(`SELECT a.zone AS label, COUNT(*) AS n FROM issues i JOIN addresses a ON a.id = i.address_id WHERE ${inRange} GROUP BY a.zone ORDER BY n DESC`).all(start, end);
    const byStreet = q(`SELECT a.street AS label, a.zone, COUNT(*) AS n FROM issues i JOIN addresses a ON a.id = i.address_id WHERE ${inRange} GROUP BY a.street ORDER BY n DESC LIMIT 8`).all(start, end);

    const driverStats = q(`SELECT u.id, u.full_name,
        SUM(CASE WHEN e.status = 'delivered' THEN 1 ELSE 0 END) AS delivered,
        SUM(CASE WHEN e.status = 'failed' THEN 1 ELSE 0 END) AS failed,
        (SELECT COUNT(*) FROM issues i WHERE i.driver_id = u.id AND i.type = 'inventory_variance' AND ${inRange}) AS variances,
        (SELECT COUNT(*) FROM orders o JOIN runs r ON r.id = o.run_id WHERE r.driver_id = u.id AND o.was_late = 1 AND date(o.delivered_at, '+8 hours') BETWEEN ? AND ?) AS late
      FROM order_events e JOIN users u ON u.id = e.actor_id
      WHERE e.status IN ('delivered','failed') AND u.role = 'driver' AND date(e.created_at, '+8 hours') BETWEEN ? AND ?
      GROUP BY u.id ORDER BY delivered DESC`).all(start, end, start, end, start, end);

    const gallonsByType = q(`SELECT i.id, i.code, i.short_name, COALESCE(SUM(oi.delivered_qty), 0) AS delivered, COALESCE(SUM(oi.empties_collected), 0) AS empties
      FROM items i LEFT JOIN order_items oi ON oi.item_id = i.id
      LEFT JOIN orders o ON o.id = oi.order_id
      WHERE i.orderable = 1 AND (o.id IS NULL OR (o.status = 'delivered' AND date(o.delivered_at, '+8 hours') BETWEEN ? AND ?)) GROUP BY i.id ORDER BY i.id`).all(start, end);

    const flow = q(`SELECT i.short_name, m.reason, SUM(m.qty) AS qty FROM stock_movements m JOIN items i ON i.id = m.item_id
      WHERE date(m.created_at, '+8 hours') BETWEEN ? AND ? GROUP BY i.id, m.reason ORDER BY i.id`).all(start, end);

    const variances = q(`SELECT l.run_id, r.run_date, u.full_name AS driver_name, i.short_name, l.expected_full, l.counted_full, l.expected_empty, l.counted_empty
      FROM run_loads l JOIN runs r ON r.id = l.run_id JOIN users u ON u.id = r.driver_id JOIN items i ON i.id = l.item_id
      WHERE r.status = 'closed' AND r.run_date BETWEEN ? AND ? AND (l.expected_full != l.counted_full OR l.expected_empty != l.counted_empty)
      ORDER BY r.run_date DESC, l.run_id DESC LIMIT 20`).all(start, end);

    const outstanding = q(`SELECT c.id, c.name, c.phone, i.short_name,
        SUM(COALESCE(oi.delivered_qty,0) - MIN(oi.new_containers, COALESCE(oi.delivered_qty,0)) - COALESCE(oi.empties_collected,0)) AS owed
      FROM order_items oi JOIN orders o ON o.id = oi.order_id JOIN customers c ON c.id = o.customer_id JOIN items i ON i.id = oi.item_id
      WHERE i.refillable = 1 AND o.status = 'delivered' GROUP BY c.id, i.id HAVING owed > 0 ORDER BY owed DESC LIMIT 8`).all();

    const unpaid = q(`SELECT o.id, o.total_cents, o.delivery_date, c.name AS customer_name, c.phone AS customer_phone FROM orders o JOIN customers c ON c.id = o.customer_id LEFT JOIN payments p ON p.order_id = o.id
      WHERE o.status = 'delivered' AND p.id IS NULL ORDER BY o.delivery_date LIMIT 50`).all();

    return {
      from: start, to: end, span,
      current: period(start, end),
      previous: { ...period(prevStart, prevEnd), from: prevStart, to: prevEnd },
      days: days.map((d) => ({ date: d, delivered: deliveredByDay[d] ?? 0, failed: failedByDay[d] ?? 0, revenue_cents: revenueByDay[d] ?? 0 })),
      errors_by_type: errorsByType,
      repeat_addresses: repeatAddresses,
      errors_by_area: byArea,
      errors_by_street: byStreet,
      drivers: driverStats,
      gallons_by_type: gallonsByType,
      flow,
      variances,
      outstanding,
      unpaid: unpaid.map((u) => ({ ...u, code: orderCode(u.id) })),
      inventory: inventory(),
    };
  }

  function exportRows(actor, { type, from, to }) {
    if (!isStaff(actor)) throw forbidden();
    const end = to ? dateStr(to, 'To date') : localDate();
    const start = from ? dateStr(from, 'From date') : addDays(end, -29);
    if (type === 'orders') {
      const rows = q(`SELECT o.id, o.delivery_date, o.time_window, o.status, c.name AS customer, a.house_street, a.zone, o.total_cents, o.was_late, p.method AS paid_by,
          GROUP_CONCAT(i.short_name || ' x' || oi.qty, ' + ') AS items
        FROM orders o JOIN customers c ON c.id = o.customer_id JOIN addresses a ON a.id = o.address_id
        JOIN order_items oi ON oi.order_id = o.id JOIN items i ON i.id = oi.item_id LEFT JOIN payments p ON p.order_id = o.id
        WHERE o.delivery_date BETWEEN ? AND ? GROUP BY o.id ORDER BY o.delivery_date, o.id`).all(start, end);
      return { columns: ['Order', 'Delivery date', 'Time', 'Status', 'Customer', 'Address', 'Area', 'Items', 'Total (PHP)', 'Late', 'Paid by'],
        rows: rows.map((r) => [orderCode(r.id), r.delivery_date, r.time_window, r.status, r.customer, r.house_street, r.zone, r.items, (r.total_cents / 100).toFixed(2), r.was_late == null ? '' : r.was_late ? 'yes' : 'no', r.paid_by ?? '']) };
    }
    if (type === 'issues') {
      const rows = q(`SELECT i.id, i.created_at, i.type, i.status, i.order_id, a.street, u.full_name AS driver, i.notes, i.resolution FROM issues i
        LEFT JOIN addresses a ON a.id = i.address_id LEFT JOIN users u ON u.id = i.driver_id WHERE date(i.created_at, '+8 hours') BETWEEN ? AND ? ORDER BY i.id`).all(start, end);
      return { columns: ['Logged', 'Problem', 'Status', 'Order', 'Street', 'Driver', 'Notes', 'What was done'],
        rows: rows.map((r) => [r.created_at, r.type, r.status, r.order_id ? orderCode(r.order_id) : '', r.street ?? '', r.driver ?? '', r.notes ?? '', r.resolution ?? '']) };
    }
    if (type === 'inventory') {
      const rows = q(`SELECT m.created_at, i.name, m.from_bucket, m.to_bucket, m.qty, m.reason, m.order_id, m.run_id, u.full_name AS actor, m.note FROM stock_movements m
        JOIN items i ON i.id = m.item_id LEFT JOIN users u ON u.id = m.created_by WHERE date(m.created_at, '+8 hours') BETWEEN ? AND ? ORDER BY m.id`).all(start, end);
      return { columns: ['When', 'Item', 'From', 'To', 'Qty', 'Reason', 'Order', 'Run', 'By', 'Note'],
        rows: rows.map((r) => [r.created_at, r.name, r.from_bucket ?? 'outside', r.to_bucket ?? 'outside', r.qty, r.reason, r.order_id ? orderCode(r.order_id) : '', r.run_id ?? '', r.actor ?? '', r.note ?? '']) };
    }
    throw bad('Unknown report.');
  }

  /* ---------- catalogue and settings ---------- */

  const catalog = () => q('SELECT id, code, name, short_name, category, unit, refillable, price_cents, container_price_cents FROM items WHERE orderable = 1 ORDER BY id').all()
    .map((i) => ({ ...i, refillable: !!i.refillable }));

  const priceList = () => q('SELECT * FROM items WHERE orderable = 1 ORDER BY id').all().map((i) => ({ ...i, refillable: !!i.refillable, orderable: true, track_stock: !!i.track_stock }));

  function updateItem(actor, id, body) {
    if (actor.role !== 'manager') throw forbidden();
    const item = q('SELECT * FROM items WHERE id = ?').get(int(Number(id), 'Item', { min: 1 }));
    if (!item) throw notFound('Item');
    const price = body.price_cents === undefined ? item.price_cents : int(Number(body.price_cents), 'Price', { min: 0, max: 10000000 });
    const container = body.container_price_cents === undefined ? item.container_price_cents : int(Number(body.container_price_cents), 'Container price', { min: 0, max: 10000000 });
    const lowAt = body.low_at === undefined ? item.low_at : int(Number(body.low_at), 'Low-stock level', { min: 0, max: 100000 });
    q('UPDATE items SET price_cents = ?, container_price_cents = ?, low_at = ? WHERE id = ?').run(price, container, lowAt, item.id);
    notify({ staff: true });
    return { ok: true };
  }

  function updateSettings(actor, body) {
    if (actor.role !== 'manager') throw forbidden();
    const values = {};
    if (body.station_name !== undefined) values.station_name = str(body.station_name, 'Station name', { max: 80 });
    if (body.station_address !== undefined) values.station_address = str(body.station_address, 'Station address', { max: 160 });
    if (body.station_phone !== undefined) values.station_phone = phone(body.station_phone, 'Station phone');
    if (body.station_phone_2 !== undefined) values.station_phone_2 = body.station_phone_2 === '' ? '' : phone(body.station_phone_2, 'Second phone');
    if (body.batch_min_gallons !== undefined) values.batch_min_gallons = String(int(Number(body.batch_min_gallons), 'Gallons per batch', { min: 1, max: 200 }));
    if (body.dispatch_cutoff_minutes !== undefined) values.dispatch_cutoff_minutes = String(int(Number(body.dispatch_cutoff_minutes), 'Dispatch deadline', { min: 0, max: 240 }));
    if (body.station_lat !== undefined || body.station_lng !== undefined) {
      const c = coords(body.station_lat, body.station_lng);
      if (c.lat == null) throw bad('Station location is required.');
      if (!insideArea(c.lat, c.lng)) throw bad(`The station pin must be inside Barangay ${AREA.name}.`, 'outside_service_area');
      values.station_lat = String(c.lat);
      values.station_lng = String(c.lng);
    }
    tx(db, () => {
      for (const [k, v] of Object.entries(values)) q('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value').run(k, v);
    });
    notify({ staff: true });
    return getSettings(db);
  }

  return {
    inventory, refill, receiveStock, adjustStock, movements, move,
    customerOfUser, listAddresses, getAddress, createAddress, updateAddress, archiveAddress, verifyAddress, listCustomers, createCustomer, customerBalances,
    createOrder, listOrders, orderDetail, orderById, confirmOrder, cancelOrder, requeueOrder, recordPayment,
    reportIssue, listIssues, resolveIssue,
    createRun, addToRun, removeFromRun, setSequence, departRun, cancelRun, deliverOrder, failOrder, closeRun, myRuns, runDetail, loadRun, assertCanRun, dispatchBoard,
    schedule, setShift, setWeekdays, counts, overview, reports, exportRows, catalog, priceList, updateItem, updateSettings,
  };
}

export { HttpError };

const BUCKET_WORDS = { full: 'filled, at the station', empty: 'empties, at the station', truck_full: 'filled, out for delivery', truck_empty: 'empties, coming back' };
const ISSUE_WORDS = {
  wrong_address: 'Wrong address', cannot_find: 'Could not find the address', customer_unavailable: 'Customer not available',
  customer_refused: 'Customer refused', vehicle_problem: 'Vehicle problem', other: 'Other',
};
// Monday is 0 and Sunday is 6
function weekdayOf(dateString) {
  return (new Date(`${dateString}T00:00:00Z`).getUTCDay() + 6) % 7;
}
function mondayOf(dateString) {
  const d = new Date(`${dateString}T00:00:00Z`);
  const shift = (d.getUTCDay() + 6) % 7;
  return addDays(dateString, -shift);
}
