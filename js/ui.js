// Pages, routing and controls. All forecast numbers come from forecast.js.
import { RIDER, activeRegions, boardFor, regionById, spotById, spotsIn } from './spots.js';
import { fetchRegion, readCache, writeCache, isFresh, dataFor, wavePoint, windPoint } from './api.js';
import {
  buildForecast, indexAt, referenceIndex, verdict, confidence, compass, toFeet, hourLabel, rangeLabel,
  degreesOutside, MODEL_NAMES, isNum,
} from './forecast.js';
import { createSideView } from './anim-side.js';
import { createTopView } from './anim-top.js';

const app = document.getElementById('app');
const $ = (id) => document.getElementById(id);
const state = {
  data: {}, error: {}, loading: {}, // by region id
  spotId: null, // beach page on screen
  time: null, // chosen hour, kept as local time so it survives a data update
  calcOpen: false,
  cleanup: null,
};

// ---------- formatting ----------

const n1 = (v) => (isNum(v) ? v.toFixed(1) : '-');
const n0 = (v) => (isNum(v) ? String(Math.round(v)) : '-');
const metres = (v) => `${n1(v)} m`;
const feet = (v) => (isNum(v) ? `${toFeet(v).toFixed(1)} ft` : '-');
const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dayName = (d) => DAY[new Date(`${d}T00:00Z`).getUTCDay()];
const dayDate = (d) => `${Number(d.slice(8))} ${MONTH[Number(d.slice(5, 7)) - 1]}`;
const clockTime = (h) => {
  const m = Math.round(h * 60);
  return `${Math.floor(m / 60) % 12 || 12}:${String(m % 60).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
};
const level = (stars) => (stars == null ? 'x' : Math.min(4, Math.floor(stars)));
const badge = (stars) => `<span class="badge l${level(stars)}">${stars ?? '-'}</span>`;
const tag = (spot) => (spot.unverified ? '<span class="tag">Unverified spot data</span>' : '');

const STAR = 'M10 1.6l2.6 5.4 5.9.8-4.3 4.1 1 5.9L10 15l-5.2 2.8 1-5.9L1.5 7.8l5.9-.8z';
function stars(v) {
  const row = Array.from({ length: 5 }, (_, i) => `<path transform="translate(${i * 21} 0)" d="${STAR}"/>`).join('');
  return `<span class="stars" role="img" aria-label="${v ?? 'No'} out of 5 stars">
    <svg viewBox="0 0 104 20" class="off" aria-hidden="true">${row}</svg>
    <span class="on" style="width:${((v ?? 0) / 5) * 100}%"><svg viewBox="0 0 104 20" aria-hidden="true">${row}</svg></span></span>`;
}

/** Arrow pointing the way the wind is blowing. */
const arrow = (from) => (isNum(from)
  ? `<svg class="arrow" viewBox="0 0 20 20" aria-hidden="true" style="transform:rotate(${Math.round(from + 180)}deg)"><path d="M10 18V3M4.5 8.5L10 3l5.5 5.5"/></svg>`
  : '');
const windText = (h) => (isNum(h.raw.windSpeed) ? `${arrow(h.raw.windDir)}${compass(h.raw.windDir)} ${n0(h.raw.windSpeed)} kn` : '-');

const windSide = (h) => (h.wind.cls === 'unknown' ? 'no wind data' : h.wind.cls);

function stamp(region) {
  const d = state.data[region.id];
  if (!d) return '';
  // Shown in the region's own time, like every other time in the app.
  const inRegion = (ms) => {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: region.timezone, day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(ms);
    const p = Object.fromEntries(parts.map((x) => [x.type, x.value]));
    return { time: `${p.hour}:${p.minute}`, date: `${Number(p.day)} ${MONTH[Number(p.month) - 1]}` };
  };
  const then = inRegion(d.fetchedAt);
  const at = `${then.time} ${region.name} time${then.date === inRegion(Date.now()).date ? '' : ` on ${then.date}`}`;
  const failed = state.error[region.id];
  const busy = state.loading[region.id];
  return `<p class="stamp${failed ? ' warn' : ''}" role="status">${failed ? 'Could not update. Showing data' : 'Data'} from ${at}
    <button type="button" data-act="refresh"${busy ? ' disabled' : ''}>${busy ? 'Updating' : 'Update'}</button></p>`;
}

// ---------- data ----------

const forecasts = new Map(); // spot id -> { source, fc }
function forecastFor(spot) {
  const region = regionById(spot.region);
  const source = state.data[region.id];
  const hit = forecasts.get(spot.id);
  if (hit?.source === source) return hit.fc;
  const { marine, weather } = dataFor(source, region, spot);
  const fc = buildForecast(spot, marine, weather);
  forecasts.set(spot.id, { source, fc });
  return fc;
}

async function load(region, force = false) {
  const id = region.id;
  const spots = spotsIn(id);
  state.data[id] ??= readCache(region, spots);
  if (state.loading[id] || (!force && state.data[id] && isFresh(state.data[id]))) return;
  state.loading[id] = true;
  state.error[id] = null;
  const line = app.querySelector('.stamp');
  if (line && state.data[id]) line.outerHTML = stamp(region);
  try {
    const data = await fetchRegion(region, spots);
    state.data[id] = data;
    writeCache(region, data);
  } catch (err) {
    console.warn('Forecast update failed', err);
    state.error[id] = err;
  }
  state.loading[id] = false;
  if (route().region.id === id) render();
}

// ---------- routing ----------

const LAST_REGION = 'surf-forecast:last-region';
function lastRegion() {
  try { return localStorage.getItem(LAST_REGION); } catch { return null; }
}
function rememberRegion(id) {
  try { localStorage.setItem(LAST_REGION, id); } catch { /* storage off: the first tab stays the default */ }
}

function route() {
  const id = location.hash.slice(1);
  const spot = spotById(id);
  if (spot) return { spot, region: regionById(spot.region) };
  const regions = activeRegions();
  const picked = regions.find((r) => `region-${r.id}` === id);
  if (picked) rememberRegion(picked.id);
  return { region: picked || regions.find((r) => r.id === lastRegion()) || regions[0] };
}

function render() {
  const { spot, region } = route();
  state.cleanup?.();
  state.cleanup = null;
  if (state.spotId !== (spot?.id ?? null)) {
    state.spotId = spot?.id ?? null;
    state.time = null;
    state.calcOpen = false;
  }
  document.title = spot ? `${spot.name} surf forecast` : `${region.name} surf forecast`;

  if (!state.data[region.id]) {
    app.innerHTML = state.error[region.id]
      ? `<section class="empty"><h1>${region.name} surf</h1><p>The forecast did not load, and there is no saved copy on this device yet. Check your signal and try again.</p><button type="button" class="big" data-act="refresh">Try again</button></section>`
      : `<p class="loading">Loading the ${region.name} forecast</p>`;
    return;
  }
  if (indexAt(forecastFor(spot || spotsIn(region.id)[0]), Date.now()) < 0) {
    app.innerHTML = `<section class="empty"><h1>${region.name} surf</h1>${stamp(region)}<p>The saved forecast is too old to use. Connect to the internet and update.</p></section>`;
    return;
  }
  if (spot) renderSpot(spot, region);
  else renderHome(region);
}

// ---------- home ----------

function renderHome(region) {
  const now = Date.now();
  const rows = spotsIn(region.id).map((spot) => {
    const fc = forecastFor(spot);
    const h = fc.hours[referenceIndex(fc, now)];
    return { spot, fc, h, day: fc.days.find((d) => d.date === h.date) };
  });
  rows.sort((a, b) => Boolean(a.spot.unverified) - Boolean(b.spot.unverified)
    || (b.h.score ?? -1) - (a.h.score ?? -1)
    || (b.day.best?.score ?? 0) - (a.day.best?.score ?? 0));
  const { fc, h } = rows[0];
  const when = h.i === indexAt(fc, now) ? 'Right now' : `First light, ${dayName(h.date)} ${hourLabel(h.hour)}`;

  app.innerHTML = `
    <header class="top"><h1>${region.name} surf</h1>${stamp(region)}</header>
    <nav class="tabs" aria-label="Region">${activeRegions().map((r) =>
      `<a href="#region-${r.id}"${r.id === region.id ? ' aria-current="page"' : ''}>${r.name}</a>`).join('')}</nav>
    <p class="when"><strong>${when}</strong>, best beach first</p>
    <ol class="cards">${rows.map(card).join('')}</ol>
    <p class="foot">Forecast from public wave and wind models. Check the water yourself before paddling out.</p>`;
}

function card({ spot, fc, h, day }) {
  const { best } = day;
  const rent = regionById(spot.region).rents ? `<span>${rentShort(h.rental)}</span>` : '';
  const bars = day.hours.filter((x) => x.daylight).map((x) =>
    `<i class="l${level(x.stars)}${x === h ? ' here' : ''}" style="height:${8 + (x.score ?? 0) * 5.5}px"></i>`).join('');
  return `<li><a class="card" href="#${spot.id}">
    <div class="card-head"><h2>${spot.name}</h2>${stars(h.stars)}</div>
    ${tag(spot)}
    <div class="card-main">
      <p class="height">${n1(h.surf)}<small> m</small></p>
      <p class="facts"><span>${feet(h.surf)}, ${h.body}</span><span>${h.wind.cls === 'unknown' ? 'No wind data' : `${windText(h)}, ${h.wind.cls}`}</span>${rent}</p>
    </div>
    <p class="verdict">${verdict(fc, h.i)}</p>
    <div class="bars" aria-hidden="true">${bars}</div>
    <p class="best">${best && best.stars >= 1 ? `Best ${rangeLabel(best.from, best.to)}, ${best.stars} ${best.stars === 1 ? 'star' : 'stars'}` : `No good window ${dayName(day.date)}`}</p>
  </a></li>`;
}

// ---------- beach page ----------

function renderSpot(spot, region) {
  const fc = forecastFor(spot);
  const nowIndex = indexAt(fc, Date.now());
  const today = fc.hours[nowIndex].date;
  const days = fc.days.filter((d) => d.date >= today).slice(0, 7);
  const dayOf = (h) => fc.days.find((d) => d.date === h.date);
  const kept = fc.hours.find((h) => h.time === state.time && h.date >= today);
  let current = kept || fc.hours[referenceIndex(fc, Date.now())];
  const type = spot.breakType[0].toUpperCase() + spot.breakType.slice(1);

  app.innerHTML = `
    <header class="top spot-top">
      <a class="back" href="#region-${region.id}">${region.name} beaches</a>
      <h1>${spot.name}</h1>
      ${tag(spot)}
      <p class="about">${type} break facing ${compass(spot.facingDeg)}. ${spot.notes}</p>
      ${stamp(region)}
    </header>
    <section class="now" id="now"></section>
    <div class="views">
      <figure><canvas id="side" role="img" aria-label="Side view of the waves at the chosen hour"></canvas><figcaption id="side-cap"></figcaption></figure>
      <figure><canvas id="map" role="img" aria-label="Map of swell and wind at the chosen hour"></canvas><figcaption id="map-cap"></figcaption></figure>
    </div>
    <section><h2>Next 7 days</h2><div class="days" id="days">${days.map((d) => dayRow(d, fc, region)).join('')}</div></section>
    <section><h2>Tide <span id="tide-day"></span></h2><div id="tide"></div></section>
    <section><h2>Hour by hour <span id="table-day"></span></h2><div id="hourly"></div></section>
    <details id="calc"${state.calcOpen ? ' open' : ''}><summary>How this is calculated</summary><div id="calc-body"></div></details>
    <div class="scrub" role="group" aria-label="Choose the hour">
      <div class="scrub-line"><output id="scrub-out" for="scrub"></output><button type="button" id="to-now">Now</button></div>
      <div class="track"><div class="tint" id="tint" aria-hidden="true"></div>
      <input id="scrub" type="range" min="0" max="23" step="1" aria-label="Hour of the day"></div>
    </div>`;

  const side = createSideView($('side'), spot);
  const map = createTopView($('map'), spot);
  const slider = $('scrub');
  const tideMid = isNum(fc.tideMin) ? (fc.tideMin + fc.tideMax) / 2 : null;
  let shownDate = null;

  const showDay = (day) => {
    const label = day.date === today ? 'today' : `${dayName(day.date)} ${dayDate(day.date)}`;
    $('tide-day').textContent = label;
    $('table-day').textContent = label;
    $('hourly').innerHTML = hourTable(day);
    $('tint').innerHTML = day.hours.map((x) => `<i class="${x.daylight ? `l${level(x.stars)}` : 'dark'}"></i>`).join('');
    slider.max = day.hours.length - 1;
    for (const b of $('days').children) b.setAttribute('aria-pressed', b.dataset.date === day.date);
  };

  const show = (h) => {
    current = h;
    state.time = h.time;
    const day = dayOf(h);
    if (shownDate !== h.date) { shownDate = h.date; showDay(day); }
    slider.value = day.hours.indexOf(h);
    slider.setAttribute('aria-valuetext', `${hourLabel(h.hour)}, ${h.stars ?? 'no'} stars, ${verdict(fc, h.i)}`);
    $('scrub-out').innerHTML = `<b>${dayName(h.date)} ${hourLabel(h.hour)}</b> ${badge(h.stars)} ${metres(h.surf)}, ${windSide(h)}`;
    $('now').innerHTML = nowPanel(fc, h, h.i === nowIndex, region);
    const swellDir = h.mainDir ?? h.raw.waveDir;
    // Where boards are rented, the surfer rides the pick.
    const drawn = region.rents && canRent(h.rental) ? h.rental.pick : null;
    $('side-cap').textContent = isNum(h.surf)
      ? `${metres(h.surf)} waves, one every ${n0(h.raw.wavePeriod)} seconds, shown at double speed. The person is ${RIDER.heightM} m and the board is a ${drawn ? drawn.label : boardFor(spot).short}.`
      : 'No wave data for this hour.';
    $('map-cap').textContent = `Swell lines come from ${compass(swellDir)} (${n0(swellDir)}°). ${h.wind.cls === 'unknown' ? 'There is no wind data for this hour.' : `The pink arrow is the wind, from ${compass(h.raw.windDir)} at ${n0(h.raw.windSpeed)} kn.`} The pink fan shows swell directions that reach the beach directly.`;
    $('tide').innerHTML = tideChart(fc, day, h);
    for (const r of $('hourly').querySelectorAll('tr[data-i]')) r.classList.toggle('sel', Number(r.dataset.i) === h.i);
    $('calc-body').innerHTML = calcPanel(spot, region, h);
    side.set(h, tideMid, drawn?.lengthM);
    map.set(h);
  };

  slider.addEventListener('input', () => show(dayOf(current).hours[Number(slider.value)]));
  $('to-now').addEventListener('click', () => show(fc.hours[nowIndex]));
  $('calc').addEventListener('toggle', (e) => { state.calcOpen = e.target.open; });
  $('days').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const day = fc.days.find((d) => d.date === b.dataset.date);
    show(day.best ? fc.hours[day.best.peakIndex] : day.hours[Math.min(8, day.hours.length - 1)]);
  });
  $('hourly').addEventListener('click', (e) => {
    const r = e.target.closest('tr[data-i]');
    if (r) show(fc.hours[Number(r.dataset.i)]);
  });
  show(current);
  state.cleanup = () => { side.stop(); map.stop(); };
}

const canRent = (rental) => Boolean(rental?.pick.lengthM);
const rentShort = (rental) => (rental ? `${canRent(rental) ? 'Rent: ' : ''}${rental.pick.short}` : '');
const sentence = (s) => `${s[0].toUpperCase()}${s.slice(1)}.`;

/** One board line leads: the rental pick where boards are rented, the own board elsewhere. */
function boardLines(h, region) {
  const r = h.rental;
  if (!region.rents || !r) {
    const second = r ? `<p class="sub rent-why">${canRent(r) ? `If renting: ${r.pick.label}` : `Renting: ${r.pick.label.toLowerCase()}, ${r.why}`}.</p>` : '';
    return `<p class="board b-${h.board.fit}">${h.board.text}</p>${second}`;
  }
  const fit = canRent(r) ? 'yes' : r.key === 'out' ? 'no' : 'maybe';
  return `<p class="board b-${fit}">${canRent(r) ? `Rent: <b>${r.pick.label}</b>` : `<b>${r.pick.label}</b>`}</p>
    <p class="sub rent-why">${sentence(r.why)}${r.alt ? ` Or a ${r.alt.label} if you want more waves.` : ''}</p>`;
}

function nowPanel(fc, h, isNow, region) {
  const r = h.raw;
  const count = Object.keys(h.models.waveHeight).length;
  return `
    <p class="now-when">${isNow ? 'Now' : `${dayName(h.date)} ${dayDate(h.date)}`}, ${hourLabel(h.hour)}${h.daylight ? '' : ' (dark)'}</p>
    <div class="now-main"><p class="height xl">${n1(h.surf)}<small> m</small></p>
      <div>${stars(h.stars)}<p class="body">${feet(h.surf)}, ${h.body}</p></div></div>
    <p class="lead">${verdict(fc, h.i)}</p>
    ${boardLines(h, region)}
    <dl class="facts-row">
      <div><dt>Wind</dt><dd>${windText(h)}</dd><dd class="sub">${h.wind.cls === 'unknown' ? 'no data' : `${h.wind.cls}, gusts ${n0(r.windGust)}`}</dd></div>
      <div><dt>Period</dt><dd>${n0(r.wavePeriod)} s</dd><dd class="sub">from ${compass(h.mainDir ?? r.waveDir)}</dd></div>
      <div><dt>Tide</dt><dd>${metres(r.tide)}</dd><dd class="sub">${h.tideTrend}</dd></div>
    </dl>
    <p class="range">Offshore ${metres(r.waveHeight)}, ${n1(r.waveMin)}-${n1(r.waveMax)} across ${count} models (${confidence(r, count)}). At the beach ${n1(h.surfMin)}-${n1(h.surfMax)} m.${r.windSplit ? ` Wind models disagree: ${splitText(r.windSplit)}.` : ''}</p>`;
}

const splitText = (split) => Object.entries(split).map(([cls, n]) => `${n} ${cls}`).join(', ');

function dayRow(d, fc, region) {
  const b = d.best;
  const worth = b && b.stars >= 1;
  const rental = b && fc.hours[b.peakIndex].rental;
  const rent = region.rents || !canRent(rental) ? rentShort(rental) : `If renting: ${rental.pick.short}`;
  const mini = (label, x) => `<span class="mini"><small>${label}</small>${badge(x?.stars)}</span>`;
  return `<button type="button" data-date="${d.date}" aria-pressed="false">
    <span><b>${dayName(d.date)}</b><small>${dayDate(d.date)}</small></span>
    <span class="d-best"><small>${worth ? 'Best' : 'Surf'}, ${metres(b?.surf)}</small><b>${worth ? rangeLabel(b.from, b.to) : '-'}</b></span>
    ${mini('Best', b)}${mini('6-9 am', d.dawn)}${mini('1-4 pm', d.arvo)}${rent ? `<small class="d-rent">${rent}</small>` : ''}
  </button>`;
}

function hourTable(day) {
  const rows = day.hours.filter((h) => h.daylight).map((h) => `<tr data-i="${h.i}">
    <th scope="row"><button type="button">${hourLabel(h.hour)}</button></th><td>${badge(h.stars)}</td>
    <td>${n1(h.surf)}<small class="wide"> (${feet(h.surf)})</small></td><td>${n0(h.raw.wavePeriod)}</td>
    <td>${arrow(h.raw.windDir)}${n0(h.raw.windSpeed)} <small>${compass(h.raw.windDir)}</small></td>
    <td>${n1(h.raw.tide)}</td><td>${n1(h.raw.rain)}</td></tr>`).join('');
  const head = [['Hour', ''], ['Stars', ''], ['Surf', 'm'], ['Period', 's'], ['Wind', 'kn'], ['Tide', 'm'], ['Rain', 'mm']]
    .map(([k, u]) => `<th scope="col">${k}<small>${u}</small></th>`).join('');
  return `<table><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table>`;
}

function tideChart(fc, day, h) {
  const pts = day.hours.filter((x) => isNum(x.raw.tide));
  if (pts.length < 2) return '<p>No tide data for this day.</p>';
  const W = 360, H = 116, L = 8, T = 26, B = 20;
  const lo = fc.tideMin, hi = Math.max(fc.tideMax, lo + 0.1);
  const x = (t) => L + (t / 23) * (W - 2 * L);
  const y = (v) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  const path = pts.map((p, i) => `${i ? 'L' : 'M'}${x(p.hour).toFixed(1)} ${y(p.raw.tide).toFixed(1)}`).join('');
  const turns = pts.filter((p, i) => {
    if (i === 0 || i === pts.length - 1) return false;
    const before = p.raw.tide - pts[i - 1].raw.tide;
    return before !== 0 && before * (pts[i + 1].raw.tide - p.raw.tide) <= 0;
  });
  const anchor = (hr) => (hr < 3 ? 'start' : hr > 20 ? 'end' : 'middle');
  const [bandLo, bandHi] = fc.spot.tide.map((q) => lo + q * (hi - lo));
  const picky = fc.spot.tideCare > 0;
  const night = (from, to) => `<rect class="t-night" x="${from}" width="${Math.max(0, to - from)}" y="${T - 6}" height="${H - T - B + 6}"/>`;
  return `<svg class="tide" viewBox="0 0 ${W} ${H}" role="img" aria-label="Tide through the day: ${turns.map((p) => `${n1(p.raw.tide)} metres at ${hourLabel(p.hour)}`).join(', ')}">
    ${picky ? `<rect class="t-band" x="${L}" width="${W - 2 * L}" y="${y(bandHi)}" height="${y(bandLo) - y(bandHi)}"/>` : ''}
    ${night(L, x(h.sunrise))}${night(x(h.sunset), W - L)}
    <path class="t-line" d="${path}"/>
    ${turns.map((p) => {
      const high = p.raw.tide > (lo + hi) / 2;
      return `<text x="${x(p.hour)}" y="${y(p.raw.tide) + (high ? -7 : 14)}" text-anchor="${anchor(p.hour)}">${n1(p.raw.tide)} m</text>`;
    }).join('')}
    ${[0, 6, 12, 18].map((t) => `<text class="t-ax" x="${x(t)}" y="${H - 4}" text-anchor="${t ? 'middle' : 'start'}">${hourLabel(t)}</text>`).join('')}
    ${isNum(h.raw.tide) ? `<line class="t-now" x1="${x(h.hour)}" x2="${x(h.hour)}" y1="${T - 6}" y2="${H - B}"/><circle class="t-dot" cx="${x(h.hour)}" cy="${y(h.raw.tide)}" r="5"/>` : ''}
  </svg><p class="sub">Sunrise ${clockTime(h.sunrise)}, sunset ${clockTime(h.sunset)}. ${picky ? 'The tinted band is the tide this spot prefers.' : 'This spot works on all tides.'}</p>`;
}

function calcPanel(spot, region, h) {
  const r = h.raw;
  const m = h.models;
  const list = (obj, fmt) => Object.entries(obj).map(([k, v]) => `${MODEL_NAMES[k]} ${fmt(v)}`).join(', ') || 'none';
  const wave = wavePoint(region, spot);
  const wind = windPoint(spot);
  const board = boardFor(spot);
  const pct = (v) => `${Math.round((v ?? 0) * 100)}%`;
  const row = (k, v) => `<div><dt>${k}</dt><dd>${v}</dd></div>`;
  const out = h.surf == null ? 0 : degreesOutside(spot, h.swellDirUsed);
  const [from, to] = spot.swellWindow;
  const reach = out === 0
    ? `The beach faces ${n0(spot.facingDeg)}° and the swell is from ${n0(h.swellDirUsed)}°, inside the ${from}° to ${to}° that gets in directly`
    : `The swell is from ${n0(h.swellDirUsed)}°, which is ${n0(out)}° outside the ${from}° to ${to}° that gets in directly. ${h.expSwell > 0 ? 'It wraps around the headland, reduced' : 'That is too far round to reach the beach'}`;
  const split = isNum(r.swellHeight) && isNum(r.swellDir);
  return `
    <p>These numbers are for ${dayName(h.date)} ${dayDate(h.date)}, ${hourLabel(h.hour)}. Move the hour slider and they follow.</p>
    <h3>1. What the models say, offshore</h3>
    <dl>
      ${row('Wave height', `<b>${n1(r.waveHeight)} m</b>, ${n1(r.waveMin)}-${n1(r.waveMax)} across models<br><small>${list(m.waveHeight, metres)}</small>`)}
      ${row('Period', `<b>${n1(r.wavePeriod)} s</b><br><small>${list(m.wavePeriod, (v) => `${n1(v)} s`)}</small>`)}
      ${row('Wave direction', `<b>${compass(r.waveDir)} ${n0(r.waveDir)}°</b><br><small>${list(m.waveDir, (v) => `${n0(v)}°`)}</small>`)}
      ${row('Swell part', split ? `${metres(r.swellHeight)} from ${compass(r.swellDir)} ${n0(r.swellDir)}°, period ${n1(r.swellPeriod)} s` : 'not given, so the total is used')}
      ${isNum(r.swell2Height) ? row('Second swell', `${metres(r.swell2Height)} from ${compass(r.swell2Dir)} ${n0(r.swell2Dir)}°, period ${n1(r.swell2Period)} s`) : ''}
      ${row('Wind-wave part', `${metres(r.windSeaHeight)} from ${compass(r.windSeaDir)}`)}
      ${row('Wind', `<b>${n1(r.windSpeed)} kn from ${compass(r.windDir)}</b>, gusts ${n1(r.windGust)}<br><small>${Object.keys(m.windSpeed).map((k) => `${MODEL_NAMES[k]} ${n1(m.windSpeed[k])} kn ${compass(m.windDir[k])}`).join(', ') || 'none'}</small>`)}
    </dl>
    ${h.surf == null ? '' : `<h3>2. Surf height at the beach</h3>
    <dl>
      ${row('Swell, all-model level', split ? `${r.swellHeight.toFixed(2)} m x ${h.modelAdjust.toFixed(2)} = ${h.swellUsed.toFixed(2)} m` : `${h.swellUsed.toFixed(2)} m`)}
      ${row('Reaches the beach', `${pct(h.expSwell)}. ${reach}`)}
      ${h.swell2Used > 0 ? row('Second swell', `${h.swell2Used.toFixed(2)} m, of which ${pct(h.expSwell2)} reaches the beach`) : ''}
      ${row('All swell, plus wind waves at half', `${h.reaching.toFixed(2)} m`)}
      ${row('Period factor', `x ${h.periodFactor.toFixed(2)}, the square root of period / 10`)}
      ${row('Surf height', `<b>${h.surf.toFixed(2)} m</b> (${feet(h.surf)}), ${n1(h.surfMin)}-${n1(h.surfMax)} m across models`)}
    </dl>
    <h3>3. Star rating</h3>
    <dl>
      ${row('Size', pct(h.sizeScore))}
      ${row('Wind', h.score == null ? 'no wind data' : `${pct(h.wind.score)}, ${h.wind.label}${r.windSplit ? ` (models disagree: ${splitText(r.windSplit)})` : ''}`)}
      ${row('Period', pct(h.periodMult))}
      ${row('Tide', pct(h.tideScore))}
      ${row('Stars', h.score == null ? 'not rated without wind' : `5 x the four above = ${h.score.toFixed(2)}, shown as <b>${h.stars}</b>`)}
    </dl>`}
    <h3>${h.surf == null ? 2 : 4}. Board</h3>
    <dl>
      ${region.rents ? '' : row(board.label, `Suits ${n1(board.goodFrom)}-${n1(board.goodTo)} m, too big above ${n1(board.tooBig)} m. The hint also looks at tide, reef and how steep the spot is. It does not change the stars`)}
      ${h.rental ? row('Rental pick', `<b>${h.rental.pick.label}</b>. Rules that applied: ${h.rental.rules.join('; ')}`) : ''}
    </dl>
    <p>Size gets full marks from about 1.1 to 1.9 m. Onshore wind costs little when light and turns the surface choppy at about 10 kn. Offshore wind stays clean up to about 15 kn. A quarter of the gust excess is added to the wind speed. Wind direction is averaged so that a strong model counts for more than a nearly calm one.</p>
    <p>The rating was calibrated against a surfed morning at Sabang. Surf height is an estimate. Sandbanks, reefs and wave shadows close to shore are not in the models, and the swell directions that reach each beach were worked out from the shape of the coast.</p>
    <p>Data comes from <a href="https://open-meteo.com/">Open-Meteo</a>, with waves and tide read offshore at ${wave.lat}, ${wave.lon} and wind at ${wind.lat}, ${wind.lon}. Tide is height against mean sea level from a coarse ocean model, so do not use it for navigation.</p>`;
}

// ---------- start ----------

const refresh = () => load(route().region);
app.addEventListener('click', (e) => {
  if (e.target.closest('[data-act="refresh"]')) load(route().region, true);
});
window.addEventListener('hashchange', () => { refresh(); render(); window.scrollTo(0, 0); });
window.addEventListener('online', refresh);
document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
refresh();
render();
