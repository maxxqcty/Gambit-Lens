// Holographic 3D view of the engine's search tree ("How the engine thought").
//
// Each time the engine finishes a search depth it posts a snapshot of its search tree: the moves
// it considered and, for the best of them, the replies it checked. This file draws it as a small
// neural-network-style diagram with three glowing layers, left to right:
//
//     the position  ->  the moves it considered (best at the top)  ->  the replies it checked
//
//   bead colour    amber = even, orange/red = bad for the engine, teal = good
//   bead size      how many positions it searched below that move
//   dim dotted     a move it only proved was "no better than its best", then dropped
//   bright pulses  the line of play it chose
//
// The picture contains no text. Hovering a bead reports which move it is, so the page can
// highlight that move on the chessboard. Drag to rotate; double-click resets the view.
'use strict';

const KIND_EXACT = 0, KIND_AT_MOST = 1, KIND_CUTOFF = 2;
const STEP_MS = 420;                    // how long each depth stays before the next snapshot appears
const MAX_CANDIDATES = 6, MAX_REPLY_CANDIDATES = 3;
const LAYER_X = [-1.25, 0, 1.2];        // where the three layers sit along the left-right axis
const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const smooth = (t) => t * t * (3 - 2 * t);

function mulberry32(a) {                // small seeded random generator: same dust every time
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

// Engine score (centipawns) -> hue. Roughly even positions (most of them) are amber/gold; clearly
// bad is orange-red; clearly good is teal. Even gets its own colour so it never turns green.
function scoreHue(cp) {
  if (cp < -40) return 8 + clamp((cp + 300) / 260, 0, 1) * 36;       // red-orange .. amber
  if (cp <= 40) return 44;                                           // amber / gold
  const e = smooth(clamp((cp - 40) / 30, 0, 1));                     // a quick switch to teal
  return 44 + e * 128 + clamp((cp - 70) / 230, 0, 1) * 14;
}

// ---- glow sprites: a soft round light, pre-drawn once per colour and stamped many times ----
const spriteCache = new Map();
function sprite(hue, white = false) {
  const key = (white ? 'w' : '') + Math.round(hue / 6) * 6;
  let c = spriteCache.get(key);
  if (c) return c;
  c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  const h = Math.round(hue / 6) * 6;
  if (white) {
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.2, `hsla(${h},90%,80%,0.85)`);
  } else {
    grad.addColorStop(0, 'rgba(255,255,255,0.95)');
    grad.addColorStop(0.16, `hsla(${h},100%,72%,0.95)`);
  }
  grad.addColorStop(0.45, `hsla(${h},100%,55%,0.26)`);
  grad.addColorStop(1, `hsla(${h},100%,50%,0)`);
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  spriteCache.set(key, c);
  return c;
}

class SearchGraph {
  // opts.onHover(info|null): info = {candidate: 'e7e5', reply: 'g1f3'|null} while a bead is hovered.
  constructor(canvas, opts = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.onHover = opts.onHover || (() => {});
    this.dpr = 1; this.w = 0; this.h = 0;

    // view
    this.yaw = -0.5; this.pitch = 0.2; this.vyaw = 0; this.vpitch = 0;
    this.dragging = false; this.lastInteract = -1e9; this.hoverId = null; this.hits = [];

    // search data
    this.scene = new Map();    // id -> node
    this.queue = []; this.busy = false; this.waiters = [];
    this.final = false; this.waveStart = -1e9; this.thinking = false;
    this.time = 0; this.last = performance.now();
    this.buildDust();
    this.bind();
    this.resize();
    this.upsertRoot();
    requestAnimationFrame((t) => this.frame(t));
  }

  // ------------------------------------------------------------------ public API
  begin() { this.queue = []; this.final = false; this.thinking = true; this.fadeAll(); }

  reset() {
    this.queue = []; this.final = false; this.thinking = false;
    this.fadeAll();
    this.setHover(null);
  }

  enqueue(snapshot) { this.queue.push(snapshot); this.pump(); }
  finish() { this.queue.push({ final: true }); this.pump(); }
  idle() {
    if (!this.busy && this.queue.length === 0) return Promise.resolve();
    return new Promise((resolve) => this.waiters.push(resolve));
  }

  pump() {
    if (this.busy) return;
    const item = this.queue.shift();
    if (!item) { this.waiters.splice(0).forEach((r) => r()); return; }
    this.busy = true;
    if (item.final) this.markFinal(); else this.show(item);
    setTimeout(() => { this.busy = false; this.pump(); }, item.final ? 450 : STEP_MS);
  }

  // ------------------------------------------------------------------ snapshot -> targets
  fadeAll() {
    for (const n of this.scene.values()) if (n.id !== 'root') { n.dead = true; n.talpha = 0; }
  }

  upsertRoot() {
    const n = this.upsert('root', null, { x: LAYER_X[0], y: 0, z: 0.25, r: 12, hue: 175 });
    n.kind = 'root';
  }

  show(snap) {
    this.lastSnap = snap;
    this.final = false;
    this.waveStart = this.time;
    const moves = snap.moves;
    if (!moves || !moves.length) return;

    // Best move first, then the other fully weighed moves (by score), then the ones it only dismissed.
    const best = moves.find((m) => m.m === snap.best) || moves[0];
    const others = moves.filter((m) => m !== best);
    others.sort((a, b) => (a.k === KIND_EXACT ? 0 : 1) - (b.k === KIND_EXACT ? 0 : 1) || b.s - a.s);
    const cands = [best, ...others].slice(0, MAX_CANDIDATES);
    const maxNodes = Math.max(...cands.map((c) => c.n), 1);
    const n = cands.length, gap = 0.34;

    this.upsertRoot();
    const live = new Set(['root']);
    cands.forEach((c, i) => {
      const id = 'c:' + c.m;
      live.add(id);
      // A column, best at the top, bowed toward the viewer so rotating it shows real depth.
      const cy = ((n - 1) / 2 - i) * gap;
      const cz = 0.42 * Math.cos((n > 1 ? i / (n - 1) - 0.5 : 0) * Math.PI);
      const isBest = i === 0;
      const node = this.upsert(id, 'root', {
        x: LAYER_X[1], y: cy, z: cz,
        r: 6 + 8 * Math.log10(c.n + 1) / Math.log10(maxNodes + 1), hue: scoreHue(c.s),
      });
      node.kind = 'cand'; node.bound = c.k === KIND_AT_MOST; node.best = isBest; node.move = c.m;

      if (i >= MAX_REPLY_CANDIDATES) return;
      const rows = c.ch.length;
      c.ch.forEach((r, j) => {
        const rid = id + '>' + r.m;
        live.add(rid);
        const off = j - (rows - 1) / 2;
        const rn = this.upsert(rid, id, {
          x: LAYER_X[2], y: cy + off * 0.13, z: cz + off * 0.12, r: 5, hue: scoreHue(r.s),
        });
        rn.kind = 'reply'; rn.bound = r.k !== KIND_EXACT;
        rn.onBestPath = isBest && r.k === KIND_EXACT;
        rn.cut = r.k === KIND_CUTOFF; rn.move = r.m; rn.candMove = c.m;
      });
    });
    for (const [id, node] of this.scene) if (!live.has(id)) { node.talpha = 0; node.dead = true; }
  }

  markFinal() {
    this.final = true; this.thinking = false;
    this.waveStart = this.time;
  }

  upsert(id, parentId, t) {
    let n = this.scene.get(id);
    if (!n) {
      const parent = parentId ? this.scene.get(parentId) : null;
      n = {
        id, parentId, seed: hashStr(id),
        x: parent ? parent.x : t.x, y: parent ? parent.y : t.y, z: parent ? parent.z : t.z,   // sprout from parent
        r: 0, alpha: 0, hue: t.hue,
      };
      this.scene.set(id, n);
    }
    n.dead = false;
    n.tx = t.x; n.ty = t.y; n.tz = t.z; n.tr = t.r; n.thue = t.hue; n.talpha = 1;
    n.parentId = parentId;
    return n;
  }

  // ------------------------------------------------------------------ a few motes of dust for depth
  buildDust() {
    const rnd = mulberry32(11);
    this.dust = [];
    for (let i = 0; i < 70; i++)
      this.dust.push({ x: (rnd() * 2 - 1) * 1.9, y: (rnd() * 2 - 1) * 1.25, z: (rnd() * 2 - 1) * 1.0, ph: rnd() * 6.28, s: 0.5 + rnd() });
  }

  // ------------------------------------------------------------------ input
  bind() {
    const c = this.canvas;
    let lx = 0, ly = 0;
    c.addEventListener('pointerdown', (e) => {
      this.dragging = true; this.lastInteract = performance.now();
      lx = e.clientX; ly = e.clientY; this.vyaw = this.vpitch = 0;
      c.setPointerCapture(e.pointerId);
      c.classList.add('grabbing');
    });
    c.addEventListener('pointermove', (e) => {
      if (this.dragging) {
        const dx = e.clientX - lx, dy = e.clientY - ly;
        lx = e.clientX; ly = e.clientY;
        this.yaw += dx * 0.009; this.pitch = clamp(this.pitch + dy * 0.007, -1.25, 1.25);
        this.vyaw = dx * 0.004; this.vpitch = dy * 0.003;
        this.lastInteract = performance.now();
      } else {
        const r = c.getBoundingClientRect();
        this.pickAt(e.clientX - r.left, e.clientY - r.top);
      }
    });
    const up = () => { this.dragging = false; c.classList.remove('grabbing'); this.lastInteract = performance.now(); };
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
    c.addEventListener('pointerleave', () => { if (!this.dragging) this.setHover(null); });
    c.addEventListener('dblclick', () => { this.yaw = -0.5; this.pitch = 0.2; this.vyaw = this.vpitch = 0; });
    c.addEventListener('keydown', (e) => {               // keyboard rotation
      const step = 0.12;
      if (e.key === 'ArrowLeft') this.yaw -= step;
      else if (e.key === 'ArrowRight') this.yaw += step;
      else if (e.key === 'ArrowUp') this.pitch = clamp(this.pitch - step, -1.25, 1.25);
      else if (e.key === 'ArrowDown') this.pitch = clamp(this.pitch + step, -1.25, 1.25);
      else return;
      e.preventDefault(); this.lastInteract = performance.now();
    });
    new ResizeObserver(() => this.resize()).observe(c);
  }

  resize() {
    const r = this.canvas.getBoundingClientRect();
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.w = Math.max(1, Math.round(r.width)); this.h = Math.max(1, Math.round(r.height));
    this.canvas.width = Math.round(this.w * this.dpr); this.canvas.height = Math.round(this.h * this.dpr);
  }

  pickAt(px, py) {
    let best = null, bd = 1e9;
    for (const h of this.hits) {
      const d = Math.hypot(h.sx - px, h.sy - py);
      if (d < h.rad + 9 && d < bd) { bd = d; best = h; }
    }
    this.setHover(best ? best.id : null);
  }

  setHover(id) {
    if (id === this.hoverId) return;
    this.hoverId = id;
    this.canvas.style.cursor = id ? 'pointer' : '';
    const n = id ? this.scene.get(id) : null;
    if (!n || n.kind === 'root') this.onHover(null);
    else if (n.kind === 'cand') this.onHover({ candidate: n.move, reply: null });
    else this.onHover({ candidate: n.candMove, reply: n.move });
  }

  // ------------------------------------------------------------------ animation loop
  frame(now) {
    requestAnimationFrame((t) => this.frame(t));
    const dt = Math.min(64, now - this.last);
    this.last = now;
    this.time += dt;
    if (this.w < 2) return;

    if (!this.dragging) {                      // drag inertia, then a slow idle spin
      this.yaw += this.vyaw; this.pitch = clamp(this.pitch + this.vpitch, -1.25, 1.25);
      this.vyaw *= 0.94; this.vpitch *= 0.94;
      if (!reduceMotion && now - this.lastInteract > 2500) this.yaw += 0.00012 * dt;
    }

    const k = reduceMotion ? 1 : 1 - Math.exp(-dt / 120);   // ease every node toward its target
    for (const [id, n] of this.scene) {
      n.x += (n.tx - n.x) * k; n.y += (n.ty - n.y) * k; n.z += (n.tz - n.z) * k;
      n.r += (n.tr - n.r) * k; n.alpha += (n.talpha - n.alpha) * k; n.hue += (n.thue - n.hue) * k;
      if (n.dead && n.alpha < 0.03) this.scene.delete(id);
    }
    this.draw();
  }

  // 3D -> screen. Camera looks down +z from distance D; points are rotated by yaw then pitch.
  project(x, y, z, out) {
    const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw);
    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    const x1 = x * cy + z * sy, z1 = -x * sy + z * cy;
    const y1 = y * cp - z1 * sp, z2 = y * sp + z1 * cp;
    const D = 3.7, wdist = D + z2;
    const f = Math.min(this.w * 1.05, this.h * 1.2) * 1.05;
    const s = f / wdist;
    out.sx = this.w / 2 + x1 * s; out.sy = this.h * 0.48 - y1 * s; out.s = s; out.d = wdist;
    return out;
  }

  fog(d) { return clamp(1.55 - (d - 2.3) * 0.4, 0.2, 1); }

  draw() {
    const ctx = this.ctx, t = this.time, w = this.w, h = this.h;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';

    // hologram flicker: a rare, brief dip in brightness
    const flick = reduceMotion ? 1 : (Math.sin(t * 0.0171) * Math.sin(t * 0.0093) > 0.94 ? 0.8 : 1) * (0.97 + 0.03 * Math.sin(t * 0.021));
    const wave = (t - this.waveStart) / 1000 * 3.2 - 1.6;      // a ring of light travelling left to right

    this.drawBase(ctx, flick);
    this.drawPanels(ctx, flick, wave);
    this.drawDust(ctx, flick);

    // ---- edges ----
    const q = {}, polylines = new Map();
    for (const n of this.scene.values()) {
      if (!n.parentId) continue;
      const p = this.scene.get(n.parentId);
      if (!p) continue;
      const pts = this.curve(p, n);
      polylines.set(n.id, pts);
      const mid = pts[Math.floor(pts.length / 2)];
      const onPath = (n.kind === 'cand' && n.best) || n.onBestPath;
      const a = Math.min(n.alpha, p.alpha) * this.fog(mid.d) * flick;
      const boost = Math.exp(-(((((p.x + n.x) / 2) - wave) / 0.4) ** 2)) * 0.45;
      const hue = (n.hue + p.hue) / 2;
      ctx.lineWidth = Math.max(1, 0.012 * mid.s) * (onPath ? 1.8 : 1);
      ctx.setLineDash(n.bound && !onPath ? [2, 5] : []);
      ctx.strokeStyle = onPath
        ? `hsla(${hue.toFixed(0)},100%,${this.final ? 82 : 72}%,${(0.95 * a).toFixed(3)})`
        : `hsla(${hue.toFixed(0)},92%,${62 + boost * 30}%,${(((n.bound ? 0.28 : 0.58) + boost) * a).toFixed(3)})`;
      ctx.beginPath();
      pts.forEach((pt, i) => (i ? ctx.lineTo(pt.sx, pt.sy) : ctx.moveTo(pt.sx, pt.sy)));
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // ---- pulses of light: gentle ones on every strand while it thinks, bright ones on the chosen line ----
    for (const [id, pts] of polylines) {
      const n = this.scene.get(id);
      const onPath = (n.kind === 'cand' && n.best) || n.onBestPath;
      const hovered = this.hoverId === id;
      const count = onPath ? (this.final ? 3 : 2) : (hovered || (this.thinking && !n.bound) ? 1 : 0);
      for (let k = 0; k < count; k++) {
        const u = ((t / (onPath && this.final ? 900 : 1700)) + k / count + (n.seed % 100) / 100) % 1;
        const idx = u * (pts.length - 1), i0 = Math.floor(idx), f0 = idx - i0;
        const a = pts[i0], b = pts[Math.min(pts.length - 1, i0 + 1)];
        const sx = a.sx + (b.sx - a.sx) * f0, sy = a.sy + (b.sy - a.sy) * f0;
        const sz = Math.max(4, 0.026 * a.s * 2.4) * (onPath ? 1 : 0.6);
        ctx.globalAlpha = Math.min(n.alpha, 1) * this.fog(a.d) * (onPath ? 0.95 : 0.55);
        ctx.drawImage(sprite(onPath ? 50 : n.hue, onPath), sx - sz, sy - sz, sz * 2, sz * 2);
      }
    }
    ctx.globalAlpha = 1;

    // ---- beads ----
    this.hits = [];
    const order = [...this.scene.values()].sort((a, b) => b.z - a.z);     // far ones first
    for (const n of order) {
      this.project(n.x, n.y, n.z, q);
      const fg = this.fog(q.d);
      const hover = this.hoverId === n.id;
      const isBest = n.kind === 'cand' && n.best;
      const dim = n.bound && !isBest ? 0.55 : 1;
      const breathe = reduceMotion ? 1 : 1 + 0.06 * Math.sin(t * 0.004 + n.seed % 11);
      const rad = Math.max(0, n.r) * 0.0078 * q.s * breathe * (hover ? 1.35 : 1);
      if (rad < 0.3) continue;
      const a = clamp(n.alpha, 0, 1) * fg * flick;
      const glow = rad * (isBest ? 3.0 : 2.4);
      ctx.globalAlpha = a * dim * 0.7;
      ctx.drawImage(sprite(n.hue, isBest && this.final), q.sx - glow, q.sy - glow, glow * 2, glow * 2);
      const core = Math.max(1.4, rad * 0.5);
      ctx.globalAlpha = a * (n.bound && !isBest ? 0.75 : 1);
      ctx.drawImage(sprite(n.hue, true), q.sx - core * 2, q.sy - core * 2, core * 4, core * 4);
      if (n.kind === 'root') {                      // the position: a larger hollow ring
        ctx.globalAlpha = a * 0.9;
        ctx.strokeStyle = 'hsla(175,100%,70%,0.9)'; ctx.lineWidth = Math.max(1.2, rad * 0.13);
        ctx.beginPath(); ctx.arc(q.sx, q.sy, rad * 1.55, 0, Math.PI * 2); ctx.stroke();
        ctx.strokeStyle = 'hsla(175,100%,70%,0.4)'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.arc(q.sx, q.sy, rad * 2.2, 0, Math.PI * 2); ctx.stroke();
      }
      if (isBest || hover) {                        // a rotating halo around the chosen / hovered bead
        ctx.globalAlpha = a * 0.9;
        ctx.strokeStyle = `hsla(${this.final && isBest ? 48 : n.hue.toFixed(0)},100%,80%,0.9)`;
        ctx.lineWidth = Math.max(1, rad * 0.13);
        ctx.setLineDash([rad * 0.9, rad * 0.6]);
        ctx.lineDashOffset = -t * 0.02;
        ctx.beginPath(); ctx.arc(q.sx, q.sy, rad * 1.7, 0, Math.PI * 2); ctx.stroke();
        ctx.setLineDash([]);
      }
      if (n.kind !== 'root' && n.alpha > 0.5) this.hits.push({ id: n.id, sx: q.sx, sy: q.sy, rad: Math.max(rad * 1.4, 9) });
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  // A gently bowed curve between two nodes, sampled as a projected polyline.
  curve(a, b) {
    const pts = [];
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2 + 0.06, mz = (a.z + b.z) / 2 + 0.08;
    for (let i = 0; i <= 16; i++) {
      const u = i / 16, v = 1 - u;
      pts.push(this.project(
        v * v * a.x + 2 * v * u * mx + u * u * b.x,
        v * v * a.y + 2 * v * u * my + u * u * b.y,
        v * v * a.z + 2 * v * u * mz + u * u * b.z, {}));
    }
    return pts;
  }

  // The three layers drawn as faint hologram panels, so the left-to-right structure is visible
  // from every angle.
  drawPanels(ctx, flick, wave) {
    const q = {};
    const sizes = [[0.32, 0.5], [1.12, 0.62], [1.12, 0.62]];             // half-height, half-depth
    LAYER_X.forEach((x, i) => {
      const [hy, hz] = sizes[i];
      const boost = Math.exp(-(((x - wave) / 0.5) ** 2)) * 0.25;
      const edge = (0.2 + boost) * flick;
      ctx.strokeStyle = `hsla(185,90%,62%,${edge.toFixed(3)})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      [[-hy, -hz], [hy, -hz], [hy, hz], [-hy, hz], [-hy, -hz]].forEach(([y, z], k) => {
        this.project(x, y, z, q); k ? ctx.lineTo(q.sx, q.sy) : ctx.moveTo(q.sx, q.sy);
      });
      ctx.stroke();
      ctx.strokeStyle = `hsla(185,90%,62%,${((0.07 + boost * 0.3) * flick).toFixed(3)})`;   // faint grid inside
      ctx.beginPath();
      for (let g = 1; g < 6; g++) {
        const y = -hy + (2 * hy * g) / 6;
        this.project(x, y, -hz, q); ctx.moveTo(q.sx, q.sy);
        this.project(x, y, hz, q); ctx.lineTo(q.sx, q.sy);
      }
      for (let g = 1; g < 4; g++) {
        const z = -hz + (2 * hz * g) / 4;
        this.project(x, -hy, z, q); ctx.moveTo(q.sx, q.sy);
        this.project(x, hy, z, q); ctx.lineTo(q.sx, q.sy);
      }
      ctx.stroke();
    });
  }

  drawDust(ctx, flick) {
    const q = {};
    for (const d of this.dust) {
      this.project(d.x, d.y, d.z, q);
      const tw = reduceMotion ? 0.7 : 0.5 + 0.5 * Math.sin(this.time * 0.002 + d.ph);
      const sz = 0.006 * q.s * 2.4 * d.s;
      ctx.globalAlpha = 0.45 * this.fog(q.d) * tw * flick;
      ctx.drawImage(sprite(d.x < 0 ? 40 : 178), q.sx - sz, q.sy - sz, sz * 2, sz * 2);
    }
    ctx.globalAlpha = 1;
  }

  // The projector base: concentric rings on the "floor" under the diagram.
  drawBase(ctx, flick) {
    const q = {}, q2 = {};
    const floorY = -1.3;
    for (let ring = 0; ring < 5; ring++) {
      const R = 0.5 + ring * 0.42;
      ctx.strokeStyle = `hsla(${185 - ring * 4},90%,60%,${((0.22 - ring * 0.03) * flick).toFixed(3)})`;
      ctx.lineWidth = ring === 0 ? 1.4 : 0.9;
      ctx.beginPath();
      for (let i = 0; i <= 72; i++) {
        const a = (i / 72) * Math.PI * 2;
        this.project(0 + R * 1.15 * Math.cos(a), floorY, R * Math.sin(a), q);
        i ? ctx.lineTo(q.sx, q.sy) : ctx.moveTo(q.sx, q.sy);
      }
      ctx.stroke();
    }
    ctx.strokeStyle = `hsla(185,90%,60%,${(0.1 * flick).toFixed(3)})`;       // spokes
    ctx.lineWidth = 0.7;
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      this.project(0, floorY, 0, q);
      this.project(2.1 * 1.15 * Math.cos(a), floorY, 2.1 * Math.sin(a), q2);
      ctx.beginPath(); ctx.moveTo(q.sx, q.sy); ctx.lineTo(q2.sx, q2.sy); ctx.stroke();
    }
  }
}
