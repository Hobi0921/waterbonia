// The admin's order desk: orders, phone orders, sending out, customers, problems, schedule.
import { html, api, post, patch, del, actions, forms, inputs, changes, peso, today, addDays, dayLabel, dateTime, shortDate, plural, minutesLabel, WINDOW_SHORT, toast, openDialog, closeDialog } from '../core.js';
import {
  icon, lines, statusPill, addressPill, addressHow, addressBlock, titleRow, emptyBox, whenLabel, addressLine, avatar, openVerifyDialog, openAddressDialog,
  timeline, orderTotals, routeMap, pointMap, addressesMap, hasSpot, streetField, areaName, telUrl, ISSUE_WORDS, lineChip, sectionTabs, settingsTabs, disclosure,
} from '../ui.js';
import { newDraft, orderFields, orderSummary, orderBar, placeOrderBody, useDraft, currentDraft, repeatable, repeatCard, repeatBody } from './customer.js';
import { countForm } from './driver.js';

/* ---------- Orders: three steps, in the order an order moves through them ---------- */
const ordersHeader = (counts, current, finding) => html`
  ${titleRow('Orders', html`<span class="finding">${finding}</span>`, html`<a class="btn primary" href="#/new-order">${icon.phone} Take phone order</a>`)}
  ${sectionTabs([
    { path: 'queue', label: 'To confirm', count: counts.confirm },
    { path: 'dispatch', label: 'To send out', count: counts.send },
    { path: 'road', label: 'On the road', count: counts.road },
  ], current)}`;

const orderRows = (orders, actionFor) => html`<div class="olist">
  <div class="ohead queue-grid"><span>Order</span><span>Customer</span><span class="col-what">Gallons</span><span>Deliver to</span><span>When</span><span></span></div>
  ${orders.map((o, i) => html`<div class="orow queue-grid">
    <span class="col-code"><a class="code link" href="#/order/${o.id}">${o.code}</a></span>
    <span class="col-who"><span class="identity">${o.customer.name}</span><a class="sub-line" href="${telUrl(o.customer.phone)}">${o.customer.phone}</a><span class="col-what-inline" style="margin-top:4px">${lines(o, { size: 18 })}</span></span>
    <span class="col-what">${lines(o, { size: 20 })}</span>
    <span class="col-where">${o.fail_note ? html`<span class="fail-why">${o.fail_note}</span>` : ''}${addressLine(o.address)}<span class="sub-line">${o.address.landmark}</span></span>
    <span class="col-status"><span class="${o.overdue ? 'flag' : ''}">${dayLabel(o.delivery_date)}</span><span class="sub-line">${o.overdue ? 'Past its time' : WINDOW_SHORT[o.time_window]}</span></span>
    <span class="row-action">${actionFor(o, i)}</span>
  </div>`)}
</div>`;

// What has to happen first goes first, each kind of job under its own heading with one kind of button.
const QUEUE_GROUPS = [
  { title: 'Failed deliveries', test: (o) => o.status === 'failed', act: 'decideFailed', word: 'Send again or cancel' },
  { title: 'Addresses to check', test: (o) => o.status !== 'failed' && o.address.status !== 'verified', act: 'checkAddress', word: 'Check address' },
  { title: 'Ready to confirm', test: (o) => o.status !== 'failed' && o.address.status === 'verified', act: 'confirmOrder', word: 'Confirm' },
];

export const queuePage = {
  title: () => 'Orders',
  async load() {
    const [orders, counts] = await Promise.all([api('/orders?status=pending,failed&limit=500'), api('/counts')]);
    return { orders, counts };
  },
  view({ orders, counts }) {
    const byDate = [...orders].sort((a, b) => a.delivery_date.localeCompare(b.delivery_date) || a.id - b.id);
    const groups = QUEUE_GROUPS.map((g) => ({ ...g, orders: byDate.filter(g.test) })).filter((g) => g.orders.length);
    const finding = orders.length ? `${plural(orders.length, 'order')} waiting on you.` : 'Nothing to confirm right now.';
    return html`
      ${ordersHeader(counts, 'queue', finding)}
      ${groups.length ? html`<div class="stack">${groups.map((g, gi) => html`<section>
        <div class="between group-h"><h2>${g.title}, ${g.orders.length}</h2>
          ${g.act === 'confirmOrder' && g.orders.length >= 2 ? html`<button class="text-btn" data-act="confirmAll" data-ids="${g.orders.map((o) => o.id).join(',')}">Confirm all ${g.orders.length}</button>` : ''}
        </div>
        ${orderRows(g.orders, (o, i) => html`<button class="btn ${gi === 0 && i === 0 ? 'primary' : ''}" data-act="${g.act}" data-id="${o.id}">${g.word}</button>`)}
      </section>`)}</div>` : emptyBox('New orders appear here as customers place them. Failed deliveries come back here too.')}`;
  },
};

export const roadPage = {
  title: () => 'On the road',
  async load() {
    const [orders, counts] = await Promise.all([api('/orders?status=assigned,out_for_delivery&limit=500'), api('/counts')]);
    return { orders, counts };
  },
  view({ orders, counts }) {
    const out = orders.filter((o) => o.status === 'out_for_delivery').length;
    const finding = orders.length ? `${plural(out, 'order')} out now, ${plural(orders.length - out, 'more')} being loaded.` : 'No drivers are out right now.';
    const list = [...orders].sort((a, b) => (a.run_id ?? 0) - (b.run_id ?? 0) || (a.stop_seq ?? 0) - (b.stop_seq ?? 0));
    return html`
      ${ordersHeader(counts, 'road', finding)}
      ${list.length ? orderRows(list, (o) => html`<a class="btn" href="#/run/${o.run_id}">${o.driver?.name.split(' ')[0]}'s trip</a>`) : emptyBox('Orders appear here once a driver has them.')}`;
  },
};

actions.checkAddress = (el, ctx) => {
  const o = ctx.data.orders.find((x) => x.id === Number(el.dataset.id));
  openVerifyDialog(ctx, o.address, { orderId: o.id, customerName: o.customer.name });
};
actions.confirmOrder = async (el, ctx) => {
  const o = await post(`/orders/${el.dataset.id}/confirm`);
  toast(`${o.code} confirmed`);
  ctx.refresh();
};
actions.confirmAll = async (el, ctx) => {
  const ids = el.dataset.ids.split(',');
  for (const id of ids) await post(`/orders/${id}/confirm`);
  toast(`${plural(ids.length, 'order')} confirmed`);
  ctx.refresh();
};

const redeliveryFields = (date, win) => html`
  <div class="form-grid">
    <div class="field"><label for="rd-date">Deliver on</label><input class="input" id="rd-date" name="delivery_date" type="date" value="${date}" min="${today()}" required></div>
    <div class="field"><label for="rd-win">Time</label><select class="input" id="rd-win" name="time_window"><option value="morning" ${win === 'morning' ? 'selected' : ''}>${WINDOW_SHORT.morning}</option><option value="afternoon" ${win === 'afternoon' ? 'selected' : ''}>${WINDOW_SHORT.afternoon}</option></select></div>
  </div>`;

actions.decideFailed = async (el, ctx) => {
  const o = await api(`/orders/${el.dataset.id}`);
  const lastFail = [...o.events].reverse().find((e) => e.status === 'failed');
  const addr = await api(`/addresses/${o.address.id}`);
  const unverified = addr.status !== 'verified';
  decideAddress = { address: addr, order: o };
  openDialog(html`<form class="dlg" data-form="requeue">
    <input type="hidden" name="id" value="${o.id}">
    <div class="dlg-head"><h2>${o.code} failed</h2><button class="icon-btn" type="button" data-act="closeDialog" aria-label="Close">${icon.x}</button></div>
    <p class="note bad">${lastFail?.note ?? 'The driver could not complete this stop.'}</p>
    <div class="between"><div><b style="font-weight:500">${o.customer.name}</b><p class="muted">${lines(o, { size: 18 })}</p></div><a class="btn" href="${telUrl(o.customer.phone)}">${icon.phone} ${o.customer.phone}</a></div>
    ${addressBlock(addr)}
    ${unverified ? html`<p class="note warn">Fix and verify this address before sending the order again.</p>
      <button class="btn" type="button" data-act="verifyFromDecide">Check this address</button>` : redeliveryFields(addDays(today(), 1), o.time_window)}
    <p class="form-error" role="alert"></p>
    <div class="dlg-foot">
      <button class="btn danger" type="button" data-act="cancelFailed" data-id="${o.id}">Cancel the order</button>
      ${unverified ? '' : html`<button class="btn primary">Send it again</button>`}
    </div>
  </form>`);
};
let decideAddress = null;
actions.verifyFromDecide = (el, ctx) => openVerifyDialog(ctx, decideAddress.address, { customerName: decideAddress.order.customer.name });
actions.cancelFailed = async (el, ctx) => { await post(`/orders/${el.dataset.id}/cancel`, { reason: 'Closed after a failed delivery' }); closeDialog(); toast('Order cancelled'); ctx.refresh(); };
forms.requeue = async (v, form, ctx) => {
  await post(`/orders/${v.id}/requeue`, { delivery_date: v.delivery_date, time_window: v.time_window });
  closeDialog();
  toast('Back in line to be sent out');
  ctx.refresh();
};

/* ---------- One order, staff view ---------- */
export const orderPage = {
  title: (o) => o.code,
  load: (p) => api(`/orders/${p.id}`),
  view(o) {
    const canCancel = ['pending', 'confirmed', 'failed'].includes(o.status);
    return html`
      ${titleRow(`Order ${o.code}`, html`${statusPill(o.status)} <span style="margin-left:6px">${whenLabel(o)}</span>${o.overdue ? html` <span class="flag">· Past its time</span>` : ''}`, html`
        ${o.status === 'delivered' && !o.payment ? html`<button class="btn" data-act="recordPayment" data-id="${o.id}">Record payment</button>` : ''}
        ${o.payment ? html`<a class="btn" href="#/receipt/${o.id}">${icon.receipt} Receipt</a>` : ''}
        ${o.status === 'pending' ? html`<button class="btn primary" data-act="${o.address.status === 'verified' ? 'confirmOrderDetail' : 'checkAddressDetail'}" data-id="${o.id}">${o.address.status === 'verified' ? 'Confirm' : 'Check address'}</button>` : ''}
        ${o.status === 'failed' ? html`<button class="btn primary" data-act="decideFailed" data-id="${o.id}">Decide</button>` : ''}
        ${o.run_id ? html`<a class="btn" href="#/run/${o.run_id}">View trip</a>` : ''}
      `, { href: '#/queue', label: 'Orders' })}
      <div class="cols cols-2 top">
        <div class="stack">
          <section class="panel"><header><h2>Gallons</h2></header>
            <div class="stack-s">${o.items.map((l) => html`<div class="between">
              ${lineChip(l, { size: 32 })}
              <span class="muted small" style="text-align:right">${l.new_containers ? `${l.new_containers} new container${l.new_containers === 1 ? '' : 's'}` : 'Swap for empties'}${l.delivered_qty != null ? html`<br>Delivered ${l.delivered_qty}, empties back ${l.empties_collected}` : ''}</span>
            </div>`)}</div>
            <div style="margin-top:12px">
              ${orderTotals(o).map((r) => html`<div class="summary-row muted"><span>${r.label}</span><span class="num">${peso(r.cents)}</span></div>`)}
              <div class="summary-row summary-total"><span>Total</span><span class="num">${peso(o.total_cents)}</span></div>
              <p class="muted small" style="margin-top:4px">${o.payment ? `Paid by ${o.payment.method === 'gcash' ? 'GCash' : 'cash'}, ${dateTime(o.payment.received_at)}. Receipt ${o.payment.receipt_no}.` : o.status === 'delivered' ? 'Delivered, not paid yet.' : 'Paid on delivery.'}</p>
            </div>
            ${o.notes ? html`<p class="note" style="margin-top:12px">Customer's note: ${o.notes}</p>` : ''}
          </section>
          <section class="panel"><header><h2>History</h2></header>${timeline(o.events)}</section>
          ${canCancel ? html`<div><button class="btn danger" data-act="staffCancel" data-id="${o.id}">Cancel this order</button></div>` : ''}
        </div>
        <div class="stack">
          <section class="panel"><header><h2>${o.customer.name}</h2></header>
            <a class="link" href="${telUrl(o.customer.phone)}">${o.customer.phone}</a>
            <p class="muted small" style="margin-top:4px">${o.source === 'dispatcher' ? 'Taken by phone' : 'Placed online'} ${dateTime(o.created_at)}</p>
            ${o.driver ? html`<div class="cluster" style="margin-top:12px">${avatar(o.driver.name)}<span>${o.driver.name}<span class="sub-line">Driver · ${o.driver.phone}</span></span></div>` : ''}
          </section>
          <section class="panel"><header><h2>Deliver to</h2>${addressPill(o.address)}</header>
            ${addressBlock(o.address, { pill: false })}
            <p class="muted small" style="margin-top:4px">${o.address.contact_name} · ${o.address.contact_phone}${addressHow(o.address) ? ` · ${addressHow(o.address)}` : ''}</p>
            ${hasSpot(o.address) ? html`<div id="order-map" class="map" style="margin-top:12px;height:200px"></div>` : ''}
          </section>
          ${o.issues.length ? html`<section class="panel"><header><h2>Problems</h2></header><div class="stack-s">${o.issues.map((i) => html`<div><span class="flag">${ISSUE_WORDS[i.type]}</span><span class="sub-line">${i.notes ?? ''}</span>${i.resolution ? html`<span class="sub-line">Done: ${i.resolution}</span>` : ''}</div>`)}</div></section>` : ''}
        </div>
      </div>`;
  },
  after(root, o) { pointMap(root.querySelector('#order-map'), o.address); },
};
actions.confirmOrderDetail = async (el, ctx) => { await post(`/orders/${el.dataset.id}/confirm`); toast('Confirmed'); ctx.refresh(); };
actions.checkAddressDetail = (el, ctx) => openVerifyDialog(ctx, ctx.data.address, { orderId: ctx.data.id, customerName: ctx.data.customer.name });
actions.staffCancel = async (el, ctx) => { await post(`/orders/${el.dataset.id}/cancel`, { reason: 'Cancelled by the station' }); toast('Order cancelled'); ctx.refresh(); };
actions.recordPayment = (el) => openDialog(html`<form class="dlg" data-form="recordPayment">
  <input type="hidden" name="id" value="${el.dataset.id}">
  <div class="dlg-head"><h2>Record payment</h2><button class="icon-btn" type="button" data-act="closeDialog" aria-label="Close">${icon.x}</button></div>
  <div class="field"><span class="label">Paid by</span><div class="seg"><label><input type="radio" name="method" value="cash" checked><span>Cash</span></label><label><input type="radio" name="method" value="gcash"><span>GCash</span></label></div></div>
  <div class="field"><label for="pay-ref">GCash reference</label><input class="input" id="pay-ref" name="reference" maxlength="40"></div>
  <p class="form-error" role="alert"></p>
  <div class="dlg-foot"><button class="btn" type="button" data-act="closeDialog">Cancel</button><button class="btn primary">Save and make receipt</button></div>
</form>`);
forms.recordPayment = async (v, form, ctx) => { await post(`/orders/${v.id}/payment`, v); closeDialog(); toast('Payment recorded'); ctx.refresh(); };

/* ---------- Taking an order by phone ---------- */
let phoneCustomer = null;
const customerResults = (customers, term) => {
  const t = term.trim().toLowerCase();
  const list = t ? customers.filter((c) => c.name.toLowerCase().includes(t) || c.phone.replace(/\s/g, '').includes(t.replace(/\s/g, ''))) : customers.slice(0, 6);
  if (!list.length) return html`<div class="empty">No customer found for "${term}". Add them as new.</div>`;
  return html`${list.slice(0, 6).map((c) => html`<button class="demo-row" type="button" data-act="chooseCustomer" data-id="${c.id}"><b>${c.name}</b><span>${c.phone}</span></button>`)}`;
};

export const newOrderPage = {
  title: () => 'Phone order',
  async load() {
    const [catalog, customers] = await Promise.all([api('/catalog'), api('/customers')]);
    const orders = phoneCustomer ? await api(`/orders?customer_id=${phoneCustomer.id}&limit=10`) : [];
    if (!currentDraft()) useDraft(newDraft());
    const draft = currentDraft();
    if (phoneCustomer) {
      phoneCustomer = customers.find((c) => c.id === phoneCustomer.id) ?? null;
      if (phoneCustomer && !phoneCustomer.addresses.some((a) => a.id === draft.address_id)) draft.address_id = phoneCustomer.addresses[0]?.id ?? null;
    }
    return { catalog, customers, orders };
  },
  view({ catalog, customers, orders }) {
    const back = { href: '#/queue', label: 'Orders' };
    if (!phoneCustomer) {
      return html`${titleRow('Take a phone order', 'Find the caller, or add them if this is their first order.', html`<button class="btn" data-act="addCustomer">${icon.plus} New customer</button>`, back)}
        <section class="panel" style="max-width:560px">
          <div class="field"><label for="cust-search">Name or mobile number</label><input class="input" id="cust-search" data-input="customerSearch" autocomplete="off"></div>
          <div class="demo-list" id="cust-results" style="margin-top:12px">${customerResults(customers, '')}</div>
        </section>`;
    }
    const draft = currentDraft();
    const owed = phoneCustomer.balances;
    const repeat = repeatable(orders, catalog, phoneCustomer.addresses);
    const form = html`<div class="cols cols-order">
        <div class="stack">${orderFields(draft, catalog, phoneCustomer.addresses, { addAct: 'addAddressForPhone', customerName: phoneCustomer.name })}</div>
        ${orderSummary(draft, catalog, phoneCustomer.addresses, { submitAct: 'placePhoneOrder', submitWord: 'Save order', payNote: false })}
      </div>
      ${orderBar(draft, catalog, phoneCustomer.addresses, { submitAct: 'placePhoneOrder', submitWord: 'Save order' })}`;
    return html`${titleRow(phoneCustomer.name, html`${phoneCustomer.phone}${owed.length ? html` · <span class="finding">Still has ${owed.map((b) => `${b.owed} ${b.short_name}`).join(', ')} of our empties</span>` : ''}`, html`<button class="btn" data-act="changeCustomer">Change customer</button>`, back)}
      ${repeat ? html`<div class="stack">
        ${repeatCard(repeat, draft, { act: 'repeatPhoneOrder', heading: 'Same as their last order?', word: 'Save this order' })}
        ${disclosure('phone-different', 'Something different', form, catalog.some((i) => draft.lines[i.id]?.qty))}
      </div>` : form}`;
  },
};
inputs.customerSearch = (el, ctx) => {
  document.getElementById('cust-results').innerHTML = String(customerResults(ctx.data.customers, el.value));
};
actions.chooseCustomer = (el, ctx) => {
  phoneCustomer = ctx.data.customers.find((c) => c.id === Number(el.dataset.id));
  useDraft(newDraft());
  currentDraft().address_id = phoneCustomer.addresses[0]?.id ?? null;
  ctx.refresh();
};
actions.repeatPhoneOrder = async (el, ctx) => {
  const r = repeatable(ctx.data.orders, ctx.data.catalog, phoneCustomer.addresses);
  const order = await post('/orders', repeatBody(r, currentDraft(), phoneCustomer.id));
  phoneCustomer = null;
  useDraft(null);
  toast(`${order.code} saved`);
  ctx.go(`order/${order.id}`);
};
actions.changeCustomer = (el, ctx) => { phoneCustomer = null; ctx.rerender(); };
actions.addAddressForPhone = (el, ctx) => openAddressDialog(ctx, null, { customerId: phoneCustomer.id, onSaved: (a) => { currentDraft().address_id = a.id; } });
actions.placePhoneOrder = async (el, ctx) => {
  const order = await post('/orders', placeOrderBody(currentDraft(), phoneCustomer.id));
  phoneCustomer = null;
  useDraft(null);
  toast(`${order.code} saved`);
  ctx.go(`order/${order.id}`);
};
actions.addCustomer = (el, ctx) => openDialog(html`<form class="dlg" data-form="addCustomer">
  <div class="dlg-head"><h2>New customer</h2><button class="icon-btn" type="button" data-act="closeDialog" aria-label="Close">${icon.x}</button></div>
  <div class="form-grid">
    <div class="field"><label for="nc-n">Name</label><input class="input" id="nc-n" name="name" required maxlength="80"></div>
    <div class="field"><label for="nc-p">Mobile number</label><input class="input" id="nc-p" name="phone" type="tel" required maxlength="20"></div>
    <div class="field"><label for="nc-h">House, block or lot number</label><input class="input" id="nc-h" name="house_no" required maxlength="40"></div>
    <div class="field span"><label for="nc-s">Street</label>${streetField('nc-s', 'street')}</div>
    <div class="field span"><label for="nc-l">Landmark the driver can see</label><input class="input" id="nc-l" name="landmark" required minlength="4" maxlength="240"></div>
  </div>
  <p class="form-error" role="alert"></p>
  <div class="dlg-foot"><button class="btn" type="button" data-act="closeDialog">Cancel</button><button class="btn primary">Save customer</button></div>
</form>`);
forms.addCustomer = async (v, form, ctx) => {
  const c = await post('/customers', { name: v.name, phone: v.phone, address: { label: 'Home', house_no: v.house_no, street: v.street, landmark: v.landmark } });
  closeDialog();
  if (location.hash.startsWith('#/new-order')) {
    phoneCustomer = c;
    useDraft(newDraft());
    currentDraft().address_id = c.addresses[0]?.id ?? null;
  }
  toast(`${c.name} added`);
  ctx.refresh();
};

/* ---------- To send out: what should leave now, and who takes it ---------- */
const SEND_NOW = ['overdue', 'ready_deadline', 'ready_quantity'];
const decisionWords = (b, rules) => {
  if (b.decision === 'overdue') return { pill: html`<span class="pill neg">Late</span>`, why: 'Its delivery time has passed.', urgent: true };
  if (b.decision === 'ready_deadline') return { pill: html`<span class="pill warn">Send now</span>`, why: `Should have left by ${minutesLabel(b.deadline_minutes)}.`, urgent: true };
  if (b.decision === 'ready_quantity') return { pill: html`<span class="pill pos">Ready</span>`, why: `Enough gallons for a full trip (${rules.minGallons} or more).`, urgent: false };
  if (b.decision === 'hold') return { pill: html`<span class="pill">Wait for more orders</span>`, why: `Waiting for ${plural(b.gallons_short, 'more gallon')}. Send by ${minutesLabel(b.deadline_minutes)}.`, urgent: false };
  return { pill: html`<span class="pill">Later</span>`, why: 'Not due yet.', urgent: false };
};

// The driver most likely to be right comes selected: on duty, free, and with room for this group.
// Only a driver on duty that day can be sent out, so the others are shown but cannot be picked.
const onDuty = (d, day) => d.shift_days.includes(day);
const tripDay = (b, data) => (b.delivery_date < data.today ? data.today : b.delivery_date);
const bestDriver = (data, gallons, day) => data.drivers.find((d) => onDuty(d, day) && !d.is_out && d.capacity_gallons >= gallons && !data.runs.some((r) => r.status === 'planned' && r.driver_id === d.id))
  ?? data.drivers.find((d) => onDuty(d, day) && !d.is_out && d.capacity_gallons >= gallons)
  ?? data.drivers.find((d) => onDuty(d, day) && d.capacity_gallons >= gallons) ?? data.drivers.find((d) => onDuty(d, day));

const driverOptions = (data, gallons, day) => {
  const best = bestDriver(data, gallons, day);
  const planned = data.runs.filter((r) => r.status === 'planned');
  return html`
    <optgroup label="New trip with">${data.drivers.map((d) => html`<option value="d:${d.id}" ${d.id === best?.id ? 'selected' : ''} ${onDuty(d, day) ? '' : 'disabled'}>${d.full_name}, holds ${d.capacity_gallons}${onDuty(d, day) ? '' : ', off duty that day'}${d.is_out ? ', out now' : ''}</option>`)}</optgroup>
    ${planned.length ? html`<optgroup label="Add to a trip being loaded">${planned.map((r) => html`<option value="r:${r.id}">${r.driver_name}, ${r.units} of ${r.capacity_gallons} used</option>`)}</optgroup>` : ''}`;
};

const groupCard = (b, data, primary) => {
  const w = decisionWords(b, data.rules);
  return html`<form class="batch ${w.urgent ? 'urgent' : ''}" data-form="dispatchBatch">
    <div class="batch-head">
      <div><h2>${b.zone}</h2><span class="muted">${dayLabel(b.delivery_date)}, ${WINDOW_SHORT[b.time_window]} · ${plural(b.gallons, 'gallon')}</span></div>
      <div class="batch-why">${w.pill}<span class="small muted">${w.why}</span></div>
    </div>
    <div class="batch-orders">${b.orders.map((o) => html`<label class="batch-order">
      <input type="checkbox" name="o" value="${o.id}" checked>
      <span style="min-width:0">${o.customer.name}<span class="sub-line">${o.address.house_street}</span></span>
      ${lines(o, { size: 18 })}
    </label>`)}</div>
    <div class="batch-foot">
      ${data.drivers.some((d) => onDuty(d, tripDay(b, data))) || data.runs.some((r) => r.status === 'planned')
    ? html`<select class="input" name="target" aria-label="Send with" required>${driverOptions(data, b.gallons, tripDay(b, data))}</select>
      <button class="btn ${primary ? 'primary' : ''}">${SEND_NOW.includes(b.decision) ? 'Assign' : 'Send anyway'}</button>`
    : html`<p class="note warn grow">No driver is on duty ${dayLabel(tripDay(b, data)).toLowerCase()}. <a class="link" href="#/schedule">Open the schedule</a> and mark one On.</p>`}
      ${b.orders.length > 1 ? html`<button class="text-btn small batch-choose" type="button" data-act="batchChoose">Leave an order out</button>` : ''}
    </div>
    <p class="form-error" role="alert"></p>
  </form>`;
};
actions.batchChoose = (el) => {
  const on = el.closest('form').classList.toggle('choosing');
  el.textContent = on ? 'Keep them all' : 'Leave an order out';
  if (!on) el.closest('form').querySelectorAll('input[name=o]').forEach((b) => { b.checked = true; });
};

const runLine = (r) => {
  const done = r.orders.filter((o) => o.status === 'delivered').length;
  const usedPct = r.capacity_gallons ? Math.min(100, (r.units / r.capacity_gallons) * 100) : 0;
  const state = r.status === 'planned' ? 'Being loaded' : r.status === 'closed' ? 'Back at the station' : r.remaining ? `${done} of ${r.orders.length} stops done` : 'Stops done, counting gallons';
  return html`<a class="run-line" href="#/run/${r.id}">
    <span class="cluster" style="flex-wrap:nowrap">${avatar(r.driver_name)}<span style="min-width:0"><b class="identity">${r.driver_name}</b><span class="sub-line">${state}</span></span></span>
    <span class="run-load"><span class="small muted num">${r.units} of ${r.capacity_gallons} gallons</span><span class="meter" role="img" aria-label="${r.units} of ${r.capacity_gallons} gallons"><i style="width:${usedPct}%"></i></span></span>
  </a>`;
};

export const dispatchPage = {
  title: () => 'To send out',
  async load() {
    const [board, counts] = await Promise.all([api('/dispatch'), api('/counts')]);
    return { board, counts };
  },
  view({ board, counts }) {
    const { batches, runs, rules } = board;
    const now = batches.filter((b) => SEND_NOW.includes(b.decision));
    const later = batches.filter((b) => !SEND_NOW.includes(b.decision));
    const finding = now.length ? `${plural(now.length, 'group')} of orders should leave now.` : later.length ? 'Nothing has to leave yet.' : 'Nothing is waiting for a driver.';
    const active = runs.filter((r) => r.status !== 'closed');
    return html`
      ${ordersHeader(counts, 'dispatch', finding)}
      <div class="cols cols-32 top">
        <div class="stack-s">
          ${now.map((b, i) => groupCard(b, board, i === 0))}
          ${!batches.length ? emptyBox('Confirmed orders show up here, grouped by area and delivery time.') : ''}
          ${later.length ? disclosure('send-later', `Can wait, ${later.length}`, html`
            <p class="muted small" style="margin-bottom:12px">Orders leave once a group holds ${rules.minGallons} gallons, or ${rules.cutoffMinutes % 60 === 0 ? plural(rules.cutoffMinutes / 60, 'hour') : `${rules.cutoffMinutes} minutes`} before its delivery time ends.</p>
            <div class="stack-s">${later.map((b) => groupCard(b, board, false))}</div>`, !now.length) : ''}
        </div>
        <section class="panel">
          <header><h2>Drivers today</h2></header>
          ${runs.length ? html`<div>${[...active, ...runs.filter((r) => r.status === 'closed')].map(runLine)}</div>` : html`<p class="muted">No trips yet today.</p>`}
        </section>
      </div>`;
  },
};
forms.dispatchBatch = async (v, form, ctx) => {
  const orderIds = [...form.querySelectorAll('input[name=o]:checked')].map((i) => Number(i.value));
  if (!orderIds.length) throw new Error('Tick at least one order.');
  const [kind, id] = v.target.split(':');
  const run = kind === 'd' ? await post('/runs', { driver_id: Number(id), order_ids: orderIds }) : await post(`/runs/${id}/orders`, { order_ids: orderIds });
  toast(`${plural(orderIds.length, 'order')} on ${run.driver_name}'s trip`);
  ctx.refresh();
};
actions.removeStop = async (el, ctx) => { await del(`/runs/${el.dataset.run}/orders/${el.dataset.order}`); toast('Taken off the trip'); ctx.refresh(); };
actions.cancelRun = async (el, ctx) => { await post(`/runs/${el.dataset.id}/cancel`); toast('Trip cancelled. Its orders are waiting again.'); ctx.refresh(); };

/* ---------- One run ---------- */
export const runPage = {
  title: (r) => `${r.driver_name}'s trip`,
  load: (p) => api(`/runs/${p.id}`),
  view(r) {
    const done = r.orders.filter((o) => o.status === 'delivered').length;
    const failed = r.orders.filter((o) => o.status === 'failed').length;
    const canMove = (o) => ['assigned', 'out_for_delivery'].includes(o.status);
    const state = r.status === 'planned' ? 'Being loaded' : r.status === 'out' ? `Left ${dateTime(r.departed_at)}` : r.status === 'closed' ? `Back ${dateTime(r.closed_at)}` : 'Cancelled';
    return html`
      ${titleRow(`${r.driver_name}'s trip`, `${state}. ${done} of ${r.orders.length} stops delivered${failed ? `, ${failed} failed` : ''}. ${r.units} of ${r.capacity_gallons} gallons on a ${r.vehicle.toLowerCase()}.`, html`
        ${r.status === 'planned' ? html`<button class="btn primary" data-act="departRun" data-id="${r.id}">Mark as started</button><button class="btn ghost danger" data-act="cancelRun" data-id="${r.id}">Cancel trip</button>` : ''}
        <a class="btn" href="${telUrl(r.driver_phone)}">${icon.phone} Call driver</a>
      `, { href: '#/dispatch', label: 'To send out' })}
      <div class="cols cols-2 top">
        <section class="panel"><header><h2>Stops, in driving order</h2></header>
          ${r.orders.length ? r.orders.map((o, i) => html`<div class="stop-line">
            <span class="stop-num ${o.status === 'delivered' ? 'done' : o.status === 'failed' ? 'bad' : ''}">${o.stop_seq}</span>
            <div style="min-width:0">
              <div class="cluster"><a class="plain identity" href="#/order/${o.id}">${o.customer.name}</a>${statusPill(o.status)}</div>
              <span class="sub-line">${addressLine(o.address)}</span>
              <span class="sub-line">${o.address.landmark}</span>
              <div style="margin-top:4px">${lines(o, { size: 18 })}</div>
              ${o.status === 'out_for_delivery' ? html`<a class="card-link small" style="margin-top:4px" href="#/stop/${o.id}">Record for the driver</a>` : ''}
            </div>
            ${canMove(o) && r.status !== 'closed' ? html`<span class="cluster" style="gap:0;flex-wrap:nowrap">
              <button class="icon-btn" aria-label="Move up" data-act="moveStop" data-run="${r.id}" data-order="${o.id}" data-dir="-1" ${i === 0 ? 'disabled' : ''}>${icon.up}</button>
              <button class="icon-btn" aria-label="Move down" data-act="moveStop" data-run="${r.id}" data-order="${o.id}" data-dir="1" ${i === r.orders.length - 1 ? 'disabled' : ''}>${icon.down}</button>
              ${r.status === 'planned' ? html`<button class="icon-btn" aria-label="Take ${o.customer.name} off this trip" title="Take off this trip" data-act="removeStop" data-run="${r.id}" data-order="${o.id}">${icon.x}</button>` : ''}
            </span>` : html`<span></span>`}
          </div>`) : emptyBox('This trip has no stops left.')}
        </section>
        <div class="stack">
          ${r.status === 'out' && !r.remaining ? html`<div class="stack-s"><h2 style="font-size:16px;font-weight:600">Count what came back</h2>${countForm(r)}</div>` : ''}
          <section class="panel"><header><h2>Route</h2></header><div id="run-map" class="map"></div></section>
          ${r.loads.length ? html`<section class="panel"><header><h2>Gallons on this run</h2></header>
            <div class="table-wrap"><table><thead><tr><th>Type</th><th class="n">Loaded</th><th class="n">Delivered</th><th class="n">Empties back</th>${r.status === 'closed' ? html`<th class="n">Counted back</th>` : ''}</tr></thead>
            <tbody>${r.loads.map((l) => {
              const use = r.need.find((n) => n.item_id === l.item_id);
              const off = r.status === 'closed' && (l.counted_full !== l.expected_full || l.counted_empty !== l.expected_empty);
              return html`<tr class="${off ? 'warn-row' : ''}"><td>${l.short_name}</td><td class="n num">${l.loaded}</td><td class="n num">${use?.delivered ?? 0}</td><td class="n num">${use?.empties ?? 0}</td>${r.status === 'closed' ? html`<td class="n num">${l.counted_full} full, ${l.counted_empty} empty</td>` : ''}</tr>`;
            })}</tbody></table></div>
          </section>` : ''}
        </div>
      </div>`;
  },
  after(root, r, ctx) { routeMap(root.querySelector('#run-map'), ctx.me.station, r.orders); },
};
actions.departRun = async (el, ctx) => { await post(`/runs/${el.dataset.id}/depart`, {}); toast('Trip started'); ctx.refresh(); };
actions.moveStop = async (el, ctx) => {
  const ids = ctx.data.orders.map((o) => o.id);
  const from = ids.indexOf(Number(el.dataset.order));
  const to = from + Number(el.dataset.dir);
  [ids[from], ids[to]] = [ids[to], ids[from]];
  await post(`/runs/${el.dataset.run}/sequence`, { order_ids: ids });
  ctx.refresh();
};

/* ---------- Customers ---------- */
let bookFilter = 'all';
let bookView = 'list';
export const customersPage = {
  title: () => 'Customers',
  load: () => api('/customers'),
  view(customers, ctx) {
    const needing = customers.filter((c) => c.addresses.some((a) => a.status !== 'verified'));
    const shown = bookFilter === 'needs' ? needing : customers;
    const checks = needing.reduce((n, c) => n + c.addresses.filter((a) => a.status !== 'verified').length, 0);
    return html`
      ${titleRow('Customers', html`<span class="finding">${checks ? `${plural(checks, 'address', 'addresses')} still to check.` : 'Every address has been checked.'}</span>`, html`<button class="btn primary" data-act="addCustomer">${icon.plus} New customer</button>`)}
      <div class="filters">
        ${bookView === 'list' ? html`<div class="search">${icon.search}<input class="input" type="search" placeholder="Name, phone, street or landmark" aria-label="Search customers" data-input="bookSearch"></div>` : ''}
        ${bookView === 'list' && needing.length ? html`<div class="seg" role="radiogroup" aria-label="Show">
          <label><input type="radio" name="book" value="all" data-change="bookFilter" ${bookFilter === 'all' ? 'checked' : ''}><span>Everyone</span></label>
          <label><input type="radio" name="book" value="needs" data-change="bookFilter" ${bookFilter === 'needs' ? 'checked' : ''}><span>To check, ${needing.length}</span></label>
        </div>` : ''}
          <div class="seg" role="radiogroup" aria-label="View">
          <label><input type="radio" name="bookview" value="list" data-change="bookView" ${bookView === 'list' ? 'checked' : ''}><span>List</span></label>
          <label><input type="radio" name="bookview" value="map" data-change="bookView" ${bookView === 'map' ? 'checked' : ''}><span>Map</span></label>
        </div>
      </div>
      ${bookView === 'map' ? html`<section class="panel">
        <header><h2>Barangay ${areaName()}</h2>
          <span class="strip-legend"><span><i class="dot" style="background:#123f4c"></i>Station</span><span><i class="dot" style="background:var(--accent)"></i>Verified</span><span><i class="dot" style="background:var(--slim)"></i>To check</span><span><i class="dot" style="background:var(--negative)"></i>Reported wrong</span><span><i class="dot todo"></i>Street only, no exact pin</span></span>
        </header>
        <div id="book-map" class="map book-map"></div>
      </section>` : html`<section id="book">
        ${shown.length ? shown.map((c) => html`<div class="orow book-row" data-book="${`${c.name} ${c.phone} ${c.addresses.map((a) => `${a.house_street} ${a.zone} ${a.landmark}`).join(' ')}`.toLowerCase()}">
          <div>
            <span class="identity">${c.name}</span>
            <a class="sub-line" href="${telUrl(c.phone)}">${c.phone}</a>
            <button class="text-btn small book-add" data-act="addAddressTo" data-id="${c.id}">Add address</button>
            ${c.has_login && !c.login_active ? html`<span class="pill neg">Login off</span>` : ''}
            ${ctx.isManager && c.has_login ? html`<button class="text-btn small book-add" data-act="customerLogin" data-id="${c.id}">Login</button>` : ''}
          </div>
          <div class="stack-s">${c.addresses.map((a) => html`<div class="between" style="align-items:flex-start">
            <div class="grow addr-lines">
              <div class="cluster"><b>${a.house_street}</b>${a.status !== 'verified' ? addressPill(a) : ''}</div>
              <p class="muted">${a.landmark}</p>
            </div>
            <span class="cluster" style="flex:none">
              ${a.status !== 'verified' ? html`<button class="btn small" data-act="verifyFromBook" data-id="${a.id}" data-customer="${c.id}">Check</button>` : ''}
              <button class="btn small ghost" data-act="editFromBook" data-id="${a.id}" data-customer="${c.id}">Edit</button>
            </span>
          </div>`)}</div>
        </div>`) : emptyBox('Every address has been checked.')}
      </section>`}`;
  },
};
customersPage.after = (root, customers) => addressesMap(root.querySelector('#book-map'), customers);
changes.bookView = (el, ctx) => { bookView = el.value; ctx.rerender(); };
// the manager's controls over a customer's own sign-in: a forgotten password, or an account to switch off
actions.customerLogin = (el, ctx) => {
  const c = ctx.data.find((x) => x.id === Number(el.dataset.id));
  openDialog(html`<form class="dlg" data-form="customerPassword">
    <input type="hidden" name="id" value="${c.id}">
    <div class="dlg-head"><h2>Login for ${c.name}</h2><button class="icon-btn" type="button" data-act="closeDialog" aria-label="Close">${icon.x}</button></div>
    <p class="muted">Signs in as <b>${c.username}</b>.${c.login_active ? '' : ' This login is switched off.'}</p>
    <div class="field"><label for="cl-p">New password</label><input class="input" id="cl-p" name="password" type="password" required minlength="8" autocomplete="new-password" aria-describedby="cl-h"><span class="hint" id="cl-h">At least 8 characters. Check it is really them first, for example by calling the number on file. They choose their own password when they next sign in.</span></div>
    <p class="form-error" role="alert"></p>
    <div class="dlg-foot">
      <button class="btn ${c.login_active ? 'ghost danger' : ''}" type="button" style="margin-right:auto" data-act="toggleCustomerLogin" data-id="${c.id}" data-active="${c.login_active ? '1' : ''}">${c.login_active ? 'Switch login off' : 'Switch login on'}</button>
      <span class="spacer"></span>
      <button class="btn" type="button" data-act="closeDialog">Cancel</button><button class="btn primary">Reset password</button>
    </div>
  </form>`);
};
forms.customerPassword = async (v) => { await patch(`/customers/${v.id}/login`, { password: v.password }); closeDialog(); toast('Password reset'); };
actions.toggleCustomerLogin = async (el, ctx) => {
  const on = !el.dataset.active;
  await patch(`/customers/${el.dataset.id}/login`, { active: on });
  closeDialog();
  toast(on ? 'Login switched on' : 'Login switched off. Phone orders still work.');
  ctx.refresh();
};
const findAddress = (ctx, el) => {
  const c = ctx.data.find((x) => x.id === Number(el.dataset.customer));
  return { customer: c, address: c.addresses.find((a) => a.id === Number(el.dataset.id)) };
};
inputs.bookSearch = (el) => {
  const t = el.value.trim().toLowerCase();
  document.querySelectorAll('#book [data-book]').forEach((row) => { row.hidden = t && !row.dataset.book.includes(t); });
};
changes.bookFilter = (el, ctx) => { bookFilter = el.value; ctx.rerender(); };
actions.verifyFromBook = (el, ctx) => { const { customer, address } = findAddress(ctx, el); openVerifyDialog(ctx, address, { customerName: customer.name }); };
actions.editFromBook = (el, ctx) => openAddressDialog(ctx, findAddress(ctx, el).address);
actions.addAddressTo = (el, ctx) => openAddressDialog(ctx, null, { customerId: Number(el.dataset.id) });

/* ---------- Problems ---------- */
let issueTab = 'open';
export const issuesPage = {
  title: () => 'Problems',
  async load() { return { tab: issueTab, issues: await api(`/issues?status=${issueTab}${issueTab === 'open' ? '&active=1' : ''}`) }; },
  view({ issues, tab }, ctx) {
    const repeat = issues.find((i) => i.repeat_count >= 3 && i.address_id);
    return html`
      ${titleRow('Problems', tab === 'open' ? html`<span class="finding">${issues.length ? `${plural(issues.length, 'problem')} still open.` : 'No open problems.'}</span>${repeat ? ` ${repeat.house_street} has now had this ${repeat.repeat_count} times.` : ''}` : `The last ${issues.length} problems solved.`, '', ctx.isManager ? { href: '#/', label: 'Today' } : null)}
      <div class="tabs" role="tablist">
        <a href="#/issues" role="tab" aria-selected="${String(tab === 'open')}" data-act="issueTab" data-tab="open">Open</a>
        <a href="#/issues" role="tab" aria-selected="${String(tab === 'resolved')}" data-act="issueTab" data-tab="resolved">Resolved</a>
      </div>
      <section class="panel">
        ${issues.length ? html`<div class="olist">${issues.map((i) => html`<div class="orow" style="grid-template-columns:minmax(0,1.3fr) minmax(0,1.5fr) auto;align-items:start">
          <div>
            <span class="identity">${ISSUE_WORDS[i.type]}</span>
            <span class="sub-line">${dateTime(i.created_at)}${i.driver_name ? ` · ${i.driver_name}` : ''}</span>
            ${i.order_code ? html`<a class="sub-line link mono" href="#/order/${i.order_id}">${i.order_code}</a>` : i.run_id ? html`<a class="sub-line link" href="#/run/${i.run_id}">View trip</a>` : ''}
          </div>
          <div>
            ${i.house_street ? html`<span>${i.house_street}${i.customer_name ? html`<span class="muted"> · ${i.customer_name}</span>` : ''}</span>` : ''}
            ${i.notes ? html`<span class="sub-line">${i.notes}</span>` : ''}
            ${i.repeat_count >= 2 && i.address_id ? html`<span class="sub-line flag">Time ${i.repeat_count} at this address</span>` : ''}
            ${i.resolution ? html`<span class="sub-line">Done: ${i.resolution}</span>` : ''}
          </div>
          ${tab === 'open' ? html`<span class="cluster">
            ${i.address_status && i.address_status !== 'verified' ? html`<button class="btn small" data-act="fixIssueAddress" data-id="${i.address_id}" data-name="${i.customer_name ?? ''}">Check address</button>` : ''}
            <button class="btn small" data-act="resolveIssue" data-id="${i.id}">Resolve</button>
          </span>` : html`<span></span>`}
        </div>`)}</div>` : emptyBox(tab === 'open' ? 'Nothing is waiting. Problems from drivers and customers show up here.' : 'Nothing resolved yet.')}
      </section>`;
  },
};
actions.issueTab = (el, ctx) => { issueTab = el.dataset.tab; ctx.refresh(); };
actions.fixIssueAddress = async (el, ctx) => openVerifyDialog(ctx, await api(`/addresses/${el.dataset.id}`), { customerName: el.dataset.name });
actions.resolveIssue = (el) => openDialog(html`<form class="dlg" data-form="resolveIssue">
  <input type="hidden" name="id" value="${el.dataset.id}">
  <div class="dlg-head"><h2>Resolve this problem</h2><button class="icon-btn" type="button" data-act="closeDialog" aria-label="Close">${icon.x}</button></div>
  <div class="field"><label for="res">What was done?</label><textarea class="input" id="res" name="resolution" required maxlength="300" rows="3"></textarea></div>
  <p class="form-error" role="alert"></p>
  <div class="dlg-foot"><button class="btn" type="button" data-act="closeDialog">Cancel</button><button class="btn primary">Mark resolved</button></div>
</form>`);
forms.resolveIssue = async (v, form, ctx) => { await post(`/issues/${v.id}/resolve`, { resolution: v.resolution }); closeDialog(); toast('Resolved'); ctx.refresh(); };

/* ---------- Driver schedule ---------- */
let weekStart = null;
export const schedulePage = {
  title: () => 'Driver schedule',
  load: () => api(`/schedule${weekStart ? `?start=${weekStart}` : ''}`),
  view(data, ctx) {
    const { days, drivers } = data;
    const editable = ctx.isStaff;
    const onToday = drivers.filter((d) => d.shifts.includes(data.today)).length;
    return html`
      ${titleRow(ctx.isManager ? 'Settings' : editable ? 'Driver schedule' : 'My schedule', days.includes(data.today) && editable ? html`<span class="finding">${plural(onToday, 'driver')} on duty today.</span>` : `Week of ${shortDate(days[0])}`, html`
        <button class="btn" data-act="weekShift" data-to="${addDays(days[0], -7)}" aria-label="Previous week">${icon.back}</button>
        <span class="muted num">${shortDate(days[0])} to ${shortDate(days[6])}</span>
        <button class="btn" data-act="weekShift" data-to="${addDays(days[0], 7)}" aria-label="Next week" style="transform:scaleX(-1)">${icon.back}</button>
      `)}
      ${ctx.isManager ? settingsTabs('schedule') : ''}
      <section class="panel"><div class="table-wrap"><table class="sched">
        <thead><tr><th>${editable ? 'Driver' : ''}</th>${days.map((d) => html`<th class="${d === data.today ? 'today' : ''}">${new Intl.DateTimeFormat('en-PH', { weekday: 'short', timeZone: 'UTC' }).format(new Date(`${d}T00:00:00Z`))}<br><span class="num">${Number(d.slice(8))}</span></th>`)}</tr></thead>
        <tbody>${drivers.map((dr) => html`<tr>
          <td><span class="identity">${dr.full_name}</span><span class="sub-line">${dr.vehicle}, holds ${dr.capacity_gallons}</span></td>
          ${days.map((d) => {
            const on = dr.shifts.includes(d);
            const stops = dr.stops[d];
            return html`<td><button class="shift ${on ? 'on' : ''}" ${editable ? '' : 'disabled'} data-act="toggleShift" data-driver="${dr.id}" data-date="${d}" data-on="${on ? '1' : ''}" aria-pressed="${String(on)}" aria-label="${dr.full_name}, ${d}, ${on ? 'on duty' : 'off'}">${on ? 'On' : 'Off'}${stops ? html`<small>${plural(stops, 'stop')}</small>` : ''}</button></td>`;
          })}
        </tr>`)}</tbody>
      </table></div></section>
      ${editable ? html`<section class="panel">
        <header><h2>Every week</h2></header>
        <p class="muted">Set the days each driver works once. It repeats every week, so there is nothing to renew. To change a single date, tap it in the table above.</p>
        <div class="week-rows">${drivers.map((dr) => html`<div class="week-row">
          <span class="identity">${dr.full_name}<span class="sub-line">${dr.weekdays.length ? dr.weekdays.map((n) => WEEKDAYS[n][1]).join(', ') : 'No fixed days'}</span></span>
          <div class="wk" role="group" aria-label="${dr.full_name}, days worked every week">${WEEKDAYS.map(([short, full], n) => html`<button class="wk-day ${dr.weekdays.includes(n) ? 'on' : ''}" type="button" data-act="toggleWeekday" data-driver="${dr.id}" data-day="${n}" aria-pressed="${String(dr.weekdays.includes(n))}" aria-label="${full}">${short}</button>`)}</div>
        </div>`)}</div>
      </section>` : ''}`;
  },
};
const WEEKDAYS = [['Mo', 'Monday'], ['Tu', 'Tuesday'], ['We', 'Wednesday'], ['Th', 'Thursday'], ['Fr', 'Friday'], ['Sa', 'Saturday'], ['Su', 'Sunday']];
actions.toggleWeekday = async (el, ctx) => {
  const dr = ctx.data.drivers.find((d) => d.id === Number(el.dataset.driver));
  const day = Number(el.dataset.day);
  const days = dr.weekdays.includes(day) ? dr.weekdays.filter((d) => d !== day) : [...dr.weekdays, day];
  await post('/schedule/weekdays', { driver_id: dr.id, days });
  ctx.refresh();
};
actions.weekShift = (el, ctx) => { weekStart = el.dataset.to; ctx.refresh(); };
actions.toggleShift = async (el, ctx) => { await post('/schedule', { driver_id: Number(el.dataset.driver), date: el.dataset.date, on: !el.dataset.on }); ctx.refresh(); };
