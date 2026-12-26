// Side-on view: open sea on the left, beach on the right. Vertical distances
// (wave, surfer, board, tide) are to one scale; horizontal ones are squeezed.
import { startLoop, rand, lerp, smooth } from './canvas-loop.js';
import { RIDER, boardFor } from './spots.js';

const SPEEDUP = 2; // shown in the caption: waves pass at twice real speed
const DRY = 0.86; // where the mean water line meets the sand, as a share of the width

// ---------- wave shapes ----------
// A wave is drawn by blending between these outlines as it moves in. Points
// run from the back of the wave, over the crest, to the flat water in front.
// y is in wave heights. x of the first four points and the last one is a share
// of the room to the neighbouring wave; the others are in wave heights.
const BACK = [-1, -0.68, -0.4, -0.18];
const shape = (backY, front) => ({ backY, front });
const SWELL = shape([0, 0.1, 0.4, 0.82], [[0, 1], [0.22, 0.97], [0.42, 0.88], [0.58, 0.77], [0.74, 0.64], [0.95, 0.44], [1.15, 0.24], [1.4, 0.07]]);
const STEEP = shape([0, 0.12, 0.42, 0.82], [[0, 1], [0.13, 1], [0.24, 0.94], [0.3, 0.82], [0.35, 0.66], [0.46, 0.38], [0.68, 0.12], [1.05, -0.04]]);
const CURL = shape([0, 0.12, 0.42, 0.82], [[0.05, 1], [0.48, 0.95], [0.86, 0.56], [0.62, 0.74], [0.3, 0.76], [0.1, 0.42], [0.28, 0.08], [0.8, -0.05]]);
const PITCH = shape([0, 0.12, 0.4, 0.74], [[0.1, 0.9], [0.62, 0.82], [1.1, 0.12], [0.86, 0.46], [0.5, 0.6], [0.26, 0.36], [0.4, 0.06], [0.85, -0.04]]);
const WHITE = shape([0, 0.06, 0.18, 0.36], [[0.1, 0.52], [0.4, 0.56], [0.7, 0.5], [0.86, 0.4], [0.98, 0.3], [1.08, 0.2], [1.16, 0.1], [1.35, 0]]);
// [distance past the break point as a share of the width, outline]
const STAGES = [[-0.26, SWELL], [-0.09, STEEP], [0.03, CURL], [0.13, PITCH], [0.24, WHITE]];

const blend = (a, b, t) => shape(
  a.backY.map((v, i) => lerp(v, b.backY[i], t)),
  a.front.map(([x, y], i) => [lerp(x, b.front[i][0], t), lerp(y, b.front[i][1], t)]),
);

function shapeAt(b, crumble) {
  let k = 0;
  while (k < STAGES.length - 1 && b > STAGES[k + 1][0]) k++;
  if (k === STAGES.length - 1) return WHITE;
  const s = blend(STAGES[k][1], STAGES[k + 1][1], smooth(STAGES[k][0], STAGES[k + 1][0], b));
  if (crumble <= 0 || b < -0.09) return s;
  // Onshore wind pushes the top over early, so the wave spills and never throws.
  return blend(s, blend(STEEP, WHITE, smooth(-0.09, 0.24, b)), crumble * 0.85);
}

/** Smooth line through points (Catmull-Rom), `n` steps per segment. */
function spline(pts, n) {
  const out = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
    for (let j = 0; j < n; j++) {
      const t = j / n, t2 = t * t, t3 = t2 * t;
      out.push([0, 1].map((d) => 0.5 * (2 * p1[d] + (p2[d] - p0[d]) * t
        + (2 * p0[d] - 5 * p1[d] + 4 * p2[d] - p3[d]) * t2 + (3 * p1[d] - p0[d] - 3 * p2[d] + p3[d]) * t3)));
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}

// ---------- colour ----------

const SKIES = { // [top, bottom, light on the water 0..1]
  night: [[10, 20, 44], [30, 48, 82], 0.32],
  dawn: [[118, 152, 190], [250, 205, 168], 0.8],
  day: [[96, 172, 214], [212, 236, 242], 1],
};
const mix = (a, b, t) => a.map((v, i) => Math.round(lerp(v, b[i], t)));
const rgb = (c, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;

function skyFor(s) {
  const mid = s.hour + 0.5;
  const inside = Math.min(mid - s.sunrise, s.sunset - mid);
  const [a, b, t] = inside < 0
    ? [SKIES.night, SKIES.dawn, smooth(-1.2, 0, inside)]
    : [SKIES.dawn, SKIES.day, smooth(0.3, 2.2, inside)];
  return { top: mix(a[0], b[0], t), low: mix(a[1], b[1], t), light: lerp(a[2], b[2], t) };
}

// ---------- the view ----------

export function createSideView(canvas, spot) {
  let target = null;
  let cur = null;
  let phase = 0; // waves gone past since the start
  let clock = 0;
  const reef = spot.breakType === 'reef';

  // Water depth below mean tide in metres at u (0..1); negative is dry land.
  const depthAt = (u, deep) => {
    if (u >= DRY) return (-(u - DRY) / (1 - DRY)) * 0.8;
    if (!reef) return deep * (1 - (u / DRY) ** 1.6);
    const shelf = 1.2;
    if (u < 0.6) return lerp(deep, shelf, smooth(0.2, 0.42, u));
    return shelf * (1 - smooth(0.62, DRY, u));
  };

  function frame(ctx, { w, h, dt, still }) {
    if (!target) return;
    const ease = still || !cur ? 1 : 1 - Math.exp(-dt * 6);
    cur = cur
      ? Object.fromEntries(Object.entries(target).map(([k, v]) => [k, lerp(cur[k], v, ease)]))
      : { ...target };
    const s = cur;
    const { boardM } = s;
    const H = s.surf;
    const deep = Math.max(1.8, H * 1.35);
    const scale = h / (deep + 0.3 + Math.max(2.75, H * 1.2 + 1.2)); // pixels per metre
    const meanY = h - (deep + 0.3) * scale;
    const seaY = meanY - s.tide * scale;
    const spacing = Math.max(w * 0.05 * s.period, H * scale * 1.9);
    clock += dt;
    if (still) clock = 1.3;

    const depth = (x) => depthAt(x / w, deep) + s.tide;
    // Waves break where the water is about 1.3 times as deep as they are high.
    let breakX = w * 0.52;
    for (let u = 0.42; u < 0.52; u += 0.005) if (depth(u * w) <= H / 0.78) { breakX = u * w; break; }
    let shoreX = w;
    for (let u = 0.5; u <= 1; u += 0.005) if (depth(u * w) <= 0) { shoreX = u * w; break; }
    phase = still ? (breakX + w * 0.05) / spacing : phase + (dt * SPEEDUP) / s.period;

    const on = Math.max(0, s.on);
    const off = Math.max(0, -s.on);
    const chop = Math.min(0.15, on * 0.0085 + s.cross * 0.003) * scale; // pixels
    const crumble = smooth(4, 13, on);

    const sky = skyFor(s);
    const lit = (c) => rgb(mix([8, 22, 44], c, sky.light));
    const white = (a) => rgb(mix([130, 150, 176], [255, 255, 255], sky.light), a);
    const dot = (x, y, r) => { ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); };
    const stroke = (pts) => {
      ctx.beginPath();
      pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.stroke();
    };

    const g = ctx.createLinearGradient(0, 0, 0, seaY);
    g.addColorStop(0, rgb(sky.top));
    g.addColorStop(1, rgb(sky.low));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    drawWind(ctx, w, seaY - (H + 0.4) * scale, s, clock);

    // Ripples, plus short pointed chop when the wind is onshore.
    const ripple = (x) => {
      const wet = smooth(-0.05, 0.5, depth(x));
      const peak = (v) => 1 - 2 * Math.abs(Math.sin(v)); // sharp tops, round troughs
      const rough = 0.6 * peak(x * 0.135 + clock * 2.1) + 0.45 * peak(x * 0.23 - clock * 2.9) + 0.25 * peak(x * 0.41 + clock * 4);
      return wet * (chop * rough + 0.02 * scale * Math.sin(x * 0.06 + clock));
    };

    // ----- waves in view, back of the set first -----
    const waves = [];
    const first = Math.floor(phase);
    for (let k = -1; k * spacing < w + spacing; k++) {
      const x = (k + phase - first) * spacing;
      const b = (x - breakX) / w;
      const run = Math.max(0, (x - breakX - w * 0.24) / Math.max(30, shoreX - breakX - w * 0.24));
      if (run >= 1) continue;
      const A = H * scale * (b < -0.09 ? lerp(0.62, 1, smooth(-0.5, -0.09, b)) : 1) * lerp(1, 0.25, run) * (1 - smooth(0.8, 1, run));
      const unit = Math.min(A, (spacing * 0.5) / 1.42);
      const sh = shapeAt(b, crumble);
      const at = ([px, py]) => [x + px * unit, seaY - py * A];
      const front = sh.front.map(at);
      const outline = spline([
        ...BACK.map((q, i) => [x + q * spacing * 0.48, seaY - sh.backY[i] * A]),
        ...front,
        [x + spacing * 0.51, seaY],
      ], 9);
      waves.push({
        id: k - first, x, b, A, unit, at, front, outline,
        foam: smooth(lerp(0.1, -0.12, crumble), lerp(0.24, 0.12, crumble), b),
        hollow: smooth(-0.05, 0.03, b) * (1 - smooth(0.16, 0.23, b)) * (1 - crumble),
        fade: 1 - smooth(0.7, 1, run),
      });
    }

    const line = [];
    let edge = -40;
    const flatTo = (x) => { for (; edge < x; edge += 3) line.push([edge, seaY]); };
    for (const wv of waves) {
      flatTo(wv.outline[0][0]);
      line.push(...wv.outline);
      edge = wv.outline[wv.outline.length - 1][0] + 3;
    }
    flatTo(Math.min(w, shoreX) + 30);
    for (const p of line) p[1] -= ripple(p[0]);

    // ----- water -----
    // The hollow under the lip: the wall of the wave seen further along.
    for (const wv of waves) {
      if (wv.hollow <= 0.02) continue;
      const wall = wv.front.slice(2);
      ctx.beginPath();
      wall.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.closePath();
      ctx.globalAlpha = wv.hollow;
      ctx.fillStyle = lit([8, 82, 104]);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    const water = ctx.createLinearGradient(0, seaY - H * scale, 0, h);
    water.addColorStop(0, lit([112, 210, 200]));
    water.addColorStop(0.3, lit([28, 146, 160]));
    water.addColorStop(1, lit([10, 72, 104]));
    ctx.beginPath();
    ctx.moveTo(-40, h);
    for (const [x, y] of line) ctx.lineTo(x, y);
    ctx.lineTo(line[line.length - 1][0], h);
    ctx.closePath();
    ctx.fillStyle = water;
    ctx.fill();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.lineWidth = 2;
    ctx.strokeStyle = white(0.7);
    stroke(line);

    // Streaks of water being drawn up the face into the lip.
    for (const wv of waves) {
      const steep = smooth(-0.16, -0.05, wv.b) * (1 - wv.foam);
      if (steep <= 0.02 || wv.A < 12) continue;
      ctx.lineWidth = 1.3;
      ctx.strokeStyle = white(0.42 * steep);
      for (let j = 1; j <= 4; j++) {
        const pts = [[0.62, 0.1], [0.42, 0.24], [0.27, 0.46], [0.2, 0.7], [0.24, 0.88]]
          .map(([px, py]) => wv.at([px - 0.2 * j - 0.05 * wv.hollow, py * (1 - 0.13 * j)]));
        stroke(spline(pts, 5));
      }
    }

    // Whitecaps on the chop.
    const caps = Math.round(smooth(6, 16, on + s.cross * 0.4) * 22);
    ctx.strokeStyle = white(0.85);
    ctx.lineWidth = 2.2;
    for (let j = 0; j < caps; j++) {
      const life = (clock * 0.6 + rand(j)) % 1;
      const p = line[Math.floor(rand(j + 40) * line.length * 0.85)];
      const len = 3 + 9 * Math.sin(life * Math.PI);
      stroke([[p[0] - len / 2, p[1] + 1], [p[0] + len / 2, p[1] + 2.5]]);
    }

    // ----- seabed and beach -----
    ctx.beginPath();
    ctx.moveTo(0, h);
    for (let x = 0; x <= w + 4; x += 4) {
      const rough = reef && x < w * 0.8 ? (rand(Math.floor(x / 8)) - 0.5) * 0.24 : 0;
      ctx.lineTo(x, meanY + (depthAt(x / w, deep) + rough) * scale);
    }
    ctx.lineTo(w, h);
    ctx.closePath();
    const bed = ctx.createLinearGradient(w * 0.5, 0, w * DRY, 0);
    bed.addColorStop(0, lit(reef ? [70, 92, 88] : [146, 142, 108]));
    bed.addColorStop(1, lit([233, 211, 160]));
    ctx.fillStyle = bed;
    ctx.fill();

    drawStander(ctx, w * 0.915, meanY + depthAt(0.915, deep) * scale, scale, boardM);

    // ----- lip, spray, white water, surfer -----
    for (const wv of waves) {
      const { A, unit, b } = wv;
      if (A < 3) continue;
      const lipOn = smooth(-0.1, 0, b) * (1 - smooth(0.2, 0.26, b));

      if (lipOn > 0.02) {
        // Thick white edge along the top of the lip, thrown forward.
        ctx.strokeStyle = white(0.95 * lipOn);
        ctx.lineWidth = Math.max(2.5, A * 0.065);
        stroke(spline(wv.front.slice(0, 3), 8));
        ctx.fillStyle = white(0.95 * lipOn);
        const [tx, ty] = wv.front[2];
        for (let j = 0; j < 16; j++) { // drops falling off the tip
          const age = (clock * (1.1 + rand(j)) + rand(j + 31)) % 1;
          dot(tx + (rand(j + 7) - 0.35) * unit * 0.28, ty + age * age * Math.max(4, seaY - ty), Math.max(1, A * 0.035 * (1 - age * 0.5)));
        }
      }

      // Offshore wind holds the lip up and tears spray off the back of it.
      const spray = off < 1 ? 0 : Math.min(1, 0.22 + off / 14);
      const blown = spray * smooth(-0.18, -0.04, b) * (1 - smooth(0.16, 0.24, b));
      if (blown > 0.03) {
        const [cx, cy] = wv.front[1];
        const n = Math.round(8 + 22 * spray);
        for (let j = 0; j < n; j++) {
          const age = (clock * (0.5 + 0.5 * rand(j)) + rand(j + 77)) % 1;
          const reach = unit * (0.5 + 1.7 * spray) * (0.6 + 0.8 * rand(j + 5));
          const x = cx - unit * 0.3 * rand(j + 60) - age * reach;
          const y = cy - A * (0.05 + (0.1 + 0.34 * rand(j + 13)) * age * (1.6 - age));
          const len = unit * (0.08 + 0.26 * spray) * (1 - age * 0.5);
          ctx.strokeStyle = white(0.85 * (1 - age) * smooth(0, 0.25, blown));
          ctx.lineWidth = 1 + 1.4 * rand(j + 21);
          stroke([[x, y], [x - len, y - len * 0.22 * (1 - age)]]);
        }
      }

      if (wv.foam > 0.02) {
        // Crumbling waves foam from the crest down; plunging ones from the landing point up.
        const reach = lerp(0.35, 1, wv.foam);
        const x0 = lerp(0.95 - reach, 0, crumble), x1 = lerp(1.3, reach * 1.3, crumble);
        for (let j = 0; j < 90; j++) {
          const seed = (wv.id * 97 + j) % 9973;
          const q = rand(seed);
          const px = lerp(x0, x1, q);
          const cap = px < 0.45 ? lerp(0.35, 0.6, smooth(-0.4, 0.45, px)) : 0.6 * (1 - smooth(0.55, 1.4, px));
          const lift = lerp(1, 1 + 0.6 * (1 - wv.foam), crumble);
          const py = cap * lift * Math.sqrt(rand(seed + 501)) * lerp(0.5, 1, wv.foam);
          const [x, y] = wv.at([px, py]);
          const shade = rand(seed + 901);
          ctx.fillStyle = rgb(mix([120, 142, 168], shade > 0.75 ? [198, 226, 232] : [255, 255, 255], sky.light), 0.95 * wv.fade);
          dot(x, y + Math.sin(clock * 6 + j) * 1.3, Math.max(1.6, A * (0.045 + 0.075 * rand(seed + 301))));
        }
        ctx.fillStyle = white(0.9 * wv.fade);
        for (let j = 0; j < 14; j++) { // drops thrown up by the impact
          const age = (clock * (0.9 + 0.6 * rand(j)) + rand(j + 91)) % 1;
          const [x, y] = wv.at([0.5 + 0.8 * rand(j + 3) + age * 0.25, 0.45 + (0.5 + 0.5 * rand(j + 8)) * age * (1.3 - age) * 1.3]);
          dot(x, y, 1 + 1.4 * (1 - age));
        }
        ctx.lineWidth = 2;
        ctx.strokeStyle = white(0.55 * wv.foam * wv.fade);
        for (let j = 0; j < 7; j++) { // foam left on the water behind
          const p = wv.outline[4 + j * 4];
          stroke([[p[0] - 5, p[1] + 3], [p[0] + 5 + 4 * rand(j), p[1] + 3.5]]);
        }
      }

      const up = smooth(-0.17, -0.1, b) * (1 - smooth(0.17, 0.22, b));
      if (H >= 0.35 && up > 0) {
        // Drops down the face, then runs ahead of the lip as it throws.
        const go = smooth(-0.17, 0.2, b);
        const [x, y] = wv.at([lerp(0.62, 1.5, go), lerp(0.36, 0.08, smooth(-0.17, 0.02, b))]);
        ctx.globalAlpha = up;
        drawWake(x, y);
        drawRider(ctx, x, y, scale, lerp(0.62, 0.2, smooth(-0.15, 0.08, b)), boardM);
        ctx.globalAlpha = 1;
      }
    }

    function drawWake(x, y) {
      ctx.fillStyle = white(0.9);
      for (let j = 0; j < 9; j++) {
        const age = (clock * 1.6 + rand(j)) % 1;
        dot(x - scale * (0.6 + age * 0.4), y - scale * (0.12 + 0.35 * age * rand(j + 4)), 1.2 + 1.6 * (1 - age));
      }
    }

    drawRuler(ctx, seaY, scale, H);
  }

  const loop = startLoop(canvas, frame);
  return {
    /** `boardM` is the board to draw, in metres; the region's own board if left out. */
    set(hour, tideMid, boardM = boardFor(spot).lengthM) {
      target = {
        boardM,
        surf: Math.max(0.05, hour.surf ?? 0.05),
        period: Math.max(4, hour.raw.wavePeriod ?? 8),
        on: hour.wind.on,
        cross: hour.wind.cross,
        tide: Math.max(-1, Math.min(1, (hour.raw.tide ?? tideMid ?? 0) - (tideMid ?? 0))),
        hour: hour.hour,
        sunrise: hour.sunrise,
        sunset: hour.sunset,
      };
      loop.refresh();
    },
    stop: loop.stop,
  };
}

/** Streaks in the sky: to the right is onshore, to the left is offshore. */
function drawWind(ctx, w, floor, s, clock) {
  const n = Math.min(14, Math.round(Math.hypot(s.on, s.cross) * 0.9));
  ctx.strokeStyle = 'rgba(255,255,255,0.75)';
  ctx.lineWidth = 1.5;
  ctx.lineCap = 'round';
  const room = Math.max(24, floor);
  const len = 6 + Math.abs(s.on) * 1.6;
  for (let j = 0; j < n; j++) {
    const x = (((rand(j) * w + clock * s.on * 9) % w) + w) % w;
    const y = 10 + rand(j + 50) * (room - 14);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x - Math.sign(s.on || 1) * len, y);
    ctx.stroke();
  }
}

// ---------- people, drawn in metres ----------

const INK = '#14212e';
const SUIT = '#e2572b';
const SKIN = '#9a6240';
const BOARD = '#fff6df';

function limb(ctx, color, width, pts) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.stroke();
}
function head(ctx, x, y) {
  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.arc(x, y, 0.14, 0, 7);
  ctx.fill();
}
function inMetres(ctx, x, y, scale, draw) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  draw();
  ctx.restore();
}

/** Surfer crouched on the board, which tilts down the face by `tilt` radians. */
function drawRider(ctx, x, y, scale, tilt, boardM) {
  // The board points partly along the wave, so it looks shorter from the side.
  const L = (boardM / 2) * 0.68;
  const board = [[-L, -0.04], [L * 0.7, 0], [L, -0.16]];
  inMetres(ctx, x, y, scale, () => {
    ctx.rotate(tilt);
    limb(ctx, INK, 0.2, board);
    limb(ctx, BOARD, 0.12, board);
    ctx.translate(0, -0.06);
    ctx.rotate(-tilt * 0.6); // the body stays more upright than the board
    limb(ctx, INK, 0.17, [[-0.34, -0.06], [-0.34, -0.42], [-0.08, -0.6]]);
    limb(ctx, INK, 0.17, [[0.3, -0.02], [0.3, -0.45], [-0.08, -0.6]]);
    limb(ctx, SUIT, 0.27, [[-0.06, -0.64], [0.1, -1.05]]);
    limb(ctx, SKIN, 0.1, [[0.1, -1.05], [0.42, -0.93], [0.6, -1.07]]);
    limb(ctx, SKIN, 0.1, [[0.08, -1.05], [-0.28, -1.07], [-0.46, -0.9]]);
    head(ctx, 0.2, -1.3);
  });
}

/** Person on the sand holding the board upright. Drawn at 1.75 m, then scaled. */
function drawStander(ctx, x, y, scale, boardM) {
  const L = boardM / 2;
  inMetres(ctx, x, y, scale, () => {
    ctx.fillStyle = BOARD;
    ctx.strokeStyle = SUIT;
    ctx.lineWidth = 0.05;
    ctx.beginPath();
    ctx.ellipse(0.28, -L, 0.2, L, 0, 0, 7);
    ctx.fill();
    ctx.stroke();
    const k = RIDER.heightM / 1.75;
    ctx.scale(k, k);
    limb(ctx, INK, 0.15, [[-0.18, -0.06], [-0.12, -0.8]]);
    limb(ctx, INK, 0.15, [[0.05, -0.06], [-0.04, -0.8]]);
    limb(ctx, SUIT, 0.27, [[-0.08, -0.86], [-0.08, -1.3]]);
    limb(ctx, SKIN, 0.09, [[0.0, -1.36], [0.2, -1.08]]);
    limb(ctx, SKIN, 0.09, [[-0.18, -1.36], [-0.28, -0.88]]);
    head(ctx, -0.08, -1.61);
  });
}

/** Half-metre staff at the left edge with the surf height marked in yellow. */
function drawRuler(ctx, zero, scale, H) {
  const top = Math.max(2, Math.ceil(H + 0.3));
  const x = 10;
  ctx.fillStyle = 'rgba(8,26,40,0.62)';
  ctx.fillRect(3, zero - top * scale - 10, 40, top * scale + 16);
  ctx.strokeStyle = '#fff';
  ctx.fillStyle = '#fff';
  ctx.font = '600 11px system-ui, sans-serif';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.lineCap = 'butt';
  ctx.lineWidth = 1.5;
  for (let m = 0; m <= top; m += 0.5) {
    const y = zero - m * scale;
    const whole = Number.isInteger(m);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + (whole ? 8 : 5), y);
    ctx.stroke();
    if (whole) ctx.fillText(`${m} m`, x + 11, y);
  }
  ctx.strokeStyle = '#ffd23f';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(x - 3, zero);
  ctx.lineTo(x - 3, zero - H * scale);
  ctx.stroke();
}
