// Customer screens: ordering, tracking, addresses, receipts. The order form is shared with the station's phone orders.
import { html, api, post, actions, forms, changes, inputs, peso, today, addDays, dayLabel, nowMinutes, longDate, dateTime, plural, WINDOW_WORDS, WINDOW_SHORT, toast, openDialog, closeDialog } from '../core.js';
import {
  icon, gallon, lines, lineChip, LONG_NAME, addressBlock, addressPill, addressHow, titleRow, emptyBox, customerStatusPill, customerStatusWord,
  openAddressDialog, orderTotals, whenLabel, telUrl, ISSUE_WORDS, addressLine, disclosure,
} from '../ui.js';

/* ---------- the shared order form ---------- */
const WINDOW_END = { morning: 12 * 60, afternoon: 17 * 60 };
const newKey = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

export function newDraft() {
  const m = nowMinutes();
  return {
    lines: {}, address_id: null, notes: '', idem: newKey(),
    date: m >= WINDOW_END.afternoon ? addDays(today(), 1) : today(),
    window: m >= WINDOW_END.morning ? (m >= WINDOW_END.afternoon ? 'morning' : 'afternoon') : 'morning',
  };
}

const DESCRIPTIONS = {
  ROUND: '20 liters. The wide bottle with a narrow neck.',
  SLIM: '20 liters. The flat-sided jug with its own faucet.',
};

const windowPassed = (date, win) => date === today() && nowMinutes() >= WINDOW_END[win];

export const draftTotal = (draft, catalog) => catalog.reduce((sum, item) => {
  const l = draft.lines[item.id];
  return l ? sum + l.qty * item.price_cents + (l.fresh ?? 0) * (item.container_price_cents ?? 0) : sum;
}, 0);

const stepper = (key, value, act, id, min, max, label, small = false) => html`<span class="stepper ${small ? 'small' : ''}" role="group" aria-label="${label}">
  <button type="button" data-act="${act}" data-id="${id}" data-delta="-1" data-key="${key}-minus" ${value <= min ? 'disabled' : ''} aria-label="One less">−</button>
  <output aria-live="polite">${value}</output>
  <button type="button" data-act="${act}" data-id="${id}" data-delta="1" data-key="${key}-plus" ${value >= max ? 'disabled' : ''} aria-label="One more">+</button>
</span>`;

const choiceCard = (item, draft) => {
  const l = draft.lines[item.id] ?? { qty: 0, fresh: 0 };
  const cls = { ROUND: 'round', SLIM: 'slim' }[item.code] ?? 'disp';
  return html`<div class="choice ${cls} ${l.qty ? 'on' : ''}">
    ${gallon(item.code, 84)}
    <div>
      <div class="between"><h3>${LONG_NAME[item.code] ?? item.name}</h3><span class="price">${peso(item.price_cents)}</span></div>
      <p>${DESCRIPTIONS[item.code]}</p>
      ${stepper(`qty-${item.id}`, l.qty, 'draftQty', item.id, 0, 50, `${item.name} quantity`)}
      ${item.refillable && l.qty ? html`<div class="subchoice">
        <span><b style="font-weight:500">No empty to swap?</b><span class="sub-line">A new gallon is ${peso(item.price_cents + item.container_price_cents)} with water</span></span>
        ${stepper(`fresh-${item.id}`, l.fresh ?? 0, 'draftFresh', item.id, 0, l.qty, 'New gallons', true)}
      </div>` : ''}
    </div>
  </div>`;
};

// Everything else on the price list: one line each, so it stays out of the way of the gallons.
const miniChoice = (item, draft) => {
  const l = draft.lines[item.id] ?? { qty: 0 };
  return html`<div class="mini-choice ${l.qty ? 'on' : ''}">
    ${gallon(item.code, 28)}
    <span class="grow">${LONG_NAME[item.code] ?? item.name}<span class="sub-line num">${peso(item.price_cents)}</span></span>
    ${stepper(`qty-${item.id}`, l.qty, 'draftQty', item.id, 0, 50, `${item.name} quantity`, true)}
  </div>`;
};

const whenFields = (draft, prefix) => {
  const dates = Array.from({ length: 7 }, (_, i) => addDays(today(), i));
  const usableDates = dates.filter((d) => !(windowPassed(d, 'morning') && windowPassed(d, 'afternoon')));
  return html`<div class="form-grid">
    <div class="field"><label for="${prefix}-date">Day</label>
      <select class="input" id="${prefix}-date" data-change="draftDate">${usableDates.map((d) => html`<option value="${d}" ${d === draft.date ? 'selected' : ''}>${dayLabel(d)}${d === today() || d === addDays(today(), 1) ? `, ${longDate(d).split(',')[1].trim()}` : ''}</option>`)}</select>
    </div>
    <div class="field"><span class="label">Time</span>
      <div class="seg block" role="radiogroup" aria-label="Delivery time">
        ${['morning', 'afternoon'].map((w) => html`<label><input type="radio" name="${prefix}-window" value="${w}" data-change="draftWindow" ${draft.window === w ? 'checked' : ''} ${windowPassed(draft.date, w) ? 'disabled' : ''}><span>${WINDOW_SHORT[w]}${windowPassed(draft.date, w) ? html`<small>Passed today</small>` : ''}</span></label>`)}
      </div>
      ${windowPassed(draft.date, 'morning') ? html`<p class="time-note" role="status">The morning has passed. <button class="text-btn" type="button" data-act="pickTomorrowMorning">Choose tomorrow morning</button></p>` : ''}
    </div>
  </div>`;
};

export const orderFields = (draft, catalog, addresses, { addAct = 'addAddressForDraft', customerName = null } = {}) => {
  const gallons = catalog.filter((i) => i.refillable);
  const refills = catalog.filter((i) => i.category === 'refill');
  const extras = catalog.filter((i) => !i.refillable && i.category !== 'refill');
  const opened = (list) => list.some((i) => draft.lines[i.id]?.qty);
  const picked = addresses.find((a) => a.id === draft.address_id);
  return html`<section class="panel">
      <header><h2>Which gallon?</h2></header>
      <div class="choices">${gallons.map((item) => choiceCard(item, draft))}</div>
      <div class="order-more">
        ${refills.length ? disclosure('order-refills', 'Smaller refills: 10, 8, 7 or 6 liters', html`<div class="mini-list">${refills.map((item) => miniChoice(item, draft))}</div>`, opened(refills)) : ''}
        ${extras.length ? disclosure('order-extras', 'Caps, faucet or an empty gallon', html`<div class="mini-list">${extras.map((item) => miniChoice(item, draft))}</div>`, opened(extras)) : ''}
      </div>
    </section>
    <section class="panel">
      <header><h2>Deliver to</h2><button class="text-btn" type="button" data-act="${addAct}">Add an address</button></header>
      ${addresses.length ? html`<div class="stack-s">${addresses.map((a) => html`<label class="addr-option">
        <input type="radio" name="address" value="${a.id}" data-change="draftAddress" ${draft.address_id === a.id ? 'checked' : ''}>
        <div class="grow addr-lines"><div class="cluster"><b>${a.house_street}</b>${a.status === 'verified' ? '' : addressPill(a)}</div><p>${a.landmark}</p></div>
      </label>`)}</div>` : emptyBox(customerName ? `${customerName} has no saved address yet.` : 'Add where we should deliver, with a landmark the driver can look for.')}
      ${picked && picked.status !== 'verified' ? html`<p class="note warn" style="margin-top:12px">The station will call to check this address before the order goes out.</p>` : ''}
    </section>
    <section class="panel">
      <header><h2>When</h2></header>
      ${whenFields(draft, 'd')}
    </section>
    ${disclosure('order-note', 'Add a note for the driver', html`<div class="field"><label for="d-notes">Note</label><textarea class="input" id="d-notes" rows="2" maxlength="300" data-input="draftNotes" placeholder="Ring the bell twice">${draft.notes}</textarea></div>`, !!draft.notes)}`;
};

const missingStep = (draft, catalog, addresses) => {
  const chosen = catalog.filter((i) => draft.lines[i.id]?.qty);
  const addr = addresses.find((a) => a.id === draft.address_id);
  if (!chosen.length) return 'Choose a gallon type to continue.';
  if (!addr) return 'Choose a delivery address to continue.';
  return windowPassed(draft.date, draft.window) ? 'Choose a later delivery time.' : null;
};

export const orderSummary = (draft, catalog, addresses, { submitAct, submitWord, payNote = true }) => {
  const chosen = catalog.filter((i) => draft.lines[i.id]?.qty);
  const addr = addresses.find((a) => a.id === draft.address_id);
  const total = draftTotal(draft, catalog);
  const missing = missingStep(draft, catalog, addresses);
  return html`<aside class="panel tone sticky order-aside">
    <header><h2>Your order</h2></header>
    ${chosen.length ? html`<div>${chosen.map((item) => {
      const l = draft.lines[item.id];
      return html`<div class="summary-row"><span>${lineChip({ code: item.code, short_name: item.short_name, qty: l.qty })}</span><span class="num">${peso(l.qty * item.price_cents)}</span></div>
      ${l.fresh ? html`<div class="summary-row muted"><span>${l.fresh} new gallon${l.fresh === 1 ? '' : 's'}</span><span class="num">${peso(l.fresh * item.container_price_cents)}</span></div>` : ''}`;
    })}</div>` : html`<p class="muted">Nothing chosen yet.</p>`}
    <div class="summary-row muted"><span>Delivery</span><span>Free</span></div>
    <div class="summary-row summary-total"><span>Total</span><span class="num">${peso(total)}</span></div>
    ${addr ? html`<p class="muted" style="margin-top:12px">${addressLine(addr)}<br>${dayLabel(draft.date)}, ${WINDOW_SHORT[draft.window]}</p>` : ''}
    ${missing ? html`<p class="muted" style="margin-top:12px">${missing}</p>` : ''}
    <button class="btn primary big full" style="margin-top:16px" data-act="${submitAct}" ${missing ? 'disabled' : ''}>${submitWord}</button>
    ${payNote ? html`<p class="muted small" style="margin-top:8px">Pay the driver in cash or GCash when it arrives.</p>` : ''}
  </aside>`;
};

// On a phone the summary shrinks to this bar, so the total and the button are always under the thumb.
export const orderBar = (draft, catalog, addresses, { submitAct, submitWord }) => {
  const total = draftTotal(draft, catalog);
  const missing = missingStep(draft, catalog, addresses);
  return html`<div class="action-bar order-bar">
    <div class="grow"><b class="num order-bar-total">${peso(total)}</b>${missing ? html`<span class="sub-line">${missing}</span>` : html`<span class="sub-line">Free delivery. Pay when it arrives.</span>`}</div>
    <button class="btn primary big" data-act="${submitAct}" ${missing ? 'disabled' : ''}>${submitWord}</button>
  </div>`;
};

// The order most people want: the same as last time. Only the day and time can change.
export const repeatable = (orders, catalog, addresses) => {
  const last = orders.find((o) => o.status === 'delivered');
  if (!last || !addresses.some((a) => a.id === last.address.id)) return null;
  const items = last.items.filter((i) => catalog.some((c) => c.id === i.item_id));
  if (!items.length) return null;
  const total = items.reduce((sum, i) => sum + i.qty * catalog.find((c) => c.id === i.item_id).price_cents, 0);
  return { order: last, items, total, address: addresses.find((a) => a.id === last.address.id) };
};

export const repeatCard = (r, draft, { act, heading = 'Same as last time?', word = 'Order this' }) => html`<section class="repeat-card">
  <h2>${heading}</h2>
  ${r.items.map((i) => html`<div class="door-line ${i.code === 'ROUND' ? 'round' : i.code === 'SLIM' ? 'slim' : ''}">${gallon(i.code, 44)}<b>${i.qty}</b><span>${LONG_NAME[i.code] ?? i.short_name}</span></div>`)}
  <p class="muted">To ${r.address.house_street}. Free delivery.</p>
  ${r.address.status === 'verified' ? '' : html`<p class="note warn">The station will call to check this address first.</p>`}
  ${whenFields(draft, 'r')}
  <button class="btn primary big full" data-act="${act}" ${windowPassed(draft.date, draft.window) ? 'disabled' : ''}>${word} · ${peso(r.total)}</button>
</section>`;

export const repeatBody = (r, draft, customerId) => ({
  customer_id: customerId ?? undefined,
  address_id: r.address.id,
  delivery_date: draft.date,
  time_window: draft.window,
  idem_key: draft.idem,
  items: r.items.map((i) => ({ item_id: i.item_id, qty: i.qty, new_containers: 0 })),
});

export const placeOrderBody = (draft, customerId) => ({
  customer_id: customerId ?? undefined,
  address_id: draft.address_id,
  delivery_date: draft.date,
  time_window: draft.window,
  notes: draft.notes || null,
  idem_key: draft.idem,
  items: Object.entries(draft.lines).filter(([, l]) => l.qty > 0).map(([id, l]) => ({ item_id: Number(id), qty: l.qty, new_containers: l.fresh ?? 0 })),
});

/* the draft in use, by whichever screen is showing the form */
let draft = null;
export const useDraft = (d) => { draft = d; };
export const currentDraft = () => draft;

actions.draftQty = (el, ctx) => {
  const id = el.dataset.id;
  const l = draft.lines[id] ?? { qty: 0, fresh: 0 };
  l.qty = Math.max(0, Math.min(50, l.qty + Number(el.dataset.delta)));
  l.fresh = Math.min(l.fresh ?? 0, l.qty);
  draft.lines[id] = l;
  ctx.rerender();
};
actions.draftFresh = (el, ctx) => {
  const l = draft.lines[el.dataset.id];
  l.fresh = Math.max(0, Math.min(l.qty, (l.fresh ?? 0) + Number(el.dataset.delta)));
  ctx.rerender();
};
changes.draftAddress = (el, ctx) => { draft.address_id = Number(el.value); ctx.rerender(); };
changes.draftDate = (el, ctx) => {
  draft.date = el.value;
  if (windowPassed(draft.date, draft.window)) draft.window = 'afternoon';
  ctx.rerender();
};
changes.draftWindow = (el, ctx) => { draft.window = el.value; ctx.rerender(); };
actions.pickTomorrowMorning = (el, ctx) => { draft.date = addDays(today(), 1); draft.window = 'morning'; ctx.rerender(); };
inputs.draftNotes = (el) => { draft.notes = el.value; };

/* ---------- Order water ---------- */
export const orderWaterPage = {
  title: () => 'Order water',
  async load() {
    const [catalog, addresses, orders] = await Promise.all([api('/catalog'), api('/addresses'), api('/orders?limit=30')]);
    if (!draft) draft = newDraft();
    const usable = addresses.filter((a) => a.status !== 'needs_review');
    if (!addresses.some((a) => a.id === draft.address_id)) draft.address_id = (usable[0] ?? addresses[0])?.id ?? null;
    return { catalog, addresses, orders };
  },
  view({ catalog, addresses, orders }) {
    const active = orders.filter((o) => ['pending', 'confirmed', 'assigned', 'out_for_delivery'].includes(o.status));
    const repeat = repeatable(orders, catalog, addresses);
    const started = catalog.some((i) => draft.lines[i.id]?.qty);
    const form = html`<div class="cols cols-order">
        <div class="stack">${orderFields(draft, catalog, addresses)}</div>
        ${orderSummary(draft, catalog, addresses, { submitAct: 'placeOrder', submitWord: 'Place order' })}
      </div>
      ${orderBar(draft, catalog, addresses, { submitAct: 'placeOrder', submitWord: 'Place order' })}`;
    // what is already on its way sits under the main action, so ordering is the first thing seen
    const onItsWay = active.length ? html`<section class="stack-s"><h2 class="small-h">On its way</h2>${active.map((o) => html`<a class="row-link between" href="#/orders/${o.id}">
        <span><b style="font-weight:600">${customerStatusWord(o.status)}</b><span class="sub-line">${lines(o, { size: 18 })}</span></span>
        <span class="card-link">Track</span>
      </a>`)}</section>` : '';
    return html`
      ${titleRow('Order water')}
      ${repeat ? html`<div class="stack">
        ${repeatCard(repeat, draft, { act: 'orderRepeat' })}
        ${onItsWay}
        ${disclosure('order-different', 'Order something different', form, started)}
      </div>` : html`<div class="stack">${form}${onItsWay}</div>`}`;
  },
};

actions.orderRepeat = async (el, ctx) => {
  const r = repeatable(ctx.data.orders, ctx.data.catalog, ctx.data.addresses);
  const order = await post('/orders', repeatBody(r, draft));
  draft = null;
  toast(`Order ${order.code} placed`);
  ctx.go(`orders/${order.id}`);
};
actions.addAddressForDraft = (el, ctx) => openAddressDialog(ctx, null, { onSaved: (a) => { draft.address_id = a.id; } });
actions.placeOrder = async (el, ctx) => {
  const order = await post('/orders', placeOrderBody(draft));
  draft = null;
  toast(`Order ${order.code} placed`);
  ctx.go(`orders/${order.id}`);
};

/* ---------- My orders: what is on its way first, and only the recent past ---------- */
const ACTIVE = ['pending', 'confirmed', 'assigned', 'out_for_delivery'];
const orderRow = (o) => html`<a class="orow" href="#/orders/${o.id}" style="grid-template-columns:minmax(0,1fr) auto">
  <span>
    <b class="identity">${whenLabel(o)}</b>
    <span class="sub-line" style="margin-top:4px">${lines(o, { size: 18 })}</span>
  </span>
  <span style="display:grid;justify-items:end;gap:4px">${customerStatusPill(o.status)}<span class="num">${peso(o.total_cents)}</span></span>
</a>`;

let showOlder = false;
export const myOrdersPage = {
  title: () => 'My orders',
  load: () => api('/orders?limit=100'),
  view(orders) {
    const active = orders.filter((o) => ACTIVE.includes(o.status));
    const past = orders.filter((o) => !ACTIVE.includes(o.status));
    const shown = showOlder ? past : past.slice(0, 5);
    return html`
      ${titleRow('My orders', '', html`<a class="btn primary" href="#/">Order water</a>`)}
      ${orders.length ? html`<div class="stack">
        ${active.length ? html`<section class="panel"><header><h2>On its way</h2></header><div class="olist">${active.map(orderRow)}</div></section>` : ''}
        ${past.length ? html`<section class="panel"><header><h2>Past orders</h2></header><div class="olist">${shown.map(orderRow)}</div>
          ${past.length > shown.length ? html`<button class="btn full" style="margin-top:12px" data-act="showOlderOrders">Show older orders</button>` : ''}
        </section>` : ''}
      </div>` : emptyBox('No orders yet. Your first gallon is one tap away.')}`;
  },
};
actions.showOlderOrders = (el, ctx) => { showOlder = true; ctx.rerender(); };

/* ---------- Tracking one order ---------- */
const STEPS = [
  { key: 'pending', label: 'Order received' },
  { key: 'confirmed', label: 'Confirmed' },
  { key: 'out_for_delivery', label: 'On the way' },
  { key: 'delivered', label: 'Delivered' },
];
const stepIndex = { pending: 0, confirmed: 1, assigned: 1, out_for_delivery: 2, delivered: 3 };

const tracker = (order) => {
  const at = stepIndex[order.status] ?? -1;
  const when = (key) => [...order.events].reverse().find((e) => e.status === key)?.created_at;
  return html`<div class="tracker">${STEPS.map((s, i) => html`<div class="track-step ${i < at || order.status === 'delivered' ? 'done' : ''} ${i === at ? 'now' : ''}">
    <b>${s.label}</b><span>${when(s.key) ? dateTime(when(s.key)) : ''}</span>
  </div>`)}</div>`;
};

const headline = (o) => {
  if (o.status === 'pending') return o.address.status === 'verified' ? 'The station is checking your order.' : 'The station will call to check your address, then confirm.';
  if (o.status === 'confirmed') return 'Confirmed. It goes out with the next delivery to your area.';
  if (o.status === 'assigned') return `${o.driver?.name ?? 'Your driver'} is getting your water ready.`;
  if (o.status === 'out_for_delivery') {
    return o.stops_before ? `${o.driver?.name} is on the way, with ${plural(o.stops_before, 'stop')} before yours.` : `${o.driver?.name} is on the way. You are next.`;
  }
  if (o.status === 'delivered') return o.was_late ? `Delivered ${dateTime(o.delivered_at)}, later than promised.` : `Delivered ${dateTime(o.delivered_at)}.`;
  if (o.status === 'failed') return 'The driver could not deliver this order. Please call the station.';
  return 'This order was cancelled.';
};

export const trackPage = {
  title: (o) => o.code,
  load: (p) => api(`/orders/${p.id}`),
  view(o, ctx) {
    const canCancel = ['pending', 'confirmed'].includes(o.status);
    const failed = o.status === 'failed';
    return html`
      ${titleRow(`Order ${o.code}`, headline(o), html`
        ${o.driver && o.status === 'out_for_delivery' ? html`<a class="btn" href="${telUrl(o.driver.phone)}">${icon.phone} Call driver</a>` : ''}
        <a class="btn ${failed ? 'primary' : ''}" href="${telUrl(ctx.me.station.phone)}">${icon.phone} Call the station</a>
        ${o.status === 'delivered' && o.payment ? html`<a class="btn" href="#/receipt/${o.id}">${icon.receipt} Receipt</a>` : ''}
      `, { href: '#/orders', label: 'My orders' })}
      <div class="stack">
        ${['failed', 'cancelled'].includes(o.status) ? '' : html`<section class="panel">${tracker(o)}</section>`}
        <div class="cols cols-2 top">
          <section class="panel">
            <header><h2>${o.status === 'delivered' ? 'What came' : 'What is coming'}</h2><span class="meta">${whenLabel(o)}</span></header>
            <div class="door-lines">${o.items.map((l) => html`<div class="door-line ${l.code === 'ROUND' ? 'round' : l.code === 'SLIM' ? 'slim' : ''}">${gallon(l.code, 40)}<b>${l.delivered_qty ?? l.qty}</b><span>${LONG_NAME[l.code]}${l.delivered_qty != null && l.delivered_qty !== l.qty ? html` <span class="flag">of ${l.qty} ordered</span>` : ''}</span></div>`)}</div>
            <div class="summary-row summary-total" style="margin-top:12px"><span>${o.payment ? 'Paid' : o.status === 'delivered' ? 'To pay' : 'Total'}</span><span class="num">${peso(o.total_cents)}</span></div>
            ${o.notes ? html`<p class="note" style="margin-top:12px">Your note: ${o.notes}</p>` : ''}
          </section>
          <section class="panel">
            <header><h2>Where it is going</h2>${o.address.status === 'verified' ? '' : addressPill(o.address)}</header>
            <div class="addr-lines"><b>${o.address.house_street}</b><p class="landmark">${o.address.landmark}</p></div>
          </section>
        </div>
        ${o.issues.length ? html`<section class="panel"><header><h2>Problems reported</h2></header>${o.issues.map((i) => html`<p>${ISSUE_WORDS[i.type]} <span class="muted">· ${i.status === 'resolved' ? `Resolved: ${i.resolution}` : 'The station is looking into this'}</span></p>`)}</section>` : ''}
        ${canCancel || o.status === 'delivered' ? html`<div class="cluster no-print">
          ${canCancel ? html`<button class="btn danger" data-act="customerCancel" data-id="${o.id}">Cancel this order</button>` : ''}
          ${o.status === 'delivered' ? html`<button class="btn" data-act="reportProblem" data-id="${o.id}">Report a problem</button>` : ''}
        </div>` : ''}
      </div>`;
  },
};

actions.customerCancel = (el) => openDialog(html`<form class="dlg" data-form="customerCancel">
  <input type="hidden" name="id" value="${el.dataset.id}">
  <h2 style="font-size:18px;font-weight:600">Cancel this order?</h2>
  <p class="muted">The station will not deliver it. You can place a new order any time.</p>
  <p class="form-error" role="alert"></p>
  <div class="dlg-foot"><button class="btn" type="button" data-act="closeDialog">Keep my order</button><button class="btn danger">Cancel the order</button></div>
</form>`);
forms.customerCancel = async (v, form, ctx) => { await post(`/orders/${v.id}/cancel`, {}); closeDialog(); toast('Order cancelled'); ctx.refresh(); };

actions.reportProblem = (el) => openDialog(html`<form class="dlg" data-form="reportProblem">
  <input type="hidden" name="id" value="${el.dataset.id}">
  <div class="dlg-head"><h2>Report a problem</h2><button class="icon-btn" type="button" data-act="closeDialog" aria-label="Close">${icon.x}</button></div>
  <div class="field"><label for="p-type">What went wrong?</label>
    <select class="input" id="p-type" name="type"><option value="wrong_gallon_type">Wrong gallon type</option><option value="short_delivery">Fewer gallons than I ordered</option><option value="damaged_container">Damaged or leaking container</option><option value="other">Something else</option></select></div>
  <div class="field"><label for="p-notes">Details</label><textarea class="input" id="p-notes" name="notes" maxlength="400" rows="3"></textarea></div>
  <p class="form-error" role="alert"></p>
  <div class="dlg-foot"><button class="btn" type="button" data-act="closeDialog">Cancel</button><button class="btn primary">Send to the station</button></div>
</form>`);
forms.reportProblem = async (v, form, ctx) => {
  await post(`/orders/${v.id}/issues`, { type: v.type, notes: v.notes });
  closeDialog();
  toast('Sent. The station will follow up.');
  ctx.refresh();
};

/* ---------- Addresses ---------- */
export const addressesPage = {
  title: () => 'Addresses',
  load: () => api('/addresses'),
  view(addresses) {
    return html`
      ${titleRow('Delivery addresses', 'Good landmarks get your water to you faster.', html`<button class="btn primary" data-act="addAddress">${icon.plus} Add address</button>`)}
      ${addresses.length ? html`<div class="cols cols-2 top">${addresses.map((a) => html`<section class="panel">
        <header><h2>${a.label}</h2>${addressPill(a)}</header>
        ${addressBlock(a, { pill: false })}
        <p class="muted small" style="margin-top:4px">${a.contact_name} · ${a.contact_phone}</p>
        ${a.status === 'needs_review' ? html`<p class="note bad" style="margin-top:12px">A driver could not find this. Add a clearer landmark, or wait for the station's call.</p>` : ''}
        ${a.status === 'unverified' ? html`<p class="note warn" style="margin-top:12px">The station will call to check this before your next delivery.</p>` : ''}
        <p class="muted small" style="margin-top:8px">${addressHow(a)}</p>
        <div class="cluster" style="margin-top:12px"><button class="btn" data-act="editAddress" data-id="${a.id}">Edit</button><button class="btn ghost danger" data-act="removeAddress" data-id="${a.id}">Remove</button></div>
      </section>`)}</div>` : emptyBox('No addresses yet. Add where we should deliver.')}`;
  },
};
actions.addAddress = (el, ctx) => openAddressDialog(ctx, null);
actions.editAddress = (el, ctx) => openAddressDialog(ctx, ctx.data.find((a) => a.id === Number(el.dataset.id)));
actions.removeAddress = async (el, ctx) => { await post(`/addresses/${el.dataset.id}/archive`, {}); toast('Address removed'); ctx.refresh(); };

/* ---------- Receipt, for customers and staff ---------- */
const METHOD = { cash: 'Cash', gcash: 'GCash' };
export const receiptPage = {
  title: (o) => `Receipt ${o.payment?.receipt_no ?? ''}`,
  load: (p) => api(`/orders/${p.id}`),
  view(o, ctx) {
    const back = ctx.me.user.role === 'customer' ? `#/orders/${o.id}` : `#/order/${o.id}`;
    if (!o.payment) return html`${titleRow('Receipt', 'This order has not been paid yet.', '', { href: back, label: `Order ${o.code}` })}`;
    return html`
      <div class="no-print between" style="margin-bottom:16px"><a class="back" style="margin:0" href="${back}">${icon.back} Order ${o.code}</a><button class="btn" data-act="print">${icon.print} Print</button></div>
      <article class="receipt">
        <div><h1>${ctx.me.station.name}</h1><p class="muted">${ctx.me.station.address}</p><p class="muted">${ctx.me.station.phone}${ctx.me.station.phone2 ? ` / ${ctx.me.station.phone2}` : ''}</p></div>
        <div class="rule"></div>
        <div class="between"><span class="muted">Receipt</span><b class="mono">${o.payment.receipt_no}</b></div>
        <div class="between"><span class="muted">Order</span><span class="mono">${o.code}</span></div>
        <div class="between"><span class="muted">Paid</span><span>${dateTime(o.payment.received_at)}</span></div>
        <div class="between"><span class="muted">Customer</span><span>${o.customer.name}</span></div>
        <div><span class="muted">Delivered to</span><p>${addressLine(o.address)}, Barangay ${o.address.barangay}, ${o.address.city}</p></div>
        <div class="rule"></div>
        ${orderTotals(o).map((r) => html`<div class="between"><span>${r.label}</span><span class="num">${peso(r.cents)}</span></div>`)}
        <div class="between"><span>Delivery</span><span>Free</span></div>
        <div class="rule"></div>
        <div class="between summary-total" style="border:0;margin:0;padding:0"><span>Total paid</span><span class="num">${peso(o.payment.amount_cents)}</span></div>
        <div class="between"><span class="muted">Paid by</span><span>${METHOD[o.payment.method]}${o.payment.reference ? ` · Ref ${o.payment.reference}` : ''}</span></div>
        <p class="muted small">Delivery record from Waterbonia. Thank you for your order.</p>
      </article>`;
  },
};

export { WINDOW_WORDS };
