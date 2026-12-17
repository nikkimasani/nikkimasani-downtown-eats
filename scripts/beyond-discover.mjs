// Finds restaurants, bars and cafes in Memorial City / CityCentre and the Energy Corridor that aren't on the map yet and adds them
// in the same format as every other place (curated.json + places.json + overrides.json for the pin). Uses Google Places Text Search
// with Pro-tier fields only (id, name, address, location, types, status), which stay inside the free monthly allowance.
// Each spot's Google place ID is saved to data/google-place-ids.json so ratings.mjs fills in rating, hours, price and phone next.
// Needs GOOGLE_PLACES_KEY (read from the environment, never printed or written).
import fs from 'node:fs';
import { left, spend, usage } from './places-budget.mjs';
const KEY = null; // Disabled on both deployments to prevent paid Places calls.
if (!KEY) { console.log('GOOGLE_PLACES_KEY is not set: nothing to do'); process.exit(0); }
const read = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const C = read('public/curated.json', []), OF = read('public/overrides.json', { spots: {} }), O = OF.spots, P = read('public/places.json', { places: [] });
const IDS = read('data/google-place-ids.json', { ids: {} });
const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’']/g, '').replace(/&/g, 'and').replace(/\b(the|houston|htx|restaurant|and)\b/g, '').replace(/[^a-z0-9]/g, '');
const dist = (a, b) => Math.hypot((b.lng - a.lng) * Math.cos(a.lat * Math.PI / 180) * 111320, (b.lat - a.lat) * 110540);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// areas: Memorial City + CityCentre (east of Dairy Ashford) and the Energy Corridor (Dairy Ashford out to Hwy 6)
const OUTER = [
  { k: 'memorialcity', low: { latitude: 29.750, longitude: -95.598 }, high: { latitude: 29.798, longitude: -95.500 } },
  { k: 'energy', low: { latitude: 29.760, longitude: -95.665 }, high: { latitude: 29.800, longitude: -95.598 } },
];
// inner-loop-side neighborhoods that the downtown directory covered thinly (same boxes the app uses for its area menu); these are NOT flagged beyond
const INNER = [
  { k: 'meyerland', inner: true, low: { latitude: 29.645, longitude: -95.495 }, high: { latitude: 29.690, longitude: -95.430 } },
  { k: 'bellaire', inner: true, low: { latitude: 29.690, longitude: -95.495 }, high: { latitude: 29.720, longitude: -95.430 } },
  { k: 'medcenter', inner: true, low: { latitude: 29.675, longitude: -95.430 }, high: { latitude: 29.708, longitude: -95.380 } },
  { k: 'macgregor', inner: true, low: { latitude: 29.680, longitude: -95.380 }, high: { latitude: 29.705, longitude: -95.335 } },
  { k: 'gulfgate', inner: true, low: { latitude: 29.690, longitude: -95.335 }, high: { latitude: 29.737, longitude: -95.308 } },
];
const AREAS = process.env.WHICH === 'inner' ? INNER : process.env.WHICH === 'all' ? [...OUTER, ...INNER] : OUTER;
const QUERIES = ['restaurants', 'bars', 'coffee shops', 'cafes and bakeries', 'pizza', 'sushi and japanese', 'mexican and tex-mex', 'barbecue', 'burgers', 'steakhouse', 'seafood', 'italian', 'chinese', 'thai and vietnamese', 'indian', 'mediterranean and middle eastern', 'korean', 'brunch and breakfast', 'sandwiches and delis', 'chicken wings', 'pubs and sports bars', 'cocktail lounges', 'breweries and beer gardens', 'wine bars', 'desserts and ice cream', 'fast food', 'cajun and southern', 'ramen and noodles', 'tacos', 'food hall'];
const TY = {
  american_restaurant: ['Restaurant', 'American'], mexican_restaurant: ['Restaurant', 'Mexican'], pizza_restaurant: ['Pizza', 'Pizza'], sushi_restaurant: ['Sushi', 'Sushi'],
  japanese_restaurant: ['Restaurant', 'Japanese'], ramen_restaurant: ['Ramen', 'Ramen'], chinese_restaurant: ['Restaurant', 'Chinese'], thai_restaurant: ['Restaurant', 'Thai'],
  vietnamese_restaurant: ['Restaurant', 'Vietnamese'], indian_restaurant: ['Restaurant', 'Indian'], italian_restaurant: ['Restaurant', 'Italian'], korean_restaurant: ['Restaurant', 'Korean'],
  mediterranean_restaurant: ['Restaurant', 'Mediterranean'], middle_eastern_restaurant: ['Restaurant', 'Middle Eastern'], greek_restaurant: ['Restaurant', 'Greek'], seafood_restaurant: ['Seafood', 'Seafood'],
  steak_house: ['Steakhouse', 'Steak'], barbecue_restaurant: ['BBQ', 'Barbecue'], hamburger_restaurant: ['Burgers', 'Burgers'], fast_food_restaurant: ['Fast Food', 'Fast Food'],
  sandwich_shop: ['Sandwiches', 'Sandwiches'], deli: ['Deli', 'Deli'], breakfast_restaurant: ['Brunch', 'Breakfast'], brunch_restaurant: ['Brunch', 'Breakfast'], bakery: ['Bakery', 'Bakery'],
  cafe: ['Café', 'Café'], coffee_shop: ['Coffee Shop', 'Coffee'], tea_house: ['Tea House', 'Tea'], bar: ['Bar', 'Bar'], pub: ['Pub', 'Pub'], wine_bar: ['Wine Bar', 'Wine'], brewery: ['Brewery', 'Brewery'],
  bar_and_grill: ['Bar & Grill', 'American'], night_club: ['Nightclub', 'Nightclub'], ice_cream_shop: ['Ice Cream', 'Dessert'], dessert_shop: ['Dessert', 'Dessert'], chicken_restaurant: ['Chicken', 'Chicken'],
  vegetarian_restaurant: ['Restaurant', 'Vegetarian'], latin_american_restaurant: ['Restaurant', 'Latin'], spanish_restaurant: ['Restaurant', 'Spanish'], french_restaurant: ['Restaurant', 'French'],
  food_court: ['Food Hall', 'Food Hall'], restaurant: ['Restaurant', 'American'],
};
const BAR = new Set(['bar', 'pub', 'wine_bar', 'brewery', 'bar_and_grill', 'night_club']), COFFEE = new Set(['cafe', 'coffee_shop', 'tea_house', 'bakery', 'ice_cream_shop', 'dessert_shop']);
const BAD = /gas_station|convenience_store|supermarket|grocery|hotel|lodging|school|hospital|pharmacy|store$|shopping_mall/;
let id = Math.max(0, ...C.map((c) => c.id)); const have = [...P.places].map((p) => ({ n: norm(p.name), ll: O[p.name] && O[p.name].lat != null ? { lat: O[p.name].lat, lng: O[p.name].lng } : null }));
const knownIds = new Set(Object.values(IDS.ids).filter(Boolean));
const found = new Map();
async function search(q, area, token) {
  if (!left('search')) return null;   // free allowance used up this month: never billed
  const body = { textQuery: `${q} in Houston TX`, pageSize: 20, locationRestriction: { rectangle: { low: area.low, high: area.high } }, ...(token ? { pageToken: token } : {}) };
  for (let a = 0; a < 3; a++) {
    try {
      const r = await fetch('https://places.googleapis.com/v1/places:searchText', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': KEY, 'X-Goog-FieldMask': 'places.id,places.displayName,places.formattedAddress,places.location,places.types,places.primaryType,places.businessStatus,nextPageToken' }, body: JSON.stringify(body), signal: AbortSignal.timeout(30000) });
      if (r.status === 429 || r.status >= 500) { await sleep(2000 * (a + 1)); continue; }
      if (!r.ok) { console.log('search failed', r.status); return null; }
      spend('search');
      return await r.json();
    } catch { await sleep(1500); }
  }
  return null;
}
for (const area of AREAS) for (const q of QUERIES) {
  let token = null;
  for (let page = 0; page < 3; page++) {
    const j = await search(q, area, token); if (!j) break;
    for (const g of j.places || []) if (!found.has(g.id)) found.set(g.id, { g, area: area.k, inner: !!area.inner });
    token = j.nextPageToken; if (!token) break; await sleep(300);
  }
  await sleep(100);
}
console.log('google results', found.size, '·', usage());
let added = 0, skipped = 0;
for (const { g, area, inner } of found.values()) {
  const name = (g.displayName && g.displayName.text || '').trim(), pt = g.primaryType || '', ty = g.types || [];
  const ll = { lat: g.location.latitude, lng: g.location.longitude };
  const okType = ty.some((t) => /restaurant|bar$|^bar|pub|cafe|coffee|bakery|brewery|food|meal_|dessert|ice_cream|sandwich|deli|tea_house|night_club/.test(t));
  if (!name || g.businessStatus !== 'OPERATIONAL' || !okType || BAD.test(pt) || knownIds.has(g.id)) { skipped++; continue; }
  const n = norm(name); if (have.some((h) => h.n === n && (!h.ll || dist(h.ll, ll) < 400))) { skipped++; continue; }
  const m = TY[pt] || TY[ty.find((t) => TY[t])] || ['Restaurant', 'American'];
  const kind = BAR.has(pt) || (!TY[pt] && ty.includes('bar')) ? 'bar' : COFFEE.has(pt) ? 'coffee' : 'rest';
  const parts = (g.formattedAddress || '').split(',').map((s) => s.trim()), street = parts[0] || '';
  if (!street || !/^\d/.test(street)) { skipped++; continue; }
  const rec = { id: ++id, name, address: `${street}, Houston, TX`, tunnel: null, cuisines: [m[1]], meals: kind === 'bar' ? ['Happy Hour', 'Late Night'] : kind === 'coffee' ? ['Breakfast', 'Lunch'] : ['Lunch', 'Dinner'], price: 2,
    vibes: kind === 'bar' ? ['drinks', 'nightlife'] : kind === 'coffee' ? ['coffee', 'work'] : ['casual'], type: m[0], note: '', tryit: '' };
  if (!inner) rec.beyond = area;
  C.push(rec); P.places.push({ ...rec, official: null });
  O[name] = { ...(O[name] || {}), street, lat: +ll.lat.toFixed(6), lng: +ll.lng.toFixed(6), geocodedBy: 'Google Places', notInDirectory: true, ...(inner ? {} : { beyond: area }), checked: new Date().toISOString().slice(0, 10) };
  IDS.ids[`${name}|${(street.match(/^\d+/) || [''])[0]}`] = g.id; knownIds.add(g.id); have.push({ n, ll });
  added++; console.log('added', area, name);
}
if (added) { fs.writeFileSync('public/curated.json', JSON.stringify(C, null, 1) + '\n'); fs.writeFileSync('public/overrides.json', JSON.stringify(OF, null, 2) + '\n'); fs.writeFileSync('public/places.json', JSON.stringify(P)); IDS.updated = new Date().toISOString(); fs.writeFileSync('data/google-place-ids.json', JSON.stringify(IDS)); }
console.log(`beyond-the-loop discovery: ${added} added · ${skipped} skipped (already listed, closed, or not a place to eat/drink)`);
