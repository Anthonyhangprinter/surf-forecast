// Open-Meteo requests (free, no key) and the localStorage cache.
import { WAVE_MODELS, WIND_MODELS } from './forecast.js';

const MARINE = 'https://marine-api.open-meteo.com/v1/marine';
const WEATHER = 'https://api.open-meteo.com/v1/forecast';
const MARINE_VARS = [
  'wave_height', 'wave_direction', 'wave_period',
  'swell_wave_height', 'swell_wave_direction', 'swell_wave_period', 'swell_wave_peak_period',
  'secondary_swell_wave_height', 'secondary_swell_wave_direction', 'secondary_swell_wave_period',
  'wind_wave_height', 'wind_wave_direction', 'sea_level_height_msl',
];
const WIND_VARS = ['wind_speed_10m', 'wind_direction_10m', 'wind_gusts_10m', 'precipitation'];
const DAYS = 8;
const FRESH_MS = 30 * 60e3;
const VERSION = 2; // raise when the requested variables change

export function marineUrl(points, timezone, { pastDays = 0, models = WAVE_MODELS } = {}) {
  return build(MARINE, points, timezone, pastDays, { hourly: MARINE_VARS.join(','), models: models.join(',') });
}

export function weatherUrl(points, timezone, { pastDays = 0, models = WIND_MODELS } = {}) {
  return build(WEATHER, points, timezone, pastDays, {
    hourly: WIND_VARS.join(','), daily: 'sunrise,sunset', wind_speed_unit: 'kn', models: models.join(','),
  });
}

function build(base, points, timezone, pastDays, extra) {
  const q = new URLSearchParams({
    latitude: points.map((p) => p.lat).join(','),
    longitude: points.map((p) => p.lon).join(','),
    timezone, forecast_days: DAYS, ...extra,
  });
  if (pastDays) q.set('past_days', pastDays);
  return `${base}?${q}`;
}

async function getJson(url) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 20000);
  try {
    const res = await fetch(url, { signal: ctl.signal });
    if (!res.ok) throw Object.assign(new Error(`Forecast service answered ${res.status}`), { status: res.status });
    const json = await res.json();
    return Array.isArray(json) ? json : [json]; // one location comes back bare
  } finally {
    clearTimeout(timer);
  }
}

/** All models at once. A 400 means a model name was refused: then the default model alone. */
async function withFallback(makeUrl) {
  try {
    return await getJson(makeUrl({}));
  } catch (err) {
    if (err.status !== 400) throw err;
    return getJson(makeUrl({ models: ['best_match'] }));
  }
}

const key = (p) => `${p.lat},${p.lon}`;
const distinct = (points) => [...new Map(points.map((p) => [key(p), p])).values()];

export const wavePoint = (region, spot) => spot.marine || region.marine;
/** Wind point: the beach to 0.01 degrees (about 1 km, finer than the models). */
export const windPoint = (spot) => ({ lat: Number(spot.lat.toFixed(2)), lon: Number(spot.lon.toFixed(2)) });

/** Two requests per region; beaches that share a point share its data. */
export async function fetchRegion(region, spots) {
  const wavePoints = distinct(spots.map((s) => wavePoint(region, s)));
  const windPoints = distinct(spots.map(windPoint));
  const [marine, weather] = await Promise.all([
    withFallback((o) => marineUrl(wavePoints, region.timezone, o)),
    withFallback((o) => weatherUrl(windPoints, region.timezone, o)),
  ]);
  return {
    version: VERSION,
    fetchedAt: Date.now(),
    marine: Object.fromEntries(wavePoints.map((p, i) => [key(p), marine[i]])),
    weather: Object.fromEntries(windPoints.map((p, i) => [key(p), weather[i]])),
  };
}

/** The two responses that belong to one beach. */
export const dataFor = (data, region, spot) => ({
  marine: data.marine[key(wavePoint(region, spot))],
  weather: data.weather[key(windPoint(spot))],
});

const cacheKey = (region) => `surf-forecast:${region.id}`;

export function readCache(region, spots) {
  try {
    const data = JSON.parse(localStorage.getItem(cacheKey(region)));
    if (!data || data.version !== VERSION) return null;
    const complete = spots.every((s) => { const d = dataFor(data, region, s); return d.marine && d.weather; });
    return complete ? data : null;
  } catch {
    return null;
  }
}

export function writeCache(region, data) {
  try {
    localStorage.setItem(cacheKey(region), JSON.stringify(data));
  } catch {
    // Private mode or full storage: the app still works, just not offline.
  }
}

export const isFresh = (data) => Date.now() - data.fetchedAt < FRESH_MS;
