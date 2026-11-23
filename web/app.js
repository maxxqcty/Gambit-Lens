// Board UI. All chess logic lives in the engine (WebAssembly, in worker.js); this file only
// draws the position, collects clicks and asks the engine to validate and play moves.
import { createBoard3D } from './board3d.js';

// Difficulty = how many half-moves the engine may look ahead (depth) and how long it may think (ms).
// minMs is a pause so quick replies do not feel instant; it does not change how well the engine plays.
const LEVELS = {
  easy:   { depth: 2,  ms: 300,  minMs: 700 },
  medium: { depth: 4,  ms: 1000, minMs: 600 },
  hard:   { depth: 64, ms: 2000, minMs: 0 },
};
const GLYPH = {
  K: '♚', Q: '♛', R: '♜', B: '♝', N: '♞', P: '♟',  // solid glyphs for both colours, coloured with CSS
  k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟',
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const RESULT_TEXT = ['', 'Checkmate', 'Stalemate', 'Draw by repetition', 'Draw by the fifty-move rule', 'Draw by insufficient material'];

const worker = new Worker('worker.js');
let nextId = 1;
const pending = new Map();
worker.onmessage = (e) => {
  const resolve = pending.get(e.data.id);
  pending.delete(e.data.id);
  if (resolve) resolve(e.data.value);
};
function call(cmd, arg) {
  return new Promise((resolve) => {
    const id = nextId++;
    pending.set(id, resolve);
    worker.postMessage({ id, cmd, arg });
  });
}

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
  });
} catch (err) {
  console.warn('3D board unavailable, using the flat board:', err);
}
if (view) {
  document.body.classList.add('is3d');          // the board becomes the page background; the controls float over it
  boardEl.classList.add('is3d');
  boardEl.removeAttribute('role');
  boardEl.removeAttribute('aria-label');
  document.getElementById('toolbar').hidden = false;
  document.getElementById('reset-view').addEventListener('click', () => view.resetView());
  document.getElementById('help').addEventListener('click', () => showTips(true));

  // Tell the 3D view how much of the window the overlays cover, so the board stays centred in the free space.
  const brand = document.querySelector('.brand'), dock = document.querySelector('.dock');
  const syncInsets = () => {
    const top = window.innerWidth < 760 ? brand.getBoundingClientRect().bottom : 0;   // on wide screens the title sits in a corner
    const bottom = window.innerHeight - dock.getBoundingClientRect().top;
    document.documentElement.style.setProperty('--dock-h', `${Math.round(dock.getBoundingClientRect().height)}px`);
    view.setInsets(top, bottom);
  };
  new ResizeObserver(syncInsets).observe(brand);
  new ResizeObserver(syncInsets).observe(dock);
  window.addEventListener('resize', syncInsets);
  syncInsets();
  try { if (!localStorage.getItem('chess-tips-seen')) { showTips(false); localStorage.setItem('chess-tips-seen', '1'); } }
  catch (e) { showTips(false); }
}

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
  if (!state || busy || state.result !== 0 || pendingPromo) return false;
  if ((sideToMove(state.fen) === 'w') !== humanWhite) return false;
  const p = parsePieces(state.fen)[sq];
  const mine = p && ((p === p.toUpperCase()) === humanWhite);
  return !!mine || (selected && state.legal.some((m) => m.startsWith(selected + sq)));
}

function render() {
  const pieces = parsePieces(state.fen);
  const stm = sideToMove(state.fen);
  let kingInCheck = null;
  if (state.inCheck) {
    const king = stm === 'w' ? 'K' : 'k';
    kingInCheck = Object.keys(pieces).find((s) => pieces[s] === king);
  }
  const targets = new Map();
  if (selected) {
    for (const m of state.legal) {
      if (m.startsWith(selected)) targets.set(m.slice(2, 4), true);
    }
  }
  if (view) {                               // ---- 3D board ----
    view.setPosition(pieces, { lastMove, animate: animateNext, intro: introNext });
    animateNext = false; introNext = false;
    const isPawn = selected && pieces[selected] && pieces[selected].toLowerCase() === 'p';
    view.setHighlights({
      selected, lastMove, check: kingInCheck,
      targets: [...targets.keys()].map((sq) => ({ sq, capture: !!pieces[sq] || (isPawn && sq[0] !== selected[0]) })),
    });
    updateStatus();
    return;
  }
  boardEl.innerHTML = '';
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const rank = humanWhite ? 7 - r : r;
      const file = humanWhite ? f : 7 - f;
      const name = sqName(file, rank);
      const el = document.createElement('div');
      el.className = 'sq ' + ((file + rank) % 2 === 0 ? 'dark' : 'light');
      el.dataset.sq = name;
      if (lastMove && lastMove.includes(name)) el.classList.add('last');
      if (name === selected) el.classList.add('selected');
      if (name === kingInCheck) el.classList.add('check');
      if (targets.has(name)) {
        el.classList.add('target');
        if (pieces[name]) el.classList.add('capture');
      }
      const p = pieces[name];
      if (p) {
        const span = document.createElement('span');
        span.className = 'piece ' + (p === p.toUpperCase() ? 'w' : 'b');
        span.textContent = GLYPH[p] + '\uFE0E';  // VS15: force text (not emoji) rendering
        el.appendChild(span);
      }
      if (f === 0) el.insertAdjacentHTML('beforeend', `<span class="coord rank">${rank + 1}</span>`);
      if (r === 7) el.insertAdjacentHTML('beforeend', `<span class="coord file">${files[file]}</span>`);
      el.addEventListener('click', () => onSquare(name));
      boardEl.appendChild(el);
    }
  }
  updateStatus();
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
  resultTimer = setTimeout(() => {
    if (g !== gen) return;
    const stm = sideToMove(state.fen);
    const mated = state.result === 1;
    const winnerWhite = stm === 'b';                 // checkmate: the side to move has lost
    document.getElementById('result-title').textContent = mated ? 'Checkmate' : 'Draw';
    document.getElementById('result-eyebrow').textContent = mated ? 'Game over' : 'Game drawn';
    document.getElementById('result-sub').textContent = mated
      ? (winnerWhite === humanWhite ? 'You win. Well played!' : `The engine wins as ${winnerWhite ? 'White' : 'Black'}.`)
      : RESULT_TEXT[state.result] + '.';
    resultEl.hidden = false;
    resultEl.querySelector('.primary').focus({ preventScroll: true });
  }, view ? 900 : 200);
}
document.getElementById('result-new').addEventListener('click', () => newGame());
document.getElementById('result-close').addEventListener('click', () => { resultEl.hidden = true; });

async function refresh() {
  state = await call('state');
  render();
}

async function engineTurn() {
  if (state.result !== 0) return;
  const g = gen;
  busy = true;
  render();
  const level = LEVELS[levelEl.value];
  const started = performance.now();
  const move = await call('think', level);
  if (g !== gen) return;                    // a new game started while it was thinking: drop this move
  const wait = level.minMs - (performance.now() - started);
  if (wait > 0) await sleep(wait);
  if (g !== gen) return;
  if (view) await view.idle();              // let your own piece finish landing before the engine answers
  if (g !== gen) return;
  if (move) {
    await call('play', move);
    lastMove = [move.slice(0, 2), move.slice(2, 4)];
    animateNext = true;
  }
  if (g !== gen) return;
  busy = false;
  await refresh();
}

async function tryMove(from, to, promo) {
  const uci = from + to + (promo || '');
  if (!state.legal.includes(uci)) return false;
  const g = gen;
  await call('play', uci);
  if (g !== gen) return false;
  lastMove = [from, to];
  selected = null;
  animateNext = true;
  busy = false;
  await refresh();
  if (g !== gen) return false;
  await engineTurn();
  return true;
}

function onSquare(name) {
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
  if (view) view.setOrientation(humanWhite, !state);      // turn to face your side (instantly on first load)
  await call('newGame');
  await refresh();
  busy = false;
  if (!humanWhite) await engineTurn();
  else await refresh();
}

document.getElementById('new').addEventListener('click', newGame);
sideEl.addEventListener('change', newGame);
newGame();

// Handy for automated checks from the browser console.
window.__chess = { get state() { return state; }, view, call, refresh };
