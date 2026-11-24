// A 3D chess board you can rotate, drawn with three.js (web/vendor, MIT licence).
//
// This file only DRAWS: it knows nothing about chess rules. app.js tells it where the pieces are
// (setPosition), which squares to highlight (setHighlights) and gets told which square was clicked.
//
// Coordinates: one square = 1 unit. File a..h runs along x (a on the left as seen from White),
// rank 1..8 runs along -z (White's side is +z, the camera's default side). y is up.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const FILES = 'abcdefgh';
const BOARD_TOP = 0.1;                       // height of the playing surface
const PIECE_SCALE = 0.84;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);   // easeInOutCubic

const squareXZ = (sq) => ({ x: FILES.indexOf(sq[0]) - 3.5, z: 3.5 - (Number(sq[1]) - 1) });
const isLightSquare = (sq) => (FILES.indexOf(sq[0]) + Number(sq[1]) - 1) % 2 === 1;

// Returns the board API, or null if this browser/device cannot do WebGL (the page then keeps its flat board).
export function createBoard3D(container, handlers = {}) {
  const canvas = document.createElement('canvas');
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  } catch (e) {
    return null;
  }
  if (!renderer.getContext()) return null;
  container.appendChild(canvas);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, 0.5, 120);

  // soft reflections for the glossy pieces and polished wood
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

  scene.add(new THREE.HemisphereLight(0xfff4e4, 0x30241a, 0.55));
  const key = new THREE.DirectionalLight(0xfff0d8, 2.6);
  key.position.set(-5, 12, 7);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  Object.assign(key.shadow.camera, { left: -7, right: 7, top: 7, bottom: -7, near: 1, far: 35 });
  key.shadow.bias = -0.0004; key.shadow.normalBias = 0.03; key.shadow.radius = 4;
  scene.add(key);
  const rim = new THREE.DirectionalLight(0x9ccfff, 0.9);
  rim.position.set(7, 5, -8);
  scene.add(rim);

  // ---------------------------------------------------------------- the board
  const boardGroup = new THREE.Group();
  scene.add(boardGroup);
  const woodFrame = new THREE.MeshStandardMaterial({ color: 0x2c1a10, roughness: 0.5, metalness: 0.05, envMapIntensity: 0.5 });
  const frame = new THREE.Mesh(new THREE.BoxGeometry(9.5, 0.4, 9.5), woodFrame);
  frame.position.y = -0.2; frame.castShadow = true; frame.receiveShadow = true;
  boardGroup.add(frame);
  const inlay = new THREE.Mesh(new THREE.BoxGeometry(8.2, 0.06, 8.2),
    new THREE.MeshStandardMaterial({ color: 0xb98a4a, roughness: 0.35, metalness: 0.6 }));   // thin brass line
  inlay.position.y = 0.01; boardGroup.add(inlay);

  const lightMat = new THREE.MeshStandardMaterial({ color: 0xe8d6ae, roughness: 0.5, metalness: 0, envMapIntensity: 0.35 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x6d4a30, roughness: 0.45, metalness: 0, envMapIntensity: 0.4 });
  const squareGeo = new THREE.BoxGeometry(0.99, BOARD_TOP, 0.99);
  const squareMeshes = new Map();
  for (const f of FILES) for (let r = 1; r <= 8; r++) {
    const sq = f + r, { x, z } = squareXZ(sq);
    const m = new THREE.Mesh(squareGeo, isLightSquare(sq) ? lightMat : darkMat);
    m.position.set(x, BOARD_TOP / 2, z);
    m.receiveShadow = true;
    m.userData.sq = sq;
    boardGroup.add(m);
    squareMeshes.set(sq, m);
  }

  // a-h and 1-8 along the frame, upright for whoever sits on either side
  const labelTex = new Map();
  const label = (text) => {
    if (labelTex.has(text)) return labelTex.get(text);
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d');
    g.fillStyle = '#d6b072'; g.font = '600 40px system-ui, sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 32, 34);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    labelTex.set(text, t);
    return t;
  };
  const labelGeo = new THREE.PlaneGeometry(0.42, 0.42);
  const addLabel = (text, x, z, rotZ) => {
    const m = new THREE.Mesh(labelGeo, new THREE.MeshBasicMaterial({ map: label(text), transparent: true, depthWrite: false, toneMapped: false }));
    m.rotation.set(-Math.PI / 2, 0, rotZ);
    m.position.set(x, 0.004, z);
    m.raycast = () => {};
    boardGroup.add(m);
  };
  for (let i = 0; i < 8; i++) {
    addLabel(FILES[i], i - 3.5, 4.4, 0);            // White's edge
    addLabel(FILES[i], i - 3.5, -4.4, Math.PI);      // Black's edge, upright for Black
    addLabel(String(i + 1), -4.4, 3.5 - i, 0);
    addLabel(String(i + 1), 4.4, 3.5 - i, Math.PI);
  }

  const glowCanvas = document.createElement('canvas'); glowCanvas.width = glowCanvas.height = 256;
  const gg = glowCanvas.getContext('2d'), grad = gg.createRadialGradient(128, 128, 0, 128, 128, 128);
  grad.addColorStop(0, 'rgba(110, 150, 190, 0.5)'); grad.addColorStop(0.5, 'rgba(70, 100, 140, 0.16)'); grad.addColorStop(1, 'rgba(40, 60, 90, 0)');
  gg.fillStyle = grad; gg.fillRect(0, 0, 256, 256);
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(26, 26), new THREE.MeshBasicMaterial({
    map: new THREE.CanvasTexture(glowCanvas), transparent: true, depthWrite: false, toneMapped: false }));
  glow.rotation.x = -Math.PI / 2; glow.position.y = -0.42; glow.raycast = () => {};
  scene.add(glow);

  const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.ShadowMaterial({ opacity: 0.38 }));
  floor.rotation.x = -Math.PI / 2; floor.position.y = -0.4; floor.receiveShadow = true;
  floor.raycast = () => {};
  scene.add(floor);

  // ---------------------------------------------------------------- the pieces
  const makeMats = (color, eye) => ({
    body: new THREE.MeshPhysicalMaterial({ color, roughness: 0.3, metalness: 0.02, clearcoat: 0.55, clearcoatRoughness: 0.28, envMapIntensity: 0.9 }),
    eye: new THREE.MeshStandardMaterial({ color: eye, roughness: 0.4 }),
  });
  const MATS = { w: makeMats(0xf1e8d4, 0x1c1c20), b: makeMats(0x202026, 0xe9e1cf) };

  const lathe = (pts) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), 48);
  const sphere = (r) => new THREE.SphereGeometry(r, 28, 18);
  const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
  const baseRim = [[0, 0], [0.4, 0], [0.43, 0.03], [0.43, 0.09], [0.35, 0.15]];

  // Each piece is a list of parts: {geo, pos, scale, rot, eye}. They share geometry between all pieces of a type.
  const TEMPLATES = {};
  TEMPLATES.p = [
    { geo: lathe([...baseRim, [0.23, 0.22], [0.15, 0.36], [0.13, 0.5], [0.2, 0.54], [0.21, 0.58], [0.12, 0.62], [0, 0.62]]) },
    { geo: sphere(0.2), pos: [0, 0.76, 0] },
  ];
  TEMPLATES.r = [
    { geo: lathe([...baseRim, [0.27, 0.24], [0.24, 0.5], [0.26, 0.72], [0.34, 0.78], [0.34, 0.92], [0.0, 0.92]]) },
    ...Array.from({ length: 6 }, (_, i) => {
      const a = (i / 6) * Math.PI * 2;
      return { geo: box(0.16, 0.2, 0.15), pos: [Math.cos(a) * 0.27, 0.98, Math.sin(a) * 0.27], rot: [0, -a, 0] };
    }),
  ];
  TEMPLATES.b = [
    { geo: lathe([...baseRim, [0.22, 0.24], [0.15, 0.5], [0.13, 0.72], [0.22, 0.78], [0.24, 0.84], [0.13, 0.88], [0, 0.88]]) },
    { geo: sphere(0.2), pos: [0, 1.07, 0], scale: [1, 1.5, 1] },
    { geo: sphere(0.065), pos: [0, 1.42, 0] },
    { geo: new THREE.TorusGeometry(0.17, 0.035, 12, 36), pos: [0, 0.9, 0], rot: [Math.PI / 2, 0, 0] },
  ];
  TEMPLATES.q = [
    { geo: lathe([...baseRim, [0.24, 0.26], [0.17, 0.56], [0.15, 0.9], [0.27, 1.0], [0.31, 1.08], [0.2, 1.12], [0, 1.12]]) },
    { geo: new THREE.TorusGeometry(0.24, 0.045, 12, 40), pos: [0, 1.13, 0], rot: [Math.PI / 2, 0, 0] },
    ...Array.from({ length: 8 }, (_, i) => {
      const a = (i / 8) * Math.PI * 2;
      return { geo: sphere(0.065), pos: [Math.cos(a) * 0.26, 1.2, Math.sin(a) * 0.26] };
    }),
    { geo: sphere(0.1), pos: [0, 1.3, 0] },
  ];
  TEMPLATES.k = [
    { geo: lathe([...baseRim, [0.25, 0.28], [0.18, 0.62], [0.16, 0.98], [0.28, 1.08], [0.31, 1.15], [0.2, 1.2], [0, 1.2]]) },
    { geo: new THREE.TorusGeometry(0.22, 0.04, 12, 40), pos: [0, 1.2, 0], rot: [Math.PI / 2, 0, 0] },
    { geo: box(0.1, 0.36, 0.1), pos: [0, 1.46, 0] },
    { geo: box(0.3, 0.1, 0.1), pos: [0, 1.5, 0] },
  ];
  const horse = new THREE.Shape();      // the knight's head in profile: x = forward, y = up
  [[-0.30, 0.24], [-0.36, 0.46], [-0.34, 0.72], [-0.24, 0.94], [-0.12, 1.12], [-0.02, 1.26], [0.04, 1.4], [0.1, 1.24],
   [0.2, 1.14], [0.38, 0.98], [0.54, 0.8], [0.58, 0.66], [0.5, 0.56], [0.38, 0.6], [0.3, 0.7], [0.22, 0.62], [0.16, 0.5],
   [0.26, 0.36], [0.32, 0.24]]
    .forEach(([x, y], i) => (i ? horse.lineTo(x, y) : horse.moveTo(x, y)));
  const horseGeo = new THREE.ExtrudeGeometry(horse, { depth: 0.26, bevelEnabled: true, bevelThickness: 0.07, bevelSize: 0.06, bevelSegments: 4 });
  horseGeo.translate(0, 0, -0.13);
  TEMPLATES.n = [
    { geo: lathe([...baseRim, [0.3, 0.2], [0.28, 0.26], [0, 0.26]]) },
    { geo: horseGeo },
    { geo: sphere(0.038), pos: [0.3, 0.98, 0.2], eye: true },
    { geo: sphere(0.038), pos: [0.3, 0.98, -0.2], eye: true },
  ];

  function makePiece(ch) {
    const color = ch === ch.toUpperCase() ? 'w' : 'b';
    const type = ch.toLowerCase();
    const inner = new THREE.Group();
    for (const part of TEMPLATES[type]) {
      const mesh = new THREE.Mesh(part.geo, part.eye ? MATS[color].eye : MATS[color].body);
      if (part.pos) mesh.position.set(...part.pos);
      if (part.scale) mesh.scale.set(...part.scale);
      if (part.rot) mesh.rotation.set(...part.rot);
      mesh.castShadow = true; mesh.receiveShadow = true;
      inner.add(mesh);
    }
    inner.scale.setScalar(PIECE_SCALE);
    const obj = new THREE.Group();
    obj.add(inner);
    obj.userData.type = type; obj.userData.color = color;
    return obj;
  }

  const pieceLayer = new THREE.Group();
  scene.add(pieceLayer);
  const pieceMap = new Map();          // square -> {ch, obj}
  let initialised = false;

  // A knight faces the opponent, turned a little toward the middle of the board so you see its profile.
  const faceKnight = (obj, sq) => {
    if (obj.userData.type !== 'n') return;
    const white = obj.userData.color === 'w', toCentre = FILES.indexOf(sq[0]) < 4 ? 1 : -1;
    obj.children[0].rotation.y = white ? Math.PI / 2 - 0.65 * toCentre : -Math.PI / 2 + 0.65 * toCentre;
  };
  const place = (obj, sq) => { const { x, z } = squareXZ(sq); obj.position.set(x, BOARD_TOP, z); obj.userData.sq = sq; faceKnight(obj, sq); };

  // ---------------------------------------------------------------- animation
  const tweens = [];
  function tween(dur, update, done, delay = 0) {
    tweens.push({ t0: performance.now() + delay, dur, update, done, started: false });
    dirty = true;
  }
  function finishAnimations() {
    for (const tw of tweens.splice(0)) { tw.update(1); if (tw.done) tw.done(); }
  }
  function runTweens(now) {
    for (let i = tweens.length - 1; i >= 0; i--) {
      const tw = tweens[i];
      if (now < tw.t0) continue;
      const k = clamp((now - tw.t0) / tw.dur, 0, 1);
      tw.update(k);
      if (k >= 1) { tweens.splice(i, 1); if (tw.done) tw.done(); }
    }
    if (tweens.length) dirty = true;
  }
  const pop = (obj, delay = 0, dur = 300) => {
    obj.scale.setScalar(0.001);
    tween(dur, (k) => obj.scale.setScalar(Math.max(0.001, ease(k) * (1 + 0.12 * Math.sin(k * Math.PI)))), () => obj.scale.setScalar(1), delay);
  };
  const vanish = (entry, delay) => {
    tween(240, (k) => obj3(entry).scale.setScalar(Math.max(0.001, 1 - ease(k))), () => pieceLayer.remove(entry.obj), delay);
  };
  const obj3 = (entry) => entry.obj;

  function slide(entry, toSq, dur, capture) {
    const from = entry.obj.position.clone();
    const { x, z } = squareXZ(toSq);
    const lift = entry.obj.userData.type === 'n' ? 0.8 : 0.3;
    entry.obj.userData.sq = toSq;
    faceKnight(entry.obj, toSq);
    tween(dur, (k) => {
      const e = ease(k);
      entry.obj.position.set(from.x + (x - from.x) * e, BOARD_TOP + Math.sin(k * Math.PI) * lift, from.z + (z - from.z) * e);
    }, () => landed(entry, toSq, capture));
    return dur;
  }

  // When a piece arrives: it squashes a little, as if it had weight, and a ring ripples out from its square.
  function landed(entry, sq, capture) {
    const obj = entry.obj;
    tween(240, (k) => {
      const s = Math.sin(k * Math.PI);
      obj.scale.set(1 + 0.06 * s, 1 - 0.1 * s, 1 + 0.06 * s);
    }, () => obj.scale.setScalar(1));
    ripple(sq, capture);
  }

  // ---- your own piece: lifted off the board while selected, then set down again ----
  const LIFT = 0.2;
  let lifted = null;                                      // {entry, ready}: the currently selected piece
  function setDown(entry) {
    const inner = entry.obj.children[0], from = inner.position.y;
    if (from === 0) return;
    tween(200, (k) => { inner.position.y = from * (1 - ease(k)); });
  }
  function liftSelected(sq) {
    const entry = sq ? pieceMap.get(sq) : null;
    if (lifted && lifted.entry === entry) return;
    if (lifted) { const old = lifted; lifted = null; setDown(old.entry); }
    if (!entry) return;
    const me = lifted = { entry, ready: false };
    const inner = entry.obj.children[0], from = inner.position.y;
    tween(180, (k) => { inner.position.y = from + (LIFT - from) * ease(k); }, () => { me.ready = true; });
  }

  function rebuild(next, intro) {
    for (const e of pieceMap.values()) pieceLayer.remove(e.obj);
    pieceMap.clear();
    lifted = null;
    let i = 0;
    for (const [sq, ch] of Object.entries(next)) {
      const obj = makePiece(ch);
      place(obj, sq);
      pieceLayer.add(obj);
      pieceMap.set(sq, { ch, obj });
      if (intro) pop(obj, 40 + (FILES.indexOf(sq[0]) + Number(sq[1])) * 22 + (i++ % 3) * 10, 380);
    }
    dirty = true;
  }

  const samePosition = (next) => {
    const squares = Object.keys(next);
    return squares.length === pieceMap.size && squares.every((sq) => pieceMap.has(sq) && pieceMap.get(sq).ch === next[sq]);
  };

  // next: {"e4": "P", ...}. opts: {lastMove: [from,to], animate, intro}
  function setPosition(next, opts = {}) {
    // Nothing changed? Then leave any running animation alone. (The page redraws once more right after your
    // own move; fast-forwarding here would make your move appear instantly instead of sliding.)
    if (initialised && !opts.intro && samePosition(next)) return;
    finishAnimations();
    if (!initialised || opts.intro) { rebuild(next, opts.intro); initialised = true; return; }
    const keep = new Map(), removed = new Map(), added = new Map();
    for (const [sq, e] of pieceMap) (next[sq] === e.ch ? keep : removed).set(sq, e);
    for (const sq of Object.keys(next)) if (!keep.has(sq)) added.set(sq, next[sq]);
    if (!removed.size && !added.size) return;
    const animate = !!opts.animate;

    const moves = [];
    if (opts.lastMove) {                                   // the move that was just played
      const [from, to] = opts.lastMove;
      if (removed.has(from) && added.has(to)) {
        moves.push({ entry: removed.get(from), to, ch: added.get(to) });
        removed.delete(from); added.delete(to);
      }
    }
    for (const [sq, ch] of [...added]) {                   // others that moved too (the rook when castling)
      let best = null, bd = 1e9;
      for (const [rsq, e] of removed) {
        if (e.ch !== ch) continue;
        const a = squareXZ(rsq), b = squareXZ(sq), d = Math.hypot(a.x - b.x, a.z - b.z);
        if (d < bd) { bd = d; best = rsq; }
      }
      if (best) { moves.push({ entry: removed.get(best), to: sq, ch }); removed.delete(best); added.delete(sq); }
    }

    // rebuild the lookup for the new position
    const newMap = new Map(keep);
    let longest = 0;
    const capture = removed.size > 0;                      // something is left over with no square to go to: it was taken
    for (const m of moves) {
      const a = m.entry.obj.position, b = squareXZ(m.to);
      const dur = animate ? clamp(380 + Math.hypot(a.x - b.x, a.z - b.z) * 70, 380, 850) : 0;
      if (animate) { slide(m.entry, m.to, dur, capture); longest = Math.max(longest, dur); }
      else { place(m.entry.obj, m.to); }
      if (m.ch !== m.entry.ch) {                           // promotion: the pawn becomes the new piece on arrival
        const entry = m.entry;
        const swap = () => {
          pieceLayer.remove(entry.obj);
          entry.obj = makePiece(m.ch); place(entry.obj, m.to); pieceLayer.add(entry.obj);
          if (animate) pop(entry.obj, 0, 380);
        };
        if (animate) tween(dur, () => {}, swap); else swap();
        entry.ch = m.ch;
      }
      newMap.set(m.to, m.entry);
    }
    for (const [, e] of removed) {                         // captured: shrink away as the capturer arrives
      if (animate) vanish(e, longest * 0.55); else pieceLayer.remove(e.obj);
    }
    for (const [sq, ch] of added) {                        // appeared from nowhere (e.g. a position was set)
      const obj = makePiece(ch); place(obj, sq); pieceLayer.add(obj);
      if (animate) pop(obj, longest);
      newMap.set(sq, { ch, obj });
    }
    pieceMap.clear();
    for (const [sq, e] of newMap) pieceMap.set(sq, e);
    dirty = true;
  }

  // ---------------------------------------------------------------- highlights (flat glowing marks on squares)
  const flat = (geo, color, opacity) => {
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, toneMapped: false }));
    m.rotation.x = -Math.PI / 2; m.renderOrder = 2; m.visible = false; m.raycast = () => {};
    scene.add(m);
    return m;
  };
  const squareGeoFlat = new THREE.PlaneGeometry(0.97, 0.97);
  const selectedMark = flat(squareGeoFlat, 0xffd84a, 0.55);
  const lastMarks = [flat(squareGeoFlat, 0xf0b93a, 0.3), flat(squareGeoFlat, 0xf0b93a, 0.3)];
  const checkMark = flat(new THREE.CircleGeometry(0.55, 40), 0xff3b30, 0.6);
  const dotGeo = new THREE.CircleGeometry(0.16, 32), ringGeo = new THREE.RingGeometry(0.34, 0.45, 48);
  const dots = [], rings = [];
  let pulsing = false;

  // A ring that spreads out from a square when a piece lands (orange and bigger for a capture).
  const rippleGeo = new THREE.RingGeometry(0.3, 0.4, 56);
  const ripples = [0, 1, 2].map(() => flat(rippleGeo, 0xe3bd6e, 0));
  let ripplesStarted = 0;
  function ripple(sq, capture) {
    ripplesStarted++;
    const m = ripples.find((r) => !r.visible) || ripples[0];
    const { x, z } = squareXZ(sq);
    m.position.set(x, BOARD_TOP + 0.016, z);
    m.material.color.setHex(capture ? 0xff7a45 : 0xe3bd6e);
    m.visible = true;
    const reach = capture ? 2.1 : 1.5;
    tween(capture ? 650 : 520, (k) => {
      m.scale.setScalar(0.5 + ease(k) * reach);
      m.material.opacity = 0.85 * (1 - k) * (1 - k);
    }, () => { m.visible = false; });
  }
  const put = (mesh, sq, y = BOARD_TOP + 0.004) => { const { x, z } = squareXZ(sq); mesh.position.set(x, y, z); mesh.visible = true; };

  function setHighlights(h = {}) {
    for (const m of [selectedMark, checkMark, ...lastMarks, ...dots, ...rings]) m.visible = false;
    liftSelected(h.selected);                              // your selected piece floats up off the board
    if (h.lastMove) h.lastMove.forEach((sq, i) => put(lastMarks[i], sq));
    if (h.check) put(checkMark, h.check, BOARD_TOP + 0.006);
    if (h.selected) put(selectedMark, h.selected, BOARD_TOP + 0.008);
    let d = 0, r = 0;
    for (const t of h.targets || []) {
      let m;
      if (t.capture) { m = rings[r] || (rings[r] = flat(ringGeo, 0xff7a45, 0.9)); r++; }
      else { m = dots[d] || (dots[d] = flat(dotGeo, 0x2fe0c8, 0.9)); d++; }
      put(m, t.sq, BOARD_TOP + 0.012);
    }
    pulsing = !!(h.targets && h.targets.length);
    dirty = true;
  }

  // ---------------------------------------------------------------- X-ray: where the engine's search went
  // setHeat(levels, moves): `levels` is 64 numbers 0..1 (a1..h8) = how much of the search went behind the engine's
  // moves to that square; `moves` is its top candidates [{from, to, share 0..1, pct}]. Drawn as:
  //   - a glowing column on each square, as tall as the effort spent there (yellow -> red),
  //   - an arrow from the piece to the square for each top candidate, as thick as its effort,
  //   - a percentage label over the top candidates' columns.
  // setHeat(null) fades it all out.
  const layers = { red: null, blue: null };   // one THREE.Group per picture: the engine's search (red), your options (blue)
  let heatToken = 0;
  // two palettes: 'red' = where the engine's own search went (yellow -> orange -> red),
  //               'blue' = your best options on your turn (pale cyan -> deep blue)
  let palette = 'red';
  const heatColor = (v) => (palette === 'blue'
    ? new THREE.Color().setHSL((190 + 35 * v) / 360, 0.95, 0.68 - 0.18 * v)
    : new THREE.Color().setHSL((55 - 55 * v) / 360, 1, 0.56 - 0.08 * v));
  const columnGeo = new THREE.BoxGeometry(0.8, 1, 0.8);
  const columnEdges = new THREE.EdgesGeometry(columnGeo);
  const xrayLabelGeo = new THREE.PlaneGeometry(0.62, 0.31);
  const labelTextures = new Map();
  function labelTexture(text, color) {
    const key = text + color;
    if (labelTextures.has(key)) return labelTextures.get(key);
    const c = document.createElement('canvas'); c.width = 256; c.height = 128;
    const g = c.getContext('2d');
    g.fillStyle = 'rgba(12,14,20,0.66)';
    g.beginPath(); g.roundRect(8, 16, 240, 96, 48); g.fill();
    g.fillStyle = '#f5ecd8'; g.font = '800 62px system-ui, "Segoe UI", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(text, 128, 66);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    labelTextures.set(key, t);
    return t;
  }
  function arrowMesh(from, to, width, color, opacity) {
    const a = squareXZ(from), b = squareXZ(to);
    const dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz);
    const head = Math.min(0.42, len * 0.4), hw = Math.max(width * 2.4, 0.3), start = 0.22;
    const shape = new THREE.Shape();
    shape.moveTo(start, -width / 2); shape.lineTo(len - head, -width / 2); shape.lineTo(len - head, -hw / 2);
    shape.lineTo(len - 0.08, 0); shape.lineTo(len - head, hw / 2); shape.lineTo(len - head, width / 2);
    shape.lineTo(start, width / 2); shape.closePath();
    const mesh = new THREE.Mesh(new THREE.ShapeGeometry(shape), new THREE.MeshBasicMaterial({
      color, transparent: true, opacity: 0, depthTest: false, depthWrite: false, toneMapped: false, side: THREE.DoubleSide,
    }));
    mesh.rotation.x = -Math.PI / 2;
    const holder = new THREE.Group();
    holder.position.set(a.x, BOARD_TOP + 0.05, a.z);
    holder.rotation.y = Math.atan2(-dz, dx);
    holder.add(mesh);
    mesh.userData.opacity = opacity; mesh.renderOrder = 6; mesh.raycast = () => {};
    return holder;
  }
  function disposeXray(group) {
    scene.remove(group);
    dirty = true;                 // redraw, or the last frame would keep showing the old picture
    group.traverse((o) => {
      if (o.material) { if (o.material.map && !labelTextures.size) o.material.map.dispose(); o.material.dispose(); }
      if (o.geometry && o.geometry !== columnGeo && o.geometry !== columnEdges && o.geometry !== xrayLabelGeo) o.geometry.dispose();
    });
  }
  function fadeXray(group, to, done) {
    const mats = [];
    group.traverse((o) => { if (o.material) mats.push(o); });
    const from = mats.map((o) => o.material.opacity);
    tween(to ? 480 : 260, (k) => { mats.forEach((o, i) => { o.material.opacity = from[i] + ((to ? o.userData.opacity : 0) - from[i]) * ease(k); }); }, done);
    dirty = true;
  }
  function setHeat(levels, moves = [], colors = 'red') {
    const token = ++heatToken;
    palette = colors;
    const blue = colors === 'blue';
    if (layers[colors]) { const old = layers[colors]; layers[colors] = null; fadeXray(old, false, () => disposeXray(old)); }
    if (!levels) return;
    const group = new THREE.Group();
    for (let i = 0; i < 64; i++) {
      const v = levels[i];
      if (v < 0.12) continue;
      const sq = FILES[i % 8] + (Math.floor(i / 8) + 1), { x, z } = squareXZ(sq), color = heatColor(v);
      const h = 0.1 + 1.15 * v * v;
      const tile = new THREE.Mesh(squareGeoFlat, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0, depthWrite: false, toneMapped: false }));
      tile.rotation.x = -Math.PI / 2; tile.position.set(x, BOARD_TOP + 0.003, z); tile.userData.opacity = 0.15 + 0.3 * v; tile.renderOrder = 1;
      const col = new THREE.Mesh(columnGeo, new THREE.MeshBasicMaterial({
        color, transparent: true, opacity: 0, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending,
      }));
      if (blue) { col.scale.x = 0.55; col.scale.z = 0.55; }    // blue stands inside red where both are shown
      col.scale.y = h; col.position.set(x, BOARD_TOP + h / 2, z); col.userData.opacity = 0.1 + 0.22 * v; col.renderOrder = 4;
      const edges = new THREE.LineSegments(columnEdges, new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0, depthWrite: false, toneMapped: false }));
      if (blue) { edges.scale.x = 0.55; edges.scale.z = 0.55; }
      edges.scale.y = h; edges.position.copy(col.position); edges.userData.opacity = 0.35 + 0.5 * v; edges.renderOrder = 5;
      for (const m of [tile, col, edges]) { m.raycast = () => {}; group.add(m); }
    }
    moves.forEach((mv, rank) => {
      const color = heatColor(Math.max(0.35, mv.share));
      group.add(arrowMesh(mv.from, mv.to, 0.05 + 0.09 * mv.share, color, 0.3 + 0.3 * mv.share));
    });
    // one label per target square (moves to the same square share it), so labels never sit on top of each other
    const byTarget = new Map();
    moves.forEach((mv) => byTarget.set(mv.to, (byTarget.get(mv.to) || 0) + mv.pct));
    const most = Math.max(1, ...byTarget.values());
    for (const [sq, pct] of byTarget) {
      const { x, z } = squareXZ(sq), color = heatColor(Math.max(0.35, pct / most));
      const label = new THREE.Sprite(new THREE.SpriteMaterial({
        map: labelTexture(`${pct}%`, '#' + color.getHexString()), transparent: true, opacity: 0, depthTest: false, depthWrite: false, toneMapped: false,
      }));
      label.scale.set(0.66, 0.33, 1);         // under a square wide, so neighbours never touch
      // upright, low, at the front edge of its own square: neighbouring labels are a whole square apart
      const edge = (blue ? -0.25 : 0.25) * (whiteSide ? 1 : -1);   // red at the front edge of the square, blue at the back
      label.position.set(x, BOARD_TOP + 0.26, z + edge);
      label.userData.opacity = 0.8; label.renderOrder = 7; label.raycast = () => {};
      group.add(label);
    }
    scene.add(group);
    layers[colors] = group;
    if (token === heatToken) fadeXray(group, true);
  }

  // ---------------------------------------------------------------- a badge floating over a square (the grade of your move)
  const badgeTextures = new Map();
  function badgeTexture(symbol, color) {
    const key = symbol + color;
    if (badgeTextures.has(key)) return badgeTextures.get(key);
    const c = document.createElement('canvas'); c.width = c.height = 160;
    const g = c.getContext('2d');
    g.shadowColor = 'rgba(0,0,0,0.55)'; g.shadowBlur = 14; g.shadowOffsetY = 4;
    g.beginPath(); g.arc(80, 76, 56, 0, Math.PI * 2); g.fillStyle = color; g.fill();
    g.shadowColor = 'transparent'; g.lineWidth = 7; g.strokeStyle = 'rgba(255,255,255,0.92)'; g.stroke();
    g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `800 ${symbol.length > 1 ? 52 : 64}px system-ui, "Segoe UI", sans-serif`;
    g.fillText(symbol, 80, 80);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    badgeTextures.set(key, t);
    return t;
  }
  let badge = null;                                        // {sprite, sq}
  function setBadge(sq, spec) {
    if (badge) { scene.remove(badge.sprite); badge.sprite.material.dispose(); badge = null; }
    dirty = true;
    if (!sq || !spec) return;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map: badgeTexture(spec.symbol, spec.color), transparent: true, depthTest: false, depthWrite: false, toneMapped: false }));
    sprite.renderOrder = 20; sprite.raycast = () => {};
    const { x, z } = squareXZ(sq);
    sprite.position.set(x, BOARD_TOP + 1.85, z);
    sprite.scale.setScalar(0.001);
    scene.add(sprite);
    badge = { sprite, sq };
    tween(340, (k) => sprite.scale.setScalar(Math.max(0.001, 0.95 * ease(k) * (1 + 0.18 * Math.sin(k * Math.PI)))));
  }

  // ---------------------------------------------------------------- camera: drag to orbit, wheel/pinch to zoom
  const cam = { theta: 0, phi: 0.88, radius: 19.5, vtheta: 0, vphi: 0, target: new THREE.Vector3(0, 0.15, 0.35) };
  const DEFAULT = { phi: 0.88, radius: 19.5 };
  let whiteSide = true, dirty = true;

  // Overlays (title, controls) cover the top/bottom of the window. `insets` is how many pixels they take,
  // so the board can be centred in, and fitted to, the space that is left.
  const insets = { top: 0, bottom: 0, right: 0, left: 0 };
  let fit = 1;                      // how much farther away the camera must sit for the board to fit this window
  function updateProjection() {
    const w = container.clientWidth, h = container.clientHeight;
    if (!w || !h) return;
    const freeH = Math.max(160, h - insets.top - insets.bottom), freeW = Math.max(240, w - insets.right - insets.left);
    fit = Math.max(h / freeW, 0.8 * h / freeH, 0.8);
    camera.aspect = w / h;
    const shiftY = (insets.top + (h - insets.bottom)) / 2 - h / 2;      // move the picture to the middle of the free area
    const shiftX = (insets.left - insets.right) / 2;
    camera.setViewOffset(w, h, -shiftX, -shiftY, w, h);
    camera.updateProjectionMatrix();
    dirty = true;
  }
  function updateCamera() {
    const s = Math.sin(cam.phi), r = cam.radius * fit;
    camera.position.set(cam.target.x + r * s * Math.sin(cam.theta), cam.target.y + r * Math.cos(cam.phi), cam.target.z + r * s * Math.cos(cam.theta));
    camera.lookAt(cam.target);
  }
  function orbitTo(theta, phi, radius, dur = 700) {
    const t0 = cam.theta, p0 = cam.phi, r0 = cam.radius;
    let dt = theta - t0; dt = Math.atan2(Math.sin(dt), Math.cos(dt));            // shortest way round
    cam.vtheta = cam.vphi = 0;
    tween(dur, (k) => { const e = ease(k); cam.theta = t0 + dt * e; cam.phi = p0 + (phi - p0) * e; cam.radius = r0 + (radius - r0) * e; });
  }
  function setOrientation(white, instant = false) {
    whiteSide = white;
    const theta = white ? 0 : Math.PI;
    if (instant) { cam.theta = theta; cam.phi = DEFAULT.phi; cam.radius = DEFAULT.radius; dirty = true; }
    else orbitTo(theta, DEFAULT.phi, DEFAULT.radius);
  }

  const pointers = new Map();
  let dragged = false, downAt = null, pinch = 0, downButton = 0;
  // No browser menu on the board: a canvas would otherwise offer "Save image as...". Right-click is ours.
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('dragstart', (e) => e.preventDefault());
  canvas.addEventListener('pointerdown', (e) => {
    downButton = e.button;
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 1) { dragged = false; downAt = { x: e.clientX, y: e.clientY }; cam.vtheta = cam.vphi = 0; }
    if (pointers.size === 2) { const [a, b] = [...pointers.values()]; pinch = Math.hypot(a.x - b.x, a.y - b.y); dragged = true; }
  });
  canvas.addEventListener('pointermove', (e) => {
    const p = pointers.get(e.pointerId);
    if (!p) { hover(e); return; }
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    p.x = e.clientX; p.y = e.clientY;
    if (pointers.size === 2) {                                   // pinch to zoom
      const [a, b] = [...pointers.values()], d = Math.hypot(a.x - b.x, a.y - b.y);
      cam.radius = clamp(cam.radius * (pinch / d), 12, 42); pinch = d; dirty = true; return;
    }
    if (!dragged && Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > 5) dragged = true;
    if (dragged) {
      cam.theta -= dx * 0.008; cam.phi = clamp(cam.phi - dy * 0.006, 0.18, 1.45);
      cam.vtheta = -dx * 0.004; cam.vphi = -dy * 0.003;
      dirty = true;
    }
  });
  const end = (e) => {
    const wasClick = pointers.size === 1 && !dragged && pointers.has(e.pointerId);
    pointers.delete(e.pointerId);
    if (wasClick && e.type === 'pointerup') {
      if (downButton === 0) { const sq = pick(e.clientX, e.clientY); if (sq && handlers.onSquare) handlers.onSquare(sq); }
      else if (downButton === 2 && handlers.onCancel) handlers.onCancel();      // right-click: let go of the selected piece
    }
  };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); cam.radius = clamp(cam.radius * Math.exp(e.deltaY * 0.001), 12, 42); dirty = true; }, { passive: false });
  canvas.addEventListener('dblclick', () => orbitTo(whiteSide ? 0 : Math.PI, DEFAULT.phi, DEFAULT.radius));
  canvas.tabIndex = 0;
  canvas.setAttribute('role', 'application');
  canvas.setAttribute('aria-label', '3D chess board. Click a piece, then a highlighted square. Drag to rotate, scroll to zoom, double-click to reset the view.');
  canvas.addEventListener('keydown', (e) => {
    const k = { ArrowLeft: [-0.12, 0], ArrowRight: [0.12, 0], ArrowUp: [0, -0.08], ArrowDown: [0, 0.08] }[e.key];
    if (!k) return;
    e.preventDefault(); cam.theta += k[0]; cam.phi = clamp(cam.phi + k[1], 0.18, 1.45); dirty = true;
  });

  // ---------------------------------------------------------------- picking
  const raycaster = new THREE.Raycaster(), ndc = new THREE.Vector2();
  function pick(clientX, clientY) {
    const r = canvas.getBoundingClientRect();
    ndc.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    const hit = raycaster.intersectObjects([...squareMeshes.values(), pieceLayer], true)[0];
    if (!hit) return null;
    for (let o = hit.object; o; o = o.parent) if (o.userData.sq) return o.userData.sq;
    return null;
  }
  function hover(e) {
    const sq = pick(e.clientX, e.clientY);
    canvas.style.cursor = sq && handlers.canClick && handlers.canClick(sq) ? 'pointer' : '';
  }

  // ---------------------------------------------------------------- loop
  function resize() {
    const w = container.clientWidth, h = container.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    updateProjection();
  }
  new ResizeObserver(resize).observe(container);
  resize();
  updateCamera();

  function tick(now) {
    requestAnimationFrame(tick);
    runTweens(now);
    if (pointers.size === 0 && (Math.abs(cam.vtheta) > 1e-4 || Math.abs(cam.vphi) > 1e-4)) {       // coast after a drag
      cam.theta += cam.vtheta; cam.phi = clamp(cam.phi + cam.vphi, 0.18, 1.45);
      cam.vtheta *= 0.92; cam.vphi *= 0.92; dirty = true;
    }
    if (pulsing) {
      const s = 1 + 0.12 * Math.sin(now * 0.006);
      for (const m of dots) m.scale.setScalar(s);
      for (const m of rings) m.scale.setScalar(2 - s);
      dirty = true;
    }
    if (badge) {                                           // the grade badge floats gently
      const { x, z } = squareXZ(badge.sq);
      badge.sprite.position.set(x, BOARD_TOP + 1.85 + 0.05 * Math.sin(now * 0.004), z);
      dirty = true;
    }
    if (lifted && lifted.ready) {                          // the lifted piece hovers with a gentle bob
      lifted.entry.obj.children[0].position.y = LIFT + 0.025 * Math.sin(now * 0.006);
      dirty = true;
    }
    if (dirty) { updateCamera(); renderer.render(scene, camera); dirty = false; }
  }
  requestAnimationFrame(tick);

  return {
    setPosition, setHighlights, setOrientation, setBadge, setHeat,
    resetView: () => orbitTo(whiteSide ? 0 : Math.PI, DEFAULT.phi, DEFAULT.radius),
    // What is on the board right now (for automated tests): each piece's square, type and 3D position.
    debug: () => ({ xray: layers.red || layers.blue ? { palette: layers.red ? 'red' : 'blue', red: !!layers.red, blue: !!layers.blue } : null,
      layer: pieceLayer.children.length, tweens: tweens.length, ripples: ripples.filter((r) => r.visible).length, ripplesStarted,
      lifted: lifted ? lifted.entry.obj.userData.sq : null, badge: badge ? badge.sq : null, pointersDown: pointers.size,
      pieces: [...pieceMap].map(([sq, e]) => ({ sq, ch: e.ch, x: e.obj.position.x, y: e.obj.position.y, z: e.obj.position.z, scale: e.obj.scale.x,
        lift: e.obj.children[0].position.y, type: e.obj.userData.type })),
    }),
    // Resolves once every piece has finished moving (so the engine does not answer on top of your move).
    idle: () => new Promise((resolve) => { const check = () => (tweens.length === 0 ? resolve() : requestAnimationFrame(check)); check(); }),
    // Jump the camera somewhere exact (for screenshots and tests): {theta, phi, radius, at: [x, y, z]}.
    look(o) {
      if (o.theta !== undefined) cam.theta = o.theta;
      if (o.phi !== undefined) cam.phi = o.phi;
      if (o.radius !== undefined) cam.radius = o.radius;
      if (o.at) cam.target.set(...o.at);
      cam.vtheta = cam.vphi = 0; dirty = true;
    },
    // Where a square's centre is on the page, in CSS pixels (used by the automated tests).
    screenPos(sq) {
      const { x, z } = squareXZ(sq);
      updateCamera(); camera.updateMatrixWorld();
      const r = canvas.getBoundingClientRect(), v = new THREE.Vector3();
      let fallback = null;
      // Try points above the square's centre (top of a piece first: it is the least hidden), then spots across the
      // square's surface, in case a piece in front of it is in the way. Returns the first one that really hits it.
      const spots = [0.9, 0.7, 0.5, 0.3, 0.12].map((h) => [0, h, 0]);
      for (const dz of [0.3, 0, -0.3, 0.42, -0.42]) for (const dx of [0, 0.3, -0.3, 0.42, -0.42]) spots.push([dx, 0.11, dz]);
      for (const [dx, h, dz] of spots) {
        v.set(x + dx, BOARD_TOP + h, z + dz).project(camera);
        const px = r.left + ((v.x + 1) / 2) * r.width, py = r.top + ((1 - v.y) / 2) * r.height;
        fallback = fallback || { x: px, y: py };
        if (pick(px, py) === sq) return { x: px, y: py };
      }
      return fallback;
    },
    setInsets(top, bottom, right = 0, left = 0) { insets.top = Math.max(0, top); insets.bottom = Math.max(0, bottom); insets.right = Math.max(0, right); insets.left = Math.max(0, left); updateProjection(); },
    camera: cam,
  };
}
