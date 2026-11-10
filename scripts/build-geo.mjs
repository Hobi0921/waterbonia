// Downloads the service area from OpenStreetMap once and saves it in the project, so the app never has to
// query OpenStreetMap at run time. Run it again only to pick up new streets: node scripts/build-geo.mjs
// Map data (c) OpenStreetMap contributors, available under the Open Database License.
import { writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const RELATION = 1642934; // Barangay Nagkaisang Nayon, Novaliches, Quezon City
const HEADERS = { 'User-Agent': 'Waterbonia-student-project/1.0 (one-off data build)' };
const OUT = join(dirname(fileURLToPath(import.meta.url)), '../public/geo/service-area.json');

const round = (n) => Number(n.toFixed(6));

async function getJson(url, options = {}) {
  const res = await fetch(url, { ...options, headers: { ...HEADERS, ...options.headers } });
  if (!res.ok) throw new Error(`${url} answered ${res.status}`);
  return res.json();
}

const nominatim = await getJson(`https://nominatim.openstreetmap.org/lookup?osm_ids=R${RELATION}&format=jsonv2&polygon_geojson=1`);
const place = nominatim[0];
if (place.geojson.type !== 'Polygon') throw new Error(`Expected one polygon, got ${place.geojson.type}`);
const boundary = place.geojson.coordinates[0].map(([lng, lat]) => [round(lat), round(lng)]);

const inside = ([lat, lng]) => {
  let hit = false;
  for (let i = 0, j = boundary.length - 1; i < boundary.length; j = i, i += 1) {
    const [ai, oi] = boundary[i];
    const [aj, oj] = boundary[j];
    if ((oi > lng) !== (oj > lng) && lat < ((aj - ai) * (lng - oi)) / (oj - oi) + ai) hit = !hit;
  }
  return hit;
};

const query = `[out:json][timeout:60];
area(${3600000000 + RELATION})->.a;
(
  way(area.a)[highway][name];
  nwr(area.a)["addr:housenumber"];
  nwr(area.a)[name][~"^(amenity|shop|leisure|office|tourism|place|healthcare|building)$"~"."];
);
out tags center geom;`;
// These are free public servers and they do get busy, so try each one a few times.
async function askOverpass() {
  const servers = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
  let last;
  for (let attempt = 0; attempt < 6; attempt += 1) {
    try {
      return await getJson(servers[attempt % servers.length], {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: `data=${encodeURIComponent(query)}`,
      });
    } catch (err) {
      last = err;
      await new Promise((resolve) => setTimeout(resolve, 5000));
    }
  }
  throw last;
}
const overpass = await askOverpass();

const streets = new Map();
const addressPoints = [];
const places = [];
for (const el of overpass.elements) {
  const t = el.tags ?? {};
  const point = el.center ? [round(el.center.lat), round(el.center.lon)] : el.lat != null ? [round(el.lat), round(el.lon)] : null;
  if (t.highway && t.name && el.geometry) {
    const line = el.geometry.map((g) => [round(g.lat), round(g.lon)]).filter(inside);
    if (line.length < 1) continue;
    if (!streets.has(t.name)) streets.set(t.name, { name: t.name, lines: [] });
    streets.get(t.name).lines.push(line);
    continue;
  }
  if (!point || !inside(point)) continue;
  if (t['addr:housenumber']) addressPoints.push({ number: t['addr:housenumber'], street: t['addr:street'] ?? null, lat: point[0], lng: point[1] });
  if (t.name && !t.highway) places.push({ name: t.name, kind: t.amenity ?? t.shop ?? t.leisure ?? t.office ?? t.tourism ?? t.healthcare ?? t.place ?? t.building ?? 'place', lat: point[0], lng: point[1] });
}

const lats = boundary.map((p) => p[0]);
const lngs = boundary.map((p) => p[1]);

// Each street gets a midpoint, used to place an address that has no pin of its own yet.
for (const s of streets.values()) {
  const longest = s.lines.reduce((a, b) => (b.length > a.length ? b : a));
  s.mid = longest[Math.floor(longest.length / 2)];
}
// The barangay is one service area, so dispatch needs smaller groups. Cutting at the median street
// gives four delivery areas with about the same number of streets each.
const median = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
const zoneCut = { lat: median([...streets.values()].map((s) => s.mid[0])), lng: median([...streets.values()].map((s) => s.mid[1])) };

// Landmarks are only suggestions for the address form: public places, without homes or names of private people.
const PRIVATE_KINDS = new Set(['place', 'house', 'residential', 'apartment', 'apartments', 'yes', 'company', 'employment_agency', 'accountant', 'quarter', 'association', 'bar']);
const landmarks = places
  .filter((p) => !PRIVATE_KINDS.has(p.kind) && !p.name.includes(','))
  .filter((p) => p.kind !== 'convenience' || /store|eleven|mart|sari|corner/i.test(p.name))
  .map((p) => ({ ...p, name: p.name.replace(/\s+Week \d+$/, '') }));

const data = {
  name: 'Nagkaisang Nayon',
  district: 'Novaliches',
  city: 'Quezon City',
  zip: place.address?.postcode ?? '1125',
  source: `OpenStreetMap relation ${RELATION}`,
  built: new Date().toISOString().slice(0, 10),
  center: { lat: round(Number(place.lat)), lng: round(Number(place.lon)) },
  bounds: [[Math.min(...lats), Math.min(...lngs)], [Math.max(...lats), Math.max(...lngs)]],
  zoneCut,
  boundary,
  streets: [...streets.values()].sort((a, b) => a.name.localeCompare(b.name)),
  places: landmarks.sort((a, b) => a.name.localeCompare(b.name)),
  addressPoints: addressPoints.filter((a) => a.street),
};
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify(data));
console.log(`${boundary.length} boundary points, ${data.streets.length} streets, ${data.places.length} landmarks, ${data.addressPoints.length} house numbers`);
console.log('landmarks:', data.places.map((p) => `${p.name} (${p.kind})`).join(' | '));
for (const name of ['Sampaguita Street', 'Emerald Street', 'Saint Anthony Street', 'Queens Avenue', 'Luisito Street', 'Samonte Road', 'North Street', 'Dahlia Street', 'General Luis Street', 'Ilang-ilang Street', 'Ruby Street', 'Topaz Street', 'Don Alejandro Avenue', 'Rosal Street', 'Saint Jude Street']) {
  const s = streets.get(name);
  const zone = s ? `${s.mid[0] >= zoneCut.lat ? 'North' : 'South'}${s.mid[1] >= zoneCut.lng ? 'east' : 'west'}` : 'missing';
  console.log(`${name}: ${zone}`);
}
