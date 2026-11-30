// The flat (2D) board: draws the squares and pieces into a grid element, slides the piece that just
// moved, and overlays the X-ray / hint arrows. It knows nothing about the game rules or the engine.
// Clicks are not handled here: the page listens once on the grid and reads data-sq from the target.
import { FILES, sqName, squareIndex, isWhitePiece, screenCell } from './chessutil.js';
import { heatCss } from './heat.js';
import { pieceSvg } from './pieces2d.js';

let prevPieces = null;     // what the board showed last time (to fade out a piece that was just captured)
let activeSlide = null;    // the slide in progress: {fen, move, before, start}
const SLIDE_MS = 300;

// o: {
//   fen, pieces, humanWhite,
//   last: [from, to] | null, selected: sq | null, check: sq | null, targets: Map(sq -> true),
//   heatR, heatB: heat maps (see heat.js) or null,  badge: {sq, grade} | null,
//   slide: [from, to] | null  (the move to animate: the one just played, or a step through the history)
// }
export function drawFlatBoard(grid, o) {
  const { fen, pieces, humanWhite, last, selected, check, targets, heatR, heatB, badge, slide } = o;
  const frag = document.createDocumentFragment();
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const rank = humanWhite ? 7 - r : r;
      const file = humanWhite ? f : 7 - f;
      const name = sqName(file, rank);
      const el = document.createElement('div');
      el.className = 'sq ' + ((file + rank) % 2 === 0 ? 'dark' : 'light');
      el.dataset.sq = name;
      if (heatR || heatB) {
        const i = squareIndex(name);
        if (heatR) el.style.setProperty('--heat', heatCss(heatR.levels[i], false));
        if (heatB) el.style.setProperty('--heat2', heatCss(heatB.levels[i], true));
        el.classList.add('heat');
      }
      if (last && last.includes(name)) el.classList.add('last');
      if (name === selected) el.classList.add('selected');
      if (name === check) el.classList.add('check');
      if (targets.has(name)) {
        el.classList.add('target');
        if (pieces[name]) el.classList.add('capture');
      }
      const p = pieces[name];
      if (p) {
        const span = document.createElement('span');
        span.className = 'piece ' + (isWhitePiece(p) ? 'w' : 'b');
        span.innerHTML = pieceSvg(p);
        el.appendChild(span);
      }
      if (badge && badge.sq === name) {
        const g = badge.grade;
        el.insertAdjacentHTML('beforeend', `<i class="gdot sqb" style="--c:${g.color}" title="${g.label}">${g.symbol}</i>`);
      }
      if (f === 0) el.insertAdjacentHTML('beforeend', `<span class="coord rank">${rank + 1}</span>`);
      if (r === 7) el.insertAdjacentHTML('beforeend', `<span class="coord file">${FILES[file]}</span>`);
      frag.appendChild(el);
    }
  }
  grid.replaceChildren(frag);
  if (heatR && heatR.moves.length) drawArrows(grid, heatR.moves, false, humanWhite);
  if (heatB && heatB.moves.length) drawArrows(grid, heatB.moves, true, humanWhite);
  if (slide) {
    activeSlide = { fen, move: slide, before: prevPieces, start: performance.now() };
    slideFlat(grid, slide, prevPieces, 0, pieces, humanWhite);
  } else if (activeSlide && activeSlide.fen === fen && performance.now() - activeSlide.start < SLIDE_MS - 20) {
    // redrawn mid-slide (a highlight or badge changed): carry on the same slide from where it had got to
    slideFlat(grid, activeSlide.move, activeSlide.before, performance.now() - activeSlide.start, pieces, humanWhite);
  }
  prevPieces = pieces;
}

// Slides the piece that just arrived on `to` in from `from` (and the rook too when castling). `elapsed` lets a
// redraw pick the animation up where it had got to. `pieces` is the position now on screen.
function slideFlat(grid, [from, to], before, elapsed, pieces, humanWhite) {
  const size = grid.clientWidth / 8;
  if (!size) return;
  const move = (a, b, ms) => {
    const dest = grid.querySelector(`[data-sq="${b}"]`), piece = dest && dest.querySelector('.piece:not(.ghost)');
    if (!piece || !piece.animate) return;
    const p = screenCell(a, humanWhite), q = screenCell(b, humanWhite);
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
  const arriving = pieces[to];
  if (victim && arriving && victim !== arriving && isWhitePiece(victim) !== isWhitePiece(arriving)) {
    const dest = grid.querySelector(`[data-sq="${to}"]`);
    const ghost = document.createElement('span');
    ghost.className = 'piece ghost ' + (isWhitePiece(victim) ? 'w' : 'b');
    ghost.innerHTML = pieceSvg(victim);
    dest.prepend(ghost);
    const fade = ghost.animate([{ opacity: 1, transform: 'scale(1)' }, { opacity: 0, transform: 'scale(0.6)' }], { duration: 320, delay: 140 - elapsed, fill: 'forwards' });
    fade.onfinish = () => ghost.remove();
  }
  move(from, to, SLIDE_MS);
  // castling: the rook slides too
  if (arriving && arriving.toLowerCase() === 'k' && Math.abs(FILES.indexOf(from[0]) - FILES.indexOf(to[0])) === 2) {
    const kingside = to[0] === 'g', rank = to[1];
    const fromRook = (kingside ? 'h' : 'a') + rank, toRook = (kingside ? 'f' : 'd') + rank;
    if (from[0] === 'e') move(fromRook, toRook, SLIDE_MS); else move(toRook, fromRook, SLIDE_MS);   // stepping back undoes castling
  }
}

// X-ray arrows on the flat board: one per top candidate, as thick as the search effort behind it
function drawArrows(grid, moves, blue, humanWhite) {
  const tint = (v) => (blue ? `hsl(${Math.round(190 + 35 * v)}, 95%, ${Math.round(66 - 16 * v)}%)` : `hsl(${Math.round(55 - 55 * v)}, 100%, 52%)`);
  const cell = (sq) => { const { c, r } = screenCell(sq, humanWhite); return { x: c + 0.5, y: r + 0.5 }; };
  const parts = moves.map((m) => {
    const a = cell(m.from), b = cell(m.to), len = Math.hypot(b.x - a.x, b.y - a.y);
    const ux = (b.x - a.x) / len, uy = (b.y - a.y) / len, w = 0.05 + 0.09 * m.share, head = Math.min(0.32, len * 0.4);
    const sx = a.x + ux * 0.25, sy = a.y + uy * 0.25, ex = b.x - ux * head, ey = b.y - uy * head;
    const hx = -uy * Math.max(w * 1.5, 0.12), hy = ux * Math.max(w * 1.5, 0.12);
    const color = tint(Math.max(0.35, m.share));
    return `<g opacity="${(0.3 + 0.35 * m.share).toFixed(2)}"><line x1="${sx}" y1="${sy}" x2="${ex}" y2="${ey}" stroke="${color}" stroke-width="${w}" stroke-linecap="round"/>` +
      `<path d="M${b.x - ux * 0.06},${b.y - uy * 0.06} L${ex + hx},${ey + hy} L${ex - hx},${ey - hy}Z" fill="${color}"/></g>`;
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
