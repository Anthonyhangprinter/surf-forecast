// node test/forecast.test.mjs          saved 23 Dec 2026 data + sanity cases
// node test/forecast.test.mjs --live   same, with data fetched now (23 Dec needs past_days <= 2)
// node test/forecast.test.mjs --save   fetch and overwrite the saved data
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { windConsensus, windSplit, windQuality, boardHint, buildForecast, rateHour, verdict, compass, meanDirection, exposure, summariseBlock, bestWindow } from '../js/forecast.js';
import { marineUrl, weatherUrl, windPoint } from '../js/api.js';
import { spotById, regionById } from '../js/spots.js';

const fixture = new URL('./fixture-2026-12-23.json', import.meta.url);
const spot = spotById('sabang');
const region = regionById(spot.region);
const get = async (u) => { const r = await fetch(u); assert.ok(r.ok, `${r.status} ${u}`); return r.json(); };

let data;
if (process.argv.some((a) => a === '--live' || a === '--save')) {
  const [marine, weather] = await Promise.all([
    get(marineUrl([region.marine], region.timezone, { pastDays: 2 })),
    get(weatherUrl([windPoint(spot)], region.timezone, { pastDays: 2 })),
  ]);
  data = { marine, weather };
  if (process.argv.includes('--save')) writeFileSync(fixture, JSON.stringify(data));
} else data = JSON.parse(readFileSync(fixture, 'utf8'));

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
console.log('\nAll checks passed');
