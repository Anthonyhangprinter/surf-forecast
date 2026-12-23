// Top-down map, north up. The beach is turned to its real facing direction
// and swell lines come in from the real compass angle, bending towards the
// shore as the water gets shallower (Snell's law, as real swell does).
import { startLoop, rand, lerp } from './canvas-loop.js';
import { angleDiff } from './forecast.js';

const RAD = Math.PI / 180;
const PALETTES = {
  light: { deep: '#8cc4d6', shallow: '#cfe9e6', clear: 'rgba(207,233,230,0)', land: '#efdfae', edge: '#8a7440', green: '#c9cf94', crest: '#0d4f6b', foam: '#ffffff', wind: '#a3125f', arc: 'rgba(163,18,95,0.16)', ink: '#10242f' },
  dark: { deep: '#0c3347', shallow: '#1f6173', clear: 'rgba(31,97,115,0)', land: '#6b603c', edge: '#d3bd7d', green: '#4b5535', crest: '#a9e3ea', foam: '#ffffff', wind: '#ff8cc4', arc: 'rgba(255,140,196,0.2)', ink: '#eef8f8' },
};
const wrap = (v, m) => ((v % m) + m) % m;

export function createTopView(canvas, spot) {
  let hour = null;
  let phase = 0;
  let clock = 0;
  const F = spot.facingDeg * RAD;
  const f = [Math.sin(F), -Math.cos(F)]; // out to sea
  const a = [Math.cos(F), Math.sin(F)]; // along the shore

  function frame(ctx, { w, h, dt, still, dark }) {
    if (!hour) return;
    const c = PALETTES[dark ? 'dark' : 'light'];
    clock = still ? 1 : clock + dt;
    const R = Math.hypot(w, h);
    const unit = Math.min(w, h);
    // The shoreline sits inland of centre so the sea gets the room.
    const ox = w / 2 - f[0] * w * 0.2;
    const oy = h / 2 - f[1] * h * 0.2;
    const bend = spot.shape === 'cove' ? 0.9 : 0.12;
    const shore = (s) => Math.min(unit * 0.34, (bend * s * s) / unit) + unit * 0.012 * Math.sin((s / unit) * 9 + 1);
    const at = (n, s) => { // n metres-like units offshore, s along the beach
      const m = n + shore(s) * Math.max(0, 1 - Math.max(0, n) / (unit * 0.7));
      return [ox + f[0] * m + a[0] * s, oy + f[1] * m + a[1] * s];
    };
    const landBehind = (n) => {
      ctx.beginPath();
      for (let s = -R; s <= R; s += 6) ctx.lineTo(...at(n, s));
      ctx.lineTo(ox + (a[0] - f[0] * 2) * R, oy + (a[1] - f[1] * 2) * R);
      ctx.lineTo(ox - (a[0] + f[0] * 2) * R, oy - (a[1] + f[1] * 2) * R);
      ctx.closePath();
    };
    const seaward = (share) => ctx.createLinearGradient(ox, oy, ox + f[0] * unit * share, oy + f[1] * unit * share);

    const sea = seaward(0.75);
    sea.addColorStop(0, c.shallow);
    sea.addColorStop(1, c.deep);
    ctx.fillStyle = sea;
    ctx.fillRect(0, 0, w, h);

    // Fan of directions that can reach this beach.
    const [from, to] = spot.swellWindow;
    const span = wrap(to - from, 360);
    ctx.beginPath();
    ctx.moveTo(ox, oy);
    ctx.arc(ox, oy, unit * 0.62, (from - 90) * RAD, (from + span - 90) * RAD);
    ctx.closePath();
    ctx.fillStyle = c.arc;
    ctx.fill();

    const dir = hour.swellDirUsed ?? hour.raw.waveDir;
    const surf = hour.surf ?? 0;
    const period = Math.max(4, hour.raw.wavePeriod ?? 8);
    phase += (dt * 2) / period; // same double speed as the side view
    if (dir != null) drawSwell();

    function drawSwell() {
      const th = angleDiff(dir, spot.facingDeg) * RAD;
      const gap = unit * 0.014 * period + 4;
      const shift = (still ? 0.4 : phase % 1) * gap;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = c.crest;
      ctx.lineWidth = Math.min(5, 1.2 + (hour.raw.waveHeight ?? 0) * 1.1);
      if (Math.cos(th) > 0.08) {
        const sin = Math.sin(th);
        const step = 4;
        const G = [0]; // phase distance from shore, in deep-water lengths
        for (let n = step; n <= R; n += step) {
          const slow = Math.min(1, 0.4 + (0.6 * n) / (unit * 0.6));
          G.push(G[G.length - 1] + Math.sqrt(1 / (slow * slow) - sin * sin) * step);
        }
        const end = G[G.length - 1];
        const solve = (g) => {
          if (g < 0 || g > end) return null;
          let lo = 0, hi = G.length - 1;
          while (hi - lo > 1) { const m = (lo + hi) >> 1; if (G[m] <= g) lo = m; else hi = m; }
          return (lo + (g - G[lo]) / (G[hi] - G[lo])) * step;
        };
        const breakN = unit * (0.035 + 0.035 * Math.min(3, surf));
        for (let m = -Math.ceil(R / gap); m <= Math.ceil((end + R) / gap); m++) {
          const foam = [];
          let pen = false;
          ctx.beginPath();
          for (let s = -R; s <= R; s += 7) {
            const n = solve(m * gap - shift - sin * s);
            if (n == null) { pen = false; continue; }
            const [x, y] = at(n, s);
            if (n < breakN) foam.push([x, y, n / breakN]);
            if (pen) ctx.lineTo(x, y); else ctx.moveTo(x, y);
            pen = true;
          }
          ctx.globalAlpha = 0.72;
          ctx.stroke();
          ctx.globalAlpha = 1;
          if (surf < 0.2) continue;
          ctx.fillStyle = c.foam;
          for (const [x, y, q] of foam) {
            ctx.beginPath();
            ctx.arc(x, y, 1.4 + surf * 1.5 * (1 - q * 0.5), 0, 7);
            ctx.fill();
          }
        }
      } else {
        // Swell running past or away from the beach: straight lines, no bending.
        const t = [-Math.sin(dir * RAD), Math.cos(dir * RAD)];
        ctx.globalAlpha = 0.6;
        for (let d = -R; d <= R; d += gap) {
          const x = w / 2 + t[0] * (d + shift), y = h / 2 + t[1] * (d + shift);
          ctx.beginPath();
          ctx.moveTo(x - t[1] * R, y + t[0] * R);
          ctx.lineTo(x + t[1] * R, y - t[0] * R);
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
      }
      const calmness = 1 - Math.min(1, (hour.expSwell ?? 1) / 0.6);
      if (calmness > 0) { // sheltered: the swell fades towards the beach
        const calm = seaward(0.6);
        calm.addColorStop(0, c.shallow);
        calm.addColorStop(0.45, c.shallow);
        calm.addColorStop(1, c.clear);
        ctx.globalAlpha = calmness;
        ctx.fillStyle = calm;
        ctx.fillRect(0, 0, w, h);
        ctx.globalAlpha = 1;
      }
    }

    // ----- land -----
    landBehind(0);
    ctx.fillStyle = c.land;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = c.edge;
    ctx.stroke();
    landBehind(-unit * 0.11);
    ctx.fillStyle = c.green;
    ctx.fill();
    if (spot.breakType === 'reef' || spot.breakType === 'point') { // rocks, as charts mark them
      ctx.strokeStyle = c.ink;
      ctx.lineWidth = 1.4;
      for (let j = 0; j < 9; j++) {
        const [x, y] = at(unit * (0.03 + 0.06 * rand(j)), (j - 4) * unit * 0.075);
        ctx.beginPath();
        ctx.moveTo(x - 4, y);
        ctx.lineTo(x + 4, y);
        ctx.moveTo(x, y - 4);
        ctx.lineTo(x, y + 4);
        ctx.stroke();
      }
    }
    if (spot.breakType === 'river mouth') {
      ctx.strokeStyle = c.shallow;
      ctx.lineWidth = unit * 0.05;
      ctx.lineCap = 'butt';
      ctx.beginPath();
      ctx.moveTo(...at(2, unit * 0.1));
      ctx.quadraticCurveTo(...at(-unit * 0.22, unit * 0.02), ...at(-unit * 0.9, unit * 0.25));
      ctx.stroke();
    }

    // ----- wind -----
    const { windDir, windSpeed } = hour.raw;
    if (windDir != null && windSpeed != null) {
      const t = [-Math.sin(windDir * RAD), Math.cos(windDir * RAD)];
      ctx.strokeStyle = c.wind;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 2;
      ctx.globalAlpha = 0.55;
      const n = Math.min(26, 4 + Math.round(windSpeed * 1.3));
      const len = 8 + windSpeed * 1.4;
      for (let j = 0; j < n; j++) {
        const go = clock * (8 + windSpeed * 5);
        const x = wrap(rand(j + 11) * w + t[0] * go, w + 40) - 20;
        const y = wrap(rand(j + 23) * h + t[1] * go, h + 40) - 20;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x - t[0] * len, y - t[1] * len);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      // One bold arrow off the beach, pointing the way the wind blows.
      const L = lerp(20, 44, Math.min(1, windSpeed / 20));
      const cx = ox + f[0] * unit * 0.16, cy = oy + f[1] * unit * 0.16;
      const tip = [cx + t[0] * L, cy + t[1] * L];
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(cx - t[0] * L, cy - t[1] * L);
      ctx.lineTo(...tip);
      ctx.moveTo(tip[0] - t[0] * 12 - t[1] * 9, tip[1] - t[1] * 12 + t[0] * 9);
      ctx.lineTo(...tip);
      ctx.lineTo(tip[0] - t[0] * 12 + t[1] * 9, tip[1] - t[1] * 12 - t[0] * 9);
      ctx.stroke();
    }
    drawRose(ctx, 40, 40, 24, c, dir);
  }

  const loop = startLoop(canvas, frame);
  return {
    set(next) { hour = next; loop.refresh(); },
    stop: loop.stop,
  };
}

function drawRose(ctx, x, y, r, c, swellDir) {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = c.shallow;
  ctx.globalAlpha = 0.92;
  ctx.beginPath();
  ctx.arc(0, 0, r + 9, 0, 7);
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.strokeStyle = c.ink;
  ctx.fillStyle = c.ink;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, 7);
  ctx.stroke();
  for (let d = 0; d < 360; d += 30) {
    const s = Math.sin(d * RAD), k = -Math.cos(d * RAD);
    const inner = d % 90 ? r - 4 : r - 8;
    ctx.beginPath();
    ctx.moveTo(s * inner, k * inner);
    ctx.lineTo(s * r, k * r);
    ctx.stroke();
  }
  ctx.font = '700 12px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('N', 0, -r + 15);
  if (swellDir != null) { // marker on the rim where the swell comes from
    ctx.rotate(swellDir * RAD);
    ctx.fillStyle = c.crest;
    ctx.beginPath();
    ctx.moveTo(0, -r + 5);
    ctx.lineTo(-6, -r - 8);
    ctx.lineTo(6, -r - 8);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}
