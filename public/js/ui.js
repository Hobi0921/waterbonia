// Pieces shared by the screens: gallon drawings, status marks, address blocks, maps.
import { html, raw, dateTime, escape, dayLabel, WINDOW_SHORT, actions, forms, changes, post, patch, toast, closeDialog, openDialog, locate } from './core.js';

/* ---------- icons: one outline set ---------- */
const I = (d) => raw(`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`);
export const icon = {
  home: I('<path d="M4 11l8-7 8 7v9a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z"/>'),
  drop: I('<path d="M12 3c3.500 4.300 6 7.200 6 10.500a6 6 0 0 1-12 0C6 10.200 8.500 7.300 12 3z"/>'),
  list: I('<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>'),
  truck: I('<path d="M3 6h11v10H3zM14 10h4l3 3v3h-7z"/><circle cx="7" cy="18" r="2"/><circle cx="17.500" cy="18" r="2"/>'),
  pin: I('<path d="M12 21s7-6.100 7-11.500A7 7 0 0 0 5 9.500C5 14.900 12 21 12 21z"/><circle cx="12" cy="9.500" r="2.500"/>'),
  alert: I('<path d="M12 4l9 16H3zM12 10v4M12 17.500h.01"/>'),
  box: I('<path d="M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8"/>'),
  chart: I('<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>'),
  people: I('<circle cx="9" cy="8" r="3.500"/><path d="M3 20c0-3.300 2.700-6 6-6s6 2.700 6 6M16 5a3.500 3.500 0 0 1 0 6.500M18 14.300c1.800.800 3 2.900 3 5.700"/>'),
  calendar: I('<rect x="4" y="5" width="16" height="16" rx="2"/><path d="M4 10h16M8 3v4M16 3v4"/>'),
  cog: I('<circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.600 5.600l2.100 2.100M16.300 16.300l2.100 2.100M5.600 18.400l2.100-2.100M16.300 7.700l2.100-2.100"/>'),
  receipt: I('<path d="M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6"/>'),
  phone: I('<path d="M6 3h3l2 5-2.500 1.500a11 11 0 0 0 6 6L16 13l5 2v3a3 3 0 0 1-3 3A15 15 0 0 1 3 6a3 3 0 0 1 3-3z"/>'),
  nav: I('<path d="M21 3L3 11l7.500 2.500L13 21z"/>'),
  plus: I('<path d="M12 5v14M5 12h14"/>'),
  up: I('<path d="M6 14l6-6 6 6"/>'),
  down: I('<path d="M6 10l6 6 6-6"/>'),
  x: I('<path d="M6 6l12 12M18 6L6 18"/>'),
  back: I('<path d="M15 6l-6 6 6 6"/>'),
  menu: I('<path d="M4 7h16M4 12h16M4 17h16"/>'),
  search: I('<circle cx="11" cy="11" r="6.500"/><path d="M20 20l-4-4"/>'),
  print: I('<path d="M7 8V3h10v5M7 17H4v-7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v7h-3M7 14h10v7H7z"/>'),
};

export const mark = (size = 26) => raw(`<svg class="mark" width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true"><path fill="#1b6c80" d="M12 1.500c4 4.900 7.500 8.600 7.500 12.800a7.500 7.500 0 0 1-15 0C4.500 10.100 8 6.400 12 1.500Z"/><path fill="none" stroke="#fff" stroke-width="1.800" stroke-linecap="round" d="M7.800 15c1.400-1.100 2.800-1.100 4.200 0s2.800 1.100 4.200 0"/></svg>`);

/* ---------- gallons: the two types must never be mistaken for each other, so each has its own
   silhouette and hue, from the order form to the driver's hand ---------- */
const GALLONS = {
  ROUND: { cls: 'round', draw: '<path d="M19 3h10v5h-1v3c0 2.500 9 4 10 11v30c0 5-5 9-14 9s-14-4-14-9V22c1-7 10-8.500 10-11V8h-1z" fill="var(--gt)" stroke="var(--g)" stroke-width="2" stroke-linejoin="round"/><path d="M10 32c4 2 24 2 28 0M10 44c4 2 24 2 28 0" fill="none" stroke="var(--g)" stroke-width="1.500" opacity=".55"/>' },
  SLIM: { cls: 'slim', draw: '<rect x="17" y="3" width="10" height="7" rx="1.500" fill="var(--gt)" stroke="var(--g)" stroke-width="2"/><rect x="6" y="10" width="32" height="50" rx="4" fill="var(--gt)" stroke="var(--g)" stroke-width="2"/><path d="M30 10V6h6a2 2 0 0 1 2 2v2" fill="none" stroke="var(--g)" stroke-width="2"/><path d="M38 46h7v4h-3v5h-3v-5h-1z" fill="var(--g)"/><path d="M6 22h32" stroke="var(--g)" stroke-width="1.500" opacity=".55"/>' },
  DISP: { cls: 'disp', draw: '<ellipse cx="24" cy="12" rx="11" ry="9" fill="var(--gt)" stroke="var(--g)" stroke-width="2"/><rect x="11" y="22" width="26" height="38" rx="2" fill="var(--gt)" stroke="var(--g)" stroke-width="2"/><path d="M19 32h10v3h-3v4h-4v-4h-3z" fill="var(--g)"/><path d="M14 46h20" stroke="var(--g)" stroke-width="2"/>' },
};
GALLONS.JUG = { cls: 'disp', draw: '<rect x="19" y="8" width="10" height="7" rx="1.500" fill="var(--gt)" stroke="var(--g)" stroke-width="2"/><path d="M18 15h12v5c5 2 9 6 9 12v20a6 6 0 0 1-6 6H15a6 6 0 0 1-6-6V32c0-6 4-10 9-12z" fill="var(--gt)" stroke="var(--g)" stroke-width="2" stroke-linejoin="round"/><path d="M9 38h30" stroke="var(--g)" stroke-width="1.500" opacity=".55"/>' };
GALLONS.CAP = { cls: 'disp', draw: '<ellipse cx="24" cy="26" rx="16" ry="6" fill="var(--gt)" stroke="var(--g)" stroke-width="2"/><path d="M8 26v11c0 3.300 7.200 6 16 6s16-2.700 16-6V26" fill="var(--gt)" stroke="var(--g)" stroke-width="2"/>' };
GALLONS.FAUCET = { cls: 'disp', draw: '<path d="M6 24h22a10 10 0 0 1 10 10v8h-9v-7a2 2 0 0 0-2-2H6z" fill="var(--gt)" stroke="var(--g)" stroke-width="2" stroke-linejoin="round"/><path d="M20 24v-8M13 15h14" fill="none" stroke="var(--g)" stroke-width="2.500" stroke-linecap="round"/>' };
GALLONS.GAL_EMPTY = { cls: 'disp', draw: GALLONS.ROUND.draw };
const DRAWN_AS = { L10: 'JUG', L8: 'JUG', L7: 'JUG', L6: 'JUG', FAUCET: 'FAUCET', CAP_INNER: 'CAP', CAP_ROUND: 'CAP', CAP_BIG: 'CAP', CAP_SMALL: 'CAP' };
const gallonOf = (code) => GALLONS[DRAWN_AS[code] ?? code] ?? GALLONS.DISP;
export const gallon = (code, h = 40) => raw(`<svg class="gallon gallon-${gallonOf(code).cls}" width="${Math.round((h * 48) / 64)}" height="${h}" viewBox="0 0 48 64" aria-hidden="true">${gallonOf(code).draw}</svg>`);

export const LONG_NAME = {
  ROUND: 'Round gallon', SLIM: 'Slim with faucet', L10: '10 liter refill', L8: '8 liter refill', L7: '7 liter refill', L6: '6 liter refill',
  GAL_EMPTY: 'Gallon without refill', FAUCET: 'Faucet (gripo)', CAP_INNER: 'Inner cap (transparent)', CAP_ROUND: 'Round gallon cap', CAP_BIG: 'Big cap', CAP_SMALL: 'Small cap',
};
export const lineChip = (line, { qty = line.qty, size = 22 } = {}) => html`<span class="line-chip ${gallonOf(line.code).cls}">${gallon(line.code, size)}<b>${qty}</b> ${LONG_NAME[line.code] ?? line.short_name}</span>`;
export const lines = (order, opts) => html`<span class="lines">${order.items.map((l) => lineChip(l, opts))}</span>`;

/* ---------- status marks ---------- */
const STAFF_STATUS = {
  pending: ['New', 'warn'], confirmed: ['Waiting for a driver', ''], assigned: ['With a driver', 'teal'], out_for_delivery: ['Out for delivery', 'teal'],
  delivered: ['Delivered', 'pos'], failed: ['Failed', 'neg'], cancelled: ['Cancelled', ''],
};
const CUSTOMER_STATUS = {
  pending: ['Checking your order', 'warn'], confirmed: ['Confirmed', ''], assigned: ['Getting loaded', 'teal'], out_for_delivery: ['On the way', 'teal'],
  delivered: ['Delivered', 'pos'], failed: ['Delivery problem', 'neg'], cancelled: ['Cancelled', ''],
};
export const statusPill = (status) => { const [t, c] = STAFF_STATUS[status]; return html`<span class="pill ${c}">${t}</span>`; };
export const customerStatusPill = (status) => { const [t, c] = CUSTOMER_STATUS[status]; return html`<span class="pill ${c}">${t}</span>`; };
export const customerStatusWord = (status) => CUSTOMER_STATUS[status][0];

const HOW = { call: 'by phone call', site: 'on site', driver: 'by a driver at the door' };
export const addressPill = (a) => {
  if (a.status === 'verified') return html`<span class="pill pos" title="${`Verified ${HOW[a.verified_how] ?? ''}`}">Verified</span>`;
  if (a.status === 'needs_review') return html`<span class="pill neg">Reported wrong</span>`;
  return html`<span class="pill warn">Not checked yet</span>`;
};
export const addressHow = (a) => (a.status === 'verified' && a.verified_how ? `Verified ${HOW[a.verified_how]}` : '');

export const ISSUE_WORDS = {
  wrong_address: 'Wrong address', cannot_find: 'Could not find address', wrong_gallon_type: 'Wrong gallon type', short_delivery: 'Short delivery',
  damaged_container: 'Damaged container', customer_unavailable: 'Customer not available', customer_refused: 'Customer refused',
  vehicle_problem: 'Vehicle problem', inventory_variance: 'Gallon count did not match', other: 'Other',
};

export const hueOf = (name) => { let h = 0; for (const ch of String(name)) h = (h * 31 + ch.charCodeAt(0)) % 360; return h; };
export const avatar = (name) => html`<span class="avatar" style="--hue:${hueOf(name)}">${String(name).split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase()}</span>`;

export const whenLabel = (o) => `${dayLabel(o.delivery_date)}, ${WINDOW_SHORT[o.time_window]}`;
export const addressLine = (a) => a.house_street;
export const directionsUrl = (a) => (a.lat != null
  ? `https://www.google.com/maps/dir/?api=1&destination=${a.lat},${a.lng}`
  : `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${a.house_street}, ${a.barangay}, Novaliches, ${a.city}`)}`);
export const telUrl = (phone) => `tel:${String(phone).replace(/[^\d+]/g, '')}`;

export const addressBlock = (a, { pill = true } = {}) => html`<div class="addr-lines">
  <div class="cluster"><b>${a.house_street}</b>${pill ? addressPill(a) : ''}</div>
  <p>Barangay ${a.barangay}, ${a.city}</p>
  <p class="landmark">${a.landmark}</p>
</div>`;

export const titleRow = (title, sub, actionsHtml, back) => html`
  ${back ? html`<a class="back no-print" href="${back.href}">${icon.back} ${back.label}</a>` : ''}
  <div class="title-row">
    <div class="grow"><h1>${title}</h1>${sub ? html`<p class="sub">${sub}</p>` : ''}</div>
    ${actionsHtml ? html`<div class="title-actions no-print">${actionsHtml}</div>` : ''}
  </div>`;

export const emptyBox = (text) => html`<div class="empty">${text}</div>`;

// One row of section links, with what is waiting in each.
export const sectionTabs = (items, current) => html`<nav class="tabs no-print" aria-label="Sections">${items.map((i) => html`<a href="#/${i.path}" ${i.path === current ? raw('aria-current="page"') : ''}>${i.label}${i.count ? html`<span class="tab-count">${i.count}</span>` : ''}</a>`)}</nav>`;

export const settingsTabs = (current) => sectionTabs([
  { path: 'settings', label: 'Prices' },
  { path: 'team', label: 'Team' },
  { path: 'schedule', label: 'Driver schedule' },
  { path: 'rules', label: 'Station and rules' },
], current);

// Detail that stays out of the way until asked for. It stays open across live updates.
const openDetails = new Map();
export const disclosure = (key, summary, body, startOpen = false) => html`<details class="more" data-keep="${key}" ${(openDetails.get(key) ?? startOpen) ? 'open' : ''}><summary>${summary}</summary><div class="more-body">${body}</div></details>`;
document.addEventListener('toggle', (e) => { if (e.target.dataset?.keep) openDetails.set(e.target.dataset.keep, e.target.open); }, true);

/* ---------- maps ---------- */
let activeMaps = [];
export function clearMaps() {
  stopWatching();
  activeMaps.forEach((m) => m.remove());
  activeMaps = [];
}

// The service area, loaded once at sign-in: the barangay's boundary, streets, landmarks and known house numbers.
let geo = null;
export const loadGeo = async () => {
  if (!geo) geo = await fetch('/geo/service-area.json').then((r) => r.json());
  return geo;
};
export const areaName = () => geo?.name ?? '';
export const insideArea = (lat, lng) => {
  const b = geo.boundary;
  let hit = false;
  for (let i = 0, j = b.length - 1; i < b.length; j = i, i += 1) {
    if ((b[i][1] > lng) !== (b[j][1] > lng) && lat < ((b[j][0] - b[i][0]) * (lng - b[i][1])) / (b[j][1] - b[i][1]) + b[i][0]) hit = !hit;
  }
  return hit;
};
const findStreet = (name) => geo?.streets.find((s) => s.name.toLowerCase() === String(name ?? '').trim().toLowerCase()) ?? null;
// An address's place on the map: its own pin, or the middle of its street until someone pins the gate.
export const spotOf = (a) => {
  if (a.lat != null) return { lat: a.lat, lng: a.lng, exact: true };
  const s = findStreet(a.street);
  return s ? { lat: s.mid[0], lng: s.mid[1], exact: false } : null;
};
export const hasSpot = (a) => !!spotOf(a);

// The refilling station, marked on every map so people can place themselves against it.
let station = null;
export const setStation = (s) => { station = s; };
const STATION_PIN = '<svg viewBox="0 0 36 44" width="36" height="44" aria-hidden="true"><path class="sp-body" d="M18 42.500C18 42.500 33 28.600 33 16.500a15 15 0 0 0-30 0C3 28.600 18 42.500 18 42.500Z"/><path class="sp-drop" d="M18 7.500c3 3.700 5.600 6.600 5.600 9.800a5.600 5.600 0 0 1-11.200 0c0-3.200 2.600-6.100 5.600-9.800Z"/></svg>';
const stationIcon = (label = 'Station') => window.L.divIcon({ className: '', html: `<div class="station-pin">${STATION_PIN}<span>${escape(label)}</span></div>`, iconSize: [36, 44], iconAnchor: [18, 43], popupAnchor: [0, -40] });
function addStation(map) {
  if (!station || !Number.isFinite(station.lat) || !Number.isFinite(station.lng)) return;
  const phones = [station.phone, station.phone2].filter(Boolean).map(escape).join(' · ');
  window.L.marker([station.lat, station.lng], { icon: stationIcon(), title: station.name, alt: 'Water station', zIndexOffset: -200 })
    .bindPopup(`<b>${escape(station.name)}</b><br>${escape(station.address)}${phones ? `<br>${phones}` : ''}`)
    .addTo(map);
}

// Every map shows the barangay and nothing else: it cannot be dragged or zoomed away, and the outside is dimmed.
function baseMap(el, { withStation = true } = {}) {
  const L = window.L;
  const bounds = L.latLngBounds(geo.bounds);
  // quarter-step zoom lets the barangay fill the frame, whatever the frame's shape
  const map = L.map(el, { scrollWheelZoom: false, zoomSnap: 0.25, maxBounds: bounds.pad(0.1), maxBoundsViscosity: 1 });
  map.fitBounds(bounds);
  map.setMinZoom(map.getBoundsZoom(bounds));
  const world = bounds.pad(3);
  L.polygon([[world.getNorthWest(), world.getNorthEast(), world.getSouthEast(), world.getSouthWest()], geo.boundary], { stroke: false, fillColor: '#123f4c', fillOpacity: 0.34, interactive: false }).addTo(map);
  L.polygon(geo.boundary, { color: '#1b6c80', weight: 2, fill: false, interactive: false }).addTo(map);
  const tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    referrerPolicy: 'strict-origin-when-cross-origin',
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors',
  }).addTo(map);
  // without internet the pins still mark the right spots, so say why the background is blank
  tiles.once('tileerror', () => {
    const note = document.createElement('div');
    note.className = 'map-note';
    note.textContent = 'Map images could not load. Check the internet connection.';
    el.append(note);
    tiles.once('tileload', () => note.remove());
  });
  activeMaps.push(map);
  if (withStation) addStation(map);
  return map;
}
const pinIcon = (label, cls = '') => window.L.divIcon({ className: '', html: `<div class="map-pin ${cls}">${escape(label)}</div>`, iconSize: [26, 26], iconAnchor: [13, 13] });

export function routeMap(el, station, stops) {
  if (!window.L || !el) return;
  const map = baseMap(el);
  const pts = [[station.lat, station.lng]];
  for (const s of stops) {
    const spot = spotOf(s.address);
    if (!spot) continue;
    const cls = s.status === 'delivered' ? 'done' : s.status === 'failed' ? 'bad' : spot.exact ? '' : 'approx';
    window.L.marker([spot.lat, spot.lng], { icon: pinIcon(s.stop_seq ?? '', cls), title: `${s.stop_seq}. ${s.address.house_street}${spot.exact ? '' : ' (somewhere on this street)'}` }).addTo(map);
    pts.push([spot.lat, spot.lng]);
  }
  if (pts.length > 1) {
    window.L.polyline(pts, { color: '#1b6c80', weight: 2, opacity: 0.6, dashArray: '4 6' }).addTo(map);
    // room for the station pin, which stands taller than a stop and carries its name underneath
    map.fitBounds(pts, { paddingTopLeft: [28, 52], paddingBottomRight: [28, 44], maxZoom: 17 });
  }
}

/* ---------- finding the way ---------- */
// The barangay's streets as a network, worked out on the phone itself: the driver's position never leaves the device.
const metresBetween = (a, b) => {
  const k = Math.PI / 180;
  return Math.hypot((b[1] - a[1]) * k * Math.cos(((a[0] + b[0]) * k) / 2), (b[0] - a[0]) * k) * 6371000;
};
let net = null;
function streetNet() {
  if (net) return net;
  const ids = new Map();
  const pts = [];
  const adj = [];
  const idOf = (p) => {
    const key = `${p[0]},${p[1]}`;
    let i = ids.get(key);
    if (i === undefined) { i = pts.length; ids.set(key, i); pts.push(p); adj.push([]); }
    return i;
  };
  for (const st of geo.streets) {
    for (const line of st.lines) {
      for (let i = 1; i < line.length; i += 1) {
        const a = idOf(line[i - 1]);
        const b = idOf(line[i]);
        if (a === b) continue;
        const d = metresBetween(line[i - 1], line[i]);
        adj[a].push({ to: b, d, name: st.name });
        adj[b].push({ to: a, d, name: st.name });
      }
    }
  }
  // streets that do not join up form separate parts; a way only exists inside one part
  const part = new Int32Array(pts.length).fill(-1);
  let parts = 0;
  for (let s = 0; s < pts.length; s += 1) {
    if (part[s] >= 0) continue;
    const stack = [s];
    part[s] = parts;
    while (stack.length) for (const e of adj[stack.pop()]) if (part[e.to] < 0) { part[e.to] = parts; stack.push(e.to); }
    parts += 1;
  }
  net = { pts, adj, part };
  return net;
}
function nearestNode(p, inPart = null) {
  const { pts, part } = streetNet();
  let best = -1;
  let bestD = Infinity;
  for (let i = 0; i < pts.length; i += 1) {
    if (inPart != null && part[i] !== inPart) continue;
    const d = metresBetween(p, pts[i]);
    if (d < bestD) { bestD = d; best = i; }
  }
  return best;
}
// The shortest way along the streets between two spots: the line to draw, its length, and the streets it uses.
export function wayBetween(from, to) {
  const { pts, adj, part } = streetNet();
  const end = nearestNode(to);
  if (end < 0) return null;
  const start = nearestNode(from, part[end]);
  const dist = new Float64Array(pts.length).fill(Infinity);
  const prev = new Int32Array(pts.length).fill(-1);
  const via = new Array(pts.length).fill(null);
  const done = new Uint8Array(pts.length);
  dist[start] = 0;
  for (;;) {
    let u = -1;
    for (let i = 0; i < pts.length; i += 1) if (!done[i] && dist[i] < Infinity && (u < 0 || dist[i] < dist[u])) u = i;
    if (u < 0 || u === end) break;
    done[u] = 1;
    for (const e of adj[u]) if (dist[u] + e.d < dist[e.to]) { dist[e.to] = dist[u] + e.d; prev[e.to] = u; via[e.to] = e.name; }
  }
  if (dist[end] === Infinity) return null;
  const nodes = [];
  const streets = [];
  for (let n = end; n >= 0; n = prev[n]) {
    nodes.unshift(pts[n]);
    if (via[n] && streets[0] !== via[n]) streets.unshift(via[n]);
  }
  return { points: [from, ...nodes, to], metres: Math.round(metresBetween(from, pts[start]) + dist[end] + metresBetween(pts[end], to)), streets };
}

// The driver's own position, followed while a guide map is on screen and dropped when it leaves.
let lastFix = null;
let watchId = null;
function stopWatching() {
  if (watchId != null) navigator.geolocation.clearWatch(watchId);
  watchId = null;
}

// A position counts when it is on or beside the barangay's streets; a reading from somewhere else is not the driver on a trip.
const onTheStreets = (fix) => {
  const { pts } = streetNet();
  const n = nearestNode([fix.lat, fix.lng]);
  return n >= 0 && metresBetween([fix.lat, fix.lng], pts[n]) < 300;
};

// The current stop with the way to it. The way starts where the driver is: their live position, or, until the phone
// has one, the stop they just finished. Only the first stop of a trip starts from the station.
// onUpdate is told how far it is and by which streets, every time the position moves.
export function guideMap(el, stops, target, { follow = true, onUpdate = () => {} } = {}) {
  if (!window.L || !el) return null;
  const L = window.L;
  const map = baseMap(el);
  for (const s of stops) {
    const spot = spotOf(s.address);
    if (!spot) continue;
    const cls = s.id === target.id ? 'now' : s.status === 'delivered' ? 'done' : s.status === 'failed' ? 'bad' : spot.exact ? '' : 'approx';
    L.marker([spot.lat, spot.lng], { icon: pinIcon(s.stop_seq ?? '', cls), title: `${s.stop_seq}. ${s.address.house_street}`, zIndexOffset: s.id === target.id ? 300 : 0 }).addTo(map);
  }
  const dest = spotOf(target.address);
  // the driver is standing at the last stop they completed, so that is the next best starting point
  const lastDone = stops.filter((s) => s.status !== 'out_for_delivery' && s.id !== target.id && spotOf(s.address)).sort((a, b) => (b.stop_seq ?? 0) - (a.stop_seq ?? 0))[0];
  const lastSpot = lastDone ? spotOf(lastDone.address) : null;
  let line = null;
  let dot = null;
  let ring = null;
  let fitted = false;
  let from = null;
  const fit = () => {
    if (!dest || !from) return;
    map.fitBounds(L.latLngBounds([from, [dest.lat, dest.lng]]), { paddingTopLeft: [32, 52], paddingBottomRight: [32, 40], maxZoom: 18, animate: false }); // a line redrawn in the middle of a zoom animation is left at the old scale
  };
  const draw = (problem = null) => {
    const fix = lastFix;
    const here = fix && onTheStreets(fix) ? [fix.lat, fix.lng] : null;
    from = here ?? (lastSpot ? [lastSpot.lat, lastSpot.lng] : station ? [station.lat, station.lng] : null);
    const origin = here ? 'me' : lastSpot ? 'stop' : 'station';
    const way = dest && from ? wayBetween(from, [dest.lat, dest.lng]) : null;
    line?.remove();
    line = way ? L.polyline(way.points, { color: '#1b6c80', weight: 6, opacity: 0.9, lineJoin: 'round', interactive: false }).addTo(map) : null;
    if (here) {
      if (dot) { dot.setLatLng(here); ring.setLatLng(here).setRadius(fix.accuracy); }
      else {
        ring = L.circle(here, { radius: fix.accuracy, stroke: false, fillColor: '#2563eb', fillOpacity: 0.14, interactive: false }).addTo(map);
        dot = L.marker(here, { icon: L.divIcon({ className: '', html: '<div class="map-me"></div>', iconSize: [20, 20], iconAnchor: [10, 10] }), title: 'You are here', zIndexOffset: 500 }).addTo(map);
        fitted = false; // the first sight of the driver reframes the map around them
      }
    }
    if (!fitted) { fit(); fitted = true; }
    onUpdate({ way, origin, lastStop: lastDone ?? null, located: !!here, outside: !!fix && !here, hasPin: !!dest, exact: !!dest?.exact, problem });
  };
  draw();
  if (follow) {
    if (!window.isSecureContext || !navigator.geolocation) draw('insecure');
    else {
      stopWatching();
      watchId = navigator.geolocation.watchPosition(
        (p) => { lastFix = { lat: p.coords.latitude, lng: p.coords.longitude, accuracy: Math.min(p.coords.accuracy || 0, 150) }; draw(); },
        (err) => draw(err.code === 1 ? 'denied' : 'unavailable'),
        { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 },
      );
    }
  }
  return { recentre: fit };
}

const drawStreet = (map, street) => window.L.polyline(street.lines, { color: '#a86f0c', weight: 5, opacity: 0.85, interactive: false }).addTo(map);

// One address: the exact pin when there is one, otherwise its whole street picked out.
export function pointMap(el, address) {
  const spot = el && window.L ? spotOf(address) : null;
  if (!spot) return;
  const map = baseMap(el);
  if (spot.exact) {
    window.L.marker([spot.lat, spot.lng], { icon: pinIcon('') }).addTo(map);
    map.setView([spot.lat, spot.lng], 17);
    return;
  }
  const line = drawStreet(map, findStreet(address.street));
  map.fitBounds(line.getBounds(), { padding: [24, 24], maxZoom: 17 });
}

// Every saved address in the barangay, for the address book.
export function addressesMap(el, customers) {
  if (!el || !window.L) return;
  const map = baseMap(el);
  for (const c of customers) {
    for (const a of c.addresses) {
      const spot = spotOf(a);
      if (!spot) continue;
      const cls = a.status === 'needs_review' ? 'bad' : a.status === 'unverified' ? 'warn' : spot.exact ? '' : 'approx';
      window.L.marker([spot.lat, spot.lng], { icon: pinIcon('', `small ${cls}`), title: a.house_street })
        .bindPopup(`<b>${escape(c.name)}</b><br>${escape(a.house_street)}<br>${escape(a.landmark)}`)
        .addTo(map);
    }
  }
}

// A map to choose a spot on. A spot outside the barangay is refused.
// With asStation, the spot being chosen is the station itself, so it is drawn as the station.
export function pickerMap(el, start, onPick, onOutside = () => {}, { asStation = false } = {}) {
  if (!window.L || !el) return null;
  const map = baseMap(el, { withStation: !asStation });
  let marker = null;
  let streetLine = null;
  const place = (lat, lng) => {
    if (marker) marker.setLatLng([lat, lng]);
    else marker = window.L.marker([lat, lng], { icon: asStation ? stationIcon() : pinIcon('') }).addTo(map);
  };
  if (start?.lat != null) {
    place(start.lat, start.lng);
    map.setView([start.lat, start.lng], 17);
  }
  const set = (lat, lng, pan) => {
    if (!insideArea(lat, lng)) { onOutside(); return false; }
    place(lat, lng);
    if (pan) map.setView([lat, lng], 18);
    onPick(Number(lat.toFixed(6)), Number(lng.toFixed(6)));
    return true;
  };
  const showStreet = (name) => {
    streetLine?.remove();
    streetLine = null;
    const s = findStreet(name);
    if (!s) return false;
    streetLine = drawStreet(map, s);
    map.fitBounds(streetLine.getBounds(), { padding: [32, 32], maxZoom: 18 });
    return true;
  };
  map.on('click', (e) => set(e.latlng.lat, e.latlng.lng, false));
  // a map created inside a dialog measures itself before the dialog has laid out
  setTimeout(() => map.invalidateSize(), 60);
  return { set, showStreet, show: (lat, lng) => map.setView([lat, lng], 18) };
}

/* ---------- the address dialog, used by customers and staff ---------- */
let picker = null;
let pinned = { lat: null, lng: null };
let afterSave = null;

export const streetField = (id, name, value = '') => html`<input class="input" id="${id}" name="${name}" required maxlength="120" list="street-list" autocomplete="off" value="${value}" aria-describedby="${id}-h" placeholder="Start typing the street name" data-change="addressStreet">
  <datalist id="street-list">${geo.streets.map((s) => html`<option value="${s.name}"></option>`)}</datalist>
  <span class="hint" id="${id}-h">Streets in Barangay ${geo.name}. If yours is missing, type it and pin your gate on the map.</span>`;

const setPinNote = (text, bad) => {
  const label = document.getElementById('pin-state');
  if (!label) return;
  label.textContent = text;
  label.classList.toggle('flag', !!bad);
};
const PIN_OUTSIDE = () => `That spot is outside Barangay ${geo.name}. We only deliver inside the outlined area.`;

const sameNumber = (a, b) => String(a).toLowerCase().replace(/[\s.,-]/g, '').replace(/^0+/, '') === String(b).toLowerCase().replace(/[\s.,-]/g, '').replace(/^0+/, '');
// If this exact house number is already on the map, drop the pin there.
function matchHouse() {
  const street = document.getElementById('f-street')?.value;
  const number = document.getElementById('f-house')?.value;
  if (!street || !number) return;
  const found = geo.addressPoints.find((p) => p.street.toLowerCase() === street.trim().toLowerCase() && sameNumber(p.number, number));
  if (found && picker?.set(found.lat, found.lng, true)) setPinNote('Found this house number on the map. Move the pin if it is off.');
}
changes.addressStreet = (el) => {
  const known = picker?.showStreet(el.value);
  if (known && pinned.lat == null) setPinNote('Tap your gate on the highlighted street.');
  if (!known && el.value.trim() && pinned.lat == null) setPinNote('This street is not on our list, so please pin your gate on the map.', true);
  matchHouse();
};
changes.addressHouse = () => matchHouse();
changes.addressLandmark = (el) => {
  const place = geo.places.find((p) => p.name.toLowerCase() === el.value.trim().toLowerCase());
  if (place) picker?.show(place.lat, place.lng);
};

export function openAddressDialog(ctx, address, { customerId = null, onSaved = null } = {}) {
  afterSave = onSaved;
  pinned = { lat: address?.lat ?? null, lng: address?.lng ?? null };
  const a = address ?? { label: 'Home', house_no: '', street: '', landmark: '', contact_name: ctx.me.user.role === 'customer' ? ctx.me.user.full_name : '', contact_phone: ctx.me.user.role === 'customer' ? ctx.me.user.phone ?? '' : '' };
  const content = html`<form class="dlg" data-form="saveAddress">
    <input type="hidden" name="id" value="${address?.id ?? ''}">
    <input type="hidden" name="customer_id" value="${customerId ?? ''}">
    <div class="dlg-head"><h2>${address ? 'Edit address' : 'Add a delivery address'}</h2><button class="icon-btn" type="button" data-act="closeDialog" aria-label="Close">${icon.x}</button></div>
    <div class="form-grid">
      <div class="field"><label for="f-label">Name this address</label><input class="input" id="f-label" name="label" required maxlength="40" value="${a.label}"></div>
      <div class="field"><label for="f-house">House, block or lot number</label><input class="input" id="f-house" name="house_no" required maxlength="40" value="${a.house_no}" placeholder="14, or Blk 4 Lot 12" data-change="addressHouse"></div>
      <div class="field span"><label for="f-street">Street</label>${streetField('f-street', 'street', a.street)}</div>
      <div class="field span"><span class="label">Barangay and city</span><p class="muted">Barangay ${geo.name}, ${geo.district}, ${geo.city} ${geo.zip}. We only deliver inside this barangay.</p></div>
      <div class="field span"><label for="f-mark">Landmark the driver can see</label><input class="input" id="f-mark" name="landmark" required minlength="4" maxlength="240" list="place-list" autocomplete="off" value="${a.landmark}" aria-describedby="f-mark-h" placeholder="Green gate beside the sari-sari store" data-change="addressLandmark">
        <datalist id="place-list">${[...new Set(geo.places.map((p) => p.name))].map((n) => html`<option value="${n}"></option>`)}</datalist>
        <span class="hint" id="f-mark-h">Gate colour, which floor, or a nearby place. Choosing a place from the list moves the map there.</span></div>
      <div class="field"><label for="f-cname">Who receives it</label><input class="input" id="f-cname" name="contact_name" required maxlength="80" value="${a.contact_name}"></div>
      <div class="field"><label for="f-cphone">Phone number at this address</label><input class="input" id="f-cphone" name="contact_phone" type="tel" required maxlength="20" value="${a.contact_phone}"></div>
      <div class="field span">
        <div class="between"><span class="label" id="pin-label">Pin your gate on the map</span><button class="text-btn" type="button" data-act="pinHere">Use my location</button></div>
        <div id="address-map" class="map" aria-labelledby="pin-label"></div>
        <span class="hint" id="pin-state" role="status">${pinned.lat != null ? 'Pinned. Tap the map to move it.' : 'Optional, but it gets the driver to your exact gate.'}</span>
      </div>
    </div>
    ${address?.status === 'verified' ? html`<p class="note">Changing where this is means the station has to check it again before the next delivery.</p>` : ''}
    <p class="form-error" role="alert"></p>
    <div class="dlg-foot"><button class="btn" type="button" data-act="closeDialog">Cancel</button><button class="btn primary">Save address</button></div>
  </form>`;
  openDialog(content, {
    wide: true,
    after: (d) => {
      picker = pickerMap(d.querySelector('#address-map'), pinned, (lat, lng) => {
        pinned = { lat, lng };
        setPinNote('Pinned. Tap the map to move it.');
      }, () => setPinNote(PIN_OUTSIDE(), true));
      if (pinned.lat == null && a.street) picker?.showStreet(a.street);
    },
  });
}

actions.pinHere = async () => {
  try {
    const p = await locate();
    picker?.set(p.lat, p.lng, true);
  } catch (err) { toast(err.message, 'bad'); }
};

forms.saveAddress = async (v, form, ctx) => {
  const body = {
    label: v.label, house_no: v.house_no, street: v.street, landmark: v.landmark,
    contact_name: v.contact_name, contact_phone: v.contact_phone, lat: pinned.lat, lng: pinned.lng,
  };
  if (v.customer_id) body.customer_id = Number(v.customer_id);
  const saved = v.id ? await patch(`/addresses/${v.id}`, body) : await post('/addresses', body);
  const cb = afterSave;
  closeDialog();
  toast('Address saved');
  cb?.(saved);
  ctx.refresh();
};

/* ---------- verifying an address: the step the proposal is built around ---------- */
export function openVerifyDialog(ctx, address, { orderId = null, customerName = '' } = {}) {
  openDialog(html`<div class="dlg">
    <div class="dlg-head"><h2>Check this address</h2><button class="icon-btn" data-act="closeDialog" aria-label="Close">${icon.x}</button></div>
    ${address.status === 'needs_review' ? html`<p class="note bad">A driver reported this address as wrong or could not find it. Fix the details before confirming.</p>` : ''}
    <div class="between"><div>
      <b>${customerName}</b>
      ${address.contact_name !== customerName ? html`<p class="muted">${address.contact_name}</p>` : ''}
    </div><a class="btn" href="${telUrl(address.contact_phone)}">${icon.phone} ${address.contact_phone}</a></div>
    ${addressBlock(address, { pill: false })}
    ${hasSpot(address) ? html`<div id="verify-map" class="map"></div>` : ''}
    ${address.lat == null ? html`<p class="note">No exact pin yet${hasSpot(address) ? ', so the map shows the whole street' : ''}. The driver can pin the gate at the door.</p>` : ''}
    <p class="muted">Read the street and landmark back to the customer. Confirm only what they agree is right.</p>
    <div class="dlg-foot">
      <button class="btn" data-act="editAddressFromVerify" data-id="${address.id}">Fix the details</button>
      <button class="btn primary" data-act="verifyAddress" data-id="${address.id}" data-order="${orderId ?? ''}">${orderId ? 'Details are right, confirm order' : 'Details are right'}</button>
    </div>
  </div>`, {
    after: (d) => {
      const el = d.querySelector('#verify-map');
      if (el) { pointMap(el, address); setTimeout(() => window.dispatchEvent(new Event('resize')), 60); }
    },
  });
  verifying = address;
}
let verifying = null;
actions.editAddressFromVerify = (el, ctx) => openAddressDialog(ctx, verifying);
actions.verifyAddress = async (el, ctx) => {
  await post(`/addresses/${el.dataset.id}/verify`, { how: 'call' });
  if (el.dataset.order) await post(`/orders/${el.dataset.order}/confirm`);
  closeDialog();
  toast(el.dataset.order ? 'Address verified and order confirmed' : 'Address verified');
  ctx.refresh();
};

/* ---------- order detail pieces ---------- */
export const eventWords = {
  pending: 'Order received', confirmed: 'Confirmed by the station', assigned: 'Given to a driver', out_for_delivery: 'Left the station',
  delivered: 'Delivered', failed: 'Could not be delivered', cancelled: 'Cancelled',
};
export const timeline = (events) => html`<ol class="timeline">${events.map((e) => html`<li>
  <span class="muted num">${dateTime(e.created_at)}</span>
  <span><b style="font-weight:500">${eventWords[e.status] ?? e.status}</b>${e.note ? html`<span class="sub-line">${e.note}</span>` : ''}</span>
</li>`)}</ol>`;

export const orderTotals = (order) => {
  const rows = [];
  for (const l of order.items) {
    const q = l.delivered_qty ?? l.qty;
    rows.push({ label: `${q} × ${LONG_NAME[l.code] ?? l.short_name}`, cents: q * l.unit_price_cents });
    const fresh = Math.min(l.new_containers, q);
    if (fresh) rows.push({ label: `${fresh} × new ${l.short_name.toLowerCase()} gallon`, cents: fresh * l.container_price_cents });
  }
  return rows;
};

