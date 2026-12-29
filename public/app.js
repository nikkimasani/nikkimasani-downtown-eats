const APP_V = 'de-v132';   // keep in step with V in sw.js (scripts/bump.sh does both)
import { houstonNow, openState, parseHours, fmt } from './hours.js';
import { CityMap, styleFor, parseStreetQuery } from './map.js';

const $ = (s) => document.querySelector(s);
const store = { get(k, d) { try { const v = localStorage.getItem('dte_' + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem('dte_' + k, JSON.stringify(v)); } catch (e) {} } };
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const $$ = (n) => '$'.repeat(n);
const PRICE_TXT = { 1: 'under $15', 2: '$15–30', 3: '$30–60', 4: '$60+' };   // per person, food before drinks
const q = encodeURIComponent;
// app theme: follows the phone by default; the header button cycles Auto → Light → Dark
const THEMES = ['auto', 'light', 'dark'], THEME_ICON = { auto: '🌓', light: '☀️', dark: '🌙' };
function applyTheme(t) { const h = document.documentElement; if (t === 'auto') delete h.dataset.theme; else h.dataset.theme = t; const b = document.querySelector('#themeBtn'); if (b) { b.textContent = THEME_ICON[t]; b.title = 'Theme: ' + t; }
  const dark = t === 'dark' || (t === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches); document.querySelector('meta[name=theme-color]')?.setAttribute('content', h.classList.contains('new-year') ? (dark ? '#0b142a' : '#faf7ef') : dark ? '#1c0910' : '#fff5dc'); }
let THEME = (() => { try { return localStorage.getItem('theme') || 'auto'; } catch (e) { return 'auto'; } })(); applyTheme(THEME);
document.addEventListener('click', (e) => { if (e.target.id !== 'themeBtn') return; THEME = THEMES[(THEMES.indexOf(THEME) + 1) % 3]; try { localStorage.setItem('theme', THEME); } catch (_) {} applyTheme(THEME); toast(THEME === 'auto' ? '🌓 Theme follows your phone' : THEME === 'dark' ? '🌙 Dark theme' : '☀️ Light theme'); });
// bigger text for easier reading: the header "A" button steps 100% → 115% → 130%
const ZOOMS = [1, 1.15, 1.3]; let ZOOM = +(store.get('zoom', 1)); const applyZoom = () => { document.documentElement.style.setProperty('--zoom', ZOOM); const b = document.querySelector('#textBtn'); if (b) b.setAttribute('aria-label', `Text size ${Math.round(ZOOM * 100)}%`); }; applyZoom();
document.addEventListener('click', (e) => { if (e.target.id !== 'textBtn') return; ZOOM = ZOOMS[(ZOOMS.indexOf(ZOOM) + 1) % ZOOMS.length] || 1; store.set('zoom', ZOOM); applyZoom(); toast(`Text ${Math.round(ZOOM * 100)}%`); });
const buzz = (p = 10) => { try { navigator.vibrate?.(p); } catch (e) {} };   // a light tap on phones that support it
const toast = (m) => { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(t._); t._ = setTimeout(() => t.classList.remove('on'), 2200); };

let HFIX = store.get('hoursFix', {}), GEO_P = null, GEO_READY = false;
let HOLH = { days: {} }, NOTES = {};   // holiday hours, hand-written descriptions
let DATA = [], FOOD = [], HH = { spots: {} }, META = {}, HCHK = {}, EVENTS = [];
const MOODS = [
  { k: 'quick', e: '⚡', l: 'Quick bite' }, { k: 'healthy', e: '🥗', l: 'Light & healthy' }, { k: 'comfort', e: '🍔', l: 'Comfort food' },
  { k: 'spicy', e: '🌶️', l: 'Spicy' }, { k: 'adventurous', e: '🧭', l: 'Adventurous' }, { k: 'date', e: '🕯️', l: 'Date night' },
  { k: 'client', e: '💼', l: 'Client / work' }, { k: 'upscale', e: '🥩', l: 'Treat myself' }, { k: 'drinks', e: '🍸', l: 'Drinks too' },
  { k: 'girls', e: '💃', l: "Girls' night" }, { k: 'group', e: '👯', l: 'Group outing' }, { k: 'sweet', e: '🍰', l: 'Something sweet' }, { k: 'caffeine', e: '☕', l: 'Coffee fix' },
  { k: 'sports', e: '⚾', l: 'Game day' }, { k: 'veg', e: '🌱', l: 'Veg-friendly' }];
const MEALS = ['Any', 'Breakfast', 'Brunch', 'Lunch', 'Dinner', 'Happy Hour', 'Late Night'];
const BUDGET = [{ k: 0, l: 'Any' }, { k: 1, l: 'Under $15' }, { k: 2, l: 'Under $30' }, { k: 3, l: 'Under $60' }];
const EXTRAS = [{ k: 'open', l: '🟢 Open now' }, { k: 'tunnel', l: '🚇 In the tunnels' }, { k: 'street', l: '🏙️ Street level' }, { k: 'Patio', l: '☀️ Patio' }, { k: 'Rooftop', l: '🏙️ Rooftop' }, { k: 'Pet Friendly', l: '🐶 Dog friendly' }, { k: 'Food Hall', l: '🏛️ Food hall' }, { k: 'Full Service', l: '🍽️ Sit-down' }, { k: 'notfav', l: '🆕 Somewhere new' }, { k: 'nohours', l: '🕒 Missing hours' }, { k: 'nogoogle', l: '🔎 No Google match' }];
// neighbourhoods, as lat/lng boxes [south, west, north, east]; the first box a spot falls in wins
const AREAS = [
  { k: 'downtown', l: 'Central downtown', e: '🏙️', b: [29.7480, -95.3745, 29.7672, -95.3580] },
  { k: 'warehouse', l: 'Warehouse District', e: '🏭', b: [29.7640, -95.3640, 29.7745, -95.3478] },
  { k: 'eado', l: 'EaDo', e: '⚽', b: [29.7380, -95.3610, 29.7610, -95.3420] },
  { k: 'eastend', l: 'East End', e: '🌮', b: [29.7370, -95.3420, 29.7605, -95.3080] },
  { k: 'eastriver', l: 'East River', e: '⛳', b: [29.7605, -95.3478, 29.7745, -95.3180] },
  { k: 'washington', l: 'Washington Ave, Sixth Ward & Sawyer Yards', e: '🎨', b: [29.7620, -95.4250, 29.7745, -95.3640] },
  { k: 'fourthward', l: 'Fourth Ward', e: '🕊️', b: [29.7545, -95.3890, 29.7605, -95.3745] },
  { k: 'allen', l: 'Allen Pkwy & Regent Square', e: '🌳', b: [29.7530, -95.4140, 29.7650, -95.3745] },
  { k: 'midtown', l: 'Midtown', e: '🍸', b: [29.7300, -95.3900, 29.7525, -95.3610] },
  { k: 'heights', l: 'The Heights', e: '🏡', b: [29.7745, -95.4330, 29.8100, -95.3700] },
  { k: 'montrose', l: 'Montrose', e: '🎭', b: [29.7330, -95.4100, 29.7530, -95.3890] },
  { k: 'museum', l: 'Museum District & Hermann Park', e: '🏛️', b: [29.7080, -95.4050, 29.7330, -95.3800] },
  { k: 'thirdward', l: 'Third Ward & Almeda', e: '🎓', b: [29.7050, -95.3800, 29.7400, -95.3350] },
  { k: 'upperkirby', l: 'Upper Kirby & River Oaks', e: '🌿', b: [29.7200, -95.4450, 29.7620, -95.4100] },
  { k: 'uptown', l: 'Uptown, Galleria & Post Oak', e: '🛍️', b: [29.7250, -95.4800, 29.7700, -95.4450] },
  { k: 'ricevillage', l: 'Rice Village & West U', e: '🛒', b: [29.7080, -95.4300, 29.7200, -95.4050] },
  { k: 'bellaire', l: 'Bellaire', e: '🌼', b: [29.6900, -95.4950, 29.7200, -95.4300] },
  { k: 'meyerland', l: 'Meyerland', e: '🏘️', b: [29.6450, -95.4950, 29.6900, -95.4300] },
  { k: 'medcenter', l: 'Medical Center & NRG', e: '🏥', b: [29.6750, -95.4300, 29.7080, -95.3800] },
  { k: 'northside', l: 'Near Northside', e: '🚋', b: [29.7745, -95.3700, 29.8080, -95.3300] },
  { k: 'fifthward', l: 'Fifth Ward & Denver Harbor', e: '🎺', b: [29.7745, -95.3300, 29.8060, -95.2680] },
  { k: 'magnolia', l: 'Magnolia Park & Harrisburg', e: '⚓', b: [29.7100, -95.3080, 29.7745, -95.2680] },
  { k: 'gulfgate', l: 'Gulfgate & Pecan Park', e: '🌮', b: [29.6900, -95.3350, 29.7370, -95.3080] },
  { k: 'macgregor', l: 'MacGregor & Riverside Terrace', e: '🌳', b: [29.6800, -95.3800, 29.7050, -95.3350] },
  { k: 'memorial', l: 'Memorial Park & Rice Military', e: '🏃', b: [29.7620, -95.4570, 29.7900, -95.4250] },
  { k: 'timbergrove', l: 'Timbergrove & Lazybrook', e: '🌲', b: [29.7900, -95.4570, 29.8100, -95.4330] },
  // Beyond the Loop: listed, but not drawn on the 3D map (no box; places carry r.beyond = key)
  { k: 'energy', l: 'Energy Corridor', e: '🛢️', beyond: true },
  { k: 'memorialcity', l: 'Memorial City & CityCentre', e: '🛍️', beyond: true },
  { k: 'westchase', l: 'Westchase & Westheimer West', e: '🏢', beyond: true },
  { k: 'chinatown', l: 'Chinatown & Bellaire Blvd', e: '🥢', beyond: true },
  { k: 'springbranch', l: 'Spring Branch', e: '🌳', beyond: true },
];
const MAP_AREAS = AREAS.filter((a) => !a.beyond);
// 'any' means inside the Loop; 'beyond' means any Beyond-the-Loop area
const areaOk = (r, k, includeBeyond) => (k === 'any' || !k) ? (includeBeyond || !r.beyond) : k === 'beyond' ? !!r.beyond : areaOf(r) === k;
const inGrid = (r) => { let c = null; try { c = city; } catch (e) { return null; } if (!c?.avenues) return null; const [x, y] = city.proj(r.lat, r.lng), A = city.avenues.map((a) => a.x), C = city.cross.map((c) => c.y); return x >= Math.min(...A) && x <= Math.max(...A) && y >= Math.min(...C) && y <= Math.max(...C); };
const areaOf = (r) => { if (r.beyond) return r.beyond; if (r.lat == null) return null; if (r._area !== undefined && r._areaK === r.lat + r.lng) return r._area; const g = inGrid(r); const v = g ? 'downtown' : areaBox(r, g === null); if (g !== null) { r._area = v; r._areaK = r.lat + r.lng; } return v; };
// US-59 is the line between downtown and EaDo / Midtown; the convention-center blocks (GRB, Avenida, Discovery Green hotels) sit just inside it
const DT_EDGE = [29.7522, -95.3600, 29.7600, -95.3557], DT_EDGE2 = [29.7625, -95.3745, 29.7672, -95.3645];   // edge 2: the bayou-front strip (Downtown Aquarium, Allen's Landing)
// Spur 527 / Bagby St is the real line between Midtown and Montrose: the Midtown box is drawn generously, so anything west of the spur is Montrose
const SPUR527 = [[29.7300, -95.3885], [29.7343, -95.3851], [29.7377, -95.3819], [29.7441, -95.3814], [29.7458, -95.3815], [29.7477, -95.3812], [29.7487, -95.3805], [29.7496, -95.3800], [29.7530, -95.3790]]; // south of Westheimer: the spur; north of it: just west of Bagby St
const westOfSpur = (lat, lng) => { for (let i = 1; i < SPUR527.length; i++) { const [a0, b0] = SPUR527[i - 1], [a1, b1] = SPUR527[i]; if (lat >= a0 && lat <= a1) return lng < b0 + (b1 - b0) * ((lat - a0) / (a1 - a0)); } return false; };
const areaBox = (r, useDowntownBox) => { const k = areaBox0(r, useDowntownBox); return k === 'midtown' && westOfSpur(r.lat, r.lng) ? 'montrose' : k; };
const areaBox0 = (r, useDowntownBox) => { for (const [s0, w0, n0, e0] of [DT_EDGE, DT_EDGE2]) if (r.lat >= s0 && r.lat <= n0 && r.lng >= w0 && r.lng <= e0) return 'downtown'; for (const a of MAP_AREAS) { if (a.k === 'downtown' && !useDowntownBox) continue; const [s0, w0, n0, e0] = a.b; if (r.lat >= s0 && r.lat <= n0 && r.lng >= w0 && r.lng <= e0) return a.k; } return null; };
const areaTag = (r) => { const a = AREAS.find((x) => x.k === areaOf(r)); return a ? `${a.e} ${a.l.split(/,| &/)[0]}` : ''; };
const AREA_OPTS = [{ k: 'any', l: '📍 Anywhere' }, ...MAP_AREAS.map((a) => ({ k: a.k, l: `${a.e} ${a.l}` })), { k: 'beyond', l: '🚗 Beyond the Loop (all)' }, ...AREAS.filter((a) => a.beyond).map((a) => ({ k: a.k, l: `${a.e} ${a.l}` }))];
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const todayName = () => DAYS[(houstonNow().getDay() + 6) % 7];
const st = { moods: new Set(store.get('moods', [])), meal: store.get('meal', 'Any'), budget: store.get('budget', 0), extras: new Set(store.get('extras', [])), area: store.get('area', 'any') };
let favs = new Set(store.get('favs', [])), visits = store.get('visits', {});
const placeKey=r=>JSON.stringify([r.name,r.address]);
const branches=new Map();
const locate=k=>branches.get(k) || DATA.find(r=>r.name===k);
const pinOnly=r=>/^Houston,? TX$/i.test(r.address||'') || !r.address;
const destination=r=>pinOnly(r)&&r.lat&&r.lng ? r.lat+','+r.lng : r.name+' '+r.address;
const shortAddr=r=>pinOnly(r)? (r.lat&&r.lng?'Map pin · '+Number(r.lat).toFixed(4)+', '+Number(r.lng).toFixed(4):'Address unavailable') : r.address.replace(', Houston, TX','');
const branchLabel=r=>r.name+' · '+shortAddr(r);
const sharedKey=r=>encodeURIComponent(placeKey(r));
function decodeLink(v){try{return decodeURIComponent(v)}catch{return ''}}
function pollOptions(v){
 const s=decodeLink(v);
 try{const keys=JSON.parse(s); if(Array.isArray(keys))return keys.map(locate).filter(Boolean)}catch{}
 return s.split('|').map(locate).filter(Boolean);
}
const savedHours=r=>HFIX[placeKey(r)] || (!r.multiple && HFIX[r.name]);
function applyHours(r){
 const h=savedHours(r);
 if(h){r.hours=h;r.corrected='your fix';}
}
function restoreHours(r){
 delete HFIX[placeKey(r)];if(!r.multiple)delete HFIX[r.name];
 r.hours=r.sourceHours;r.corrected=r.sourceCorrection;r.hoursFrom=null;
 refreshKinds(); _serves.clear(); store.set('hoursFix',HFIX); save(); renderPick();
}

const pref=store.get('placeFeedback',{});
const feedback=r=>pref[placeKey(r)] || '';
const allowed=r=>feedback(r)!=='hide' && !r.soon;
const preference=r=>feedback(r)==='like'?1.6:feedback(r)==='less'?0.25:1;
function refreshStats(){
 const el=$('#hdr .open b');
 if(el)el.textContent=DATA.filter(r=>!r.beyond && !r.soon && isOpen(r)).length;
}
function catalogInfo(){
 const uncertain=DATA.filter(r=>!openLabel(r).known).length;
 const date=META.refreshed?.slice(0,10)||'unknown';
 const hidden=DATA.filter(r=>feedback(r)==='hide');
 return `<details class="card" style="margin:12px 0"><summary>Restaurant data & preferences</summary>
 <p class="meta">Directory refresh ${esc(date)} UTC · ${DATA.length} listings</p>
 <p class="meta">${uncertain} without confirmed hours · ${DATA.filter(pinOnly).length} without street addresses · ${Object.keys(HCHK).length} hours conflicts to review in Explore</p>
 <p class="meta">Automated Google Places updates and paid 3D tiles are off. Ratings are saved snapshots. This app does not track your Google bill.</p>
 <p>Hidden from picks (${hidden.length})</p>
 ${hidden.map(r=>`<button class="chip" data-unhide="${r.id}">Restore ${esc(branchLabel(r))}</button>`).join('')}
 </details>`;
}
function updatePreference(r,value){
 const k=placeKey(r);
 if(!value || pref[k]===value)delete pref[k];else pref[k]=value;
 store.set('placeFeedback',pref);
 $('#groupOut').replaceChildren();
 if(feedback(r)==='hide'){
   $('#homeRolled').replaceChildren();$('#homeReel').hidden=false;
   if(!$('#pickOut .poll'))$('#pickOut').replaceChildren();
 }
 renderPick();renderHome();renderWeek();
}
document.addEventListener('click',e=>{
 const b=e.target.closest('[data-unhide]');
 if(b)updatePreference(DATA[Number(b.dataset.unhide)],'');
});

const visitCount=r=>visits[placeKey(r)] ?? visits[r.name] ?? 0;
const isSaved=r=>favs.has(placeKey(r)) || favs.has(r.name);
let week = store.get('week', { slot: 'Lunch', days: {} });
let SYNC = store.get('syncKey', null), _syncT = null;
function syncData() { return { v: 1, at: Date.now(), favs: [...favs], visits, log: store.get('log', []), week, diet: store.get('diet', []), office: store.get('office', null), hfix: store.get('hoursFix', {}), mine: MINE, finds: FINDS }; }
function syncSoon() { if (!SYNC) return; clearTimeout(_syncT); _syncT = setTimeout(() => rpc('de_sync_put', { p_key: SYNC, p_data: syncData() }).catch(() => {}), 1500); }
async function syncPull() {
  if (!SYNC) return; try { const d = await rpc('de_sync_get', { p_key: SYNC }); if (!d) { syncSoon(); return; }
    for (const n of d.favs || []) favs.add(n); for (const [n, c] of Object.entries(d.visits || {})) visits[n] = Math.max(visits[n] || 0, c);
    const seen = new Set(LOG.map((x) => x.t + x.n)); for (const x of d.log || []) if (!seen.has(x.t + x.n)) LOG.push(x); LOG.sort((a, b) => a.t - b.t); store.set('log', LOG);
    if (d.week && (d.at || 0) > (store.get('syncAt', 0))) week = d.week; if (d.diet) { DIET = new Set([...DIET, ...d.diet]); store.set('diet', [...DIET]); }
    if (!OFFICE && d.office) { OFFICE = d.office; store.set('office', OFFICE); } Object.assign(HFIX, d.hfix || {}); store.set('hoursFix', HFIX); for (const [k, v] of Object.entries(d.mine || {})) if (!MINE[k] || (v.t || 0) > (MINE[k].t || 0)) MINE[k] = v; store.set('mine', MINE);
    { const have = new Set(FINDS.map((x) => x.t)); for (const x of d.finds || []) if (!have.has(x.t)) FINDS.push(x); store.set('finds', FINDS); } DATA.forEach(applyHours); _serves.clear();
    store.set('syncAt', Date.now()); save(); renderPick(); } catch (e) {}
}
// ---------- small backend (Supabase): live votes, sync across devices, push reminders ----------
const SB = 'https://bazjlrualnmbanmhiuau.supabase.co', SBK = 'sb_publishable_ez3TVctnbFIUHqr_dMOUeQ_5WpsYEHs', VAPID = 'BCJegSVrwj6kYQkAfHScuzrJlWI6srf_3uKYobxu7nZ_u1ozmTSWNpX3zHckkxYVYD61hXbUsm-OxU-Gq0FpX-M';
async function sb(path, opt = {}) { const r = await fetch(SB + '/rest/v1/' + path, { ...opt, headers: { apikey: SBK, 'content-type': 'application/json', ...(opt.headers || {}) } }); if (!r.ok) throw new Error(await r.text()); const t = await r.text(); return t ? JSON.parse(t) : null; }
const rpc = (fn, args) => sb('rpc/' + fn, { method: 'POST', body: JSON.stringify(args) });
const save = () => { store.set('moods', [...st.moods]); store.set('meal', st.meal); store.set('budget', st.budget); store.set('extras', [...st.extras]); store.set('area', st.area); store.set('favs', [...favs]); store.set('visits', visits); store.set('week', week); syncSoon(); };

const hhFor = r => HH.spots[r.name+'|'+((r.address||'').match(/^\d+/)||[''])[0]] || (!r.multiple && HH.spots[r.name]) || null;
// is happy hour on right now? (the "when" text uses the same day/time grammar as opening hours)
// is happy hour on right now? (the "when" text uses the same day/time grammar as opening hours)
// Not on days the place is closed, and never past closing time; "till" is shown as a clock time.
const closedAllDay = (r, d) => { const p = parseHours(r.hours); if (!p || p.always) return false; const day = d.getDay(); return !p.rules.some((x) => !x.closed && x.days.includes(day)); };
const hhNow = (r, d = houstonNow()) => { if(weeklyPaused(d))return null; const h = hhFor(r); if (!h) return null; const s = openState(h.when.replace(/[“”"][^“”"]*[“”"]/g, '').replace(/\(.*?\)/g, ''), d); if (!(s.known && s.open)) return null;
  const o = openState(r.hours, d); if (o.known && !o.open) return null; let end = s.closesAt; if (o.known && o.open && o.closesAt != null && o.closesAt < end) end = o.closesAt;
  return { ...s, end, closesAt: end != null ? fmt(end) : null }; };
const navLinks = (r) => { const w = walkMode(r); const dest = r.lat ? `${r.lat},${r.lng}` : encodeURIComponent(r.address); return { apple: `https://maps.apple.com/?daddr=${dest}&dirflg=${w ? 'w' : 'd'}`, google: `https://www.google.com/maps/dir/?api=1&destination=${dest}&travelmode=${w ? 'walking' : 'driving'}` }; };
let DT = !!store.get('dtMode', false);   // downtown mode: walking directions + walk times for places in the downtown core
const walkMode = (r) => DT && !r.beyond && (r.tunnel || areaOf(r) === 'downtown');
const dirLabel = (r) => (walkMode(r) ? '🧭 Walk there' : '🚗 Directions');
document.addEventListener('click', (e) => { if (!e.target.closest('#dtBtn')) return; DT = !DT; store.set('dtMode', DT); paintDT(); toast(DT ? '🚶 Downtown mode on — walking directions and walk times for downtown spots' : '🚗 Downtown mode off — driving directions'); try { renderPick(); if ($('#v-browse').classList.contains('on')) renderBrowse(); if ($('#v-home').classList.contains('on')) renderHome(); } catch (_) {} });
function paintDT() { const b = document.querySelector('#dtBtn'); if (b) { b.classList.toggle('on', DT); b.setAttribute('aria-pressed', DT); b.title = DT ? 'Downtown mode on: walking directions for downtown spots' : 'Downtown mode off: driving directions'; } }
paintDT();
let USER = null;   // { lat, lng, acc, heading }
let OFFICE = store.get('office', null);   // { name, lat, lng } — walk times start here when your location is off
function walkMinsTo(r) {   // along the street grid, ~80 m a minute
  const U = USER || OFFICE; if (!U || !r.lat || r.beyond) return null; const dy = (r.lat - U.lat) * 110850, dx = (r.lng - U.lng) * 96680, m = (Math.abs(dx) + Math.abs(dy)) * 0.95;
  return m > 4000 ? null : Math.max(1, Math.round(m / 80));
}
function driveMinsTo(r) {   // rough: straight line x1.35 for the street grid, ~30 km/h average, +3 min to park
  const U = USER || OFFICE; if (!U || !r.lat) return null; const dy = (r.lat - U.lat) * 110850, dx = (r.lng - U.lng) * 96680, m = Math.hypot(dx, dy) * 1.35;
  return m > 60000 ? null : Math.max(2, Math.round(m / 500) + 3);
}
// Christmas Eve/Day and New Year's: use the confirmed hours for that date; with none, don't claim a place is open
const HOLI_MD = { '12-24': 'Christmas Eve', '12-25': 'Christmas Day', '12-31': 'New Year’s Eve', '01-01': 'New Year’s Day' };
const holiName = (ymd) => HOLI_MD[String(ymd).slice(5)] || '';
const weeklyPaused = (d) => !!holiName(localYmd(d));   // weekly specials don't run on these dates
function holiHours(r, d) {
  const ymd = localYmd(d), nm = holiName(ymd), m = d.getHours() * 60 + d.getMinutes(); if (!nm || m < 300) return null;
  const e = r.holi?.[ymd];
  if (e?.closed) return { known: true, open: false, label: `Closed ${nm}` };
  if (e && !e.h) return { known: false, open: null, label: `Open ${nm} · call for times`, holi: true };
  if (e) { const s = openState('Daily ' + e.h.replace(/midnight/g, '12am'), d); return s.open ? s : { ...s, label: /tomorrow/.test(s.label) || s.opensAt == null ? `Closed for ${nm}` : `Opens ${fmt(s.opensAt)}` }; }
  const reg = openState(r.hours, d); if (reg.known && !reg.open) return null;
  if (ymd.endsWith('12-25') || (ymd.endsWith('12-24') && m >= 1020)) return { known: false, open: null, label: `${nm} hours not confirmed`, holi: true };
  return null;
}
const hoursAt = (r, d = houstonNow()) => holiHours(r, d) || openState(r.hours, d);
const isOpen = (r, d) => { const s = hoursAt(r, d); return s.known ? s.open : (r.tunnel ? null : null); };
const openLabel = (r) => hoursAt(r);
const links = (r) => ({
  maps: 'https://www.google.com/maps/search/?api=1&query=' + q(destination(r)),
  menu: r.menuUrl || 'https://www.google.com/search?q=' + q(r.name + ' ' + r.address + ' menu'),
  specials: 'https://www.google.com/search?q=' + q(r.name + ' ' + r.address + ' happy hour specials'),
  ig: r.instagram || 'https://www.google.com/search?q=' + q(r.name + ' Houston instagram'),
  reviews: 'https://www.google.com/search?q=' + q(r.name + ' ' + r.address + ' reviews'),
});

// ---------- filtering ----------
// dietary needs stay on across visits; matched from what the listing says (a best guess, so check the menu)
const DIETS = [{ k: 'veg', l: '🌱 Vegetarian', re: /vegetarian|veggie|vegan|plant[- ]based/i }, { k: 'vegan', l: '🥦 Vegan', re: /vegan|plant-based/i }, { k: 'gf', l: '🌾 Gluten-free', re: /gluten[- ]?free/i }, { k: 'halal', l: '☪️ Halal', re: /halal/i }];
let DIET = new Set(store.get('diet', []));
const dietText = (r) => [r.type, r.note, r.tryit, ...(r.cuisines || []), ...(r.vibes || []), ...(r.meals || [])].join(' ');
const dietOk = (r) => [...DIET].every((k) => { const d = DIETS.find((x) => x.k === k); return d && (d.re.test(dietText(r)) || (k === 'veg' && (r.vibes || []).includes('veg'))); });
const MEAL_AT = { Breakfast: 8.5, Brunch: 11.5, Lunch: 12.5, Dinner: 19 };
const _serves = new Map();
function servesAt(r, meal) {   // open at that hour on at least one day this week (unknown hours count as yes)
  const k = r.id + '|' + meal; if (_serves.has(k)) return _serves.get(k);
  const h = MEAL_AT[meal], d = houstonNow(); d.setHours(Math.floor(h), (h % 1) * 60, 0, 0); let ok = false;
  for (let i = 0; i < 7 && !ok; i++) { if (isOpen(r, d) !== false) ok = true; d.setDate(d.getDate() + 1); }
  _serves.set(k, ok); return ok;
}
function matches(r, opt = {}) {
  if (DIET.size && !dietOk(r)) return false;
  const meal = opt.meal ?? st.meal;
  if (meal.includes('|')) { const ms = meal.split('|'), food = ms.filter((m) => MEAL_AT[m] != null); return (food.length ? food : ms).some((m) => matches(r, { ...opt, meal: m })); }   // a meal plus Happy Hour / Late Night: the meal is required, the drinks times only rank (see drinkFit)
  if (meal !== 'Any') {
    if (meal === 'Happy Hour' && hhFor(r)) {/* verified happy hour counts */ }
    else if (r.meals.length && !r.meals.includes(meal)) return false;
    else if (!r.meals.length && ['Breakfast', 'Brunch', 'Late Night', 'Happy Hour'].includes(meal)) return false;
    if (MEAL_AT[meal] != null && (r.food === false || !servesAt(r, meal))) return false;   // a drinks-only bar isn't lunch, and a spot that opens at 4:30 can't do lunch
  }
  if (st.budget && r.price > st.budget) return false;
  if (!st.area.split('|').some((k) => areaOk(r, k, true))) return false;   // several areas picked: any of them
  for (const x of st.extras) {
    if (x === 'tunnel') { if (!r.tunnel) return false; }
    else if (x === 'street') { if (r.tunnel) return false; }
    else if (x === 'open') { if (opt.date === undefined && isOpen(r) !== true) return false; }
    else if (x === 'nohours') { if (openLabel(r).known) return false; }
    else if (x === 'nogoogle') { if (rateFor(r)) return false; }
    else if (x === 'notfav') { if (isSaved(r) || visitCount(r)) return false; }
    else if (!r.meals.includes(x)) return false;
  }
  if (opt.date && isOpen(r, opt.date) !== true) return false;
  return true;
}
// what suits right now: the time of day and the weather outside
let OUTDOOR_SRC = {};
const isPatio = (r) => r.meals.includes('Patio') || /patio|rooftop|terrace|garden|deck/i.test((r.note || '') + ' ' + (r.type || ''));
function timeFit(r, d = houstonNow()) {
  const h = d.getHours() + d.getMinutes() / 60, has = (m) => r.meals.includes(m);
  if (h >= 6 && h < 10.5) return has('Breakfast') || isCoffee(r) ? 1 : -0.5;
  if (h >= 10.5 && h < 14) return (has('Lunch') ? 0.8 : 0) + (r.price <= 2 ? 0.3 : 0);
  if (h >= 14 && h < 16) return isCoffee(r) || /bak|dessert|sweet/i.test(r.type) ? 0.6 : 0;
  if (h >= 16 && h < 19) return hhNow(r, d) ? 1.2 : has('Happy Hour') ? 0.5 : has('Dinner') ? 0.3 : 0;
  if (h >= 19 && h < 22) return has('Dinner') ? 0.8 : 0;
  return has('Late Night') || openLate(r) ? 1 : -0.3;
}
let WX = null;   // { temp °F, rain mm, code } for downtown Houston, from Open-Meteo
const wxWet = () => WX && (WX.rain > 0 || WX.code >= 45 || WX.recent >= 0.1 || WX.soon >= 0.1 || WX.prob >= 40 || (WX.hum >= 92 && WX.cloud >= 90));   // raining, rained in the last 12 h (wet seats), or about to
const wxBad = () => WX && (wxWet() || WX.temp >= 93 || WX.temp <= 45);
const wxNice = () => WX && !wxBad() && WX.temp >= 62 && WX.temp <= 86;
const weatherFit = (r) => !WX ? 0 : wxBad() ? (r.tunnel ? 1 : 0) - (isPatio(r) ? (wxWet() ? 2 : 0.8) : 0) : wxNice() && isPatio(r) ? 0.8 : 0;
const gameLive = (e, d = new Date()) => { const t = Date.parse(e.start); return d.getTime() >= t && d.getTime() < t + 2.75 * 3600e3; };   // an NBA/MLB game runs about 2.5–3 hours
function eventLine(d = new Date()) {   // a home game today: warn about crowds around the venue
  const e = EVENTS.find((x) => { const t = new Date(x.start); return t.toDateString() === d.toDateString() && t.getTime() + 3 * 3600e3 > d.getTime(); }); if (!e) return '';
  if (gameLive(e, d)) return `🔴 ${e.emoji} ${e.team}${e.vs ? ' vs ' + e.vs.replace(/^.* /, '') : ''} on now at ${e.venue} — crowds and traffic until it lets out`;
  const t = new Date(e.start), tm = t.toLocaleTimeString('en-US', { hour: 'numeric', minute: t.getMinutes() ? '2-digit' : undefined, timeZone: 'America/Chicago' }).toLowerCase().replace(' ', '');
  return `${e.emoji} ${e.team}${e.vs ? ' vs ' + e.vs.replace(/^.* /, '') : ''} at ${tm} — busy around ${e.venue}`;
}
function wxLine() {
  if (!WX) return ''; const t = Math.round(WX.temp);
  if (WX.rain > 0 || WX.code >= 51) return `☔ ${t}° and wet — tunnel spots first, patios skipped`;
  if (WX.soon >= 0.1 || WX.prob >= 40) return `🌦️ ${t}° — rain likely soon, patios skipped`;
  if (WX.code >= 45 || (WX.hum >= 92 && WX.cloud >= 90)) return `🌫️ ${t}° — damp out, patios skipped`;
  if (WX.recent >= 0.1) return `🌧️ ${t}° — rained earlier, patios are probably wet, so they're skipped`;
  if (WX.temp >= 93) return `🥵 ${t}° — air-conditioned and tunnel spots first`;
  if (WX.temp <= 45) return `🧥 ${t}° — staying indoors, tunnel spots first`;
  if (wxNice()) return `☀️ ${t}° — patio weather, patios get a boost`;
  return `🌤️ ${t}° downtown`;
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && (!WX || Date.now() - (WX.at || 0) > 600000)) loadWeather(); });
async function loadWeather() {
  try { const j = await (await fetch('https://api.open-meteo.com/v1/forecast?latitude=29.76&longitude=-95.37&current=temperature_2m,precipitation,weather_code,relative_humidity_2m,cloud_cover&hourly=precipitation,precipitation_probability&past_hours=12&forecast_hours=3&temperature_unit=fahrenheit')).json();
    const hp = j.hourly?.precipitation || [], hi = (j.hourly?.time || []).findIndex((x) => x >= j.current.time), cut = hi < 0 ? Math.max(0, hp.length - 3) : hi, sum = (a) => a.reduce((x, y) => x + (y || 0), 0);
    WX = { temp: j.current.temperature_2m, rain: j.current.precipitation, code: j.current.weather_code, recent: sum(hp.slice(0, cut)), soon: sum(hp.slice(cut)), prob: Math.max(0, ...(j.hourly?.precipitation_probability || []).slice(cut).map((x) => x || 0)), hum: j.current.relative_humidity_2m, cloud: j.current.cloud_cover, at: Date.now() }; renderPick(); if ($('#v-home')?.classList.contains('on')) renderHome(); if (city) { city.preferTunnel = wxBad(); city.weather = WX; } } catch (e) {}
}
// what you've eaten lately: skip repeats, nudge toward what you haven't had in a while
let LOG = store.get('log', []);   // [{ n: name, t: ms, c: cuisine type, $: spent }]
const daysAgo = (t) => (Date.now() - t) / 864e5;
const kind = (r) => (r.cuisines && r.cuisines[0]) || r.type || '';
function historyFit(r) {
  if (!LOG.length) return 0; let s = 0; const k = kind(r);
  const last = LOG.filter((x) => x.n === r.name && (!x.address || x.address===r.address)).map((x) => daysAgo(x.t)).sort((a, b) => a - b)[0];
  if (last != null) s -= last < 3 ? 1.5 : last < 7 ? 0.6 : 0;
  if (LOG.some((x) => x.c === k && daysAgo(x.t) < 4)) s -= 0.5;
  if (k && k === missedKind()) s += 0.7;
  const liked = LOG.filter((x) => x.c === k && daysAgo(x.t) < 90).length; s += Math.min(0.6, liked * 0.15);
  return s;
}
let _missed = null;
function missedKind() {   // a cuisine you eat regularly but haven't had for 2+ weeks
  if (_missed !== null) return _missed; const by = {}; for (const x of LOG) if (x.c) (by[x.c] ||= []).push(daysAgo(x.t));
  const c = Object.entries(by).filter(([, ds]) => ds.length >= 2 && Math.min(...ds) >= 14).sort((a, b) => b[1].length - a[1].length)[0]; return (_missed = c ? c[0] : '');
}
function historyLine() { const k = missedKind(); if (!k) return ''; const d = Math.round(Math.min(...LOG.filter((x) => x.c === k).map((x) => daysAgo(x.t))) / 7); return `💡 You haven't had ${k} in ${d} week${d > 1 ? 's' : ''} — those get a boost`; }
function logVisit(r, spent) {
  visits[placeKey(r)] = visitCount(r) + 1; LOG.push({ n: r.name, address:r.address, t: Date.now(), c: kind(r), $: spent || null }); LOG = LOG.slice(-400); store.set('log', LOG); _missed = null; save();
  buzz(12); toast('Logged — enjoy ' + r.name + '!'); askSpend(r);
}
const NICE = ['date', 'upscale', 'client', 'girls'];
const barFirst = (r) => r.kind === 'bar' || r.kind === 'pubfood' || (r.kind !== 'rest' && r.kind !== 'cafe' && r.night) || /beer garden|bier ?garten|brewery|brewing|taproom|ice ?house|sports bar|wine bar|cocktail bar|lounge|\bpub\b|dive bar|arcade bar|night ?club/i.test(r.type || '');   // dressed-up moods: sit-down food first, not counters or bars
const mealPick = () => { const ms = st.meal === 'Any' ? [] : st.meal.split('|'); return { food: ms.filter((m) => MEAL_AT[m] != null), drink: ms.filter((m) => MEAL_AT[m] == null) }; };
function drinkFit(r) {   // with a meal picked, Happy Hour / Late Night pull matching spots up instead of letting bars in
  const { food, drink } = mealPick(); if (!food.length) return 0;
  let s = barFirst(r) ? -2 : 0;   // a meal was asked for: bar-first places sink
  if (drink.includes('Happy Hour') && (hhFor(r) || r.meals.includes('Happy Hour'))) s += 1.5;
  if (drink.includes('Late Night') && r.meals.includes('Late Night')) s += 1;
  return s;
}
function score(r) {
  const eatDrink = st.moods.has('drinks') && mealPick().food.length > 0;   // a meal AND drinks: a restaurant with a good bar, not a bar that happens to serve fries
  if (eatDrink && r.kind === 'bar') return 0.1;
  if (barFirst(r) && !st.moods.has('drinks') && NICE.some((m) => st.moods.has(m)) && mealPick().food.length) return 0.1;   // dinner + date/girls/treat/client: no beer gardens or breweries
  let s = 0; for (const m of st.moods) if (r.vibes.includes(m)) s += 3;
  if (st.moods.has('girls') && (['date', 'upscale', 'group', 'client'].some((v) => r.vibes.includes(v)) || r.price >= 3) && !barFirst(r)) s += 3;
  if (NICE.some((m) => st.moods.has(m))) { if (r.price <= 1) s -= 3; if (r.vibes.includes('quick')) s -= 2; if (barFirst(r) && !st.moods.has('drinks')) s -= 2; if (r.price >= 2) s += 0.5; }
  s += drinkFit(r);
  if (eatDrink) s += r.kind === 'rest' ? (r.hasBar ? 3 : 0.5) : r.kind === 'pubfood' ? -1.5 : 0;
  if (st.moods.has('upscale') && r.price >= 3) s += 1; if (st.moods.has('quick') && r.price <= 1) s += 1;
  if (isSaved(r)) s += 1; if (isOpen(r)) s += 0.5; return Math.max(0.1, s + timeFit(r) * 0.6 + weatherFit(r) * 0.6 + historyFit(r) * 0.6);
}
function ranked(opt) {
  const ms0 = (opt?.meal ?? st.meal).split('|'); const q=opt ? '' : $('#craving').value.trim(), minutes=opt ? 0 : Number($('#breakTime').value);
  const source=q || minutes ? localPicks(q,minutes,st.extras.has('open')).map(x=>x.r) : null;
  const list = (source ?? ((ms0.includes('Happy Hour') && !ms0.some((m) => MEAL_AT[m] != null)) ? DATA : FOOD)).filter((r) => allowed(r) && matches(r, opt));   // happy hour: bars count too
  if (!st.moods.size) {   // no mood picked: open now first, then happy hour, favourites, closest
    const k = (r) => (isOpen(r) === true ? 4 : isOpen(r) === false ? 0 : 2) + (hhNow(r) ? 1.5 : 0) + (isSaved(r) ? 1 : 0) - (walkMinsTo(r) ?? 8) / 40 + timeFit(r) + weatherFit(r) + historyFit(r) + drinkFit(r) + rateFit(r);
    return list.map((r) => [r, 1 + (isOpen(r) ? 0.5 : 0), k(r)]).sort((x, y) => y[2] - x[2] || x[0].name.localeCompare(y[0].name)).map(([r, s]) => [r, s]);
  }
  return list.map((r) => [r, score(r)]).filter((x) => x[1] >= 1).sort((a, b) => b[1] - a[1]);
}

let rolls=store.get('recentRolls',[]);
function rememberPick(r){
 lastPick=placeKey(r);
 rolls=[{k:lastPick,t:Date.now()},...rolls.filter(x=>x.k!==lastPick && Date.now()-x.t<7*86400000)].slice(0,500);
 store.set('recentRolls',rolls);
}
function variedPool(list){
 const cutoff=Date.now()-7*86400000;
 const recent=new Set(rolls.filter(x=>x.t>cutoff).map(x=>x.k));
 for(const x of LOG)if(x.t>cutoff)recent.add(x.address?placeKey({name:x.n,address:x.address}):x.n);
 const fresh=list.filter(([r])=>!recent.has(placeKey(r))&&!recent.has(r.name));
 return fresh.length?fresh:list;
}
function weightedPick(list, avoid = new Set()) {
  list=list.filter(([r])=>allowed(r)).map(([r,s])=>[r,s*preference(r)]); const pool = list.filter(([r]) => !avoid.has(r.name) && !avoid.has(placeKey(r))); const L = variedPool(pool.length ? pool : list); if (!L.length) return null;
  const tot = L.reduce((a, [, s]) => a + s * s, 0); let x = Math.random() * tot;
  for (const [r, s] of L) { x -= s * s; if (x <= 0) return r; } return L[0][0];
}

// ---------- cards ----------
// Google ratings (scripts/ratings.mjs, refreshed monthly); shown with Google attribution
let RATE = {}, SITEH = {};
const rateRaw = (r) => RATE[r.name + '|' + ((r.address || '').match(/^\d+/) || [''])[0]] || null;
const rateFor = (r) => { const g = rateRaw(r); return g && g.r ? g : null; };
const fmtN = (n) => (n >= 1000 ? (n / 1000).toFixed(n >= 10000 ? 0 : 1).replace(/\.0$/, '') + 'K' : String(n));
const rateTag = (r) => { const g = rateFor(r); return g ? `<span class="tag rate" title="Saved Google rating">★ ${g.r.toFixed(1)} <small>(${fmtN(g.n)}) Google${g.at?' · '+esc(g.at):''}</small></span>` : '<span class="tag">☆ No Saved Google rating yet</span>'; };

// ---------- what kind of place is it? Google's place types + one consistent description for every card ----------
const G_BAR = /^(bar|night_club|pub|wine_bar|cocktail_bar|sports_bar|irish_pub|brewery|brewpub|beer_garden|karaoke|hookah_bar|lounge_bar|live_music_venue|comedy_club|dance_hall|bar_stool)$/;
const G_REST = (t) => t === 'restaurant' || /_restaurant$/.test(t) || /^(diner|steak_house|bar_and_grill|gastropub|food_court|buffet|fine_dining)$/.test(t);
const G_CAFE = /^(cafe|coffee_shop|bakery|dessert_shop|ice_cream_shop|donut_shop|tea_house|juice_shop|sandwich_shop|coffee_roastery|chocolate_shop|confectionery|bagel_shop)$/;
const G_LABEL = { restaurant: '', bar_and_grill: 'Bar & Grill', steak_house: 'Steakhouse', fast_food_restaurant: 'Fast Food', meal_takeaway: 'Takeout', night_club: 'Nightclub', coffee_shop: 'Coffee Shop', wine_bar: 'Wine Bar', cocktail_bar: 'Cocktail Bar', sports_bar: 'Sports Bar', irish_pub: 'Irish Pub', lounge_bar: 'Lounge', hamburger_restaurant: 'Burgers', barbecue_restaurant: 'BBQ', brunch_restaurant: 'Brunch', breakfast_restaurant: 'Breakfast', sandwich_shop: 'Sandwiches', ice_cream_shop: 'Ice Cream', donut_shop: 'Donuts', live_music_venue: 'Live Music', american_restaurant: 'American', fine_dining: 'Fine Dining', gastropub: 'Gastropub' };
const gLabel = (t) => (t in G_LABEL ? G_LABEL[t] : t.replace(/_restaurant$/, '').split('_').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' '));
const BARISH_T = /\b(bar|lounge|pub|nightclub|club|saloon|tavern|nightlife|speakeasy|brew)/i, GENERIC_T = /^(restaurant|bar|cafe|café|lounge|coffee|pub|)$/i;
const GENERIC_NOTE = /mixed-beverage|permit\)?\.?$|^from openstreetmap|^on the downtown houston bars|^[\w &'’-]{1,30} restaurant\.$|^(bar|pub|lounge|cocktails|coffee|sports bar|wine bar|nightclub|bar & lounge|cafe|café|restaurant|deli|bakery|food truck|brewery)\.?$/i;
const RATE_URL = (r) => { const g = rateFor(r); return (g && g.u) || ''; };
const canReserve = (r) => (r.kind === 'rest' || r.kind === 'pubfood' || (!r.kind && r.food)) && r.kind !== 'cafe' && (r.price || 2) >= 2 && !/coffee|cafe|café|bakery|deli|food truck|fast|counter|juice|donut|ice cream/i.test(r.type || '');
const hsh = (s) => { let h = 0; for (const ch of String(s)) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return h; };
function blurb(r) {
  const c = GENERIC_T.test((r.type || '').trim()) ? '' : r.type.trim(), lc = (r.type || '').toLowerCase(), n = (a) => a[hsh(r.name) % a.length];
  let t;
  if (r.kind === 'cafe' || /coffee|cafe|café|bakery|tea|donut|dessert|ice cream/.test(lc) && !r.night) t = /bakery|donut|dessert|ice cream/.test(lc) ? n(['Fresh-baked treats and something sweet to go with your coffee.', 'A sweet stop for pastries, coffee and a little treat.']) : n(['Coffee and something sweet in a relaxed spot to catch up.', 'A cozy stop for a good cup and a pastry.', 'Your pick for a coffee break and a quiet corner.']);
  else if (r.kind === 'bar' || r.kind === 'pubfood' || (!r.kind && r.night && !r.food)) {
    if (/nightclub|club/.test(lc)) t = 'Late-night music, dancing and a lively crowd.';
    else if (/sports/.test(lc)) t = n(['Big screens, cold beer and game-day energy.', 'The place to catch the game with a cold one.']);
    else if (/wine/.test(lc)) t = n(['Wine by the glass and a calm spot to talk.', 'A relaxed wine bar for a slow evening.']);
    else if (/brew|taproom|beer/.test(lc)) t = n(['Craft beer and a laid-back taproom feel.', 'Cold pints and an easygoing crowd.']);
    else if (/cocktail/.test(lc)) t = n(['Crafted cocktails in a stylish room.', 'Cocktails made with care and a room worth lingering in.']);
    else if (/rooftop/.test(lc)) t = 'Drinks with a view and a bit of breeze.';
    else if (/pub/.test(lc)) t = n(['A friendly pub for pints and good conversation.', 'Pints, pub-style comfort and an easy-going crowd.']);
    else t = n(['A laid-back spot for drinks after work.', 'Cocktails, cold beer and good company.', 'An easy stop for drinks and a good night out.']);
    if (r.kind === 'pubfood') t += ' Bites available too.';
  } else {
    const bar = r.hasBar, p = r.price || 2;
    if (p >= 3) t = n([`${c ? c + ' dining' : 'Polished dining'} for a special night out${bar ? ', with a full bar to match' : ''}.`, `${c ? c + ' dinner' : 'Dinner'} done right${bar ? ', with a proper bar to start or finish the evening' : ''}.`]);
    else if (p <= 1) t = n([`Casual, easy-on-the-wallet ${c || 'eats'} without the fuss.`, `${c ? c + ' favorites' : 'Quick, friendly eats'}, easy on the budget.`]);
    else t = n([`${c ? c + ' favorites' : 'Good food'} in an easygoing setting${bar ? ', with a full bar for a cocktail or a cold beer' : ''}.`, `${c ? c + ' comfort' : 'Relaxed dining'}${bar ? ' and a bar for cocktails' : ''} — an easy one for dinner.`, `A dependable ${c ? c + ' ' : ''}spot for a relaxed meal${bar ? ' and a drink' : ''}.`]);
  }
  const m = r.meals || [];
  if (r.kind !== 'bar' && isPatio(r)) t += ' Patio seating.'; else if ((r.vibes || []).includes('date') && r.food !== false && !/ pubs?\b/.test(t)) t += ' Date-night friendly.'; else if (m.includes('Late Night')) t += ' Open late.';
  return t;
}
function refreshKinds() {
  if (!DATA.length) return;
  for (const r of DATA) {
    if (r.type0 == null) { r.type0 = r.type || ''; r.note0 = (r.note || '').trim(); }
    const g = typeof RATE === 'object' && RATE ? rateRaw(r) : null;
    if (g) {
      if (g.h && !r.hours) { r.hours = g.h; r.hoursFrom = 'Google'; }   // no listed hours: borrow Google's
      if (g.w && !r.website) r.website = g.w; if (g.ph && !r.phone) r.phone = g.ph;
      if (g.p != null && !r.official) r.price = Math.max(1, Math.min(4, g.p));   // permit-list places had a placeholder price
      const t = g.t || '', ty = g.ty || [];
      if (t) {
        const restT = G_REST(t) || ty.includes('restaurant'), barT = ty.some((x) => G_BAR.test(x) || x === 'bar_and_grill');
        if (G_BAR.test(t)) r.kind = restT || !BARISH_T.test(r.type0) ? 'pubfood' : 'bar';
        else if (G_REST(t)) { r.kind = 'rest'; r.hasBar = barT || t === 'bar_and_grill'; }
        else if (G_CAFE.test(t)) r.kind = 'cafe';
        const L = gLabel(t); if (L && GENERIC_T.test(r.type0.trim()) && r.kind) r.type = L;
      }
    }
    { const sh = SITEH[r.name + '|' + ((r.address || '').match(/^\d+/) || [''])[0]]; if (sh?.h && (!r.hours || r.hoursFrom==='Google')) { r.hours = sh.h; r.hoursFrom = 'their website'; } }
    applyHours(r);
    if (r.kind === 'rest' && !r.hasBar) r.hasBar = !!r.bar || /full bar/i.test(r.note0);
    // meals vs. drinks, night map
    const barish = /\b(bar|lounge|pub|nightclub|club|saloon|tavern|nightlife|speakeasy)\b/i.test(r.type || '');
    const food = (r.meals || []).some((x) => /breakfast|brunch|lunch|dinner|full service|fast casual/i.test(x)) || !(barish || /bars?\b|nightlife|brew/i.test(r.type || ''));   // a steakhouse or diner with no meal tags still serves food
    const barName = /\bbar\b|lounge|tavern|\bpub\b|saloon|moonshin|bottle|cellar|hearsay|speakeasy|club/i.test(r.name);
    const drinksOnly = (r.cuisines || []).length > 0 && r.cuisines.every((c) => /^(bars?|nightlife|bars & nightlife|cocktails|beer|wine|lounge|nightclub|drinks)$/i.test(c)) && /^(drinks|cocktails|beer|wine)?$/i.test((r.tryit || '').trim());
    r.food = food && !drinksOnly;   // serves meals (not just drinks), even when a listing tags a bar 'Lunch'
    r.night = r.bar && (barish || barName || !food);            // night map: bars, lounges, clubs
    if (r.kind === 'bar') { r.food = false; r.night = true; }   // Google says it is a bar, not a restaurant: no breakfast/lunch/dinner picks
    else if (r.kind === 'pubfood') { r.food = true; r.night = true; }
    else if (r.kind === 'rest' || r.kind === 'cafe') { r.food = true; if (/^restaurant & lounge$/i.test(r.type0)) r.night = true; else if (!barName) r.night = false; }
    r.day = true;   // the day map shows every spot (bars too — many open in the afternoon); the night map highlights the bars
    r.note = !r.note0 || GENERIC_NOTE.test(r.note0) ? blurb(r) : r.note0;   // one clear, inviting line on every card
  }
}
const rateFit = (r) => { const g = rateFor(r); if (!g || g.n < 25) return 0; return g.r >= 4.6 ? 0.9 : g.r >= 4.3 ? 0.5 : g.r < 3.6 ? -0.8 : 0; };
// food halls: places sharing a hall's street address get its name as a tag
const HALLS = [[/^411 smith st/i, 'Lyric Market'], [/^409 travis st/i, 'Bravery Chef Hall'], [/^712 main st/i, 'Finn Hall'], [/^800 capitol st/i, 'Understory'], [/^1010 prairie st/i, 'Underground Food Hall'], [/^401 franklin st/i, 'POST Houston'], [/^535[13] w\.? alabama/i, 'Conservatory Galleria']];
const hallOf = (r) => { if (r._hall !== undefined) return r._hall; const a = (r.address || '').trim(); const h = HALLS.find(([re]) => re.test(a)); return (r._hall = h ? h[1] : ''); };
function statusTags(r) {
  const o = openLabel(r), hh = hhFor(r), hn = hhNow(r), w = walkMinsTo(r);
  const hol = HOL?.spots.find(x=>snorm(x.m||x.n)===snorm(r.name) && holidayVenue(x)===r && holidayState(x).on);
  return `${hol ? '<span class="tag">✨ Event today</span>' : ''}${/speakeasy/i.test(r.type||'') ? '<span class="tag hall">🤫 Speakeasy</span>' : ''}${hallOf(r) ? `<span class="tag hall">🍴 ${esc(hallOf(r))}</span>` : ''}${rateTag(r)}${o.known ? `<span class="tag ${o.open ? 'open' : 'closed'}">${esc(o.label)}</span>` : `<span class="tag">🕒 ${o.holi ? esc(o.label) : 'Hours not posted'}</span>`}${popupOn(r) ? `<span class="tag open">✨ ${esc(r.popup.label || 'Pop-up')} · thru ${esc(popupEnd(r))}</span>` : ''}${r.soon ? `<span class="tag soon">🚧 ${esc(r.soon)}</span>` : ''}${hn ? `<span class="tag hh on">🍹 Happy hour now${hn.closesAt ? ' · till ' + esc(hn.closesAt) : ''}</span>` : hh ? '<span class="tag hh">🍹 Happy hour</span>' : ''}${(r.meals || []).includes('Rooftop') ? '<span class="tag out">🏙️ Rooftop</span>' : (r.meals || []).includes('Patio') ? '<span class="tag out">☀️ Patio</span>' : ''}${(r.meals || []).includes('Pet Friendly') ? '<span class="tag out">🐶 Dogs OK</span>' : ''}${visitCount(r) ? `<span class="tag been">✅ Been there${visits[placeKey(r)] > 1 ? ' ×' + visits[placeKey(r)] : ''}</span>` : ''}${(() => { if (walkMode(r) && w != null) return ''; const dm = driveMinsTo(r); return dm != null ? `<span class="tag">🚗 ${dm} min</span>` : ''; })()}${DT && w != null ? `<span class="tag">🚶 ${w} min</span>` : ''}${r.tunnel ? `<span class="tag t">🚇 ${esc(r.tunnel)}</span>` : ''}`;
}
const tile = (r) => `<span class="ctile" style="--tc:${styleFor(r).color || '#e8590c'}">${styleFor(r).emoji}</span>`;
// where a place sits on the street grid: nearest corner + a tiny block map (needs the city model, built in the background)
let SPOTOF = null;
function gridSpot(r) {
  if (!city || !city.spots) return null; if (!SPOTOF) { SPOTOF = new Map(); for (const s of city.spots) for (const p of s.places) SPOTOF.set(p.id, s); }
  const s = SPOTOF.get(r.id); if (!s) return null; const A = city.avenues, C = city.cross, [i, j] = city.cellIdx(s.x, s.y);
  if (i < 1 || j < 1 || i >= A.length || j >= C.length) return null;
  const fx = (s.x - A[i - 1].x) / (A[i].x - A[i - 1].x), fy = (s.y - C[j - 1].y) / (C[j].y - C[j - 1].y);
  return { fx, fy, av: fx < 0.5 ? A[i - 1].n : A[i].n, cr: fy < 0.5 ? C[j - 1].n : C[j].n, avs: [A[i - 1].n, A[i].n], crs: [C[j - 1].n, C[j].n] };
}
function miniMap(r) {
  const g = gridSpot(r); if (!g) return '';
  const c = styleFor(r).color || '#e8590c', px = 14 + g.fx * 36, py = 14 + g.fy * 36;
  return `<svg class="mini" viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" rx="12" fill="var(--mini-bg)"/>
    <g fill="var(--mini-road)"><rect x="0" y="6" width="64" height="7"/><rect x="0" y="51" width="64" height="7"/><rect x="6" y="0" width="7" height="64"/><rect x="51" y="0" width="7" height="64"/></g>
    <rect x="14" y="14" width="36" height="36" rx="3" fill="var(--mini-block)"/>${r.tunnel ? '<rect x="14" y="30" width="36" height="4" rx="2" fill="#20c997" opacity=".55"/>' : ''}
    <circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="6.5" fill="${c}" stroke="#fff" stroke-width="2.5"/></svg>`;
}
const cornerTxt = (r) => { const g = gridSpot(r); if (g) return `${g.av} & ${g.cr}`; const sp = SPOTOF?.get(r.id); return sp?.offGrid ? `${(r.address || '').split(',')[0]} · Warehouse District` : ''; };
function card(r, hero, map) {
  return `<div class="card tap ${hero ? 'hero spin' : ''}" data-open="${r.id}">
  <div class="cact"><button class="fav" data-fav="${r.id}" title="Favorite" aria-label="${isSaved(r) ? 'Remove ' + esc(r.name) + ' from favorites' : 'Save ' + esc(r.name) + ' to favorites'}">${isSaved(r) ? '♥' : '♡'}</button>
  ${hero ? '' : `<button class="cdir" data-dir="${r.id}" aria-label="${walkMode(r) ? 'Walk to' : 'Directions to'} ${esc(r.name)}"><svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 11.5L20 4l-7.5 16-2-6.5z"/></svg></button>`}</div>
  <div class="chead">${tile(r)}<div><h3>${esc(r.name)}</h3>
  <div class="meta mtype">${esc(r.type)} · <span class="price" title="${PRICE_TXT[r.price] || ''} per person">${$$(r.price)}${hero ? " · est. "+(PRICE_TXT[r.price]||"") : ""}</span></div><div class="meta maddr">${esc(shortAddr(r))}</div></div></div>
  ${map && miniMap(r) ? `<div class="locrow">${miniMap(r)}<div>${r.note ? `<p class="note">${esc(r.note)}</p>` : ''}<div class="corner">📍 ${esc(cornerTxt(r))}${r.tunnel ? ' · 🚇 tunnel level' : ''}</div></div></div>` : r.note ? `<p class="note">${esc(r.note)}</p>` : ''}
  ${hero && r.tryit ? `<p class="try">Try: ${esc(r.tryit)}</p>` : ''}
  <div class="tags">${areaTag(r) ? `<span class="tag">${esc(areaTag(r))}</span>` : ''}${statusTags(r)}</div>
  ${hero ? `<button class="open-btn" data-open="${r.id}">Details, hours & specials →</button>` : ''}</div>`;
}
function chipRow(el, items, isOn, onClick, after = renderPick) {
  el.innerHTML = items.map((it, i) => `<button class="chip ${isOn(it) ? 'on' : ''}" data-i="${i}">${esc(it.l ?? it)}</button>`).join('');
  el.onclick = (e) => { const b = e.target.closest('[data-i]'); if (!b) return; onClick(items[b.dataset.i]); save(); after(); };
}

// ---------- Pick ----------
// The match list renders in pages of 30 and keeps going as you scroll, so every match is reachable.
let pickList = [], pickShown = 0;
function morePicks(n) {
  const box = $('#matches'); box.querySelector('.morebar')?.remove();
  const next = pickList.slice(pickShown, pickShown + n); pickShown += next.length;
  box.insertAdjacentHTML('beforeend', next.map(([r]) => card(r)).join(''));
  const left = pickList.length - pickShown;
  if (left > 0) box.insertAdjacentHTML('beforeend', `<div class="morebar"><span class="meta">Showing ${pickShown} of ${pickList.length}</span><button class="btn ghost" data-more="30">Show ${Math.min(30, left)} more</button><button class="btn ghost" data-more="all">Show all ${pickList.length}</button></div>`);
}
$('#matches').addEventListener('click', (e) => { const b = e.target.closest('[data-more]'); if (!b) return; e.stopPropagation(); morePicks(b.dataset.more === 'all' ? 1e9 : 30); });
const moreObs = 'IntersectionObserver' in window ? new IntersectionObserver((es) => { if (es.some((x) => x.isIntersecting) && pickShown < pickList.length && $('#v-pick').classList.contains('on')) morePicks(30); }, { rootMargin: '400px' }) : null;
new MutationObserver(() => { const m = $('#matches .morebar'); if (m && moreObs) { moreObs.disconnect(); moreObs.observe(m); } }).observe($('#matches'), { childList: true });
// tap to add or remove; the 'Any' chip clears the rest; nothing left means 'Any'
function multiPick(cur, x, any) {
  if (x === any) return any;
  const s = new Set(cur === any ? [] : cur.split('|'));
  s.has(x) ? s.delete(x) : s.add(x);
  return s.size ? [...s].join('|') : any;
}
const areaLabel = (k) => (k === 'beyond' ? 'Beyond the Loop' : AREAS.find((a) => a.k === k)?.l || '');
function renderPick() {
  $('#moods').innerHTML = [...MOODS].sort((p, q) => st.moods.has(q.k) - st.moods.has(p.k)).map((m) => `<button data-m="${m.k}" class="${st.moods.has(m.k) ? 'on' : ''}"><b>${m.e}</b>${m.l}</button>`).join('');
  chipRow($('#meal'), MEALS, (x) => (x === 'Any' ? st.meal === 'Any' : st.meal.split('|').includes(x)), (x) => { st.meal = multiPick(st.meal, x, 'Any'); if (st.meal !== 'Any') st.meal = st.meal.split('|').sort((p, q) => MEALS.indexOf(p) - MEALS.indexOf(q)).join('|'); });
  chipRow($('#budget'), BUDGET, (x) => x.k === st.budget, (x) => (st.budget = x.k));
  $('#diet').innerHTML = DIETS.map((d) => `<button class="chip ${DIET.has(d.k) ? 'on' : ''}" data-diet="${d.k}">${d.l}</button>`).join('');
  chipRow($('#area'), AREA_OPTS, (x) => (x.k === 'any' ? st.area === 'any' : st.area.split('|').includes(x.k)), (x) => (st.area = multiPick(st.area, x.k, 'any')));
  chipRow($('#extras'), EXTRAS, (x) => st.extras.has(x.k), (x) => (st.extras.has(x.k) ? st.extras.delete(x.k) : st.extras.add(x.k)));
  const minutes=Number($('#breakTime').value);
  const ex0 = DIET.size ? ` · ${[...DIET].map((k) => DIETS.find((d) => d.k === k).l.split(' ').pop()).join(', ')}` : '';
  const areas = st.area === 'any' ? [] : st.area.split('|');
  const ex = (minutes ? ' · '+minutes+' min round trip' : '') + ex0 + (areas.length ? ` · ${areas.length > 2 ? areas.length + ' areas' : areas.map(areaLabel).join(' + ')}` : ' · Anywhere') + (st.extras.size ? ` · ${st.extras.size} extra${st.extras.size > 1 ? 's' : ''}` : ''); 
  if($('#pickHint'))$('#pickHint').textContent=/\b(?:no|without) pork\b/i.test($('#craving').value)?'Hides listed pork items only. Confirm ingredients with the restaurant.':'Prices are estimates per person before drinks.';
  $('#pickClear').hidden = !($('#craving').value || minutes || st.moods.size || st.meal !== 'Any' || st.budget || DIET.size || st.extras.size || st.area !== 'any');
  const bl = (BUDGET.find((b) => b.k === st.budget) || {}).l; $('#filtSum').textContent = `${!bl || bl === 'Any' ? 'Any budget' : bl}${ex}`;
  const nf = Number(!!minutes) + (st.budget ? 1 : 0) + DIET.size + areas.length + st.extras.size; $('#filtCount').hidden = !nf; $('#filtCount').textContent = nf; $('#filtBox').classList.toggle('active', nf > 0);
  const list = ranked();
  $('#matchCount').textContent = list.length ? `See all ${list.length} matches` : 'No matches';
  if (list.length < 6) $('#matchBox').open = true;
  $('#wxLine').textContent = [wxLine(), eventLine(), historyLine()].filter(Boolean).join('  ·  ');
  pickList = list; pickShown = 0;
  $('#matches').innerHTML = list.length ? '' : (minutes && !USER && !OFFICE ? '<div class="empty">Set your office or enable location to estimate the round trip.</div>' : '<div class="empty">Try fewer keywords or remove a filter.</div>');
  morePicks(30);
  if (list.length < 6) {   // few matches: show what each filter is costing, and the closest spots that just miss
    const have = new Set(list.map(([r]) => r.id)), tries = [];
    const tryWith = (label, set, undo) => { set(); const extra = ranked().filter(([r]) => !have.has(r.id)); undo(); if (extra.length) tries.push({ label, extra }); };
    if (st.budget) { const b = st.budget; tryWith('Any budget', () => (st.budget = 0), () => (st.budget = b)); }
    if (st.meal !== 'Any') { const m = st.meal; tryWith('Any time', () => (st.meal = 'Any'), () => (st.meal = m)); }
    if (st.area !== 'any') { const a = st.area; tryWith('Any area', () => (st.area = 'any'), () => (st.area = a)); }
    if (st.extras.size) { const e = new Set(st.extras); tryWith('No extras', () => st.extras.clear(), () => e.forEach((x) => st.extras.add(x))); }
    if (st.moods.size) { const mo = new Set(st.moods); tryWith('Any mood', () => st.moods.clear(), () => mo.forEach((x) => st.moods.add(x))); }
    if (tries.length) {
      const seen = new Set(), near = []; for (const t of tries.sort((a, b) => a.extra.length - b.extra.length)) for (const [r] of t.extra) if (!seen.has(r.id) && near.length < 6) { seen.add(r.id); near.push(r); }
      $('#matches').insertAdjacentHTML('beforeend', `<div class="nearbox"><h3>Close matches</h3><div class="chips sm">${tries.map((t, i) => `<button class="chip" data-relax="${i}">${t.label} <b>+${t.extra.length}</b></button>`).join('')}</div></div>` + near.map((r) => card(r)).join(''));
      $('#matches').querySelectorAll('[data-relax]').forEach((b) => (b.onclick = (e) => { e.stopPropagation(); const t = tries[+b.dataset.relax].label; if (t === 'Any budget') st.budget = 0; else if (t === 'Any time') st.meal = 'Any'; else if (t === 'No extras') st.extras.clear(); else if (t === 'Any area') st.area = 'any'; else st.moods.clear(); save(); renderPick(); }));
    }
  }
  if (city) city.setHighlight(mapFocus || (mapMatch ? new Set(list.map(([r]) => r.id)) : null));
}
$('#pickClear').onclick = (e) => { e.preventDefault(); e.stopPropagation(); $('#craving').value=''; $('#breakTime').value='0'; $('#pickOut').replaceChildren(); st.moods.clear(); st.meal = 'Any'; st.budget = 0; st.extras.clear(); st.area = 'any'; DIET.clear(); store.set('diet', []); save(); renderPick(); };
$('#diet').onclick = (e) => { const b = e.target.closest('[data-diet]'); if (!b) return; const k = b.dataset.diet; DIET.has(k) ? DIET.delete(k) : DIET.add(k); store.set('diet', [...DIET]); renderPick(); };
$('#moods').onclick = (e) => { const b = e.target.closest('[data-m]'); if (!b) return; const k = b.dataset.m; st.moods.has(k) ? st.moods.delete(k) : st.moods.add(k); save(); renderPick(); };
let lastPick = null;
$('#pickBtn').onclick = () => {
  buzz([6, 30, 6, 30, 14]);
  let pool = ranked();
  const timing = !st.extras.has('nohours') && st.meal==='Any' && !/\b(breakfast|brunch|lunch|dinner|happy hour)\b/i.test($('#craving').value);
  const available=pool.filter(([r])=>isOpen(r)===true);
  if(timing || available.length>=5)pool=available;
  const r = weightedPick(pool, new Set(lastPick ? [lastPick] : []));
  if (!r) { $('#pickOut').innerHTML = '<div class="empty">No matches. Try a different meal time or loosen a filter.</div>'; return; }
  rememberPick(r);
  const estimate = Number($('#breakTime').value) ? '<p class="meta">About '+(walkMinsTo(r)*2+20)+' min including both walks and 20 min to eat</p>' : '';
  $('#pickOut').innerHTML = estimate + card(r, true).replace('hero spin', 'rolled') + `<div class="heroacts"><button id="again"><span>🎲</span>Spin again</button><button id="seeMap">${walkMode(r) ? '<span>🧭</span>Walk there' : '<span>🚗</span>Directions'}</button><button id="going"><span>✅</span>I'm going</button><button id="sharePick"><span>📤</span>Share</button><button id="calPick"><span>📅</span>Calendar</button></div>`;
  $('#sharePick').onclick = () => sharePlace(r);
  $('#calPick').onclick = () => { const d = nextSlot(); downloadIcs('downtown-eats.ics', [{ r, start: d, mins: st.meal.split('|')[0] === 'Happy Hour' ? 90 : 60 }]); };
  $('#again').onclick = () => $('#pickBtn').click();
  $('#seeMap').onclick = () => walkTo(r);
  $('#going').onclick = () => logVisit(r);
  city?.setPick(r.id);
};

// ---------- the roll: three slot reels spin and land on the pick (the app's one bit of automatic motion) ----------
const REEL_POOL = ['🌮', '🍔', '🍣', '🍕', '🍜', '🥩', '🍗', '🥗', '🍤', '🌯', '🍝', '🥟', '🍩', '🍹', '🍺', '☕', '🦞', '🍛'];
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const reelFinals = (r) => [styleFor(r).emoji, AREAS.find((a) => a.k === areaOf(r))?.e || '📍', '$'.repeat(r.price || 1)];
function spinReel(el, finals, done) {
  const slots = [...el.querySelectorAll('.slot')];
  if (calm()) { slots.forEach((s, i) => (s.firstElementChild.innerHTML = `<span>${finals[i]}</span>`)); done && done(); return; }
  el.classList.add('rolling'); let left = slots.length;
  slots.forEach((s, i) => {
    const strip = s.firstElementChild, h = s.clientHeight, n = 9 + i * 3;
    const pool = i === 2 ? ['$', '$$', '$$$', '$$$$'] : i === 1 ? AREAS.map((a) => a.e) : REEL_POOL;
    strip.innerHTML = Array.from({ length: n }, () => `<span>${pool[Math.floor(Math.random() * pool.length)]}</span>`).join('') + `<span>${finals[i]}</span>`;
    strip.style.transition = 'none'; strip.style.transform = 'translateY(0)'; void strip.offsetHeight;
    strip.style.transition = `transform ${0.75 + i * 0.28}s cubic-bezier(.15,.85,.3,1.12)`; strip.style.transform = `translateY(${-n * h}px)`;
    strip.addEventListener('transitionend', () => { strip.style.transition = 'none'; strip.innerHTML = `<span>${finals[i]}</span>`; strip.style.transform = 'translateY(0)'; s.classList.add('land'); setTimeout(() => s.classList.remove('land'), 350); buzz(8); if (--left === 0) { el.classList.remove('rolling'); done && done(); } }, { once: true });
  });
}
function rollReveal(reel, out, r) {
  if (!r || !out.querySelector('.card.hero, .card.rolled')) { reel.hidden = true; return; }
  reel.hidden = false; out.classList.remove('pop'); out.classList.add('pending');
  spinReel(reel, reelFinals(r), () => { out.classList.remove('pending'); void out.offsetWidth; out.classList.add('pop'); });
}
{ const _pick = $('#pickBtn').onclick; $('#pickBtn').onclick = () => { clearInterval(_voteT); _pick(); rollReveal($('#pickReel'), $('#pickOut'), branches.get(lastPick)); }; }

// ---------- home: a calm front door with the roll and a few big doors into the app ----------
const HMEALS = [['Breakfast', '🍳'], ['Lunch', '🥪'], ['Dinner', '🍽️'], ['Drinks', '🍹'], ['Late', '🌙']];
const mealNow = (h = houstonNow().getHours() + houstonNow().getMinutes() / 60) => (h >= 5 && h < 10.5 ? 'Breakfast' : h >= 10.5 && h < 15 ? 'Lunch' : h >= 15 && h < 17.5 ? 'Drinks' : h >= 17.5 && h < 22 ? 'Dinner' : 'Late');
let homeMeal = null;   // null = follow the clock
const mealFit = (r, m) => {
  const ms = r.meals || [];
  if (m === 'Drinks') return !!(hhFor(r) || r.night || ms.includes('Happy Hour'));
  if (m === 'Late') return ms.includes('Late Night');
  if (r.food === false || !r.day) return false;
  if (ms.length && !ms.includes(m)) return false;
  if (!ms.length && m === 'Breakfast') return false;
  if ((m === 'Dinner' || m === 'Lunch') && /donut|doughnut|bakery|patisserie|coffee|caf[eé]$|dessert|ice cream|gelato|juice|smoothie|boba|tea|kolache|sweets/i.test(r.type || '') && !ms.includes(m)) return false;   // a donut shop isn't dinner
  return servesAt(r, m);
};
function homePick() {
  const m = homeMeal || mealNow(), now = m === mealNow(), avoid = new Set(lastPick ? [lastPick] : []);
  const L = DATA.filter((r) => allowed(r) && dietOk(r) && !r.beyond && !r.soon && mealFit(r, m) && (!now || isOpen(r) === true))
    .map((r) => [r, Math.max(0.2, 1 + (now && isOpen(r) ? 1 : 0) + (m === 'Drinks' && hhNow(r) ? 1 : 0) + timeFit(r) * (now ? 1 : 0) + weatherFit(r) * 0.5 + rateFit(r) + (isSaved(r) ? 0.6 : 0))]);
  return weightedPick(L, avoid);
}
function drawHomeMeal() {
  const m = homeMeal || mealNow();
  $('#homeMeal').innerHTML = HMEALS.map(([k, e]) => `<button role="radio" aria-checked="${k === m}" class="${k === m ? 'on' : ''}" data-hm="${k}"><span>${e}</span>${k}</button>`).join('');
  $('#homeRollTxt').textContent = { Breakfast: 'Roll for breakfast', Lunch: 'Roll for lunch', Dinner: 'Roll for dinner', Drinks: 'Roll for drinks', Late: 'Roll for a late bite' }[m];
}
async function renderHome() {
  const h = houstonNow().getHours();
  $('#helloTxt').textContent = h < 4 ? 'Where this late?' : h < 11 ? 'Where for breakfast?' : h < 16 ? 'Where for lunch?' : 'Where tonight?';
  $('#helloSub').textContent = (WX ? wxLine().split(' — ')[0].replace(' downtown', '') + ' · ' : '') + `${DATA.filter((r) => !r.soon && !r.beyond && isOpen(r)).length} places open right now`;
  drawHomeMeal();
  const hh = DATA.filter((r) => !r.beyond && hhNow(r)).length;
  await loadSteak(); const sk = STEAK.nights.filter((x) => x.days.includes(steakToday()) && weeklyOK(x,houstonNow())).length;
  await loadLive(); const lv = LIVE.spots.filter((x) => x.days.includes(steakToday()) && weeklyOK(x,houstonNow())).length;
  await Promise.all([loadWeekly(),loadHoliday(),loadFoodN()]); const fnN = FOODN.spots.filter((x) => x.days.includes(steakToday()) && weeklyOK(x,houstonNow())).length; const tn = hh + sk + fnN + FINDS.filter((x) => x.days.includes(steakToday())).length + lv + HOL.spots.filter(x=>holidayState(x).on).length + WEEK.spots.filter((x) => x.days.includes(steakToday()) && weeklyOK(x,houstonNow())).length;
  const T = [
    ['tonight', '✨', 'Tonight', `${tn} thing${tn === 1 ? '' : 's'} on tonight`, '#e8336a'],
    ...(xmasSeason() ? [['xmas', '✨', localYmd(houstonNow()) <= localYmd(houstonNow()).slice(0, 4) + '-12-25' && localYmd(houstonNow()).slice(5) >= '12-01' ? 'Open for Christmas' : 'Open for New Year’s', `${xmasCount(xmasDates()[0])} confirmed ${holiName(xmasDates()[0])}`, '#b58735']] : []),
    ['nightplan', '🗺️', 'Plan my night', 'Dinner, music, drinks', '#7a1a38'],
    ['night', '🍹', 'Happy hour', hh ? `${hh} on right now` : 'Times for today', '#f4a234'],
    ['steak', '🥩', 'Steak night', sk ? `${sk} tonight` : 'This week’s deals', '#7a1a38'],
    ['deals', '🍕', 'Food nights', fnN ? `${fnN} deal${fnN === 1 ? '' : 's'} tonight` : 'Pizza, tacos, wings', '#f4a234'],
    ...(holidayRows().length ? [['holiday', '✨', 'Holiday bars', 'Dates and times', '#ff7a55']] : []),
    ['live', '🎵', 'Live music', lv ? `${lv} tonight` : 'Weekly nights', '#e8336a'],
    ['fresh', '🆕', 'New spots', 'Recently opened', '#1f5a43'],
    ['ayce', '🍣', 'AYCE', 'Buffets, KBBQ, sushi', '#b8336a'],
    ['coffee', '☕', 'Coffee', 'Cafés to sit', '#8a5a3c'],
    ['brunch', '🍳', 'Brunch', 'Weekend spots', '#f2a33a'],
    ...(typeof wxNice === 'function' && WX && wxNice() ? [['patio', '☀️', 'Patio weather', 'Outdoor spots open now', '#ff7a55']] : []),
  ];
  $('#homeTiles').innerHTML = T.map(([v, e, l, s, c], i) => `<button class="htile${v === 'tonight' ? ' wide' : ''}" data-go="${v}" style="--tc:${c};--i:${i}"><span class="hico">${icon(v) || e}</span><span><b>${l}</b><small>${esc(s)}</small></span></button>`).join('');
  const open = ranked({ meal: 'Any' }).map(([r]) => r).filter((r) => isOpen(r) && !r.beyond).slice(0, 10);
  $('#homeStrip').innerHTML = open.map((r) => `<button class="mini-card" data-open="${r.id}">${tile(r)}<b>${esc(r.name)}</b><small>${$$(r.price)} · ${esc(r.type)}</small></button>`).join('') || '<div class="meta">Nothing open right now — try the Plan tab for later.</div>';
}
$('#homeMeal').onclick = (e) => { const b = e.target.closest('[data-hm]'); if (!b) return; homeMeal = b.dataset.hm; buzz(5); drawHomeMeal(); $('#homeRolled').innerHTML = ''; $('#homeReel').hidden = false; };
$('#homeTiles').onclick = (e) => { const b = e.target.closest('[data-go]'); if (!b) return; buzz(6); const g = b.dataset.go; if (g === 'brunch' || g === 'patio') openColl(g); else show(g); };
$('#homeStrip').onclick = (e) => { const b = e.target.closest('[data-open]'); if (b) openSheet(+b.dataset.open); };
$('#homeRoll').onclick = () => {
  buzz([6, 30, 6]); const r = homePick(), out = $('#homeRolled');
  if (!r) { out.innerHTML = '<div class="empty">Nothing fits that right now. Try another meal.</div>'; return; }
  rememberPick(r);
  out.innerHTML = card(r, false).replace('class="card tap ', 'class="card tap rolled ') + `<div class="row homeacts"><button class="btn ghost sm" id="hAgain">🎲 Roll again</button><button class="btn ghost sm" id="hWalk">${dirLabel(r)}</button><button class="btn ghost sm" id="hShare">📤 Share</button></div>`;
  $('#hAgain').onclick = () => $('#homeRoll').click(); $('#hWalk').onclick = () => walkTo(r); $('#hShare').onclick = () => sharePlace(r);
  rollReveal($('#homeReel'), out, r);
};

// live vote: everyone with the link taps a choice and sees the tally update
let _voteT = null;
async function openVote(id) {
  clearInterval(_voteT); show('pick');
  const draw = async () => { let p, votes; try { [p] = await sb('de_polls?id=eq.' + id + '&select=*'); votes = await sb('de_votes?poll_id=eq.' + id + '&select=voter,choice'); } catch (e) { return; } if (!p) { $('#pickOut').innerHTML = '<div class="empty">That vote link has expired.</div>'; return; }
    const me = store.get('voterName', ''), opts = p.options.map(locate), tally = opts.map((_, i) => votes.filter((v) => v.choice === i)), total = votes.length || 1, mine = votes.find((v) => v.voter === me); 
    if(!opts.length || opts.some(x=>!x)){ $('#pickOut').textContent='A location in this vote is no longer available. Please start a new vote.';clearInterval(_voteT);return; }
    if(document.activeElement?.id==='voterName' || (!me && $('#voterName')?.value))return;
    $('#pickOut').innerHTML = `<div class="card poll"><h3>🗳️ ${esc(p.title || 'Where should we eat?')}</h3><div class="meta">${votes.length} vote${votes.length === 1 ? '' : 's'} so far · updates live${me ? ` · you're “${esc(me)}”` : ''}</div>
      ${me ? '' : `<input id="voterName" class="vname" placeholder="Your name (so friends know who voted)" maxlength="40">`}
      ${opts.map((x, i) => `<button class="pollopt ${mine && mine.choice === i ? 'mine' : ''}" data-v="${i}">${tile(x)}<span><b>${esc(branchLabel(x))}</b><em>${$$(x.price)} · ${esc(x.type)} · ${esc(openLabel(x).label || '')}</em><i class="bar" style="width:${Math.round((tally[i].length / total) * 100)}%"></i><small>${tally[i].length} ${tally[i].length ? '· ' + esc(tally[i].map((v) => v.voter).join(', ')) : ''}</small></span></button>`).join('')}
      <div class="row" style="margin-top:8px"><button class="btn ghost sm" id="voteShare">📤 Share link</button>${votes.length ? `<button class="btn sm" id="voteGo">🧭 Go with the winner</button>` : ''}</div></div>`;
    $('#voteShare').onclick = () => shareText('Where should we eat?', 'Vote for where we eat — results update live', appUrl() + '#vote=' + id);
    if ($('#voteGo')) $('#voteGo').onclick = () => { const w = tally.map((t, i) => [t.length, i]).sort((a, b) => b[0] - a[0])[0][1]; clearInterval(_voteT); walkTo(opts[w]); };
    $('#pickOut').querySelectorAll('[data-v]').forEach((b) => (b.onclick = async () => { let name = store.get('voterName', '') || ($('#voterName')?.value || '').trim(); if (!name) { $('#voterName')?.focus(); toast('Add your name first'); return; } store.set('voterName', name);
      try { await sb('de_votes?on_conflict=poll_id,voter', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates' }, body: JSON.stringify({ poll_id: id, voter: name, choice: +b.dataset.v }) }); buzz(10); draw(); } catch (e) { toast('Vote didn’t go through — try again'); } }));
  };
  await draw(); _voteT = setInterval(() => { if ($('#v-pick').classList.contains('on') && document.visibilityState === 'visible') draw(); else clearInterval(_voteT); }, 5000);
}
// ---------- group pick: everyone adds their mood and budget, it finds one place that works for all ----------
const GMOODS = ['quick', 'healthy', 'comfort', 'spicy', 'adventurous', 'drinks', 'upscale', 'veg', 'sweet'];
let group = store.get('group', [{ n: 'Me', moods: [], budget: 0 }, { n: 'Friend', moods: [], budget: 0 }]);
function renderGroup() {
  $('#groupPeople').innerHTML = group.map((p, i) => `<div class="gp"><div class="gp-h"><input value="${esc(p.n)}" data-gn="${i}" aria-label="Name">${group.length > 2 ? `<button class="icon" data-gdel="${i}" title="Remove">✕</button>` : ''}</div>
    <div class="chips sm">${MOODS.filter((m) => GMOODS.includes(m.k)).map((m) => `<button class="chip ${p.moods.includes(m.k) ? 'on' : ''}" data-gm="${i}:${m.k}">${m.e} ${m.l}</button>`).join('')}</div>
    <div class="chips sm">${BUDGET.map((b) => `<button class="chip ${p.budget === b.k ? 'on' : ''}" data-gb="${i}:${b.k}">${b.k ? b.l : 'Any budget'}</button>`).join('')}</div></div>`).join('');
}
function groupPick() {
  const cap = Math.min(...group.map((p) => p.budget || 9)), avoid = new Set(lastPick ? [lastPick] : []);
  const keywords = $("#craving").value.trim(), limit = Number($("#breakTime").value);
  const candidates=keywords||limit ? localPicks(keywords,limit,true).map(x=>x.r) : FOOD;
  const list = variedPool(candidates.filter((r) => allowed(r) && r.price <= cap && isOpen(r) === true && matches(r)).map((r) => {
    let s = 0.5 + timeFit(r) * 0.5 + weatherFit(r) * 0.5, happy = 0; for (const p of group) { const hit = p.moods.filter((m) => r.vibes.includes(m)).length; s += hit * 2; if (!p.moods.length || hit) happy++; }
    return [r, s + (happy === group.length ? 3 : 0), happy];
  }).sort((a, b) => b[1] - a[1])).slice(0, 12);
  const r = weightedPick(list.map(([r, s]) => [r, s]), avoid); if (!r) { $('#groupOut').innerHTML = '<div class="empty">No open matches. Check the search, budget and round-trip time.</div>'; return; }
  rememberPick(r); const happy = list.find((x) => x[0] === r)[2];
  $('#groupOut').innerHTML = card(r, true) + `<div class="meta" style="margin:6px 2px">${happy === group.length ? '✅ Matches everyone’s mood' : `Fits ${happy} of ${group.length} moods`} · within ${cap < 9 ? '$'.repeat(cap) : 'any'} budget</div><div class="row"><button class="btn ghost" id="gAgain">🎲 Another</button><button class="btn ghost" id="gShare">📤 Send to the group</button></div>`;
  $('#gAgain').onclick = groupPick; $('#gShare').onclick = () => sharePlace(r);
  if(list.length<2)return; $('#groupOut').insertAdjacentHTML('beforeend', `<button class="btn ghost" id="gPoll" style="margin-top:8px">🗳️ Send a ${Math.min(3,list.length)}-way vote instead</button>`);
  $('#gPoll').onclick = async () => { const top = list.slice(0, 3).map(([x]) => placeKey(x));
    try { const [p] = await sb('de_polls', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ options: top }) }); shareText('Where should we eat?', 'Vote for where we eat — results update live:\n' + top.map((n, i) => `${i + 1}. ${branchLabel(locate(n))}`).join('\n'), appUrl() + '#vote=' + p.id); openVote(p.id); }
    catch (e) { shareText('Where should we eat?', 'Vote for where we eat:\n' + top.map((n, i) => `${i + 1}. ${branchLabel(locate(n))}`).join('\n'), appUrl() + '#poll=' + encodeURIComponent(JSON.stringify(top))); } };
}
$('#groupBtn').onclick = () => { $('#groupBox').classList.toggle('on'); renderGroup(); $('#groupOut').innerHTML = ''; };
$('#groupBox').addEventListener('click', (e) => {
  const m = e.target.closest('[data-gm]'), b = e.target.closest('[data-gb]'), d = e.target.closest('[data-gdel]');
  if (m) { const [i, k] = m.dataset.gm.split(':'); const p = group[+i]; p.moods = p.moods.includes(k) ? p.moods.filter((x) => x !== k) : [...p.moods, k]; }
  else if (b) { const [i, k] = b.dataset.gb.split(':'); group[+i].budget = +k; }
  else if (d) group.splice(+d.dataset.gdel, 1);
  else if (e.target.id === 'gAdd') group.push({ n: 'Friend ' + group.length, moods: [], budget: 0 });
  else if (e.target.id === 'gGo') { groupPick(); return; } else return;
  store.set('group', group); renderGroup();
});
$('#groupBox').addEventListener('input', (e) => { const i = e.target.dataset.gn; if (i != null) { group[+i].n = e.target.value; store.set('group', group); } });

// ---------- fuzzy search (typo-tolerant: "Benni" finds Benihana, "chipolte" finds Chipotle) ----------
const fold = (x) => String(x || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/&/g, ' and ').replace(/[^a-z0-9 ]/g, ' ');
function lev(a, b) {
  if (a === b) return 0; const m = a.length, n = b.length; if (!m) return n; if (!n) return m;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) { const cur = [i]; for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = cur; }
  return prev[n];
}
// tiers: 4 name contains the phrase · 3 every word starts a name word · 2 typo match on the name
//        1 every word found (at a word start) in cuisine / dishes / street / notes
function searchScore(r, q) {
  const phrase = fold(q).replace(/\s+/g, ' ').trim(), words = phrase.split(' ').filter(Boolean); if (!words.length) return 1;
  const name = fold([r.name, ...(r.aliases || [])].join(' ')).replace(/\s+/g, ' ').trim(), nameWords = name.split(' '), flat = name.replace(/ /g, '');
  const pf = phrase.replace(/ /g, ''); let off = 0, starts = nameWords.map((t) => { const s = off; off += t.length; return s; });
  if (name.includes(phrase) || starts.some((s) => flat.startsWith(pf, s))) return 4;
  if (words.every((w) => nameWords.some((t) => t.startsWith(w)))) return 3;
  const close = (w, t) => { const k = w.length >= 8 ? 2 : w.length >= 4 ? 1 : 0; return k > 0 && (lev(w, t.slice(0, w.length)) <= k || lev(w, t) <= k); };
  if (words.every((w) => w.length >= 3 && (nameWords.some((t) => close(w, t)) || close(w, flat)))) return 2;
  const hay = ' ' + fold([hallOf(r), r.type, r.address, r.note, r.tryit, r.tunnel, ...r.cuisines, ...r.meals].join(' ')).replace(/\s+/g, ' ') + ' ';
  if (words.every((w) => hay.includes(' ' + w) || (w.endsWith('s') && w.length > 3 && hay.includes(' ' + w.slice(0, -1))))) return 1;
  return 0;
}
function didYouMean(q) {
  const w = fold(q).replace(/ /g, '');
  return [...new Set(DATA.map((r) => r.name))].map((n) => [n, Math.min(lev(w, fold(n).replace(/ /g, '')), lev(w, fold(n).replace(/ /g, '').slice(0, w.length)) + 1)])
    .sort((a, b) => a[1] - b[1]).slice(0, 3).filter(([, d]) => d <= Math.max(3, w.length / 2)).map(([n]) => n);
}

// ---------- Browse ----------
// cuisine filter: fold ~hundreds of listing labels into a short, tidy set of groups
const CGROUPS = [['🌮 Mexican & Tex-Mex', /mexic|tex-?mex|taco|taqueria|cantina|burrito|michelada/i], ['🍣 Japanese & Sushi', /sushi|japan|ramen|izakaya|omakase|hibachi|teppan|udon/i], ['🥡 Chinese & Asian', /chin|asian|thai|vietnam|korean|pho|noodle|dim sum|dumpling|boba|bubble|filipino|malay|indon|taiwan|hot pot/i], ['🍝 Italian & Pizza', /ital|pizza|pasta|trattoria/i], ['🥩 Steak', /steak|chophouse|brazilian/i], ['🍖 BBQ & Smokehouse', /bbq|barbe|smoke|brisket/i], ['🍔 Burgers & Wings', /burger|wing|chicken|hot dog|fried/i], ['🦞 Seafood & Cajun', /seafood|oyster|cajun|creole|crawfish|fish|sushi bar|poke/i], ['🍳 Brunch & Breakfast', /brunch|breakfast|biscuit|pancake|waffle|diner/i], ['🥪 Sandwiches & Deli', /sandwich|deli|sub|bagel|po-?boy/i], ['🥙 Mediterranean & Middle Eastern', /mediterr|middle east|greek|lebanes|turk|arab|afghan|falafel|persian|halal|kebab|gyro/i], ['🍛 Indian', /indian|pakistan|curry|biryani/i], ['🌎 Latin & Caribbean', /latin|cuban|peru|colomb|venezuel|argentin|caribb|salvador|puerto|brazil/i], ['🍗 Southern & Soul', /southern|soul|comfort/i], ['🥗 Healthy & Vegetarian', /health|vegan|vegetar|salad|bowl|açaí|acai|smoothie|juice/i], ['☕ Coffee & Tea', /coffee|café|cafe|tea\b|espresso/i], ['🧁 Bakery & Dessert', /bakery|dessert|ice cream|donut|gelato|pastry|cake|cookie|sweet|paleta|yogurt/i], ['🍺 Beer & Brewery', /beer|brew|icehouse|taproom|garden/i], ['🍸 Cocktails & Bars', /bar|cocktail|lounge|pub|nightclub|saloon|tavern|wine|speakeasy|rooftop|arcade|karaoke|sports/i], ['🍽️ American', /americ|grill|bistro|gastro|tavern|kitchen|food hall|restaurant|eatery/i]];
const cuisineGroup = (c) => { for (const [g, re] of CGROUPS) if (re.test(c)) return g; return '🍽️ American'; };
const groupsOf = (r) => { if (r._cg) return r._cg; const s = new Set((r.cuisines || []).map(cuisineGroup)); if (!s.size) s.add('🍽️ American'); return (r._cg = s); };
let barea = store.get('barea', 'any'), bq = '', fav1 = false, tun1 = false, open1 = false, hh1 = false, pat1 = false, dog1 = false, fc = new Set(), sortBy = 'best';
let bList = [], bShown = 40, compact = !!store.get('compact', false), bIO = null;
const crow = (r) => { const o = openLabel(r), g = rateFor(r), dm = driveMinsTo(r), w = walkMinsTo(r); return `<div class="crow tap" data-open="${r.id}"><span class="ctile sm" style="--tc:${styleFor(r).color || '#e8590c'}">${styleFor(r).emoji}</span><div class="cmain"><b>${esc(r.name)}</b><span class="meta">${$$(r.price)} · ${esc(r.type)}${g ? ` · ★ ${g.r}` : ''}${walkMode(r) && w != null ? ` · 🚶 ${w} min` : dm != null ? ` · 🚗 ${dm} min` : ''}</span></div><span class="cdot ${o.known ? (o.open ? 'open' : 'shut') : ''}" title="${o.known ? (o.open ? 'Open' : 'Closed') : 'Hours not posted'}"></span><button class="fav" data-fav="${r.id}" aria-label="Save ${esc(r.name)}">${isSaved(r) ? '♥' : '♡'}</button></div>`; };
function paintBrowseList() {
  const box = $('#browse'); if (bIO) { bIO.disconnect(); bIO = null; }
  const part = bList.slice(0, bShown);
  box.innerHTML = (part.map((r) => (compact ? crow(r) : card(r, false))).join('') || '<div class="empty">No results.</div>') + (bList.length > bShown ? `<button class="chip morebtn" id="bMore">Show ${Math.min(40, bList.length - bShown)} more · ${bList.length - bShown} left</button>` : '');
  const more = $('#bMore'); if (more) { more.onclick = loadMoreB; if ('IntersectionObserver' in window) { bIO = new IntersectionObserver((es) => { if (es[0].isIntersecting) loadMoreB(); }, { rootMargin: '600px' }); bIO.observe(more); } }
}
function loadMoreB() { const more = $('#bMore'); if (!more) return; const from = bShown; bShown += 40; if (bIO) { bIO.disconnect(); bIO = null; } more.remove(); $('#browse').insertAdjacentHTML('beforeend', bList.slice(from, bShown).map((r) => (compact ? crow(r) : card(r, false))).join('') + (bList.length > bShown ? `<button class="chip morebtn" id="bMore">Show ${Math.min(40, bList.length - bShown)} more · ${bList.length - bShown} left</button>` : '')); const m2 = $('#bMore'); if (m2) { m2.onclick = loadMoreB; if ('IntersectionObserver' in window) { bIO = new IntersectionObserver((es) => { if (es[0].isIntersecting) loadMoreB(); }, { rootMargin: '600px' }); bIO.observe(m2); } } }
function renderBrowse() {
  const cuis = CGROUPS.map((g) => g[0]).filter((g) => FOOD.some((r) => groupsOf(r).has(g)));
  $('#fCuisine').innerHTML = cuis.map((c) => `<button class="chip ${fc.has(c) ? 'on' : ''}" data-c="${esc(c)}">${esc(c)}</button>`).join('');
  const t = bq.trim();
  const sc = new Map();
  let list = (t ? DATA : FOOD).filter((r) => { if (!dietOk(r)) return false; if (!((!fav1 || isSaved(r)) && (!tun1 || r.tunnel) && (!pat1 || (r.meals || []).includes('Patio')) && (!dog1 || (r.meals || []).includes('Pet Friendly')) && (!open1 || isOpen(r)) && (!hh1 || hhFor(r)) && (!fc.size || [...groupsOf(r)].some((g) => fc.has(g))) && areaOk(r, barea, true))) return false; if (!t) return true; const v = searchScore(r, t); sc.set(r, v); return v > 0; });
  if (t && list.some((r) => sc.get(r) >= 3)) list = list.filter((r) => sc.get(r) !== 2);
  const bestK = (r) => (isOpen(r) === true ? 3 : isOpen(r) === false ? 0 : 1.5) + rateFit(r) * 2 + (isSaved(r) ? 1 : 0) + (hhNow(r) ? 0.5 : 0) + (r.note && !/^[A-Z][a-z]+( [a-z]+)?\.$/.test(r.note) ? 0.6 : 0);
  list.sort(t && sortBy === 'best' ? (a, b) => sc.get(b) - sc.get(a) || a.name.localeCompare(b.name) : sortBy === 'best' ? (a, b) => bestK(b) - bestK(a) || a.name.localeCompare(b.name) : sortBy === 'rating' ? (a, b) => ((rateFor(b) || {}).r || 0) - ((rateFor(a) || {}).r || 0) || ((rateFor(b) || {}).n || 0) - ((rateFor(a) || {}).n || 0) : sortBy === 'name' ? (a, b) => (t ? sc.get(b) - sc.get(a) : 0) || a.name.localeCompare(b.name) : sortBy === 'price' ? (a, b) => a.price - b.price : (a, b) => b.price - a.price);
  $('#bCount').textContent = t ? `${list.length} match${list.length === 1 ? '' : 'es'} across all of downtown — food, coffee and bars` : `${list.length} of ${FOOD.length} spots`;
  if (!list.length && t) {
    const sug = didYouMean(t).filter((n) => fold(n) !== fold(t));
    $('#browse').innerHTML = `<div class="empty">No exact matches for “${esc(t)}”.${sug.length ? `<div style="margin-top:10px">Did you mean ${sug.map((n) => `<button class="chip" data-sug="${esc(n)}">${esc(n)}</button>`).join(' ')}</div>` : ''}${fav1 || tun1 || open1 || hh1 || fc.size || barea !== 'any' ? '<div class="meta" style="margin-top:8px">Some filters are on — try turning them off.</div>' : ''}</div>`;
  } else { bList = list; bShown = 40; paintBrowseList(); }
  const nflag = Object.keys(HCHK).length;
  if (nflag && !t) $('#browse').insertAdjacentHTML('beforeend', `<details class="card review-card"><summary>⚠️ ${nflag} place${nflag > 1 ? 's' : ''} show different hours on their website <span>Review</span></summary><div class="meta">Tap one to compare, then keep ours or switch to theirs.</div><div class="chips sm" style="margin-top:8px">${Object.keys(HCHK).map((n) => { const x = DATA.find((r) => r.name === n); return x ? `<button class="chip" data-review="${x.id}">${esc(n)}</button>` : ''; }).join('')}</div></details>`);
  const stq = t && parseStreetQuery(t);
  if (stq) $('#browse').insertAdjacentHTML('afterbegin', `<div class="card corner-card"${stq.kind === 'parallel' ? '' : ' data-corner="1"'}><h3>📍 ${esc(stq.label)}</h3><div class="meta">${stq.kind === 'parallel' ? 'Pick one street from each direction, like Main & Texas.' : 'Tap to see it on the map with every spot within a block'}</div></div>`);
  if (stq && !list.length) $('#bCount').textContent = 'Street search';
  if (tun1 || pat1 || dog1) $('#fMore').open = true;
  $('#favTop').classList.toggle('on', fav1); $('#compactBtn').classList.toggle('on', compact); $('#compactBtn').setAttribute('aria-pressed', compact);
  for (const [id, on] of [['#favOnly', fav1], ['#tunOnly', tun1], ['#openOnly', open1], ['#hhOnly', hh1], ['#patOnly', pat1], ['#dogOnly', dog1]]) $(id).classList.toggle('on', on);
  { const nf = [fav1, tun1, hh1, pat1, dog1].filter(Boolean).length + fc.size; $('#toggleF').textContent = nf ? `Filters · ${nf}` : 'Filters ▾'; $('#toggleF').classList.toggle('on', !!nf); }
  $('#bClear').disabled = !(t || fav1 || tun1 || pat1 || dog1 || open1 || hh1 || fc.size || barea !== 'any' || sortBy !== 'best'); $('#bArea').value = barea; $('#bArea').classList.toggle('on', barea !== 'any');
}
$('#q').oninput = (e) => { bq = e.target.value; renderBrowse(); };
$('#browse').addEventListener('click', (e) => {
  const rv = e.target.closest('[data-review]'); if (rv) { openSheet(+rv.dataset.review); return; }
  if (e.target.closest('[data-corner]')) { const q = parseStreetQuery(bq); onMap(()=>runFind({st:q})); return; }
  const b = e.target.closest('[data-sug]'); if (b) { $('#q').value = bq = b.dataset.sug; renderBrowse(); } });
$('#bClear').onclick = () => { bq = ''; $('#q').value = ''; fav1 = tun1 = open1 = hh1 = pat1 = dog1 = false; fc.clear(); barea = 'any'; store.set('barea', barea); sortBy = 'best'; $('#sort').value = 'best'; renderBrowse(); };
$('#toggleF').onclick = () => $('#filters').classList.toggle('on');
$('#favOnly').onclick = () => { fav1 = !fav1; renderBrowse(); };
$('#favTop').onclick = () => { fav1 = !fav1; renderBrowse(); };
$('#compactBtn').onclick = () => { compact = !compact; store.set('compact', compact); renderBrowse(); };
for (const id of ['#bArea', '#nArea', '#cArea', '#sArea', '#lArea', '#xmArea', '#fnArea', '#npArea']) { $(id).innerHTML = AREA_OPTS.map((a) => `<option value="${a.k}">${esc(a.k === 'any' ? '📍 All areas' : a.l.replace(/^(\S+) (.*?)(,| &| \().*$/, '$1 $2'))}</option>`).join(''); $(id).value = barea; }
$('#bArea').onchange = (e) => { barea = e.target.value; store.set('barea', barea); renderBrowse(); };
$('#nArea').onchange = (e) => { barea = e.target.value; store.set('barea', barea); renderNight(); };
$('#sArea').onchange = (e) => { barea = e.target.value; store.set('barea', barea); renderSteak(); };
$('#lArea').onchange = (e) => { barea = e.target.value; store.set('barea', barea); renderLive(); };
$('#cArea').onchange = (e) => { barea = e.target.value; store.set('barea', barea); renderCoffee(); };
$('#tunOnly').onclick = () => { tun1 = !tun1; renderBrowse(); };
$('#patOnly').onclick = () => { pat1 = !pat1; renderBrowse(); };
$('#dogOnly').onclick = () => { dog1 = !dog1; renderBrowse(); };
$('#openOnly').onclick = () => { open1 = !open1; renderBrowse(); };
$('#hhOnly').onclick = () => { hh1 = !hh1; renderBrowse(); };
$('#sort').onchange = (e) => { sortBy = e.target.value; renderBrowse(); };
$('#fCuisine').onclick = (e) => { const b = e.target.closest('[data-c]'); if (!b) return; const c = b.dataset.c; fc.has(c) ? fc.delete(c) : fc.add(c); renderBrowse(); };

// ---------- Week ----------
const dayDate = (i, slot) => { const d = houstonNow(); d.setDate(d.getDate() + ((i + 1) % 7 - d.getDay() + 7) % 7); d.setHours({ Breakfast: 8, Lunch: 12, Dinner: 19, 'Happy Hour': 17 }[slot] || 12, 15, 0, 0); return d; };
function renderWeek() {
  chipRow($('#weekSlot'), ['Breakfast', 'Lunch', 'Dinner', 'Happy Hour'], (x) => x === week.slot, (x) => { week.slot = x; }, renderWeek);
  $('#monthBox').innerHTML = monthLine() + officeLine() + catalogInfo() + `<div class="officerow">🔄 ${SYNC ? `Device sync on · <button class="linkbtn" id="syncLink">add another device</button> · <button class="linkbtn" id="syncOff">turn off</button>` : `<button class="linkbtn" id="syncOn">Sync favourites, history and plan across your devices</button>`}</div>`;
  $('#week').innerHTML = DAYS.map((d, i) => {
    const e = week.days[d] || {}; const r = DATA.find((x) => x.name === e.name && x.address === e.address);
    const o = r ? hoursAt(r, dayDate(i, week.slot)) : null;
    return `<div class="day" style="${d === todayName() ? 'outline:2px solid var(--accent)' : ''}"><div class="d">${d}<small>${d === todayName() ? 'Today' : ''}</small></div>
    ${r ? tile(r) : '<span class="ctile blank">＋</span>'}<div>${r ? `<div class="nm" data-open="${r.id}">${esc(r.name)}</div><div class="meta"><span class="price">${$$(r.price)}</span> · ${esc(r.type)}${r.tunnel ? ' · 🚇' : ''}${o?.known && !o.open ? ' · ⚠️ may be closed' : ''}</div>` : '<div class="meta">Not planned</div>'}</div>
    <div class="acts"><button class="icon ${e.lock ? 'on' : ''}" data-lock="${d}" title="Lock">${icon('lock')}</button><button class="icon" data-swap="${d}" title="Swap">${icon('swap')}</button></div></div>`;
  }).join('');
}
function planDay(d, used) {
  const date = dayDate(DAYS.indexOf(d), week.slot);
  let list = ranked({ meal: week.slot, date });
  if (!list.filter(([r]) => !used.has(r.name)).length) list = FOOD.filter((r) => allowed(r) && matches(r, { meal: week.slot, date })).map((r) => [r, score(r) + 1]);
  const usedTypes = new Set(Object.entries(week.days).filter(([k, v]) => k !== d && v.name).map(([, v]) => (DATA.find((x) => x.name === v.name) || {}).type));
  const varied = list.filter(([r]) => !usedTypes.has(r.type));
  const unique=list.filter(([r])=>!used.has(r.name));
  const both=varied.filter(([r])=>!used.has(r.name));
  const r=weightedPick(both.length?both:unique.length?unique:list,used);
  if (r) { week.days[d] = { name: r.name, address: r.address, lock: false }; used.add(r.name); }
}
$('#planBtn').onclick = () => {
  const used = new Set(Object.values(week.days).filter((v) => v.lock).map((v) => v.name));
  DAYS.forEach((d) => { if (!(week.days[d] || {}).lock) delete week.days[d]; });
  DAYS.forEach((d) => { if (!week.days[d]) planDay(d, used); }); save(); renderWeek(); toast(DAYS.every(d=>week.days[d])?'Week planned':'Some days have no confirmed matches. Check your filters.');
};
$('#week').onclick = (e) => {
  const l = e.target.closest('[data-lock]'), s = e.target.closest('[data-swap]'), o = e.target.closest('[data-open]');
  if (l) { const d = l.dataset.lock; if (week.days[d]) { week.days[d].lock = !week.days[d].lock; save(); renderWeek(); } }
  if (s) { const d = s.dataset.swap; const used = new Set(Object.values(week.days).map((v) => v.name)); delete week.days[d]; planDay(d, used); save(); renderWeek(); }
  if (o) openSheet(+o.dataset.open);
};
// calendar: an .ics file your phone opens straight into Calendar, with the walk built in
function nextSlot(slot = st.meal.split('|')[0]) { const d = houstonNow(), at = { Breakfast: 8, Brunch: 11, Lunch: 12, Dinner: 19, 'Happy Hour': 17, 'Late Night': 22 }[slot]; if (at == null) { d.setMinutes(Math.ceil(d.getMinutes() / 15) * 15 + 15, 0, 0); return d; } d.setHours(at, 0, 0, 0); if (d < houstonNow()) d.setDate(d.getDate() + 1); return d; }
function downloadIcs(file, items) {
  const z = (d) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, ''), esc2 = (s) => String(s).replace(/([,;\\])/g, '\\$1').replace(/\n/g, '\\n');
  const wall=d=>[d.getFullYear(),d.getMonth()+1,d.getDate(),'T',d.getHours(),d.getMinutes(),d.getSeconds()].map(n=>n==='T'?n:String(n).padStart(2,'0')).join('');
  const ev = items.map(({ r, start, mins }) => { const w = walkMinsTo(r), s = new Date(start.getTime() - (w || 0) * 60e3), e = new Date(start.getTime() + mins * 60e3);
    return ['BEGIN:VEVENT', 'UID:' + start.getTime() + '-' + r.id + '@downtown-eats', 'DTSTAMP:' + z(new Date()), 'DTSTART;TZID=America/Chicago:' + wall(s), 'DTEND;TZID=America/Chicago:' + wall(e), 'SUMMARY:' + esc2((w ? '🚶 ' : '') + r.name), 'LOCATION:' + esc2(pinOnly(r)?destination(r):r.address), 'DESCRIPTION:' + esc2((w ? `${w} min walk included. ` : '') + (hhFor(r) ? 'Happy hour: ' + hhFor(r).when + '. ' : '') + appUrl() + '#p=' + sharedKey(r)), 'BEGIN:VALARM', 'TRIGGER:-PT10M', 'ACTION:DISPLAY', 'DESCRIPTION:' + esc2('Head to ' + r.name), 'END:VALARM', 'END:VEVENT'].join('\r\n'); });
  const blob = new Blob(['BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Inner Loop Eats//EN\r\n' + ev.join('\r\n') + '\r\nEND:VCALENDAR\r\n'], { type: 'text/calendar' });
  const u = URL.createObjectURL(blob), aEl = document.createElement('a'); aEl.href = u; aEl.download = file; document.body.appendChild(aEl); aEl.click(); aEl.remove(); setTimeout(() => URL.revokeObjectURL(u), 4000); toast('📅 Calendar file ready — open it to add');
}
$('#calWeek').onclick = () => { const items = DAYS.map((d, i) => { const e = week.days[d], r = e && DATA.find((x) => x.name === e.name && (!e.address || x.address===e.address)); return r ? { r, start: dayDate(i, week.slot), mins: 60 } : null; }).filter(Boolean); if (!items.length) { toast('Plan your week first'); return; } downloadIcs('downtown-week.ics', items); };
// spend log: optional, private to this phone
function askSpend(r) {
  const entry=LOG[LOG.length-1];
  const box = document.createElement('div'); box.className = 'spendask'; box.innerHTML = `<span>💵 Roughly what did you spend?</span>${[10, 20, 35, 60, 100].map((v) => `<button class="chip" data-sp="${v}">$${v}</button>`).join('')}<button class="chip" data-sp="0">Skip</button>`;
  document.body.appendChild(box); setTimeout(() => box.classList.add('on'), 20);
  box.onclick = (e) => { const b = e.target.closest('[data-sp]'); if (!b) return; const v = +b.dataset.sp; if (v) { entry.$ = v; store.set('log', LOG); syncSoon(); toast('Saved'); } box.classList.remove('on'); setTimeout(() => box.remove(), 300); };
  setTimeout(() => { if (box.isConnected) { box.classList.remove('on'); setTimeout(() => box.remove(), 300); } }, 12000);
}
function officeLine() { return `<div class="officerow">🏢 ${OFFICE ? `Walk times start from <b>${esc(OFFICE.name)}</b> when location is off · <button class="linkbtn" id="clearOffice">change</button>` : 'Set your office from any place’s details (“🏢 I work near here”) to get walk times without GPS.'}</div>`; }
document.addEventListener('click', (e) => {
  if (e.target.id === 'syncOn') { const k = Array.from(crypto.getRandomValues(new Uint8Array(18)), (b) => b.toString(36).padStart(2, '0')).join(''); SYNC = k; store.set('syncKey', k); rpc('de_sync_put', { p_key: k, p_data: syncData() }).then(() => toast('🔄 Sync is on')).catch(() => toast('Couldn’t reach the sync server')); renderWeek(); }
  if (e.target.id === 'syncLink') shareText('Inner Loop Eats sync', 'Open this on your other device to sync (keep it private — anyone with it sees your list):', appUrl() + '#sync=' + SYNC);
  if (e.target.id === 'syncOff') { SYNC = null; store.set('syncKey', null); renderWeek(); toast('Sync off on this device'); }
});
document.addEventListener('click', (e) => { if (e.target.id === 'clearOffice') { OFFICE = null; store.set('office', null); renderWeek(); toast('Office cleared'); } });
function monthLine() {
  const now = new Date(), m = LOG.filter((x) => { const d = new Date(x.t); return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear(); }); if (!m.length) return '';
  const spent = m.reduce((s, x) => s + (x.$ || 0), 0), by = {}; for (const x of m) if (x.c) by[x.c] = (by[x.c] || 0) + 1; const top = Object.entries(by).sort((a, b) => b[1] - a[1])[0];
  const places = {}; for (const x of m) places[x.n] = (places[x.n] || 0) + 1; const fav = Object.entries(places).sort((a, b) => b[1] - a[1])[0];
  return `<div class="card month"><h3>📊 ${now.toLocaleString('en-US', { month: 'long' })} so far</h3><div class="meta">${m.length} meal${m.length > 1 ? 's' : ''} out${spent ? ` · about $${spent.toFixed(2)}` : ''}${top ? ` · mostly ${esc(top[0])}` : ''}${fav && fav[1] > 1 ? ` · ${esc(fav[0])} ×${fav[1]}` : ''}</div><div class="meta" style="margin-top:4px">${m.some(x=>x.$)?'Average $'+(spent/m.filter(x=>x.$).length).toFixed(2)+' per priced meal · ':''}${m.filter(x=>x.$).length} of ${m.length} meals with spending logged</div></div>`;
}
// sharing: a link that opens straight to the place (or the plan) in the app
const appUrl = () => location.origin + location.pathname;
async function shareText(title, text, url) {
  try { if (navigator.share) { await navigator.share({ title, text, url }); return; } } catch (e) { if (e.name === 'AbortError') return; }
  try { await navigator.clipboard.writeText(text + (url ? '\n' + url : '')); toast('Link copied'); } catch (e) { toast('Copy blocked — long-press to select'); }
}
const sharePlace = (r) => shareText(r.name, `${r.name} — ${shortAddr(r)}${hhFor(r) ? ' · 🍹 ' + hhFor(r).when : ''}`, appUrl() + '#p=' + sharedKey(r));
function decodePlan(raw){
 const s=decodeLink(raw);
 try{const v=JSON.parse(s);if(Array.isArray(v)&&v.every(x=>typeof x==='string'))return v;}catch{}
 return s.split('|');
}
$('#shareWeek').onclick = () => {
  const names = DAYS.map((d) => week.days[d]?.address ? placeKey(week.days[d]) : week.days[d]?.name || '');
  shareText('My downtown week', 'Downtown eats — ' + week.slot + '\n' + DAYS.map((d, i) => d + ': ' + (locate(names[i]) ? branchLabel(locate(names[i])) : '—')).join('\n'), appUrl() + '#plan=' + encodeURIComponent(JSON.stringify([week.slot,...names])));
};
$('#copyWeek').onclick = async () => {
  const txt = 'Downtown eats — ' + week.slot + '\n' + DAYS.map((d) => { const e = week.days[d]; return d + ': ' + (e ? e.name + ' (' + e.address.replace(', Houston, TX', '') + ')' : '—'); }).join('\n');
  try { await navigator.clipboard.writeText(txt); toast('Copied'); } catch (e) { toast('Copy blocked — long-press to select'); }
};

// ---------- detail sheet ----------
let sheetFrom = null;
const hostOf = (u) => { try { return new URL(u).hostname; } catch { return u; } };
// parking: closest public lots and garages from OpenStreetMap (scripts/parking.mjs) plus hand-written notes; loads the first time a card opens
let PARK = null, parkP = null;
const parkFor = (r) => PARK && (PARK[r.name + '|' + ((r.address || '').match(/^\d+/) || [''])[0]] || PARK[r.name + '|']);
function parkText(r) {
  if (!PARK) return null;
  const p = parkFor(r), walk = (d) => `${Math.max(1, Math.round(d / 80))} min walk`;
  const KL = { own: 'Their own lot', lot: 'Lot', garage: 'Garage', street: 'Street parking' };
  const parts = (p?.o || []).map((x) => [x.n && x.k !== 'own' ? x.n : KL[x.k], x.k === 'own' ? 'on site' : walk(x.d), x.f === 'free' ? 'free' : x.f === 'paid' ? 'paid' : ''].filter(Boolean).join(' · '));
  const lines = [];
  if (p?.note) lines.push(p.note);
  lines.push(...parts);
  if (r.tunnel) lines.push('Downtown tunnel: park in any garage connected to the tunnel and walk underground');
  if (!lines.length) return r.beyond ? 'No lots mapped nearby; check before you go' : 'No public lots mapped nearby; likely street or meter parking';
  return lines.map(esc).join('<br>');
}
function loadParking() {
  if (!parkP) parkP = fetch('parking.json').then((x) => x.json()).then((j) => { PARK = j.spots || {}; }).catch(() => { PARK = {}; });
  return parkP;
}
function openSheet(id, from = null) {
  if (city && !city.paused && !metroLast && !openSheet._m) { openSheet._m = true; fetch('api/metro', { cache: 'no-store' }).then((x) => x.json()).then(async (j) => { metroLast = j; if (!metroStatic) metroStatic = await fetch('metro-static.json').then((y) => y.json()).catch(() => null); if (sheetFrom===from && $('#sGo')?.dataset.place===String(id) && $('#sheet').classList.contains('on')) openSheet(id, from); }).catch(() => {}); }
  sheetFrom = from;
  const r = DATA[id]; if (!r) return; const L = links(r), o = openLabel(r), hh = hhFor(r);
  const N = navLinks(r), ext = (u, label, icon) => `<a class="ds-link" href="${esc(u)}" target="_blank" rel="noopener"><span>${icon}</span>${label}<i>›</i></a>`;
  const tel = r.phone ? r.phone.replace(/[^\d+]/g, '') : '';
  $('#panel').innerHTML = `<div class="sheet-top"><button class="backbtn" id="sBack">‹ ${from ? 'Back to list' : 'Back'}</button><button class="close" id="cls">×</button></div>
  <div class="ds-head">
    <div class="ds-emoji">${styleFor(r).emoji}</div>
    <div><h2>${esc(r.name)}</h2>
    <div class="meta"><span class="price">${$$(r.price)}</span> · ${esc(r.type)}${r.venue ? ' · ' + esc(r.venue) : ''}</div>
    ${r.aliases?.length ? `<div class="meta">Also called ${r.aliases.map(esc).join(' · ')}</div>` : ''}</div>
  </div>
  <div class="tags">${statusTags(r)}</div>
  ${holidayDetail(r)}
  ${holiBox(r)}

  <div class="ds-actions">
    <button class="ds-act main" id="sNav">${walkMode(r) ? '<span>🧭</span>Walk there' : '<span>🚗</span>Directions'}</button>
    ${tel ? `<a class="ds-act" href="tel:${esc(tel)}"><span>📞</span>Call</a>` : r.website ? `<a class="ds-act" href="${esc(r.website)}" target="_blank" rel="noopener"><span>🌐</span>Website</a>` : `<a class="ds-act" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(r.name + ' ' + (r.address || 'Houston, TX'))}" target="_blank" rel="noopener"><span>🔎</span>Google</a>`}
    <a class="ds-act" href="${esc(L.menu)}" target="_blank" rel="noopener"><span>📋</span>${r.menuUrl?"Menu":"Find menu"}</a>
    ${canReserve(r) ? `<a class="ds-act wide" href="https://www.opentable.com/s?covers=2&term=${encodeURIComponent(r.name + ' Houston')}" target="_blank" rel="noopener"><span>🍽️</span>Reserve a table</a><div class="meta rsv">Not on OpenTable? Try <a href="https://resy.com/cities/hou?query=${encodeURIComponent(r.name)}" target="_blank" rel="noopener">Resy</a>${RATE_URL(r) ? ` · <a href="${esc(RATE_URL(r))}" target="_blank" rel="noopener">Google Maps</a>` : ''}${r.phone ? ` · <a href="tel:${esc(r.phone)}">call them</a>` : ''}</div>` : ''}
  </div>

  <div class="ds-card">
    <div class="ds-row"><span>📍</span><div>${esc(shortAddr(r))}<div class="meta">${r.tunnel ? `🚇 Underground · ${esc(r.tunnel)} — tunnel shops are mostly weekday daytime` : (r.beyond ? `🚗 Beyond the Loop · ${areaTag(r)}` : areaOf(r) === 'downtown' ? '🏙️ Downtown · street level' : (areaTag(r) || 'Houston'))}</div>${r.lat && !r.beyond ? `<button class="linkbtn" data-office="${r.id}" style="font-size:12.5px;margin-top:3px">${areaOf(r) === 'downtown' ? '🏢 I work near here' : '📍 Start walk times from here'}</button> <button class="linkbtn" data-addlist="${r.id}" style="font-size:12.5px;margin-top:3px;margin-left:10px">＋ Add to a list</button>` : ''}</div><a href="#" id="sMap" class="ds-mini">Map</a></div>
    <div class="ds-row"><span>🕒</span><div>${o.known ? `<b class="${o.open ? 'ok' : 'no'}">${esc(o.label)}</b>` : '<b>Hours</b>'}<div class="meta">${esc(r.hours || 'Unconfirmed. Check the restaurant before leaving.')}${r.hoursFrom==='Google' && !r.corrected && rateRaw(r)?.at?' · snapshot '+esc(rateRaw(r).at):''}${r.corrected === 'your fix' ? ' · added by you' : r.corrected ? ' · from the restaurant' : r.hoursFrom ? ' · from ' + r.hoursFrom : ''}</div><div class="hedit"><button class="linkbtn" data-hedit="${r.id}" style="font-size:12.5px;margin-top:3px">✏️ ${r.hours ? 'Edit hours' : 'Add hours'}</button></div>${HCHK[r.name] ? `<div class="ds-warn">⚠️ Their website lists different hours: ${esc(HCHK[r.name].site)} — <a href="${esc(HCHK[r.name].url)}" target="_blank" rel="noopener">check</a><div class="row" style="margin-top:6px"><button class="btn sm" data-hfix="${r.id}">Use website hours</button><button class="btn ghost sm" data-hkeep="${r.id}">Ours are right</button></div></div>` : ''}${r.movedTo ? `<div class="ds-warn">📦 Moved to ${esc(r.movedTo)}</div>` : ''}</div></div>
    <div class="ds-row"><span>⭐</span><div><b>Reviews</b>${rateFor(r) ? `<div class="meta">★ ${rateFor(r).r.toFixed(1)} from ${rateFor(r).n.toLocaleString()} reviews on Google</div>` : ''}<div class="revlinks"><a href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(r.name + ' ' + (r.address || 'Houston, TX'))}" target="_blank" rel="noopener">Read reviews on Google ›</a></div></div></div>
    <div class="ds-row"><span>🅿️</span><div><b>Parking</b><div class="meta" id="sPark">${parkText(r) ?? 'Looking for nearby lots…'}</div><a class="meta" href="https://www.google.com/maps/search/${encodeURIComponent('parking near ' + r.address)}" target="_blank" rel="noopener">Find parking nearby ›</a></div></div>
    ${r.phone ? `<div class="ds-row"><span>📞</span><div><a href="tel:${esc(tel)}">${esc(r.phone)}</a></div></div>` : ''}
    ${r.website ? `<div class="ds-row"><span>🌐</span><div><a href="${esc(r.website)}" target="_blank" rel="noopener">${esc(r.website.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '').slice(0, 38))}</a></div></div>` : ''}
  </div>

  ${(() => { const nt = nextTrains(r); return nt && nt.arr.length ? `<div class="ds-card"><div class="ds-cap">🚊 Next trains · ${esc(nt.station)} (${nt.walk} min walk)</div>${nt.arr.map((x) => `<div class="trainrow"><i style="background:${x.color}"></i><span>${esc(x.line)}${x.toward && x.toward !== nt.station ? ' → ' + esc(x.toward) : ''}</span><b>${x.min ? x.min + ' min' : 'now'}</b></div>`).join('')}<div class="meta" style="margin-top:4px">Live from METRO</div></div>` : ''; })()}
  ${hh ? `<div class="ds-card hh"><div class="ds-cap">🍹 Happy hour</div><b>${esc(hh.when)}</b><div style="margin-top:4px">${esc(hh.deals)}</div>${!hhNow(r) && nextHH(r) ? `<button class="btn ghost sm" data-remind="${r.id}" style="margin-top:8px">🔔 Remind me before it starts (${esc(fmt(nextHH(r).m))})</button>` : ''}<div class="meta" style="margin-top:6px"><a href="${esc(hh.source)}" target="_blank" rel="noopener">${esc(new URL(hh.source).hostname.replace('www.', ''))}</a> · ${hh.confidence === 'verify' ? 'double-check before you go' : esc(hh.confidence)} · checked ${esc(HH.checked)}</div></div>`
    : r.meals.includes('Happy Hour') ? `<div class="ds-card hh"><div class="ds-cap">🍹 Happy hour</div>Listed as offering happy hour — times and prices aren't verified yet. <a href="${L.specials}" target="_blank" rel="noopener">Look up today's deals</a></div>` : ''}

  ${r.note || r.tryit || (popupOn(r) && r.popup.note) ? `<div class="ds-card"><div class="ds-cap">About</div>${popupOn(r) && r.popup.note ? `<div class="popnote">✨ <b>${esc(r.popup.label || 'Pop-up')}</b> · thru ${esc(popupEnd(r))}<br>${esc(r.popup.note)}${r.popup.url ? ` <a href="${esc(r.popup.url)}" target="_blank" rel="noopener">More ›</a>` : ''}</div>` : ''}${r.note ? `<div>${esc(r.note)}</div>` : ''}${r.tryit ? `<div class="meta" style="margin-top:6px"><b>Try:</b> ${esc(r.tryit)}</div>` : ''}
    <div class="tags" style="margin-top:8px">${[...r.cuisines, ...r.meals].map((c) => `<span class="tag">${esc(c)}</span>`).join('')}</div></div>` : ''}

  <div class="ds-quick">
    <button class="ds-chip" id="sFav">${isSaved(r) ? '♥ Saved' : '♡ Save'}</button>
    <button class="ds-chip" id="sGo">✅ I'm going${visitCount(r) ? ` · ${visitCount(r)}×` : ''}</button>
    <button class="ds-chip" id="sDay">🗓️ Add to ${todayName()}</button>
  </div>

  ${mineBox(r)}

  <div class="ds-card"><div class="ds-cap">Recommendations on this device</div>
  <div class="chips">${[['like','More often'],['less','Less often'],['hide','Never pick']].map(([k,l])=>`<button class="chip ${feedback(r)===k?'on':''}" data-taste="${k}" aria-pressed="${feedback(r)===k}">${l}</button>`).join('')}</div>
  <div class="meta" style="margin-top:8px">Applies to this location. Tap again to undo.</div></div>


  <details class="ds-more"><summary>More links</summary>
    ${ext(N.apple, 'Directions in Apple Maps', '')}
    ${ext(N.google, 'Directions in Google Maps', '🗺️')}
    ${ext(L.specials, "Today's specials", '🏷️')}
    ${ext(L.ig, 'Instagram', '📸')}
    ${r.facebook ? ext(r.facebook, 'Facebook', '👍') : ''}
    ${ext(L.reviews, 'Reviews', '⭐')}
    ${r.url ? ext(r.url, 'Downtown Houston listing', '🏙️') : ''}
  </details>
  <p class="disclaim">${r.extraSource ? (/^https?:\/\//.test(r.extraSource) ? `Not in the Downtown Houston directory — added from <a href="${esc(r.extraSource)}" target="_blank" rel="noopener">${esc(hostOf(r.extraSource))}</a>. ` : `Not in the Downtown Houston directory — added from ${esc(r.extraSource)}. `) : ''}Hours, phone and website come from the Downtown Houston directory (refreshed daily${META.refreshed ? ', last ' + new Date(META.refreshed).toLocaleDateString() : ''}). Descriptions are Claude's.</p>`;
  $('#sheet').classList.add('on'); lockBody();
  $('#cls').onclick = closeSheet;
  $('#sBack').onclick = () => (from ? listSheet(from.places, from.title, from.walk) : closeSheet());
  $('#sheet').scrollTop = 0; $('#panel').scrollTop = 0;
  $('#sFav').onclick = () => { toggleFav(r); openSheet(id); };
  $('#panel').querySelectorAll('[data-taste]').forEach(b=>b.onclick=()=>{
    updatePreference(r,b.dataset.taste); openSheet(id,from);
  });
  $('#sGo').dataset.place=String(id); $('#sGo').onclick = () => { closeSheet(); logVisit(r); };
  $('#sDay').onclick = () => { const d = todayName(); week.days[d] = { name: r.name, address: r.address, lock: true }; save(); renderWeek(); toast('Added to ' + d); };
  $('#sMap').onclick = (e) => { e.preventDefault(); if (r.beyond) { window.open(links(r).maps, '_blank', 'noopener'); return; } closeSheet(); onMap(()=>{ if (city && !city.sceneOk(r)) setScene(r.day ? 'day' : 'night', true); city?.setPick(r.id); }); };
  if (!PARK) loadParking().then(() => { const el = $('#sPark'); if (el && DATA[id] === r) el.innerHTML = parkText(r); });
  $('#sNav').onclick = () => walkTo(r);

}
let listCtx = null;
function listSheet(places, title, walk) {
  listCtx = { places, title, walk };
  $('#panel').innerHTML = `<div class="sheet-top"><button class="backbtn" id="lBack">‹ Back</button><button class="close" id="cls">×</button></div><h2>${esc(title)}</h2><p class="meta">${places.length} spots ${walk ? 'within about a block — closest first' : 'here' + (places[0].tunnel ? ' · underground' : '')}</p>
  ${!walk && places.length >= 3 ? `<div class="hallplan" aria-label="Stalls inside">${places.map((r) => { const o = openLabel(r); return `<button class="stall ${o.known ? (o.open ? 'open' : 'shut') : ''}" data-open="${r.id}" style="--tc:${styleFor(r).color || '#888'}"><span>${styleFor(r).emoji}</span><b>${esc(r.name.replace(/ at .*$| @ .*$/, ''))}</b></button>`; }).join('')}</div><p class="meta" style="margin:6px 0 10px">Stalls inside — green dot means open now. Layout is a guide, not to scale.</p>` : ''}
  ${places.map((r) => { const o = openLabel(r); return `<div class="list-item" data-open="${r.id}"><div><b>${styleFor(r).emoji} ${esc(r.multiple?branchLabel(r):r.name)}</b><div class="meta">${$$(r.price)} · ${esc(r.type)}${walk ? ` · ${r.tunnel ? '🚇 tunnel · ' : ''}~${walk.get(r.id)} min walk` : ''}</div></div><span class="tag ${o.known ? (o.open ? 'open' : 'closed') : ''}">${esc(o.known ? (o.open ? 'Open' : 'Closed') : '—')}</span></div>`; }).join('')}`;
  $('#sheet').classList.add('on'); lockBody(); $('#cls').onclick = closeSheet; $('#lBack').onclick = closeSheet; $('#panel').scrollTop = 0;
}
let _lockY = 0;
function lockBody() { if (document.body.classList.contains('sheet-open')) return; _lockY = window.scrollY; document.body.style.top = -_lockY + 'px'; document.body.classList.add('sheet-open'); }
function closeSheet() { $('#sheet').classList.remove('on'); if (document.body.classList.contains('sheet-open')) { document.body.classList.remove('sheet-open'); document.body.style.top = ''; window.scrollTo(0, _lockY); } }
// happy-hour reminders: a notification 15 minutes before it starts (while the app is open), plus a toast
function nextHH(r, from = houstonNow()) {
  const h = hhFor(r); if (!h) return null; const clean = h.when.replace(/[“”"][^“”"]*[“”"]/g, '').replace(/\(.*?\)/g, '');
  for(let k=1;k<=720;k++){
    const d=new Date(from.getTime()+k*60000);
    if(openState(clean,d).open && isOpen(r,d)!==false)
      return {at:new Date(Date.now()+k*60000),m:d.getHours()*60+d.getMinutes()};
  }
  return null;
}
const REMIND = new Map();
async function pushSub() {   // web push needs the installed app on iPhone (Share → Add to Home Screen)
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return null;
  try { const reg = await navigator.serviceWorker.ready; let s = await reg.pushManager.getSubscription(); if (!s) { if (Notification.permission !== 'granted' && (await Notification.requestPermission()) !== 'granted') return null; const key = Uint8Array.from(atob(VAPID.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - VAPID.length % 4) % 4)), (c) => c.charCodeAt(0)); s = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }); } return s.toJSON(); } catch (e) { return null; }
}
async function remindHH(r) {
  const n = nextHH(r); if (!n) return; const when = Math.max(Date.now()+5000,n.at.getTime() - 15 * 60e3), wait = Math.max(5e3, when - Date.now());
  const sub = await pushSub(); if (sub) { try { await rpc('de_remind', { p_sub: sub, p_title: '🍹 Happy hour soon', p_body: `${r.name} starts happy hour at ${fmt(n.m)} — ${hhFor(r).deals.slice(0, 90)}`, p_url: appUrl() + '#p=' + sharedKey(r), p_at: new Date(when).toISOString() }); toast(`🔔 Reminder set for ${fmt(n.m - 15)} — it'll arrive even if the app is closed`); return; } catch (e) {} }
  try { if ('Notification' in window && Notification.permission === 'default') await Notification.requestPermission(); } catch (e) {}
  clearTimeout(REMIND.get(placeKey(r))); REMIND.set(placeKey(r), setTimeout(() => { const msg = `🍹 Happy hour at ${r.name} starts at ${fmt(n.m)}`; toast(msg); buzz([10, 60, 10]); try { if (Notification.permission === 'granted') new Notification('Inner Loop Eats', { body: msg, icon: 'icon-192.png' }); } catch (e) {} }, wait));
  toast(`🔔 I'll remind you at ${fmt(n.m - 15)} — keep the app open`);
}
function fixHours(r, useSite) {
  if (useSite) { HFIX[placeKey(r)] = HCHK[r.name].site; r.hours = HFIX[placeKey(r)]; r.corrected = 'your fix'; } else HFIX[placeKey(r)] = HFIX[placeKey(r)] || r.hours;
  delete HCHK[r.name]; store.set('hoursFix', HFIX); toast(useSite ? '✅ Updated to the website hours' : '👍 Kept — won’t ask again'); _serves.clear(); save(); refreshStats(); renderPick();
}
$('#sheet').onclick = (e) => {
  const rm = e.target.closest('[data-remind]'); if (rm) { remindHH(DATA[+rm.dataset.remind]); return; }
  const of = e.target.closest('[data-office]'); if (of) { const r = DATA[+of.dataset.office]; OFFICE = { name: r.venue || r.address.replace(', Houston, TX', ''), lat: r.lat, lng: r.lng }; store.set('office', OFFICE); toast('🏢 Walk times now start from ' + OFFICE.name); renderPick(); return; }
  const he = e.target.closest('[data-hedit]'); if (he) { const r = DATA[+he.dataset.hedit], box = he.parentElement;
    box.innerHTML = `<input class="hin" id="hin" value="${esc(r.hours || '')}" placeholder="Mon-Fri 11am-10pm, Sat-Sun 10am-11pm" autocomplete="off" style="width:100%;margin-top:6px;padding:9px 10px;border:1px solid var(--line,#ddd);border-radius:10px;font:inherit"><div class="meta" style="margin-top:4px">Days and times, like “Mon-Thu 11am-9pm, Fri-Sat 11am-11pm”. Leave a day out if closed.</div><div class="row" style="margin-top:6px"><button class="btn sm" data-hsave="${r.id}">Save hours</button><button class="btn ghost sm" data-hcancel="${r.id}">Cancel</button></div>`; box.querySelector('input').focus(); return; }
  const hs = e.target.closest('[data-hsave]'); if (hs) { const r = DATA[+hs.dataset.hsave], v = ($('#hin').value || '').trim();
    if (!v) { restoreHours(r); toast('Removed your hours'); openSheet(r.id, sheetFrom); return; }
    if (!openState(v).known) { toast('Couldn’t read that — try “Mon-Fri 11am-10pm, Sat 10am-11pm”'); return; }
    HFIX[placeKey(r)] = v; delete HCHK[r.name]; r.hours = v; r.corrected = 'your fix'; store.set('hoursFix', HFIX); save(); toast('✅ Hours saved'); _serves.clear?.(); refreshStats(); renderPick(); openSheet(r.id, sheetFrom); return; }
  const hc = e.target.closest('[data-hcancel]'); if (hc) { openSheet(+hc.dataset.hcancel, sheetFrom); return; }
  const hf = e.target.closest('[data-hfix]'), hk = e.target.closest('[data-hkeep]');
  if (hf || hk) { const r = DATA[+(hf || hk).dataset[hf ? 'hfix' : 'hkeep']]; fixHours(r, !!hf); openSheet(r.id, sheetFrom); return; } if (e.target.id === 'sheet') closeSheet(); const li = e.target.closest('.list-item'); if (li) openSheet(+li.dataset.open, listCtx); };
// sheet "Back" returns to the same list (with walking times if it came from a corner search)
function toggleFav(r) { const k=placeKey(r); if(favs.has(r.name)){ favs.delete(r.name); for(const x of DATA) if(x.name===r.name && placeKey(x)!==k) favs.add(placeKey(x)); } else if(favs.has(k)) favs.delete(k); else favs.add(k); save(); }
document.addEventListener('click', (e) => {
  const dq = e.target.closest('[data-dir]'); if (dq) { e.stopPropagation(); walkTo(DATA[+dq.dataset.dir]); return; }
  const f = e.target.closest('[data-fav]'); if (f) { const r = DATA[+f.dataset.fav]; toggleFav(r); f.textContent = isSaved(r) ? '♥' : '♡'; f.classList.remove('pop'); void f.offsetWidth; f.classList.add('pop'); buzz(isSaved(r) ? [8, 40, 12] : 6); return; }
  if (e.target.closest('button, a, [data-walk], [data-fav]') && !e.target.closest('.open-btn, .bar-actions [data-open]')) return;
  const o = e.target.closest('.card [data-open], .card.tap[data-open]'); if (o && !o.closest('#nightList, #coffeeList')) openSheet(+o.dataset.open);
});

// ---------- Houstonians: the little people on the map ----------
let simN = null, simTimer = null;
function renderSim() {
  const n = simN; if (!n || !city) return hideSim(); const i = city.npcInfo(n), b = $('#simCard');
  b.innerHTML = `<div class="sc-top"><span class="sc-av">${i.emoji}</span><div class="sc-who"><b>${esc(i.name)}</b><small>${esc(i.role)}${i.under ? ' · in the tunnels' : ''} · ${i.mood}</small></div><button class="sc-x" data-sim="x" aria-label="Close">✕</button></div>
    <div class="sc-doing">${esc(i.doing)}</div>
    <div class="sc-acts"><button data-sim="follow" class="${i.following ? 'on' : ''}">${i.following ? '⭐ Following' : '⭐ Follow'}</button>${i.place ? `<button data-sim="place">${esc(i.place.name)} ›</button>` : ''}</div>`;
  b.hidden = false;
}
function showSim(n) { simN = n; $('#mapFound')?.classList.remove('on'); renderSim(); clearInterval(simTimer); simTimer = setInterval(renderSim, 1000); buzz(6); }
function hideSim() { simN = null; clearInterval(simTimer); const b = $('#simCard'); if (b) b.hidden = true; if (city) city.followNpc(null); }
$('#simCard').onclick = (e) => {
  const a = e.target.closest('[data-sim]')?.dataset.sim; if (!a || !simN) return;
  if (a === 'x') return hideSim();
  if (a === 'follow') { city.followNpc(city.followN === simN ? null : simN); renderSim(); return; }
  if (a === 'place') { const p = city.npcInfo(simN).place; if (p) openSheet(p.id); }
};
// tap a building or a rail station: what it is, and what's inside or when the next trains come
function showBldg(l) {
  if (city && !l.station) city.focusSt = null;
  simN = null; clearInterval(simTimer); $('#mapFound')?.classList.remove('on'); const b = $('#simCard');
  let body = '';
  if (l.station) {
    const nt = l.ll ? nextTrains({ lat: l.ll[0], lng: l.ll[1] }) : null;
    body = nt && nt.arr.length ? `<div class="sc-doing">${nt.arr.map((a) => `<span class="sc-tr"><i style="background:${a.color}"></i>${esc(a.line)} → ${esc(a.toward)} · <b>${a.min <= 0 ? 'now' : a.min + ' min'}</b></span>`).join('')}</div>` : `<div class="sc-doing">Live arrival times show here when METRO's live feed is connected.</div>`;
  } else {
    const facts = [l.h ? `${l.h} m tall` : '', l.year ? `built ${l.year}` : ''].filter(Boolean).join(' · ');
    const ABOUT = { 'Williams Tower': 'Philip Johnson’s Uptown landmark — its rooftop beacon sweeps the sky every night', 'The Waterwall': '64-ft horseshoe fountain in Gerald D. Hines Waterwall Park, right below Williams Tower' }, ab = Object.keys(ABOUT).find((k) => (l.n || '').startsWith(k));
    body = `<div class="sc-doing">${esc(facts || 'Downtown building')}</div>` + (l.places?.length ? `<div class="sc-acts">${l.places.slice(0, 6).map((p) => `<button data-bp="${p.id}">${esc(p.name)} ›</button>`).join('')}</div>` : `<div class="sc-doing" style="opacity:.7">No restaurants or bars listed inside.</div>`);
    if (ab) body += `<div class="sc-doing">${esc(ABOUT[ab])}</div>`;
  }
  b.innerHTML = `<div class="sc-top"><span class="sc-av">${l.station ? '🚊' : l.type === 'parking' || l.type === 'garage' ? '🅿️' : l.type === 'hotel' ? '🏨' : l.type === 'church' ? '⛪' : '🏙️'}</span><div class="sc-who"><b>${esc(l.station ? l.sname + ' Station' : l.n)}</b><small>${esc(l.station ? l.n.replace(/^🚊 [^·]+· /, '') : (l.places?.length ? `${l.places.length} place${l.places.length > 1 ? 's' : ''} inside` : 'Tap a pin to see a restaurant'))}</small></div><button class="sc-x" data-sim="x" aria-label="Close">✕</button></div>${body}`;
  b.hidden = false; buzz(6);
}
$('#simCard').addEventListener('click', (e) => { const id = e.target.closest('[data-bp]')?.dataset.bp; if (id != null) { openSheet(+id); } const x = e.target.closest('[data-sim="x"]'); if (x && !simN) { $('#simCard').hidden = true; if (city) city.focusSt = null; } });
let simOpen = false, lastStats = null;
function renderSimStats(s) {
  lastStats = s; const b = $('#simStats'); if (!b || VIEW?.hide?.people) { if (b) b.hidden = true; return; }
  const people = s.walking + s.inside + s.inLine + s.under;
  b.hidden = false; b.setAttribute('aria-expanded', simOpen);
  b.innerHTML = simOpen
    ? `<b>${s.phase}</b><span>👥 ${people} Houstonians · 🚶 ${s.walking} walking · 🍽️ ${s.inside} inside${s.inLine ? ` · ⏳ ${s.inLine} in line` : ''}${s.under ? ` · 🚇 ${s.under} in tunnels` : ''}${s.hh ? ` · 🍹 ${s.hh} at happy hour` : ''}${s.riding ? ` · 🚕 ${s.riding} rides` : ''}</span>${s.busiest ? `<span>🔥 Busiest block: ${esc(s.busiest)}</span>` : ''}<em>A simulation: crowds follow the time of day, weather and what's open, not live counts</em>`
    : `${s.phase.split(' ')[0]} 👥 ${people}${s.inLine ? ` · ⏳ ${s.inLine}` : ''}`;
}
$('#simStats').onclick = () => { simOpen = !simOpen; if (lastStats) renderSimStats(lastStats); };

// ---------- map ----------
let city = null, mapMatch = false, mapOpen = false;
// Opening the map: show the loading screen, fetch the city, build it, and take the screen away only once the map has painted.
let MAP_P = null, _mlSlow = 0;
function mapLoad(state) {
  const el = $('#mapLoad'), msg = $('#mlMsg'), retry = $('#mlRetry'); clearTimeout(_mlSlow);
  if (!state) { el.classList.add('gone'); setTimeout(() => { if (el.classList.contains('gone')) el.hidden = true; }, 350); return; }
  el.hidden = false; el.classList.remove('gone'); el.classList.toggle('failed', state === 'failed'); retry.hidden = state !== 'failed';
  msg.textContent = state === 'fetch' ? 'Loading Houston’s streets and buildings' : state === 'build' ? 'Drawing the city' : 'The map didn’t load. Check your connection and try again.';
  if (state === 'fetch') _mlSlow = setTimeout(() => { msg.textContent = 'Still loading. The map is a big download on a slow connection'; }, 9000);
}
const painted = () => new Promise((ok) => { let done = false; const go = () => { if (!done) { done = true; ok(); } }; requestAnimationFrame(() => setTimeout(go, 40)); setTimeout(go, 400); });
function openMap() {
  if (city) return Promise.resolve(); if (MAP_P) return MAP_P;
  if (!GEO_READY) mapLoad('fetch');
  return (MAP_P = loadGeo().then(() => {
    if (!BUILDINGS || !STREETS) { GEO_P = null; GEO_READY = false; throw new Error('map files did not load'); }   // forget the failed download so Try again fetches it
    mapLoad('build'); return painted(); }).then(() => {   // the build holds up the phone for a moment, so let the message paint first
    if (!$('#v-map').classList.contains('on')) return;
    initMap(); const draw = city.draw;
    city.draw = function (t) { draw.call(this, t); delete this.draw; requestAnimationFrame(() => requestAnimationFrame(() => mapLoad(null))); };
  }).catch((e) => { console.warn(e); city = null; mapLoad('failed'); }).finally(() => { MAP_P = null; }));
}
$('#mlRetry').onclick = () => show('map');
function initMap() {
  if (city) return;
  city = new CityMap($('#city'), DATA.filter((r) => !r.beyond), {
    areaName: (r) => areaTag(r),
    stops: metroStatic && metroStatic.stops,
    buildings: BUILDINGS,   // real footprints and heights from OpenStreetMap
    streets: STREETS,       // real street centrelines, parks, water, rail and trees
    isOpen: (p) => isOpen(p) !== false,
    onSelect: (all, spot) => { const places = all.filter((p) => city.sceneOk(p)); return places.length === 1 ? openSheet(places[0].id) : listSheet(places, spot.label); },
    onNpc: (n) => showSim(n),
    hhNow: (p) => !!hhNow(p), isOpen: (p) => isOpen(p) !== false,
    onStats: (s) => renderSimStats(s),
    onNpcGone: (n) => { toast(`👋 ${n.name} left downtown`); hideSim(); },
    onNpcFollow: (on) => { if (!on && simN) renderSim(); },
    onHistory: (n) => $('#mapBack').classList.toggle('show', n > 0),
    onLandmark: (l) => (l.bldg || l.station ? showBldg(l) : toast(`🏙️ ${l.n}`)),
    onCorner: (c, near) => showFound(c.label, near),
    onRotate: (a) => { $('#needle').style.transform = `rotate(${a}rad)`; },
    onNav: (st) => { lastNav = st; renderNav(st); },
    onFollow: () => { const b = $('#nvFollow'); if (b) b.textContent = '📍 Recenter'; },
    onVehicle: (c) => toast(c.live
      ? `● LIVE ${c.kind === 'train' ? '🚊 METRORail' : '🚌 METRO route'} ${c.route || ''}${c.rname ? ' — ' + c.rname : ''}${c.est ? ' · position estimated from METRO arrival predictions' : ''}`
      : c.kind === 'waymo' ? '🚗 Waymo — a driverless robotaxi (animated)' : c.kind === 'bus' ? '🚌 METRO bus (animated) — stops at the blue M signs' : c.line === 'red' ? '🚊 METRORail Red Line (animated) — runs down Main St' : '🚊 METRORail Green / Purple line (animated) — Capitol & Rusk'),
    onMode: (m) => { $('#mapMsg').classList.remove('fade'); clearTimeout(window._mm); window._mm = setTimeout(() => $('#mapMsg').classList.add('fade'), 3500); document.querySelectorAll('#layerSeg button').forEach((b) => b.classList.toggle('on', b.dataset.m === m)); $('#mapMsg').textContent = m === 'tunnel' ? 'Underground: the downtown tunnel food courts' : m === 'both' ? 'Street level on top · tunnels below' : 'Drag to move · pinch or double-tap to zoom'; },
  });
  if (EVENTS.length) city.setEvents(EVENTS);
  setInterval(renderGameChip, 60000); renderGameChip();
  setTimeout(() => fetch('homes.json').then((r) => (r.ok ? r.json() : null)).then((j) => j && city?.setHomes(j)).catch(() => {}), 1200);   // the surrounding neighbourhoods, after the map is up
  if (WX) { city.preferTunnel = wxBad(); city.weather = WX; }
  $('#needle').style.transform = `rotate(${city.compass()}rad)`; window._city = city;
  if (USER) city.setUser(USER);
  pollMetro(); setInterval(pollMetro, 60000);
  const tunnels = DATA.filter((r) => r.tunnel).length;
  setTimeout(() => $('#mapMsg').classList.add('fade'), 4500);
  $('#legend').innerHTML = `<button class="lgd-toggle" id="lgdToggle" aria-expanded="true">Key <b>▾</b></button><div class="lgd-body"><span><i class="dot" style="background:#e8590c"></i><b id="lgStreet" style="font-weight:inherit"></b></span><span><i class="dot" style="background:#12b886"></i><b id="lgTun" style="font-weight:inherit"></b></span><span><i class="dot" style="background:#868e96"></i>Closed</span><span><i class="dot" style="background:#e03131"></i>Red Line</span><span><i class="dot" style="background:linear-gradient(90deg,#2f9e44 50%,#7048e8 50%)"></i>Green/Purple</span><span>🚌 Bus</span><span>🚗 Waymo</span><p class="lgd-hint">Drag to move · pinch or double-tap to zoom · twist two fingers to rotate · tap a street to name the corner${BUILDINGS ? ' · buildings © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors' : ''}</p></div>`;
  const lg = $('#legend'), setLg = (open) => { lg.classList.toggle('min', !open); $('#lgdToggle').setAttribute('aria-expanded', open); try { localStorage.setItem('lgdOpen', open ? '1' : '0'); } catch (e) {} };
  let lgOpen = innerWidth > 600; try { const s = localStorage.getItem('lgdOpen'); if (s != null) lgOpen = s === '1'; } catch (e) {}
  setLg(lgOpen); $('#lgdToggle').onclick = () => setLg(lg.classList.contains('min'));
  setScene(SCENE, true); applyView(); applyLight();
  renderPick();
}
document.querySelectorAll('#layerSeg button').forEach((b) => (b.onclick = () => city.setMode(b.dataset.m)));

// ---------- live METRO buses and trains (when the site's METRO_API_KEY is set) ----------
let metroStatic = null, metroLast = null, BUILDINGS = null, STREETS = null;
// next trains at the rail station nearest a place, from METRO's live predictions
function nextTrains(r) {
  const L = metroLast, S = metroStatic; if (!L || !L.ready || !S || !r.lat) return null; const R = S.routes || {}, ST = S.stops || {}, now = Date.now() / 1000;
  const rail = (L.trips || []).filter((t) => [0, 1, 2].includes((R[t.route] || [])[1])); if (!rail.length) return null;
  const railStops = new Set(rail.flatMap((t) => t.s.map(([sid]) => sid))), d2 = (sid) => { const s = ST[sid]; return s ? ((s[0] - r.lat) * 110.85) ** 2 + ((s[1] - r.lng) * 96.68) ** 2 : 1e9; };
  const best = [...railStops].sort((a, b) => d2(a) - d2(b))[0]; if (!best || d2(best) > 0.6 * 0.6) return null;   // within ~600 m
  const name = ST[best][2].replace(/ (Station|Stop).*$/, ''), same = [...railStops].filter((sid) => ST[sid] && ST[sid][2].replace(/ (Station|Stop).*$/, '') === name);
  const arr = []; for (const t of rail) for (const [sid, tm] of t.s) if (same.includes(sid) && tm > now - 30) { const last = t.s[t.s.length - 1]; arr.push({ line: (R[t.route] || [])[3] || t.route, color: '#' + ((R[t.route] || [])[2] || '888'), toward: ST[last[0]] ? ST[last[0]][2].replace(/ (Station|Stop).*$/, '') : '', min: Math.max(0, Math.round((tm - now) / 60)) }); }
  arr.sort((a, b) => a.min - b.min); const seen = new Set(), out = []; for (const x of arr) { const k = x.line + x.toward + x.min; if (!seen.has(k)) { seen.add(k); out.push(x); } if (out.length >= 4) break; }
  return { station: name, walk: Math.max(1, Math.round(Math.sqrt(d2(best)) * 1000 / 80)), arr: out };
}
async function pollMetro() {
  if (!city || city.paused || document.hidden || !$('#v-map').classList.contains('on')) return;
  try {
    const r = await fetch('api/metro', { cache: 'no-store' }); if (!r.ok) return;
    const j = await r.json(); metroLast = j;
    if (!j.ready) { city.setLive(null); $('#liveChip').hidden = true; return; }
    if (!metroStatic) metroStatic = await fetch('metro-static.json').then((x) => (x.ok ? x.json() : null)).catch(() => null);
    const ok = j.stats.positions === 200 || j.stats.tripUpdates === 200;
    city.setLive(ok ? j : null, metroStatic);
    setTimeout(() => {
      const n = city.liveCars || [], tr = n.filter((c) => c.kind === 'train').length, bu = n.length - tr, chip = $('#liveChip');
      chip.hidden = false; chip.classList.toggle('warn', !ok);
      chip.textContent = ok ? `● LIVE · ${bu} 🚌${city.liveRailSeen ? ` · ${tr} 🚊` : ''}` : `⚠️ METRO live: ${j.stats.tripUpdates || 'no connection'}`;
    }, 300);
  } catch (e) {}
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) pollMetro(); });
$('#liveChip').onclick = () => {
  const j = metroLast; if (!j) return;
  const ok = j.stats.positions === 200 || j.stats.tripUpdates === 200;
  toast(ok ? `Live from METRO's real-time feed · updated ${new Date((j.feedTime || j.at) * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}. ${city.liveRailSeen ? '' : 'METRO isn\'t sending train predictions right now, so trains are animated. '}Waymos are animated.`
    : `METRO's feed answered ${j.stats.tripUpdates || 'nothing'} — check the METRO_API_KEY. Showing animated traffic for now.`);
};

// ---------- find a corner, an address or a spot on the map ----------
const walkMin = (d) => Math.max(1, Math.round((d * 10) / 75));
function showFound(label, near) {
  const places = [], walk = new Map();
  for (const { s, d } of near) for (const p of s.places) if (!walk.has(p.id)) { places.push(p); walk.set(p.id, walkMin(d)); }
  const bar = $('#mapFound');
  bar.innerHTML = `<div><b>📍 ${esc(label)}</b><div class="meta">${places.length ? `${places.length} spots within about a block` : 'No restaurants right at this corner'}</div></div>${places.length ? '<button class="btn" id="fSee">See them</button>' : ''}<button class="close" id="fX" aria-label="Close">×</button>`;
  bar.classList.add('on'); if (simN) hideSim();   // one card at a time
  if (places.length) $('#fSee').onclick = () => listSheet(places, 'Near ' + label, walk);
  $('#fX').onclick = () => { bar.classList.remove('on'); if (city) city.mark = null; };
}
function findSuggestions(q) {
  const out = [], st = parseStreetQuery(q);
  if (st) out.push(st.kind === 'parallel' ? { t: '⚠️ ' + st.label } : { t: '📍 ' + st.label, st });
  if (q.trim().length >= 2) DATA.map((r) => [r, searchScore(r, q)]).filter(([, v]) => v >= 2).sort((a, b) => b[1] - a[1]).slice(0, st ? 3 : 5).forEach(([r]) => out.push({ t: `${styleFor(r).emoji} ${r.name}${r.tunnel ? ' · tunnel' : ''}`, r }));
  return out;
}
function runFind(item) {
  $('#findBox').classList.remove('on'); $('#findIn').blur();
  if (item.st) { const res = city.goTo(item.st); if (res) showFound(item.st.label, res.near); else toast("Couldn't place that on the map"); }
  else if (item.r) { const r = item.r; $('#mapFound').classList.remove('on'); lastFound = r; $('#findIn').value = r.name;
    if (city.offMap?.has(r.id) || !city.spots.some((s) => s.places.some((p) => p.id === r.id))) { openSheet(r.id); toast(`${r.name} is past the edge of the drawn map — opening its card`); return; }
    if (!city.sceneOk(r)) setScene(r.day ? 'day' : 'night', true); city.setPick(r.id); toast(`📍 ${r.name} — tap the bouncing pin, or ROUTE for walking directions`); }
}
$('#mapFind').onclick = () => { $('#moreBtn').click(); $('#findIn').focus(); };
$('#findIn').addEventListener('focus', () => { $('#findBox').classList.add('on'); renderFind(); });
$('#findIn').addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== $('#findIn')) $('#findBox').classList.remove('on'); }, 250));
let lastFound = null;
$('#sbRoute').onclick = () => {   // route to what's searched (or picked) — straight into walking directions
  const q = $('#findIn').value.trim(), top = q ? findSuggestions(q).find((x) => x.r || x.st) : null;
  const r = top?.r || (!q && (lastFound || (city?.pick != null ? DATA[city.pick] : null)));
  if (r) { $('#findBox').classList.remove('on'); $('#findIn').blur(); walkTo(r); return; }
  if (top?.st) { runFind(top); toast('Pick a spot near that corner, then tap ROUTE'); return; }
  $('#findIn').focus(); toast('Search for a place, then tap ROUTE');
};
// ---------- quick filters along the bottom of the map ----------
const CHIPS = [
  { k: 'all', l: 'All' },
  { k: 'open', l: '🟢 Open now', f: (r) => isOpen(r) === true },
  { k: 'hh', l: '🍹 Happy hour now', f: (r) => !!hhNow(r) },
  { k: 'saved', l: '♥ Saved', f: (r) => isSaved(r) },
  { k: 'coffee', l: '☕ Coffee', f: (r) => isCoffee(r) },
  { k: 'mex', l: '🌮 Mexican', re: /mexican|tex-mex|taco|taqueria|birria/i },
  { k: 'pizza', l: '🍕 Pizza', re: /pizza/i },
  { k: 'burger', l: '🍔 Burgers', re: /burger|american|diner/i },
  { k: 'asian', l: '🍜 Asian', re: /asian|chinese|vietnam|pho|thai|korean|ramen|noodle|dumpling/i },
  { k: 'sushi', l: '🍣 Sushi', re: /sushi|japanese|izakaya/i },
  { k: 'italian', l: '🍝 Italian', re: /italian|pasta/i },
  { k: 'steak', l: '🥩 Steak', re: /steak|chophouse/i },
  { k: 'bbq', l: '🍖 BBQ', re: /bbq|barbecue|smokehouse/i },
  { k: 'seafood', l: '🦐 Seafood', re: /seafood|oyster|fish|crab/i },
  { k: 'healthy', l: '🥗 Healthy', re: /salad|healthy|vegan|vegetarian|poke|bowl/i },
  { k: 'park', l: '🅿️ Parking' },
  ...MAP_AREAS.map((a) => ({ k: 'area:' + a.k, l: `${a.e} ${a.l}`, f: (r) => areaOf(r) === a.k, area: a })),
];
let chip = 'all', mapFocus = null; if (city) city.focusPins = false;   // mapFocus: a coffee / steak set pinned on the map (other refreshes must not wipe it)
function focusSpots(ids) { if (!city) return; city.focusPins = !!ids && ids.size > 0 && ids.size <= 400; const S = city.spots.filter((s) => s.places.some((p) => ids.has(p.id)) && !s.tunnel); if (!S.length) return; let best = S[0], bn = -1; for (const s of S) { let n = 0; for (const t of S) if (Math.hypot(s.x - t.x, s.y - t.y) < 260) n++; if (n > bn) { bn = n; best = s; } } city.zoomTo(best.x, best.y, 0.3, 0); }   // centre on the busiest stretch of the chosen spots   // lead with the busiest cluster of the chosen spots; tapping any cluster zooms further
const chipText = (r) => [r.name, r.type, ...(r.cuisines || [])].join(' ');
function renderChips() { $('#mapChips').innerHTML = (chip !== 'all' ? '<button class="mchip clr" data-c="all">✕ Clear</button>' : '') + CHIPS.map((c) => `<button class="mchip ${chip === c.k ? 'on' : ''}" data-c="${c.k}">${c.l}</button>`).join(''); }
function applyChip(quiet) {
  if (!city) return; const c = CHIPS.find((x) => x.k === chip);
  city.showParking = chip === 'park';
  if (chip === 'all' || chip === 'park') { city.setHighlight(null); if (chip === 'park' && !quiet) toast('🅿️ Garages in dark blue, surface lots in light blue'); return; }
  const ids = DATA.filter((r) => (c.f ? c.f(r) : c.re.test(chipText(r))) && city.sceneOk(r)).map((r) => r.id);
  city.setHighlight(new Set(ids));
  if (c.area && !quiet) fitArea(c.area);
  if (!quiet) toast(ids.length ? `${c.l}: ${ids.length} spot${ids.length === 1 ? '' : 's'}` : `No ${c.l.replace(/^\S+ /, '').toLowerCase()} spots on this map`);
  mapOpen = false; $('#mapOpen')?.classList.remove('on');
}
$('#mapChips').onclick = (e) => { const b = e.target.closest('[data-c]'); if (!b) return; mapFocus = null; if (city) city.focusPins = false; $('#mapFound')?.classList.remove('on'); chip = chip === b.dataset.c || b.dataset.c === 'all' ? 'all' : b.dataset.c; mapArea = chip.startsWith('area:') ? chip.slice(5) : null; renderChips(); applyChip(); if (typeof renderAreaMenu === 'function') renderAreaMenu(); };
renderChips();
$('#findMe').onclick = () => findMe();
function renderFind() {
  const q = $('#findIn').value, list = findSuggestions(q);
  $('#findList').innerHTML = list.length ? list.map((x, i) => `<button data-f="${i}" ${x.st || x.r ? '' : 'disabled'}>${esc(x.t)}</button>`).join('') : `<div class="meta">Try a corner like <b>Main &amp; Texas</b>, an address like <b>1000 Main</b>, or a restaurant name.</div>`;
  $('#findList').onclick = (e) => { const b = e.target.closest('[data-f]'); if (b) runFind(list[+b.dataset.f]); };
}
$('#findIn').oninput = () => { $('#findClear').hidden = !$('#findIn').value; renderFind(); };
$('#findClear').onclick = () => { const i = $('#findIn'); i.value = ''; $('#findClear').hidden = true; renderFind(); $('#mapFound')?.classList.remove('on'); if (city) city.mark = null; i.focus(); };
$('#findForm').onsubmit = (e) => { e.preventDefault(); const l = findSuggestions($('#findIn').value).filter((x) => x.st || x.r); if (l.length) runFind(l[0]); else toast('No street corner or spot matches that'); };
$('#mapBack').onclick = () => { closeSheet(); city?.back(); };
// keep the Back pill and the directions panel just under the map controls, however many rows they wrap to
function placeUnderHud() {
  const hud = document.querySelector('#v-map .hud'); if (!hud) return; const b = hud.getBoundingClientRect(), top = b.bottom - hud.parentElement.getBoundingClientRect().top + 8;
  const np = $('#navPanel'), nh = np.classList.contains('on') ? np.offsetHeight + 8 : 0;
  np.style.top = top + 'px'; $('#mapBack').style.top = top + nh + 'px';
  reserveControls();
}
function reserveControls() {   // tell the map where the floating controls are so street and building labels avoid them
  if (!city) return; const c = $('#city').getBoundingClientRect();
  city.reserved = ['#v-map .hud', '#mapBack', '#legend', '#v-map .zoombox', '#navPanel', '#mapFound']
    .map((q) => document.querySelector(q)).filter((el) => el && el.offsetParent && getComputedStyle(el).display !== 'none' && !el.hidden)
    .map((el) => { const r = el.getBoundingClientRect(); return [r.left - c.left, r.top - c.top, r.right - c.left, r.bottom - c.top]; }).filter((r) => r[2] - r[0] > 2);
}
window.addEventListener('resize', placeUnderHud); { const ro = new ResizeObserver(placeUnderHud); for (const q of ['#v-map .hud', '#navPanel', '#legend', '#v-map .zoombox', '#mapBack', '#mapFound']) { const el = document.querySelector(q); if (el) ro.observe(el); } new MutationObserver(reserveControls).observe($('#v-map'), { subtree: true, attributes: true, attributeFilter: ['class', 'hidden', 'style'] }); }
$('#zcomp').onclick = () => city?.spin(0);
$('#zrot').onclick = () => city?.spin(city.v.r + Math.PI / 2);
$('#zin').onclick = () => city.zoom(1.4); $('#zout').onclick = () => city.zoom(1 / 1.4); $('#zfit').onclick = () => { city.anim = null; city.fitAll = !city.fitAll; city.fit(); };
$('#mapMatch').onclick = (e) => { mapMatch = !mapMatch; e.currentTarget.classList.toggle('on', mapMatch); renderPick(); toast(mapMatch ? 'Highlighting spots that match your Pick filters' : 'Showing everything'); };
$('#mapOpen').onclick = (e) => {
  mapOpen = !mapOpen; e.currentTarget.classList.toggle('on', mapOpen); mapFocus = null; if (city) city.focusPins = false; $('#mapFound')?.classList.remove('on');
  city.setHighlight(mapOpen ? new Set(DATA.filter((r) => isOpen(r)).map((r) => r.id)) : (mapMatch ? new Set(ranked().map(([r]) => r.id)) : null));
};

// ---------- map scene: ☀️ Day (food) vs 🌙 Night (bars & clubs) ----------
let SCENE = 'day';
function renderLegend() {
  const L = DATA.filter((r) => (SCENE === 'night' ? r.night : r.day)), t = L.filter((r) => r.tunnel).length;
  if ($('#lgStreet')) { $('#lgStreet').textContent = `${SCENE === 'night' ? 'Bars' : 'Street'} (${L.length - t})`; $('#lgTun').textContent = `Tunnels (${t})`; }
}
function setScene(sc, quiet) {
  SCENE = sc; city?.setScene(sc); applyLight();
  document.querySelectorAll('#sceneSeg button').forEach((b) => b.classList.toggle('on', b.dataset.s === sc));
  $('#v-map').classList.toggle('nightscene', sc === 'night');
  renderLegend();
  if (city && city.pick != null && DATA[city.pick] && !city.sceneOk(DATA[city.pick])) city.setPick(null);
  if (typeof applyChip === 'function' && chip !== 'all') applyChip(true);
  if (!quiet) toast(sc === 'night' ? `🌙 Night: ${DATA.filter((r) => r.night).length} bars, lounges & clubs` : `☀️ Day: ${FOOD.length} spots for breakfast, brunch, lunch, dinner & happy hour`);
}
document.querySelectorAll('#sceneSeg button').forEach((b) => (b.onclick = () => setScene(b.dataset.s)));

// ---------- Night: downtown bars, happy hours, late night ----------
const NIGHT_F = [
  { k: 'speak', l: '🤫 Speakeasy', re: /speakeasy|hidden|secret|behind (a|the|closed)|prohibition|password|angel share|bad news/i },
  { k: 'hh', l: '🍹 Happy hour now', f: (r) => !!hhNow(r) }, { k: 'open', l: '🟢 Open now', f: (r) => isOpen(r) === true }, { k: 'late', l: '🌃 Open late', f: (r) => openLate(r) },
  { k: 'cocktail', l: '🍸 Cocktails', re: /cocktail|speakeasy|lounge|spirit|bandista|angel share|bad news|foxheart|henke|behind closed/i }, { k: 'beer', l: '🍺 Beer', re: /pub|brew|tap|saloon|beer|ale|saucer|dive|icehouse/i },
  { k: 'wine', l: '🍷 Wine', re: /wine|vino|cellar/i }, { k: 'whiskey', l: '🥃 Whiskey', re: /bourbon|whiske?y|bottle|moonshin/i }, { k: 'sports', l: '📺 Sports', re: /sports|biggio|pub|saloon|tavern/i },
  { k: 'music', l: '🎶 Music & DJs', re: /blues|music|dj|jazz|piano|concert|club|cherry|distrito|bauhaus|dipper/i }, { k: 'club', l: '💃 Dance', re: /nightclub|club|dance|cherry|distrito/i },
  { k: 'patio', l: '☀️ Patio', re: /patio|rooftop|roof|terrace|garden|lawn/i }, { k: 'roof', l: '🏙️ Rooftop', f: (r) => (r.meals || []).includes('Rooftop') }, { k: 'dog', l: '🐶 Dogs OK', f: (r) => (r.meals || []).includes('Pet Friendly') },
];
const nightText = (r) => [r.name, r.type, r.note, ...(r.cuisines || []), ...(r.meals || []), ...(r.vibes || [])].join(' ');
function openLate(r) { const d = new Date(); d.setDate(d.getDate() + (d.getHours() < 5 ? 0 : 1)); d.setHours(0, 45, 0, 0); return isOpen(r, d) === true || r.lateListed; }
let nightF = new Set(), nightSort = 'now';
function nightScore(r) { return (hhNow(r) ? 4 : 0) + (isOpen(r) === true ? 2 : 0) + (openLate(r) ? 1 : 0) + (r.bar && /bar|lounge|pub|club|saloon|brew/i.test(r.type) ? 0.5 : 0); }
function renderNight() {
  const bars = DATA.filter((r) => r.night);
  $('#nClear').disabled = !nightF.size && barea === 'any';
  $('#nightChips').innerHTML = NIGHT_F.map((f) => `<button class="chip ${nightF.has(f.k) ? 'on' : ''}" data-nf="${f.k}">${f.l}</button>`).join('');
  $('#nArea').value = barea; $('#nArea').classList.toggle('on', barea !== 'any');
  let list = bars.filter((r) => areaOk(r, barea, true) && [...nightF].every((k) => { const f = NIGHT_F.find((x) => x.k === k); return f.f ? f.f(r) : f.re.test(nightText(r)); }));
  const by = { now: (a, b) => nightScore(b) - nightScore(a) || a.name.localeCompare(b.name), near: (a, b) => (walkMinsTo(a) ?? 999) - (walkMinsTo(b) ?? 999), az: (a, b) => a.name.localeCompare(b.name) };
  list.sort(by[nightSort] || by.now);
  const onNow = bars.filter((r) => hhNow(r)), openNow = bars.filter((r) => isOpen(r) === true).length;
  $('#nightSub').textContent = `${bars.length} bars & lounges · ${openNow} open now · ${onNow.length} happy hour${onNow.length === 1 ? '' : 's'} on right now`;
  $('#hhNowRow').innerHTML = onNow.length ? `<h3 class="nh">🍹 Happy hour right now</h3><div class="hscroll">${onNow.map((r) => { const s = hhNow(r), h = hhFor(r); return `<button class="hhcard" data-open="${r.id}"><b>${esc(r.name)}</b><span>${esc(h.deals)}</span><em>${s.closesAt ? 'Ends ' + esc(s.closesAt) : 'On now'}${walkMinsTo(r) != null ? ' · 🚶 ' + walkMinsTo(r) + ' min' : ''}</em></button>`; }).join('')}</div>` : `<div class="meta" style="margin:6px 0 4px">No verified happy hours on right now — tap 🍹 on a bar to see when its next one starts.</div>`;
  pagedList($('#nightList'), list, barCard, '<div class="empty">No bars match all of those. Try removing a filter.</div>');
  $('#nightCount').textContent = `${list.length} spot${list.length === 1 ? '' : 's'}`;
}
function barCard(r) {
  const o = openLabel(r), h = hhFor(r), hn = hhNow(r), w = walkMinsTo(r);
  return `<div class="card bar">
  <button class="fav" data-fav="${r.id}" title="Favorite" aria-label="${isSaved(r) ? 'Remove ' + esc(r.name) + ' from favorites' : 'Save ' + esc(r.name) + ' to favorites'}">${isSaved(r) ? '♥' : '♡'}</button>
  <div class="chead">${tile(r)}<div><h3>${esc(r.name)}</h3>
  <div class="meta">${esc(r.type)} · ${esc((r.address || '').replace(', Houston, TX', ''))}${r.tunnel ? ' · 🚇 tunnel' : ''}</div></div></div>
  <div class="tags">${o.known ? `<span class="tag ${o.open ? 'open' : 'closed'}">${esc(o.label)}</span>` : ''}${popupOn(r) ? `<span class="tag">✨ ${esc(r.popup.label || 'Pop-up')} · thru ${esc(popupEnd(r))}</span>` : ''}${r.soon ? `<span class="tag soon">🚧 ${esc(r.soon)}</span>` : ''}${openLate(r) ? '<span class="tag">🌃 Late</span>' : ''}${liveTonight(r) ? `<span class="tag open">🎵 Live music tonight</span>` : ''}${steakTonight(r) ? `<span class="tag open">🥩 Steak night ${esc(steakTonight(r).price || '')}</span>` : ''}${(r.meals || []).includes('Rooftop') ? '<span class="tag out">🏙️ Rooftop</span>' : (r.meals || []).includes('Patio') ? '<span class="tag out">☀️ Patio</span>' : ''}${(r.meals || []).includes('Pet Friendly') ? '<span class="tag out">🐶 Dogs OK</span>' : ''}${w != null ? `<span class="tag">🚶 ${w} min</span>` : ''}</div>
  ${h ? `<div class="hhbox ${hn ? 'on' : ''}"><b>🍹 ${hn ? 'Happy hour now' + (hn.closesAt ? ' · till ' + esc(hn.closesAt) : '') : esc(h.when)}</b><span>${esc(h.deals)}</span>${h.confidence === 'verify' ? '<em>Double-check before you go</em>' : ''}</div>`
      : r.hhListed ? `<div class="hhbox"><b>🍹 Listed for happy hour</b><span>Times and prices aren't published yet — check with the bar.</span></div>` : ''}
  <div class="row bar-actions"><button class="btn ghost sm" data-open="${r.id}">Details</button><button class="btn sm" data-walk="${r.id}">${dirLabel(r)}</button></div></div>`;
}
$('#nClear').onclick = () => { nightF.clear(); barea = 'any'; store.set('barea', barea); renderNight(); };
$('#nightChips').onclick = (e) => { const b = e.target.closest('[data-nf]'); if (!b) return; const k = b.dataset.nf; nightF.has(k) ? nightF.delete(k) : nightF.add(k); renderNight(); };
$('#nightSort').onchange = (e) => { nightSort = e.target.value; if (nightSort === 'near' && !USER) startLocate(); renderNight(); };
$('#nightMap').onclick = () => { onMap(()=>setScene('night')); };
document.addEventListener('click', (e) => { const w = e.target.closest('[data-walk]'); if (w) walkTo(DATA[+w.dataset.walk]); const o = e.target.closest('.hhcard[data-open], .bar-actions [data-open]'); if (o) openSheet(+o.dataset.open); });

// ---------- Coffee: cafés, espresso bars, tea & boba ----------
const isCoffee = (r) => /coffee|caf[eé]|espresso|tea\b|boba|roast/i.test(r.type || '') || /coffee|espresso|roaster|starbucks|\bboba\b|\btea\b|kopi|prelude|tenfold|blackwater|boomtown|day 6|slow drip|fifth vessel|three keys/i.test(r.name);
const COFFEE_F = [
  { k: 'open', l: '🟢 Open now', f: (r) => isOpen(r) === true },
  { k: 'local', l: '🏠 Local shops', f: (r) => !/starbucks|corner bakery|einstein|dunkin|panera/i.test(r.name) },
  { k: 'chain', l: '⭐ Starbucks & chains', f: (r) => /starbucks|corner bakery|einstein|dunkin|panera/i.test(r.name) },
  { k: 'tea', l: '🧋 Tea & boba', f: (r) => /tea|boba/i.test(r.name + ' ' + r.type) },
  { k: 'bakery', l: '🥐 Pastries & bakery', f: (r) => /bak|pastr|croissant|bagel|donut/i.test(r.name + ' ' + r.type + ' ' + (r.tryit || '')) },
  { k: 'tunnel', l: '🚇 In the tunnels', f: (r) => !!r.tunnel },
  { k: 'street', l: '🏙️ Street level', f: (r) => !r.tunnel },
];
let coffeeF = new Set(), coffeeSort = 'now';
function renderCoffee() {
  const all = DATA.filter(isCoffee);
  $('#cClear').disabled = !coffeeF.size && barea === 'any';
  $('#coffeeChips').innerHTML = COFFEE_F.map((f) => `<button class="chip ${coffeeF.has(f.k) ? 'on' : ''}" data-cf="${f.k}">${f.l}</button>`).join('');
  $('#cArea').value = barea; $('#cArea').classList.toggle('on', barea !== 'any');
  const list = all.filter((r) => areaOk(r, barea, true) && [...coffeeF].every((k) => COFFEE_F.find((x) => x.k === k).f(r)));
  const by = { now: (a, b) => (isOpen(b) === true) - (isOpen(a) === true) || (walkMinsTo(a) ?? 99) - (walkMinsTo(b) ?? 99) || a.name.localeCompare(b.name), near: (a, b) => (walkMinsTo(a) ?? 999) - (walkMinsTo(b) ?? 999), az: (a, b) => a.name.localeCompare(b.name) };
  list.sort(by[coffeeSort] || by.now);
  const open = all.filter((r) => isOpen(r) === true).length;
  $('#coffeeSub').textContent = `${all.length} coffee shops, cafés & tea spots · ${open} open now · ${all.filter((r) => r.tunnel).length} in the tunnels`;
  pagedList($('#coffeeList'), list, (r) => { const o = openLabel(r), w = walkMinsTo(r); return `<div class="card bar">
    <button class="fav" data-fav="${r.id}" title="Favorite" aria-label="${isSaved(r) ? 'Remove ' + esc(r.name) + ' from favorites' : 'Save ' + esc(r.name) + ' to favorites'}">${isSaved(r) ? '♥' : '♡'}</button>
    <div class="chead">${tile(r)}<div><h3>${esc(r.name)}</h3>
    <div class="meta">${esc(r.type)} · ${esc((r.address || '').replace(', Houston, TX', ''))}${r.venue ? ' · ' + esc(r.venue) : ''}</div></div></div>
    <div class="tags">${o.known ? `<span class="tag ${o.open ? 'open' : 'closed'}">${esc(o.label)}</span>` : ''}${r.tunnel ? '<span class="tag">🚇 Tunnel</span>' : ''}${w != null ? `<span class="tag">🚶 ${w} min</span>` : ''}</div>
    ${r.note ? `<div class="meta" style="margin-top:6px">${esc(r.note)}</div>` : ''}
    <div class="row bar-actions"><button class="btn ghost sm" data-open="${r.id}">Details</button><button class="btn sm" data-walk="${r.id}">${dirLabel(r)}</button></div></div>`; }, '<div class="empty">No coffee spots match all of those. Try removing a filter.</div>');
  $('#coffeeCount').textContent = `${list.length} spot${list.length === 1 ? '' : 's'}`;
}
$('#cClear').onclick = () => { coffeeF.clear(); barea = 'any'; store.set('barea', barea); renderCoffee(); };
$('#coffeeChips').onclick = (e) => { const b = e.target.closest('[data-cf]'); if (!b) return; const k = b.dataset.cf; coffeeF.has(k) ? coffeeF.delete(k) : coffeeF.add(k); renderCoffee(); };
$('#coffeeSort').onchange = (e) => { coffeeSort = e.target.value; if (coffeeSort === 'near' && !USER) startLocate(() => renderCoffee()); renderCoffee(); };
$('#coffeeMap').onclick = () => {
  const ids = DATA.filter((r) => isCoffee(r) && !r.beyond);
  onMap(()=>{ setScene('day', true); mapFocus = new Set(ids.map((r) => r.id)); chip = 'all'; renderChips(); city?.setHighlight(mapFocus); setTimeout(() => focusSpots(mapFocus), 120); });
  const bar = $('#mapFound'); bar.innerHTML = `<div><b>☕ Coffee shops</b><div class="meta">${ids.filter((r) => !r.tunnel).length} coffee shops shown as ☕ pins · tap one for details${ids.some((r) => r.tunnel) ? ` · ${ids.filter((r) => r.tunnel).length} more in the tunnels` : ''}</div></div><button class="btn ghost" id="fX">✕ Exit coffee view</button>`;
  bar.classList.add('on'); $('#fX').onclick = () => { bar.classList.remove('on'); mapFocus = null; if (city) city.focusPins = false; city.setHighlight(mapOpen ? new Set(DATA.filter((r) => isOpen(r)).map((r) => r.id)) : null); };
};
document.addEventListener('click', (e) => { const o = e.target.closest('#coffeeList .bar-actions [data-open]'); if (o) openSheet(+o.dataset.open); });

// ---------- steak nights (public/steak-nights.json, checked by hand) ----------
const SDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], SDAY_L = { Sun: 'Sunday', Mon: 'Monday', Tue: 'Tuesday', Wed: 'Wednesday', Thu: 'Thursday', Fri: 'Friday', Sat: 'Saturday' };
let STEAK = null, steakDay = 'today';
const snorm = (s) => String(s || '').toLowerCase().replace(/[’']/g, '').replace(/&/g, 'and').replace(/[^a-z0-9]/g, '');
let venueData, venueIndex;
function matchingVenues(k){
  if(venueData!==DATA){
    venueIndex=new Map();
    for(const r of DATA){
      const key=snorm(r.name);
      if(!venueIndex.has(key))venueIndex.set(key,[]);
      venueIndex.get(key).push(r);
    }
    venueData=DATA;
  }
  return venueIndex.get(k)||[];
}
const steakSpot = (n, addr) => { const k = snorm(n), num = (addr || '').match(/^\d+/)?.[0]; const L = matchingVenues(k); const matches=num ? L.filter(r=>r.address?.match(/^\d+/)?.[0]===num) : L; return matches.length===1 ? matches[0] : null; };   // same-name chains: the address number picks the right location
function holidayException(d){return ['2026-12-24','2026-12-25'].includes(localYmd(d));}
function weeklyOK(x,d){
  if(x.time && localYmd(d)===localYmd(houstonNow())){
    const end=eventTime(x.time)?.end;
    if(end!=null && d.getHours()*60+d.getMinutes()>=end)return false;
  }
  if(x.verify || x.flex || x.hiatus || weeklyPaused(d))return false;
  const r=steakSpot(x.m||x.n,x.addr);
  return !r || !closedAllDay(r,d);
}
function featuredSteak(x,d){return x.holidayDate===localYmd(nextDate(d));}
function steakOrder(d){return (a,b)=>Number(featuredSteak(b,d))-Number(featuredSteak(a,d)) || Number(!!a.verify)-Number(!!b.verify);}

const steakToday = () => SDAYS[houstonNow().getDay()];
// Seasonal pop-ups: overrides carry popup {from:'MM-DD', to:'MM-DD', label}. popupOn → true in season, false out of season, null if not a pop-up.
function popupOn(r) { const p = r && r.popup; if (!p) return null; const t = houstonNow(), md = String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0'); return p.from <= p.to ? md >= p.from && md <= p.to : md >= p.from || md <= p.to; }
function popupEnd(r) { const [m, d] = r.popup.to.split('-').map(Number); return ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][m - 1] + ' ' + d; }
function steakTonight(r) { if (!STEAK) return null; const d = steakToday(), k = snorm(r.name); return STEAK.nights.find((x) => x.days.includes(d) && snorm(x.m||x.n)===k && steakSpot(x.m||x.n,x.addr)===r && weeklyOK(x,houstonNow())) || null; }
async function loadSteak() { if (STEAK) return STEAK; try { STEAK = await (await fetch('steak-nights.json')).json(); } catch { STEAK = { nights: [] }; } return STEAK; }
async function renderSteak() {
  await loadSteak();
  const today = steakToday(), day = steakDay === 'today' ? today : steakDay;
  $('#steakDays').innerHTML = dayStrip(steakDay, 'sd'); $('#steakDays').className = 'daygrid';
  $('#sArea').value = barea; $('#sArea').classList.toggle('on', barea !== 'any');
  $('#sClear').disabled = steakDay === 'today' && barea === 'any';
  const rows = STEAK.nights.map((x) => ({ ...x, r: steakSpot(x.m || x.n, x.addr) })).filter((x) => barea === 'any' || (x.r && areaOk(x.r, barea)));
  const order = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], days = steakDay === 'all' ? order : [day];
  const cardOf = (x, selected) => { const r = x.r, w = r ? walkMinsTo(r) : null, at = r ? areaTag(r) : '';
    return `<div class="card bar">${r ? `<div class="chead">${tile(r)}<div>` : '<div class="chead"><span class="ctile" style="--tc:#a33">🥩</span><div>'}<h3>${esc(r ? r.name : x.n)}</h3>
    <div class="meta">${esc(r ? (r.address || '').replace(', Houston, TX', '') : x.addr || '')}</div></div></div>
    ${x.time || x.price ? `<div class="facts">${x.time ? `<span>${esc(x.time)}</span>` : ''}${x.price ? `<span class="hot">${esc(x.price)}</span>` : ''}</div>` : ''}
    <p class="desc">${esc(x.deal)}</p>
    ${featuredSteak(x,selected)?'<a class="linkbtn" target="_blank" rel="noopener" href="'+esc(x.holidayUrl)+'">✨ '+esc(x.holidayNote)+'</a>':''}
    <div class="tags">${at ? `<span class="tag">${esc(at)}</span>` : ''}${w != null ? `<span class="tag">🚶 ${w} min</span>` : ''}${x.days.length > 1 ? `<span class="tag">${x.days.join(' · ')}</span>` : ''}${x.hiatus ? '<span class="tag closed">On hiatus</span>' : !weeklyOK(x,nextDate(selected)) ? '<span class="tag closed">Call ahead</span>' : ''}</div>
    <div class="meta" style="margin-top:6px">Source: <a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.src)}</a>${x.as ? ' · ' + esc(x.as) : ' · older or undated'}</div>
    ${r ? `<div class="row bar-actions"><button class="btn ghost sm" data-open="${r.id}">Details</button><button class="btn sm" data-walk="${r.id}">${dirLabel(r)}</button></div>` : `<div class="row bar-actions"><span class="meta">Use the address to get directions</span><a class="btn ghost sm" target="_blank" rel="noopener" href="https://www.google.com/maps/search/${encodeURIComponent(x.n + ' ' + (x.addr || '').replace(/\s*\(.*\)/, '') + ' Houston')}">🗺️ Maps</a></div>`}</div>`; };
  let n = 0;
  $('#steakList').innerHTML = days.map((d) => { const list = rows.filter((x) => x.days.includes(d)).sort((a, b) => steakOrder(d)(a,b) || (a.r && walkMinsTo(a.r) || 99) - (b.r && walkMinsTo(b.r) || 99)); n += list.length;
    return `${days.length > 1 || steakDay !== 'today' ? `<h3 style="margin:14px 0 6px">${SDAY_L[d]}${d === today ? ' · tonight' : ''}</h3>` : ''}<div class="grid">${list.map(x=>cardOf(x,d)).join('') || `<div class="empty">No steak nights on ${SDAY_L[d]}${barea !== 'any' ? ' in this area' : ''}. Try another day.</div>`}</div>`; }).join('');
  $('#steakSub').textContent = `${STEAK.nights.length} weekly steak nights across the inner loop`;
  $('#steakCount').textContent = `${n} deal${n === 1 ? '' : 's'}`;
  $('#steakNote').textContent = 'Weekly schedule. Check individual sources for dates. Confirm holiday service before going.';
}
$('#sClear').onclick = () => { steakDay = 'today'; barea = 'any'; store.set('barea', barea); renderSteak(); };
$('#steakDays').onclick = (e) => { const b = e.target.closest('[data-sd]'); if (!b) return; steakDay = b.dataset.sd; renderSteak(); };

// ---------- all you can eat (sushi + Korean BBQ) ----------
let AYCE = null, ayceKind = 'loop';
const AYK = { sushi: ['🍣', 'AYCE sushi', '#1f6f8b'], kbbq: ['🥓', 'AYCE Korean BBQ', '#a3401f'], hotpot: ['🍲', 'AYCE hot pot & shabu', '#b5651d'], brazilian: ['🔥', 'Brazilian rodizio', '#2f7d32'], buffet: ['🍛', 'Buffet', '#7a4fa0'] };
async function renderAyce() {
  if (!AYCE) { try { AYCE = await (await fetch('ayce.json')).json(); } catch { AYCE = { spots: [] }; } }
  const K = [['loop', '📍 Houston'], ['sushi', '🍣 Sushi'], ['kbbq', '🥓 Korean BBQ'], ['hotpot', '🍲 Hot pot & shabu'], ['brazilian', '🔥 Brazilian'], ['buffet', '🍛 Buffets & brunch'], ['all', 'Everywhere']];
  $('#aClear').disabled = ayceKind === 'loop';
  $('#ayceKinds').innerHTML = K.map(([k, l]) => `<button class="chip ${ayceKind === k ? 'on' : ''}" data-ak="${k}">${l}</button>`).join('');
  const rows = AYCE.spots.map((x) => ({ ...x, r: x.m ? steakSpot(x.m) : steakSpot(x.n) }))
    .filter((x) => ayceKind === 'all' || (ayceKind === 'loop' ? !x.out : x.kind === ayceKind))
    .sort((a, b) => !!a.out - !!b.out || !a.r - !b.r || (a.r && walkMinsTo(a.r) || 99) - (b.r && walkMinsTo(b.r) || 99));
  const card = (x) => { const r = x.r, w = r ? walkMinsTo(r) : null;
    return `<div class="card bar"><div class="chead">${r ? tile(r) : `<span class="ctile" style="--tc:${AYK[x.kind]?.[2] || '#a3401f'}">${AYK[x.kind]?.[0] || '🍽️'}</span>`}<div><h3>${esc(x.n)}</h3>
    <div class="meta">${AYK[x.kind]?.[1] || 'All you can eat'} · ${esc(x.region)}${x.addr ? ' · ' + esc(x.addr) : ''}</div></div></div>
    <div class="meta" style="margin-top:6px"><b>${esc(x.prices)}</b></div>${x.note ? `<div class="meta" style="margin-top:4px">${esc(x.note)}</div>` : ''}
    <div class="tags">${w != null ? `<span class="tag">🚶 ${w} min</span>` : ''}${x.out ? '<span class="tag">Outside the Loop</span>' : ''}</div>
    <div class="meta" style="margin-top:6px">Source: <a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.src)}</a></div>
    ${r ? `<div class="row bar-actions"><button class="btn ghost sm" data-open="${r.id}">Details</button><button class="btn sm" data-walk="${r.id}">${dirLabel(r)}</button></div>` : `<div class="row bar-actions"><a class="btn ghost sm" target="_blank" rel="noopener" href="https://www.google.com/maps/search/${encodeURIComponent(x.n + ' ' + (x.addr || x.region) + ' Houston')}">🗺️ Maps</a></div>`}</div>`; };
  $('#ayceList').innerHTML = `<div class="grid">${rows.map(card).join('') || '<div class="empty">Nothing here yet.</div>'}</div>`;
  const inLoop = AYCE.spots.filter((x) => !x.out).length;
  $('#ayceSub').textContent = `${AYCE.spots.length} all-you-can-eat spots (sushi, Korean BBQ, hot pot, Brazilian and buffets) — ${inLoop} in Houston proper`;
  $('#ayceNote').textContent = `Checked ${AYCE.checked || ''}. ${AYCE.note || ''}`;
}
$('#aClear').onclick = () => { ayceKind = 'loop'; renderAyce(); };
$('#ayceKinds').onclick = (e) => { const b = e.target.closest('[data-ak]'); if (!b) return; ayceKind = b.dataset.ak; renderAyce(); };
document.addEventListener('click', (e) => { const o = e.target.closest('#ayceList .bar-actions [data-open]'); if (o) openSheet(+o.dataset.open); });
document.addEventListener('click', (e) => { const o = e.target.closest('#steakList .bar-actions [data-open]'); if (o) openSheet(+o.dataset.open); });
$('#steakMap').onclick = async () => {
  await loadSteak(); const d = steakDay === 'today' ? steakToday() : steakDay;
  const ids = STEAK.nights.filter((x) => steakDay === 'all' || (x.days.includes(d) && weeklyOK(x,nextDate(d)))).map((x) => steakSpot(x.m || x.n,x.addr)).filter(Boolean);
  onMap(()=>{ mapFocus = new Set(ids.map((r) => r.id)); city?.setHighlight(mapFocus); setTimeout(() => focusSpots(mapFocus), 120); });
  const bar = $('#mapFound'); bar.innerHTML = `<div><b>🥩 Steak nights${steakDay === 'all' ? '' : ' · ' + SDAY_L[d]}</b><div class="meta">${ids.length} steak spots shown as pins · tap one for details</div></div><button class="btn ghost" id="fX">✕ Exit steak view</button>`;
  bar.classList.add('on'); $('#fX').onclick = () => { bar.classList.remove('on'); mapFocus = null; if (city) city.focusPins = false; city.setHighlight(null); };
};



// ---------- drawn icon set (replaces emoji in nav, sub-tabs and home tiles) ----------
const ICON = {
  home: '<path d="M4 11l8-7 8 7v8.5a.5.5 0 0 1-.5.5H15v-6H9v6H4.5a.5.5 0 0 1-.5-.5z"/>',
  pick: '<rect x="4" y="4" width="16" height="16" rx="4"/><circle cx="9" cy="9" r="1.2" fill="currentColor"/><circle cx="15" cy="15" r="1.2" fill="currentColor"/><circle cx="12" cy="12" r="1.2" fill="currentColor"/><circle cx="15" cy="9" r="1.2" fill="currentColor"/><circle cx="9" cy="15" r="1.2" fill="currentColor"/>',
  explore: '<circle cx="12" cy="12" r="8"/><path d="M15.5 8.5l-2 5-5 2 2-5z"/>',
  map: '<path d="M9 4.5L4 6.5v13l5-2 6 2 5-2v-13l-5 2z"/><path d="M9 4.5v13M15 6.5v13"/>',
  week: '<rect x="4" y="5.5" width="16" height="14.5" rx="3"/><path d="M4 10h16M9 3.5v4M15 3.5v4"/>',

  food: '<path d="M6 3v5a2 2 0 0 0 4 0V3M8 10v11M16.5 3c-2.2 2.2-2.2 6.5 0 8.5V21"/>',
  coffee: '<path d="M5 10h11v4a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5z"/><path d="M16 11.5h1.5a2.5 2.5 0 0 1 0 5H16M9 3.5c-1 1 1 2 0 3.5M12.5 3.5c-1 1 1 2 0 3.5"/>',
  night: '<path d="M5 5h14l-7 8zM12 13v7M8 20h8M15.5 5L18 2.5"/>',
  steak: '<path d="M7 7.5c3.2-4 10-3.6 12.4.6 1.8 3.2-.4 7.6-4.4 8.4-2.8.6-3.6 3.5-7 3.5-2.8 0-4.6-2.6-3.8-5.4.5-2 1.4-4.9 2.8-7.1z"/><circle cx="14.5" cy="11" r="2"/>',
  ayce: '<path d="M4 12h16a8 8 0 0 1-16 0zM9.5 20.5h5M13 3.5l-3.5 7M18.5 4.5L12 10.5"/>',
  live: '<path d="M9 18V5.5l10-2V16"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="16" r="2.5"/>',
  holiday: '<path d="M10 3l2.3 6.7L19 12l-6.7 2.3L10 21l-2.3-6.7L1 12l6.7-2.3zM19 2v6m-3-3h6"/>',
};
ICON.browse = ICON.food;
ICON.deals = '<path d="M12 21L4 7c5-3.4 11-3.4 16 0z"/><path d="M5.6 9.8c4-2.4 8.800-2.400 12.800 0"/><circle cx="10.500" cy="13" r="1"/><circle cx="13.500" cy="15" r="1"/>';
ICON.nightplan = '<circle cx="6" cy="6" r="2.500"/><circle cx="18" cy="18" r="2.500"/><path d="M8.500 6H15a3 3 0 0 1 0 6H9a3 3 0 0 0 0 6h6.500"/>';
ICON.fresh = '<path d="M12 3l2.500 5.600 6 .6-4.500 4 1.300 6L12 16l-5.300 3.200 1.300-6-4.500-4 6-.6z"/>';
ICON.xmas = '<rect x="4" y="9" width="16" height="11" rx="2"/><path d="M4 13h16M12 9v11M12 9c-5 0-5-5-2-5 1.500 0 2 2 2 5zM12 9c5 0 5-5 2-5-1.500 0-2 2-2 5z"/>';
ICON.tonight = '<path d="M14.5 4a7 7 0 1 0 5.5 11.4A8 8 0 0 1 14.5 4z"/><path d="M18 3v3M16.5 4.5h3"/>';
ICON.brunch = '<circle cx="10" cy="13" r="6"/><circle cx="10" cy="13" r="2.2"/><path d="M16 13h5"/>';
ICON.patio = '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5.2 5.2l1.8 1.8M17 17l1.8 1.8M5.2 18.8L7 17M17 7l1.8-1.8"/>';
ICON.cal = '<rect x="4" y="5.5" width="16" height="14.5" rx="3"/><path d="M4 10h16M9 3.5v4M15 3.5v4M12 13v4M10 15h4"/>';
ICON.lock = '<rect x="5" y="11" width="14" height="9" rx="2.5"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>';
ICON.swap = '<path d="M4 8h13l-3-3M20 16H7l3 3"/>';
ICON.list = '<path d="M7 4h10a1 1 0 0 1 1 1v15l-6-4-6 4V5a1 1 0 0 1 1-1z"/>';

function icon(n) { return ICON[n] ? `<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[n]}</svg>` : ''; }
function decorateIcons() {
  document.querySelectorAll('.subtabs button i').forEach((i) => { if (!i.querySelector('svg')) i.innerHTML = icon(i.parentElement.dataset.v); });
  document.querySelectorAll('button').forEach((b) => { const t = b.firstChild; if (t && t.nodeType === 3 && /^\s*🗺️/.test(t.textContent)) { t.textContent = t.textContent.replace(/^\s*🗺️\s*/, ' '); b.insertAdjacentHTML('afterbegin', icon('map')); b.classList.add('wico'); } });
  document.querySelectorAll('.tabs button > span').forEach((s) => { const v = s.parentElement.dataset.v; if (!s.querySelector('svg')) s.innerHTML = icon(v === 'browse' ? 'explore' : v); });
}
// a calendar-style strip: today first, then the next six days; optional 'All' cell
function dayStrip(cur, attr, withAll = true) {
  const K = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], t = houstonNow(), out = [];
  for (let i = 0; i < 7; i++) { const d = new Date(t); d.setDate(t.getDate() + i); const k = K[d.getDay()];
    const on = cur === k || (cur === 'today' && i === 0);
    out.push(`<button class="${on ? 'on' : ''}${i === 0 ? ' today' : ''}" data-${attr}="${i === 0 ? 'today' : k}"><small>${i === 0 ? 'Today' : k}</small><b>${d.getDate()}</b></button>`); }
  if (withAll) out.push(`<button class="${cur === 'all' ? 'on' : ''}" data-${attr}="all"><small>Week</small><b>All</b></button>`);
  return out.join('');
}


// ---------- weekly trivia / karaoke / comedy (public/weekly-nights.json) ----------
let WEEK = null;
async function loadWeekly() { if (WEEK) return WEEK; try { WEEK = await (await fetch('weekly-nights.json')).json(); } catch { WEEK = { spots: [] }; } return WEEK; }
const KIND = { trivia: ['🧠', 'Trivia'], karaoke: ['🎤', 'Karaoke'], comedy: ['😂', 'Comedy'] };

// ---------- add-to-calendar reminders (.ics with a 1-hour alert) ----------
let CAL = [];
function nextDate(k) { const K = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], t = houstonNow(); if (k === 'today') return t; for (let i = 0; i < 7; i++) { const d = new Date(t); d.setDate(t.getDate() + i); if (K[d.getDay()] === k) return d; } return t; }
function eventTime(s){
  const m=/^(?:from\s+|~)?(1[0-2]|[1-9])(?::([0-5]\d))?\s*(am|pm)?(?:\s*[-–]\s*(1[0-2]|[1-9])(?::([0-5]\d))?\s*(am|pm))?\b/i.exec((s||'').trim());
  if(!m || !(m[3]||m[6]))return null;
  const mins=(h,min,ap)=>(+h%12+(/pm/i.test(ap)?12:0))*60+Number(min||0);
  const start=mins(m[1],m[2],m[3]||m[6]);
  let end=m[4]?mins(m[4],m[5],m[6]):null;
  if(end!==null && end<=start){
    if(!m[3])return null;
    end+=1440;
  }
  return {start,end};
}
function addToCal(c) {
  const slot=eventTime(c.time);
  if(!slot)return;
  const d=nextDate(c.day), e=new Date(d);
  d.setHours(0,slot.start,0,0); e.setHours(0,slot.end??slot.start+120,0,0);
  const f = (x) => `${x.getFullYear()}${String(x.getMonth() + 1).padStart(2, '0')}${String(x.getDate()).padStart(2, '0')}T${String(x.getHours()).padStart(2, '0')}${String(x.getMinutes()).padStart(2, '0')}00`;
  const clean = (s) => String(s || '').replace(/[,;\\]/g, (m) => '\\' + m).replace(/\n/g, ' ');
  const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Inner Loop Eats//EN', 'BEGIN:VEVENT', `UID:${Date.now()}@innerloopeats`, `DTSTAMP:${f(new Date())}`, `DTSTART;TZID=America/Chicago:${f(d)}`, `DTEND;TZID=America/Chicago:${f(e)}`, `SUMMARY:${clean(c.title)}`, `LOCATION:${clean(c.where)}`, `DESCRIPTION:${clean(c.notes)}`, 'BEGIN:VALARM', 'TRIGGER:-PT1H', 'ACTION:DISPLAY', `DESCRIPTION:${clean(c.title)}`, 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
  const url = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' })); const a = document.createElement('a'); a.href = url; a.download = c.title.replace(/[^\w ]+/g, '').trim().slice(0, 40) + '.ics'; document.body.appendChild(a); a.click(); setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 1500);
  toast('📅 Calendar event ready, with a reminder an hour before');
}
document.addEventListener('click', (e) => { const b = e.target.closest('[data-cal]'); if (b) { e.stopPropagation(); addToCal(CAL[+b.dataset.cal]); } }, true);
const calBtn = (c) => `<button class="tbtn ico-only" data-cal="${CAL.push(c) - 1}" aria-label="Add ${esc(c.title)} to calendar">${icon('cal')}</button>`;

// ---------- Tonight: everything on for a day in one place ----------
let tonDay = 'today';
async function renderTonight() {
  await Promise.all([loadSteak(), loadLive(), loadHoliday(), loadWeekly(), loadFoodN()]);
  CAL = []; const today = steakToday(), d = tonDay === 'today' ? today : tonDay, isToday = d === today;
  $('#tonDays').innerHTML = dayStrip(tonDay === 'all' ? 'today' : tonDay, 'td', false);
  $('#tonTitle').textContent = isToday ? 'Tonight' : SDAY_L[d];
  const row = (r, name, line, emoji, c) => `<div class="trow">${r ? tile(r) : `<span class="ctile">${emoji}</span>`}<div class="tmain"><b>${esc(name)}</b><span>${esc(line)}</span></div><div class="tact">${c ? calBtn(c) : ''}${r ? `<button class="tbtn" data-topen="${r.id}">Details</button>` : `<a class="tbtn" target="_blank" rel="noopener" href="https://www.google.com/maps/search/${encodeURIComponent(name + ' Houston TX')}">Map</a>`}</div></div>`;
  const sec = (title, ico, items, go) => items.length ? `<section class="tsec"><div class="thead"><h3>${icon(ico)}<span>${title}</span></h3><span class="tcount">${items.length}</span>${go && items.length > 6 ? `<button class="tsee" data-v="${go}">See all</button>` : ''}</div>${items.slice(0, go ? 6 : 12).join('')}</section>` : '';
  const at = (x) => (x.time ? x.time + ' · ' : '');
  const eventDate=nextDate(d);
  const hh = isToday ? DATA.filter((r) => !r.beyond && hhNow(r)).map((r) => [r, hhNow(r)]).sort((a, b) => (rateFor(b[0])?.r || 0) - (rateFor(a[0])?.r || 0)).map(([r, h]) => row(r, r.name, `Happy hour till ${h.closesAt}`, '🍹')) : [];
  const steak = STEAK.nights.filter((x) => x.days.includes(d) && weeklyOK(x,eventDate)).sort(steakOrder(d)).map((x) => { const r = steakSpot(x.m || x.n, x.addr); return row(r, r ? r.name : x.n, (featuredSteak(x,d)?'✨ '+x.holidayNote+' · ':'') + at(x) + (x.price ? x.price + ' · ' : '') + x.deal, '🥩', !eventTime(x.time) ? null : { title: `Steak night: ${x.n}`, where: r ? r.address : x.addr, day: d, time: x.time, notes: x.deal }); });
  const live = LIVE.spots.filter((x) => x.days.includes(d) && weeklyOK(x,eventDate)).sort((a, b) => !!a.verify - !!b.verify).map((x) => { const r = steakSpot(x.m || x.n, x.addr); return row(r, r ? r.name : x.n, ((x.jazz || []).includes(d) ? 'Jazz · ' : '') + at(x) + x.what, '🎵', !eventTime(x.time) ? null : { title: `Live music: ${x.n}`, where: r ? r.address : x.addr, day: d, time: x.time, notes: x.what }); });
  const wk = WEEK.spots.filter((x) => x.days.includes(d) && weeklyOK(x,eventDate)).map((x) => { const r = steakSpot(x.m || x.n, x.addr); return row(r, (r ? r.name : x.n), KIND[x.kind][1] + ' · ' + at(x) + x.what, KIND[x.kind][0], !eventTime(x.time) ? null : { title: `${KIND[x.kind][1]}: ${x.n}`, where: r ? r.address : x.addr, day: d, time: x.time, notes: x.what }); });

  const hol=HOL.spots.filter(x=>holidayState(x,eventDate).on).sort((a,b)=>Number(!!b.dates)-Number(!!a.dates)).map(x=>row(holidayVenue(x),x.n,holidayState(x,eventDate).when,'✨'));
  const food = FOODN.spots.filter((x) => x.days.includes(d) && weeklyOK(x,eventDate)).map((x) => { const r = steakSpot(x.m || x.n, x.addr); return row(r, r ? r.name : x.n, `${FKIND[x.kind][1]} · ${at(x)}${x.price ? x.price + ' · ' : ''}${x.deal}`, FKIND[x.kind][0]); });
  const mine = FINDS.filter((x) => x.days.includes(d)).map((x) => { const r = findRef(x); return row(r, x.n, [PKIND[x.kind][1], x.time, x.price, x.what].filter(Boolean).join(' · '), PKIND[x.kind][0], eventTime(x.time) ? { title: `${PKIND[x.kind][1]}: ${x.n}`, where: x.addr, day: d, time: x.time, notes: x.what } : null); });
  const n = hh.length + steak.length + live.length + wk.length + hol.length + food.length + mine.length;
  $('#tonSub').textContent = `${n} thing${n === 1 ? '' : 's'} on${isToday ? ' tonight' : ' ' + SDAY_L[d]} in and around the inner loop`;
  if(weeklyPaused(eventDate))$('#tonSub').textContent+=' · Weekly specials excluded for the holiday.';
  $('#tonList').innerHTML = sec('Your finds', 'list', mine, null) + sec('Happy hour now', 'night', hh, 'night') + sec('Steak nights', 'steak', steak, 'steak') + sec('Pizza, taco, wing & burger nights', 'deals', food, 'deals') + sec('Live music', 'live', live, 'live') + sec('Trivia, karaoke & comedy', 'pick', wk, null) + sec('Holiday pop-ups', 'holiday', hol, 'holiday') || '<div class="empty">Nothing listed for this day yet.</div>';
}
$('#tonDays').onclick = (e) => { const b = e.target.closest('[data-td]'); if (!b) return; tonDay = b.dataset.td; renderTonight(); };
$('#tonList').addEventListener('click', (e) => { const o = e.target.closest('[data-topen]'); if (o) openSheet(+o.dataset.topen); const s = e.target.closest('.tsee'); if (s) show(s.dataset.v); });

// ---------- collections: weekend brunch, patio weather, saved lists ----------
let COLL = 'brunch', LISTS = store.get('lists', {});
const saveLists = () => store.set('lists', LISTS);
const BRUNCH_MUSIC = [['Empire State Jazz Cafe', 'Sunday jazz brunch, noon–3pm'], ['MKT Bar', 'Live music at Sunday brunch'], ['Bar Madonna', 'Sunday jazz in the garden, 3–6pm'], ['Marmo', 'House pianist at weekend brunch from noon']];
function renderCollect() {
  let title = '', sub = '', list = [], extra = '';
  if (COLL === 'brunch') {
    title = 'Weekend brunch'; list = DATA.filter((r) => !r.beyond && r.meals.includes('Brunch')).sort((a, b) => (rateFor(b)?.r || 0) - (rateFor(a)?.r || 0));
    sub = `${list.length} brunch spots, best rated first`;
    extra = `<section class="tsec"><div class="thead"><h3>${icon('live')}<span>Brunch with music</span></h3></div>${BRUNCH_MUSIC.map(([n, l]) => { const r = steakSpot(n, ''); return `<div class="trow">${r ? tile(r) : '<span class="ctile">🎷</span>'}<div class="tmain"><b>${esc(r ? r.name : n)}</b><span>${esc(l)}</span></div><div class="tact">${r ? `<button class="tbtn" data-topen="${r.id}">Details</button>` : ''}</div></div>`; }).join('')}</section>`;
  } else if (COLL === 'patio') {
    title = 'Patio weather'; list = DATA.filter((r) => !r.beyond && isPatio(r) && isOpen(r)).sort((a, b) => (rateFor(b)?.r || 0) - (rateFor(a)?.r || 0));
    sub = `${WX ? wxLine().split(' — ')[0] + ' · ' : ''}${list.length} patios, rooftops and gardens open now`;
  } else if (COLL.startsWith('list:')) {
    const nm = COLL.slice(5), names = new Set(LISTS[nm] || []); title = nm; list = DATA.filter((r) => names.has(r.name) || names.has(placeKey(r)));
    sub = `${list.length} saved spot${list.length === 1 ? '' : 's'}`;
    extra = `<div class="row" style="margin:0 0 12px"><button class="btn sm" data-lshare="${esc(nm)}">Share this list</button><button class="btn ghost sm" data-ldel="${esc(nm)}">Delete list</button></div>`;
  }
  $('#collTitle').textContent = title; $('#collSub').textContent = sub;
  $('#collList').innerHTML = extra + `<div class="grid">${list.slice(0, 80).map((r) => card(r)).join('') || '<div class="empty">Nothing here yet. Open any place and tap “Add to a list”.</div>'}</div>`;
}
function openColl(k) { COLL = k; show('collect'); }
$('#collList').addEventListener('click', (e) => { const o = e.target.closest('[data-topen]'); if (o) openSheet(+o.dataset.topen); });
function shareList(nm) {
  const url = location.origin + location.pathname + '#list=' + encodeURIComponent(JSON.stringify({ n: nm, p: LISTS[nm] || [] }));
  if (navigator.share) navigator.share({ title: `${nm} · Inner Loop Eats`, url }).catch(() => {}); else navigator.clipboard?.writeText(url).then(() => toast('Link copied'));
}
function renderLists() {
  const el = $('#listsBox'); if (!el) return; const names = Object.keys(LISTS), bn = beenList().length;
  el.innerHTML = `<h3 class="sec" style="margin-top:22px">Yours</h3><div class="trow"><span class="ctile">${icon('map')}</span><div class="tmain"><b>Been there</b><span>${bn ? `${bn} place${bn === 1 ? '' : 's'}, with your stars and notes` : 'Your visits, stars and notes'}</span></div><div class="tact"><button class="tbtn" data-pg="been">Open</button></div></div><div class="trow"><span class="ctile">${icon('list')}</span><div class="tmain"><b>Paste a post</b><span>${FINDS.length ? `${FINDS.length} saved find${FINDS.length === 1 ? '' : 's'}` : 'Turn a TikTok or Instagram caption into a listing'}</span></div><div class="tact"><button class="tbtn" data-pg="paste">Open</button></div></div><h3 class="sec" style="margin-top:22px">Your lists</h3>${names.length ? names.map((n) => `<div class="trow"><span class="ctile">${icon('list')}</span><div class="tmain"><b>${esc(n)}</b><span>${LISTS[n].length} spot${LISTS[n].length === 1 ? '' : 's'}</span></div><div class="tact"><button class="tbtn" data-lshare="${esc(n)}">Share</button><button class="tbtn" data-lview="${esc(n)}">Open</button></div></div>`).join('') : '<p class="meta">Make lists like “Date night” or “Out-of-towners”: open any place and tap “Add to a list”.</p>'}`;
}
document.addEventListener('click', (e) => {
  const ad = e.target.closest('[data-addlist]'); if (ad) { const r = DATA[+ad.dataset.addlist], names = Object.keys(LISTS);
    const nm = (prompt(`Add ${r.name} to which list?${names.length ? '\nYour lists: ' + names.join(', ') : ''}`, names[0] || 'Date night') || '').trim(); if (!nm) return;
    LISTS[nm] = [...new Set([...(LISTS[nm] || []), placeKey(r)])]; saveLists(); renderLists(); toast(`Added to ${nm}`); return; }
  const sh = e.target.closest('[data-lshare]'); if (sh) { shareList(sh.dataset.lshare); return; }
  const lv = e.target.closest('[data-lview]'); if (lv) { openColl('list:' + lv.dataset.lview); return; }
  const ld = e.target.closest('[data-ldel]'); if (ld && confirm(`Delete the list “${ld.dataset.ldel}”?`)) { delete LISTS[ld.dataset.ldel]; saveLists(); renderLists(); show('week'); }
});
function importListFromHash() {
  if (!location.hash.startsWith('#list=')) return false;
  try { const o = JSON.parse(decodeURIComponent(location.hash.slice(6))); if (o && o.n && Array.isArray(o.p)) { LISTS[o.n] = [...new Set([...(LISTS[o.n] || []), ...o.p])]; saveLists(); history.replaceState(null, '', location.pathname); setTimeout(() => openColl('list:' + o.n), 300); return true; } } catch {}
  return false;
}

// ---------- live music (public/live-music.json, gathered from press + venue pages; "verify" = older source) ----------
let LIVE = null, liveDay = 'today', liveGenre = 'all';
async function loadLive() { if (LIVE) return LIVE; try { LIVE = await (await fetch('live-music.json')).json(); } catch { LIVE = { spots: [] }; } return LIVE; }
function liveTonight(r) { if (!LIVE) return null; const d = steakToday(), k = snorm(r.name); return LIVE.spots.find((x) => x.days.includes(d) && snorm(x.m||x.n)===k && steakSpot(x.m||x.n,x.addr)===r && weeklyOK(x,houstonNow())) || null; }
async function renderLive() {
  await loadLive();
  const today = steakToday(), day = liveDay === 'today' ? today : liveDay;
  $('#liveDays').innerHTML = dayStrip(liveDay, 'ld'); $('#liveDays').className = 'daygrid';
  $('#lArea').value = barea; $('#lArea').classList.toggle('on', barea !== 'any');
  $('#liveGenre').innerHTML = [['all', '🎵 All music'], ['jazz', '🎷 Jazz']].map(([k, l]) => `<button class="chip ${liveGenre === k ? 'on' : ''}" data-lg="${k}">${l}</button>`).join('');
  $('#lClear').disabled = liveDay === 'today' && barea === 'any' && liveGenre === 'all';
  const dayHit = (x, d) => (liveGenre === 'jazz' ? (x.jazz || []).includes(d) : x.days.includes(d));
  const rows = LIVE.spots.map((x) => ({ ...x, r: steakSpot(x.m || x.n, x.addr) })).filter((x) => barea === 'any' || (x.r && areaOk(x.r, barea)));
  const order = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], days = liveDay === 'all' ? order : [day];
  const cardOf = (x, selected) => { const r = x.r, w = r ? walkMinsTo(r) : null, at = r ? areaTag(r) : '';
    return `<div class="card bar">${r ? `<div class="chead">${tile(r)}<div>` : '<div class="chead"><span class="ctile" style="--tc:#2f7d6d">🎵</span><div>'}<h3>${esc(r ? r.name : x.n)}</h3>
    <div class="meta">${esc(r ? (r.address || '').replace(', Houston, TX', '') : x.addr || '')}</div></div></div>
    ${x.time || x.cost ? `<div class="facts">${x.time ? `<span>${esc(x.time)}</span>` : ''}${x.cost ? `<span class="hot">${esc(x.cost)}</span>` : ''}</div>` : ''}
    <p class="desc">${esc(x.what)}</p>
    <div class="tags">${at ? `<span class="tag">${esc(at)}</span>` : ''}${w != null ? `<span class="tag">🚶 ${w} min</span>` : ''}${(x.jazz || []).length ? `<span class="tag">🎷 Jazz${x.jazz.length < 7 ? ' · ' + x.jazz.join(' · ') : ' · most nights'}</span>` : ''}${x.flex ? '<span class="tag closed">Call for nights</span>' : x.days.length < 7 ? `<span class="tag">${x.days.join(' · ')}</span>` : '<span class="tag">Nightly</span>'}${(x.verify || (typeof selected==="string" && !weeklyOK(x,nextDate(selected)))) ? '<span class="tag closed">Check the calendar</span>' : ''}</div>
    <div class="meta" style="margin-top:6px">Source: <a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.src)}</a>${x.as ? ' · ' + esc(x.as) : ''}</div>
    ${r ? `<div class="row bar-actions"><button class="btn ghost sm" data-open="${r.id}">Details</button><button class="btn sm" data-walk="${r.id}">${dirLabel(r)}</button></div>` : `<div class="row bar-actions"><span class="meta">Outside our map area</span><a class="btn ghost sm" target="_blank" rel="noopener" href="https://www.google.com/maps/search/${encodeURIComponent(x.n + ' ' + (x.addr || '') + ' Houston TX')}">Open in Maps</a></div>`}</div>`; };
  let n = 0;
  $('#liveList').innerHTML = days.map((d) => { const list = rows.filter((x) => dayHit(x, d)).sort((a, b) => !!a.verify - !!b.verify || (a.r && walkMinsTo(a.r) || 99) - (b.r && walkMinsTo(b.r) || 99)); n += list.length;
    return `${days.length > 1 || liveDay !== 'today' ? `<h3 style="margin:14px 0 6px">${SDAY_L[d]}${d === today ? ' · tonight' : ''}</h3>` : ''}<div class="grid">${list.map(x=>cardOf(x,d)).join('') || `<div class="empty">No live music listed for ${SDAY_L[d]}${barea !== 'any' ? ' in this area' : ''}. Try another day.</div>`}</div>`; }).join('');
  const fl = liveGenre === 'all' && liveDay !== 'all' ? rows.filter((x) => x.flex) : [];
  if (fl.length) $('#liveList').insertAdjacentHTML('beforeend', `<h3 style="margin:18px 0 4px">Live music, nights vary</h3><p class="meta" style="margin:0 0 8px">These host music but don't publish fixed nights. Check their page or call before you go.</p><div class="grid">${fl.map(cardOf).join('')}</div>`);
  $('#liveSub').textContent = `${LIVE.spots.filter((x) => !x.flex).length} spots with weekly live music (${LIVE.spots.filter((x) => (x.jazz || []).length).length} with jazz) in and around the inner loop`;
  $('#liveCount').textContent = `${n} listing${n === 1 ? '' : 's'}`;
  $('#liveNote').textContent = `Checked ${LIVE.checked || ''}. ${LIVE.note || ''}`;
}
$('#lClear').onclick = () => { liveDay = 'today'; liveGenre = 'all'; barea = 'any'; store.set('barea', barea); renderLive(); };
$('#liveGenre').onclick = (e) => { const b = e.target.closest('[data-lg]'); if (!b) return; liveGenre = b.dataset.lg; renderLive(); };
$('#liveDays').onclick = (e) => { const b = e.target.closest('[data-ld]'); if (!b) return; liveDay = b.dataset.ld; renderLive(); };
document.addEventListener('click', (e) => { const o = e.target.closest('#liveList .bar-actions [data-open]'); if (o) openSheet(+o.dataset.open); });
$('#liveMap').onclick = async () => {
  await loadLive(); const d = liveDay === 'today' ? steakToday() : liveDay;
  const ids = LIVE.spots.filter((x) => liveDay === 'all' ? (liveGenre === 'jazz' ? (x.jazz || []).length : true) : weeklyOK(x,nextDate(d)) && (liveGenre === 'jazz' ? (x.jazz || []).includes(d) : x.days.includes(d))).map((x) => steakSpot(x.m || x.n, x.addr)).filter(Boolean);
  onMap(()=>{ mapFocus = new Set(ids.map((r) => r.id)); city?.setHighlight(mapFocus); setTimeout(() => focusSpots(mapFocus), 120); });
  const bar = $('#mapFound'); bar.innerHTML = `<div><b>🎵 Live music${liveDay === 'all' ? '' : ' · ' + SDAY_L[d]}</b><div class="meta">${ids.length} spots shown as pins · tap one for details</div></div><button class="btn ghost" id="fX">✕ Exit live music view</button>`;
  bar.classList.add('on'); $('#fX').onclick = () => { bar.classList.remove('on'); mapFocus = null; if (city) city.focusPins = false; city.setHighlight(null); };
};


// ---------- holiday pop-ups (public/holiday-popups.json) ----------
let HOL = null;
async function loadHoliday() { if (HOL) return HOL; try { HOL = await (await fetch('holiday-popups.json')).json(); } catch { HOL = { spots: [] }; } return HOL; }
// Calendar dates and minutes use Houston wall time, including on traveling devices.
function localYmd(d) {
  return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
}
function holidayVenue(x) {
  const r=steakSpot(x.m || x.n,x.addr);
  const street=x.addr?.match(/^\d+/)?.[0];
  return r && (!street || r.address.startsWith(street+' ')) ? r : null;
}
function holidaySlot(x,day){
  const date=localYmd(day), dow=day.getDay();
  if(x.verify || !x.to || date<(x.from||HOL.checked) || date>x.to)return null;
  if(x.windows)return x.windows[date] || null;
  if(x.dates)return x.dates.includes(date)?[x.start,x.end]:null;
  if(holidayException(day) || !x.days?.includes(dow))return null;
  return [x.noonDays?.includes(dow)?720:x.start,x.lateDays?.includes(dow)?1500:x.end];
}
function holidayState(x,day=houstonNow(),now=houstonNow()){
  const venue=holidayVenue(x), today=localYmd(day)===localYmd(now);
  const minute=now.getHours()*60+now.getMinutes();
  const slot=holidaySlot(x,day), [start,end]=slot||[];
  const timed=Number.isFinite(start)&&Number.isFinite(end);
  const result=(label,on=false,live=false,when=x.windows&&timed?fmt(start)+'–'+fmt(end):x.when)=>({label,on,live,r:venue,when});
  if(today && minute<720){
    const prev=new Date(day);prev.setDate(day.getDate()-1);
    const last=holidaySlot(x,prev);
    if(last && minute+1440<last[1])return result('In progress until '+fmt(last[1]),true,true,'Started yesterday · '+fmt(last[0])+'–'+fmt(last[1]));
  }
  if(!slot)return result(x.verify||(!x.days&&!x.windows&&!x.dates)?'Check dates':'Not scheduled');
  if(venue && !x.windows && !x.dates && closedAllDay(venue,day))return result('Venue closed');
  if(!today)return result('Scheduled',true);
  if(timed && minute>=end)return result('Ended today');
  if(timed && minute<start)return result('Today at '+fmt(start),true);
  if(timed)return result('In progress until '+fmt(end),true,true);
  if(venue && !x.windows && isOpen(venue,now)===false){
    const o=openLabel(venue);
    if(!o.label.startsWith('Closed · opens ') || /tomorrow|Sun|Mon|Tue|Wed|Thu|Fri|Sat/.test(o.label))return result('Venue closed');
  }
  return result('Today · check times',true);
}
function holidayRows(now=houstonNow()){
  return HOL.spots.map(x=>{
    const state=holidayState(x,now,now);
    if(!state.live && localYmd(now)>(x.to||HOL.reviewUntil||'9999-12-31'))return null;
    if(state.on)return {...x,...state,rank:state.live?0:1};
    if(!x.to || x.verify || (!x.days && !x.dates && !x.windows))return {...x,...state,rank:99};
    for(let i=1;i<=7;i++){
      const d=new Date(now); d.setDate(now.getDate()+i);
      const next=holidayState(x,d,now); if(next.on)return {...x,...state,when:next.when,rank:1+i,label:'Next · '+d.toLocaleDateString('en-US',{weekday:'short',month:'short',day:'numeric'})};
    }
    return null;
  }).filter(Boolean).sort((a,b)=>a.rank-b.rank || a.n.localeCompare(b.n));
}
function holidayDetail(r){
  if(!HOL)return '';
  const x=HOL.spots.find(p=>snorm(p.m||p.n)===snorm(r.name) && holidayVenue(p)===r);
  if(!x)return '';
  const item=holidayRows().find(p=>p.n===x.n);
  if(!item)return '';
  return '<div class="ds-card"><b>'+esc(item.n)+'</b><div>'+esc(item.label)+' · '+esc(item.when)+'</div><a class="linkbtn" target="_blank" rel="noopener" href="'+esc(x.url)+'">Event details</a></div>';
}
async function renderHoliday() {
  await loadHoliday();
  const rows=holidayRows();
  let section='';
  $('#holList').innerHTML = `<div class="grid">${rows.map((x) => { const r = x.r, w = r ? walkMinsTo(r) : null;
    const end=x.label;
    const title=x.on?'Today':x.rank===99?'Dates to confirm':'Upcoming';
    const heading=section===title?'':'<h3 class="sec" style="grid-column:1/-1">'+title+'</h3>';
    section=title;
    return `${heading}<div class="card bar"><div class="chead">${r ? tile(r) : '<span class="ctile" style="--tc:#c0392b">✨</span>'}<div><h3>${esc(x.n)}</h3><div class="meta">${esc(x.addr)}</div></div></div>
    <div class="tags"><span class="tag ${x.live ? 'open' : ''}">${esc(end)}</span>${w != null ? `<span class="tag">🚶 ${w} min</span>` : ''}</div>
    <div class="facts"><span>${esc(x.when)}</span><span class="hot">${esc(x.cost)}</span></div><p class="desc">${esc(x.what)}</p>
    <div class="meta" style="margin-top:6px">Source: <a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.src)}</a>${x.steakUrl?` · <a href="${esc(x.steakUrl)}" target="_blank" rel="noopener">Steak menu</a>`:""}</div>
    ${r ? `<div class="row bar-actions"><button class="btn ghost sm" data-open="${r.id}">Venue hours</button><button class="btn sm" data-walk="${r.id}">${dirLabel(r)}</button></div>` : `<div class="row bar-actions"><a class="btn ghost sm" target="_blank" rel="noopener" href="https://www.google.com/maps/search/${encodeURIComponent((x.m||x.n) + ' ' + x.addr + ' Houston TX')}">Open in Maps</a></div>`}</div>`; }).join('')}</div>`;
  $('#holSub').textContent=rows.length ? rows.filter(x=>x.on).length+' scheduled today · Houston time' : 'No current holiday listings.';
  $('#holMap').hidden=!rows.some(x=>x.on && x.r);
  $('#holCount').textContent = '';
  $('#holNote').textContent = HOL.note || '';
}
document.addEventListener('click', (e) => { const o = e.target.closest('#holList .bar-actions [data-open]'); if (o) openSheet(+o.dataset.open); });
$('#holMap').onclick = async () => {
  await loadHoliday();
  const ids=holidayRows().filter(x=>x.on && x.r).map(x=>x.r);
  onMap(()=>{ mapFocus = new Set(ids.map((r) => r.id)); city?.setHighlight(mapFocus); setTimeout(() => focusSpots(mapFocus), 120); });
  const bar = $('#mapFound'); bar.innerHTML = `<div><b>✨ Holiday events today</b><div class="meta">${ids.length} spots shown as pins · tap one for details</div></div><button class="btn ghost" id="fX">✕ Exit holiday view</button>`;
  bar.classList.add('on'); $('#fX').onclick = () => { bar.classList.remove('on'); mapFocus = null; if (city) city.focusPins = false; city.setHighlight(null); };
};

// ---------- shared helpers for the pages below ----------
const venueRow = (r, name, line, extra = '', emoji = '🍽️') => `<div class="trow">${r ? tile(r) : `<span class="ctile">${emoji}</span>`}<div class="tmain"><b>${esc(name)}</b><span>${line}</span></div><div class="tact">${extra}${r ? `<button class="tbtn" data-vopen="${r.id}">Details</button>` : `<a class="tbtn" target="_blank" rel="noopener" href="https://www.google.com/maps/search/${encodeURIComponent(name + ' Houston TX')}">Map</a>`}</div></div>`;
document.addEventListener('click', (e) => { const o = e.target.closest('[data-vopen]'); if (o) openSheet(+o.dataset.vopen); });
function pinsOnMap(list, title, exit) {
  const ids = new Set(list.filter(Boolean).map((r) => r.id));
  onMap(() => { mapFocus = ids; city?.setHighlight(mapFocus); setTimeout(() => focusSpots(mapFocus), 120); });
  const bar = $('#mapFound'); bar.innerHTML = `<div><b>${esc(title)}</b><div class="meta">${ids.size} spot${ids.size === 1 ? '' : 's'} shown as pins · tap one for details</div></div><button class="btn ghost" id="fX">✕ ${esc(exit)}</button>`;
  bar.classList.add('on'); $('#fX').onclick = () => { bar.classList.remove('on'); mapFocus = null; if (city) { city.focusPins = false; city.setHighlight(null); } };
}
// long lists: draw 40 cards, then the next 40 as you scroll near the end
function pagedList(el, list, draw, empty) {
  el._io?.disconnect(); let n = 40;
  const more = () => (n < list.length ? `<button class="chip morebtn">Show more · ${list.length - n} left</button>` : '');
  const watch = () => { const b = el.querySelector(':scope > .morebtn'); if (!b) return; const next = () => { el._io?.disconnect(); b.remove(); el.insertAdjacentHTML('beforeend', list.slice(n, n + 40).map(draw).join('')); n += 40; el.insertAdjacentHTML('beforeend', more()); watch(); };
    b.onclick = next; if ('IntersectionObserver' in window) { el._io = new IntersectionObserver((x) => { if (x[0].isIntersecting) next(); }, { rootMargin: '600px' }); el._io.observe(b); } };
  el.innerHTML = list.slice(0, n).map(draw).join('') + more() || empty; watch();
}

// ---------- open on the holidays (public/holiday-hours.json) ----------
let xmasDay = null;
const xmasDates = () => { const t = localYmd(houstonNow()); return Object.keys(HOLH.days || {}).filter((d) => d >= t).sort(); };
const xmasSeason = () => { const f = xmasDates()[0]; return !!f && (new Date(f + 'T12:00') - houstonNow()) / 864e5 < 8; };
const xmasCount = (d) => (HOLH.days[d] || []).filter((x) => !x.closed).length;
function renderXmas() {
  const ds = xmasDates(); if (!ds.length) { $('#xmList').innerHTML = '<div class="empty">No holiday hours listed right now.</div>'; $('#xmDays').innerHTML = ''; return; }
  if (!ds.includes(xmasDay)) xmasDay = ds[0];
  $('#xmDays').innerHTML = ds.map((d) => `<button class="chip ${d === xmasDay ? 'on' : ''}" data-xd="${d}">${esc(holiName(d))}</button>`).join('');
  $('#xmArea').value = barea; $('#xmArea').classList.toggle('on', barea !== 'any');
  const rows = HOLH.days[xmasDay].filter((x) => !x.closed).map((x) => ({ ...x, r: steakSpot(x.m || x.n, x.addr) })).filter((x) => barea === 'any' || (x.r && areaOk(x.r, barea))).sort((a, b) => !a.h - !b.h || a.n.localeCompare(b.n));
  $('#xmSub').textContent = `${rows.length} confirmed open ${holiName(xmasDay)}. Hours can still change, so call ahead.`;
  $('#xmList').innerHTML = rows.map((x) => venueRow(x.r, x.n, `<strong class="xh">${esc(x.h ? x.h.replace(/-/g, '–') : 'Call for times')}</strong> ${esc(x.what)} · <a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.src)}</a>`)).join('') || '<div class="empty">Nothing confirmed in this area. Try All areas.</div>';
}
$('#xmDays').onclick = (e) => { const b = e.target.closest('[data-xd]'); if (b) { xmasDay = b.dataset.xd; renderXmas(); } };
$('#xmMap').onclick = () => pinsOnMap((HOLH.days[xmasDay] || []).filter((x) => !x.closed).map((x) => steakSpot(x.m || x.n, x.addr)), `Open ${holiName(xmasDay)}`, 'Exit holiday view');

// ---------- pizza, taco, wing and burger nights (public/food-nights.json) ----------
let FOODN = null, fnDay = 'today', fnKind = 'all';
const FKIND = { pizza: ['🍕', 'Pizza'], taco: ['🌮', 'Tacos'], wing: ['🍗', 'Wings'], burger: ['🍔', 'Burgers'] };
async function loadFoodN() { if (FOODN) return FOODN; try { FOODN = await (await fetch('food-nights.json')).json(); } catch { FOODN = { spots: [] }; } return FOODN; }
async function renderDeals() {
  await loadFoodN(); CAL = [];
  const today = steakToday(), d = fnDay === 'today' ? today : fnDay, days = fnDay === 'all' ? ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] : [d];
  $('#fnDays').innerHTML = dayStrip(fnDay, 'fd');
  $('#fnKinds').innerHTML = [['all', '', 'All'], ...Object.entries(FKIND).map(([k, [e, l]]) => [k, e, l])].map(([k, e, l]) => `<button class="chip ${fnKind === k ? 'on' : ''}" data-fk="${k}">${e} ${l}</button>`).join('');
  $('#fnArea').value = barea; $('#fnArea').classList.toggle('on', barea !== 'any');
  let n = 0; const rows = FOODN.spots.filter((x) => fnKind === 'all' || x.kind === fnKind).map((x) => ({ ...x, r: steakSpot(x.m || x.n, x.addr) })).filter((x) => barea === 'any' || (x.r && areaOk(x.r, barea)));
  $('#fnList').innerHTML = days.map((k) => { const L = rows.filter((x) => x.days.includes(k)).sort((a, b) => !!a.verify - !!b.verify); n += L.length; const off = weeklyPaused(nextDate(k));
    return `${days.length > 1 || fnDay !== 'today' ? `<h3 class="sec">${SDAY_L[k]}</h3>` : ''}${off && L.length ? `<p class="meta">It's a holiday, so these may not run. Call first.</p>` : ''}${L.map((x) => venueRow(x.r, x.n, `${x.price ? `<strong class="xh">${esc(x.price)}</strong> ` : ''}${esc(x.deal)}${x.time ? ` · ${esc(x.time)}` : ''}${x.verify ? ' · <em>call to confirm</em>' : ''} · <a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.src)}</a>`, '', FKIND[x.kind][0])).join('') || `<div class="empty">No food nights listed for ${SDAY_L[k]}. Try another day.</div>`}`; }).join('');
  $('#fnSub').textContent = `${n} deal${n === 1 ? '' : 's'}${fnDay === 'all' ? ' across the week' : fnDay === 'today' ? ' today' : ' on ' + SDAY_L[d]}`;
}
$('#fnDays').onclick = (e) => { const b = e.target.closest('[data-fd]'); if (b) { fnDay = b.dataset.fd; renderDeals(); } };
$('#fnKinds').onclick = (e) => { const b = e.target.closest('[data-fk]'); if (b) { fnKind = b.dataset.fk; renderDeals(); } };

// ---------- plan my night: dinner, something on, a last drink ----------
let npDay = 'today', npVibe = 'any', npArea = 'any', NP = null;
const NVIBE = [['any', 'Surprise me'], ['live', 'Live music'], ['trivia', 'Trivia'], ['karaoke', 'Karaoke'], ['comedy', 'Comedy']];
const kmApart = (a, b) => (a?.lat && b?.lat ? Math.hypot((a.lat - b.lat) * 110.85, (a.lng - b.lng) * 96.68) : 99);
const atMin = (base, m) => { const x = new Date(base); x.setHours(0, m, 0, 0); return x; };
const wpick = (L) => { let t = L.reduce((s, x) => s + x[1], 0) * Math.random(); for (const [r, w] of L) if ((t -= w) <= 0) return r; return L[L.length - 1]?.[0] || null; };
const starW = (r) => { const g = rateFor(r); return g ? Math.max(0.2, (g.r - 3.6) * 2) * Math.min(2, Math.log10(g.n + 1)) : 0.3; };
function npEvents(d) {
  const day = nextDate(d), now = houstonNow(), nowM = localYmd(day) === localYmd(now) ? now.getHours() * 60 + now.getMinutes() : 0, out = [];
  const add = (x, kind, label) => { if (!x.days.includes(d) || !weeklyOK(x, day)) return; const r = steakSpot(x.m || x.n, x.addr); if (!r?.lat || !allowed(r)) return; const t = eventTime(x.time); if (t && t.start < 1020) return; if (t && nowM > t.start + 60) return; out.push({ r, kind, label, what: x.what, start: t?.start ?? null, end: t?.end ?? null }); };
  LIVE.spots.forEach((x) => add(x, 'live', 'Live music')); WEEK.spots.forEach((x) => add(x, x.kind, KIND[x.kind][1]));
  return out.filter((x) => (npVibe === 'any' || x.kind === npVibe) && areaOk(x.r, npArea));
}
function npBuild(keep = {}) {
  const d = npDay === 'today' ? steakToday() : npDay, day = nextDate(d), now = houstonNow(), nowM = localYmd(day) === localYmd(now) ? now.getHours() * 60 + now.getMinutes() : 0;
  const old = NP || {}, evs = npEvents(d), pool = evs.filter((x) => x.r.id !== old.ev?.r.id);
  const ev = keep.ev ? old.ev : wpick((pool.length ? pool : evs).map((x) => [x, starW(x.r)]));
  const evStart = ev ? ev.start ?? 1200 : null;
  let dinM = Math.min(1170, Math.max(1050, (evStart ?? 1230) - 105)); if (nowM) dinM = Math.max(dinM, Math.ceil((nowM + 20) / 15) * 15);
  const anchor = ev?.r || (keep.din && old.din) || null;
  const near = (r, km) => (anchor ? kmApart(anchor, r) <= km : areaOk(r, npArea));
  const find = (ok, not) => { for (const km of [1.6, 3, 6]) { const L = DATA.filter((r) => r.lat && !r.beyond && allowed(r) && !not.includes(r.id) && near(r, km) && ok(r)); if (L.length >= 3 || km === 6) return L.length ? wpick(L.map((r) => [r, starW(r)])) : null; } };
  const din = keep.din ? old.din : find((r) => r.kind === 'rest' && dietOk(r) && (rateFor(r)?.r || 0) >= 4.2 && !isCoffee(r) && (r.price || 2) >= 2 && !/fast_food|salad|sandwich|deli|donut|dessert|ice_cream|breakfast|brunch|bakery|juice|food_court|buffet|hotel|event|bowling|golf/.test(rateRaw(r)?.t || '') && isOpen(r, atMin(day, dinM)) === true && isOpen(r, atMin(day, dinM + 45)) === true, [ev?.r.id, old.din?.id]);
  const lateM = Math.max(ev ? (ev.end && ev.end < 1500 ? ev.end : evStart + 120) : dinM + 105, dinM + 105);
  const bar = keep.bar ? old.bar : find((r) => r.night && r.kind !== 'rest' && (rateFor(r)?.r || 0) >= 4 && isOpen(r, atMin(day, lateM)) === true && isOpen(r, atMin(day, lateM + 30)) === true, [ev?.r.id, din?.id, old.bar?.id]);
  NP = { d, day, ev, din, bar, dinM, evStart, lateM };
}
const npStops = () => [NP.din && ['din', fmt(NP.dinM), 'Dinner', NP.din, NP.din.type], NP.ev && ['ev', NP.ev.start != null ? fmt(NP.ev.start) : 'Evening', NP.ev.label, NP.ev.r, NP.ev.what + (NP.ev.start == null ? ' (start time not posted, so check first)' : '')], NP.bar && ['bar', fmt(NP.lateM), 'Last drink', NP.bar, NP.bar.type]].filter(Boolean).sort((a, b) => ({ din: NP.dinM, ev: NP.evStart, bar: NP.lateM }[a[0]] - { din: NP.dinM, ev: NP.evStart, bar: NP.lateM }[b[0]]));
function drawNight() {
  const S = npStops(), hops = S.slice(1).map((s, i) => kmApart(S[i][3], s[3]) / 1.609 * 1.3);
  const holi = weeklyPaused(NP.day);
  $('#npOut').innerHTML = (holi ? `<p class="meta">${esc(holiName(localYmd(NP.day)))}: weekly events are off and many places close early. Only spots with known hours are used.</p>` : '') + (S.length ? `<ol class="npline">${S.map((s, i) => `<li><time>${s[1]}</time><div class="npcard"><small>${s[2]}</small><b>${esc(s[3].name)}</b><span>${esc(s[4] || '')}</span><span class="meta">${esc(shortAddr(s[3]))}${i ? ` · ${hops[i - 1] < 0.15 ? 'next door' : hops[i - 1].toFixed(1) + ' mi from the last stop'}` : ''}</span><div class="row"><button class="tbtn" data-vopen="${s[3].id}">Details</button><button class="tbtn" data-npswap="${s[0]}">Swap</button></div></div></li>`).join('')}</ol>${!NP.ev ? '<p class="meta">Nothing scheduled fits that night, so this is dinner and drinks.</p>' : ''}<div class="row npacts"><button class="btn" id="npNew">Plan another</button><a class="btn ghost" target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&destination=${S[S.length - 1][3].lat},${S[S.length - 1][3].lng}${S.length > 1 ? '&waypoints=' + S.slice(0, -1).map((s) => s[3].lat + ',' + s[3].lng).join('%7C') : ''}">Route</a><button class="btn ghost" id="npShare">Share</button></div>` : '<div class="empty">Couldn’t build a night there. Try All areas or another day.</div>');
}
async function renderNightPlan(fresh) {
  await Promise.all([loadLive(), loadWeekly()]);
  $('#npDays').innerHTML = dayStrip(npDay, 'nd', false);
  $('#npVibes').innerHTML = NVIBE.map(([k, l]) => `<button class="chip ${npVibe === k ? 'on' : ''}" data-nv="${k}">${l}</button>`).join('');
  $('#npArea').value = npArea; if (fresh || !NP) npBuild(); drawNight();
}
$('#npDays').onclick = (e) => { const b = e.target.closest('[data-nd]'); if (b) { npDay = b.dataset.nd; NP = null; renderNightPlan(true); } };
$('#npVibes').onclick = (e) => { const b = e.target.closest('[data-nv]'); if (b) { npVibe = b.dataset.nv; NP = null; renderNightPlan(true); } };
$('#npArea').onchange = (e) => { npArea = e.target.value; NP = null; renderNightPlan(true); };
$('#npOut').onclick = (e) => {
  const s = e.target.closest('[data-npswap]'); if (s) { const k = s.dataset.npswap; npBuild({ din: k !== 'din', ev: k !== 'ev', bar: k !== 'bar' }); drawNight(); return; }
  if (e.target.closest('#npNew')) { buzz(8); npBuild(); drawNight(); }
  if (e.target.closest('#npShare')) shareText('Our night', `${SDAY_L[NP.d]}\n` + npStops().map((x) => `${x[1]} ${x[2]}: ${x[3].name}, ${shortAddr(x[3])}`).join('\n'), appUrl());
};

// ---------- new spots (public/new-spots.json) + places marked as coming soon ----------
let NEWS = null;
async function renderNew() {
  if (!NEWS) { try { NEWS = await (await fetch('new-spots.json')).json(); } catch { NEWS = { spots: [] }; } }
  const t = houstonNow(), ym = localYmd(t).slice(0, 7), M = (s) => new Date(s.slice(0, 7) + '-15T12:00').toLocaleString('en-US', { month: 'long' });
  const cut = new Date(t); cut.setMonth(cut.getMonth() - 5); const L = NEWS.spots.filter((x) => x.opened.slice(0, 7) > localYmd(cut).slice(0, 7)).sort((a, b) => b.opened.localeCompare(a.opened));
  const when = (x) => (x.opened.length > 7 ? 'Opened ' + new Date(x.opened + 'T12:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : 'Listed ' + M(x.opened));
  const by = [...new Set(L.map((x) => x.opened.slice(0, 7)))];
  const soon = DATA.filter((r) => r.soon && !r.beyond);
  $('#nwList').innerHTML = by.map((k) => `<h3 class="sec">${k === ym ? 'This month' : M(k)}</h3>` + L.filter((x) => x.opened.startsWith(k)).map((x) => venueRow(steakSpot(x.m || x.n, x.addr), x.n, `${esc(x.what)} · ${when(x)} · <a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.src)}</a>`)).join('')).join('') + (soon.length ? '<h3 class="sec">Coming soon</h3>' + soon.map((r) => venueRow(r, r.name, esc(`${r.soon} · ${shortAddr(r)}`))).join('') : '');
  $('#nwSub').textContent = `${L.filter((x) => x.opened.startsWith(ym)).length} this month, ${L.length} since ${M(L[L.length - 1]?.opened || ym)}`;
}
$('#nwMap').onclick = () => pinsOnMap(NEWS.spots.map((x) => steakSpot(x.m || x.n, x.addr)), 'New spots', 'Exit new spots');

// ---------- been there: visits, your stars and notes (kept on this device, plus your sync link if it's on) ----------
let MINE = store.get('mine', {});   // placeKey -> { s: 1..5, n: note, t: when }
const saveMine = () => { store.set('mine', MINE); syncSoon(); };
function beenList() {
  const m = new Map(), of = (n, a) => (a && branches.get(JSON.stringify([n, a]))) || DATA.find((r) => r.name === n);
  const put = (r) => { if (!r) return null; const k = placeKey(r); if (!m.has(k)) m.set(k, { r, n: 0, last: 0, $: 0 }); return m.get(k); };
  for (const x of LOG) { const o = put(of(x.n, x.address)); if (o) { o.n++; o.last = Math.max(o.last, x.t); o.$ += x.$ || 0; } }
  for (const [k, c] of Object.entries(visits)) { let r = branches.get(k) || DATA.find((q) => q.name === k); const o = put(r); if (o) o.n = Math.max(o.n, c); }
  for (const [k, v] of Object.entries(MINE)) { const o = put(branches.get(k)); if (o) { o.s = v.s; o.note = v.n; o.last = Math.max(o.last, v.t || 0); } }
  return [...m.values()];
}
const starBar = (r) => { const s = MINE[placeKey(r)]?.s || 0; return `<span class="mystars" role="group" aria-label="Your rating">${[1, 2, 3, 4, 5].map((i) => `<button data-star="${i}" data-sid="${r.id}" class="${i <= s ? 'on' : ''}" aria-label="${i} star${i > 1 ? 's' : ''}" aria-pressed="${i === s}">★</button>`).join('')}</span>`; };
const mineBox = (r) => `<div class="ds-card"><div class="ds-cap">Your rating</div>${starBar(r)}<textarea class="mynote" data-nid="${r.id}" rows="2" aria-label="Your note" placeholder="What to order, who you went with…">${esc(MINE[placeKey(r)]?.n || '')}</textarea><div class="meta">Saved on this device${SYNC ? ' and your synced ones' : ''}. Shows up in Plan → Been there.</div></div>`;
let beenSort = 'last';
function renderBeen() {
  const L = beenList().sort(beenSort === 'top' ? (a, b) => (b.s || 0) - (a.s || 0) || b.n - a.n : beenSort === 'most' ? (a, b) => b.n - a.n : (a, b) => b.last - a.last), sp = L.reduce((s, x) => s + x.$, 0);
  $('#bnSub').textContent = L.length ? `${L.length} place${L.length === 1 ? '' : 's'}, ${L.reduce((s, x) => s + x.n, 0)} logged visits${sp ? `, about $${Math.round(sp)} spent` : ''}` : '';
  $('#bnTools').hidden = !L.length; $('#bnSort').value = beenSort;
  $('#bnList').innerHTML = L.map((x) => `<div class="card bar"><div class="chead">${tile(x.r)}<div><h3>${esc(x.r.name)}</h3><div class="meta">${x.n ? `${x.n} visit${x.n === 1 ? '' : 's'}` : 'Rated'}${x.last ? ' · ' + new Date(x.last).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : ''}${x.$ ? ` · $${Math.round(x.$)}` : ''}</div></div></div>${starBar(x.r)}${x.note ? `<p class="desc">${esc(x.note)}</p>` : ''}<div class="row bar-actions"><button class="btn ghost sm" data-vopen="${x.r.id}">Details</button></div></div>`).join('') || '<div class="empty">Nothing yet. Open a place and tap “I’m going”, or give it stars, and it lands here.</div>';
}
$('#bnSort').onchange = (e) => { beenSort = e.target.value; renderBeen(); };
$('#bnMap').onclick = () => pinsOnMap(beenList().map((x) => x.r), 'Been there', 'Exit been there');
document.addEventListener('click', (e) => { const b = e.target.closest('[data-star]'); if (!b) return; e.stopPropagation(); const r = DATA[+b.dataset.sid], k = placeKey(r), v = +b.dataset.star, o = MINE[k] || {}; o.s = o.s === v ? 0 : v; o.t = Date.now(); if (!o.s && !o.n) delete MINE[k]; else MINE[k] = o; saveMine(); buzz(6);
  document.querySelectorAll(`[data-sid="${r.id}"]`).forEach((x) => x.classList.toggle('on', +x.dataset.star <= (o.s || 0))); });
document.addEventListener('change', (e) => { if (!e.target.matches?.('.mynote')) return; const k = placeKey(DATA[+e.target.dataset.nid]), o = MINE[k] || {}; o.n = e.target.value.trim().slice(0, 400); o.t = Date.now(); if (!o.s && !o.n) delete MINE[k]; else MINE[k] = o; saveMine(); toast('Note saved'); });

// ---------- paste a post: reads the text on the device and drafts a listing (no AI service, no cost) ----------
let FINDS = store.get('finds', []), PDRAFT = null;
const saveFinds = () => { store.set('finds', FINDS); syncSoon(); };
const PKIND = { steak: ['🥩', 'Steak night'], pizza: ['🍕', 'Pizza night'], taco: ['🌮', 'Tacos'], wing: ['🍗', 'Wings'], burger: ['🍔', 'Burgers'], live: ['🎵', 'Live music'], trivia: ['🧠', 'Trivia'], karaoke: ['🎤', 'Karaoke'], comedy: ['😂', 'Comedy'], hh: ['🍹', 'Happy hour'], brunch: ['🍳', 'Brunch'], other: ['✨', 'Other'] };
const PRE = [['steak', /steak|ribeye|sirloin|filet/i], ['pizza', /pizza/i], ['taco', /taco/i], ['wing', /\bwings?\b/i], ['burger', /burger/i], ['trivia', /trivia|quiz/i], ['karaoke', /karaoke/i], ['comedy', /comedy|stand-?up|open mic/i], ['live', /live (music|jazz|band)|\bjazz\b|\bband\b|\bdj\b/i], ['brunch', /brunch/i], ['hh', /happy hour/i]];
const WD = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], WRE = { Mon: 'mon(?:day)?s?', Tue: 'tue(?:s|sday)?s?', Wed: 'wed(?:nesday)?s?', Thu: 'thu(?:r|rs|rsday)?s?', Fri: 'fri(?:day)?s?', Sat: 'sat(?:urday)?s?', Sun: 'sun(?:day)?s?' };
function readPost(raw) {
  const text = String(raw || '').slice(0, 6000), f = ' ' + fold(text).replace(/\s+/g, ' ') + ' ', sq = snorm(text), days = new Set();
  const addr = (text.match(/\b\d{2,5}\s+(?:[NSEW]\.?\s+)?[A-Z0-9][\w.'’-]*(?:\s+[A-Z0-9][\w.'’-]*){0,3}?\s+(?:St(?:reet)?|Ave(?:nue)?|Blvd|Boulevard|Rd|Road|Dr(?:ive)?|Ln|Lane|Pkwy|Parkway|Fwy|Freeway|Hwy|Way|Loop)\b\.?/) || [''])[0], num = (addr.match(/^\d+/) || [''])[0];
  for (const m of text.matchAll(new RegExp(`\\b(${Object.values(WRE).join('|')})\\s*(?:-|–|—|to|through|thru)\\s*(${Object.values(WRE).join('|')})\\b`, 'gi'))) { const ix = (s) => WD.findIndex((d) => s.toLowerCase().startsWith(d.toLowerCase())); let a = ix(m[1]); const b = ix(m[2]); if (a < 0 || b < 0) continue; for (let i = 0; i < 7; i++) { days.add(WD[a]); if (a === b) break; a = (a + 1) % 7; } }
  for (const d of WD) if (new RegExp(`\\b${WRE[d]}\\b`, 'i').test(text)) days.add(d);
  if (/\b(every ?day|daily|nightly|every night|7 days)\b/i.test(text)) WD.forEach((d) => days.add(d)); if (/\bweekdays?\b/i.test(text)) WD.slice(0, 5).forEach((d) => days.add(d)); if (/\bweekends?\b/i.test(text)) ['Sat', 'Sun'].forEach((d) => days.add(d));
  let best = null, sc = 0; for (const r of DATA) { const n = fold(r.name).trim(), s = snorm(r.name); if (s.length < 4) continue; const hit = f.includes(' ' + n + ' ') ? n.length + 4 : s.length >= 7 && sq.includes(s) ? s.length : 0; if (!hit) continue; const v = hit + (num && (r.address || '').startsWith(num + ' ') ? 30 : 0); if (v > sc) { sc = v; best = r; } }
  if (!best && num) best = DATA.find((r) => (r.address || '').startsWith(num + ' ') && fold(addr).split(' ')[1] && fold(r.address).includes(fold(addr).split(' ').filter(Boolean)[1])) || null;
  const lines = text.split(/\n|(?<=[.!?])\s+/).map((s) => s.trim()).filter(Boolean), time = (text.match(/\b\d{1,2}(?::\d{2})?\s*(?:[ap]\.?m\.?)?\s*(?:-|–|—|to|until|till?)\s*\d{1,2}(?::\d{2})?\s*[ap]\.?m\.?|\b\d{1,2}(?::\d{2})?\s*[ap]\.?m\b\.?/i) || [''])[0].replace(/\./g, '').replace(/\s+(am|pm)/gi, '$1');
  const price = (text.match(/\$\d+(?:\.\d{2})?|\b\d{1,2}% off|half[- ](?:off|price)/i) || [''])[0], deal = lines.filter((l) => /\$\d|% off|half[- ](off|price)|free\b/i.test(l) || (PRE.some(([, re]) => re.test(l)) && l.length < 140)).slice(0, 3).join(' · ').slice(0, 220);
  return { n: best ? best.name : (lines[0] || '').replace(addr, '').replace(/^\s*(new|now open|opening|just opened)\s*[:!-]\s*/i, '').replace(/[^\p{L}\p{N} &'’.-]/gu, '').replace(/\bHouston\b\.?\s*$/i, '').trim().slice(0, 60), addr: best ? best.address : addr, k: best ? placeKey(best) : null, kind: (PRE.find(([, re]) => re.test(text)) || ['other'])[0], days: WD.filter((d) => days.has(d)), time, price, what: deal || (lines[1] || lines[0] || '').slice(0, 220) };
}
function drawDraft() {
  const x = PDRAFT; if (!x) { $('#ppOut').innerHTML = ''; return; } const r = x.k && branches.get(x.k);
  $('#ppOut').innerHTML = `<div class="card ppform"><h3>${r ? 'Matched to ' + esc(r.name) : 'Not in the app yet'}</h3><p class="meta">${r ? esc(shortAddr(r)) : 'You can still save it. Check the name and address.'}</p>
  <label>Name<input id="ppN" value="${esc(x.n)}"></label><label>Address<input id="ppA" value="${esc(x.addr)}"></label>
  <label>What it is<select id="ppK">${Object.entries(PKIND).map(([k, [, l]]) => `<option value="${k}"${k === x.kind ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
  <div class="pplab">Days</div><div class="chips" id="ppD">${WD.map((d) => `<button class="chip ${x.days.includes(d) ? 'on' : ''}" data-pd="${d}" aria-pressed="${x.days.includes(d)}">${d}</button>`).join('')}</div>
  <div class="pptwo"><label>Time<input id="ppT" value="${esc(x.time)}" placeholder="6pm–9pm"></label><label>Price<input id="ppP" value="${esc(x.price)}" placeholder="$25"></label></div>
  <label>Details<textarea id="ppW" rows="3">${esc(x.what)}</textarea></label><div class="row"><button class="btn" id="ppSave">Save</button><button class="btn ghost" id="ppX">Cancel</button></div></div>`;
}
const readDraft = () => Object.assign(PDRAFT, { n: $('#ppN').value.trim(), addr: $('#ppA').value.trim(), kind: $('#ppK').value, time: $('#ppT').value.trim(), price: $('#ppP').value.trim(), what: $('#ppW').value.trim() });
const findRef = (x) => (x.k && branches.get(x.k)) || null;
const findLine = (x) => `Add to Inner Loop Eats: ${x.n}${x.addr ? ', ' + x.addr : ''}. ${PKIND[x.kind][1]}${x.days.length ? ', ' + x.days.join('/') : ''}${x.time ? ', ' + x.time : ''}${x.price ? ', ' + x.price : ''}. ${x.what}`;
function renderPaste() {
  drawDraft();
  $('#ppMine').innerHTML = FINDS.length ? `<h3 class="sec">Your finds</h3>${FINDS.map((x, i) => venueRow(findRef(x), x.n, `${esc([PKIND[x.kind][1], x.days.join(' · '), x.time, x.price].filter(Boolean).join(' · '))}${x.what ? '<br>' + esc(x.what) : ''}`, `<button class="tbtn" data-fdel="${i}" aria-label="Delete ${esc(x.n)}">Delete</button>`, PKIND[x.kind][0])).join('')}<button class="btn ghost" id="ppCopy" style="margin-top:12px">Copy all for Claude</button><p class="meta">Finds are only on your devices. Copy them into our chat to add them for everyone.</p>` : '';
}
$('#ppGo').onclick = () => { const v = $('#ppIn').value.trim(); if (!v) { toast('Paste the post’s text first'); return; } PDRAFT = readPost(v); drawDraft(); $('#ppOut').scrollIntoView({ behavior: calm() ? 'auto' : 'smooth', block: 'start' }); };
$('#v-paste').addEventListener('click', (e) => {
  const d = e.target.closest('[data-pd]'); if (d) { readDraft(); const k = d.dataset.pd; PDRAFT.days = WD.filter((x) => (x === k ? !PDRAFT.days.includes(k) : PDRAFT.days.includes(x))); d.classList.toggle('on'); d.setAttribute('aria-pressed', PDRAFT.days.includes(k)); return; }
  if (e.target.closest('#ppX')) { PDRAFT = null; drawDraft(); }
  if (e.target.closest('#ppSave')) { readDraft(); if (!PDRAFT.n) { toast('Add a name first'); return; } const r = findRef(PDRAFT); if (r && snorm(r.name) !== snorm(PDRAFT.n)) PDRAFT.k = null; if (!PDRAFT.k) { const m = steakSpot(PDRAFT.n, PDRAFT.addr); if (m) PDRAFT.k = placeKey(m); } FINDS.unshift({ ...PDRAFT, t: Date.now() }); saveFinds(); PDRAFT = null; $('#ppIn').value = ''; renderPaste(); toast('Saved to your finds'); }
  const x = e.target.closest('[data-fdel]'); if (x) { FINDS.splice(+x.dataset.fdel, 1); saveFinds(); renderPaste(); }
  if (e.target.closest('#ppCopy')) navigator.clipboard?.writeText(FINDS.map(findLine).join('\n')).then(() => toast('Copied')).catch(() => toast('Couldn’t copy'));
});
document.addEventListener('change', (e) => { if (e.target.id === 'xmArea' || e.target.id === 'fnArea') { barea = e.target.value; store.set('barea', barea); e.target.id === 'xmArea' ? renderXmas() : renderDeals(); } });
const PAGES = { xmas: renderXmas, deals: renderDeals, nightplan: () => renderNightPlan(false), fresh: renderNew, been: renderBeen, paste: renderPaste };
const holiBox = (r) => { const L = r.holi ? xmasDates().filter((d) => r.holi[d]) : []; return L.length ? `<div class="ds-card"><div class="ds-cap">Holiday hours</div>${L.map((d) => { const x = r.holi[d]; return `<div><b>${esc(holiName(d))}:</b> ${x.closed ? 'closed' : esc(x.h ? x.h.replace(/-/g, '–') : 'open, call for times')}${x.what ? ' · ' + esc(x.what) : ''}</div>`; }).join('')}<div class="meta">From <a href="${esc(r.holi[L[0]].url)}" target="_blank" rel="noopener">${esc(r.holi[L[0]].src)}</a>. Call ahead.</div></div>` : ''; };
document.addEventListener('click', (e) => { const b = e.target.closest('[data-pg]'); if (b) show(b.dataset.pg); });

// ---------- you are here + walking navigation ----------
let watchId = null, compass = null;
const DEMO = { lat: 29.75935, lng: -95.36345, acc: 8, heading: null, demo: true };   // Main Street Square
function useDemo(cb) {
  if (watchId != null) { navigator.geolocation.clearWatch(watchId); watchId = null; }
  USER = { ...DEMO }; city?.setUser(USER); $('#zloc').classList.add('on'); $('#findMe').classList.add('on');
  $('#navPanel').classList.remove('on'); toast('Demo: you\'re standing at Main Street Square'); cb ? cb() : city?.locateMe();
}
function locHelp(kind, cb) {
  const p = $('#navPanel'), ios = /iPhone|iPad|Macintosh/.test(navigator.userAgent) && 'ontouchend' in document;
  const how = ios
    ? 'On iPhone/iPad: open <b>Settings → Privacy &amp; Security → Location Services</b>, make sure it\'s on, then tap <b>Safari Websites → While Using the App</b>. Back in Safari, tap <b>aA → Website Settings → Location → Allow</b>, then reload.'
    : 'Click the 🔒 / site-settings icon next to the address bar, set <b>Location → Allow</b>, then reload.';
  p.innerHTML = kind === 'far'
    ? `<div class="nv-main"><div class="nv-ico">📍</div><div><b>You're about ${milesFromDowntown()} mi from downtown</b><div class="meta">The map only covers downtown. Once you're there, tap 📍 Find me again — or try everything now from a demo spot.</div></div></div><div class="nv-row"><button class="btn sm" id="nvDemo">Try it from Main St Square</button><button class="btn sm ghost" id="nvEnd">Close</button></div>`
    : `<div class="nv-main"><div class="nv-ico">🔒</div><div><b>${kind === 'denied' ? 'Location is turned off for this site' : 'Couldn\'t get your location'}</b><div class="meta">${kind === 'denied' ? how : 'Make sure Location Services are on and you have a signal, then try again.'}</div></div></div><div class="nv-row"><button class="btn sm" id="nvRetry">Try again</button><button class="btn sm ghost" id="nvDemo">Use demo spot</button><button class="btn sm ghost" id="nvEnd">Close</button></div>`;
  p.classList.add('on');
  $('#nvEnd').onclick = () => p.classList.remove('on');
  $('#nvDemo').onclick = () => useDemo(cb);
  if ($('#nvRetry')) $('#nvRetry').onclick = () => { p.classList.remove('on'); startLocate(cb); };
}
function startLocate(cb) {
  if (!('geolocation' in navigator) || !window.isSecureContext) { locHelp('error', cb); return false; }
  if (window.DeviceOrientationEvent && typeof DeviceOrientationEvent.requestPermission === 'function') DeviceOrientationEvent.requestPermission().then((s) => s === 'granted' && listenCompass()).catch(() => {}); else listenCompass();
  if (watchId != null) { cb?.(); return true; }
  let first = true;
  watchId = navigator.geolocation.watchPosition((pos) => {
    if (USER?.demo) return;
    USER = { lat: pos.coords.latitude, lng: pos.coords.longitude, acc: pos.coords.accuracy, heading: compass ?? (pos.coords.heading ?? null) };
    if (!DT && !window._dtHinted && +milesFromDowntown() < 1) { window._dtHinted = true; toast('📍 You\'re downtown — tap 🚶 at the top for walking directions'); }
    city?.setUser(USER); $('#zloc').classList.add('on'); $('#findMe').classList.add('on');
    if (first) { first = false; cb?.(); }
    if ($('#v-night').classList.contains('on')) renderNight(); if ($('#v-coffee').classList.contains('on')) renderCoffee();
  }, (err) => { watchId = null; $('#zloc').classList.remove('on'); $('#findMe').classList.remove('on'); locHelp(err.code === 1 ? 'denied' : 'error', cb); }, { enableHighAccuracy: true, maximumAge: 3000, timeout: 20000 });
  return true;
}
function listenCompass() {
  if (listenCompass.on) return; listenCompass.on = true;
  const h = (e) => { const v = e.webkitCompassHeading ?? (e.absolute && e.alpha != null ? 360 - e.alpha : null); if (v != null) { compass = v; if (USER) { USER.heading = v; city?.setUser(USER); } } };
  window.addEventListener('deviceorientationabsolute', h); window.addEventListener('deviceorientation', h);
}
const findMe = () => { if (USER && city?.user) { if (!city.locateMe()) locHelp('far'); } else { toast('Finding you…'); startLocate(() => { if (!city?.locateMe()) locHelp('far'); }); } };
let walkOn = false;
function toggleWalk(force) {
  walkOn = force ?? !walkOn; $('#walkView').classList.toggle('on', walkOn);
  if (!walkOn) { city?.setWalkView(false); return; }
  const go = () => { if (!city.setWalkView(true)) { walkOn = false; $('#walkView').classList.remove('on'); locHelp('far', () => toggleWalk(true)); } else { $('#legend').classList.add('min'); toast('🧭 Following you — the map turns as you walk'); } };
  if (USER && city?.user) go(); else { toast('Finding you…'); startLocate(go); }
}
// ---------- compact controls + show/hide ----------
$('#moreBtn').onclick = () => { const m = $('#hudMore'), open = m.hidden; m.hidden = !open; $('#moreBtn').setAttribute('aria-expanded', open); $('#moreBtn').innerHTML = open ? '✕<span class="lbl"> Close</span>' : '☰<span class="lbl"> More</span>'; };
function applyLight() {   // live: sun and dark follow the clock; otherwise Day = daylight, Night = night
  let live = true; try { live = VIEW.liveLight ?? true; } catch (e) {}   // on by default: sunrise, sunset and night as outside
  if (city) city.themeNight = live ? null : SCENE === 'night';
  const i = document.querySelector('#liveLight'); if (i) i.checked = live;
}
const VIEW = (() => { try { return JSON.parse(localStorage.getItem('mapView') || '{}'); } catch (e) { return {}; } })();
function applyView() {
  if (city) city.hide = { ...VIEW.hide };
  $('#v-map').classList.toggle('no-legend', VIEW.ui?.legend ?? true); $('#v-map').classList.toggle('no-zoom', !!VIEW.ui?.zoom);
  document.querySelectorAll('#hideToggles input').forEach((i) => { i.checked = i.dataset.h ? !VIEW.hide?.[i.dataset.h] : !(i.dataset.ui === 'legend' ? (VIEW.ui?.legend ?? true) : VIEW.ui?.[i.dataset.ui]); });
  try { localStorage.setItem('mapView', JSON.stringify(VIEW)); } catch (e) {}
}
$('#liveLight').onchange = (e) => { VIEW.liveLight = e.target.checked; applyLight(); applyView(); toast(VIEW.liveLight ? '🕒 Light follows the time of day' : SCENE === 'night' ? '🌙 Always night lighting' : '☀️ Always daylight'); };
$('#hideToggles').onchange = (e) => { const i = e.target; if (!i.dataset.h && !i.dataset.ui) return; if (i.dataset.h) (VIEW.hide = VIEW.hide || {})[i.dataset.h] = !i.checked; else (VIEW.ui = VIEW.ui || {})[i.dataset.ui] = !i.checked; applyView(); };
$('#cleanMap').onclick = () => { const clean = !VIEW.clean; VIEW.clean = clean; VIEW.hide = clean ? { pinNames: true, signs: true, labels: true, people: true, traffic: true, trains: true, sky: true } : {}; VIEW.ui = clean ? { legend: true } : {}; $('#cleanMap').textContent = clean ? '↺ Show everything' : '✨ Clean map'; applyView(); toast(clean ? 'Clean map: just buildings and pins' : 'Showing everything'); };
// ---------- first-person street view ----------
let povCtl = null, lastNav = null;
async function openStreetView(r) {
  if (!city) return; if (povCtl) return;
  const { openPOV, standFor } = await import('./pov.js');
  let start = null, follow = false;
  const sp = r ? city.spotForPlace(r.id) : null;
  if (sp) start = standFor(city, sp);
  else if (city.user?.inside) { const u = city.user, h = u.heading; start = { x: u.x, y: u.y, yaw: h != null ? (() => { const a = (h * Math.PI) / 180, N = city.northW, E = city.eastW; return Math.atan2(-(N[0] * Math.cos(a) + E[0] * Math.sin(a)), -(N[1] * Math.cos(a) + E[1] * Math.sin(a))); })() : 0 }; follow = true; }
  else {   // stand at the street corner nearest the middle of the screen, looking up the avenue
    const c = city.screenCenter(), A = city.avenues, C = city.cross;
    const a = A.reduce((b, q) => (Math.abs(q.x - c.x) < Math.abs(b.x - c.x) ? q : b)), cr = C.reduce((b, q) => (Math.abs(q.y - c.y) < Math.abs(b.y - c.y) ? q : b));
    start = { x: a.x + city.streetW + 0.32, y: cr.y + city.streetW * 1.8, yaw: 0 };
  }
  toast('Loading street view…'); document.body.classList.add('in-pov');
  try {
    povCtl = await openPOV(city, { start, follow, under: !!r?.tunnel, placeId: r?.tunnel ? r.id : null,
      mapsKey: async () => null,
      mapsKeyHelp: 'Paid satellite tiles are off. You can explore the illustrated 3D map.',
      onPick: (s) => { const places = s.places.filter((p) => city.sceneOk(p)); places.length === 1 ? openSheet(places[0].id) : listSheet(places, s.label); },
      navText: () => (lastNav && !lastNav.arrived ? `${lastNav.next ? lastNav.next.icon + ' In ' + lastNav.toNext + ' m, ' + lastNav.next.text.charAt(0).toLowerCase() + lastNav.next.text.slice(1) : lastNav.cur.icon + ' ' + lastNav.cur.text} · ${lastNav.minutes} min` : lastNav?.arrived ? `🏁 You've arrived at ${lastNav.target.label}` : ''),
      onMove: (m) => { if (city.user?.virtual) { city.user.x = m.x; city.user.y = m.y; if (city.nav) city.updateNav(); } },
      onClose: (p) => { if (city.user?.virtual) { city.stopNav(); city.user = null; if (USER) city.setUser(USER); } povCtl = null; document.body.classList.remove('in-pov'); city.zoomTo(p.x, p.y, Math.max(city.v.s, 1.1)); } });
  } catch (e) { console.warn(e); toast('Street view needs WebGL, which this browser has turned off'); povCtl = null; document.body.classList.remove('in-pov'); }
}
$('#povBtn')?.addEventListener('click', () => openStreetView(null)); window._pov = openStreetView; window._povc = () => povCtl;
$('#walkView').onclick = () => toggleWalk();
const milesFromDowntown = () => { if (!USER) return '?'; const dy = (USER.lat - 29.7575) * 110850, dx = (USER.lng + 95.364) * 96680; return (Math.hypot(dx, dy) / 1609).toFixed(1); };
function walkTo(r) {
  if (!walkMode(r)) { window.open('https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=' + encodeURIComponent(destination(r)), '_blank', 'noopener'); return; }   // Houston is a driving town: directions open in your maps app, unless downtown mode is on
  if(!city){ closeSheet(); onMap(()=>walkTo(r)); return; } show('map'); closeSheet(); if (city && !city.sceneOk(r)) setScene(r.night && !r.day ? 'night' : 'day', true);
  const go = () => {
    if (!city) return;
    const sp = city.spotForPlace(r.id);
    if (!sp) { if (r.lat) { toast(`${r.name} is just past the edge of this map — opening directions in Maps`); window.open(navLinks(r)[/iP(hone|ad)|Mac/.test(navigator.userAgent) ? 'apple' : 'google'], '_blank'); } else toast('No map location for ' + r.name); return; }
    if (!city.user?.inside) { if (USER?.demo) return; showNavFar(r); return; }
    city.setPick(r.id); city.startNav({ x: sp.x, y: sp.y, label: r.name, tunnel: !!r.tunnel, id: r.id, lat: r.lat, lng: r.lng });
  };
  if (USER && city?.user) go(); else { toast('Finding you…'); startLocate(go); }
}
function showNavFar(r) {
  const L = navLinks(r), p = $('#navPanel');
  p.innerHTML = `<div class="nv-main"><div class="nv-ico">📍</div><div><b>You're ${milesFromDowntown()} mi from downtown</b><div class="meta">Use your maps app to get to ${esc(r.name)} — once you're downtown, tap 🧭 again for walking directions here.</div></div></div><div class="nv-row"><a class="btn sm" href="${L.apple}" target="_blank" rel="noopener"> Apple Maps</a><a class="btn sm ghost" href="${L.google}" target="_blank" rel="noopener">Google Maps</a><button class="btn sm ghost" id="nvDemo">Demo from Main St Sq</button><button class="btn sm ghost" id="nvEnd">Close</button></div>`;
  p.classList.add('on'); $('#nvEnd').onclick = () => p.classList.remove('on'); $('#nvDemo').onclick = () => useDemo(() => walkTo(r));
}
function renderNav(st) {
  const p = $('#navPanel');
  document.body.classList.toggle('navving', !!st);
  if (!st) { p.classList.remove('on'); return; }
  if (!p.classList.contains('on')) { $('#mapFound')?.classList.remove('on'); if (simN) hideSim(); }
  const r = DATA[st.target.id], L = r ? navLinks(r) : null, eta = new Date(Date.now() + st.minutes * 60000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (st.arrived) {
    p.innerHTML = `<div class="nv-main"><div class="nv-ico">🏁</div><div><b>You've arrived at ${esc(st.target.label)}</b>${st.target.tunnel ? '<div class="meta">Take the escalator or stairs down to the tunnel level.</div>' : '<div class="meta">Enjoy!</div>'}</div></div><div class="nv-row"><button class="btn sm" id="nvEnd">Done</button></div>`;
    p.classList.add('on'); $('#nvEnd').onclick = () => city.stopNav(); return;
  }
  const dist = (m) => (m >= 1000 ? (m / 1609).toFixed(1) + ' mi' : m + ' m');
  p.innerHTML = `<div class="nv-main"><div class="nv-ico">${st.next ? st.next.icon : st.cur.icon}</div><div><b>${st.next ? `In ${dist(st.toNext)}, ${esc(st.next.text.charAt(0).toLowerCase() + st.next.text.slice(1))}` : esc(st.cur.text)}</b><div class="meta">${st.next ? 'Now: ' + esc(st.cur.text) + ' · ' : ''}${st.minutes} min · ${dist(st.remaining)} · arrive ${eta}${st.rerouted ? ' · rerouted' : ''}</div></div></div>
  <div class="nv-row"><button class="btn sm ghost" id="nvSteps">Steps</button>${L ? `<a class="btn sm ghost" href="${L.apple}" target="_blank" rel="noopener"> Maps</a>` : ''}<button class="btn sm ghost" id="nvFollow">${city.follow ? '📍 Following' : '📍 Recenter'}</button><button class="btn sm" id="nvEnd">End</button></div>
  <ol class="nv-steps" id="nvList" hidden>${st.steps.map((s) => `<li>${s.icon} ${esc(s.text)}${s.len ? ` <span class="meta">· ${dist(s.len)}</span>` : ''}</li>`).join('')}</ol>`;
  p.classList.add('on');
  $('#nvEnd').onclick = () => city.stopNav();
  $('#nvSteps').onclick = () => { const l = $('#nvList'); l.hidden = !l.hidden; navStepsOpen = !l.hidden; };
  $('#nvFollow').onclick = () => { city.locateMe(); renderNav(st); };
  if (navStepsOpen) $('#nvList').hidden = false;
}
let navStepsOpen = false;
$('#zloc').onclick = findMe;

document.addEventListener('click', (e) => { const b = e.target.closest('.subtabs [data-v]'); if (b) show(b.dataset.v); });
// ---------- tabs ----------
document.querySelectorAll('.tabs button').forEach((b) => (b.onclick = () => show(b.dataset.v)));
function onMap(fn){ show('map'); if(city) fn(); else openMap().then(()=>{if(city && $('#v-map').classList.contains('on')) fn();}); }
function show(v) {
  if (v === 'ask') v = 'pick';
  const grp = ['browse', 'coffee', 'night', 'steak', 'ayce', 'live'].includes(v) ? 'explore' : null;
  document.querySelectorAll('.tabs button').forEach((x) => x.classList.toggle('on', x.dataset.v === v || (grp && x.dataset.group === grp)));
  document.querySelectorAll('.subtabs button').forEach((x) => x.classList.toggle('on', x.dataset.v === v));
  document.querySelectorAll('.view').forEach((x) => x.classList.toggle('on', x.id === 'v-' + v));
  $('#top').style.display = v === 'map' ? 'none' : ''; document.body.dataset.view = v;
  if (v === 'home') renderHome();
  if (v === 'browse') renderBrowse(); if (v === 'week') renderWeek(); if (v === 'night') renderNight(); if (v === 'coffee') renderCoffee(); if (v === 'steak') renderSteak(); if (v === 'ayce') renderAyce(); if (v === 'live') renderLive(); if (v === 'holiday') renderHoliday(); if (v === 'tonight') renderTonight(); if (v === 'collect') renderCollect(); if (PAGES[v]) PAGES[v](); if (v === 'week') renderLists();
  if (v === 'map' && !city) { try { history.replaceState(null, '', '#map'); } catch (e) {} openMap().then(() => { if (city && $('#v-map').classList.contains('on')) show('map'); }); return; }
  if (v === 'map') { const returning=city?.paused; if(returning){ city.paused=false; pollMetro(); } city.resize(); if (city._bgBuilt) { city._bgBuilt = false; city.anim = null; city.fit(); } }
  if (city) city.paused = v !== 'map' || !$('#areaView').hidden;
  if (v !== 'map') window.scrollTo(0, 0);
  try { history.replaceState(null, '', '#' + v); } catch (e) {}
}

// Local recommendations use the same catalog as Browse. No remote prompt.
let cravingTimer;
function updateCraving(){
  clearTimeout(cravingTimer);
  clearInterval(_voteT); $('#pickOut').replaceChildren(); $('#groupOut').replaceChildren();
  renderPick();
}
$('#craving').oninput=()=>{clearTimeout(cravingTimer); cravingTimer=setTimeout(updateCraving,220);};
$('#craving').onkeydown=e=>{if(e.key==='Enter'){ e.preventDefault(); updateCraving(); e.target.blur(); $('#matchBox').open=true; $('#matchBox').scrollIntoView({block:'center'}); }};
$('#breakTime').onchange=updateCraving;
function localPicks(input, minutes, nowOnly) {
  const q=input.toLowerCase().replace(/\b(?:no|without) pork\b/g,' '), budget=q.match(/(?:under|below|max|\$)\s*\$?(\d+)/);
  const cap=budget ? (+budget[1]<=15?1:+budget[1]<=30?2:+budget[1]<=60?3:4) : /cheap|budget/.test(q)?1:4;
  const meal=['Breakfast','Brunch','Lunch','Dinner'].find(m=>q.split(/[^a-z]+/).includes(m.toLowerCase()));
  const hh=/happy hour/.test(q), tunnel=/tunnel/.test(q), patio=/patio|outdoor/.test(q);
  const terms=q.replace(/(?:under|below|max|\$)\s*\$?\d+/g,' ').replace(/happy hour|open now|gluten[- ]free/g,' ').split(/[^a-z0-9]+/).filter(t=>t.length>2 && !/^(want|looking|need|the|try|nearby|for|and|with|some|near|under|below|max|quick|cheap|budget|breakfast|brunch|lunch|dinner|tunnels?|patio|outdoors?|vegan|vegetarian|halal|please|something|minutes?|around|houston|today|right|now|that|from|would|like|eat|find|show|food)$/.test(t));
  const diet=DIETS.filter(d=>q.includes(d.l.split(' ').pop().toLowerCase()) || (d.k==='gf' && /gluten.free/.test(q)));
  const rows=[], now=houstonNow();
  for(const r of DATA){
    if(/\b(?:no|without) pork\b/i.test(input) && /\b(pork|ham|bacon|prosciutto|pepperoni|pancetta|lard|carnitas|chorizo)\b/i.test(dietText(r)))continue;
    if(r.soon || !dietOk(r) || r.price>cap || (meal && !mealFit(r,meal)) || (tunnel&&!r.tunnel) || (patio&&!r.meals.includes('Patio'))) continue;
    const w=walkMinsTo(r), o=hoursAt(r,now);
    if((minutes || nowOnly || /open now/.test(q)) && !o.open) continue;
    if(minutes && (!w || w*2+20>minutes || (o.closesAt!=null && o.closesAt<=now.getHours()*60+now.getMinutes()+w+20))) continue;
    if(hh && !(nowOnly || minutes ? hhNow(r) : hhFor(r))) continue;
    const txt=[r.name,dietText(r),r.address,areaTag(r),areaOf(r),r.venue,r.tunnel].join(' ').toLowerCase();
    if(!diet.every(d=>d.re.test(dietText(r)))) continue;
    const hits=terms.filter(t=>txt.includes(t) || (t.endsWith('s') && txt.includes(t.slice(0,-1))));
    if(hits.length<terms.length) continue;
    rows.push({r,w,hits,score:hits.length*10+(o.open?4:o.known?0:1)+rateFit(r)+(isSaved(r)?1:0)-(w??30)/40});
  }
  return rows.sort((a,b)=>b.score-a.score);
}








































// the map files are packed (scripts/pack-geo.mjs): each {z:[...]} is a run of whole-number steps between points
const unpackGeo = (j) => { const sc = j && j.pk; if (!sc) return j; const walk = (v) => { if (Array.isArray(v)) { for (let i = 0; i < v.length; i++) v[i] = walk(v[i]); return v; } if (v && typeof v === 'object') { if (v.z && Object.keys(v).length === 1) { const z = v.z, out = new Array(z.length / 2); let a = 0, b = 0; for (let i = 0; i < z.length; i += 2) { a += z[i]; b += z[i + 1]; out[i / 2] = [a / sc, b / sc]; } return out; } for (const k of Object.keys(v)) v[k] = walk(v[k]); } return v; }; walk(j); delete j.pk; return j; };
// the big map files start downloading once the lists are up (or the moment the map is opened), so they don't slow the first screen
function loadGeo() { if (GEO_P) return GEO_P; const get = (f) => fetch(f).then((r) => (r.ok ? r.json() : null)).then(unpackGeo).catch(() => null); GEO_P = Promise.all([get('buildings.json'), get('streets.json')]).then(([bj, sj]) => { BUILDINGS = bj; STREETS = sj; GEO_READY = true; }); return GEO_P; }
// ---------- boot ----------
(async () => {
  try { $('#moods').innerHTML = MOODS.map((m) => `<button data-m="${m.k}" class="${st.moods.has(m.k) ? 'on' : ''}"><b>${m.e}</b>${m.l}</button>`).join(''); } catch (_) {}
  try {
    // the big map files (~900 KB) load alongside, but the lists don't wait for them
    const odP = fetch('outdoor.json').then((r) => r.json()).catch(() => null);
    const [pj, hj, oj, ms] = await Promise.all([fetch('places.json').then((r) => r.json()), fetch('happyhour.json').then((r) => r.json()).catch(() => ({ spots: {} })), fetch('overrides.json').then((r) => r.json()).catch(() => ({ spots: {} })), fetch('metro-static.json').then((r) => (r.ok ? r.json() : null)).catch(() => null)]);
    metroStatic = ms;
    [HOLH, NOTES] = await Promise.all([fetch('holiday-hours.json').then((r) => r.json()).catch(() => ({ days: {} })), fetch('notes.json').then((r) => r.json()).then((j) => j.notes || {}).catch(() => ({}))]);
    META = { refreshed: pj.refreshed }; HH = hj;
    fetch('hours-check.json').then((r) => r.json()).then((j) => { HCHK = j.flags || {}; for(const n of Object.keys(HCHK)){const r=DATA.find(x=>x.name===n); if(!r || r.multiple || savedHours(r))delete HCHK[n];} if($('#v-week').classList.contains('on'))renderWeek(); if ($('#v-browse').classList.contains('on')) renderBrowse(); }).catch(() => {});
    // Each deployment serves its local snapshots.
    fetch('ratings.json').then((x) => x.json()).then((j) => {
      RATE = j.spots || {};
      refreshKinds();
      _serves.clear?.(); refreshStats(); if($('#v-week').classList.contains('on'))renderWeek(); renderPick(); if ($('#v-browse').classList.contains('on')) renderBrowse(); if ($('#v-home').classList.contains('on')) renderHome();
    }).catch(() => {});
    fetch('site-hours.json').then((x) => x.json()).then((j) => { SITEH = j.spots || {}; refreshKinds(); _serves.clear?.(); refreshStats(); if($('#v-week').classList.contains('on'))renderWeek(); renderPick(); if ($('#v-home').classList.contains('on')) renderHome(); if ($('#v-browse').classList.contains('on')) renderBrowse(); }).catch(() => {});
    fetch('events.json').then((r) => r.json()).then((j) => { EVENTS = j.events || []; city?.setEvents(EVENTS); renderGameChip(); renderPick(); }).catch(() => {});
    DATA = pj.places.map((p, i) => {
      const o = { ...(p.official || {}) };
      if (o.facebook && /Downtown-Houston|115104521841645|\s/.test(o.facebook)) o.facebook = null;   // directory's own page, not the restaurant's
      const fix = (oj.spots || {})[p.name + '|' + ((p.address || '').match(/^\d+/) || [''])[0]] || (oj.spots || {})[p.name];
      if (fix) { Object.assign(o, fix); if (fix.hours) o.corrected = fix.source; o.aliases = fix.aliases || []; o.extraSource = fix.notInDirectory ? fix.source : null; }
      const cats = (p.official && p.official.cats) || {}, hn = NOTES[p.name + '|' + ((p.address || '').match(/^\d+/) || [''])[0]];
      if (hn && ((p.note || '').length < 30 || GENERIC_NOTE.test(p.note))) p.note = hn;
      return { ...p, ...(o.rename ? { name: o.rename, note: o.note || p.note } : {}), id: i, status: o.status || null, movedTo: o.movedTo || null, bar: !!cats.bar || /\b(bar|pub|lounge|saloon|tavern|brew|nightclub|wine bar)\b/i.test(p.type || ''), hhListed: !!cats.hh, lateListed: !!cats.late, cuisines: p.cuisines || [], meals: p.meals || [], vibes: p.vibes || [], lat: o.lat, lng: o.lng, hours: o.hours, phone: o.phone, website: o.website, instagram: o.instagram, facebook: o.facebook, url: o.url, venue: o.venue && !/^(suite|unit|#|\()/i.test(String(o.venue).trim()) ? String(o.venue).replace(/ Houston$/, '').trim() : null, corrected: o.corrected, aliases: o.aliases || [], extraSource: o.extraSource, popup: o.popup || null, soon: (o.soon && !(o.soonUntil && new Date().toISOString().slice(0, 10) >= o.soonUntil)) ? o.soon : null };
    });
    DATA = DATA.filter((r) => r.status !== 'closed' && r.status !== 'duplicate' && popupOn(r) !== false);
    { // the same place listed twice (same name and street number, from two sources): keep the fuller listing
      const key = (r) => r.name.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]/g, '') + '|' + ((r.address || '').match(/^\d+/) || [''])[0];
      const best = new Map(); for (const r of DATA) { const k = key(r), b = best.get(k); if (!b || (r.note || '').length + (r.hours ? 50 : 0) > (b.note || '').length + (b.hours ? 50 : 0)) best.set(k, r); }
      DATA = DATA.filter((r) => best.get(key(r)) === r);
    }
    // filler descriptions from the map data ("From OpenStreetMap.", "Bar.", "Pizza restaurant.") say nothing: hide them
    for (const r of DATA) if (/^(from openstreetmap\.|[\w &'’-]{1,30} restaurant\.|(bar|pub|lounge|cocktails|coffee|sports bar|wine bar|nightclub|bar & lounge|cafe|café|restaurant|deli|bakery|food truck|brewery)\.)$/i.test((r.note || '').trim())) r.note = '';
    DATA = DATA.map((r, i) => ({ ...r, id: i }));
    loadSteak().then(() => { if ($('#v-night').classList.contains('on')) renderNight(); });
    const counts=new Map();
    for(const r of DATA)counts.set(r.name,(counts.get(r.name)||0)+1);
    for(const r of DATA){r.multiple=counts.get(r.name)>1;r.sourceHours=r.hours;r.sourceCorrection=r.corrected;applyHours(r);}
    { const od = await odP; if (od) { const S = (k) => new Set(od[k] || []); const P = S('patio'), R = S('rooftop'), D = S('dog');
      for (const r of DATA) { r.meals = r.meals || []; const add = (m) => { if (!r.meals.includes(m)) r.meals.push(m); };
        if (R.has(r.name)) { r.rooftop = true; add('Rooftop'); add('Patio'); } if (P.has(r.name)) add('Patio'); if (D.has(r.name)) add('Pet Friendly'); } OUTDOOR_SRC = od.src || {}; } }
    refreshKinds();
    { const seen = new Set(); DATA = DATA.filter((r) => { const k = r.name.toLowerCase() + '|' + (r.address || '').match(/^\d*/)[0]; if (seen.has(k)) return false; seen.add(k); return true; }); DATA.forEach((r, i) => (r.id = i)); for(const r of DATA)branches.set(placeKey(r),r);
      for (const [day, L] of Object.entries(HOLH.days)) for (const x of L) { const r = steakSpot(x.m || x.n, x.addr); if (r) (r.holi ||= {})[day] = x; } FOOD = DATA.filter((r) => r.day); window._DATA = DATA; window._walkTo = (r) => walkTo(r); window._openSheet = (id) => openSheet(id); window._B = () => BUILDINGS; }
  } catch (e) { $('#hdr').textContent = 'Could not load restaurant data.'; document.getElementById('splash')?.classList.add('gone'); return; }
  const openNow = DATA.filter((r) => !r.soon && !r.beyond && isOpen(r)).length;
  $('#hdr').innerHTML = `<span class="st open"><b>${openNow}</b>open now</span><span class="st"><b>${FOOD.filter((r) => !r.beyond).length}</b>places</span><span class="st"><b>${DATA.filter((r) => r.night && !r.beyond).length}</b>bars</span><span class="st"><b>${DATA.filter((r) => r.tunnel).length}</b>in tunnels</span>`;
  try { localStorage.setItem('de_hdr', $('#hdr').innerHTML.replace(/<b>\d+<\/b>/, '<b>·</b>')); } catch (_) {}
  renderPick();
  const refreshClock=()=>{
    if(document.hidden)return;
    if($('#v-holiday').classList.contains('on'))renderHoliday();
    if($('#v-tonight').classList.contains('on'))renderTonight();
    refreshStats();
    if($('#v-home').classList.contains('on'))renderHome();
    if($('#v-browse').classList.contains('on') && open1)renderBrowse();
  };
  setInterval(refreshClock,60000);
  document.addEventListener('visibilitychange',refreshClock);
  const h = location.hash.slice(1); if (['home', 'pick', 'ask', 'week', 'browse', 'map', 'night', 'coffee', 'steak', 'ayce', 'live', 'holiday', 'tonight'].includes(h)) show(h); else show('home');
  document.getElementById('splash')?.classList.add('gone'); setTimeout(() => document.getElementById('splash')?.remove(), 600); 
  if (h.startsWith('vote=')) openVote(h.slice(5));
  if (h.startsWith('sync=')) { SYNC = h.slice(5); store.set('syncKey', SYNC); syncPull(); toast('🔄 This device is now synced'); show('week'); }
  if (h.startsWith('poll=')) { const opts = pollOptions(h.slice(5)); if (opts.length) { show('pick'); $('#pickOut').innerHTML = `<div class="card poll"><h3>🗳️ Where should we eat?</h3><div class="meta">Tap your vote — it opens your messages so you can send it back.</div>${opts.map((x) => `<button class="pollopt" data-vote="${x.id}">${tile(x)}<span><b>${esc(branchLabel(x))}</b><em>${$$(x.price)} · ${esc(x.type)} · ${esc(openLabel(x).label || '')}</em></span></button>`).join('')}</div>`; $('#pickOut').onclick = (e) => { const v = e.target.closest('[data-vote]'); if (v) { const x = DATA[+v.dataset.vote]; shareText('My vote', `I vote ${x.name} 👍`, appUrl() + '#p=' + sharedKey(x)); } }; } }
  if (h === 'surprise') { show('pick'); setTimeout(() => $('#pickBtn').click(), 300); }
  if (h.startsWith('p=')) { const r = locate(decodeLink(h.slice(2))); if(!r)toast('Location unavailable'); else if(r.multiple && !branches.has(decodeLink(h.slice(2))))listSheet(DATA.filter(x=>x.name===r.name),'Choose a location'); else openSheet(r.id); }
  if (h.startsWith('plan=')) { const [slot, ...names] = decodePlan(h.slice(5)); week.slot = slot || week.slot; DAYS.forEach((d, i) => { const r = locate(names[i]); if (r) week.days[d] = { name: r.name, address: r.address, lock: true }; }); save(); show('week'); toast('Plan loaded — 🔒 days are from the link'); }
  loadWeather(); syncPull();

  // inside another app (the toolbox opens this in a frame): no offline copy at all, always the live site
  const framed = (() => { try { return window.top !== window.self; } catch { return true; } })();
  if (framed && 'serviceWorker' in navigator) navigator.serviceWorker.getRegistrations().then((rs) => rs.forEach((r) => r.unregister())).catch(() => {});
  if (!framed && 'serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost') && !/claude|claudeusercontent/.test(location.hostname)) { navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then((g) => g.update()).catch(() => {});
    // if a newer version takes over in the first seconds after opening, switch to it right away instead of on the next open
    const t0 = Date.now(), had = !!navigator.serviceWorker.controller; let done = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (had && !done && Date.now() - t0 < 10000) { done = true; location.reload(); } }); }
  // stale-copy guard: home-screen apps and in-app tabs (like the toolbox) can keep an old copy open for days.
  // On open and whenever the app comes back to the screen, ask the server which version is live; if it's newer, reload once.
  const checkVersion = () => fetch('sw.js?check=' + Date.now(), { cache: 'no-store' }).then((x) => x.text()).then((t) => {
    const live = (t.match(/const V = '([^']+)'/) || [])[1];
    if (!live || live === APP_V) return;
    let tried = ''; try { tried = sessionStorage.getItem('de_reload_for') || ''; } catch {}
    if (tried === live) return;   // already reloaded for this version once; don't loop
    try { sessionStorage.setItem('de_reload_for', live); } catch {}
    location.reload();   // pages and code are network-first in sw.js, so the reload gets the live version
  }).catch(() => {});
  setTimeout(checkVersion, 1500);
  { const bt = $('#buildTag'); if (bt) bt.textContent = 'Inner Loop Eats · version ' + APP_V.replace('de-v', ''); }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkVersion(); });
  window.addEventListener('pageshow', (e) => { if (e.persisted) checkVersion(); });



})();

// keyboard: Esc closes a sheet, or steps the map back; +/- zoom the map
document.addEventListener('keydown', (e) => {
  if (e.target.matches('input, textarea, select')) return;
  if (e.key === 'Escape') { if ($('#sheet').classList.contains('on')) closeSheet(); else if ($('#v-map').classList.contains('on')) city?.back(); }
  if ($('#v-map').classList.contains('on') && city) { if (e.key === '+' || e.key === '=') city.zoom(1.3); if (e.key === '-') city.zoom(1 / 1.3); if (e.key === 'q' || e.key === '[') city.rotateBy(-Math.PI / 12); if (e.key === 'e' || e.key === ']') city.rotateBy(Math.PI / 12); if (e.key === 'n') city.spin(0); }
});

// a home game on now (or later today): a chip on the map that flies to the venue
function renderGameChip() {
  const b = document.getElementById('gameChip'); if (!b) return; const now = new Date();
  const e = EVENTS.find((x) => { const t = Date.parse(x.start); return new Date(t).toDateString() === now.toDateString() && now.getTime() < t + 2.75 * 3600e3; });
  if (!e) { b.hidden = true; return; }
  const live = gameLive(e, now), t = new Date(e.start), opp = e.vs ? e.vs.replace(/^.* /, '') : '';
  b.hidden = false; b.classList.toggle('on', live);
  b.textContent = live ? `🔴 ${e.emoji} ${e.team} vs ${opp} · on now` : `${e.emoji} ${e.team} vs ${opp} · ${t.toLocaleTimeString('en-US', { hour: 'numeric', minute: t.getMinutes() ? '2-digit' : undefined, timeZone: 'America/Chicago' }).toLowerCase().replace(' ', '')}`;
  b.onclick = () => { const a = city?.areas?.find((x) => x.n === e.venue); if (a) city.zoomTo((a.r.x0 + a.r.x1) / 2, (a.r.y0 + a.r.y1) / 2, 0.8); toast(`${e.emoji} ${e.team} vs ${e.vs || ''} at ${e.venue}${live ? ' — game on now, expect crowds' : ''}`); };
}

// ---------- area picker on the map: fly to a neighbourhood and light up its spots ----------
function fitArea(a) {
  if (!city) return; const [s0, w0, n0, e0] = a.b, v = city.v;
  const pts = [[s0, w0], [s0, e0], [n0, w0], [n0, e0]].map(([la, ln]) => v.p(...city.proj(la, ln), 0));
  const xs = pts.map((q) => q[0]), ys = pts.map((q) => q[1]), bw = Math.max(...xs) - Math.min(...xs), bh = Math.max(...ys) - Math.min(...ys);
  const k = Math.min((city.W * 0.92) / bw, (city.H * 0.62) / bh), [cx, cy] = city.proj((s0 + n0) / 2, (w0 + e0) / 2);
  city.zoomTo(cx, cy, Math.max(0.22, Math.min(1.1, v.s * k)));
}
let mapArea = null;
function renderAreaMenu() {
  $('#areaList').innerHTML = [`<button class="pill ${!mapArea ? 'on' : ''}" data-ar="">🗺️ Whole map</button>`, ...MAP_AREAS.map((a) => `<button class="pill ${mapArea === a.k ? 'on' : ''}" data-ar="${a.k}">${a.e} ${esc(a.l)}</button>`)].join('');
  $('#areaBtn').innerHTML = mapArea ? `${AREAS.find((a) => a.k === mapArea).e}<span class="lbl"> ${esc(AREAS.find((a) => a.k === mapArea).l)}</span>` : '📍<span class="lbl"> Area</span>';
  $('#areaBtn').classList.toggle('on', !!mapArea);
}
$('#areaBtn').onclick = () => { const m = $('#areaMenu'), open = m.hidden; m.hidden = !open; if (open) m.scrollTop = 0; $('#hudMore').hidden = true; $('#areaBtn').setAttribute('aria-expanded', open); renderAreaMenu(); };
$('#areaList').onclick = (e) => {
  const b = e.target.closest('[data-ar]'); if (!b || !city) return; mapFocus = null; if (city) city.focusPins = false; $('#mapFound')?.classList.remove('on'); mapArea = b.dataset.ar || null; $('#areaMenu').hidden = true; renderAreaMenu();
  if (!mapArea) { chip = 'all'; renderChips(); city.setHighlight(null); city.zoomTo(...(() => { const B = city.bounds; return [(B.x0 + B.x1) / 2, (B.y0 + B.y1) / 2]; })(), 0.26); return; }
  chip = 'area:' + mapArea; renderChips(); applyChip();
};
renderAreaMenu();

// ---------- the map's list view: every spot in one area, as cards ----------
let alArea = null, alKind = 'all', alOpenOnly = false;
const alKindOk = (r) => alKind === 'all' || (alKind === 'coffee' ? isCoffee(r) : alKind === 'bar' ? (r.bar || r.night) && !isCoffee(r) : r.day !== false && !isCoffee(r) && !(r.bar && !r.day));
function centerArea() { try { const c = city.screenCenter(), ll = city.unproj?.(c.x, c.y); if (ll) return areaBox({ lat: ll[0], lng: ll[1] }, true); } catch (e) {} return null; }
function renderAreaView() {
  const counts = {}; for (const r of DATA) { const a = areaOf(r); if (a) counts[a] = (counts[a] || 0) + 1; }
  if (!alArea) alArea = mapArea || centerArea() || 'downtown';
  $('#alAreas').innerHTML = AREAS.filter((a) => counts[a.k]).map((a) => `<button class="chip ${a.k === alArea ? 'on' : ''}" data-al="${a.k}">${a.e} ${esc(a.l.split(/,| &/)[0])}<small>${counts[a.k]}</small></button>`).join('');
  $('#alKind').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.k === alKind));
  $('#alOpen').classList.toggle('on', alOpenOnly); $('#alOpen').setAttribute('aria-pressed', alOpenOnly);
  const list = DATA.filter((r) => areaOf(r) === alArea && alKindOk(r) && (!alOpenOnly || openLabel(r).open))
    .map((r) => ({ r, o: openLabel(r), hh: hhNow(r) }))
    .sort((a, b) => (b.o.open === true) - (a.o.open === true) || !!b.hh - !!a.hh || a.r.name.localeCompare(b.r.name));
  const A = AREAS.find((a) => a.k === alArea);
  $('#alCount').textContent = `${list.length} ${list.length === 1 ? 'place' : 'places'} in ${A ? A.l : 'this area'}${alOpenOnly ? ' open now' : ''} · open ones first`;
  $('#alBody').innerHTML = list.length ? list.map((x) => card(x.r)).join('') : `<div class="al-empty">Nothing here${alOpenOnly ? ' is open right now' : ' for that filter'}. Try another area or turn off a filter.</div>`;
  const on = $('#alAreas .on'); if (on) on.scrollIntoView({ block: 'nearest', inline: 'center' });
}
function showAreaView(on) {
  $('#areaView').hidden = !on; $('#listBtn').classList.toggle('on', on); $('#listBtn').setAttribute('aria-pressed', on);
  if (city) city.paused = on;   // nothing to draw behind the list: give the phone a rest
  if (on) { alArea = mapArea || centerArea() || alArea || 'downtown'; renderAreaView(); $('#alBody').scrollTop = 0; }
}
$('#listBtn').onclick = () => showAreaView($('#areaView').hidden);
$('#alMap').onclick = () => { showAreaView(false); if (alArea && alArea !== mapArea && city) { mapArea = alArea; renderAreaMenu(); chip = 'area:' + mapArea; renderChips(); applyChip(); } };
$('#alAreas').onclick = (e) => { const b = e.target.closest('[data-al]'); if (!b) return; alArea = b.dataset.al; renderAreaView(); $('#alBody').scrollTop = 0; };
$('#alKind').onclick = (e) => { const b = e.target.closest('[data-k]'); if (!b) return; alKind = b.dataset.k; renderAreaView(); };
$('#alOpen').onclick = () => { alOpenOnly = !alOpenOnly; renderAreaView(); };

// back-to-top button (long Explore lists)
(() => { const b = document.createElement('button'); b.id = 'toTop'; b.setAttribute('aria-label', 'Back to top'); b.textContent = '↑'; document.body.appendChild(b);
  let on = false; const upd = () => { const v = window.scrollY > 900 && !document.body.classList.contains('sheet-open'); if (v !== on) { on = v; b.classList.toggle('on', v); } };
  addEventListener('scroll', upd, { passive: true }); b.onclick = () => scrollTo({ top: 0, behavior: 'smooth' }); })();

// search shortcuts: cuisine quick-picks + your recent searches (shown while the box is empty)
(() => { const box = $('#qChips'); if (!box) return; const QUICK = ['🌮 Tacos', '🍣 Sushi', '🥞 Brunch', '🍕 Pizza', '🍔 Burgers', '🍖 BBQ', '🍜 Noodles', '🥗 Healthy'];
  const paint = () => { const rec = store.get('recentQ', []); box.innerHTML = $('#q').value.trim() ? '' : rec.map((t) => `<button class="chip recent" data-q="${esc(t)}">🕘 ${esc(t)}</button>`).join('') + QUICK.map((t) => `<button class="chip" data-q="${esc(t.split(' ').slice(1).join(' '))}">${esc(t)}</button>`).join(''); };
  const remember = () => { const t = $('#q').value.trim(); if (t.length < 3) return; const rec = [t, ...store.get('recentQ', []).filter((x) => x.toLowerCase() !== t.toLowerCase())].slice(0, 4); store.set('recentQ', rec); };
  box.addEventListener('click', (e) => { const b = e.target.closest('[data-q]'); if (!b) return; $('#q').value = bq = b.dataset.q; remember(); renderBrowse(); paint(); });
  $('#q').addEventListener('input', paint); $('#q').addEventListener('change', () => { remember(); paint(); }); $('#q').addEventListener('keydown', (e) => { if (e.key === 'Enter') { remember(); e.target.blur(); } });
  paint(); })();

// card names: keep them on one line by easing the font size down; only wrap (2 lines) if they still don't fit
(() => { let t = 0; const fit = () => { t = 0; document.querySelectorAll('.card h3').forEach((h) => { if (h._fit === h.textContent) return; h._fit = h.textContent; h.classList.remove('fit2'); h.style.fontSize = ''; if (h.scrollWidth <= h.clientWidth + 1) return;
    const base = parseFloat(getComputedStyle(h).fontSize); let s = base; while (s > 13 && h.scrollWidth > h.clientWidth + 1) { s -= 0.5; h.style.fontSize = s + 'px'; }
    if (h.scrollWidth > h.clientWidth + 1) { h.style.fontSize = ''; h.classList.add('fit2'); } }); };
  new MutationObserver(() => { if (!t) t = setTimeout(fit, 60); }).observe(document.body, { childList: true, subtree: true }); addEventListener('load', fit); setTimeout(fit, 800); })();

$('#bCount').addEventListener('click', (e) => { if (e.target.closest('#bBeyond')) { barea = 'beyond'; store.set('barea', barea); renderBrowse(); } });

decorateIcons(); importListFromHash(); loadHoliday();
['homeRoll','pickBtn'].forEach((id) => { const b = document.getElementById(id); b && b.addEventListener('click', () => { b.classList.remove('spin'); void b.offsetWidth; b.classList.add('spin'); }); });
document.addEventListener('click', (e) => { const b = e.target.closest('section.view > .chip[data-v]'); if (b) show(b.dataset.v); });

// ---------- New Year's scene: one loop draws the string lights, the confetti and the banner.
// Phones can freeze looping animations when the app is hidden or sits inside another page,
// so a timer checks for a stalled loop and starts it again.
function newYearScene(bar, conf, year) {
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches, rnd = (a, b) => a + Math.random() * (b - a), TAU = Math.PI * 2;
  const lights = document.createElement('canvas'); lights.id = 'nyLights'; lights.setAttribute('aria-hidden', 'true'); $('#top').append(lights);
  const sky = document.createElement('canvas'); sky.setAttribute('aria-hidden', 'true'); bar.prepend(sky);
  const fit = (c) => { const w = c.clientWidth, h = c.clientHeight, r = Math.min(devicePixelRatio || 1, 2); if (!w || !h) return null; if (c.width !== Math.round(w * r) || c.height !== Math.round(h * r)) { c.width = Math.round(w * r); c.height = Math.round(h * r); c._new = true; } const x = c.getContext('2d'); x.setTransform(r, 0, 0, r, 0, 0); x.clearRect(0, 0, w, h); return { x, w, h }; };
  const seen = (c) => { const b = c.getBoundingClientRect(); return b.height > 0 && b.bottom > 0 && b.top < innerHeight; };
  const glow = (rgb) => { const g = document.createElement('canvas'); g.width = g.height = 48; const x = g.getContext('2d'), k = x.createRadialGradient(24, 24, 0, 24, 24, 24); k.addColorStop(0, `rgba(${rgb},.9)`); k.addColorStop(.25, `rgba(${rgb},.38)`); k.addColorStop(1, `rgba(${rgb},0)`); x.fillStyle = k; x.fillRect(0, 0, 48, 48); return g; };
  const BULB = ['255,200,87', '255,240,214', '124,190,255', '244,143,160'].map((c) => [c, glow(c)]);
  const phase = Array.from({ length: 60 }, () => [rnd(0, TAU), rnd(1.1, 2.6)]);
  function drawLights(t) {
    const f = fit(lights); if (!f) return; const { x, w } = f, n = Math.max(3, Math.round(w / 120)), span = w / n, per = 5;
    x.strokeStyle = 'rgba(190,150,84,.8)'; x.lineWidth = 1.2; x.beginPath(); x.moveTo(0, 3); for (let i = 0; i < n; i++) x.quadraticCurveTo((i + .5) * span, 21, (i + 1) * span, 3); x.stroke();
    for (let i = 0; i < n * per; i++) { const u = (i % per + .5) / per, px = (Math.floor(i / per) + u) * span, py = 3 + 18 * 2 * u * (1 - u) + 3.4, [ph, sp] = phase[i % 60], b = .3 + .7 * Math.pow(.5 + .5 * Math.sin(t * sp + ph), 1.6), [c, g] = BULB[i % 4];
      x.globalAlpha = b; x.drawImage(g, px - 10, py - 10, 20, 20); x.globalAlpha = .45 + .55 * b; x.fillStyle = `rgb(${c})`; x.beginPath(); x.ellipse(px, py, 2.1, 2.9, 0, 0, TAU); x.fill(); }
    x.globalAlpha = 1;
  }
  const COL = ['#e6ae37', '#f7d98a', '#7cb6f2', '#e98a9c'];
  const flake = () => ({ x: Math.random(), y: Math.random(), v: rnd(16, 34), a: rnd(0, TAU), s: rnd(.8, 2.2), d: rnd(6, 20), w: rnd(3, 5), h: rnd(6, 10), c: COL[Math.floor(rnd(0, 4))] }), C = Array.from({ length: 34 }, flake);
  function drawConfetti(t, dt) {
    const f = fit(conf); if (!f) return; const { x, w, h } = f;
    for (const p of C) { p.y += p.v * dt / h; if (p.y > 1.03) { p.y = -.03; p.x = Math.random(); }
      x.save(); x.translate(p.x * w + Math.sin(t * .7 + p.a) * p.d, p.y * h); x.rotate(p.a + t * p.s * .5); x.scale(1, .25 + .75 * Math.abs(Math.cos(t * p.s + p.a))); x.globalAlpha = .8; x.fillStyle = p.c; x.fillRect(-p.w / 2, -p.h / 2, p.w, p.h); x.restore(); }
  }
  // downtown Houston, left to right: [x, width, height, roof] in a 360-wide scene
  const TOWERS = [[0, 26, 20], [24, 20, 28], [46, 30, 18], [78, 18, 32], [98, 26, 24], [126, 20, 40], [148, 24, 34, 'step'], [174, 20, 54], [196, 15, 60, 'slantL'], [212, 15, 60, 'slantR'], [230, 23, 78, 'step'], [255, 21, 92], [278, 22, 86, 'round'], [302, 20, 66, 'peak'], [324, 18, 48], [342, 20, 34]];
  let city2, WIN = [], DOTS = [], shells = [], sparks = [], next = 0;
  function build(w, h) {
    const r = sky.width / w; city2 = document.createElement('canvas'); city2.width = sky.width; city2.height = sky.height; const x = city2.getContext('2d'); x.scale(r, r); WIN = [];
    const k = w / 360; x.fillStyle = '#0a1128'; x.fillRect(0, h - 12, w, 12);
    for (const [a, b, c, roof] of TOWERS) { const l = a * k, W = b * k, top = h - c, R = l + W; x.beginPath(); x.moveTo(l, h);
      if (roof === 'slantL') { x.lineTo(l, top + 14); x.lineTo(R, top); } else if (roof === 'slantR') { x.lineTo(l, top); x.lineTo(R, top + 14); }
      else if (roof === 'step') { x.lineTo(l, top + 14); x.lineTo(l + W * .2, top + 14); x.lineTo(l + W * .2, top + 7); x.lineTo(l + W * .38, top + 7); x.lineTo(l + W * .5, top); x.lineTo(l + W * .62, top + 7); x.lineTo(l + W * .8, top + 7); x.lineTo(l + W * .8, top + 14); x.lineTo(R, top + 14); }
      else if (roof === 'round') { x.lineTo(l, top + W * .45); x.quadraticCurveTo(l, top, l + W * .5, top); x.quadraticCurveTo(R, top, R, top + W * .45); }
      else if (roof === 'peak') { x.lineTo(l, top + 10); x.lineTo(l + W / 2, top); x.lineTo(R, top + 10); } else { x.lineTo(l, top); x.lineTo(R, top); }
      x.lineTo(R, h); x.fill();
      for (let yy = top + 18; yy < h - 4; yy += 6) for (let xx = l + 4; xx < R - 4; xx += 5) if (Math.random() < .3) WIN.push([xx, yy, rnd(0, TAU), rnd(.2, .7)]); }
    const g = document.createElement('canvas'), S = 3, gw = 190, gh = 66; g.width = gw * S; g.height = gh * S; const q = g.getContext('2d'); q.scale(S, S); q.font = '900 60px Archivo, system-ui, sans-serif'; try { q.fontStretch = 'expanded'; q.letterSpacing = '-1px'; } catch (_) {} q.textBaseline = 'alphabetic'; q.fillStyle = '#fff'; q.fillText(year, 0, 54, gw - 4);
    const D = q.getImageData(0, 0, g.width, g.height).data; DOTS = []; for (let i = 0, tries = 0; i < 950 && tries < 30000; tries++) { const px = Math.floor(rnd(0, g.width)), py = Math.floor(rnd(0, g.height)); if (D[(py * g.width + px) * 4 + 3] > 200) { DOTS.push([px / S, py / S, rnd(0, TAU), rnd(1.5, 5), rnd(.5, 1.25)]); i++; } }
    q.globalCompositeOperation = 'source-in'; const lg = q.createLinearGradient(0, 8, 0, 56); lg.addColorStop(0, '#ffe7ab'); lg.addColorStop(.5, '#e2a63c'); lg.addColorStop(1, '#b8772a'); q.fillStyle = lg; q.fillRect(0, 0, gw, gh); DOTS.face = g; DOTS.w = gw; DOTS.h = gh;
  }
  const FW = ['255,214,122', '255,241,214', '132,196,255', '255,150,170'];
  const burst = (x, y, big) => { const c = FW[Math.floor(rnd(0, 4))], n = big ? 46 : 34, v = big ? 62 : 48; for (let i = 0; i < n; i++) { const a = i / n * TAU + rnd(-.05, .05), s = v * (i % 2 ? 1 : .62) * rnd(.92, 1.06); sparks.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, t: 0, l: rnd(1.1, 1.7), c }); } };
  function drawSky(t, dt) {
    const f = fit(sky); if (!f) return; const { x, w, h } = f; if (sky._new || !city2) { sky._new = false; build(w, h); if (still) burst(w * .72, 44, true); }
    if (!still && t > next) { next = t + rnd(.9, 1.9); shells.push({ x: rnd(w * .66, w * .9), y: h - 50, to: rnd(24, 62) }); }
    x.lineCap = 'round';
    shells = shells.filter((s) => { const y0 = s.y; s.y -= (40 + (s.y - s.to) * 1.9) * dt; x.strokeStyle = 'rgba(255,226,160,.8)'; x.lineWidth = 1.4; x.beginPath(); x.moveTo(s.x, y0 + 7); x.lineTo(s.x, s.y); x.stroke(); if (s.y <= s.to + 2) { burst(s.x, s.y, Math.random() < .35); return false; } return true; });
    if (still) for (const p of sparks) if (!p.t) { p.x += p.vx * .55; p.y += p.vy * .55; p.t = .5; }
    sparks = sparks.filter((p) => { if (!still) { p.t += dt; const k = Math.exp(-1.7 * dt); p.vx *= k; p.vy = p.vy * k + 20 * dt; p.x += p.vx * dt; p.y += p.vy * dt; } const a = 1 - p.t / p.l; if (a <= 0) return false; x.strokeStyle = `rgba(${p.c},${Math.min(1, a * 1.3)})`; x.lineWidth = 1.7; x.beginPath(); x.moveTo(p.x - p.vx * .09, p.y - p.vy * .09); x.lineTo(p.x, p.y); x.stroke(); return true; });
    x.drawImage(city2, 0, 0, w, h);
    for (const [a, b, ph, sp] of WIN) { x.globalAlpha = .35 + .5 * (.5 + .5 * Math.sin(t * sp + ph)); x.fillStyle = '#ffd98c'; x.fillRect(a, b, 1.8, 2.4); }
    const ox = 19, oy = 20; x.globalAlpha = 1; x.drawImage(DOTS.face, ox, oy, DOTS.w, DOTS.h);
    for (const [a, b, ph, sp, r] of DOTS) { const s = Math.sin(t * sp + ph), k = still ? .35 + .3 * s : Math.pow(Math.max(0, s), 5); if (k < .05) continue; x.globalAlpha = k; x.fillStyle = '#fffbe9'; x.beginPath(); x.arc(ox + a, oy + b, r, 0, TAU); x.fill(); }
    x.globalAlpha = 1;
  }
  let on = false, raf = 0, last = 0, clock = 0;
  const frame = () => { const n = performance.now(), dt = Math.min(.05, (n - last) / 1000); if (n - last < 30) return; last = n; clock += dt; drawConfetti(clock, dt); if (seen(lights)) drawLights(clock); if (seen(sky)) drawSky(clock, dt); };
  const loop = () => { raf = 0; if (!on) return; frame(); if (!still) raf = requestAnimationFrame(loop); };
  const wake = () => { if (!on || document.hidden) return; cancelAnimationFrame(raf); loop(); };
  if (!still) { setInterval(() => { if (on && !document.hidden && performance.now() - last > 400) wake(); }, 250); ['pageshow', 'focus', 'touchstart'].forEach((e) => addEventListener(e, () => { if (performance.now() - last > 400) wake(); }, { passive: true })); }
  document.addEventListener('visibilitychange', wake); addEventListener('resize', () => { last = 0; wake(); });
  document.fonts?.load('900 60px Archivo').then(() => { city2 = null; last = 0; wake(); }).catch(() => {});
  bar.addEventListener('click', (e) => { if (!on || still || e.target.closest('button')) return; const b = bar.getBoundingClientRect(); burst(e.clientX - b.left, e.clientY - b.top, true); buzz(8); });
  return { run(v) { on = v; if (!v) { cancelAnimationFrame(raf); raf = 0; conf.getContext('2d').clearRect(0, 0, conf.width, conf.height); } else { last = 0; requestAnimationFrame(wake); } } };
}

// ---------- holiday theme: on Dec 1 – Jan 6 unless switched off ----------
(function holiday() {
  const d = houstonNow(), season = d.getMonth() === 11 || (d.getMonth() === 0 && d.getDate() <= 6);
  const bar = $('#holiBar'), btn = $('#holiToggle'), cv = $('#snow');
  if (!season) { bar.hidden = true; return; }
  const newYear = d.getMonth() === 0 || d.getDate() > 25;
  const year = d.getFullYear() + (d.getMonth() === 11 ? 1 : 0);
  const daysTo = Math.round((new Date(year, 0, 1) - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 864e5);
  const greeting = d.getMonth() === 0 ? 'Happy New Year, Houston' : daysTo === 1 ? 'Tonight’s the night, Houston' : daysTo + ' days to go, Houston';
  const party = newYear ? newYearScene(bar, cv, String(year)) : null;
  let on = store.get('holiday', true), raf = 0;
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  function snow(run) {
    cancelAnimationFrame(raf); const c = cv.getContext('2d');
    if (!run || still) { c.clearRect(0, 0, cv.width, cv.height); return; }
    const dpr = Math.min(devicePixelRatio || 1, 2); const fit = () => { cv.width = innerWidth * dpr; cv.height = innerHeight * dpr; }; fit(); addEventListener('resize', fit);
    const F = Array.from({ length: 38 }, () => ({ x: Math.random(), y: Math.random(), r: 0.8 + Math.random() * 1.8, s: 0.15 + Math.random() * 0.35, w: Math.random() * 6.28 }));
    const tick = () => {
      if (document.hidden) { raf = requestAnimationFrame(tick); return; }
      c.clearRect(0, 0, cv.width, cv.height); c.fillStyle = 'rgba(255,250,240,.75)';
      for (const f of F) { f.y += f.s / 600; f.w += 0.01; if (f.y > 1.02) { f.y = -0.02; f.x = Math.random(); }
        c.beginPath(); c.arc((f.x + Math.sin(f.w) * 0.01) * cv.width, f.y * cv.height, f.r * dpr, 0, 6.28); c.fill(); }
      raf = requestAnimationFrame(tick);
    };
    tick();
  }
  function apply() {
    document.documentElement.classList.toggle(newYear ? 'new-year' : 'holiday', on);
    applyTheme(THEME);
    bar.hidden = false; bar.classList.toggle('off', !on);
    bar.querySelector('span').textContent = newYear
      ? (on ? greeting : 'New Year’s theme is off')
      : (on ? '❄️ Happy holidays from the inner loop' : 'Holiday theme is off');
    btn.textContent = newYear && on ? '✕' : on ? 'Turn off' : 'Turn on';
    btn.setAttribute('aria-label', (on ? 'Turn off' : 'Turn on') + (newYear ? ' the New Year’s theme' : ' the holiday theme'));
    const hi = $('#v-home .hello'); if (newYear && on) hi.before(bar); else hi.after(bar);   // banner leads; the question sits on the dice box
    if (newYear) party.run(on); else snow(on);
  }
  btn.onclick = (e) => { e.stopPropagation(); on = !on; store.set('holiday', on); apply(); };
  apply();
})();
