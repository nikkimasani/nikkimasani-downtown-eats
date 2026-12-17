// Google ratings for every pin, kept inside Google Maps Platform's free monthly usage.
//   1. Match: each place gets a Google place ID once (Places API (New) Text Search, Pro fields: id, name, address,
//      location). IDs are saved in data/google-place-ids.json and reused forever, so this runs only for new pins.
//   2. Refresh: Place Details for rating + review count (Enterprise fields), oldest ratings first, at most
//      MAX_DETAILS per run (default 950, under the 1,000 free Enterprise calls a month). With ~1,600 places every
//      rating is refreshed about every 7 weeks at no cost. Raise MAX_DETAILS to refresh faster (billed past the cap).
// Writes public/ratings.json ({ spots: { "Name|123": { r, n, u, at } } }). Needs GOOGLE_PLACES_KEY (a GitHub
// Actions secret). The key is read from the environment and never printed or written anywhere.
import fs from 'node:fs';
import { kindOf, left, spend, usage } from './places-budget.mjs';
const KEY = null; // Disabled on both deployments to prevent paid Places calls.
if (!KEY) { console.log('GOOGLE_PLACES_KEY is not set: nothing to do'); process.exit(0); }
// Google's weekdayDescriptions ("Monday: 11:00 AM – 2:00 PM, 5:00 – 10:00 PM") -> the app's compact "Mon 11am–2pm, Mon 5pm–10pm"
const hoursText = (h) => {
  const out = [];
  for (const line of h?.weekdayDescriptions || []) {
    const m = line.replace(/[\u202f\u2009\u00a0]/g, ' ').match(/^(\w{3})\w*:\s*(.+)$/); if (!m || /closed/i.test(m[2])) continue;
    if (/open 24 hours/i.test(m[2])) { out.push(`${m[1]} 12am–11:59pm`); continue; }
    for (const rng of m[2].split(/,\s*/)) {
      const [a, b] = rng.split(/\s*[–-]\s*/); if (!b) continue;
      const mer = (b.match(/AM|PM/i) || [''])[0], f = (t, d) => { const k = t.match(/(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?/i); if (!k) return null; return k[1] + (k[2] && k[2] !== '00' ? ':' + k[2] : '') + (k[3] || d).toLowerCase(); };
      const x = f(a, mer), y = f(b, ''); if (x && y) out.push(`${m[1]} ${x}–${y}`);
    }
  }
  return out.join(', ');
};
const MAX_MATCH = +process.env.MAX_MATCH || 1600, MAX_DETAILS = +process.env.MAX_DETAILS || 950;
const P = JSON.parse(fs.readFileSync('public/places.json', 'utf8')).places;
const O = JSON.parse(fs.readFileSync('public/overrides.json', 'utf8')).spots || {};
const read = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const IDS = read('data/google-place-ids.json', { ids: {} });
const OUT = read('public/ratings.json', { spots: {} });
const num = (a) => ((a || '').match(/^\d+/) || [''])[0];
const norm = (s) => (s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/&/g, ' and ').replace(/\b(the|houston|htx|restaurant|bar|kitchen|cafe|grill|and|downtown)\b/g, '').replace(/[^a-z0-9]/g, '');
const dist = (a, b) => Math.hypot((b.lng - a.lng) * Math.cos(a.lat * Math.PI / 180) * 111320, (b.lat - a.lat) * 110540);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function call(url, body, mask) {
  const kind = kindOf(url, mask);
  if (!left(kind)) return null;   // free allowance used up this month: never billed
  for (let a = 0; a < 3; a++) {
    try {
      const r = await fetch(url, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': KEY, 'X-Goog-FieldMask': mask }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(30000) });
      if (r.status === 429 || r.status >= 500) { await sleep(2000 * (a + 1)); continue; }
      const j = await r.json();
      if (r.ok) spend(kind);
      if (!r.ok) {
        const why = (j.error && (j.error.status + ' ' + (j.error.message || ''))) || '';
        console.error('Places API', r.status, why.slice(0, 160));
        if (r.status === 403 || r.status === 400) { console.log('Google refused the key (usually billing not linked or the key not allowed to use Places API (New)). Stopping; nothing changed.'); process.exit(0); }
        return null;
      }
      return j;
    } catch { await sleep(1500); }
  }
  return null;
}
const pins = [];
for (const p of P) {
  const o = { ...(p.official || {}), ...(O[p.name + '|' + num(p.address)] || O[p.name] || {}) };
  if (o.status === 'closed' || o.status === 'duplicate' || o.lat == null) continue;
  pins.push({ k: p.name + '|' + num(p.address), name: p.name, address: p.address || 'Houston, TX', lat: +o.lat, lng: +o.lng, imported: !p.official });
}
// 1. match new pins to Google place IDs (closest same-name result within 250 m)
let matched = 0, missed = 0;
for (const p of pins.filter((x) => !(x.k in IDS.ids)).slice(0, MAX_MATCH)) {
  if (!left('search')) break;
  const j = await call('https://places.googleapis.com/v1/places:searchText', {
    textQuery: `${p.name}, ${p.address}`, maxResultCount: 5,
    locationBias: { circle: { center: { latitude: p.lat, longitude: p.lng }, radius: 400 } },
  }, 'places.id,places.displayName,places.location');
  if (!j) { missed++; continue; }
  const want = norm(p.name);
  const best = (j.places || []).map((g) => ({ g, d: dist(p, { lat: g.location.latitude, lng: g.location.longitude }), n: norm(g.displayName && g.displayName.text) }))
    .filter((x) => x.d < 250 && x.n && (x.n.includes(want) || want.includes(x.n) || x.n.slice(0, 6) === want.slice(0, 6)))
    .sort((a, b) => a.d - b.d)[0];
  IDS.ids[p.k] = best ? best.g.id : null;   // null = looked, no confident match (not retried)
  best ? matched++ : missed++;
  await sleep(60);
}
// 1b. second, looser try for the ones that found no confident match: name only, wider area, accepts partial names,
//     or a lone food/drink place at that exact address. Tried once (IDS.loose[k]).
IDS.loose ||= {};
const FOODTY = /restaurant|bar|pub|cafe|coffee|bakery|food|night_club|brewery|winery|meal|pizza|diner|steak|sushi|ice_cream|dessert|deli|taco|burger|barbecue|brunch/;
let loose = 0;
for (const p of pins.filter((x) => IDS.ids[x.k] === null && !IDS.loose[x.k]).slice(0, MAX_MATCH)) {
  if (!left('search')) break;
  IDS.loose[p.k] = 1;
  const j = await call('https://places.googleapis.com/v1/places:searchText', {
    textQuery: `${p.name} Houston TX`, maxResultCount: 8,
    locationBias: { circle: { center: { latitude: p.lat, longitude: p.lng }, radius: 700 } },
  }, 'places.id,places.displayName,places.location,places.types');
  if (!j) continue;
  const want = norm(p.name), w0 = (want.match(/[a-z0-9]{4,}/g) || [])[0] || want;
  const c = (j.places || []).map((g) => ({ g, d: dist(p, { lat: g.location.latitude, lng: g.location.longitude }), n: norm(g.displayName && g.displayName.text) }))
    .filter((x) => x.d < 450 && x.n && (x.g.types || []).some((t) => FOODTY.test(t)) && (x.n.includes(want) || want.includes(x.n) || x.n.slice(0, 4) === want.slice(0, 4) || (w0.length >= 4 && x.n.includes(w0))))
    .sort((a, b) => a.d - b.d)[0];
  if (c) { IDS.ids[p.k] = c.g.id; loose++; }
  await sleep(60);
}
// 1c. third try (once, IDS.loose3[k]): name + street address, tight bias. Accepts a place sharing any 4+ letter word with the name,
//     or the only food/drink place within 60 m.
IDS.loose3 ||= {};
let third = 0;
for (const p of pins.filter((x) => IDS.ids[x.k] === null && !IDS.loose3[x.k]).slice(0, MAX_MATCH)) {
  if (!left('search')) break;
  IDS.loose3[p.k] = 1;
  const j = await call('https://places.googleapis.com/v1/places:searchText', {
    textQuery: `${p.name} ${p.address}`, maxResultCount: 10,
    locationBias: { circle: { center: { latitude: p.lat, longitude: p.lng }, radius: 250 } },
  }, 'places.id,places.displayName,places.location,places.types');
  if (!j) continue;
  const words = (norm(p.name).match(/[a-z0-9]{4,}/g) || []);
  const cs = (j.places || []).map((g) => ({ g, d: dist(p, { lat: g.location.latitude, lng: g.location.longitude }), n: norm(g.displayName && g.displayName.text) }))
    .filter((x) => x.n && (x.g.types || []).some((t) => FOODTY.test(t)));
  const byName = cs.filter((x) => x.d < 250 && words.some((w) => x.n.includes(w))).sort((a, b) => a.d - b.d)[0];
  const near = cs.filter((x) => x.d < 60);
  const c = byName || (near.length === 1 ? near[0] : null);
  if (c) { IDS.ids[p.k] = c.g.id; third++; }
  await sleep(60);
}
IDS.updated = new Date().toISOString();
fs.writeFileSync('data/google-place-ids.json', JSON.stringify(IDS));
// 2a. what kind of place is it? (Pro-level fields only: free within Google's monthly allowance)
const MAX_TYPES = +process.env.MAX_TYPES || 4000;
let typed = 0;
for (const p of pins.filter((x) => IDS.ids[x.k] && !(OUT.spots[x.k] || {}).t).slice(0, MAX_TYPES)) {
  if (!left('pro')) break;
  const j = await call(`https://places.googleapis.com/v1/places/${IDS.ids[p.k]}`, null, 'primaryType,types,businessStatus');
  if (!j) continue;
  const o = (OUT.spots[p.k] ||= { u: '', at: '' });
  o.t = j.primaryType || ''; o.ty = (j.types || []).filter((t) => FOODTY.test(t) || /store|market|lodging|movie|gym/.test(t)).slice(0, 8);
  if (j.businessStatus === 'CLOSED_PERMANENTLY') (OUT.closed ||= {})[p.k] = new Date().toISOString().slice(0, 10);
  typed++; await sleep(25);
}
// 2b. ratings, hours, price, phone, website (Enterprise level: billed past 1,000 a month). Never-fetched first, then
//     places added from permit lists (no real price yet), then oldest.
const rank = (p) => { const o = OUT.spots[p.k] || {}; return (o.p == null && o.pz == null && (p.imported || !o.at) ? '0' : !o.at ? '1' : '2') + (o.at || ''); };
const todo = pins.filter((p) => IDS.ids[p.k]).sort((a, b) => rank(a).localeCompare(rank(b))).slice(0, MAX_DETAILS);
const PL = { PRICE_LEVEL_FREE: 0, PRICE_LEVEL_INEXPENSIVE: 1, PRICE_LEVEL_MODERATE: 2, PRICE_LEVEL_EXPENSIVE: 3, PRICE_LEVEL_VERY_EXPENSIVE: 4 };
let got = 0;
for (const p of todo) {
  if (!left('enterprise')) break;
  const j = await call(`https://places.googleapis.com/v1/places/${IDS.ids[p.k]}`, null, 'rating,userRatingCount,googleMapsUri,businessStatus,regularOpeningHours.weekdayDescriptions,priceLevel,websiteUri,nationalPhoneNumber');
  if (!j) continue;
  const prev = OUT.spots[p.k] || {};
  OUT.spots[p.k] = { ...prev, ...(j.rating ? { r: j.rating, n: j.userRatingCount || 0 } : {}), u: j.googleMapsUri || prev.u || '', at: new Date().toISOString().slice(0, 10),
    ...(hoursText(j.regularOpeningHours) ? { h: hoursText(j.regularOpeningHours) } : {}), ...(PL[j.priceLevel] != null ? { p: PL[j.priceLevel] } : { pz: 1 }), ...(j.websiteUri ? { w: j.websiteUri } : {}), ...(j.nationalPhoneNumber ? { ph: j.nationalPhoneNumber } : {}) };
  got++;
  if (j.businessStatus === 'CLOSED_PERMANENTLY') (OUT.closed ||= {})[p.k] = new Date().toISOString().slice(0, 10);
  await sleep(40);
}
const live = new Set(pins.map((p) => p.k));
for (const k of Object.keys(OUT.spots)) if (!live.has(k)) delete OUT.spots[k];
OUT.updated = new Date().toISOString().slice(0, 10);
OUT.src = 'Google';
fs.writeFileSync('public/ratings.json', JSON.stringify(OUT));
console.log('Google free allowance used', usage());
console.log(`pins ${pins.length} · looser matches ${loose} · third-pass matches ${third} · types read ${typed} · newly matched ${matched} · no match ${missed} · ratings refreshed ${got} · rated total ${Object.keys(OUT.spots).length} · Google says closed ${Object.keys(OUT.closed || {}).length}`);
