// The service area: one barangay, its boundary, its real streets and its delivery areas.
// The data comes from public/geo/service-area.json, built by scripts/build-geo.mjs.
import { readFileSync } from 'node:fs';

export const AREA = JSON.parse(readFileSync(new URL('../public/geo/service-area.json', import.meta.url), 'utf8'));

const streets = new Map(AREA.streets.map((s) => [s.name.toLowerCase(), s]));
export const findStreet = (name) => streets.get(String(name ?? '').trim().toLowerCase()) ?? null;

export function insideArea(lat, lng) {
  const b = AREA.boundary;
  let hit = false;
  for (let i = 0, j = b.length - 1; i < b.length; j = i, i += 1) {
    const [ai, oi] = b[i];
    const [aj, oj] = b[j];
    if ((oi > lng) !== (oj > lng) && lat < ((aj - ai) * (lng - oi)) / (oj - oi) + ai) hit = !hit;
  }
  return hit;
}

// Dispatch batches by these. The cut between them is the median street, so they hold about the same number of streets.
export const zoneOf = (lat, lng) => `${lat >= AREA.zoneCut.lat ? 'North' : 'South'}${lng >= AREA.zoneCut.lng ? 'east' : 'west'} area`;

// Where an address is on the map: its own pin, or the middle of its street until someone pins it.
export function spotOf({ lat, lng, street }) {
  if (lat != null && lng != null) return { lat, lng };
  const s = findStreet(street);
  return s ? { lat: s.mid[0], lng: s.mid[1] } : { lat: null, lng: null };
}
