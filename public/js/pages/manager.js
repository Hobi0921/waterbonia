// Manager screens: today, gallons, reports, and settings (prices, team, the station).
import { html, api, post, patch, actions, forms, changes, peso, pesoInt, num, pct, today, dayLabel, shortDate, dateTime, plural, toast, openDialog, closeDialog, longDate } from '../core.js';
import { icon, gallon, titleRow, emptyBox, avatar, ISSUE_WORDS, pickerMap, settingsTabs, disclosure } from '../ui.js';

/* ---------- pieces only this product has ---------- */

// The gallon loop: station to truck to customer and back, with one row for each container type.
const LOOP_COLS = [
  { key: 'full', label: 'Filled at station' },
  { key: 'truck_full', label: 'Out for delivery' },
  { key: 'customer', label: 'With customers' },
  { key: 'truck_empty', label: 'Coming back empty' },
  { key: 'empty', label: 'Empties at station' },
];
const gallonLoop = (inventory) => {
  const containers = inventory.filter((i) => i.refillable);
  return html`<div class="loop">
    <div class="hd">Type</div>
    ${LOOP_COLS.map((c, i) => html`<div class="hd ${i < LOOP_COLS.length - 1 ? 'arrow' : ''}">${c.label}</div>`)}
    ${containers.map((item) => html`
      <div class="name">${gallon(item.code, 28)}${item.short_name}</div>
      ${LOOP_COLS.map((c) => html`<div class="cell ${c.key === 'full' && item.low ? 'low' : ''}" data-label="${c.label}">${num(item.buckets[c.key])}
        ${c.key === 'full' ? html`<small>${item.low ? `Low, ${num(item.reserved)} promised` : `${num(item.available)} free, ${num(item.reserved)} promised`}</small>` : ''}
      </div>`)}`)}
  </div>`;
};

/* ---------- Today: what needs you, then whether the day is on track ---------- */

// Every job on the manager's plate, most urgent first, each with the one thing to do about it.
const todoRows = (d) => {
  const t = d.todo;
  const lows = d.inventory.filter((i) => i.low);
  const rows = [];
  if (t.failed) rows.push({ text: `${plural(t.failed, 'failed delivery', 'failed deliveries')} need${t.failed === 1 ? 's' : ''} a decision`, sub: 'Send again or cancel', go: 'queue', word: 'Decide' });
  if (t.verify) rows.push({ text: `${plural(t.verify, 'address', 'addresses')} to check`, sub: t.verify === 1 ? 'This order cannot go out until someone calls' : 'These orders cannot go out until someone calls', go: 'queue', word: 'Check' });
  if (t.send) rows.push({ text: `${plural(t.send, 'group')} of orders should leave now`, sub: t.send === 1 ? 'Choose a driver' : 'Choose a driver for each', go: 'dispatch', word: 'Send out' });
  if (t.confirm_ids.length) rows.push({ text: `${plural(t.confirm_ids.length, 'order')} ready to confirm`, sub: t.confirm_ids.length === 1 ? 'Its address is already checked' : 'Their addresses are already checked', act: 'confirmAll', ids: t.confirm_ids.join(','), word: t.confirm_ids.length > 1 ? 'Confirm all' : 'Confirm' });
  if (t.problems) rows.push({ text: `${plural(t.problems, 'problem')} to look at`, sub: 'Reported by drivers and customers', go: 'issues', word: 'Review' });
  for (const i of lows) rows.push({ text: `${i.short_name} running low`, sub: `${num(i.buckets.full)} left`, go: 'inventory', word: 'Restock' });
  return rows;
};

// The run strip: every driver on one row, every stop one square. Answers "where are my trucks up to?" at a glance.
const runStrip = (run) => {
  const next = run.orders.find((o) => o.status === 'out_for_delivery');
  const done = run.orders.filter((o) => o.status === 'delivered').length;
  return html`<div class="run-row">
    <a class="run-who" href="#/run/${run.id}">${avatar(run.driver_name)}<span style="min-width:0"><b>${run.driver_name}</b><span class="sub-line">${run.status === 'out' ? (next ? `Next: ${next.address.house_street}` : 'Coming back') : 'Being loaded'}</span></span></a>
    <div class="stops" role="img" aria-label="${done} of ${run.orders.length} stops delivered">
      ${run.orders.map((o) => html`<a class="stop-seg ${o.status === 'delivered' ? 'delivered' : o.status === 'failed' ? 'failed' : ''} ${next && o.id === next.id ? 'next' : ''}" href="#/order/${o.id}" title="${o.stop_seq}. ${o.customer.name}, ${o.address.house_street}">${o.stop_seq}</a>`)}
    </div>
    <span class="right muted num">${done} of ${run.orders.length}</span>
  </div>`;
};

export const overviewPage = {
  title: () => 'Today',
  load: () => api('/overview'),
  view(d) {
    const c = d.counts;
    const onRoad = (c.out_for_delivery ?? 0) + (c.assigned ?? 0);
    const waiting = (c.pending ?? 0) + (c.confirmed ?? 0);
    const rows = todoRows(d);
    const active = d.runs.filter((r) => r.status !== 'closed');
    const back = d.runs.length - active.length;
    const containers = d.inventory.filter((i) => i.refillable);
    return html`
      ${titleRow('Today', longDate(d.today))}
      <div class="cols cols-21 top">
        <div class="stack">
          <section aria-labelledby="todo-h">
            <h2 class="section-h" id="todo-h">${rows.length ? `${plural(rows.length, 'thing')} need${rows.length === 1 ? 's' : ''} you` : 'Nothing needs you right now'}</h2>
            ${rows.length ? html`<div class="todo">${rows.map((r, i) => html`<div class="todo-row">
              <div><b>${r.text}</b><span class="sub-line">${r.sub}</span></div>
              ${r.act ? html`<button class="btn ${i === 0 ? 'primary' : ''}" data-act="${r.act}" data-ids="${r.ids}">${r.word}</button>` : html`<a class="btn ${i === 0 ? 'primary' : ''}" href="#/${r.go}">${r.word}</a>`}
            </div>`)}</div>` : html`<p class="muted">New orders and problems will appear here. Deliveries are moving without you.</p>`}
          </section>
          <section aria-labelledby="trucks-h">
            <h2 class="section-h" id="trucks-h">Drivers</h2>
            ${active.length ? active.map(runStrip) : html`<p class="muted">${back ? 'All drivers are back.' : 'No drivers are out yet.'}</p>`}
            ${active.length && back ? html`<p class="muted small" style="margin-top:8px">${plural(back, 'more trip')} finished today.</p>` : ''}
          </section>
        </div>
        <aside class="stack">
          <section aria-labelledby="day-h">
            <h2 class="section-h" id="day-h">The day so far</h2>
            <dl class="kv">
              <div><dt>Delivered</dt><dd>${num(c.delivered)} <small>of ${num(d.total)}</small></dd></div>
              <div><dt>On the road</dt><dd>${num(onRoad)}</dd></div>
              <div><dt>Waiting</dt><dd>${num(waiting)}</dd></div>
              <div><dt>Collected</dt><dd>${peso(d.collected_cents)}</dd></div>
              ${d.unpaid_cents ? html`<div><dt>Not paid yet</dt><dd>${peso(d.unpaid_cents)}</dd></div>` : ''}
            </dl>
          </section>
          <section aria-labelledby="gal-h">
            <h2 class="section-h" id="gal-h">Gallons ready to sell</h2>
            <dl class="kv">
              ${containers.map((i) => html`<div><dt class="cluster" style="flex-wrap:nowrap">${gallon(i.code, 24)}${i.short_name}</dt><dd class="${i.low ? 'flag' : ''}">${num(i.available)}</dd></div>`)}
            </dl>
            <a class="card-link" style="margin-top:8px" href="#/inventory">All gallons</a>
          </section>
        </aside>
      </div>`;
  },
};

/* ---------- Gallons ---------- */
let ledgerItem = '';
export const inventoryPage = {
  title: () => 'Gallons',
  async load() {
    const [inventory, movements] = await Promise.all([api('/inventory'), api(`/inventory/movements?limit=40${ledgerItem ? `&item_id=${ledgerItem}` : ''}`)]);
    return { inventory, movements };
  },
  view({ inventory, movements }, ctx) {
    const lows = inventory.filter((i) => i.low);
    const others = inventory.filter((i) => !i.refillable);
    const refillable = inventory.filter((i) => i.refillable);
    const emptyTotal = refillable.reduce((n, i) => n + i.buckets.empty, 0);
    return html`
      ${titleRow('Gallons', lows.length ? html`<span class="finding">${lows.map((l) => l.short_name).join(', ')} ${lows.length === 1 ? 'is' : 'are'} running low.</span>` : html`<span class="finding">${num(emptyTotal)} empties at the station ready to fill.</span>`, html`
        <button class="btn primary" data-act="refillDialog">Fill empties</button>
        ${ctx.isManager ? html`<button class="btn" data-act="receiveDialog">Receive stock</button>` : ''}
      `)}
      <div class="stack">
        <section class="panel"><header><h2>Where the gallons are</h2></header>${gallonLoop(inventory)}</section>
        <section class="panel narrow">
          <header><h2>Supplies</h2>${ctx.isManager ? html`<button class="text-btn small" data-act="adjustDialog">Correct a count</button>` : ''}</header>
          <div class="table-wrap"><table><thead><tr><th>Item</th><th class="n">On hand</th><th class="n">Low at</th></tr></thead>
            <tbody>${others.map((i) => html`<tr class="${i.low ? 'warn-row' : ''}"><td>${i.name}</td><td class="n num">${num(i.buckets.full)}</td><td class="n num muted">${num(i.low_at)}</td></tr>`)}</tbody></table></div>
          <p class="muted small" style="margin-top:12px">Filling a gallon takes a cap and a heat-shrink seal off this list automatically.</p>
        </section>
        ${disclosure('stock-history', 'Stock history', html`
          <div style="margin-bottom:12px"><select class="input" style="width:auto;height:32px" aria-label="Filter by item" data-change="ledgerItem"><option value="">All items</option>${inventory.map((i) => html`<option value="${i.id}" ${String(i.id) === ledgerItem ? 'selected' : ''}>${i.short_name}</option>`)}</select></div>
          ${movements.length ? html`<div class="table-wrap"><table class="stacked"><thead><tr><th>When</th><th>Item</th><th>Movement</th><th class="n">Qty</th></tr></thead>
            <tbody>${movements.map((m) => html`<tr>
              <td class="muted nowrap">${dateTime(m.created_at)}</td>
              <td>${m.short_name}</td>
              <td>${MOVE_WORDS[m.reason] ?? m.reason}${m.run_id ? html` <a class="link small" href="#/run/${m.run_id}">trip</a>` : ''}${m.note ? html`<span class="sub">${m.note}</span>` : ''}${m.actor_name ? html`<span class="sub">${m.actor_name}</span>` : ''}</td>
              <td class="n num">${num(m.qty)}</td>
            </tr>`)}</tbody></table></div>` : emptyBox('No stock movements yet.')}`)}
      </div>`;
  },
};
const MOVE_WORDS = {
  received: 'Received', refill: 'Filled at the station', used_on_refill: 'Used on filling', loaded: 'Loaded for delivery', delivered: 'Delivered to a customer',
  empties_collected: 'Empties collected', returned: 'Back from delivery', count_short: 'Short on count', count_over: 'Over on count', adjustment: 'Adjusted', opening_count: 'Opening count',
};
changes.ledgerItem = (el, ctx) => { ledgerItem = el.value; ctx.refresh(); };

const stockForm = (name, title, fields, submit) => html`<form class="dlg" data-form="${name}">
  <div class="dlg-head"><h2>${title}</h2><button class="icon-btn" type="button" data-act="closeDialog" aria-label="Close">${icon.x}</button></div>
  ${fields}
  <p class="form-error" role="alert"></p>
  <div class="dlg-foot"><button class="btn" type="button" data-act="closeDialog">Cancel</button><button class="btn primary">${submit}</button></div>
</form>`;
const itemSelect = (items) => html`<div class="field"><label for="st-item">Item</label><select class="input" id="st-item" name="item_id">${items.map((i) => html`<option value="${i.id}">${i.name}</option>`)}</select></div>`;

actions.refillDialog = (el, ctx) => {
  const items = ctx.data.inventory.filter((i) => i.refillable);
  openDialog(stockForm('refill', 'Fill empties', html`
    <div class="field"><label for="st-item">Container</label><select class="input" id="st-item" name="item_id">${items.map((i) => html`<option value="${i.id}">${i.name}, ${num(i.buckets.empty)} empties here</option>`)}</select></div>
    <div class="field"><label for="st-q">Gallons filled</label><input class="input" id="st-q" name="qty" type="number" min="1" max="1000" required inputmode="numeric" aria-describedby="st-q-h"><span class="hint" id="st-q-h">Takes the same number of caps and heat-shrink seals off stock.</span></div>`, 'Save filled gallons'));
};
forms.refill = async (v, form, ctx) => { await post('/inventory/refill', { item_id: Number(v.item_id), qty: Number(v.qty) }); closeDialog(); toast('Stock updated'); ctx.refresh(); };
actions.receiveDialog = (el, ctx) => openDialog(stockForm('receive', 'Receive stock', html`
  ${itemSelect(ctx.data.inventory)}
  <div class="field"><label for="st-q">Quantity</label><input class="input" id="st-q" name="qty" type="number" min="1" required inputmode="numeric"></div>
  <div class="field"><label for="st-n">Note</label><input class="input" id="st-n" name="note" maxlength="200" placeholder="Supplier, delivery receipt number"></div>`, 'Add to stock'));
forms.receive = async (v, form, ctx) => { await post('/inventory/receive', { item_id: Number(v.item_id), qty: Number(v.qty), note: v.note }); closeDialog(); toast('Stock received'); ctx.refresh(); };
actions.adjustDialog = (el, ctx) => openDialog(stockForm('adjust', 'Adjust stock', html`
  ${itemSelect(ctx.data.inventory)}
  <div class="form-grid">
    <div class="field"><label for="st-b">Which count</label><select class="input" id="st-b" name="bucket"><option value="full">Filled or on hand</option><option value="empty">Empties</option></select></div>
    <div class="field"><label for="st-d">Change</label><input class="input" id="st-d" name="delta" type="number" required aria-describedby="st-d-h"><span class="hint" id="st-d-h">Use a minus for loss: -2.</span></div>
  </div>
  <div class="field"><label for="st-n">Reason</label><input class="input" id="st-n" name="note" required maxlength="200" placeholder="2 gallons cracked during unloading"></div>`, 'Save adjustment'));
forms.adjust = async (v, form, ctx) => { await post('/inventory/adjust', { item_id: Number(v.item_id), bucket: v.bucket, delta: Number(v.delta), note: v.note }); closeDialog(); toast('Stock adjusted'); ctx.refresh(); };

/* ---------- Reports ---------- */
let reportTab = 'deliveries';
let reportDays = 30;
const TAB_NAMES = { deliveries: 'Deliveries', problems: 'Problems', gallons: 'Gallons', sales: 'Sales' };

// A change between periods, coloured by whether it is good news. Rates change in points, counts in numbers.
const delta = (cur, prev, { goodUp = true, kind = 'count', baseline }) => {
  if (cur == null || prev == null) return html`<div class="delta">—</div>`;
  const diff = cur - prev;
  if (Math.abs(diff) < (kind === 'rate' ? 0.0005 : 0.5)) return html`<div class="delta">No change vs ${baseline}</div>`;
  const word = kind === 'rate' ? `${diff > 0 ? '+' : '−'}${Math.abs(diff * 100).toFixed(1)} points` : kind === 'money' ? `${diff > 0 ? '+' : '−'}${pesoInt(Math.abs(diff))}` : `${diff > 0 ? '+' : '−'}${num(Math.abs(diff))}`;
  const good = goodUp ? diff > 0 : diff < 0;
  return html`<div class="delta"><span class="${good ? 'good' : 'bad'} delta">${word}</span> vs ${baseline}</div>`;
};

export const reportsPage = {
  title: () => 'Reports',
  load: () => {
    const to = today();
    const d = new Date(`${to}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() - (reportDays - 1));
    return api(`/reports?from=${d.toISOString().slice(0, 10)}&to=${to}`);
  },
  view(r) {
    const base = 'before';
    const exportHref = (type) => `/api/reports/export?type=${type}&from=${r.from}&to=${r.to}`;
    return html`
      ${titleRow('Reports', `${shortDate(r.from)} to ${shortDate(r.to)}, against the ${r.span} days before that.`, html`
        <div class="seg" role="radiogroup" aria-label="Period">${[7, 30, 90].map((d) => html`<label><input type="radio" name="days" value="${d}" data-change="reportDays" ${reportDays === d ? 'checked' : ''}><span>${d} days</span></label>`)}</div>
        <details class="menu"><summary class="btn">Export</summary><div class="menu-list">
          <a href="${exportHref('orders')}" download>Orders, as CSV</a>
          <a href="${exportHref('issues')}" download>Problems, as CSV</a>
          <a href="${exportHref('inventory')}" download>Stock history, as CSV</a>
        </div></details>
        <button class="btn" data-act="print">${icon.print} Print</button>
      `)}
      <div class="tabs no-print" role="tablist">${Object.entries(TAB_NAMES).map(([k, label]) => html`<a href="#/reports" role="tab" aria-selected="${String(reportTab === k)}" data-act="reportTab" data-tab="${k}">${label}</a>`)}</div>
      ${{ deliveries: deliveriesTab, problems: problemsTab, gallons: gallonsTab, sales: salesTab }[reportTab](r, base)}`;
  },
  after(root, r) {
    if (!window.Charts) return;
    const labels = r.days.map((d) => shortDate(d.date));
    const el = root.querySelector('#chart-main');
    const xAt = (n) => {
      const step = Math.max(1, Math.ceil(n / 6));
      const at = [];
      for (let i = 0; i < n; i += step) at.push(i);
      return at;
    };
    if (el && reportTab === 'deliveries') window.Charts.bars(el, { labels, values: r.days.map((d) => d.delivered), height: 200, xAt: xAt(labels.length), whole: true, tickFormat: (v) => num(v), format: (v) => `${v} delivered` });
    if (el && reportTab === 'sales') window.Charts.line(el, { labels, series: [{ name: 'Collected', values: r.days.map((d) => d.revenue_cents / 100) }], height: 200, xAt: xAt(labels.length), format: (v) => `₱${num(Math.round(v))}` });
    const errs = root.querySelector('#chart-errors');
    if (errs) window.Charts.barList(errs, r.errors_by_type.map((e) => ({ label: ISSUE_WORDS[e.type] ?? e.type, value: e.n })), { format: (v) => num(v) });
  },
};
changes.reportDays = (el, ctx) => { reportDays = Number(el.value); ctx.refresh(); };
actions.reportTab = (el, ctx) => { reportTab = el.dataset.tab; ctx.rerender(); };

const deliveriesTab = (r, base) => {
  const c = r.current; const p = r.previous;
  return html`<div class="stack">
    <div class="kpis" style="margin:0">
      <div class="kpi"><div class="kpi-label">Delivered</div><div class="kpi-value">${num(c.delivered)}</div>${delta(c.delivered, p.delivered, { baseline: base })}</div>
      <div class="kpi"><div class="kpi-label">Delivery success</div><div class="kpi-value">${pct(c.success_rate)}</div>${delta(c.success_rate, p.success_rate, { kind: 'rate', baseline: base })}</div>
      <div class="kpi"><div class="kpi-label">On time</div><div class="kpi-value">${pct(c.on_time_rate)}</div>${delta(c.on_time_rate, p.on_time_rate, { kind: 'rate', baseline: base })}</div>
      <div class="kpi"><div class="kpi-label">Failed deliveries</div><div class="kpi-value">${num(c.failed)}</div>${delta(c.failed, p.failed, { goodUp: false, baseline: base })}</div>
    </div>
    <section class="panel"><header><h2>Deliveries per day</h2></header><div id="chart-main" class="chart"></div></section>
    <section class="panel narrow-form"><header><h2>By driver</h2></header>
      ${r.drivers.length ? html`<div class="table-wrap"><table><thead><tr><th>Driver</th><th class="n">Delivered</th><th class="n">Failed</th><th class="n">Late</th><th class="n">Gallon count errors</th></tr></thead>
      <tbody>${r.drivers.map((d) => html`<tr><td>${d.full_name}</td><td class="n num">${num(d.delivered)}</td><td class="n num ${d.failed >= 3 && d.failed >= 2 * [...r.drivers].map((x) => x.failed).sort((a, b) => a - b)[Math.floor(r.drivers.length / 2)] && r.drivers.length > 1 ? 'flag' : ''}">${num(d.failed)}</td><td class="n num">${num(d.late)}</td><td class="n num">${num(d.variances)}</td></tr>`)}</tbody></table></div>` : emptyBox('No deliveries in this period.')}
    </section>
  </div>`;
};

const problemsTab = (r, base) => {
  const c = r.current; const p = r.previous;
  const top = r.errors_by_type[0];
  const worst = r.repeat_addresses[0];
  return html`<div class="stack">
    ${top ? html`<p class="finding">${ISSUE_WORDS[top.type]} is the most common problem, with ${num(top.n)} cases.${worst ? ` ${worst.house_street} accounts for ${worst.n} failed visits on its own.` : ''}</p>` : ''}
    <div class="kpis" style="margin:0">
      <div class="kpi"><div class="kpi-label">Wrong-address deliveries</div><div class="kpi-value">${num(c.address_errors)}</div>${delta(c.address_errors, p.address_errors, { goodUp: false, baseline: base })}</div>
      <div class="kpi"><div class="kpi-label">Order mismatches</div><div class="kpi-value">${num(c.mismatches)}</div>${delta(c.mismatches, p.mismatches, { goodUp: false, baseline: base })}</div>
      <div class="kpi"><div class="kpi-label">Late deliveries</div><div class="kpi-value">${num(c.late)}</div>${delta(c.late, p.late, { goodUp: false, baseline: base })}</div>
    </div>
    <div class="cols cols-2 top">
      <div class="stack">
        <section class="panel"><header><h2>What goes wrong</h2></header>
          ${r.errors_by_type.length ? html`<div id="chart-errors"></div>` : emptyBox('No problems logged in this period.')}
        </section>
        <section class="panel"><header><h2>Streets with the most problems</h2></header>
          ${r.errors_by_street.length ? html`<div class="table-wrap"><table><thead><tr><th>Street</th><th class="n">Problems</th></tr></thead><tbody>${r.errors_by_street.slice(0, 5).map((b) => html`<tr><td>${b.label}</td><td class="n num">${num(b.n)}</td></tr>`)}</tbody></table></div>` : emptyBox('No problems in this period.')}
        </section>
      </div>
      <section class="panel"><header><h2>Addresses that keep failing</h2></header>
        ${r.repeat_addresses.length ? html`<div class="olist">${r.repeat_addresses.map((a) => html`<div class="orow" style="grid-template-columns:minmax(0,1fr) auto;padding:10px 0">
          <span><span class="identity">${a.house_street}</span><span class="sub-line">${a.customer_name} · ${a.landmark}</span></span>
          <span class="num flag">${a.n} times</span>
        </div>`)}</div>` : emptyBox('No address failed twice in this period.')}
      </section>
    </div>
  </div>`;
};

const FLOW_ROWS = [['refill', 'Filled'], ['delivered', 'Delivered'], ['empties_collected', 'Empties collected'], ['count_short', 'Short on count'], ['count_over', 'Over on count'], ['adjustment', 'Adjusted']];
const gallonsTab = (r) => {
  const containers = r.inventory.filter((i) => i.refillable);
  const flow = (name, reason) => r.flow.find((f) => f.short_name === name && f.reason === reason)?.qty ?? 0;
  return html`<div class="stack">
    <div class="cols cols-2 top">
      <section class="panel"><header><h2>Movement in this period</h2></header>
        <div class="table-wrap"><table><thead><tr><th></th>${containers.map((i) => html`<th class="n">${i.short_name}</th>`)}</tr></thead>
        <tbody>${FLOW_ROWS.map(([key, label]) => html`<tr><td>${label}</td>${containers.map((i) => html`<td class="n num">${num(flow(i.short_name, key))}</td>`)}</tr>`)}</tbody></table></div>
      </section>
      <section class="panel"><header><h2>Empties customers still hold</h2></header>
        ${r.outstanding.length ? html`<div class="olist">${r.outstanding.map((o) => html`<div class="orow" style="grid-template-columns:minmax(0,1fr) auto;padding:8px 0"><span><span class="identity">${o.name}</span><span class="sub-line">${o.phone}</span></span><span class="num">${num(o.owed)} ${o.short_name}</span></div>`)}</div>` : emptyBox('Every customer has swapped all their empties.')}
      </section>
    </div>
    <section class="panel"><header><h2>End-of-trip counts that did not match</h2></header>
      ${r.variances.length ? html`<div class="table-wrap"><table><thead><tr><th>Date</th><th>Driver</th><th>Type</th><th class="n">Full, expected</th><th class="n">Full, counted</th><th class="n">Empty, expected</th><th class="n">Empty, counted</th></tr></thead>
      <tbody>${r.variances.map((v) => html`<tr><td class="nowrap"><a class="link" href="#/run/${v.run_id}">${shortDate(v.run_date)}</a></td><td>${v.driver_name}</td><td>${v.short_name}</td><td class="n num">${v.expected_full}</td><td class="n num">${v.counted_full}</td><td class="n num">${v.expected_empty}</td><td class="n num">${v.counted_empty}</td></tr>`)}</tbody></table></div>` : emptyBox('Every trip counted back correctly.')}
    </section>
  </div>`;
};

const salesTab = (r, base) => {
  const c = r.current; const p = r.previous;
  const unpaidTotal = r.unpaid.reduce((n, u) => n + u.total_cents, 0);
  return html`<div class="stack">
    <div class="kpis" style="margin:0">
      <div class="kpi"><div class="kpi-label">Collected</div><div class="kpi-value">${pesoInt(c.revenue_cents)}</div>${delta(c.revenue_cents, p.revenue_cents, { kind: 'money', baseline: base })}</div>
      <div class="kpi"><div class="kpi-label">Per delivery</div><div class="kpi-value">${c.delivered ? peso(Math.round(c.revenue_cents / c.delivered)) : '—'}</div></div>
      <div class="kpi"><div class="kpi-label">Not paid yet</div><div class="kpi-value">${pesoInt(unpaidTotal)}</div><div class="delta">${plural(r.unpaid.length, 'order')}, all time</div></div>
    </div>
    <div class="cols cols-21 top">
      <section class="panel"><header><h2>Collected per day</h2></header><div id="chart-main" class="chart"></div></section>
      <section class="panel"><header><h2>What sold</h2></header>
        <div class="stack-s">${r.gallons_by_type.filter((g) => g.delivered > 0).map((g) => html`<div class="between"><span class="cluster" style="flex-wrap:nowrap">${gallon(g.code, 28)}${g.short_name}</span><span class="num">${num(g.delivered)}</span></div>`)}</div>
      </section>
    </div>
    <section class="panel"><header><h2>Waiting on payment</h2></header>
      ${r.unpaid.length ? html`<div class="table-wrap"><table><thead><tr><th>Order</th><th>Customer</th><th>Delivered</th><th class="n">Amount</th></tr></thead>
      <tbody>${r.unpaid.slice(0, 12).map((u) => html`<tr><td><a class="link mono" href="#/order/${u.id}">${u.code}</a></td><td>${u.customer_name}<span class="sub">${u.customer_phone}</span></td><td class="nowrap">${dayLabel(u.delivery_date)}</td><td class="n num">${peso(u.total_cents)}</td></tr>`)}</tbody></table></div>` : emptyBox('Every delivered order is paid.')}
    </section>
  </div>`;
};

/* ---------- Team ---------- */
const ROLE_NAME = { dispatcher: 'Dispatcher', driver: 'Driver', manager: 'Manager' };
export const teamPage = {
  title: () => 'Team',
  load: () => api('/team'),
  view(team) {
    return html`
      ${titleRow('Settings', '', html`<button class="btn primary" data-act="addStaff">${icon.plus} Add a team member</button>`)}
      ${settingsTabs('team')}
      <section class="panel"><div class="table-wrap"><table class="stacked">
        <thead><tr><th>Name</th><th>Role</th><th>Vehicle</th><th>Phone</th><th></th></tr></thead>
        <tbody>${team.map((u) => html`<tr>
          <td><span class="cluster" style="flex-wrap:nowrap">${avatar(u.full_name)}<span><span class="identity" style="font-weight:500">${u.full_name}</span><span class="sub">${u.username}${u.active ? '' : ' · deactivated'}</span></span></span></td>
          <td>${ROLE_NAME[u.role]}</td>
          <td>${u.vehicle ? html`${u.vehicle}<span class="sub">Holds ${u.capacity_gallons} gallons</span>` : html`<span class="muted">—</span>`}</td>
          <td class="nowrap">${u.phone || html`<span class="muted">—</span>`}</td>
          <td class="n"><span class="cluster" style="justify-content:flex-end">
            <button class="btn small" data-act="resetPassword" data-id="${u.id}" data-name="${u.full_name}">Reset password</button>
            <button class="btn small ${u.active ? 'ghost danger' : ''}" data-act="toggleStaff" data-id="${u.id}" data-active="${u.active ? '1' : ''}">${u.active ? 'Deactivate' : 'Reactivate'}</button>
          </span></td>
        </tr>`)}</tbody>
      </table></div></section>`;
  },
};
actions.addStaff = () => openDialog(html`<form class="dlg" data-form="addStaff">
  <div class="dlg-head"><h2>Add a team member</h2><button class="icon-btn" type="button" data-act="closeDialog" aria-label="Close">${icon.x}</button></div>
  <div class="form-grid">
    <div class="field"><label for="s-n">Full name</label><input class="input" id="s-n" name="full_name" required maxlength="80"></div>
    <div class="field"><label for="s-r">Role</label><select class="input" id="s-r" name="role"><option value="driver">Driver</option><option value="dispatcher">Dispatcher</option><option value="manager">Manager</option></select></div>
    <div class="field"><label for="s-u">Username</label><input class="input" id="s-u" name="username" required minlength="3" maxlength="40" autocapitalize="none"></div>
    <div class="field"><label for="s-ph">Phone</label><input class="input" id="s-ph" name="phone" type="tel" required maxlength="20"></div>
    <div class="field span"><label for="s-p">Starting password</label><input class="input" id="s-p" name="password" type="password" required minlength="8" autocomplete="new-password" aria-describedby="s-p-h"><span class="hint" id="s-p-h">At least 8 characters. Ask them to change it after signing in.</span></div>
    <div class="field"><label for="s-v">Vehicle (drivers)</label><input class="input" id="s-v" name="vehicle" maxlength="60" placeholder="Tricycle with sidecar"></div>
    <div class="field"><label for="s-c">Gallons it carries (drivers)</label><input class="input" id="s-c" name="capacity_gallons" type="number" min="1" max="500"></div>
  </div>
  <p class="form-error" role="alert"></p>
  <div class="dlg-foot"><button class="btn" type="button" data-act="closeDialog">Cancel</button><button class="btn primary">Create account</button></div>
</form>`);
forms.addStaff = async (v, form, ctx) => { await post('/team', v); closeDialog(); toast('Account created'); ctx.refresh(); };
actions.toggleStaff = async (el, ctx) => { await patch(`/team/${el.dataset.id}`, { active: !el.dataset.active }); ctx.refresh(); };
actions.resetPassword = (el) => openDialog(html`<form class="dlg" data-form="resetPassword">
  <input type="hidden" name="id" value="${el.dataset.id}">
  <div class="dlg-head"><h2>Reset password for ${el.dataset.name}</h2><button class="icon-btn" type="button" data-act="closeDialog" aria-label="Close">${icon.x}</button></div>
  <div class="field"><label for="rp">New password</label><input class="input" id="rp" name="password" type="password" required minlength="8" autocomplete="new-password" aria-describedby="rp-h"><span class="hint" id="rp-h">At least 8 characters. This signs them out everywhere, and they choose their own password when they next sign in.</span></div>
  <p class="form-error" role="alert"></p>
  <div class="dlg-foot"><button class="btn" type="button" data-act="closeDialog">Cancel</button><button class="btn primary">Reset password</button></div>
</form>`);
forms.resetPassword = async (v) => { await patch(`/team/${v.id}`, { password: v.password }); closeDialog(); toast('Password reset'); };

/* ---------- Settings: prices ---------- */
let stationPin = null;
export const settingsPage = {
  title: () => 'Prices',
  live: false,
  load: () => api('/price-list'),
  view(inventory) {
    const orderable = inventory.filter((i) => i.orderable);
    const gallonNew = orderable.find((i) => i.refillable);
    return html`
      ${titleRow('Settings')}
      ${settingsTabs('settings')}
      <form class="panel narrow-form" data-form="savePrices">
        <p class="muted" style="margin-bottom:16px">New prices apply to new orders. Orders already placed keep their price.${gallonNew ? ` A new gallon with refill costs the customer ${peso(gallonNew.price_cents + gallonNew.container_price_cents)}: the refill plus the new container.` : ''}</p>
        <div class="table-wrap"><table>
          <thead><tr><th>Item</th><th class="n">Price (₱)</th><th class="n">New gallon (₱)</th><th class="n">Low-stock level</th></tr></thead>
          <tbody>${orderable.map((i) => html`<tr>
            <td>${i.name}</td>
            <td class="n"><input class="input num cell-input" aria-label="${i.name} price" name="price_${i.id}" type="number" min="0" step="0.01" value="${(i.price_cents / 100).toFixed(2)}" required></td>
            <td class="n">${i.refillable ? html`<input class="input num cell-input" aria-label="${i.name} container price" name="container_${i.id}" type="number" min="0" step="0.01" value="${(i.container_price_cents / 100).toFixed(2)}" required>` : html`<span class="muted">—</span>`}</td>
            <td class="n">${i.track_stock ? html`<input class="input num cell-input" aria-label="${i.name} low-stock level" name="low_${i.id}" type="number" min="0" value="${i.low_at}" required>` : html`<span class="muted">—</span>`}</td>
          </tr>`)}</tbody>
        </table></div>
        <p class="form-error" role="alert"></p>
        <div class="dlg-foot" style="margin-top:16px"><button class="btn primary">Save prices</button></div>
      </form>`;
  },
};
forms.savePrices = async (v, form, ctx) => {
  const centavos = (s) => Math.round(Number(s) * 100);
  for (const i of ctx.data.filter((x) => x.orderable)) {
    await patch(`/items/${i.id}`, { price_cents: centavos(v[`price_${i.id}`]), ...(i.track_stock ? { low_at: Number(v[`low_${i.id}`]) } : {}), ...(i.refillable ? { container_price_cents: centavos(v[`container_${i.id}`]) } : {}) });
  }
  toast('Prices saved');
};

/* ---------- Settings: the station and when orders leave ---------- */
export const rulesPage = {
  title: () => 'Station',
  live: false,
  load: () => api('/settings'),
  view(s) {
    return html`
      ${titleRow('Settings')}
      ${settingsTabs('rules')}
      <div class="stack">
        <form class="panel" data-form="saveStation">
          <header><h2>The station</h2></header>
          <div class="cols cols-2 top">
            <div class="stack-s">
              <div class="field"><label for="st-name">Station name</label><input class="input" id="st-name" name="station_name" required maxlength="80" value="${s.station_name}"></div>
              <div class="field"><label for="st-addr">Address</label><input class="input" id="st-addr" name="station_address" required maxlength="160" value="${s.station_address}"></div>
              <div class="form-grid">
                <div class="field"><label for="st-ph">Phone</label><input class="input" id="st-ph" name="station_phone" required maxlength="20" value="${s.station_phone}"></div>
                <div class="field"><label for="st-ph2">Second phone</label><input class="input" id="st-ph2" name="station_phone_2" maxlength="20" value="${s.station_phone_2}"></div>
              </div>
            </div>
            <div class="field"><span class="label">Where every route starts</span><div id="station-map" class="map"></div><span class="hint">Tap the map to move the pin to the station's gate, then save.</span></div>
          </div>
          <p class="form-error" role="alert"></p>
          <div class="dlg-foot" style="margin-top:16px"><button class="btn primary">Save station</button></div>
        </form>
        <form class="panel narrow-form" data-form="saveRules">
          <header><h2>When orders should leave</h2></header>
          <p class="muted" style="margin-bottom:16px">Enough gallons avoids half-empty trips. The deadline stops a small order waiting until it is late.</p>
          <div class="stack-s">
            <div class="field"><label for="r-g">Send a group once it holds</label><div class="cluster"><input class="input cell-input" id="r-g" name="batch_min_gallons" type="number" min="1" max="200" required value="${s.batch_min_gallons}"><span class="muted">gallons</span></div></div>
            <div class="field"><label for="r-c">Or send it this long before the delivery time ends</label><div class="cluster"><input class="input cell-input" id="r-c" name="dispatch_cutoff_minutes" type="number" min="0" max="240" required value="${s.dispatch_cutoff_minutes}"><span class="muted">minutes</span></div></div>
          </div>
          <p class="form-error" role="alert"></p>
          <div class="dlg-foot" style="margin-top:16px"><button class="btn primary">Save</button></div>
        </form>
      </div>`;
  },
  after(root, s) {
    stationPin = { lat: Number(s.station_lat), lng: Number(s.station_lng) };
    pickerMap(root.querySelector('#station-map'), stationPin, (lat, lng) => { stationPin = { lat, lng }; }, () => toast('The station must be inside the barangay.', 'bad'), { asStation: true });
  },
};
forms.saveRules = async (v) => { await patch('/settings', { batch_min_gallons: Number(v.batch_min_gallons), dispatch_cutoff_minutes: Number(v.dispatch_cutoff_minutes) }); toast('Saved'); };
forms.saveStation = async (v, form, ctx) => {
  await patch('/settings', { station_name: v.station_name, station_address: v.station_address, station_phone: v.station_phone, station_phone_2: v.station_phone_2, station_lat: stationPin.lat, station_lng: stationPin.lng });
  // the maps on every screen follow the new spot straight away
  Object.assign(ctx.me.station, { name: v.station_name, address: v.station_address, phone: v.station_phone, phone2: v.station_phone_2, lat: stationPin.lat, lng: stationPin.lng });
  toast('Station saved');
};
