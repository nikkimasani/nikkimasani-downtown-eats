// Builds public/parking.json: the closest public parking to every pin, from OpenStreetMap parking lots and garages,
// plus hand-written notes from data/parking-notes.json (valet, lots that fill up, validation).
// Run: node scripts/parking.mjs   (Node 20+, no dependencies). Data © OpenStreetMap contributors, ODbL.
// Keeps the last good download in data/parking-osm.json for when Overpass is down.
import fs from 'node:fs';
const P = JSON.parse(fs.readFileSync('public/places.json', 'utf8')).places;
const O = JSON.parse(fs.readFileSync('public/overrides.json', 'utf8')).spots || {};
const num = (a) => ((a || '').match(/^\d+/) || [''])[0];
const pins = [];
for (const p of P) {
  const o = { ...(p.official || {}), ...(O[p.name + '|' + num(p.address)] || O[p.name] || {}) };
  if (o.lat != null && o.lng != null) pins.push({ k: p.name + '|' + num(p.address), name: p.name, lat: +o.lat, lng: +o.lng });
}
// ask Overpass only about the ~1 km cells that have pins in them, padded by ~450 m
const cells = new Set(pins.map((p) => Math.floor(p.lat * 100) + ',' + Math.floor(p.lng * 100)));
const pad = 0.0045, boxes = [...cells].map((c) => { const [a, b] = c.split(',').map(Number); return [a / 100 - pad, b / 100 - pad, (a + 1) / 100 + pad, (b + 1) / 100 + pad].map((x) => +x.toFixed(4)); });
const Q = `[out:json][timeout:170];(${boxes.map((b) => `nwr["amenity"="parking"](${b.join(',')});`).join('')});out center tags;`;
const EP = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://overpass.private.coffee/api/interpreter'];
let lots = null;
for (let round = 0; round < (process.env.NO_NET ? 0 : 3) && !lots; round++) for (const ep of EP) {
  if (lots) break; if (round) await new Promise((r) => setTimeout(r, 15000));
  try {
    const r = await fetch(ep, { method: 'POST', body: 'data=' + encodeURIComponent(Q), headers: { 'content-type': 'application/x-www-form-urlencoded', 'user-agent': 'downtown-eats (personal dining map)' }, signal: AbortSignal.timeout(180000) });
    if (r.ok) { const j = await r.json(); if (j.elements?.length > 50) lots = j.elements.map((e) => { const t = e.tags || {}; return { lat: +(e.lat ?? e.center?.lat).toFixed(6), lng: +(e.lon ?? e.center?.lon).toFixed(6), p: t.parking || '', a: t.access || '', f: t.fee || '', n: t.name || t.operator || '' }; }).filter((l) => l.lat && l.lng); }
    else console.error(ep, r.status);
  } catch (e) { console.error(ep, e.message); }
}
if (lots) fs.writeFileSync('data/parking-osm.json', JSON.stringify({ updated: new Date().toISOString(), lots }));
else { try { lots = JSON.parse(fs.readFileSync('data/parking-osm.json', 'utf8')).lots; console.error('Overpass unavailable; using the saved data/parking-osm.json'); } catch { console.error('no parking data'); lots = []; } }

const closed = /^(private|no|permit|residents?|employees?|staff|delivery|agricultural|forestry|military)$/;
const kindOf = (l) => (/^(multi-storey|underground|rooftop)$/.test(l.p) ? 'garage' : /^(street_side|lane|on_street)$/.test(l.p) ? 'street' : 'lot');
const feeOf = (l) => (/^(yes|paid)$/.test(l.f) ? 'paid' : l.f === 'no' ? 'free' : '');
const dist = (a, b) => { const x = (b.lng - a.lng) * Math.cos(a.lat * Math.PI / 180) * 111320, y = (b.lat - a.lat) * 110540; return Math.round(Math.hypot(x, y)); };
// bucket the lots by ~1 km cell so each pin only looks at its neighbours
const grid = new Map();
for (const l of lots) for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const k = (Math.floor(l.lat * 100) + i) + ',' + (Math.floor(l.lng * 100) + j); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(l); }
let notes = {}; try { notes = JSON.parse(fs.readFileSync('data/parking-notes.json', 'utf8')).notes || {}; } catch {}
const out = { updated: new Date().toISOString().slice(0, 10), src: 'OpenStreetMap contributors (ODbL), plus notes from venue listings', spots: {} };
let found = 0;
for (const p of pins) {
  const near = (grid.get(Math.floor(p.lat * 100) + ',' + Math.floor(p.lng * 100)) || []).map((l) => ({ l, d: dist(p, l) }))
    .filter(({ l, d }) => d <= 450 && !closed.test(l.a) && (l.a !== 'customers' || d <= 60)).sort((a, b) => a.d - b.d);
  const opts = [];
  const pick = (x) => { if (!x || opts.some((o) => o.l === x.l)) return; opts.push(x); };
  pick(near.find(({ l, d }) => l.a === 'customers' && d <= 60));   // the venue's own lot
  pick(near.find(({ l }) => l.a !== 'customers' && kindOf(l) !== 'street'));   // the closest public lot or garage
  pick(near.find(({ l }) => l.a !== 'customers' && kindOf(l) === 'garage'));   // the closest garage, if that wasn't one
  if (!opts.length) pick(near.find(({ l }) => kindOf(l) === 'street'));          // street parking, only when there's nothing else
  const rec = opts.slice(0, 2).map(({ l, d }) => { const r = { k: l.a === 'customers' ? 'own' : kindOf(l), d }; const f = feeOf(l); if (f) r.f = f; if (l.n && l.n.length < 40) r.n = l.n; return r; });
  const note = notes[p.k] || notes[p.name];
  if (!rec.length && !note) continue;
  out.spots[p.k] = note ? { o: rec, note } : { o: rec };
  if (rec.length) found++;
}
fs.writeFileSync('public/parking.json', JSON.stringify(out));
console.log('lots', lots.length, 'pins', pins.length, 'with parking nearby', found, 'notes', Object.keys(notes).length);
