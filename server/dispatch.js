// Dispatch decisions, kept pure so they can be tested without a database.
//
// suggestBatches follows the two strategies in Aram (2024), cited in the proposal: quantity-based
// batching (send a batch once it holds enough gallons) and schedule-based dispatching (send it by a
// deadline no matter how few gallons it holds). Together they stop a truck leaving half empty too
// early and stop a small order waiting until it is late.
import { WINDOWS } from './lib.js';

const HOLD = 'hold';
const READY_QUANTITY = 'ready_quantity';
const READY_DEADLINE = 'ready_deadline';
const OVERDUE = 'overdue';
const SCHEDULED = 'scheduled';

const RANK = { [OVERDUE]: 0, [READY_DEADLINE]: 1, [READY_QUANTITY]: 2, [HOLD]: 3, [SCHEDULED]: 4 };

/**
 * @param orders  [{ id, delivery_date, time_window, zone, gallons }]
 * @param rules   { minGallons, cutoffMinutes }
 * @param clock   { today: 'YYYY-MM-DD', minutes: minutes since local midnight }
 */
export function suggestBatches(orders, rules, clock) {
  const groups = new Map();
  for (const o of orders) {
    const key = `${o.delivery_date}|${o.time_window}|${o.zone}`;
    if (!groups.has(key)) groups.set(key, { key, delivery_date: o.delivery_date, time_window: o.time_window, zone: o.zone, gallons: 0, order_ids: [] });
    const g = groups.get(key);
    g.gallons += o.gallons;
    g.order_ids.push(o.id);
  }
  const batches = [...groups.values()].map((g) => ({ ...g, ...decide(g, rules, clock) }));
  return batches.sort((a, b) => RANK[a.decision] - RANK[b.decision] || (a.deadline_minutes ?? 0) - (b.deadline_minutes ?? 0) || b.gallons - a.gallons);
}

function decide(batch, { minGallons, cutoffMinutes }, { today, minutes }) {
  const win = WINDOWS[batch.time_window];
  const latest = win.end - cutoffMinutes;
  if (batch.delivery_date > today) return { decision: SCHEDULED, deadline_minutes: null, gallons_short: 0 };
  // an order from an earlier day, or one whose window has closed, is already late
  if (batch.delivery_date < today || minutes >= win.end) return { decision: OVERDUE, deadline_minutes: latest, gallons_short: 0 };
  if (minutes >= latest) return { decision: READY_DEADLINE, deadline_minutes: latest, gallons_short: 0 };
  if (batch.gallons >= minGallons) return { decision: READY_QUANTITY, deadline_minutes: latest, gallons_short: 0 };
  return { decision: HOLD, deadline_minutes: latest, gallons_short: minGallons - batch.gallons };
}

const toRad = (d) => (d * Math.PI) / 180;
export function distanceKm(a, b) {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
}

// Nearest-next-stop ordering from the station. Stops without a map pin go last, in the order given,
// because the driver still has to reach them by landmark.
export function orderStops(stops, station) {
  const pinned = stops.filter((s) => s.lat != null && s.lng != null);
  const unpinned = stops.filter((s) => s.lat == null || s.lng == null);
  const route = [];
  let here = station;
  while (pinned.length) {
    let best = 0;
    let bestD = Infinity;
    pinned.forEach((s, i) => {
      const d = distanceKm(here, s);
      if (d < bestD) { bestD = d; best = i; }
    });
    const [next] = pinned.splice(best, 1);
    route.push(next);
    here = next;
  }
  return [...route, ...unpinned];
}
