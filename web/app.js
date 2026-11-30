// Board UI. All chess logic lives in the engine (WebAssembly, in worker.js); this file only
// draws the position, collects clicks and asks the engine to validate and play moves.
import { createBoard3D } from './board3d.js';
import { SidePanel, lineToSan } from './sidepanel.js';
import { installPieceSprite, pieceSvg } from './pieces2d.js';
installPieceSprite();
import { GRADES } from './grading.js';
import { Review } from './review.js';
import { buildPgn, resultTag } from './pgn.js';
import { play as playSound, isMuted, setMuted } from './sound.js';
import {
  Feedback, graphTip, plyFromGraphClick, renderAccuracy, renderDetail, renderEvalGraph, renderLegend, renderMoveList, renderSummary,
} from './reviewui.js';

// Difficulty = how many half-moves the engine may look ahead (depth) and how long it may think (ms).
// minMs is a pause so quick replies do not feel instant; it does not change how well the engine plays.
const LEVELS = {
  easy:   { depth: 2,  ms: 200,  minMs: 350 },
  medium: { depth: 4,  ms: 600,  minMs: 250 },
  hard:   { depth: 64, ms: 1000, minMs: 0 },
};
const GLYPH = {
  K: '♚', Q: '♛', R: '♜', B: '♝', N: '♞', P: '♟',  // solid glyphs for both colours, coloured with CSS
  k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟',
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const RESULT_TEXT = ['', 'Checkmate', 'Stalemate', 'Draw by repetition', 'Draw by the fifty-move rule', 'Draw by insufficient material'];

// Talks to a Web Worker that runs its own copy of the engine: send {cmd, arg}, get the answer back.
function makeRpc(worker, onInfo = null) {
  let nextId = 1;
  const pending = new Map();
  worker.onmessage = (e) => {
    if (e.data.info) { if (onInfo) onInfo(e.data.info); return; }     // live search progress while the engine thinks
    const resolve = pending.get(e.data.id);
    pending.delete(e.data.id);
    if (resolve) resolve(e.data.value);
  };
  return (cmd, arg) => new Promise((resolve) => {
    const id = nextId++;
    pending.set(id, resolve);
    worker.postMessage({ id, cmd, arg });
  });
}
const call = makeRpc(new Worker('worker.js'), (info) => side && side.onInfo(info));            // plays the game
const analysisCall = makeRpc(new Worker('worker.js'));    // a second engine that only reviews moves, so grading never slows the game down

const boardEl = document.getElementById('board');
const statusEl = document.getElementById('status');
// The two segmented controls are radio groups; these wrappers read and set them like <select> elements.
const segment = (name) => ({
  get value() { return document.querySelector(`input[name=${name}]:checked`).value; },
  set value(v) { document.querySelector(`input[name=${name}][value=${v}]`).checked = true; },
  addEventListener: (type, fn) => document.querySelectorAll(`input[name=${name}]`).forEach((i) => i.addEventListener(type, fn)),
});
const sideEl = segment('side');
const levelEl = segment('level');
const turnEl = document.querySelector('.turn');
const resultEl = document.getElementById('result');
const toastEl = document.getElementById('toast');
const promoEl = document.getElementById('promo');

// ---- move review: every move is graded by the second engine ----
const feedback = new Feedback(document.getElementById('feedback'));
const mlRows = document.getElementById('ml-rows'), mlStatus = document.getElementById('ml-status');
const mlGraph = document.getElementById('ml-graph'), mlAcc = document.getElementById('ml-acc'), mlDetail = document.getElementById('ml-detail');
const historyBar = document.getElementById('historybar');
mlRows.tabIndex = -1;    // so the list itself can hold keyboard focus when no move is highlighted
let viewPly = null;      // null = the live game; otherwise how many half-moves of the game are being shown (0 = the start)
let historyAnim = null;  // the move to animate when stepping one move forwards or back
renderLegend(document.getElementById('ml-legend'));
const review = new Review({
  analyze: (fen, uci, ms, depth) => analysisCall('analyze', { fen, uci, ms, depth }),
  replay: (text) => analysisCall('replay', text),
  onChange: (entry) => onGraded(entry),
});
review.init().catch(() => {});

// The left column: evaluation bar, captured pieces, the engine's thinking and yours.
let side = null;
const LEVEL_NAMES = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };                            // the opening book loads in the background

let badgeTimer = 0;
const refreshMoveList = () => {
  const ply = viewPly === null ? review.entries.length : viewPly;
  const hadFocus = mlRows.contains(document.activeElement);
  renderMoveList(mlRows, mlStatus, review.entries, review.pending, ply);
  renderEvalGraph(mlGraph, review.entries, ply);
  renderAccuracy(mlAcc, review, humanWhite ? 'w' : 'b');
  renderDetail(mlDetail, viewPly === null ? null : review.entries[viewPly - 1]);
  if (side) side.update();
  if (typeof applyHeat === 'function' && document.getElementById('ce-focus')) applyHeat();
  // keep the keyboard focus in the list (on the current move, or on the list itself at the start position)
  if (hadFocus) (mlRows.querySelector('[aria-current]') || mlRows).focus({ preventScroll: true });
};
const refreshSummary = () => renderSummary(document.getElementById('result-review'), review, humanWhite ? 'w' : 'b');
function onGraded(entry) {
  refreshMoveList();
  if (!resultEl.hidden) refreshSummary();
  if (viewPly !== null) return;                         // no pop-ups while you are looking back through the game
  if (entry.mover !== 'human') return;
  if (!entry.grade) { feedback.hide(); return; }
  feedback.show(entry);
  if (view) {
    view.setBadge(entry.uci.slice(2, 4), GRADES[entry.grade]);
    clearTimeout(badgeTimer);
    badgeTimer = setTimeout(() => view.setBadge(null), 7000);
  }
}

let state = null;        // {fen, legal, result, inCheck}
let humanWhite = true;
let selected = null;     // square name like "e2"
let lastMove = null;     // [from, to]
let busy = true;         // true while the engine is thinking or loading
let pendingPromo = null; // {from, to} waiting for a piece choice
let gen = 0;             // bumped by every "new game"; work started in an older game is ignored
let animateNext = false; // the next position change is a move just played: animate it
let introNext = true;    // the next position is a fresh game: pieces rise onto the board
let tipsTimer = 0;       // hides the "how to use the board" pill after a few seconds

// The 3D board. If the browser cannot do WebGL this stays null and the flat board is used instead.
let view = null;
try {
  view = createBoard3D(boardEl, {
    onSquare: (sq) => onSquare(sq),
    canClick: (sq) => canClick(sq),
    onCancel: () => { if (selected) { selected = null; render(); } },      // right-click: drop the selected piece
  });
} catch (err) {
  console.warn('3D board unavailable, using the flat board:', err);
}
let mode = '3d';          // '3d' = the rotatable board; '2d' = the flat top-down board (same game, same panel)
let flatEl = boardEl;     // where the flat board is drawn: its own element when the 3D board exists, else #board itself
let badge2d = null;       // the grade badge to show on the flat board: {sq, grade}
if (view) {
  flatEl = document.getElementById('board2d');
  const realSetBadge = view.setBadge;
  view.setBadge = (sq, grade) => { realSetBadge(sq, grade); badge2d = sq && grade ? { sq, grade } : null; if (mode === '2d' && state) render(); };
  document.body.classList.add('is3d');          // the board becomes the page background; the controls float over it
  boardEl.classList.add('is3d');
  boardEl.removeAttribute('role');
  boardEl.removeAttribute('aria-label');
  document.getElementById('toolbar').hidden = false;
  document.getElementById('reset-view').addEventListener('click', () => view.resetView());
  document.getElementById('help').addEventListener('click', () => showTips(true));

  // The move list: open by default on wide screens, and the board makes room for it.
  const movelistEl = document.getElementById('movelist'), movesBtn = document.getElementById('moves-toggle');
  let movelistOpen = window.innerWidth >= 1000;          // narrow screens: it would cover the board, so it starts closed
  try { if (movelistOpen && localStorage.getItem('chess-movelist') === '0') movelistOpen = false; } catch (e) { /* no storage: use the default */ }
  const setMovelist = (open, remember = true) => {
    movelistOpen = open;
    movelistEl.hidden = !open;
    movesBtn.setAttribute('aria-pressed', String(open));
    if (remember) { try { localStorage.setItem('chess-movelist', open ? '1' : '0'); } catch (e) { /* ignore */ } }
    syncInsets();
  };
  movesBtn.addEventListener('click', () => setMovelist(!movelistOpen));
  document.getElementById('ml-close').addEventListener('click', () => setMovelist(false));

  // Tell the 3D view how much of the window the overlays cover, so the board stays centred in the free space.
  const brand = document.querySelector('.brand'), dock = document.querySelector('.dock');
  const syncInsets = () => {
    const top = window.innerWidth < 760 ? brand.getBoundingClientRect().bottom : 0;   // on wide screens the title sits in a corner
    const bottom = window.innerHeight - dock.getBoundingClientRect().top;
    document.documentElement.style.setProperty('--dock-h', `${Math.round(dock.getBoundingClientRect().height)}px`);
    const right = movelistOpen && window.innerWidth >= 1000 ? movelistEl.getBoundingClientRect().width + 36 : 0;   // narrower screens: it overlays instead
    const sideEl = document.getElementById('sidecol');
    const sideShown = window.innerWidth >= 1000;
    sideEl.hidden = !sideShown;
    const left = sideShown ? sideEl.getBoundingClientRect().right + 18 : 0;
    view.setInsets(top, bottom, right, left);
    document.documentElement.style.setProperty('--ins-right', `${Math.round(right)}px`);
    // the flat board: the biggest square that fits in the space the panels leave free
    const reserve = Math.max(top, 84), freeW = window.innerWidth - right - left, toolsH = mode === '2d' ? 74 : 0, freeH = window.innerHeight - bottom - toolsH - reserve;   // the flat board leaves a strip for Hint and Undo
    const size = Math.max(200, Math.min(freeW - 32, freeH - 8));
    flatEl.style.setProperty('--b2d', `${Math.round(size)}px`);
    flatEl.style.setProperty('--b2d-x', `${Math.round(left + freeW / 2)}px`);
    flatEl.style.setProperty('--b2d-y', `${Math.round(reserve + freeH / 2)}px`);
  };
  new ResizeObserver(syncInsets).observe(brand);
  new ResizeObserver(syncInsets).observe(dock);
  window.addEventListener('resize', syncInsets);
  new ResizeObserver(syncInsets).observe(document.documentElement);
  setMovelist(movelistOpen, false);

  // 2D / 3D switch
  const viewBtn = document.getElementById('view-toggle'), resetBtn = document.getElementById('reset-view');
  const setMode = (m, remember = true) => {
    mode = m;
    document.body.classList.toggle('is2d', m === '2d');
    viewBtn.textContent = m === '2d' ? '3D' : '2D';
    const label = m === '2d' ? 'Switch to the 3D board' : 'Switch to the 2D board';
    viewBtn.title = label; viewBtn.setAttribute('aria-label', label); viewBtn.setAttribute('aria-pressed', String(m === '2d'));
    resetBtn.hidden = m === '2d';
    if (remember) { try { localStorage.setItem('chess-view', m); } catch (e) { /* ignore */ } }
    if (m === '2d') boardEl.setAttribute('aria-hidden', 'true'); else { boardEl.removeAttribute('aria-hidden'); flatEl.innerHTML = ''; }
    syncInsets();
    if (state) render();
  };
  viewBtn.addEventListener('click', () => setMode(mode === '2d' ? '3d' : '2d'));
  window.__setMode = setMode;
  try { if (localStorage.getItem('chess-view') === '2d') setMode('2d', false); } catch (e) { /* default: 3D */ }
  try { if (!localStorage.getItem('chess-tips-seen')) { showTips(false); localStorage.setItem('chess-tips-seen', '1'); } }
  catch (e) { showTips(false); }
}

if (!view) document.getElementById('movelist').hidden = false;

// A short "how to use the board" pill: shown on the first visit, and again whenever "?" is pressed.
function showTips(force) {
  clearTimeout(tipsTimer);
  toastEl.classList.remove('leaving');
  toastEl.hidden = false;
  toastEl.style.animation = 'none'; void toastEl.offsetWidth; toastEl.style.animation = '';   // replay the fade-in
  tipsTimer = setTimeout(() => {
    toastEl.classList.add('leaving');
    tipsTimer = setTimeout(() => { toastEl.hidden = true; }, 450);
  }, force ? 6500 : 8000);
}

const files = 'abcdefgh';
const sqName = (file, rank) => files[file] + (rank + 1);

// FEN placement -> {"e4": "P", ...}
function parsePieces(fen) {
  const map = {};
  const rows = fen.split(' ')[0].split('/');
  rows.forEach((row, i) => {
    let file = 0;
    for (const ch of row) {
      if (/\d/.test(ch)) file += Number(ch);
      else map[sqName(file++, 7 - i)] = ch;
    }
  });
  return map;
}

function sideToMove(fen) { return fen.split(' ')[1]; }

// Is this square worth a pointer cursor? (one of your pieces, or a legal destination)
function canClick(sq) {
  if (!state || busy || state.result !== 0 || pendingPromo || viewPly !== null) return false;
  if ((sideToMove(state.fen) === 'w') !== humanWhite) return false;
  const p = parsePieces(state.fen)[sq];
  const mine = p && ((p === p.toUpperCase()) === humanWhite);
  return !!mine || (selected && state.legal.some((m) => m.startsWith(selected + sq)));
}

// The position being looked at while stepping through the game (viewPly = how many half-moves have been played).
const historyFen = (k) => (k === 0 ? review.entries[0].fenBefore : review.entries[k - 1].fenAfter);
const historyLast = (k) => (k === 0 ? null : [review.entries[k - 1].uci.slice(0, 2), review.entries[k - 1].uci.slice(2, 4)]);
const historyCheck = (k) => k > 0 && !!review.entries[k - 1].check;

function render() {
  updateHint();
  const live = viewPly === null;
  const fen = live ? state.fen : historyFen(viewPly);
  const shownLast = live ? lastMove : historyLast(viewPly);
  const shownSelected = live ? selected : null;
  const pieces = parsePieces(fen);
  const stm = sideToMove(fen);
  let kingInCheck = null;
  if (live ? state.inCheck : historyCheck(viewPly)) {
    const king = stm === 'w' ? 'K' : 'k';
    kingInCheck = Object.keys(pieces).find((s) => pieces[s] === king);
  }
  const targets = new Map();
  if (live && selected) {
    for (const m of state.legal) {
      if (m.startsWith(selected)) targets.set(m.slice(2, 4), true);
    }
  }
  // the move to slide on the flat board: the one just played, or the step taken through the game's history
  const slide = live ? (animateNext ? lastMove : null) : historyAnim;
  if (view) {                               // ---- 3D board ----
    if (live) view.setPosition(pieces, { lastMove, animate: animateNext, intro: introNext });
    else view.setPosition(pieces, { lastMove: historyAnim || undefined, animate: !!historyAnim });
    animateNext = false; introNext = false; historyAnim = null;
    const isPawn = shownSelected && pieces[shownSelected] && pieces[shownSelected].toLowerCase() === 'p';
    view.setHighlights({
      selected: shownSelected, lastMove: shownLast, check: kingInCheck,
      targets: [...targets.keys()].map((sq) => ({ sq, capture: !!pieces[sq] || (isPawn && sq[0] !== shownSelected[0]) })),
    });
    updateStatus();
    if (mode !== '2d') return;
  }
  animateNext = false; introNext = false; historyAnim = null;
  const grid = flatEl;
  const heatR = redHeat(), heatB = blueHeat();   // the X-ray layers to draw (red: engine's search, blue: your options)
  grid.innerHTML = '';
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const rank = humanWhite ? 7 - r : r;
      const file = humanWhite ? f : 7 - f;
      const name = sqName(file, rank);
      const el = document.createElement('div');
      el.className = 'sq ' + ((file + rank) % 2 === 0 ? 'dark' : 'light');
      el.dataset.sq = name;
      if (heatR || heatB) {
        const i = 'abcdefgh'.indexOf(name[0]) + 8 * (Number(name[1]) - 1);
        if (heatR) el.style.setProperty('--heat', heatCss(heatR.levels[i], false));
        if (heatB) el.style.setProperty('--heat2', heatCss(heatB.levels[i], true));
        el.classList.add('heat');
      }
      if (shownLast && shownLast.includes(name)) el.classList.add('last');
      if (name === shownSelected) el.classList.add('selected');
      if (name === kingInCheck) el.classList.add('check');
      if (targets.has(name)) {
        el.classList.add('target');
        if (pieces[name]) el.classList.add('capture');
      }
      const p = pieces[name];
      if (p) {
        const span = document.createElement('span');
        span.className = 'piece ' + (p === p.toUpperCase() ? 'w' : 'b');
        span.innerHTML = pieceSvg(p);
        el.appendChild(span);
      }
      if (badge2d && badge2d.sq === name) {
        const g = badge2d.grade;
        el.insertAdjacentHTML('beforeend', `<i class="gdot sqb" style="--c:${g.color}" title="${g.label}">${g.symbol}</i>`);
      }
      if (f === 0) el.insertAdjacentHTML('beforeend', `<span class="coord rank">${rank + 1}</span>`);
      if (r === 7) el.insertAdjacentHTML('beforeend', `<span class="coord file">${files[file]}</span>`);
      el.addEventListener('click', () => onSquare(name));
      grid.appendChild(el);
    }
  }
  if (heatR && heatR.moves.length) drawFlatArrows(grid, heatR.moves, false);
  if (heatB && heatB.moves.length) drawFlatArrows(grid, heatB.moves, true);
  if (slide) {
    activeSlide = { fen, move: slide, before: prevFlatPieces, start: performance.now() };
    slideFlat(grid, slide, prevFlatPieces, 0);
  } else if (activeSlide && activeSlide.fen === fen && performance.now() - activeSlide.start < 280) {
    // redrawn mid-slide (a highlight or badge changed): carry on the same slide from where it had got to
    slideFlat(grid, activeSlide.move, activeSlide.before, performance.now() - activeSlide.start);
  }
  prevFlatPieces = pieces;
  updateStatus();
}

// ---- sliding pieces on the flat board ----
let prevFlatPieces = null;
let activeSlide = null;   // the slide in progress: {fen, move, before, start}   // what the flat board showed last time (to fade out a piece that was just captured)
function slideFlat(grid, [from, to], before, elapsed = 0) {
  const size = grid.clientWidth / 8;
  if (!size) return;
  const cell = (sq) => {   // where a square sits on screen (column, row), with your side at the bottom
    const file = 'abcdefgh'.indexOf(sq[0]), rank = Number(sq[1]) - 1;
    return { c: humanWhite ? file : 7 - file, r: humanWhite ? 7 - rank : rank };
  };
  const move = (a, b, ms) => {
    const dest = grid.querySelector(`[data-sq="${b}"]`), piece = dest && dest.querySelector('.piece:not(.ghost)');
    if (!piece || !piece.animate) return;
    const p = cell(a), q = cell(b);
    dest.classList.add('sliding');                         // above the other squares, not clipped, while it moves
    const anim = piece.animate([
      { transform: `translate(${(p.c - q.c) * size}px, ${(p.r - q.r) * size}px) scale(1.08)` },
      { transform: 'translate(0, 0) scale(1.08)', offset: 0.85 },
      { transform: 'none' },
    ], { duration: ms, delay: -elapsed, easing: 'cubic-bezier(0.22, 0.8, 0.25, 1)' });
    const settle = () => dest.classList.remove('sliding');
    anim.onfinish = anim.oncancel = settle;
    setTimeout(settle, Math.max(0, ms - elapsed) + 60);   // in case a slow frame delays the finish event
  };
  // a piece that was captured on the destination square fades out under the arriving one
  const victim = before && before[to];
  const arriving = parsePieces(viewPly === null ? state.fen : historyFen(viewPly))[to];
  if (victim && arriving && victim !== arriving && (victim === victim.toUpperCase()) !== (arriving === arriving.toUpperCase())) {
    const dest = grid.querySelector(`[data-sq="${to}"]`);
    const ghost = document.createElement('span');
    ghost.className = 'piece ghost ' + (victim === victim.toUpperCase() ? 'w' : 'b');
    ghost.innerHTML = pieceSvg(victim);
    dest.prepend(ghost);
    const fade = ghost.animate([{ opacity: 1, transform: 'scale(1)' }, { opacity: 0, transform: 'scale(0.6)' }], { duration: 320, delay: 140 - elapsed, fill: 'forwards' });
    fade.onfinish = () => ghost.remove();
  }
  move(from, to, 300);
  // castling: the rook slides too
  const mover = arriving && arriving.toLowerCase();
  if (mover === 'k' && Math.abs('abcdefgh'.indexOf(from[0]) - 'abcdefgh'.indexOf(to[0])) === 2) {
    const kingside = to[0] === 'g', rank = to[1];
    const fromRook = (kingside ? 'h' : 'a') + rank, toRook = (kingside ? 'f' : 'd') + rank;
    if (from[0] === 'e') move(fromRook, toRook, 300); else move(toRook, fromRook, 300);   // stepping back undoes castling
  }
}

// X-ray arrows on the flat board: one per top candidate, as thick as the search effort behind it
function drawFlatArrows(grid, moves, blue = false) {
  const tint = (v) => (blue ? `hsl(${Math.round(190 + 35 * v)}, 95%, ${Math.round(66 - 16 * v)}%)` : `hsl(${Math.round(55 - 55 * v)}, 100%, 52%)`);
  const cell = (sq) => {
    const file = 'abcdefgh'.indexOf(sq[0]), rank = Number(sq[1]) - 1;
    return { x: (humanWhite ? file : 7 - file) + 0.5, y: (humanWhite ? 7 - rank : rank) + 0.5 };
  };
  const parts = moves.map((m, i) => {
    const a = cell(m.from), b = cell(m.to), len = Math.hypot(b.x - a.x, b.y - a.y);
    const ux = (b.x - a.x) / len, uy = (b.y - a.y) / len, w = 0.05 + 0.09 * m.share, head = Math.min(0.32, len * 0.4);
    const sx = a.x + ux * 0.25, sy = a.y + uy * 0.25, ex = b.x - ux * head, ey = b.y - uy * head;
    const hx = -uy * Math.max(w * 1.5, 0.12), hy = ux * Math.max(w * 1.5, 0.12);
    const color = tint(Math.max(0.35, m.share));
    const label = '';
    return `<g opacity="${(0.3 + 0.35 * m.share).toFixed(2)}"><line x1="${sx}" y1="${sy}" x2="${ex}" y2="${ey}" stroke="${color}" stroke-width="${w}" stroke-linecap="round"/>` +
      `<path d="M${b.x - ux * 0.06},${b.y - uy * 0.06} L${ex + hx},${ey + hy} L${ex - hx},${ey - hy}Z" fill="${color}"/></g>${label}`;
  }).join('');
  // one label per target square, inside that square (so labels can never overlap); moves to the same square share it
  const byTarget = new Map();
  moves.forEach((m) => byTarget.set(m.to, (byTarget.get(m.to) || 0) + m.pct));
  const labels = [...byTarget].map(([sq, pct]) => {
    const c = cell(sq);
    const dy = blue ? -0.42 : 0.18;      // red in the lower half of the square, blue in the upper half
    return `<g class="xl ${blue ? 'b' : 'r'}"><rect x="${c.x - 0.27}" y="${c.y + dy}" width="0.54" height="0.24" rx="0.12"/><text x="${c.x}" y="${c.y + dy + 0.125}">${pct}%</text></g>`;
  }).join('');
  grid.insertAdjacentHTML('beforeend', `<svg class="xray2d" viewBox="0 0 8 8" aria-hidden="true">${parts}${labels}</svg>`);
}

function updateStatus() {
  const stm = sideToMove(state.fen);
  turnEl.dataset.side = stm;
  let mode;
  if (state.result !== 0) {
    mode = 'over';
    statusEl.textContent = state.result === 1
      ? `Checkmate · ${stm === 'w' ? 'Black' : 'White'} wins`
      : RESULT_TEXT[state.result];
    scheduleResultCard();
  } else if (busy) {
    mode = 'thinking';
    statusEl.textContent = 'Engine is thinking…';
  } else {
    const youToMove = (stm === 'w') === humanWhite;
    mode = state.inCheck ? 'check' : 'turn';
    statusEl.textContent = (youToMove ? 'Your move' : 'Engine to move') + (state.inCheck ? ' · check!' : '');
  }
  turnEl.dataset.state = mode;
}

// The game-over card appears a moment after the last piece lands, once per game.
let resultShownFor = -1, resultTimer = 0;
function scheduleResultCard() {
  if (resultShownFor === gen) return;
  resultShownFor = gen;
  const g = gen;
  clearTimeout(resultTimer);
  resultTimer = setTimeout(async () => {
    if (g !== gen) return;
    await Promise.race([review.settled(), sleep(2500)]);       // give the last moves a moment to be graded
    if (g !== gen) return;
    const stm = sideToMove(state.fen);
    const mated = state.result === 1;
    const winnerWhite = stm === 'b';                 // checkmate: the side to move has lost
    document.getElementById('result-title').textContent = mated ? 'Checkmate' : 'Draw';
    document.getElementById('result-eyebrow').textContent = mated ? 'Game over' : 'Game drawn';
    document.getElementById('result-sub').textContent = mated
      ? (winnerWhite === humanWhite ? 'You win. Well played!' : `The engine wins as ${winnerWhite ? 'White' : 'Black'}.`)
      : RESULT_TEXT[state.result] + '.';
    refreshSummary();
    resultEl.hidden = false;
    resultEl.querySelector('.primary').focus({ preventScroll: true });
  }, view ? 900 : 200);
}
document.getElementById('result-new').addEventListener('click', () => newGame());
document.getElementById('result-close').addEventListener('click', () => { resultEl.hidden = true; });

async function refresh() {
  state = await call('state');
  render();
  if (side) {
    if (state.result === 0 && !busy && (sideToMove(state.fen) === 'w') === humanWhite) side.yourTurn();
    side.update();
  }
  updateUndo();
}

// What the position looked like just before a move (the review needs it, and the state changes after the move).
function snapshot() {
  return { fen: state.fen, legal: state.legal.slice(), pieces: parsePieces(state.fen), side: sideToMove(state.fen) };
}
// Which sound a move makes: game end, check, promotion, castling, capture, or a plain move.
function soundFor(before, uci, mover) {
  const from = uci.slice(0, 2), to = uci.slice(2, 4), piece = before.pieces[from] || '';
  const pawn = piece.toLowerCase() === 'p', king = piece.toLowerCase() === 'k';
  const capture = !!before.pieces[to] || (pawn && from[0] !== to[0]);
  const youMoved = mover === 'human';
  if (state.result === 1) playSound(youMoved ? 'win' : 'lose');
  else if (state.result !== 0) playSound('draw');
  else if (state.inCheck) playSound('check');
  else if (uci.length > 4) playSound('promote');
  else if (king && Math.abs(from.charCodeAt(0) - to.charCodeAt(0)) === 2) playSound('castle');
  else playSound(capture ? 'capture' : 'move');
}
function recordMove(before, uci, mover) {
  review.addMove({
    side: before.side, mover, fenBefore: before.fen, uci, fenAfter: state.fen,
    pieces: before.pieces, legal: before.legal, check: state.inCheck, mate: state.result === 1,
  });
  refreshMoveList();
  updateUndo();
}

async function engineTurn() {
  if (state.result !== 0) return;
  const g = gen;
  const before = snapshot();
  busy = true;
  render();
  const level = LEVELS[levelEl.value];
  const started = performance.now();
  if (side) side.engineStart(before.fen);
  const move = await call('think', level);
  const heatCounts = await call('heat');           // where that search looked (same worker, so it is this search)
  const pendingHeat = heatFrom(heatCounts, before.fen);   // held back until the move is on the board, or it would give the move away
  if (g === gen && side) side.engineDone(move);
  if (g !== gen) return;                    // a new game started while it was thinking: drop this move
  const wait = level.minMs - (performance.now() - started);
  if (wait > 0) await sleep(wait);
  if (g !== gen) return;
  if (view && mode === '3d') await view.idle();              // let your own piece finish landing before the engine answers
  await Promise.race([review.settled(), sleep(400)]);        // ...and give your move's grade a brief moment to appear first
  if (g !== gen) return;
  if (move) {
    await call('play', move);
    if (g === gen) lastHeat = pendingHeat;
    lastMove = [move.slice(0, 2), move.slice(2, 4)];
    animateNext = true;
  }
  if (g !== gen) return;
  busy = false;
  await refresh();
  if (g === gen && move) { soundFor(before, move, 'engine'); recordMove(before, move, 'engine'); }
  if (g === gen) applyHeat();
}

// ---- undo: take back your last move (and the engine's reply to it) ----
var undoing = false;
const undoBtn = document.getElementById('undo');
function undoIndex() {   // the last move you made
  for (let i = review.entries.length - 1; i >= 0; i--) if (review.entries[i].mover === 'human') return i;
  return -1;
}
function updateUndo() { undoBtn.disabled = undoing || !state || undoIndex() < 0; }
async function undo() {
  const k = undoIndex();
  if (undoing || !state || k < 0) return;
  undoing = true; updateUndo();
  gen++;                                   // drops a move the engine is still thinking about
  const keep = review.entries.slice(0, k).map((e) => e.uci);
  busy = true;
  selected = null; pendingPromo = null; promoEl.hidden = true;
  resultEl.hidden = true; clearTimeout(resultTimer);
  viewPly = null; historyAnim = null; updateHistoryBar();
  review.truncate(k);
  lastHeat = null; myHeat = null; myHeatFor = ''; hintFen = '';
  lastMove = k > 0 ? [keep[k - 1].slice(0, 2), keep[k - 1].slice(2, 4)] : null;
  animateNext = false; introNext = false;
  clearTimeout(badgeTimer);
  if (view) view.setBadge(null);
  feedback.hide();
  if (side) { side.thinking = false; side.turnStart = null; }
  await call('newGame');                   // replaying keeps the repetition history right
  for (const uci of keep) await call('play', uci);
  busy = false;
  undoing = false;
  await refresh();
  refreshMoveList();
  applyHeat();
  updateUndo();
}
undoBtn.addEventListener('click', undo);
document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z' && !/input|select|textarea/i.test(e.target.tagName)) { e.preventDefault(); undo(); }
});

async function tryMove(from, to, promo) {
  const uci = from + to + (promo || '');
  if (!state.legal.includes(uci)) return false;
  const g = gen;
  const before = snapshot();
  if (side) side.youMoved();
  await call('play', uci);
  if (g !== gen) return false;
  lastMove = [from, to];
  selected = null;
  animateNext = true;
  busy = false;
  await refresh();
  if (g !== gen) return false;
  soundFor(before, uci, 'human');
  recordMove(before, uci, 'human');
  feedback.pending();                        // "Reviewing your move..." until its grade arrives
  clearTimeout(badgeTimer);
  if (view) view.setBadge(null);
  await engineTurn();
  return true;
}

// ---- stepping back through the game ----
function updateHistoryBar() {
  const reviewing = viewPly !== null, n = review.entries.length;
  historyBar.hidden = !reviewing;
  document.getElementById('ml-live').hidden = !reviewing;
  if (!reviewing) return;
  const e = viewPly > 0 ? review.entries[viewPly - 1] : null;
  const label = e ? `${Math.floor((viewPly - 1) / 2) + 1}${(viewPly - 1) % 2 === 0 ? '.' : '…'} ${e.san}` : 'Start position';
  document.getElementById('hb-text').innerHTML = `${label}<small>${viewPly} of ${n}</small>`;
  document.getElementById('hb-prev').disabled = viewPly === 0;
  document.getElementById('hb-next').disabled = viewPly >= n;
}
function showHistoryBadge() {
  const e = viewPly > 0 ? review.entries[viewPly - 1] : null;
  if (view) view.setBadge(e && e.grade ? e.uci.slice(2, 4) : null, e && e.grade ? GRADES[e.grade] : null);
}
function goToPly(k) {
  const n = review.entries.length;
  if (!n || !state) return;
  if (k >= n) { backToGame(); return; }
  k = Math.max(0, k);
  const from = viewPly === null ? n : viewPly;
  if (k === from) return;
  if (Math.abs(k - from) === 1) {                        // one step: the piece slides (forwards) or slides back
    const step = review.entries[Math.max(k, from) - 1];
    const a = step.uci.slice(0, 2), b = step.uci.slice(2, 4);
    historyAnim = k > from ? [a, b] : [b, a];
  } else historyAnim = null;
  viewPly = k;
  selected = null;
  pendingPromo = null; promoEl.hidden = true;
  feedback.hide(); clearTimeout(badgeTimer);
  render();
  showHistoryBadge();
  refreshMoveList();
  updateHistoryBar();
}
function backToGame() {
  if (viewPly === null) return;
  const from = viewPly;
  viewPly = null; historyAnim = null;
  animateNext = from === review.entries.length - 1;      // stepping forward into the live position slides the last piece
  selected = null;
  render();
  if (view) view.setBadge(null);
  refreshMoveList();
  updateHistoryBar();
}
mlRows.addEventListener('click', (e) => { const b = e.target.closest('[data-ply]'); if (b) goToPly(Number(b.dataset.ply)); });
mlGraph.addEventListener('click', (e) => goToPly(plyFromGraphClick(mlGraph, e.clientX, review.entries.length)));
// hovering the graph: a guide line and a tooltip naming the move, its grade and the evaluation
const mlHover = document.getElementById('ml-hover'), mlTip = document.getElementById('ml-tip');
const hideGraphTip = () => { mlHover.hidden = true; mlTip.hidden = true; };
mlGraph.addEventListener('pointermove', (e) => {
  const n = review.entries.length;
  const ply = plyFromGraphClick(mlGraph, e.clientX, n), tip = graphTip(review.entries, ply);
  if (!tip) { hideGraphTip(); return; }
  const box = mlGraph.getBoundingClientRect(), px = n ? (ply / n) * box.width : 0;
  mlHover.style.left = px + 'px'; mlHover.hidden = false;
  mlTip.innerHTML = `<b>${tip.title}</b>` + (tip.grade ? ` <span style="color:${tip.grade.color}">${tip.grade.label}</span>` : '') + `<small>${tip.detail}</small>`;
  mlTip.hidden = false;
  const w = mlTip.offsetWidth;
  mlTip.style.left = Math.min(Math.max(px - w / 2, 0), box.width - w) + 'px';
});
mlGraph.addEventListener('pointerleave', hideGraphTip);
if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => { if (!document.getElementById('movelist').hidden) refreshMoveList(); }).observe(mlGraph);
document.getElementById('hb-prev').addEventListener('click', () => goToPly((viewPly ?? review.entries.length) - 1));
document.getElementById('hb-next').addEventListener('click', () => goToPly((viewPly ?? review.entries.length) + 1));
document.getElementById('hb-live').addEventListener('click', backToGame);
document.getElementById('ml-live').addEventListener('click', backToGame);
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && viewPly !== null) { backToGame(); return; }
  if (!e.target.closest || !e.target.closest('#movelist, #historybar') || !review.entries.length) return;
  const n = review.entries.length, cur = viewPly === null ? n : viewPly;
  const target = { ArrowLeft: cur - 1, ArrowUp: cur - 1, ArrowRight: cur + 1, ArrowDown: cur + 1, Home: 0, End: n }[e.key];
  if (target === undefined) return;
  e.preventDefault();
  goToPly(target);
});

// ---- export the game as PGN (to paste into any chess site or app) ----
function copyText(text) {
  const box = document.createElement('textarea');       // fallback for pages where the clipboard API is blocked
  box.value = text; box.style.cssText = 'position:fixed;opacity:0';
  document.body.appendChild(box); box.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch (err) { /* not allowed */ }
  box.remove();
  return ok;
}
const currentPgn = () => buildPgn({
  entries: review.entries, humanWhite, result: resultTag({ result: state.result, sideToMove: sideToMove(state.fen) }),
});
document.getElementById('ml-pgn').addEventListener('click', async (e) => {
  const btn = e.currentTarget, label = btn.textContent;
  let ok = false;
  try { await navigator.clipboard.writeText(currentPgn()); ok = true; } catch (err) { ok = copyText(currentPgn()); }
  btn.textContent = ok ? 'Copied!' : 'Copy failed';
  setTimeout(() => { btn.textContent = label; }, 1800);
});

function onSquare(name) {
  if (viewPly !== null) { backToGame(); return; }        // clicking the board while looking back returns to the game
  if (busy || state.result !== 0 || pendingPromo) return;
  const stm = sideToMove(state.fen);
  if ((stm === 'w') !== humanWhite) return;
  const pieces = parsePieces(state.fen);
  const mine = (sq) => pieces[sq] && ((pieces[sq] === pieces[sq].toUpperCase()) === humanWhite);

  if (selected && selected !== name) {
    const base = selected + name;
    if (state.legal.includes(base + 'q')) {       // promotion: ask which piece
      pendingPromo = { from: selected, to: name };
      promoEl.hidden = false;
      return;
    }
    if (state.legal.includes(base)) {
      tryMove(selected, name);
      return;
    }
  }
  selected = mine(name) && selected !== name ? name : null;
  render();
}

promoEl.addEventListener('click', (e) => {
  const p = e.target.dataset && e.target.dataset.p;
  if (!p || !pendingPromo) return;
  const { from, to } = pendingPromo;
  pendingPromo = null;
  promoEl.hidden = true;
  tryMove(from, to, p);
});

async function newGame() {
  gen++;
  humanWhite = sideEl.value === 'white';
  selected = null;
  lastMove = null;
  pendingPromo = null;
  promoEl.hidden = true;
  busy = true;
  introNext = true; animateNext = false;
  resultEl.hidden = true; clearTimeout(resultTimer);
  viewPly = null; historyAnim = null; updateHistoryBar();
  lastHeat = null; myHeat = null; myHeatFor = ''; hintFen = '';
  review.reset(); if (side) side.reset(); refreshMoveList(); feedback.hide();
  clearTimeout(badgeTimer);
  if (view) view.setBadge(null);
  if (view) view.setOrientation(humanWhite, !state);      // turn to face your side (instantly on first load)
  await call('newGame');
  await refresh();
  playSound('start');
  updateUndo();
  busy = false;
  if (!humanWhite) await engineTurn();
  else await refresh();
}

document.getElementById('new').addEventListener('click', newGame);
sideEl.addEventListener('change', newGame);
// ---- X-ray heatmap: which squares the engine's last search spent its time on ----
var heatBot = false;   // the X-ray switch: where the engine's search looked (red). var: read by render(), which can run before this line
try { heatBot = localStorage.getItem('chess-xray') === '1'; } catch (e) { /* off */ }
var hintFen = '';      // the position the Hint button is open for (blue: your best options); '' = no hint
var lastHeat = null;          // {levels: 64 numbers 0..1, counts, top: ['e4', ...]} from the engine's latest think
var heatShownKey = '', heatShownKeyBlue = '';
const heatCss = (v, blue = false) => (v < 0.12 ? 'transparent' : blue
  ? `hsla(${Math.round(190 + 35 * v)}, 95%, ${Math.round(66 - 16 * v)}%, ${(0.14 + 0.4 * v).toFixed(2)})`
  : `hsla(${Math.round(55 - 55 * v)}, 100%, ${Math.round(58 - 8 * v)}%, ${(0.12 + 0.38 * v).toFixed(2)})`);
var myHeat = null;            // the same picture for YOUR position: your best options, from the second (review) engine
var myHeatFor = '';           // the position it is being worked out for
function humanToMove() { return !!state && state.result === 0 && !busy && (sideToMove(state.fen) === 'w') === humanWhite; }
// The layers to show right now: red = the X-ray of the engine's last search, blue = the hint (your best
// options for this position, once worked out). Both can be on the board at once.
function redHeat() { return heatBot && viewPly === null && lastHeat ? lastHeat : null; }
function hintOpen() { return !!state && viewPly === null && humanToMove() && hintFen === state.fen; }
function blueHeat() { return hintOpen() && myHeat && myHeat.fen === state.fen ? myHeat : null; }
function shownHeat() { return redHeat() || blueHeat(); }
// Let the second engine search your position briefly, then show its picture in blue.
async function analyseMine() {
  if (!hintOpen()) return;
  const fen = state.fen;
  if (myHeatFor === fen) return;
  myHeatFor = fen;
  const g = gen;
  await analysisCall('setPosition', fen);
  await analysisCall('think', { ms: 500, depth: 12 });
  const data = await analysisCall('heat');
  if (g !== gen || !state || state.fen !== fen) return;      // you already moved (or a new game began)
  myHeat = heatFrom(data, fen);
  if (myHeat) myHeat.fen = fen;
  applyHeat();
}
function heatFrom(data, fen) {
  const counts = data.squares;
  const max = Math.max(...counts);
  if (!max) return null;
  const levels = counts.map((c) => Math.sqrt(c / max));                  // square root: the main candidates stand out, minor ones still show
  const total = data.moves.reduce((a, m) => a + m.n, 0) || 1;
  const best = Math.max(...data.moves.map((m) => m.n), 1);
  // the engine's top candidate moves by search effort, with their names in chess notation
  const moves = data.moves.slice().sort((a, b) => b.n - a.n).slice(0, 4)
    .filter((m, i) => i === 0 || m.n / best >= 0.08)
    .map((m) => ({ from: m.uci.slice(0, 2), to: m.uci.slice(2, 4), share: m.n / best, pct: Math.round((100 * m.n) / total), san: lineToSan(fen, m.uci)[0] }));
  return { levels, counts, moves, key: data.moves.map((m) => m.uci + m.n).join() };
}
const heatVisible = () => !!shownHeat();
function applyHeat() {
  const red = redHeat(), blue = blueHeat();
  const keyR = red ? red.key : '', keyB = blue ? blue.key : '';
  if (keyR !== heatShownKey || keyB !== heatShownKeyBlue) {
    if (view && keyR !== heatShownKey) view.setHeat(red ? red.levels : null, red ? red.moves : [], 'red');
    if (view && keyB !== heatShownKeyBlue) view.setHeat(blue ? blue.levels : null, blue ? blue.moves : [], 'blue');
    heatShownKey = keyR; heatShownKeyBlue = keyB;
    if (mode === '2d' && state) render();
  }
  const focus = document.getElementById('ce-focus');
  focus.hidden = !(heatBot && lastHeat);
  if (lastHeat) {
    focus.innerHTML = '<b>X-ray</b> where its search went' + lastHeat.moves.slice(0, 3).map((m) =>
      `<span class="xr"><em>${m.san}</em><i style="width:${Math.max(6, Math.round(m.share * 100))}%"></i><small>${m.pct}%</small></span>`).join('');
  }
  const mine = document.getElementById('cy-focus');
  const myShown = !!blue;
  mine.hidden = !hintOpen();
  mine.innerHTML = '<b>Hint</b> your best options' + (myShown
    ? blue.moves.slice(0, 3).map((m) => `<span class="xr"><em>${m.san}</em><i style="width:${Math.max(6, Math.round(m.share * 100))}%"></i><small>${m.pct}%</small></span>`).join('')
    : '<span class="none">working them out…</span>');
  if (hintOpen()) analyseMine();
  updateHint();
  // the switch exists twice: on the engine's card (wide 3D view) and in the toolbar (when the card is not shown)
  for (const btn of document.querySelectorAll('[data-xray]')) {
    btn.setAttribute('aria-pressed', String(heatBot));
    btn.classList.toggle('on', heatBot);
  }
}
for (const btn of document.querySelectorAll('[data-xray]')) {
  btn.addEventListener('click', () => {
    heatBot = !heatBot;
    try { localStorage.setItem('chess-xray', heatBot ? '1' : '0'); } catch (e) { /* ignore */ }
    applyHeat();
  });
}
function updateHint() {
  const btn = document.getElementById('hint');
  btn.disabled = !state || !humanToMove() || viewPly !== null;
  btn.classList.toggle('on', hintOpen());
  btn.setAttribute('aria-pressed', String(hintOpen()));
}
// Hint: click to see your best options for this position (worked out by the second engine); click again to hide them.
document.getElementById('hint').addEventListener('click', () => {
  if (!humanToMove() || viewPly !== null) return;
  hintFen = hintOpen() ? '' : state.fen;
  applyHeat();
});

const soundBtn = document.getElementById('sound-toggle');
function showSound() {
  soundBtn.setAttribute('aria-pressed', String(!isMuted()));
  soundBtn.classList.toggle('off', isMuted());
  soundBtn.title = isMuted() ? 'Sound is off' : 'Sound is on';
  soundBtn.setAttribute('aria-label', soundBtn.title + ': click to turn it ' + (isMuted() ? 'on' : 'off'));
}
soundBtn.addEventListener('click', () => { setMuted(!isMuted()); showSound(); playSound('move'); });
showSound();

if (view) {
  side = new SidePanel(document.getElementById('sidecol'), () => state && ({
    fen: viewPly === null || !review.entries.length ? state.fen : historyFen(viewPly),
    humanWhite, live: viewPly === null, viewPly, entries: review.entries,
    levelName: LEVEL_NAMES[levelEl.value], result: viewPly === null ? state.result : 0,
  }));
  document.querySelectorAll('input[name=level]').forEach((r) => r.addEventListener('change', () => side.update()));
}
newGame();

// Handy for automated checks from the browser console.
window.__chess = {
  get state() { return state; }, get busy() { return busy; }, get selected() { return selected; }, get humanWhite() { return humanWhite; },
  get viewPly() { return viewPly; }, get mode() { return mode; }, get heat() { return lastHeat; }, get myHeat() { return myHeat; }, get heatBot() { return heatBot; }, get hintOpen() { return hintOpen(); }, goToPly, backToGame, currentPgn, view, call, refresh, review,
};
