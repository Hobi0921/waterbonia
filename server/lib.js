// Shared helpers: the clock, errors, input validation.
const TZ = 'Asia/Manila';
export const SQL_LOCAL = "'+8 hours'"; // the same offset, for grouping UTC timestamps by local day in SQL

// The seed script and the tests move the clock; everything else only reads it.
let frozen = null;
export const setNow = (date) => { frozen = date; };
export const now = () => (frozen ? new Date(frozen) : new Date());
export const iso = () => now().toISOString();

const dateFmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
const timeFmt = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

export const localDate = (d = now()) => dateFmt.format(d);
export const localMinutes = (d = now()) => {
  const [h, m] = timeFmt.format(d).split(':').map(Number);
  return h * 60 + m;
};
export const addDays = (dateStr, n) => {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
// A local wall-clock time as a real instant. Manila has no daylight saving, so a fixed offset is exact.
export const localToDate = (dateStr, minutes) => {
  const hh = String(Math.floor(minutes / 60)).padStart(2, '0');
  const mm = String(minutes % 60).padStart(2, '0');
  return new Date(`${dateStr}T${hh}:${mm}:00+08:00`);
};

export const WINDOWS = {
  morning: { label: 'Morning, 8 AM to 12 NN', start: 8 * 60, end: 12 * 60 },
  afternoon: { label: 'Afternoon, 1 PM to 5 PM', start: 13 * 60, end: 17 * 60 },
};

export class HttpError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}
export const bad = (message, code = 'invalid_input') => new HttpError(400, code, message);
export const forbidden = (message = 'You do not have access to this.') => new HttpError(403, 'forbidden', message);
export const notFound = (what = 'Record') => new HttpError(404, 'not_found', `${what} not found.`);
export const conflict = (code, message, details) => new HttpError(409, code, message, details);

export function str(value, name, { max = 200, min = 1, optional = false } = {}) {
  if (value == null || value === '') {
    if (optional) return null;
    throw bad(`${name} is required.`);
  }
  if (typeof value !== 'string') throw bad(`${name} must be text.`);
  const s = value.trim();
  if (!s && optional) return null;
  if (s.length < min) throw bad(`${name} must be at least ${min} characters.`);
  if (s.length > max) throw bad(`${name} must be ${max} characters or fewer.`);
  return s;
}
export function int(value, name, { min = 0, max = 100000 } = {}) {
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (!Number.isInteger(n)) throw bad(`${name} must be a whole number.`);
  if (n < min || n > max) throw bad(`${name} must be between ${min} and ${max}.`);
  return n;
}
export function oneOf(value, name, allowed) {
  if (!allowed.includes(value)) throw bad(`${name} is not valid.`);
  return value;
}
export function dateStr(value, name) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(`${value}T00:00:00Z`))) {
    throw bad(`${name} must be a date.`);
  }
  return value;
}
export function phone(value, name = 'Phone number') {
  const s = str(value, name, { max: 20 });
  const digits = s.replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 15) throw bad(`${name} must have 7 to 15 digits.`);
  return s;
}
export function coords(lat, lng) {
  if (lat == null && lng == null) return { lat: null, lng: null };
  const la = Number(lat);
  const ln = Number(lng);
  if (!Number.isFinite(la) || !Number.isFinite(ln) || Math.abs(la) > 90 || Math.abs(ln) > 180) throw bad('Map pin is not a valid location.');
  return { lat: la, lng: ln };
}
export const orderCode = (id) => `WB-${String(id).padStart(5, '0')}`;
export const receiptNo = (paymentId) => `R-${String(paymentId).padStart(6, '0')}`;
