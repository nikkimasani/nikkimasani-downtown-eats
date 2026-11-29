// Builds public/outdoor.json: which pins have a patio, a rooftop, or welcome dogs.
// Sources: OpenStreetMap tags (outdoor_seating, dog) plus hand-collected rooftop and dog-friendly guides in data/outdoor-curated.json.
import fs from 'node:fs';
const snorm = (s) => String(s || '').toLowerCase().replace(/[’']/g, '').replace(/&/g, 'and').replace(/^the/, '').replace(/[^a-z0-9]/g, '');
const names = [...new Set(JSON.parse(fs.readFileSync('public/places.json')).places.map((p) => p.name))];
const byN = new Map(); for (const n of names) { const k = snorm(n); if (!byN.has(k)) byN.set(k, []); byN.get(k).push(n); }
const out = { updated: new Date().toISOString().slice(0, 10), src: {}, patio: [], rooftop: [], dog: [] }, misses = {};
const add = (k, n) => { if (!out[k].includes(n)) out[k].push(n); };
// match a guide name to pins: exact, or the pin's name starts with the guide name ("Barnaby's" → "Barnaby's Cafe Heights")
const match = (g) => { const k = snorm(g); if (k.length < 4) return []; const hit = byN.get(k) || []; if (hit.length) return hit; return k.length >= 6 ? names.filter((n) => snorm(n).startsWith(k)) : []; };
const C = JSON.parse(fs.readFileSync('data/outdoor-curated.json'));
for (const k of ['rooftop', 'dog', 'patio'].filter((k) => C[k])) { out.src[k] = out.src[k] || C[k].src; misses[k] = []; for (const g of C[k].names) { const m = match(g); m.forEach((n) => add(k, n)); if (!m.length) misses[k].push(g); } }
// OpenStreetMap: only use a tag when the name is unique on the map, so one chain location doesn't tag them all
try {
  const P = JSON.parse(fs.readFileSync('public/osm-pois.json')).pois, cnt = {};
  for (const p of P) { const k = snorm(p.t?.name); cnt[k] = (cnt[k] || 0) + 1; }
  for (const p of P) { const t = p.t || {}, k = snorm(t.name), hit = byN.get(k); if (!hit || hit.length > 1 || cnt[k] > 1) continue;
    if (/^(yes|only|patio|terrace|garden|pavement)$/.test(t.outdoor_seating || '') || t.beer_garden === 'yes') add('patio', hit[0]);
    if (/^(yes|outside|leashed)$/.test(t.dog || '')) add('dog', hit[0]);
    if (/rooftop/i.test(t.name) || /roof/.test(t.outdoor_seating || '')) add('rooftop', hit[0]); }
  out.src.patio = 'OpenStreetMap contributors (outdoor seating tags) plus every rooftop and dog-friendly spot';
} catch {}
for (const n of [...out.rooftop, ...out.dog]) add('patio', n);   // a rooftop or a dog-friendly patio is a patio too
for (const k of ['patio', 'rooftop', 'dog']) out[k].sort();
fs.writeFileSync('public/outdoor.json', JSON.stringify(out));
console.log('patio', out.patio.length, 'rooftop', out.rooftop.length, 'dog', out.dog.length); console.log('not on the map:', JSON.stringify(misses));
