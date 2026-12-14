// Keeps every Google Places lookup inside Google's free monthly allowance, across all runs in a month.
// Google's free calls per month (Places API (New)): Enterprise details 1,000; Pro details 5,000; Text Search Pro 5,000.
// We stop a little short of each. Counts are kept in data/places-usage.json, which the workflows commit,
// so a second or third run in the same month sees what earlier runs already used.
// To knowingly go past the free allowance (billed), run with ALLOW_PAID=1.
import fs from 'node:fs';
const FILE = 'data/places-usage.json';
export const FREE = { enterprise: 950, pro: 4800, search: 4800 };
// Google bills by Pacific-time month.
const month = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit' }).format(new Date());
let led = {};
try { led = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { /* first run */ }
if (led.month !== month) led = { month, enterprise: 0, pro: 0, search: 0 };
export const ALLOW_PAID = process.env.ALLOW_PAID === '1';
const warned = new Set();
// Which Google price tier a call falls in, from its URL and field mask.
export function kindOf(url, mask = '') {
  if (/:searchText/.test(url)) return 'search';
  return /rating|userRatingCount|regularOpeningHours|currentOpeningHours|websiteUri|nationalPhoneNumber|priceLevel|reviews/.test(mask) ? 'enterprise' : 'pro';
}
export function left(kind) {
  if (ALLOW_PAID) return Infinity;
  const n = Math.max(0, FREE[kind] - (led[kind] || 0));
  if (!n && !warned.has(kind)) { warned.add(kind); console.log(`Free monthly ${kind} lookups used up for ${month} (${led[kind]} of ${FREE[kind]}). Stopping those lookups; nothing is billed.`); }
  return n;
}
export function spend(kind) { led[kind] = (led[kind] || 0) + 1; }
export function save() { led.updated = new Date().toISOString(); fs.writeFileSync(FILE, JSON.stringify(led, null, 1) + '\n'); }
export const usage = () => `${month}: enterprise ${led.enterprise}/${FREE.enterprise}, pro ${led.pro}/${FREE.pro}, search ${led.search}/${FREE.search}`;
process.on('exit', save);
