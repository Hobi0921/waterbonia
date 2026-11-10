// The small framework under the screens: safe templates, API calls, formats, dialogs, toasts.

/* ---------- html: every interpolated value is escaped unless it is already html`` ---------- */
class Safe { constructor(s) { this.s = s; } toString() { return this.s; } }
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const escape = (v) => String(v).replace(/[&<>"']/g, (c) => ESC[c]);
const render = (v) => {
  if (v == null || v === false || v === true) return '';
  if (v instanceof Safe) return v.s;
  if (Array.isArray(v)) return v.map(render).join('');
  return escape(v);
};
export const html = (strings, ...values) => new Safe(strings.reduce((out, s, i) => out + s + (i < values.length ? render(values[i]) : ''), ''));
export const raw = (s) => new Safe(s);

/* ---------- api ---------- */
export class ApiError extends Error {
  constructor(status, code, message, details) { super(message); this.status = status; this.code = code; this.details = details; }
}
let onSignedOut = () => {};
export const setSignedOutHandler = (fn) => { onSignedOut = fn; };

export async function api(path, { method = 'GET', body } = {}) {
  let res;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: body !== undefined || method !== 'GET' ? { 'Content-Type': 'application/json' } : undefined,
      body: method === 'GET' ? undefined : JSON.stringify(body ?? {}),
    });
  } catch {
    throw new ApiError(0, 'offline', 'Could not reach the server. Check your connection and try again.');
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    if (res.status === 401 && data?.error === 'not_signed_in') onSignedOut();
    throw new ApiError(res.status, data?.error ?? 'error', data?.message ?? 'Something went wrong. Please try again.', data?.details);
  }
  return data;
}
export const post = (path, body) => api(path, { method: 'POST', body });
export const patch = (path, body) => api(path, { method: 'PATCH', body });
export const del = (path) => api(path, { method: 'DELETE' });

/* ---------- formats, always in station time ---------- */
const TZ = 'Asia/Manila';
const pesoFmt = new Intl.NumberFormat('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const peso = (cents) => `₱${pesoFmt.format((cents ?? 0) / 100)}`;
export const pesoInt = (cents) => `₱${new Intl.NumberFormat('en-PH', { maximumFractionDigits: 0 }).format((cents ?? 0) / 100)}`;
export const num = (n) => new Intl.NumberFormat('en-PH').format(n ?? 0);
export const pct = (r) => (r == null ? '—' : `${(r * 100).toFixed(1)}%`);
export const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());
export const addDays = (d, n) => {
  const x = new Date(`${d}T00:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};
export const nowMinutes = () => {
  const [h, m] = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date()).split(':').map(Number);
  return h * 60 + m;
};
export const dayLabel = (d) => {
  if (d === today()) return 'Today';
  if (d === addDays(today(), 1)) return 'Tomorrow';
  if (d === addDays(today(), -1)) return 'Yesterday';
  return new Intl.DateTimeFormat('en-PH', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(`${d}T00:00:00Z`));
};
export const shortDate = (d) => new Intl.DateTimeFormat('en-PH', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(`${d}T00:00:00Z`));
export const longDate = (d) => new Intl.DateTimeFormat('en-PH', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${d}T00:00:00Z`));
export const time = (t) => (t ? new Intl.DateTimeFormat('en-PH', { hour: 'numeric', minute: '2-digit', timeZone: TZ }).format(new Date(t)) : '—');
export const minutesLabel = (m) => {
  const h = Math.floor(m / 60);
  return `${((h + 11) % 12) + 1}:${String(m % 60).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};
export const dateTime = (t) => {
  if (!t) return '—';
  const d = new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date(t));
  return `${dayLabel(d)}, ${time(t)}`;
};
export const plural = (n, one, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`;
export const WINDOW_WORDS = { morning: 'Morning, 8 AM to 12 NN', afternoon: 'Afternoon, 1 PM to 5 PM' };
export const WINDOW_SHORT = { morning: '8 AM to 12 NN', afternoon: '1 PM to 5 PM' };

/* ---------- toasts and dialog ---------- */
export function toast(message, kind = '') {
  const box = document.getElementById('toasts');
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.textContent = message;
  box.append(el);
  setTimeout(() => el.remove(), kind === 'bad' ? 6000 : 3500);
}

const dialogEl = () => document.getElementById('dialog');
let afterClose = null;
export function openDialog(content, { wide = false, onClose = null, after = null } = {}) {
  const d = dialogEl();
  d.className = wide ? 'wide' : '';
  d.innerHTML = String(content);
  afterClose = onClose;
  if (!d.open) d.showModal();
  after?.(d);
}
export function closeDialog() {
  const d = dialogEl();
  if (d.open) d.close();
}
export const dialogIsOpen = () => dialogEl().open;
export function wireDialog(onClosed) {
  const d = dialogEl();
  d.addEventListener('close', () => {
    d.innerHTML = '';
    const fn = afterClose;
    afterClose = null;
    fn?.();
    onClosed();
  });
  // clicking the dimmed area closes it, as long as the press started there too
  d.addEventListener('mousedown', (e) => { if (e.target === d) d.close(); });
}

/* ---------- actions and forms are registered by name and found by delegation ---------- */
export const actions = {};
export const forms = {};
export const changes = {};
export const inputs = {};

export function formValues(form) {
  const out = {};
  for (const [k, v] of new FormData(form).entries()) out[k] = typeof v === 'string' ? v : '';
  for (const box of form.querySelectorAll('input[type=checkbox][name]')) out[box.name] = box.checked;
  return out;
}

/* ---------- the browser's location, for pinning an address ---------- */
export const locate = () => new Promise((resolve, reject) => {
  if (!navigator.geolocation) { reject(new Error('This browser cannot share its location.')); return; }
  navigator.geolocation.getCurrentPosition(
    (p) => resolve({ lat: Number(p.coords.latitude.toFixed(6)), lng: Number(p.coords.longitude.toFixed(6)) }),
    () => reject(new Error('Could not get your location. Allow location access, or tap the map instead.')),
    { enableHighAccuracy: true, timeout: 10000 },
  );
});
