// Holographic 3D search-tree view ("How the engine thought").
//
// Each time the engine finishes a search depth it posts a snapshot of its search tree: its
// candidate moves and, for the top ones, the replies it checked. This file draws those snapshots as
// a glowing web of neurons that you can rotate:
//   bead colour  amber (bad for the engine) -> teal (good)      bead size  positions searched below
//   dim dotted strand  a move the engine only proved was "no better than its best", then dropped
//   bright pulses      the line of play it finally chose
// Thin background filaments are decoration only (they carry no data); they give the web its density.
// There is deliberately no text in the picture. Hovering a bead reports which move it is, so the
// page can highlight that move on the chessboard.
'use strict';

const KIND_EXACT = 0, KIND_AT_MOST = 1, KIND_CUTOFF = 2;
const STEP_MS = 420;                    // how long each depth stays before the next snapshot appears
const MAX_CANDIDATES = 8, MAX_REPLY_CANDIDATES = 4;
const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

function mulberry32(a) {                // small seeded random generator: same "brain" every time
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

// One colour ramp for the whole picture, like the reference photo: red-orange -> amber -> (a quick
// blend through pale gold) -> teal/cyan. t runs 0 (warm) .. 1 (cool).
function rampHue(t) {
  t = clamp(t, 0, 1);
  if (t < 0.44) return 8 + (t / 0.44) * 38;                      // red-orange .. amber
  if (t > 0.58) return 168 + ((t - 0.58) / 0.42) * 22;           // teal .. cyan
  const u = (t - 0.44) / 0.14;                                    // short blend, no lime-green stretch
  return 46 + u * u * (3 - 2 * u) * 122;
}
// Engine score (centipawns) -> hue: clearly bad = orange/red, roughly even = amber/gold,
// clearly good = teal. (Most positions are roughly even, so "even" gets its own colour instead of
// sitting in the middle of the ramp, where it would turn green.)
function scoreHue(cp) {
  if (cp < -40) return 8 + clamp((cp + 300) / 260, 0, 1) * 36;       // red-orange .. amber
  if (cp <= 40) return 44;                                           // amber / gold
  const e = clamp((cp - 40) / 30, 0, 1);                             // a quick switch to teal
  return 44 + e * e * (3 - 2 * e) * 128 + clamp((cp - 70) / 230, 0, 1) * 14;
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
  grad.addColorStop(0.45, `hsla(${h},100%,55%,0.28)`);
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
    this.yaw = -0.55; this.pitch = 0.22; this.roll = -0.2; this.vyaw = 0; this.vpitch = 0;
    this.dragging = false; this.lastInteract = -1e9; this.hoverId = null; this.hits = [];

    // search data
    this.scene = new Map();    // id -> node
    this.slots = new Map();    // candidate move -> fixed slot around the circle
    this.queue = []; this.busy = false; this.waiters = [];
    this.final = false; this.waveStart = -1e9;
    this.time = 0; this.last = performance.now();
    this.buildAmbient();
    this.bind();
    this.resize();
    this.upsertRoot();
    requestAnimationFrame((t) => this.frame(t));
  }

  // ------------------------------------------------------------------ public API (same as before)
  begin() { this.queue = []; this.final = false; this.fadeAll(); }

  reset() {
    this.queue = []; this.final = false;
    this.fadeAll();
    this.slots.clear();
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
    this.slots.clear();
  }

  upsertRoot() {
    const n = this.upsert('root', null, { x: -1.15, y: 0, z: 0, r: 11, hue: 175 });
    n.kind = 'root';
  }

  slotFor(move) {
    if (this.slots.has(move)) return this.slots.get(move);
    const used = new Set(this.slots.values());
    let s = 0;
    while (used.has(s)) s++;
    this.slots.set(move, s);
    return s;
  }

  show(snap) {
    this.lastSnap = snap;
    this.final = false;
    this.waveStart = this.time;
    const moves = snap.moves;
    if (!moves || !moves.length) return;

    const best = moves.find((m) => m.m === snap.best) || moves[0];
    const others = moves.filter((m) => m !== best);
    others.sort((a, b) => (a.k === KIND_EXACT ? 0 : 1) - (b.k === KIND_EXACT ? 0 : 1) || b.s - a.s);
    const cands = [best, ...others].slice(0, MAX_CANDIDATES);
    const maxNodes = Math.max(...cands.map((c) => c.n), 1);

    // Slots are sticky: a move keeps its place around the ring so the picture stays calm.
    const keep = new Set(cands.map((c) => c.m));
    for (const m of [...this.slots.keys()]) if (!keep.has(m)) this.slots.delete(m);

    this.upsertRoot();
    const live = new Set(['root']);
    cands.forEach((c) => {
      const id = 'c:' + c.m;
      live.add(id);
      const slot = this.slotFor(c.m);
      const a = (slot / MAX_CANDIDATES) * Math.PI * 2 + 0.4;
      const R = 0.62 + 0.1 * Math.sin(slot * 2.3);
      const cx = -0.2 + 0.1 * Math.cos(slot * 1.7);
      const isBest = c === best;
      const node = this.upsert(id, 'root', {
        x: cx, y: R * Math.cos(a), z: R * Math.sin(a),
        r: 6 + 8 * Math.log10(c.n + 1) / Math.log10(maxNodes + 1), hue: scoreHue(c.s),
      });
      node.kind = 'cand'; node.bound = c.k === KIND_AT_MOST; node.best = isBest; node.move = c.m;

      const rank = cands.indexOf(c);
      if (rank >= MAX_REPLY_CANDIDATES) return;
      const rows = c.ch.length;
      c.ch.forEach((r, j) => {
        const rid = id + '>' + r.m;
        live.add(rid);
        const b = (j / Math.max(rows, 3)) * Math.PI * 2 + a * 1.3;       // fan the replies out
        const out = 0.28;
        const rn = this.upsert(rid, id, {
          x: cx + 0.62 + 0.09 * j,
          y: R * Math.cos(a) * 1.25 + out * Math.cos(b),
          z: R * Math.sin(a) * 1.25 + out * Math.sin(b),
          r: 5, hue: scoreHue(r.s),
        });
        rn.kind = 'reply'; rn.bound = r.k !== KIND_EXACT;
        rn.onBestPath = isBest && r.k === KIND_EXACT;
        rn.cut = r.k === KIND_CUTOFF; rn.move = r.m; rn.candMove = c.m;
      });
    });
    for (const [id, n] of this.scene) if (!live.has(id)) { n.talpha = 0; n.dead = true; }
  }

  markFinal() {
    this.final = true;
    this.waveStart = this.time;
  }

  upsert(id, parentId, t) {
    let n = this.scene.get(id);
    if (!n) {
      const parent = parentId ? this.scene.get(parentId) : null;
      n = {
        id, parentId, seed: hashStr(id),
        x: parent ? parent.x : t.x, y: parent ? parent.y : t.y, z: parent ? parent.z : t.z,   // sprout from parent
        r: 0, alpha: 0, hue: t.hue, born: this.time,
      };
      this.scene.set(id, n);
    }
    n.dead = false;
    n.tx = t.x; n.ty = t.y; n.tz = t.z; n.tr = t.r; n.thue = t.hue; n.talpha = 1;
    n.parentId = parentId;
    return n;
  }

  // ------------------------------------------------------------------ decoration: the ambient web
  buildAmbient() {
    const rnd = mulberry32(7);
    const gauss = () => (rnd() + rnd() + rnd() + rnd() - 2) * 0.9;
    // The "river" the web flows along: an S-shaped centre line, like the reference photo.
    const centre = (u) => ({ x: u * 0.8 + 0.2, y: u * 0.62 + 0.36 * Math.sin(u * 1.35), z: 0.42 * Math.cos(u * 1.15) });
    const pts = [];
    for (let i = 0; i < 400; i++) {
      const u = (rnd() * 2 - 1) * 2.1;
      const c = centre(u);
      const spread = 0.4 + 0.46 * Math.cos(u * 0.8) ** 2;               // widest in the middle
      pts.push({
        x: c.x + gauss() * 0.22, y: c.y + gauss() * spread, z: c.z + gauss() * spread,
        bead: rnd() < 0.34, size: 0.5 + rnd() * 1.0, ph: rnd() * 6.28,
      });
    }
    // Colour sweeps from warm amber on one side to cool teal on the other.
    const hueOf = (p) => rampHue(((p.x * 0.75 - p.y * 0.6 + p.z * 0.35) + 1.7) / 3.4);
    pts.forEach((p) => { p.hue = hueOf(p); });
    const links = new Set(), lines = [];
    const add = (i, j) => {
      const key = i < j ? i + ',' + j : j + ',' + i;
      if (i === j || links.has(key)) return;
      links.add(key); lines.push([i, j]);
    };
    pts.forEach((p, i) => {            // each point to its 3-4 nearest neighbours: a web of short strands
      const d = pts.map((q, j) => [(p.x - q.x) ** 2 + (p.y - q.y) ** 2 + (p.z - q.z) ** 2, j]).sort((a, b) => a[0] - b[0]);
      for (let k = 1; k <= 3 + (i % 2); k++) add(i, d[k][1]);
    });
    for (let i = 0; i < 46; i++) add(Math.floor(rnd() * pts.length), Math.floor(rnd() * pts.length));  // long threads

    // Bundles of near-parallel threads running along the river (the bright "rope" in the reference).
    const threads = [];
    for (let b = 0; b < 16; b++) {
      const u0 = -2.1 + rnd() * 1.8, u1 = u0 + 1.3 + rnd() * 1.8;
      const o = { y: gauss() * 0.4, z: gauss() * 0.4 };
      const strands = 4 + Math.floor(rnd() * 4);
      for (let k = 0; k < strands; k++) {
        const j = () => (rnd() - 0.5) * 0.12;
        const A = centre(u0), B = centre(Math.min(u1, 2.1)), M = centre((u0 + u1) / 2);
        threads.push({
          a: { x: A.x + j(), y: A.y + o.y + j(), z: A.z + o.z + j() },
          m: { x: M.x + j() * 2, y: M.y + o.y + j() * 2 + 0.2, z: M.z + o.z + j() * 2 },
          b: { x: B.x + j(), y: B.y + o.y + j(), z: B.z + o.z + j() },
          ph: rnd() * 6.28,
        });
      }
    }
    threads.forEach((t) => { t.hue = hueOf(t.m); });
    this.apts = pts; this.alines = lines; this.threads = threads;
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
    const up = (e) => { this.dragging = false; c.classList.remove('grabbing'); this.lastInteract = performance.now(); };
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
    c.addEventListener('pointerleave', () => { if (!this.dragging) this.setHover(null); });
    c.addEventListener('dblclick', () => { this.yaw = -0.55; this.pitch = 0.22; this.vyaw = this.vpitch = 0; });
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

    // rotation: drag inertia, then a slow idle spin
    if (!this.dragging) {
      this.yaw += this.vyaw; this.pitch = clamp(this.pitch + this.vpitch, -1.25, 1.25);
      this.vyaw *= 0.94; this.vpitch *= 0.94;
      if (!reduceMotion && now - this.lastInteract > 2500) this.yaw += 0.00012 * dt;
    }

    // ease every node toward its target (frame-rate independent)
    const k = reduceMotion ? 1 : 1 - Math.exp(-dt / 120);
    for (const [id, n] of this.scene) {
      n.x += (n.tx - n.x) * k; n.y += (n.ty - n.y) * k; n.z += (n.tz - n.z) * k;
      n.r += (n.tr - n.r) * k; n.alpha += (n.talpha - n.alpha) * k; n.hue += (n.thue - n.hue) * k;
      if (n.dead && n.alpha < 0.03) this.scene.delete(id);
    }
    this.draw();
  }

  // 3D -> screen. Camera looks down +z from distance D; points are rotated by yaw then pitch.
  project(x, y, z, out, tilt = true) {
    x -= 0.2;                                           // centre the structure
    const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw);
    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    const x1 = x * cy + z * sy, z1 = -x * sy + z * cy;
    const y1 = y * cp - z1 * sp, z2 = y * sp + z1 * cp;
    const D = 3.6, wdist = D + z2;
    const f = Math.min(this.w, this.h * 1.15) * 0.9;
    const s = f / wdist;
    let px = x1, py = y1;
    if (tilt) {                                          // roll about the viewing axis (diagonal "river")
      const cr = Math.cos(this.roll), sr = Math.sin(this.roll);
      px = x1 * cr - y1 * sr; py = x1 * sr + y1 * cr;
    }
    out.sx = this.w / 2 + px * s; out.sy = this.h * 0.47 - py * s; out.s = s; out.d = wdist;
    return out;
  }

  fog(d) { return clamp(1.55 - (d - 2.2) * 0.42, 0.12, 1); }

  draw() {
    const ctx = this.ctx, t = this.time, w = this.w, h = this.h;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';

    // hologram flicker: a rare brief dip in brightness
    const flick = reduceMotion ? 1 : (Math.sin(t * 0.0171) * Math.sin(t * 0.0093) > 0.93 ? 0.78 : 1) * (0.96 + 0.04 * Math.sin(t * 0.021));
    const wave = (t - this.waveStart) / 1000 * 3.4 - 1.7;      // a ring of light travelling along the web

    this.drawBase(ctx, flick);

    // ---- ambient filaments ----
    const P = this.apts.map(() => ({}));
    this.apts.forEach((p, i) => {
      const sway = reduceMotion ? 0 : 0.012 * Math.sin(t * 0.0011 + p.ph);
      this.project(p.x + sway, p.y + sway * 0.7, p.z - sway, P[i]);
    });
    // Group the short filaments by colour and brightness and draw each group in one stroke:
    // far fewer draw calls, same picture.
    const groups = new Map();
    for (const [i, j] of this.alines) {
      const a = P[i], b = P[j], pa = this.apts[i], pb = this.apts[j];
      const fg = this.fog((a.d + b.d) / 2);
      const mx = (pa.x + pb.x) / 2;
      const boost = Math.exp(-(((mx - wave) / 0.35) ** 2)) * 0.5;
      const alpha = (0.12 + 0.3 * fg + boost) * flick * fg;
      const hb = Math.round(((pa.hue + pb.hue) / 2) / 8), ab = Math.min(7, Math.round(alpha * 14)), lb = boost > 0.15 ? 1 : 0;
      const key = (hb * 8 + ab) * 2 + lb;
      let g = groups.get(key);
      if (!g) groups.set(key, g = { hue: hb * 8, alpha: ab / 14, light: lb ? 86 : 60, segs: [], s: 0 });
      g.segs.push(a.sx, a.sy, b.sx, b.sy); g.s += (a.s + b.s) / 2;
    }
    for (const g of groups.values()) {
      ctx.strokeStyle = `hsla(${g.hue},95%,${g.light}%,${Math.max(0.03, g.alpha).toFixed(3)})`;
      ctx.lineWidth = Math.max(0.55, 0.0075 * g.s / (g.segs.length / 4));
      ctx.beginPath();
      for (let k = 0; k < g.segs.length; k += 4) { ctx.moveTo(g.segs[k], g.segs[k + 1]); ctx.lineTo(g.segs[k + 2], g.segs[k + 3]); }
      ctx.stroke();
    }
    // bundles of parallel threads
    const tq = {};
    for (const th of this.threads) {
      const sway = reduceMotion ? 0 : 0.015 * Math.sin(t * 0.0009 + th.ph);
      let mid = 0;
      ctx.beginPath();
      for (let i = 0; i <= 12; i++) {
        const u = i / 12, v = 1 - u;
        const x = v * v * th.a.x + 2 * v * u * th.m.x + u * u * th.b.x;
        const y = v * v * th.a.y + 2 * v * u * th.m.y + u * u * th.b.y + sway;
        const z = v * v * th.a.z + 2 * v * u * th.m.z + u * u * th.b.z - sway;
        this.project(x, y, z, tq);
        i ? ctx.lineTo(tq.sx, tq.sy) : ctx.moveTo(tq.sx, tq.sy);
        if (i === 6) mid = tq.d, th._s = tq.s;
      }
      const fg = this.fog(mid);
      const boost = Math.exp(-(((th.m.x - wave) / 0.5) ** 2)) * 0.35;
      ctx.strokeStyle = `hsla(${th.hue.toFixed(0)},95%,${62 + boost * 30}%,${((0.2 + 0.28 * fg + boost) * fg * flick).toFixed(3)})`;
      ctx.lineWidth = Math.max(0.5, 0.0068 * th._s);
      ctx.stroke();
    }
    this.apts.forEach((p, i) => {          // beads on the filaments
      if (!p.bead) return;
      const q = P[i], fg = this.fog(q.d);
      const tw = 0.65 + 0.35 * Math.sin(t * 0.003 + p.ph);
      const sz = (0.011 + 0.008 * p.size) * q.s * 2.2 * tw;
      ctx.globalAlpha = 0.75 * fg * flick;
      ctx.drawImage(sprite(p.hue), q.sx - sz, q.sy - sz, sz * 2, sz * 2);
    });
    ctx.globalAlpha = 1;

    // ---- the search tree ----
    this.hits = [];
    const tmp = {}, tmp2 = {};
    // edges first, so beads sit on top of them
    const polylines = new Map();
    for (const n of this.scene.values()) {
      if (!n.parentId) continue;
      const p = this.scene.get(n.parentId);
      if (!p) continue;
      const pts = this.curve(p, n);
      polylines.set(n.id, pts);
      const onPath = (n.kind === 'cand' && n.best) || n.onBestPath;
      const fg = this.fog(pts[Math.floor(pts.length / 2)].d);
      const a = Math.min(n.alpha, p.alpha) * fg * flick;
      const hue = (n.hue + p.hue) / 2;
      const width = Math.max(0.8, 0.017 * pts[Math.floor(pts.length / 2)].s) * (onPath ? 1.9 : 1);
      ctx.lineWidth = width;
      ctx.setLineDash(n.bound && !onPath ? [2, 5] : []);
      ctx.strokeStyle = onPath
        ? `hsla(${hue.toFixed(0)},100%,${this.final ? 82 : 70}%,${(0.95 * a).toFixed(3)})`
        : `hsla(${hue.toFixed(0)},90%,62%,${((n.bound ? 0.3 : 0.62) * a).toFixed(3)})`;
      ctx.beginPath();
      pts.forEach((q, i) => (i ? ctx.lineTo(q.sx, q.sy) : ctx.moveTo(q.sx, q.sy)));
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // neuron dendrites: short branching filaments around every real bead
    for (const n of this.scene.values()) {
      if (n.kind === 'root' && n.alpha < 0.05) continue;
      this.project(n.x, n.y, n.z, tmp);
      const rnd = mulberry32(n.seed);
      const fg = this.fog(tmp.d) * n.alpha * flick;
      const count = n.kind === 'root' ? 9 : 5;
      for (let i = 0; i < count; i++) {
        let dx = rnd() * 2 - 1, dy = rnd() * 2 - 1, dz = rnd() * 2 - 1;
        const len = Math.hypot(dx, dy, dz) || 1;
        dx /= len; dy /= len; dz /= len;
        const L = (0.1 + rnd() * 0.17) * (n.kind === 'root' ? 1.3 : 1);
        const sw = reduceMotion ? 0 : 0.02 * Math.sin(t * 0.0014 + n.seed % 7 + i);
        let x = n.x, y = n.y, z = n.z, prev = tmp;
        ctx.strokeStyle = `hsla(${n.hue.toFixed(0)},95%,66%,${(0.34 * fg).toFixed(3)})`;
        ctx.lineWidth = Math.max(0.6, 0.011 * tmp.s);
        ctx.beginPath(); ctx.moveTo(tmp.sx, tmp.sy);
        const q = {};
        for (let seg = 0; seg < 3; seg++) {
          const l = L * (1 - seg * 0.28);
          x += (dx + sw) * l; y += (dy - sw) * l; z += (dz + sw) * l;
          dx += (rnd() - 0.5) * 0.7; dy += (rnd() - 0.5) * 0.7; dz += (rnd() - 0.5) * 0.7;
          this.project(x, y, z, q);
          ctx.lineTo(q.sx, q.sy);
        }
        ctx.stroke();
        const bs = 0.013 * q.s * 2.4;                  // a tiny bead on the tip
        ctx.globalAlpha = 0.65 * fg;
        ctx.drawImage(sprite(n.hue), q.sx - bs, q.sy - bs, bs * 2, bs * 2);
        ctx.globalAlpha = 1;
      }
    }

    // pulses of light travelling along the chosen line of play
    for (const [id, pts] of polylines) {
      const n = this.scene.get(id);
      const onPath = (n.kind === 'cand' && n.best) || n.onBestPath;
      const live = onPath || (this.hoverId === id);
      const count = onPath ? (this.final ? 3 : 2) : (live ? 2 : 0);
      for (let k = 0; k < count; k++) {
        const u = ((t / (this.final ? 900 : 1500)) + k / count + (n.seed % 100) / 100) % 1;
        const idx = u * (pts.length - 1), i0 = Math.floor(idx), f0 = idx - i0;
        const a = pts[i0], b = pts[Math.min(pts.length - 1, i0 + 1)];
        const sx = a.sx + (b.sx - a.sx) * f0, sy = a.sy + (b.sy - a.sy) * f0;
        const sz = Math.max(4, 0.03 * a.s * 2.4);
        ctx.globalAlpha = Math.min(n.alpha, 1) * this.fog(a.d) * 0.95;
        ctx.drawImage(sprite(50, true), sx - sz, sy - sz, sz * 2, sz * 2);
      }
    }
    ctx.globalAlpha = 1;

    // beads (the engine's candidate moves and replies), far ones first
    const order = [...this.scene.values()].sort((a, b) => (a.kind === 'root' ? 1 : 0) - (b.kind === 'root' ? 1 : 0));
    for (const n of order) {
      this.project(n.x, n.y, n.z, tmp2);
      const fg = this.fog(tmp2.d);
      const hover = this.hoverId === n.id;
      const isBest = (n.kind === 'cand' && n.best);
      const dim = n.bound && !isBest ? 0.55 : 1;
      const breathe = reduceMotion ? 1 : 1 + 0.08 * Math.sin(t * 0.004 + n.seed % 11);
      let rad = Math.max(0, n.r) * 0.0092 * tmp2.s * breathe * (hover ? 1.4 : 1);
      if (rad < 0.3) continue;
      const glow = rad * (isBest ? 2.9 : 2.2);
      ctx.globalAlpha = clamp(n.alpha, 0, 1) * fg * dim * flick * 0.62;
      ctx.drawImage(sprite(n.kind === 'root' ? 175 : n.hue, isBest && this.final), tmp2.sx - glow, tmp2.sy - glow, glow * 2, glow * 2);
      // bright core
      const core = Math.max(1.1, rad * 0.3);
      ctx.globalAlpha = clamp(n.alpha, 0, 1) * fg * flick;
      ctx.drawImage(sprite(n.hue, true), tmp2.sx - core * 2.2, tmp2.sy - core * 2.2, core * 4.4, core * 4.4);
      if (isBest || hover) {                       // a rotating halo ring around the chosen / hovered bead
        ctx.globalAlpha = clamp(n.alpha, 0, 1) * fg * 0.9;
        ctx.strokeStyle = `hsla(${this.final && isBest ? 48 : n.hue.toFixed(0)},100%,80%,0.9)`;
        ctx.lineWidth = Math.max(1, rad * 0.14);
        ctx.setLineDash([rad * 0.9, rad * 0.6]);
        ctx.lineDashOffset = -t * 0.02;
        ctx.beginPath(); ctx.arc(tmp2.sx, tmp2.sy, rad * 1.6, 0, Math.PI * 2); ctx.stroke();
        ctx.setLineDash([]);
      }
      if (n.kind !== 'root' && n.alpha > 0.5) this.hits.push({ id: n.id, sx: tmp2.sx, sy: tmp2.sy, rad: Math.max(rad * 1.3, 8) });
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  // A gently bowed curve between two nodes, sampled as a projected polyline.
  curve(a, b) {
    const pts = [];
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2 + 0.12, mz = (a.z + b.z) / 2;
    for (let i = 0; i <= 14; i++) {
      const u = i / 14, v = 1 - u;
      const x = v * v * a.x + 2 * v * u * mx + u * u * b.x;
      const y = v * v * a.y + 2 * v * u * my + u * u * b.y;
      const z = v * v * a.z + 2 * v * u * mz + u * u * b.z;
      pts.push(this.project(x, y, z, {}));
    }
    return pts;
  }

  // The projector base: concentric rings on the "floor" under the web.
  drawBase(ctx, flick) {
    const q = {}, q2 = {};
    const floorY = -1.12;
    for (let ring = 0; ring < 5; ring++) {
      const R = 0.5 + ring * 0.42;
      ctx.strokeStyle = `hsla(${185 - ring * 4},90%,60%,${((0.22 - ring * 0.03) * flick).toFixed(3)})`;
      ctx.lineWidth = ring === 0 ? 1.4 : 0.9;
      ctx.beginPath();
      for (let i = 0; i <= 72; i++) {
        const a = (i / 72) * Math.PI * 2;
        this.project(0.2 + R * 1.15 * Math.cos(a), floorY, R * Math.sin(a), q, false);
        i ? ctx.lineTo(q.sx, q.sy) : ctx.moveTo(q.sx, q.sy);
      }
      ctx.stroke();
    }
    ctx.strokeStyle = `hsla(185,90%,60%,${(0.12 * flick).toFixed(3)})`;       // spokes
    ctx.lineWidth = 0.7;
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      this.project(0.2, floorY, 0, q, false);
      this.project(0.2 + 2.1 * 1.15 * Math.cos(a), floorY, 2.1 * Math.sin(a), q2, false);
      ctx.beginPath(); ctx.moveTo(q.sx, q.sy); ctx.lineTo(q2.sx, q2.sy); ctx.stroke();
    }
  }
}
