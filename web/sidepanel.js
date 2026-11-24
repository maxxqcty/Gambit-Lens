// The left side of the page: an evaluation bar, and a card for each player.
//  - Engine card: what the engine is thinking right now. After every finished search depth it lists the depth,
//    its evaluation and the line of moves it expects, with how many positions it has looked at.
//  - Your card: how long you have been thinking, your total time, and the review of your last move (what you
//    played, its grade, and what the engine would have played instead).
//  - Both cards show the pieces that side has captured and who is ahead in material.
import { GRADES, evalSeries, winPercent } from './grading.js';
import { toSan } from './san.js';
import { fmtCp } from './reviewui.js';

const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9 };
const START = { p: 8, n: 2, b: 2, r: 2, q: 1 };
const ICON = { q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' };

// FEN placement -> {"e4": "P", ...}
export function piecesOf(fen) {
  const map = {};
  fen.split(' ')[0].split('/').forEach((row, i) => {
    let f = 0;
    for (const ch of row) {
      if (/\d/.test(ch)) f += Number(ch);
      else map['abcdefgh'[f++] + (8 - i)] = ch;
    }
  });
  return map;
}

// Which pieces each side has taken, and the material difference (positive: White is ahead).
export function captured(fen) {
  const have = { w: { p: 0, n: 0, b: 0, r: 0, q: 0 }, b: { p: 0, n: 0, b: 0, r: 0, q: 0 } };
  for (const p of Object.values(piecesOf(fen))) {
    const t = p.toLowerCase();
    if (t === 'k') continue;
    have[p === t ? 'b' : 'w'][t]++;
  }
  const taken = (side) => {             // pieces of `side` that are gone (a promotion can make the count go up: never below 0)
    const out = [];
    for (const t of ['q', 'r', 'b', 'n', 'p']) for (let i = have[side][t]; i < START[t]; i++) out.push(t);
    return out;
  };
  let mat = 0;
  for (const t of Object.keys(VALUE)) mat += VALUE[t] * (have.w[t] - have.b[t]);
  return { byWhite: taken('b'), byBlack: taken('w'), diff: mat };
}

// Plays a UCI move on a {square: piece} map (castling, en passant and promotion included).
function applyUci(pieces, uci) {
  const from = uci.slice(0, 2), to = uci.slice(2, 4), p = pieces[from];
  if (!p) return pieces;
  const next = { ...pieces };
  delete next[from];
  if (p.toLowerCase() === 'p' && from[0] !== to[0] && !pieces[to]) delete next[to[0] + from[1]];      // en passant
  if (p.toLowerCase() === 'k' && Math.abs(from.charCodeAt(0) - to.charCodeAt(0)) === 2) {             // castling: move the rook too
    const rank = from[1], kingside = to[0] === 'g';
    const rf = (kingside ? 'h' : 'a') + rank, rt = (kingside ? 'f' : 'd') + rank;
    next[rt] = next[rf]; delete next[rf];
  }
  next[to] = uci.length > 4 ? (p === p.toUpperCase() ? uci[4].toUpperCase() : uci[4]) : p;
  return next;
}

// "e2e4 e7e5 g1f3" from this position -> ["e4", "e5", "Nf3"]
export function lineToSan(fen, line) {
  let pieces = piecesOf(fen);
  const out = [];
  for (const uci of line.split(' ').filter(Boolean)) {
    try { out.push(toSan({ pieces, uci })); } catch (e) { out.push(uci); }
    pieces = applyUci(pieces, uci);
  }
  return out;
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const fmtTime = (ms) => { const s = Math.floor(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const fmtNodes = (n) => (n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? Math.round(n / 1e3) + 'k' : String(n));

export class SidePanel {
  // ctx() returns what is on screen: { fen, humanWhite, live, viewPly, entries, levelName, result }
  constructor(root, ctx) {
    this.root = root;
    this.ctx = ctx;
    this.$ = (id) => root.querySelector('#' + id);
    this.reset();
    setInterval(() => this.tick(), 250);
  }

  reset() {
    this.lines = [];            // engine search info for the current (or last) think: [{depth, score, nodes, ms, pv}]
    this.thinkFen = null;       // the position the engine is thinking about
    this.thinking = false;
    this.thinkStart = 0;
    this.engineCp = null;       // the engine's latest evaluation, from White's side
    this.lastEngineMove = null;
    this.turnStart = null;      // when your current turn began
    this.yourTotal = 0;
    this.yourLast = null;       // how long you thought about your last move (ms)
    this.update();
  }

  engineStart(fen) {
    this.thinking = true;
    this.thinkFen = fen;
    this.thinkStart = performance.now();
    this.lines = [];
    this.update();
  }
  onInfo(info) {
    if (!this.thinking || !this.thinkFen) return;
    const whiteToMove = this.thinkFen.split(' ')[1] === 'w';
    this.lines.push(info);
    this.engineCp = whiteToMove ? info.score : -info.score;
    this.update();
  }
  engineDone(move) {
    this.thinking = false;
    this.lastEngineMove = move && this.thinkFen ? lineToSan(this.thinkFen, move)[0] : null;
    this.update();
  }
  yourTurn() { if (this.turnStart === null) { this.turnStart = performance.now(); this.update(); } }
  youMoved() {
    if (this.turnStart !== null) { this.yourLast = performance.now() - this.turnStart; this.yourTotal += this.yourLast; }
    this.turnStart = null;
    this.update();
  }

  tick() {   // the clocks
    const c = this.ctx();
    if (!c) return;
    if (this.thinking) this.$('ce-state').textContent = `Thinking · ${((performance.now() - this.thinkStart) / 1000).toFixed(1)}s`;
    if (this.turnStart !== null && c.result === 0) {
      const now = performance.now() - this.turnStart;
      this.$('cy-state').textContent = `Your turn · ${fmtTime(now)}`;
      this.$('cy-total').textContent = fmtTime(this.yourTotal + now);
    }
  }

  // White's evaluation for what is on the board: while looking back, the review's figure for that move;
  // otherwise the newest of the engine's own thinking and the review of the last move.
  evalNow(c) {
    const series = evalSeries(c.entries);
    if (!c.live) return series[c.viewPly] ? series[c.viewPly].cp : 0;
    const last = c.entries[c.entries.length - 1];
    if (this.thinking && this.engineCp !== null) return this.engineCp;
    if (last && last.analysis) return series[series.length - 1].cp;
    return this.engineCp ?? 0;
  }

  update() {
    const c = this.ctx();
    if (!c || !c.fen) return;
    const humanSide = c.humanWhite ? 'w' : 'b';

    // ---- evaluation bar: White's share of the winning chances; your side is at the bottom
    const cp = this.evalNow(c);
    const white = winPercent(cp);
    const bar = this.$('evalbar');
    bar.classList.toggle('flip', !c.humanWhite);
    bar.style.setProperty('--white', `${white.toFixed(1)}%`);
    const txt = this.$('eb-text');
    txt.textContent = fmtCp(cp).replace(/^\+/, '');
    txt.classList.toggle('on-white', (white >= 50) === c.humanWhite);
    bar.title = `Evaluation ${fmtCp(cp)} (White's view)`;

    // ---- captured pieces and material
    const cap = captured(c.fen);
    const capHtml = (list, color, lead) => `<span class="caps ${color}">${list.map((t) => `<i class="cap-${t}">${ICON[t]}</i>`).join('')}</span>` +
      (lead > 0 ? `<b class="lead">+${lead}</b>` : '');
    const youTook = c.humanWhite ? cap.byWhite : cap.byBlack, engTook = c.humanWhite ? cap.byBlack : cap.byWhite;
    const youLead = c.humanWhite ? cap.diff : -cap.diff;
    this.$('cy-caps').innerHTML = youTook.length || youLead > 0 ? capHtml(youTook, c.humanWhite ? 'b' : 'w', youLead) : '<span class="none">No captures yet</span>';
    this.$('ce-caps').innerHTML = engTook.length || -youLead > 0 ? capHtml(engTook, c.humanWhite ? 'w' : 'b', -youLead) : '<span class="none">No captures yet</span>';

    // ---- engine card
    this.$('ce-level').textContent = `${c.levelName} · plays ${c.humanWhite ? 'Black' : 'White'}`;
    if (!this.thinking) {
      this.$('ce-state').textContent = c.result !== 0 ? 'Game over'
        : this.lastEngineMove ? `Played ${this.lastEngineMove}` : 'Waiting';
    }
    this.root.querySelector('#card-engine').classList.toggle('active', this.thinking);
    const list = this.$('ce-lines');
    if (!this.lines.length) {
      list.innerHTML = `<li class="empty">${this.thinking ? 'Starting the search…' : 'Its search appears here while it thinks: how deep it looked, the score, and the moves it expects.'}</li>`;
    } else {
      const whiteToMove = this.thinkFen.split(' ')[1] === 'w';
      list.innerHTML = this.lines.slice(-7).reverse().map((l, i) => {
        const wcp = whiteToMove ? l.score : -l.score;
        const san = lineToSan(this.thinkFen, l.pv).slice(0, 6);
        return `<li class="${i === 0 ? 'now' : ''}"><span class="d">d${l.depth}</span><span class="ev ${wcp >= 0 ? 'w' : 'b'}">${esc(fmtCp(wcp))}</span>` +
          `<span class="pv"><b>${esc(san[0] || '')}</b> ${esc(san.slice(1).join(' '))}</span></li>`;
      }).join('');
    }
    const top = this.lines[this.lines.length - 1];
    this.$('ce-stats').textContent = top
      ? `${fmtNodes(top.nodes)} positions · ${top.ms > 0 ? fmtNodes(Math.round(top.nodes / (top.ms / 1000))) + '/s' : 'instant'} · ${(top.ms / 1000).toFixed(2)}s`
      : '';

    // ---- your card
    this.$('cy-side').textContent = `Plays ${c.humanWhite ? 'White' : 'Black'}`;
    const myTurn = this.turnStart !== null && c.result === 0;
    this.root.querySelector('#card-you').classList.toggle('active', myTurn);
    if (!myTurn) this.$('cy-state').textContent = c.result !== 0 ? 'Game over' : 'Engine to move';
    this.$('cy-total').textContent = fmtTime(this.yourTotal + (myTurn ? performance.now() - this.turnStart : 0));
    this.$('cy-lastt').textContent = this.yourLast === null ? '–' : `${(this.yourLast / 1000).toFixed(1)}s`;
    const mine = c.entries.filter((e) => e.side === humanSide);
    const lastMine = mine[mine.length - 1];
    const rev = this.$('cy-review');
    if (!lastMine) rev.innerHTML = '<span class="none">Your moves are reviewed here.</span>';
    else if (!lastMine.grade) rev.innerHTML = `<span class="mv">${esc(lastMine.san)}</span> <span class="none">reviewing…</span>`;
    else {
      const g = GRADES[lastMine.grade];
      const better = lastMine.bestSan && lastMine.bestSan !== lastMine.san && !['best', 'book', 'brilliant'].includes(lastMine.grade);
      rev.innerHTML = `<span class="mv">${esc(lastMine.san)}</span><i class="gdot" style="--c:${g.color}">${esc(g.symbol)}</i><span style="color:${g.color}">${g.label}</span>` +
        (better ? `<span class="alt">Engine preferred <b>${esc(lastMine.bestSan)}</b></span>` : '');
    }
  }
}
