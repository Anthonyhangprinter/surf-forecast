// Forecast method. Pure functions only: no DOM, no fetch, no clock.
// Runs unchanged in the browser and in Node (see test/forecast.test.mjs).

import { RIDER, boardFor } from './spots.js';

export const WAVE_MODELS = ['best_match', 'ecmwf_wam025', 'ncep_gfswave025'];
export const WIND_MODELS = ['best_match', 'ecmwf_ifs025', 'gfs_seamless'];
export const MODEL_NAMES = {
  best_match: 'Default blend',
  ecmwf_wam025: 'ECMWF WAM',
  ncep_gfswave025: 'NOAA GFS Wave',
  ecmwf_ifs025: 'ECMWF IFS',
  gfs_seamless: 'NOAA GFS',
};

// Every tunable number lives here.
export const TUNING = {
  windSeaWeight: 0.5, // wind waves are short and messy: count half their height
  periodRef: 10, // seconds at which the period factor is 1
  periodClamp: [0.6, 1.3],
  noticeableWind: 4, // kn, gust-adjusted: weaker wind changes are not announced
  gustWeight: 0.25, // share of the gust excess added to the mean wind
  wrapDecay: 25, // swell wrapping around a headland drops to 37% for every 25 degrees
  wrapLimit: 60, // and to nothing this far outside the window
  // Curves are [input, score] points with straight lines between them.
  sizeCurve: [[0.2, 0], [0.5, 0.35], [0.8, 0.75], [1.1, 1], [1.9, 1], [2.4, 0.8], [3, 0.5], [4, 0.2]],
  onshoreCurve: [[3, 1], [6, 0.75], [8, 0.6], [10, 0.4], [15, 0.15], [20, 0.05]],
  crossCurve: [[8, 1], [12, 0.75], [20, 0.35], [30, 0.1]],
  offshoreCurve: [[15, 1], [20, 0.75], [30, 0.3]],
  periodCurve: [[5, 0], [12, 1]],
  periodFloor: 0.7, // a short-period day can still keep 70% of its score
};

export const WINDOWS = {
  dawn: { label: 'Dawn', from: 6, to: 9 },
  arvo: { label: 'Afternoon', from: 13, to: 16 },
};

// ---------- small maths ----------

const RAD = Math.PI / 180;
export const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const mean = (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : null);

/** Signed smallest angle a - b, in -180..180. */
export function angleDiff(a, b) {
  return ((((a - b) % 360) + 540) % 360) - 180;
}

/** Vector mean of compass directions. Never average degrees directly: 350 and 10 is 0, not 180. */
export function meanDirection(degs) {
  const d = degs.filter(isNum);
  if (!d.length) return null;
  const x = mean(d.map((v) => Math.sin(v * RAD)));
  const y = mean(d.map((v) => Math.cos(v * RAD)));
  if (Math.hypot(x, y) < 1e-6) return null;
  return (Math.atan2(x, y) / RAD + 360) % 360;
}

export function curve(points, x) {
  if (x <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i++) {
    const [x1, y1] = points[i];
    if (x <= x1) {
      const [x0, y0] = points[i - 1];
      return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
    }
  }
  return points[points.length - 1][1];
}

const COMPASS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
export const compass = (deg) => (isNum(deg) ? COMPASS[Math.round(deg / 22.5) % 16] : '-');
export const toFeet = (m) => m * 3.28084;

// ---------- the method, step by step ----------

/** Degrees between `dir` and the nearest edge of the spot's swell window; 0 inside it. */
export function degreesOutside(spot, dir) {
  const [from, to] = spot.swellWindow;
  const span = (to - from + 360) % 360 || 360;
  const pos = (((dir - from) % 360) + 360) % 360;
  return pos <= span ? 0 : Math.min(pos - span, 360 - pos);
}

/**
 * 0..1: how much of the swell height from `dir` reaches the beach.
 * Inside the window it is the square root of the cosine (how height changes
 * as swell bends towards a beach). Outside, the value at the nearest edge
 * fades as the swell has to wrap further around the headland. At a headland
 * reef (catchesWrap) the seabed curves to meet the swell: half the angle counts.
 */
export function exposure(spot, dir) {
  if (!isNum(dir)) return 0;
  const direct = (d) => Math.sqrt(Math.max(0.02, Math.cos(angleDiff(d, spot.facingDeg) * (spot.catchesWrap ? 0.5 : 1) * RAD)));
  const out = degreesOutside(spot, dir);
  if (out === 0) return direct(dir);
  if (out > TUNING.wrapLimit) return 0;
  const [from, to] = spot.swellWindow;
  const edge = Math.abs(angleDiff(dir, from)) < Math.abs(angleDiff(dir, to)) ? from : to;
  return direct(edge) * Math.exp(-out / TUNING.wrapDecay);
}

export function periodFactor(period) {
  if (!isNum(period)) return 1;
  return clamp(Math.sqrt(period / TUNING.periodRef), ...TUNING.periodClamp);
}

export function windClass(spot, dir) {
  const angle = Math.abs(angleDiff(dir, spot.facingDeg)); // 0 = straight in from the sea
  return angle >= 120 ? 'offshore' : angle > 60 ? 'cross-shore' : 'onshore';
}

/** Splits the wind into parts relative to the beach and names it. */
export function windQuality(spot, speed, dir, gust) {
  if (!isNum(speed) || !isNum(dir)) return { score: null, cls: 'unknown', label: 'no wind data', eff: null, on: 0, cross: 0 };
  // Rating and label both use this gust-adjusted speed, so they always agree.
  const eff = speed + (isNum(gust) ? Math.max(0, gust - speed) * TUNING.gustWeight : 0);
  const angle = Math.abs(angleDiff(dir, spot.facingDeg));
  const on = eff * Math.cos(angle * RAD); // positive onshore, negative offshore
  const cross = eff * Math.sin(angle * RAD);
  const score = Math.min(
    on > 0 ? curve(TUNING.onshoreCurve, on) : curve(TUNING.offshoreCurve, -on),
    curve(TUNING.crossCurve, cross),
  );
  const cls = windClass(spot, dir);
  const strength = eff < 8 ? 'light' : eff < 14 ? 'moderate' : eff < 22 ? 'strong' : 'very strong';
  return { score, cls, label: eff < 1.5 ? 'almost no wind' : `${strength} ${cls}`, eff, on, cross };
}

/**
 * Average of the wind models. Speed is the plain mean. Direction is the mean
 * of the wind vectors, so a strong model outweighs two that are nearly calm.
 */
export function windConsensus(speeds, dirs) {
  const both = Object.keys(speeds).filter((k) => isNum(dirs[k]));
  const x = mean(both.map((k) => speeds[k] * Math.sin(dirs[k] * RAD)));
  const y = mean(both.map((k) => speeds[k] * Math.cos(dirs[k] * RAD)));
  const dir = both.length && Math.hypot(x, y) > 1e-6
    ? (Math.atan2(x, y) / RAD + 360) % 360
    : meanDirection(both.map((k) => dirs[k]));
  return { speed: mean(Object.values(speeds)), dir };
}

/** Counts per wind class when some models say offshore and others onshore, else null. */
export function windSplit(spot, speeds, dirs) {
  const count = {};
  for (const k of Object.keys(speeds)) {
    if (!isNum(dirs[k]) || speeds[k] < 1) continue; // under 1 kn the direction means nothing
    const cls = windClass(spot, dirs[k]);
    count[cls] = (count[cls] || 0) + 1;
  }
  return count.offshore && count.onshore ? count : null;
}

export function surfaceWord({ score, cls }) {
  if (cls === 'unknown') return null;
  if (score >= 0.9) return 'Clean';
  if (cls === 'offshore') return score >= 0.6 ? 'Clean but windy' : 'Blown about by strong offshores';
  if (score >= 0.7) return 'A little bumpy';
  if (score >= 0.45) return 'Bumpy';
  return 'Choppy';
}

/** Tide as a fraction of the week's range, and how well it suits the spot. */
export function tideFit(spot, frac) {
  if (!isNum(frac)) return 1;
  const [lo, hi] = spot.tide;
  const miss = frac < lo ? lo - frac : frac > hi ? frac - hi : 0;
  return 1 - spot.tideCare * clamp(miss / 0.4, 0, 1);
}

export function bodyScale(h) {
  if (!isNum(h)) return 'unknown';
  if (h < 0.2) return 'flat';
  if (h < 0.35) return 'ankle high';
  if (h < 0.65) return 'knee high';
  if (h < 1.1) return 'waist high';
  if (h < 1.45) return 'chest high';
  if (h < 1.9) return 'head high';
  if (h < 2.8) return 'overhead';
  return 'double overhead';
}

/** What differs between kinds of board. steepFrom: surf height at which a steep spot becomes a problem. */
export const BOARD_TYPES = {
  midlength: {
    steepFrom: 1.2,
    whenSmall: 'A longboard would catch more.',
    whenBig: 'A shorter board handles the drop better.',
  },
  'hybrid-short': {
    steepFrom: 1.8, // shorter and more curved, so it fits a steep face better
    whenSmall: 'A longer board with more foam would catch more.',
    whenBig: 'Pick the smaller ones.',
  },
};

/** Whether the region's board suits the hour, and why not when it does not. */
export function boardHint(spot, h, tideFrac, board = boardFor(spot)) {
  const name = `the ${board.short}`;
  const type = BOARD_TYPES[board.type];
  const lotOfWave = board.softTop ? ' It is a lot of wave for a soft top.' : '';
  if (!isNum(h)) return { fit: 'no', text: 'No wave data to judge the board by.' };
  if (h < 0.35) return { fit: 'no', text: `Too small for ${name}.` };
  if (spot.breakType === 'reef' || spot.level === 'advanced') {
    const why = [spot.breakType === 'reef' && 'shallow reef', spot.level === 'advanced' && 'advanced only'].filter(Boolean).join(', ');
    return { fit: 'no', text: `Not a spot for ${name}: ${why}.` };
  }
  if (h > board.tooBig) return { fit: 'no', text: `Too big for ${name}.${lotOfWave} Experienced surfers only.` };
  if (isNum(tideFrac) && (tideFrac < spot.tide[0] || tideFrac > spot.tide[1])) {
    return { fit: 'maybe', text: `Size aside, the tide is too ${tideFrac < spot.tide[0] ? 'low' : 'high'} for this spot.` };
  }
  if (h < board.goodFrom) return { fit: 'maybe', text: `Weak for ${name}. ${type.whenSmall}` };
  if (h > board.goodTo) return { fit: 'maybe', text: `Big for ${name}.${lotOfWave} ${type.whenBig}` };
  if (spot.steepness === 'steep' && h > type.steepFrom) return { fit: 'maybe', text: `Rideable on ${name}, but this spot gets steep. Take off early.` };
  return { fit: 'yes', text: `Good size for the ${board.label}.` };
}

// ---------- what to rent ----------

/** What beach rental racks stock, longest first, plus the two "do not rent" answers. */
export const RENTALS = {
  softLongboard: { label: "9' soft-top longboard", short: "9' soft top", lengthM: 2.74 },
  longboard: { label: "9' longboard", short: "9' longboard", lengthM: 2.74 },
  funboard: { label: "7'6-8' funboard", short: 'funboard', lengthM: 2.36 },
  midlength: { label: "7'-7'6 mid-length", short: 'mid-length', lengthM: 2.21 },
  fish: { label: "6'-6'6 fish or hybrid", short: 'fish or hybrid', lengthM: 1.91 },
  shortboard: { label: 'shortboard', short: 'shortboard', lengthM: 1.83 },
  none: { label: 'Not worth renting', short: 'Not worth renting' },
  out: { label: 'Sit this one out', short: 'Sit it out' },
};

const LADDER = ['longboard', 'funboard', 'midlength', 'fish', 'shortboard']; // easy to hard
const LEVELS = ['beginner', 'intermediate', 'advanced'];

/** The rules, all in one place. Heights are surf height at the beach in metres. */
export const RENTAL_RULES = {
  tooSmall: 0.35, // below this nothing on the rack will catch waves
  blownOut: 0.3, // wind score below which it is not worth paying for a board
  reefTideMiss: 0.1, // tide this far below the preferred band leaves a reef too shallow
  maxSurf: { beginner: 1, intermediate: 2.3, advanced: 4 }, // biggest surf for each level
  harderSpot: 0.5, // that limit is halved at a spot one level above the rider
  // First guess by size: [up to, step on the ladder, reason].
  size: [
    [0.65, 0, 'knee-high waves need length to catch'],
    [1.1, 1, 'waist-high waves suit some extra foam'],
    [1.75, 2, 'chest to head high has the push for a mid-size board'],
    [Infinity, 3, 'waves this big need a shorter, quicker board'],
  ],
  // Then shifts along the ladder: minus is longer and easier, plus is shorter.
  // Added up and rounded, so one weak reason alone changes nothing.
  shifts: [
    { by: -0.25, why: 'a mellow wave favours length', when: (c) => c.spot.steepness === 'mellow' },
    { by: 1, why: 'a steep wave favours a shorter board', when: (c) => c.spot.steepness === 'steep' },
    { by: -0.5, why: 'the short period gives little push', when: (c) => c.period < 7 },
    { by: 0.5, why: 'the long period gives extra push', when: (c) => c.period >= 12 },
    { by: -0.75, why: 'the bumpy surface favours more foam', when: (c) => c.wind.score != null && c.wind.score < 0.7 && c.wind.cls !== 'offshore' },
    { by: -1, why: 'more foam is easier for a beginner', when: (c) => c.rider.level === 'beginner' },
    { by: 1, why: 'an advanced surfer can go shorter', when: (c) => c.rider.level === 'advanced' },
  ],
  reefFrom: 0.9, // over reef from this height, nothing longer than a mid-length
};

/**
 * Which kind of rental board suits one hour. `hour` needs surf, wind and raw.
 * Returns { key, pick, alt, why, rules }: `alt` is one step easier or null,
 * `why` is the short reason and `rules` lists everything that fired. Null when there is no wave data.
 */
export function rentalPick(spot, hour, rider = RIDER) {
  const R = RENTAL_RULES;
  const { surf, wind, raw } = hour;
  if (!isNum(surf)) return null;
  const stop = (key, why) => ({ key, pick: RENTALS[key], alt: null, why, rules: [why] });
  const reef = spot.breakType === 'reef' || Boolean(spot.reef);

  // Reasons not to rent, checked first and in this order.
  if (surf < R.tooSmall) return stop('none', 'too small for any board');
  if (reef && isNum(raw.tideFrac) && raw.tideFrac < spot.tide[0] - R.reefTideMiss) return stop('out', 'the tide is too low over the reef');
  const above = LEVELS.indexOf(spot.level) - LEVELS.indexOf(rider.level);
  if (above > 1) return stop('out', `this is an ${spot.level} spot`);
  if (surf > R.maxSurf[rider.level] * (above === 1 ? R.harderSpot : 1)) {
    return stop('out', above === 1 ? `too big for your level at an ${spot.level} ${reef ? 'reef' : 'spot'}` : 'too big for your level');
  }
  if (wind.score != null && wind.score < R.blownOut) return stop('none', wind.cls === 'offshore' ? 'the wind is too strong' : 'blown out by the wind');

  const context = { spot, rider, wind, period: raw.wavePeriod ?? 9 };
  const [, start, sizeWhy] = R.size.find(([upTo]) => surf < upTo);
  const fired = R.shifts.filter((s) => s.when(context));
  const longest = reef && surf >= R.reefFrom ? 2 : 0;
  const shortest = rider.level === 'advanced' ? 4 : 3; // shortboards only for advanced surfers
  const limit = (step) => clamp(step, longest, shortest);
  const sum = start + fired.reduce((t, s) => t + s.by, 0);
  const step = limit(Math.round(sum));
  // Soft tops for beginners, but never over reef. Others get the hard longboard.
  const keyAt = (i) => (i === 0 && rider.level === 'beginner' && !reef ? 'softLongboard' : LADDER[i]);
  const key = keyAt(step);
  const easier = step > longest ? keyAt(step - 1) : key === 'longboard' && !reef ? 'softLongboard' : null;

  const notes = [];
  if (longest && Math.round(sum) < longest) notes.push('long boards are hard to handle over reef');
  if (isNum(raw.tideFrac) && (raw.tideFrac < spot.tide[0] || raw.tideFrac > spot.tide[1])) {
    notes.push(`the tide is a bit ${raw.tideFrac < spot.tide[0] ? 'low' : 'high'} for this spot`);
  }
  if (above === 1) notes.push(`this spot is rated ${spot.level}, so ask a local first`);
  // The short reason names only the shifts that changed the answer; `rules` keeps them all.
  const decisive = fired.filter((s) => limit(Math.round(sum - s.by)) !== step);
  const say = (shifts) => [sizeWhy, ...shifts.map((s) => s.why), ...notes];
  return { key, pick: RENTALS[key], alt: easier && RENTALS[easier], why: say(decisive).join(', '), rules: say(fired) };
}

/**
 * One beach, one hour. `raw` holds consensus inputs:
 * waveHeight, waveMin, waveMax, wavePeriod, waveDir, defaultWaveHeight,
 * swellHeight, swellDir, swell2Height, swell2Dir, windSeaHeight, windSeaDir, windSpeed, windDir, windGust, tideFrac
 */
export function rateHour(spot, raw) {
  const wind = windQuality(spot, raw.windSpeed, raw.windDir, raw.windGust);
  const pf = periodFactor(raw.wavePeriod);
  const tide = tideFit(spot, raw.tideFrac);
  const out = { wind, periodFactor: pf, tideScore: tide, surf: null, score: null, stars: null };
  if (!isNum(raw.waveHeight)) return { ...out, surface: surfaceWord(wind), body: bodyScale(null), board: boardHint(spot, null, raw.tideFrac), rental: null };

  // Only the default model splits swell from wind waves reliably, so its split
  // is scaled to the all-model average total height.
  const split = isNum(raw.swellHeight) && isNum(raw.swellDir);
  const adjust = split && raw.defaultWaveHeight > 0.05 ? raw.waveHeight / raw.defaultWaveHeight : 1;
  const swell = split ? raw.swellHeight * adjust : raw.waveHeight;
  const swellDir = split ? raw.swellDir : raw.waveDir;
  const swell2 = split && isNum(raw.swell2Height) && isNum(raw.swell2Dir) ? raw.swell2Height * adjust : 0;
  const windSea = split && isNum(raw.windSeaHeight) ? raw.windSeaHeight * adjust : 0;
  const windSeaDir = isNum(raw.windSeaDir) ? raw.windSeaDir : raw.waveDir;

  const expSwell = exposure(spot, swellDir);
  const expSwell2 = swell2 ? exposure(spot, raw.swell2Dir) : 0;
  const expSea = exposure(spot, windSeaDir);
  // Wave energy goes with height squared, so the parts add as squares.
  const reaching = Math.hypot(swell * expSwell, swell2 * expSwell2, windSea * expSea * TUNING.windSeaWeight);
  const surf = reaching * pf;
  const rel = raw.waveHeight > 0 ? surf / raw.waveHeight : 0;

  const sizeScore = curve(TUNING.sizeCurve, surf);
  const periodScore = isNum(raw.wavePeriod) ? curve(TUNING.periodCurve, raw.wavePeriod) : 0.5;
  const periodMult = TUNING.periodFloor + (1 - TUNING.periodFloor) * periodScore;
  // Without wind there is no honest rating, only a height.
  const score = wind.score == null ? null : 5 * sizeScore * wind.score * periodMult * tide;

  return {
    ...out,
    swellUsed: swell,
    swellDirUsed: swellDir,
    swell2Used: swell2,
    expSwell2,
    // The swell that matters most at this beach, which may be the second one.
    mainDir: swell2 * expSwell2 > swell * expSwell ? raw.swell2Dir : swellDir,
    mainExposure: swell2 * expSwell2 > swell * expSwell ? expSwell2 : expSwell,
    windSeaUsed: windSea,
    modelAdjust: adjust,
    expSwell,
    expSea,
    reaching,
    surf,
    surfMin: raw.waveMin * rel,
    surfMax: raw.waveMax * rel,
    sizeScore,
    periodMult,
    score,
    stars: score == null ? null : Math.round(score * 2) / 2,
    surface: surfaceWord(wind),
    body: bodyScale(surf),
    board: boardHint(spot, surf, raw.tideFrac),
    rental: rentalPick(spot, { surf, wind, raw }),
  };
}

// ---------- API response to hours ----------

/** One variable for one model. Handles single-model responses, which have no suffix. */
function column(hourly, name, model) {
  const keys = [`${name}_${model}`, `${name}_marine_${model}`];
  if (model === 'best_match') keys.push(name);
  for (const k of keys) if (Array.isArray(hourly[k])) return hourly[k];
  return null;
}

/** {model: value} at index i, with models that returned nothing left out. */
function perModel(hourly, name, models, i) {
  const out = {};
  for (const m of models) {
    const v = column(hourly, name, m)?.[i];
    if (isNum(v)) out[m] = v;
  }
  return out;
}

const vals = Object.values;

export function buildForecast(spot, marine, weather) {
  const mh = marine.hourly;
  const wh = weather.hourly;
  const offset = marine.utc_offset_seconds;
  const windIndex = new Map(wh.time.map((t, i) => [t, i]));
  const tideCol = column(mh, 'sea_level_height_msl', 'best_match') || [];
  const tides = tideCol.filter(isNum);
  const tideMin = tides.length ? Math.min(...tides) : null;
  const tideMax = tides.length ? Math.max(...tides) : null;

  const daily = weather.daily || {};
  const riseCol = daily.sunrise_best_match || daily.sunrise || [];
  const setCol = daily.sunset_best_match || daily.sunset || [];
  const clock = (s) => (s ? Number(s.slice(11, 13)) + Number(s.slice(14, 16)) / 60 : null);
  const sun = new Map((daily.time || []).map((d, i) => [d, { rise: clock(riseCol[i]) ?? 6, set: clock(setCol[i]) ?? 18 }]));

  const one = (name, i) => {
    const v = column(mh, name, 'best_match')?.[i];
    return isNum(v) ? v : null;
  };

  const hours = mh.time.map((time, i) => {
    const w = windIndex.get(time);
    const models = {
      waveHeight: perModel(mh, 'wave_height', WAVE_MODELS, i),
      wavePeriod: perModel(mh, 'wave_period', WAVE_MODELS, i),
      waveDir: perModel(mh, 'wave_direction', WAVE_MODELS, i),
      windSpeed: w == null ? {} : perModel(wh, 'wind_speed_10m', WIND_MODELS, w),
      windDir: w == null ? {} : perModel(wh, 'wind_direction_10m', WIND_MODELS, w),
      windGust: w == null ? {} : perModel(wh, 'wind_gusts_10m', WIND_MODELS, w),
      rain: w == null ? {} : perModel(wh, 'precipitation', WIND_MODELS, w),
    };
    const heights = vals(models.waveHeight);
    const wind = windConsensus(models.windSpeed, models.windDir);
    const tide = isNum(tideCol[i]) ? tideCol[i] : null;
    const raw = {
      waveHeight: mean(heights),
      waveMin: heights.length ? Math.min(...heights) : null,
      waveMax: heights.length ? Math.max(...heights) : null,
      defaultWaveHeight: models.waveHeight.best_match ?? null,
      wavePeriod: mean(vals(models.wavePeriod)),
      waveDir: meanDirection(vals(models.waveDir)),
      swellHeight: one('swell_wave_height', i),
      swellDir: one('swell_wave_direction', i),
      swellPeriod: one('swell_wave_period', i),
      swellPeakPeriod: one('swell_wave_peak_period', i),
      swell2Height: one('secondary_swell_wave_height', i),
      swell2Dir: one('secondary_swell_wave_direction', i),
      swell2Period: one('secondary_swell_wave_period', i),
      windSeaHeight: one('wind_wave_height', i),
      windSeaDir: one('wind_wave_direction', i),
      windSpeed: wind.speed,
      windDir: wind.dir,
      windSplit: windSplit(spot, models.windSpeed, models.windDir),
      windGust: mean(vals(models.windGust)),
      rain: mean(vals(models.rain)),
      tide,
      tideFrac: tide != null && tideMax > tideMin ? (tide - tideMin) / (tideMax - tideMin) : null,
    };
    const date = time.slice(0, 10);
    const hour = Number(time.slice(11, 13));
    const s = sun.get(date) || { rise: 6, set: 18 };
    return {
      i, time, date, hour, raw, models,
      ts: Date.parse(`${time}:00Z`) - offset * 1000,
      sunrise: s.rise,
      sunset: s.set,
      daylight: hour + 0.5 >= s.rise && hour < s.set,
      ...rateHour(spot, raw),
    };
  });

  // Tide direction, from the neighbouring hours.
  hours.forEach((h, i) => {
    const a = hours[Math.max(0, i - 1)].raw.tide;
    const b = hours[Math.min(hours.length - 1, i + 1)].raw.tide;
    h.tideTrend = a == null || b == null ? '' : b > a ? 'rising' : 'falling';
  });

  const days = [...new Set(hours.map((h) => h.date))].map((date) => summariseDay(date, hours.filter((h) => h.date === date)));
  return { spot, hours, days, offset, tideMin, tideMax };
}

export function summariseBlock(hs) {
  const ok = hs.filter((h) => h.score != null);
  if (!ok.length) return null;
  const score = mean(ok.map((h) => h.score));
  const last = ok[ok.length - 1];
  return {
    from: ok[0].hour,
    to: last.hour + 1,
    startIndex: ok[0].i,
    score,
    stars: Math.round(score * 2) / 2,
    surf: mean(ok.map((h) => h.surf)),
  };
}

function summariseDay(date, hs) {
  const slice = (w) => summariseBlock(hs.filter((h) => h.hour >= w.from && h.hour < w.to));
  return { date, hours: hs, dawn: slice(WINDOWS.dawn), arvo: slice(WINDOWS.arvo), best: bestWindow(hs) };
}

/** Best 3-hour daylight block, stretched over neighbours that are nearly as good. `peakIndex` is its best hour. */
export function bestWindow(hs) {
  const day = hs.filter((h) => h.daylight && h.score != null);
  const peakOf = (block) => block.reduce((x, h) => (h.score > x.score ? h : x)).i;
  if (day.length < 3) return day.length ? { ...summariseBlock(day), peakIndex: peakOf(day) } : null;
  let at = 0;
  let top = -1;
  for (let i = 0; i + 3 <= day.length; i++) {
    const s = day[i].score + day[i + 1].score + day[i + 2].score;
    if (s > top + 1e-9) { top = s; at = i; }
  }
  let a = at;
  let b = at + 3;
  const floor = top / 3 - 0.4;
  while (a > 0 && day[a - 1].score >= floor) a--;
  while (b < day.length && day[b].score >= floor) b++;
  // Rated on the core three hours, so stretching never lowers the stars.
  const core = summariseBlock(day.slice(at, at + 3));
  return { ...summariseBlock(day.slice(a, b)), score: core.score, stars: core.stars, peakIndex: peakOf(day.slice(at, at + 3)) };
}

/** Index of the hour containing `nowMs`, or -1 when the data does not cover it. */
export function indexAt(fc, nowMs) {
  const i = fc.hours.findIndex((h) => nowMs >= h.ts && nowMs < h.ts + 3600e3);
  return i;
}

/** The hour to judge a beach by: now in daylight, otherwise the next first light. */
export function referenceIndex(fc, nowMs) {
  const now = Math.max(0, indexAt(fc, nowMs));
  for (let i = now; i < fc.hours.length; i++) if (fc.hours[i].daylight) return i;
  return now;
}

export function hourLabel(h) {
  const x = ((h % 24) + 24) % 24;
  return `${x % 12 || 12} ${x < 12 ? 'am' : 'pm'}`;
}

export function rangeLabel(from, to) {
  const same = from < 12 === to < 12;
  return same ? `${from % 12 || 12}-${hourLabel(to)}` : `${hourLabel(from)}-${hourLabel(to)}`;
}

/** Plain one-line verdict, looking ahead for the next wind change that day. */
export function verdict(fc, i) {
  const h = fc.hours[i];
  if (h.surf == null) return 'No wave data for this hour.';
  if (h.surf < 0.2) {
    return h.raw.waveHeight > 0.6 && h.mainExposure < 0.15
      ? 'Flat here. The swell is coming from an angle this beach is sheltered from.'
      : 'Flat. Nothing to ride.';
  }
  if (h.wind.cls === 'unknown') return `${h.body[0].toUpperCase()}${h.body.slice(1)}. No wind data, so no rating.`;
  let windText = h.wind.label;
  if (h.daylight) {
    for (let j = i + 1; j < fc.hours.length; j++) {
      const n = fc.hours[j];
      if (n.date !== h.date || !n.daylight || n.wind.cls === 'unknown') break;
      // Two hours running, so a single flicker does not count as a change.
      const n2 = fc.hours[j + 1];
      if (n.wind.eff >= TUNING.noticeableWind && n.wind.cls !== h.wind.cls && n2 && n2.wind.cls === n.wind.cls) {
        windText += `, turning ${n.wind.cls} around ${hourLabel(n.hour)}`;
        break;
      }
    }
  }
  return `${h.surface}, ${h.body}, ${windText}.`;
}

export function confidence(raw, count) {
  if (raw.waveHeight == null || count < 2) return 'single model';
  const spread = (raw.waveMax - raw.waveMin) / Math.max(raw.waveHeight, 0.3);
  return spread < 0.25 ? 'models agree' : spread < 0.5 ? 'models roughly agree' : 'models disagree';
}
