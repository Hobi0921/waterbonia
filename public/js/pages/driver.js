// Driver screens, built for a phone held in one hand: load up, next stop, the door, the count at the end.
// At each moment the screen holds what that moment needs, and the main button stays within thumb reach.
import { html, api, post, actions, forms, changes, inputs, peso, plural, dateTime, WINDOW_SHORT, toast, openDialog, closeDialog, locate } from '../core.js';
import { icon, gallon, LONG_NAME, addressPill, titleRow, emptyBox, routeMap, guideMap, insideArea, areaName, telUrl, directionsUrl, lines, addressLine, disclosure } from '../ui.js';

const doorLines = (items, big = 44) => html`<div class="door-lines">${items.map((l) => html`<div class="door-line ${l.code === 'ROUND' ? 'round' : l.code === 'SLIM' ? 'slim' : ''}">${gallon(l.code, big)}<b>${l.qty}</b><span>${LONG_NAME[l.code] ?? l.short_name}</span></div>`)}</div>`;

/* ---------- My stops ---------- */
let reordering = false;

export const myRunPage = {
  title: () => 'My stops',
  async load() {
    const runs = await api('/my-runs');
    // with nothing to show, say whether that is because the driver is off duty today
    if (!runs.length) {
      const week = await api('/schedule').catch(() => null);
      runs.offDuty = !!week && !week.drivers[0]?.shifts.includes(week.today);
    }
    return runs;
  },
  view(runs) {
    const out = runs.find((r) => r.status === 'out');
    const planned = runs.filter((r) => r.status === 'planned');
    const closed = runs.filter((r) => r.status === 'closed');
    if (out) return out.remaining ? onTheRoad(out) : countBack(out);
    if (planned.length) return loading(planned[0], planned.length - 1);
    if (runs.offDuty && !closed.length) return html`${titleRow('My stops', 'You are off duty today.')}${emptyBox('The station has not scheduled you today, so no stops will come. If this is wrong, call the station.')}`;
    return html`${titleRow('My stops', closed.length ? `${plural(closed.length, 'trip')} finished today.` : 'No stops yet.')}
      ${closed.length ? html`<div class="stack-s">${closed.map(finishedRun)}</div>` : emptyBox('The station will send your stops here. This screen updates by itself.')}`;
  },
  after(root, runs, ctx) {
    const out = runs.find((r) => r.status === 'out');
    const current = out?.orders.find((o) => o.status === 'out_for_delivery');
    if (current) {
      guide = guideMap(root.querySelector('#guide-map'), out.orders, current, { onUpdate: (g) => showGuide(root, current, g) });
      return;
    }
    const run = out ?? runs.find((r) => r.status === 'planned');
    if (run) routeMap(root.querySelector('#run-map'), ctx.me.station, run.orders);
  },
};

const loading = (run, others) => html`
  ${titleRow('Load these up',`${plural(run.orders.length, 'stop')}${others ? `, then ${plural(others, 'more trip')}` : ''}`)}
  <form class="stack" data-form="startRun">
    <input type="hidden" name="id" value="${run.id}">
    <section class="panel">
      ${doorLines(run.need.map((n) => ({ ...n })))}
      <label class="check big-check" style="margin-top:16px"><input type="checkbox" name="checked" required><span>I checked everything against this list</span></label>
    </section>
    ${disclosure('spares', 'Bring spares', html`<div class="stack-s">
      ${run.need.filter((n) => n.refillable).map((n) => html`<div class="between"><label for="sp-${n.item_id}">Extra ${n.short_name} gallons</label><input class="input" style="width:88px;text-align:center" id="sp-${n.item_id}" name="spare_${n.item_id}" type="number" inputmode="numeric" min="0" max="20" value="0"></div>`)}
    </div>`)}
    <section class="panel"><header><h2>Your stops</h2></header>
      ${run.orders.map((o) => html`<div class="stop-line"><span class="stop-num">${o.stop_seq}</span><div><b style="font-weight:500">${addressLine(o.address)}</b><span class="sub-line">${o.customer.name}</span><div style="margin-top:4px">${lines(o, { size: 18 })}</div></div><span></span></div>`)}
      <div id="run-map" class="map" style="margin-top:12px"></div>
    </section>
    <p class="form-error" role="alert"></p>
    <div class="action-bar"><button class="btn primary big grow">Start the trip</button></div>
  </form>`;
forms.startRun = async (v, form, ctx) => {
  const spares = Object.entries(v).filter(([k, n]) => k.startsWith('spare_') && Number(n) > 0).map(([k, n]) => ({ item_id: Number(k.slice(6)), qty: Number(n) }));
  await post(`/runs/${v.id}/depart`, { spares });
  toast('Trip started. Customers can see you are on the way.');
  ctx.refresh();
};

/* The queue: the stop being delivered now, the one after it, then the rest. */
let guide = null;
const farText = (m) => (m < 1000 ? `${Math.max(10, Math.round(m / 10) * 10)} m` : `${(m / 1000).toFixed(1)} km`);
const minutesText = (m) => `about ${Math.max(1, Math.round(m / 250))} min`; // a loaded tricycle on barangay streets, around 15 km/h
const viaText = (streets) => {
  if (!streets.length) return '';
  const shown = streets.slice(0, 3);
  return ` Take ${shown.join(', then ')}${streets.length > 3 ? ', and on from there' : ''}.`;
};
function showGuide(root, stop, g) {
  const info = root.querySelector('#guide-info');
  const ask = root.querySelector('#guide-ask');
  if (!info) return;
  let text;
  if (!g.hasPin) text = 'This address is not on the map yet. Use the landmark, or call the customer.';
  else if (!g.way) text = 'No street route found to this pin. Use the landmark, or open Google Maps.';
  else if (g.located && g.way.metres < 40) text = `You are here. Look for: ${stop.address.landmark}.`;
  else if (g.located) text = `${farText(g.way.metres)} to go, ${minutesText(g.way.metres)}.${viaText(g.way.streets)}`;
  else if (g.origin === 'stop') text = `From your last stop: ${farText(g.way.metres)}, ${minutesText(g.way.metres)}.${viaText(g.way.streets)}`;
  else text = `From the station: ${farText(g.way.metres)}, ${minutesText(g.way.metres)}.${viaText(g.way.streets)}`;
  if (g.hasPin && !g.exact) text += ' The pin marks the street, not the exact gate.';
  const fallback = g.origin === 'stop' ? 'your last stop' : 'the station';
  if (g.outside) text += ` Your phone places you away from the barangay, so the way is shown from ${fallback}.`;
  if (g.problem === 'insecure') text += ' Live location only works on the secure (https) link.';
  if (g.problem === 'denied') text += ' Location is blocked for this site. Allow it in the browser settings, then tap Use my location.';
  if (g.problem === 'unavailable') text += ' Still looking for your location.';
  info.textContent = text;
  if (ask) ask.hidden = g.problem !== 'denied' && g.problem !== 'unavailable';
  const centre = root.querySelector('#guide-centre');
  if (centre) centre.hidden = !g.located;
}
actions.followMe = (el, ctx) => ctx.rerender(); // asks the phone again
actions.recentreGuide = () => guide?.recentre();

const queueStop = (o) => html`<div class="stop-line"><span class="stop-num">${o.stop_seq}</span>
  <div><b style="font-weight:500">${addressLine(o.address)}</b><span class="sub-line">${o.address.landmark}</span><div style="margin-top:4px">${lines(o, { size: 18 })}</div></div>
  ${reordering ? html`<button class="btn" data-act="goNext" data-run="${o.run_id}" data-order="${o.id}" aria-label="Go to ${addressLine(o.address)} first">Go here first</button>` : html`<span></span>`}</div>`;

const onTheRoad = (run) => {
  const open = run.orders.filter((o) => o.status === 'out_for_delivery');
  const [now, next, ...later] = open;
  const finished = run.orders.filter((o) => o.status !== 'out_for_delivery');
  const position = finished.length + 1;
  return html`
    ${titleRow(`Stop ${position} of ${run.orders.length}`, `${open.length === 1 ? 'Last stop' : `${plural(open.length - 1, 'more stop')} after this`} · ${WINDOW_SHORT[now.time_window]}`)}
    <div class="stack">
      <section class="next-stop">
        <div class="between" style="align-items:flex-start"><h2>${now.address.house_street}</h2>${now.address.status === 'verified' ? '' : addressPill(now.address)}</div>
        <p style="font-size:16px;line-height:22px"><span class="muted">Look for: </span>${now.address.landmark}</p>
        <div class="guide">
          <div id="guide-map" class="map guide-map"></div>
          <p id="guide-info" class="guide-info" aria-live="polite">Working out the way.</p>
          <div class="cluster">
            <button class="btn small" id="guide-ask" data-act="followMe" hidden>${icon.nav} Use my location</button>
            <button class="btn small" id="guide-centre" data-act="recentreGuide" hidden>Show me and the stop</button>
          </div>
        </div>
        ${doorLines(now.items)}
        ${now.notes ? html`<p class="note">Customer's note: ${now.notes}</p>` : ''}
        <div class="action-row">
          <a class="btn" href="${telUrl(now.address.contact_phone)}">${icon.phone} Call ${now.address.contact_name.split(' ')[0]}</a>
          <a class="btn" href="${directionsUrl(now.address)}" target="_blank" rel="noopener">${icon.nav} Google Maps</a>
        </div>
        <a class="btn primary big full" href="#/stop/${now.id}">I am at the door</a>
      </section>
      ${next ? html`<section class="panel">
        <header><h2>Next stops</h2><button class="text-btn small" data-act="toggleReorder">${reordering ? 'Done' : 'Change the order'}</button></header>
        ${[next, ...later].map(queueStop)}
      </section>` : ''}
      ${finished.length ? html`<section class="panel"><header><h2>Done</h2></header>
        ${finished.map((o) => html`<div class="stop-line"><span class="stop-num ${o.status === 'delivered' ? 'done' : 'bad'}">${o.stop_seq}</span><div><span>${addressLine(o.address)}</span><span class="sub-line">${o.status === 'delivered' ? `Delivered ${dateTime(o.delivered_at)}` : 'Not delivered. The station will follow up.'}</span></div><span></span></div>`)}
      </section>` : ''}
    </div>`;
};
actions.toggleReorder = (el, ctx) => { reordering = !reordering; ctx.rerender(); };
actions.goNext = async (el, ctx) => {
  const run = ctx.data.find((r) => r.id === Number(el.dataset.run));
  const target = Number(el.dataset.order);
  const closed = run.orders.filter((o) => o.status !== 'out_for_delivery').map((o) => o.id);
  const open = run.orders.filter((o) => o.status === 'out_for_delivery').map((o) => o.id).filter((id) => id !== target);
  await post(`/runs/${run.id}/sequence`, { order_ids: [...closed, target, ...open] });
  reordering = false;
  toast('Stops reordered');
  ctx.refresh();
};

const countBack = (run) => html`
  ${titleRow('Count what came back', 'All stops are done. Count the gallons before you unload.')}
  ${countForm(run)}`;

export const countForm = (run) => html`
  <form class="stack" data-form="closeRun">
    <input type="hidden" name="id" value="${run.id}">
    <section class="panel">
      <div class="count-table">
        <div class="count-row small muted"><span></span><span style="text-align:center">Full</span><span style="text-align:center">Empty</span></div>
        ${run.loads.map((l) => {
          const use = run.need.find((n) => n.item_id === l.item_id);
          return html`<div class="count-row">
            <div class="cluster" style="flex-wrap:nowrap">${gallon(l.code, 36)}<span><b style="font-weight:500">${l.short_name}</b><span class="sub-line">Loaded ${l.loaded}, delivered ${use?.delivered ?? 0}</span></span></div>
            <input class="input" name="full_${l.item_id}" type="number" inputmode="numeric" min="0" required aria-label="${l.short_name} full gallons left">
            ${l.refillable ? html`<input class="input" name="empty_${l.item_id}" type="number" inputmode="numeric" min="0" required aria-label="${l.short_name} empties brought back">` : html`<span class="muted" style="text-align:center">—</span>`}
          </div>`;
        })}
      </div>
    </section>
    <p class="form-error" role="alert"></p>
    <div class="action-bar"><button class="btn primary big grow">Finish the trip</button></div>
  </form>`;
forms.closeRun = async (v, form, ctx) => {
  const ids = [...new Set(Object.keys(v).filter((k) => k.startsWith('full_')).map((k) => k.slice(5)))];
  const res = await post(`/runs/${v.id}/close`, { counts: ids.map((id) => ({ item_id: Number(id), full: Number(v[`full_${id}`]), empty: Number(v[`empty_${id}`] ?? 0) })) });
  if (res.variances.length) toast(`Saved. The count did not match: ${res.variances.join('; ')}. The manager will check it.`, 'bad');
  else toast('Count matches. Trip finished.');
  ctx.refresh();
};

const finishedRun = (r) => {
  const delivered = r.orders.filter((o) => o.status === 'delivered').length;
  const failed = r.orders.filter((o) => o.status === 'failed').length;
  return html`<section class="panel between"><div><b style="font-weight:500">Finished ${dateTime(r.closed_at)}</b><span class="sub-line">${plural(delivered, 'delivery', 'deliveries')}${failed ? `, ${failed} not delivered` : ''}</span></div><span class="pill pos">Done</span></section>`;
};

/* ---------- At the door: the driver has arrived, so this holds what to hand over and how it was paid, and nothing about getting here ---------- */
let pinNow = null;
let stopOrder = null;

const totalFor = (order, form) => order.items.reduce((sum, l) => {
  const delivered = Math.max(0, Math.min(l.qty, Number(form.elements[`delivered_${l.item_id}`]?.value) || 0));
  return sum + delivered * l.unit_price_cents + Math.min(l.new_containers, delivered) * l.container_price_cents;
}, 0);

export const stopPage = {
  title: (o) => `Stop ${o.stop_seq ?? ''}`,
  live: false,
  async load(p) {
    pinNow = null;
    stopOrder = await api(`/orders/${p.id}`);
    return stopOrder;
  },
  view(o, ctx) {
    const back = ctx.me.user.role === 'driver' ? { href: '#/', label: 'My stops' } : { href: `#/run/${o.run_id}`, label: 'Trip' };
    if (o.status !== 'out_for_delivery') {
      return html`${titleRow(addressLine(o.address), `This stop is already ${o.status === 'delivered' ? 'delivered' : o.status}.`, '', back)}`;
    }
    return html`
      ${titleRow(o.address.house_street, `Look for: ${o.address.landmark}`, '', back)}
      <form class="stack" data-form="deliver">
        <div class="between door-who">
          <span>${o.address.contact_name}</span>
          <a class="btn" href="${telUrl(o.address.contact_phone)}">${icon.phone} Call</a>
        </div>
        ${o.notes ? html`<p class="note">Customer's note: ${o.notes}</p>` : ''}
        <section class="panel">
          <header><h2>Hand over</h2></header>
          ${o.items.map((l) => html`<div class="deliver-row">
            <div class="door-line ${l.code === 'ROUND' ? 'round' : l.code === 'SLIM' ? 'slim' : ''}">${gallon(l.code, 44)}<span><b>${l.qty}</b> ${LONG_NAME[l.code]}${l.new_containers ? html`<span class="sub-line">${l.new_containers} sold as new</span>` : ''}</span></div>
            <div class="field"><label class="small" for="dl-${l.item_id}">Delivered</label><input class="input" id="dl-${l.item_id}" name="delivered_${l.item_id}" type="number" inputmode="numeric" min="0" max="${l.qty}" value="${l.qty}" required data-input="deliverCalc"></div>
            ${l.refillable ? html`<div class="field"><label class="small" for="em-${l.item_id}">Empties back</label><input class="input" id="em-${l.item_id}" name="empties_${l.item_id}" type="number" inputmode="numeric" min="0" max="200" value="${l.qty - l.new_containers}" required></div>` : html`<span></span>`}
          </div>`)}
          <label class="check big-check"><input type="checkbox" name="types_ok" required><span>These match what the customer ordered</span></label>
        </section>
        <section class="panel">
          <header><h2>Payment</h2><span class="door-total num" id="deliver-total">${peso(o.total_cents)}</span></header>
          <div class="seg block" role="radiogroup" aria-label="Payment">
            <label><input type="radio" name="pay" value="cash" checked data-change="payKind"><span>Cash</span></label>
            <label><input type="radio" name="pay" value="gcash" data-change="payKind"><span>GCash</span></label>
            <label><input type="radio" name="pay" value="unpaid" data-change="payKind"><span>Not paid</span></label>
          </div>
          <div class="field" id="gcash-ref" hidden style="margin-top:12px"><label for="ref">GCash reference number</label><input class="input" id="ref" name="reference" maxlength="40" inputmode="numeric"></div>
        </section>
        ${disclosure(`door-help-${o.id}`, 'Help the next driver', html`<div class="stack-s">
          <div class="field"><label for="lm">Add a better landmark</label><input class="input" id="lm" name="landmark_note" maxlength="240" placeholder="Gate was repainted blue"></div>
          <div class="between"><span class="muted" id="pin-note">${o.address.lat == null ? 'This address has no exact pin yet.' : 'Saves where you are standing now.'}</span><button class="btn" type="button" data-act="pinAtDoor">${icon.pin} Pin this gate</button></div>
        </div>`, o.address.lat == null)}
        <p class="form-error" role="alert"></p>
        <div class="action-bar">
          <button class="btn big danger-quiet" type="button" data-act="cannotDeliver" data-id="${o.id}">Could not deliver</button>
          <button class="btn primary big grow">Delivered</button>
        </div>
      </form>`;
  },
};

inputs.deliverCalc = (el) => {
  const box = document.getElementById('deliver-total');
  if (box && stopOrder) box.textContent = peso(totalFor(stopOrder, el.form));
};
changes.payKind = (el) => { document.getElementById('gcash-ref').hidden = el.value !== 'gcash'; };
actions.pinAtDoor = async () => {
  const here = await locate();
  if (!insideArea(here.lat, here.lng)) throw new Error(`Your location is outside Barangay ${areaName()}, so the pin was not saved.`);
  pinNow = here;
  document.getElementById('pin-note').textContent = 'Pinned. It saves when you finish this stop.';
  toast('Gate pinned');
};
forms.deliver = async (v, form, ctx) => {
  const o = stopOrder;
  const body = {
    lines: o.items.map((l) => ({ item_id: l.item_id, delivered_qty: Number(v[`delivered_${l.item_id}`]), empties_collected: Number(v[`empties_${l.item_id}`] ?? 0) })),
    payment: { method: v.pay, reference: v.reference || null },
    // an address only counts as confirmed when the driver did something about it, never by scrolling past
    confirm_address: !!pinNow,
    landmark_note: v.landmark_note || null,
    ...(pinNow ? { lat: pinNow.lat, lng: pinNow.lng } : {}),
  };
  const done = await post(`/orders/${o.id}/deliver`, body);
  toast(`Delivered${done.payment ? `. Receipt ${done.payment.receipt_no}.` : '. Marked as not paid.'}`);
  ctx.go(ctx.me.user.role === 'driver' ? '' : `run/${o.run_id}`);
};

actions.cannotDeliver = (el) => openDialog(html`<form class="dlg" data-form="failStop">
  <input type="hidden" name="id" value="${el.dataset.id}">
  <div class="dlg-head"><h2>Why not?</h2><button class="icon-btn" type="button" data-act="closeDialog" aria-label="Close">${icon.x}</button></div>
  <div class="field"><label for="fr">Reason</label><select class="input" id="fr" name="reason">
    <option value="cannot_find">Could not find the address</option>
    <option value="wrong_address">Address or landmark is wrong</option>
    <option value="customer_unavailable">Nobody there, phone not answered</option>
    <option value="customer_refused">Customer refused it</option>
    <option value="vehicle_problem">Vehicle problem</option>
    <option value="other">Something else</option>
  </select></div>
  <div class="field"><label for="fn">What happened</label><textarea class="input" id="fn" name="notes" rows="3" maxlength="400" placeholder="No green gate on this street"></textarea></div>
  <p class="form-error" role="alert"></p>
  <div class="dlg-foot"><button class="btn" type="button" data-act="closeDialog">Go back</button><button class="btn danger">Save as not delivered</button></div>
</form>`);
forms.failStop = async (v, form, ctx) => {
  await post(`/orders/${v.id}/fail`, { reason: v.reason, notes: v.notes });
  closeDialog();
  toast('Saved. The station has been told.');
  ctx.go(ctx.me.user.role === 'driver' ? '' : `run/${stopOrder.run_id}`);
};
