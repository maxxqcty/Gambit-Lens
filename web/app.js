// Board UI. All chess logic lives in the engine (WebAssembly, in worker.js); this file only
// draws the position, collects clicks and asks the engine to validate and play moves.
'use strict';

const GLYPH = {
  K: '♚', Q: '♛', R: '♜', B: '♝', N: '♞', P: '♟',  // solid glyphs for both colours, coloured with CSS
  k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟',
};
// Difficulty = how many half-moves the engine may look ahead (depth) and how long it may think (ms).
// minMs is a pause so quick replies do not feel instant; it does not change how well the engine plays.
const LEVELS = {
  easy:   { depth: 2,  ms: 300,  minMs: 700 },
  medium: { depth: 4,  ms: 1000, minMs: 600 },
  hard:   { depth: 64, ms: 2000, minMs: 0 },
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
const sideEl = document.getElementById('side');
const levelEl = document.getElementById('level');
const promoEl = document.getElementById('promo');
const graphEl = document.getElementById('graph');
const legendEl = document.getElementById('legend');
const thinkSumEl = document.getElementById('think-sum');

let state = null;        // {fen, legal, result, inCheck}
let humanWhite = true;
let selected = null;     // square name like "e2"
let lastMove = null;     // [from, to]
let busy = true;         // true while the engine is thinking or loading
let pendingPromo = null; // {from, to} waiting for a piece choice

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
  if (state.result !== 0) {
    if (state.result === 1) {
      statusEl.textContent = `Checkmate! ${stm === 'w' ? 'Black' : 'White'} wins.`;
    } else {
      statusEl.textContent = RESULT_TEXT[state.result] + '.';
    }
  } else if (busy) {
    statusEl.textContent = 'Engine is thinking…';
  } else {
    const youToMove = (stm === 'w') === humanWhite;
    statusEl.textContent = (youToMove ? 'Your move' : 'Engine to move') + (state.inCheck ? ' (check!)' : '.');
  }
}

// ---------- "How the engine thought": draws the search tree the engine recorded ----------
const SVG = 'http://www.w3.org/2000/svg';
function svgEl(name, attrs = {}, text) {
  const el = document.createElementNS(SVG, name);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  if (text !== undefined) el.textContent = text;
  return el;
}

// "+0.3" style score (in pawns, from the engine's point of view) or "mate in N".
function fmtScore(cp) {
  if (Math.abs(cp) >= 29000) {
    const n = Math.ceil((30000 - Math.abs(cp)) / 2);
    return (cp > 0 ? 'mate in ' : 'mated in ') + n;
  }
  return (cp > 0 ? '+' : '') + (cp / 100).toFixed(1);
}
const scoreColour = (cp) => {          // red (bad) -> grey -> green (good for the engine)
  const t = Math.max(0, Math.min(1, (cp + 300) / 600));
  return `hsl(${Math.round(t * 125)}, 55%, 52%)`;
};
const moveText = (uci, pieces) => {
  const p = pieces[uci.slice(0, 2)];
  return (p ? GLYPH[p] + '\uFE0E ' : '') + uci.slice(0, 2) + '→' + uci.slice(2, 4) +
    (uci.length > 4 ? '=' + uci[4].toUpperCase() : '');
};

function renderTrace(t, piecesBefore) {
  const KIND_EXACT = 0, KIND_AT_MOST = 1, KIND_CUTOFF = 2;
  const moves = t.moves;
  if (!moves || !moves.length) return;
  const nExact = moves.filter((m) => m.k === KIND_EXACT).length;
  thinkSumEl.textContent =
    `It searched ${t.nodes.toLocaleString()} positions, looking ${t.depth} half-moves ahead. ` +
    `Of its ${moves.length} possible moves it weighed ${nExact} fully; for the other ${moves.length - nExact} ` +
    `it only had to show they were no better than its best, and moved on.`;

  // Options to draw: the chosen move, then the other fully weighed moves, then the rest.
  const chosen = moves.find((m) => m.m === t.best);
  const others = moves.filter((m) => m !== chosen);
  others.sort((a, b) => (a.k === KIND_EXACT ? 0 : 1) - (b.k === KIND_EXACT ? 0 : 1) || b.s - a.s);
  const cands = [chosen, ...others].slice(0, 5);
  const maxNodes = Math.max(...cands.map((c) => c.n), 1);
  const radius = (n) => 6 + 8 * Math.log10(n + 1) / Math.log10(maxNodes + 1);

  graphEl.innerHTML = '';
  graphEl.setAttribute('viewBox', `0 0 360 ${46 + (Math.min(cands.length, 5) - 1) * 74 + 40}`);
  const X0 = 24, X1 = 112, X2 = 214, Y0 = 46, DY = 74, REPLY_GAP = 23;
  const midY = Y0 + ((cands.length - 1) * DY) / 2;
  for (const [x, label] of [[X0, 'Position'], [X1, 'Its options'], [X2, 'Replies']])
    graphEl.appendChild(svgEl('text', { x, y: 12, class: 'col' }, label));

  const edges = svgEl('g'), nodes = svgEl('g');
  graphEl.append(edges, nodes);
  const curve = (x1, y1, x2, y2, cls) => edges.appendChild(svgEl('path', {
    d: `M${x1},${y1} C${(x1 + x2) / 2},${y1} ${(x1 + x2) / 2},${y2} ${x2},${y2}`, class: 'edge ' + cls,
  }));
  // side=false: label above and score below the circle (centred). side=true: both to its right.
  const node = (x, y, r, m, cls, label, scoreText, side = false) => {
    nodes.appendChild(svgEl('circle', { cx: x, cy: y, r, fill: scoreColour(m.s), class: 'node ' + cls }));
    if (side) {
      nodes.appendChild(svgEl('text', { x: x + r + 5, y: y - 1, class: 'lbl start' }, label));
      nodes.appendChild(svgEl('text', { x: x + r + 5, y: y + 9, class: 'sc start' }, scoreText));
    } else {
      nodes.appendChild(svgEl('text', { x, y: y - r - 4, class: 'lbl' }, label));
      nodes.appendChild(svgEl('text', { x, y: y + r + 10, class: 'sc' }, scoreText));
    }
  };

  nodes.appendChild(svgEl('circle', { cx: X0, cy: midY, r: 11, fill: 'var(--accent)', class: 'node' }));

  cands.forEach((c, i) => {
    const y = Y0 + i * DY;
    const isChosen = c === chosen;
    const bound = c.k === KIND_AT_MOST;
    curve(X0, midY, X1, y, isChosen ? 'chosen' : '');
    node(X1, y, radius(c.n), c, (bound ? 'bound ' : '') + (isChosen ? 'chosen' : ''),
      moveText(c.m, piecesBefore),
      (bound ? 'no better than ' : '') + fmtScore(c.s) + (isChosen ? ' ✔ chosen' : ''));

    if (i >= 3) return;  // replies are drawn for the top three options only
    const after = { ...piecesBefore, [c.m.slice(2, 4)]: piecesBefore[c.m.slice(0, 2)] };
    delete after[c.m.slice(0, 2)];
    const rows = c.ch.length;
    c.ch.forEach((r, j) => {
      const ry = y + (j - (rows - 1) / 2) * REPLY_GAP;
      const cut = r.k === KIND_CUTOFF;
      curve(X1 + radius(c.n), y, X2, ry, isChosen && r.k === KIND_EXACT ? 'chosen' : '');
      const prefix = r.k === KIND_AT_MOST ? '≥ ' : cut ? '≤ ' : '';
      node(X2, ry, 5, r, r.k === KIND_EXACT ? '' : 'bound', moveText(r.m, after),
        prefix + fmtScore(r.s) + (cut ? '  ✂ refuted' : ''), true);
    });
    if (c.more > 0)
      nodes.appendChild(svgEl('text', { x: X2 - 5, y: y + ((rows - 1) / 2) * REPLY_GAP + 20, class: 'more start' },
        `… ${c.more} more replies`));
  });

  graphEl.removeAttribute('hidden');  // (SVG elements have no .hidden property, only the attribute)
  legendEl.hidden = false;
}

async function refresh() {
  state = await call('state');
  render();
}

async function engineTurn() {
  if (state.result !== 0) return;
  busy = true;
  render();
  const level = LEVELS[levelEl.value];
  const started = performance.now();
  const piecesBefore = parsePieces(state.fen);
  const move = await call('think', level);
  const trace = await call('trace');
  const wait = level.minMs - (performance.now() - started);
  if (wait > 0) await sleep(wait);
  if (move) {
    await call('play', move);
    lastMove = [move.slice(0, 2), move.slice(2, 4)];
  }
  busy = false;
  if (trace) renderTrace(trace, piecesBefore);
  await refresh();
}

async function tryMove(from, to, promo) {
  const uci = from + to + (promo || '');
  if (!state.legal.includes(uci)) return false;
  await call('play', uci);
  lastMove = [from, to];
  selected = null;
  busy = false;
  await refresh();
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
  humanWhite = sideEl.value === 'white';
  selected = null;
  lastMove = null;
  pendingPromo = null;
  promoEl.hidden = true;
  busy = true;
  await call('newGame');
  await refresh();
  busy = false;
  if (!humanWhite) await engineTurn();
  else await refresh();
}

document.getElementById('new').addEventListener('click', newGame);
sideEl.addEventListener('change', newGame);
newGame();
