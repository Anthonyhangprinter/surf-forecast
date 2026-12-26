// node test/forecast.test.mjs          saved Baler data, sanity cases, Sydney cases
// node test/forecast.test.mjs --live   also fetches Sydney and La Union now, prints tables
// node test/forecast.test.mjs --save   fetch and overwrite the saved data (needs
//                                      23 Dec 2026 to be within two days)
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { RENTALS, rentalPick, windConsensus, windSplit, windQuality, boardHint, buildForecast, rateHour, verdict, compass, meanDirection, exposure, summariseBlock, bestWindow } from '../js/forecast.js';
import { marineUrl, weatherUrl, windPoint } from '../js/api.js';
import { REGIONS, spotById, regionById, spotsIn, activeRegions, boardFor } from '../js/spots.js';

const fixture = new URL('./fixture-2026-12-23.json', import.meta.url);
const spot = spotById('sabang');
const region = regionById(spot.region);
const get = async (u) => { const r = await fetch(u); assert.ok(r.ok, `${r.status} ${u}`); return r.json(); };

let data;
if (process.argv.includes('--save')) {
  const [marine, weather] = await Promise.all([
    get(marineUrl([region.marine], region.timezone, { pastDays: 2 })),
    get(weatherUrl([windPoint(spot)], region.timezone, { pastDays: 2 })),
  ]);
  data = { marine, weather };
  writeFileSync(fixture, JSON.stringify(data));
} else data = JSON.parse(readFileSync(fixture, 'utf8'));

// Hour stamps use the region's offset, not this computer's.
const fc = buildForecast(spot, data.marine, data.weather);
const at = (h) => fc.hours.find((x) => x.time === `2026-12-23T${String(h).padStart(2, '0')}:00`);
const f = (v, n = 1) => (v == null ? '-' : v.toFixed(n));

console.log('Sabang, 23 Dec 2026');
console.log('hour  offshore (range)   period dir  wind            gust tide  surf  wind class            stars');
for (let h = 6; h <= 12; h++) {
  const x = at(h);
  const r = x.raw;
  console.log(
    `${String(h).padStart(2, '0')}    ${f(r.waveHeight, 2)} (${f(r.waveMin)}-${f(r.waveMax)})    ${f(r.wavePeriod)} s  ${compass(r.waveDir).padEnd(4)} ` +
    `${f(r.windSpeed)} kn ${compass(r.windDir).padEnd(4)}`.padEnd(16) + `${f(r.windGust).padStart(4)} ${f(r.tide, 2)}  ${f(x.surf, 2)}  ${x.wind.label.padEnd(20)}  ${x.stars} (${f(x.score, 2)})  ${verdict(fc, x.i)}`);
}
const dawn = summariseBlock([6, 7, 8].map(at));
const later = summariseBlock([10, 11, 12].map(at));
const day = fc.days.find((d) => d.date === '2026-12-23');
console.log(`dawn 06-09: ${dawn.stars} (${f(dawn.score, 2)}), 10-13: ${later.stars} (${f(later.score, 2)}), best window ${day.best.from}-${day.best.to}`);
assert.ok(dawn.score >= 3.75, 'dawn rates about 4 or better');
assert.ok(later.score < dawn.score - 1, 'clearly worse once the wind is onshore');
assert.equal(at(6).surface, 'Clean');
assert.equal(at(6).wind.cls, 'offshore');
assert.equal(at(6).board.fit, 'yes');
assert.ok(day.best.from <= 6 && day.best.to >= 8, 'best window is dawn');

console.log('\nSanity cases (Sabang)');
const base = {
  waveHeight: 1.5, waveMin: 1.4, waveMax: 1.6, defaultWaveHeight: 1.5, wavePeriod: 9, waveDir: 90,
  swellHeight: 1.5, swellDir: 90, windSeaHeight: 0, windSeaDir: 90, windSpeed: 5, windDir: 250, windGust: 7, tideFrac: 0.5,
};
const flatHeights = { waveHeight: 0.2, waveMin: 0.2, waveMax: 0.2, defaultWaveHeight: 0.2, swellHeight: 0.2 };
const cases = {
  'clean baseline': [{}, (r) => r.stars >= 4],
  'flat swell': [flatHeights, (r) => r.stars <= 1],
  'strong onshore 20 kn E': [{ windSpeed: 20, windDir: 90, windGust: 27 }, (r) => r.surface === 'Choppy' && r.stars <= 1],
  'strong offshore 28 kn W': [{ windSpeed: 28, windDir: 270, windGust: 38 }, (r) => r.stars < 3],
  'no wind data': [{ windSpeed: null, windDir: null, windGust: null }, (r) => r.stars === null && r.surf > 0.5 && r.surface === null],
  'swell from S, outside window': [{ swellDir: 180, waveDir: 180 }, (r) => r.surf < 0.1 && r.stars === 0],
  'swell from W, over land': [{ swellDir: 270, waveDir: 270 }, (r) => r.surf < 0.1 && r.stars === 0],
  'no swell split (fallback)': [{ swellHeight: null, swellDir: null, defaultWaveHeight: null }, (r) => r.stars >= 4],
  'no wave data': [{ waveHeight: null }, (r) => r.stars === null && r.surf === null],
};
for (const [name, [over, check]] of Object.entries(cases)) {
  const r = rateHour(spot, { ...base, ...over });
  console.log(`${name.padEnd(30)} surf ${f(r.surf, 2).padStart(4)}  ${String(r.surface).padEnd(15)} ${r.stars} stars`);
  assert.ok(check(r), name);
}
assert.ok(Math.abs(((meanDirection([350, 10]) + 180) % 360) - 180) < 1e-6, 'direction mean wraps through north');
const north = { ...base, swellDir: 10, waveDir: 10, windDir: 170 };
const reefAt = (tideFrac) => rateHour(spotById('cemento'), { ...north, tideFrac }).score;
assert.ok(reefAt(0) < reefAt(0.9) / 2, 'reef is much worse at low tide');

// Windows that wrap through north: Cemento is [320, 60], facing 350.
const cem = spotById('cemento');
console.log('\nCemento exposure by swell direction (window 320-60, facing 350)');
console.log([300, 315, 320, 350, 0, 30, 60, 65, 75, 90, 170].map((d) => `${d}: ${exposure(cem, d).toFixed(2)}`).join('  '));
for (const d of [320, 350, 359.9, 0, 30, 60]) assert.ok(exposure(cem, d) > 0.55, `Cemento open to ${d}`);
assert.ok(Math.abs(exposure(cem, 85) - 0.2) < 0.03, 'E swell wraps into Cemento at about 0.2');
assert.ok(exposure(cem, 60) > exposure(cem, 61) && exposure(cem, 61) > exposure(cem, 90), 'fades smoothly past the edge');
for (const d of [125, 170, 200]) assert.equal(exposure(cem, d), 0, `Cemento closed to ${d}`);
for (let d = 0; d < 360; d++) assert.ok(exposure(cem, d) >= 0 && exposure(cem, d) <= 1);

// Two nearly calm offshore models must not outvote one strong onshore model.
const sp = { a: 2, b: 2, c: 12 }, di = { a: 237, b: 237, c: 57 };
const w = windConsensus(sp, di);
assert.equal(windQuality(spot, w.speed, w.dir, null).cls, 'onshore');
assert.deepEqual(windSplit(spot, sp, di), { offshore: 2, onshore: 1 });
assert.equal(windSplit(spot, { a: 5, b: 6 }, { a: 237, b: 240 }), null);
// Label and score share the gust-adjusted speed.
assert.match(windQuality(spot, 7, 57, 19).label, /^moderate/);
// Board hint gives the reason instead of a green light.
assert.match(boardHint(cem, 1.2, 0.8).text, /shallow reef, advanced only/);
assert.match(boardHint(spotById('charlies'), 1.2, 0.05).text, /tide is too low/);
assert.equal(boardHint(spot, 1.2, 0.5).fit, 'yes');

// Each region has its own board.
const tama = spotById('tamarama'), bondi = spotById('bondi');
assert.equal(boardFor(bondi).short, "6'4");
for (const id of ['sabang', 'urbiztondo']) assert.equal(boardFor(spotById(id)).short, "7'1");
for (const r of REGIONS) assert.ok(r.board && spotsIn(r.id).every((b) => boardFor(b)?.lengthM), `${r.id} has a board`);
assert.equal(boardHint(bondi, 1.2, 0.5).text, "Good size for the 6'4 Hypto Krypto soft top (45 L).");
assert.equal(boardHint(spot, 1.2, 0.5).text, "Good size for the 7'1 mid-length.");
assert.equal(boardHint(tama, 1.5, 0.5).fit, 'yes', 'the hybrid copes with a steep 1.5 m');
assert.equal(boardHint(tama, 1.5, 0.5, boardFor(spot)).fit, 'maybe', 'the mid-length does not');
assert.match(boardHint(tama, 1.9, 0.5).text, /gets steep/);
assert.match(boardHint(bondi, 0.65, 0.5).text, /longer board with more foam/);
for (const h of [2.3, 3]) assert.match(boardHint(bondi, h, 0.5).text, /lot of wave for a soft top/);
assert.match(boardHint(spot, 2, 0.5).text, /^Big for the 7'1\. A shorter board/);
for (let h = 0; h < 4; h += 0.1) assert.doesNotMatch(boardHint(bondi, h, 0.5).text, /shorter board|7'1/);

// ---------- rental picks ----------
for (const h of [6, 7, 8]) assert.equal(at(h).rental.key, 'midlength', `Sabang dawn ${h}:00 is a mid-length morning`);
assert.match(at(6).rental.alt.label, /funboard/);
const cond = (surf, over = {}) => ({
  surf,
  wind: windQuality(over.spot ?? spot, over.kn ?? 3, over.from ?? 240, null),
  raw: { wavePeriod: over.period ?? 9, tideFrac: over.tide ?? 0.7 },
});
const rent = (id, surf, over = {}, level = 'intermediate') => {
  const s = spotById(id);
  return rentalPick(s, cond(surf, { ...over, spot: s }), { level });
};
const show = (title, r) => console.log(`${title.padEnd(38)} ${r.pick.label}${r.alt ? ` (or ${r.alt.label})` : ''}: ${r.why}`);
console.log('\nRental picks');
const rentals = {
  'Sabang knee high, clean': [rent('sabang', 0.5), 'longboard'],
  'Sabang knee high, beginner': [rent('sabang', 0.5, {}, 'beginner'), 'softLongboard'],
  'Sabang flat': [rent('sabang', 0.2), 'none'],
  'Sabang 1.3 m, 9 kn onshore': [rent('sabang', 1.3, { kn: 9, from: 57 }), 'funboard'],
  'Sabang 1.3 m, 18 kn onshore': [rent('sabang', 1.3, { kn: 18, from: 57 }), 'none'],
  'Urbiztondo 2.1 m, beginner': [rent('urbiztondo', 2.1, { from: 90 }, 'beginner'), 'out'],
  'Urbiztondo 2.1 m, intermediate': [rent('urbiztondo', 2.1, { from: 90 }), 'fish'],
  'Urbiztondo 2.1 m, advanced': [rent('urbiztondo', 2.1, { from: 90 }, 'advanced'), 'shortboard'],
  'Urbiztondo 2.6 m, intermediate': [rent('urbiztondo', 2.6, { from: 90 }), 'out'],
  'Cemento 1 m, low tide': [rent('cemento', 1, { tide: 0.1, from: 170 }), 'out'],
  'Cemento 1 m, high tide': [rent('cemento', 1, { from: 170 }), 'midlength'],
  'Cemento 1.8 m, high tide': [rent('cemento', 1.8, { from: 170 }), 'out'],
  'Cemento 1.8 m, advanced': [rent('cemento', 1.8, { from: 170 }, 'advanced'), 'shortboard'],
  'Cemento 1 m, beginner': [rent('cemento', 1, { from: 170 }, 'beginner'), 'out'],
};
for (const [title, [r, want]] of Object.entries(rentals)) { show(title, r); assert.equal(r.key, want, title); }
assert.match(rentals['Cemento 1 m, low tide'][0].why, /reef/);
assert.doesNotMatch(rentals['Urbiztondo 2.1 m, intermediate'][0].why, /favours length/);
assert.match(rentals['Urbiztondo 2.1 m, intermediate'][0].rules.join(), /favours length/);
assert.match(rentals['Sabang 1.3 m, 9 kn onshore'][0].why, /more foam/);
assert.equal(rentals['Sabang knee high, clean'][0].alt, RENTALS.softLongboard);
assert.equal(rentalPick(spot, { ...cond(1.3), surf: null }), null);
assert.equal(rentalPick(spot, { ...cond(1.3), wind: windQuality(spot, null, null, null) }).key, 'midlength', 'no wind data still gives a pick');
// Over reef: never a soft top, and nothing long once it has size. Beginners never get a shortboard or fish.
for (const s of activeRegions().flatMap((r) => spotsIn(r.id))) for (const level of ['beginner', 'intermediate', 'advanced']) for (let h = 0; h < 4; h += 0.1) {
  const r = rentalPick(s, cond(h, { spot: s, tide: 0.6, from: (s.facingDeg + 180) % 360 }), { level });
  const names = [r.key, Object.keys(RENTALS).find((k) => RENTALS[k] === r.alt)];
  if (s.reef || s.breakType === 'reef') {
    assert.ok(!names.includes('softLongboard'));
    if (h >= 0.9) assert.ok(!names.includes('longboard') && !names.includes('funboard'), `${s.id} ${h}`);
  }
  if (level !== 'advanced') assert.ok(!names.includes('shortboard'));
  assert.doesNotMatch(r.why, /undefined|null/);
}
for (const d of fc.days) if (d.best) assert.ok(fc.hours[d.best.peakIndex].date === d.date);

// Hours with no wind: a height, no stars, and no odd wording.
const calm = structuredClone(data.weather);
for (const k in calm.hourly) if (k.startsWith('wind')) calm.hourly[k] = calm.hourly[k].map((v, i) => (i >= 56 ? null : v));
const fcCalm = buildForecast(spot, data.marine, calm);
for (const i of [54, 55, 56, 60]) assert.doesNotMatch(verdict(fcCalm, i), /unknown|null|undefined/);
assert.match(verdict(fcCalm, 56), /No wind data/);

// A model that returns only nulls is dropped; a response with one model has no suffixes.
const nulled = structuredClone(data.marine);
for (const k in nulled.hourly) if (k.endsWith('ecmwf_wam025')) nulled.hourly[k] = nulled.hourly[k].map(() => null);
const fcNull = buildForecast(spot, nulled, data.weather);
assert.equal(Object.keys(fcNull.hours[54].models.waveHeight).length, 2);
const bare = structuredClone(data.marine);
bare.hourly = Object.fromEntries(Object.entries(bare.hourly).filter(([k]) => k === 'time' || k.endsWith('_marine_best_match')).map(([k, v]) => [k.replace('_marine_best_match', ''), v]));
assert.ok(buildForecast(spot, bare, data.weather).hours[54].surf > 0.5);
assert.ok(bestWindow(day.hours));
// ---------- Sydney ----------
const sydney = regionById('sydney');
const beaches = spotsIn('sydney');
const table = (title, over, list = beaches) => {
  const out = Object.fromEntries(list.map((b) => [b.id, rateHour(b, { ...base, ...over })]));
  console.log(`${title.padEnd(26)} ${list.map((b) => `${b.id} ${f(out[b.id].surf, 2)} ${out[b.id].wind.cls}`).join(', ')}`);
  return out;
};
console.log('\nSydney, 1.5 m at 9 s');
const south = table('S swell 170', { swellDir: 170, waveDir: 170 });
const east = table('ESE swell 115', { swellDir: 115, waveDir: 115 });
const ne = table('NE swell 60', { swellDir: 60, waveDir: 60 });
// Bondi and Tamarama look south; Maroubra faces east so a south swell arrives at an angle.
assert.ok(south.bondi.surf > south.curlcurl.surf && south.curlcurl.surf > south.maroubra.surf);
assert.ok(south.curlcurl.surf > south.bronte.surf && south.maroubra.surf > 0.3);
assert.ok(ne.maroubra.surf > ne.curlcurl.surf && ne.curlcurl.surf > ne.bondi.surf, 'Bondi is sheltered from NE swell');
for (const b of beaches) assert.ok(east[b.id].surf > 0.9, `${b.id} works on ESE swell`);
const southerly = table('20 kn S wind', { windSpeed: 20, windDir: 180, windGust: 27 });
assert.notEqual(southerly.maroubra.wind.cls, 'offshore');
assert.ok(southerly.maroubra.stars <= 2);
const westerly = table('10 kn W wind', { windSpeed: 10, windDir: 270, windGust: 14 });
for (const b of beaches) assert.equal(westerly[b.id].wind.cls, 'offshore', `${b.id} W wind`);

// Two swells at once: energy adds, and the one that gets in sets the direction.
const two = { swellHeight: 1.2, swellDir: 60, swell2Height: 0.9, swell2Dir: 170, waveHeight: 1.5 };
const oneOnly = rateHour(spotById('bondi'), { ...base, ...two, swell2Height: 0 });
const both = rateHour(spotById('bondi'), { ...base, ...two });
assert.ok(both.surf > oneOnly.surf * 2);
assert.equal(both.mainDir, 170);
assert.equal(both.swellDirUsed, 60);
for (const b of beaches) assert.ok(rateHour(b, { ...base, ...two }).surf <= 1.5, 'never above the total offshore height');

// ---------- La Union: a west-facing coast ----------
assert.deepEqual(activeRegions().map((r) => r.id), ['sydney', 'baler', 'launion'], 'tab order');
const lu = spotsIn('launion');
console.log('\nLa Union, 1.5 m at 9 s');
const nw = table('NW swell 315', { swellDir: 315, waveDir: 315, windSeaDir: 315 }, lu);
const n = table('N swell 350', { swellDir: 350, waveDir: 350, windSeaDir: 350 }, lu);
const sw = table('SW swell 240', { swellDir: 240, waveDir: 240, windSeaDir: 240 }, lu);
const s180 = table('S swell 180', { swellDir: 180, waveDir: 180, windSeaDir: 180 }, lu);
const e90 = table('E swell 90', { swellDir: 90, waveDir: 90, windSeaDir: 90 }, lu);
const eWind = table('10 kn E wind', { windSpeed: 10, windDir: 90, windGust: 13 }, lu);
const wWind = table('10 kn W wind', { windSpeed: 10, windDir: 270, windGust: 13 }, lu);
assert.ok(nw.urbiztondo.surf > 1.3);
assert.ok(n.monaliza.surf >= n.urbiztondo.surf && n.urbiztondo.surf > n.bacnotan.surf);
for (const b of lu) {
  assert.ok(nw[b.id].surf > 0.9 && sw[b.id].surf > 0.5, `${b.id} open to the west`);
  assert.ok(s180[b.id].surf < 1.5 / 3, `${b.id} mostly sheltered from S`);
  assert.equal(e90[b.id].surf, 0, `${b.id} E swell is over land`);
  assert.equal(eWind[b.id].wind.cls, 'offshore', `${b.id} E wind`);
  assert.equal(wWind[b.id].wind.cls, 'onshore', `${b.id} W wind`);
}

async function liveTable(region) {
  const list = spotsIn(region.id);
  const points = [...new Map(list.map(windPoint).map((p) => [`${p.lat},${p.lon}`, p])).values()];
  const [marine, weather] = await Promise.all([
    get(marineUrl([region.marine], region.timezone)),
    get(weatherUrl(points, region.timezone)),
  ]);
  const now = Date.now();
  const local = new Intl.DateTimeFormat('sv-SE', { timeZone: region.timezone, dateStyle: 'short', timeStyle: 'short' }).format(now);
  console.log(`\n${region.name} live, local time ${local}`);
  for (const b of list) {
    const p = windPoint(b);
    const live = buildForecast(b, marine, weather[points.findIndex((q) => q.lat === p.lat && q.lon === p.lon)]);
    const current = live.hours.find((h) => now >= h.ts && now < h.ts + 3600e3);
    assert.equal(current.time.slice(0, 13).replace('T', ' '), local.slice(0, 13), 'current hour is in the region\'s time');
    const dates = [...new Set(live.hours.map((h) => h.date))];
    const at0 = dates.indexOf(current.date);
    for (const date of [dates[at0], dates[at0 + 1]]) {
      const h = live.hours.find((x) => x.date === date && x.daylight);
      const r = h.raw;
      console.log(`${b.id.padEnd(10)} ${h.time.slice(5)}  offshore ${f(r.waveHeight)} (${f(r.waveMin)}-${f(r.waveMax)}) ${f(r.wavePeriod)} s, ${f(r.swellHeight)}@${f(r.swellDir, 0)} + ${f(r.swell2Height)}@${f(r.swell2Dir, 0)} + wind ${f(r.windSeaHeight)}@${f(r.windSeaDir, 0)}  surf ${f(h.surf)}  wind ${f(r.windSpeed)} kn ${compass(r.windDir)}  ${h.stars}  ${verdict(live, h.i)} [${h.rental.pick.label}: ${h.rental.why}]`);
      assert.ok(h.surf <= r.waveHeight * 1.31);
      assert.equal(Object.keys(h.models.waveHeight).length, 3);
    }
  }
}
if (process.argv.includes('--live')) for (const r of REGIONS) await liveTable(r);

console.log('\nAll checks passed');
