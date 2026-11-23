// Animated search-tree diagram ("How the engine thought").
//
// The engine posts one snapshot of its search tree each time it finishes a depth (1, 2, 3 ...).
// Each snapshot lists its candidate moves and, for the top ones, the replies it checked. This file
// draws those snapshots as a graph. Every move keeps ONE persistent node object, so when a deeper
// snapshot arrives the nodes grow, slide to their new rank, change colour and new replies sprout:
// you can watch the engine change its mind as it looks further ahead.
'use strict';

const GLYPH = {
  K: '♚', Q: '♛', R: '♜', B: '♝', N: '♞', P: '♟',  // solid glyphs for both colours, coloured with CSS
  k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟',
};

const SVG_NS = 'http://www.w3.org/2000/svg';
function svgEl(name, attrs = {}, text) {
  const el = document.createElementNS(SVG_NS, name);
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

// Hue 0 (red, bad for the engine) ... 125 (green, good).
const scoreHue = (cp) => Math.round(Math.max(0, Math.min(1, (cp + 300) / 600)) * 125);

function moveText(uci, pieces) {
  const p = pieces[uci.slice(0, 2)];
  return (p ? GLYPH[p] + '︎ ' : '') + uci.slice(0, 2) + '→' + uci.slice(2, 4) +
    (uci.length > 4 ? '=' + uci[4].toUpperCase() : '');
}

const KIND_EXACT = 0, KIND_AT_MOST = 1, KIND_CUTOFF = 2;

// Layout (SVG units). The SVG is 560 wide; replies' text runs to the right of the third column.
const W = 560, X0 = 44, X1 = 200, X2 = 372, Y0 = 50, DY = 74, REPLY_GAP = 23;
const MAX_CANDIDATES = 5, MAX_REPLY_CANDIDATES = 3;
const STEP_MS = 420;          // how long each depth stays on screen before the next one appears
const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

class SearchGraph {
  constructor(svg, summaryEl, legendEl) {
    this.svg = svg;
    this.summaryEl = summaryEl;
    this.legendEl = legendEl;
    this.edgeLayer = svgEl('g');
    this.nodeLayer = svgEl('g');
    this.colHeads = [];
    for (const [x, label] of [[X0, 'POSITION'], [X1, 'ITS OPTIONS'], [X2 + 40, 'REPLIES IT CHECKED']])
      svg.appendChild(svgEl('text', { x, y: 14, class: 'col' }, label));
    svg.append(this.edgeLayer, this.nodeLayer);
    this.scene = new Map();   // id -> node
    this.queue = [];
    this.busy = false;
    this.waiters = [];
    this.pieces = {};
    this.raf = 0;
    this.root = null;
  }

  // Called when the engine starts thinking: clear the old tree.
  begin(piecesBefore) {
    this.pieces = piecesBefore;
    this.queue = [];
    this.clear();
  }

  clear() {
    for (const n of this.scene.values()) n.dead = true;
    for (const n of this.scene.values()) { n.talpha = 0; }
    this.requestFrame();
  }

  // Back to the empty state (new game).
  reset() {
    this.queue = [];
    this.scene.clear();
    this.edgeLayer.innerHTML = '';
    this.nodeLayer.innerHTML = '';
    this.svg.setAttribute('hidden', '');
    this.legendEl.hidden = true;
    this.summaryEl.textContent = 'The diagram appears when the engine starts thinking.';
  }

  enqueue(snapshot) {
    this.queue.push(snapshot);
    this.pump();
  }

  // Marks the end of thinking: the best move becomes "chosen".
  finish() {
    this.queue.push({ final: true });
    this.pump();
  }

  // Resolves once every queued snapshot has been shown for its time.
  idle() {
    if (!this.busy && this.queue.length === 0) return Promise.resolve();
    return new Promise((resolve) => this.waiters.push(resolve));
  }

  pump() {
    if (this.busy) return;
    const item = this.queue.shift();
    if (!item) {
      this.waiters.splice(0).forEach((resolve) => resolve());
      return;
    }
    this.busy = true;
    if (item.final) this.markFinal();
    else this.show(item);
    setTimeout(() => { this.busy = false; this.pump(); }, item.final ? 250 : STEP_MS);
  }

  // ---- building the target layout for a snapshot ----
  show(snap) {
    this.lastSnap = snap;
    this.final = false;
    this.svg.removeAttribute('hidden');   // (SVG elements have no .hidden property, only the attribute)
    this.legendEl.hidden = false;
    this.setSummary(snap, false);
    const moves = snap.moves;
    if (!moves || !moves.length) return;

    const best = moves.find((m) => m.m === snap.best) || moves[0];
    const others = moves.filter((m) => m !== best);
    others.sort((a, b) => (a.k === KIND_EXACT ? 0 : 1) - (b.k === KIND_EXACT ? 0 : 1) || b.s - a.s);
    const cands = [best, ...others].slice(0, MAX_CANDIDATES);
    const maxNodes = Math.max(...cands.map((c) => c.n), 1);
    const midY = Y0 + ((cands.length - 1) * DY) / 2;
    this.targetHeight = Y0 + (cands.length - 1) * DY + 44;
    this.svg.setAttribute('viewBox', `0 0 ${W} ${this.targetHeight}`);

    const live = new Set(['root']);
    const rootNode = this.upsert('root', null, { x: X0, y: midY, r: 11, hue: 150, label: '', score: '', lblDy: 0 });
    rootNode.kind = 'root';

    cands.forEach((c, i) => {
      const y = Y0 + i * DY;
      const id = 'c:' + c.m;
      live.add(id);
      const isBest = c === best;
      const bound = c.k === KIND_AT_MOST;
      const node = this.upsert(id, 'root', {
        x: X1, y,
        r: 6 + 8 * Math.log10(c.n + 1) / Math.log10(maxNodes + 1),
        hue: scoreHue(c.s),
        label: moveText(c.m, this.pieces),
        score: (bound ? 'no better than ' : '') + fmtScore(c.s) + (isBest ? '  ← best so far' : ''),
      });
      node.kind = 'cand';
      node.bound = bound;
      node.best = isBest;

      if (i >= MAX_REPLY_CANDIDATES) return;
      const after = { ...this.pieces, [c.m.slice(2, 4)]: this.pieces[c.m.slice(0, 2)] };
      delete after[c.m.slice(0, 2)];
      const rows = c.ch.length;
      c.ch.forEach((r, j) => {
        const rid = id + '>' + r.m;
        live.add(rid);
        const cut = r.k === KIND_CUTOFF;
        const prefix = r.k === KIND_AT_MOST ? '≥ ' : cut ? '≤ ' : '';
        const rn = this.upsert(rid, id, {
          x: X2, y: y + (j - (rows - 1) / 2) * REPLY_GAP, r: 5, hue: scoreHue(r.s),
          label: moveText(r.m, after), score: prefix + fmtScore(r.s) + (cut ? '   ✂ refuted' : ''), side: true,
        });
        rn.kind = 'reply';
        rn.bound = r.k !== KIND_EXACT;
        rn.onBestPath = isBest && r.k === KIND_EXACT;
      });
      if (c.more > 0) {
        const mid = id + '#more';
        live.add(mid);
        const mn = this.upsert(mid, id, {
          x: X2 - 5, y: y + ((rows - 1) / 2) * REPLY_GAP + 22, r: 0, hue: 0,
          label: '', score: `… ${c.more} more replies`, side: true,
        });
        mn.kind = 'more';
      }
    });

    // Anything not in this snapshot fades out.
    for (const [id, n] of this.scene) if (!live.has(id)) { n.talpha = 0; n.dead = true; }
    this.requestFrame();
  }

  markFinal() {
    this.final = true;
    for (const n of this.scene.values()) {
      if (n.kind === 'cand' && n.best) n.score = n.score.replace('← best so far', '✔ chosen');
    }
    if (this.lastSnap) this.setSummary(this.lastSnap, true);
    this.requestFrame();
  }

  setSummary(snap, final) {
    const moves = snap.moves || [];
    const exact = moves.filter((m) => m.k === KIND_EXACT).length;
    const plies = `${snap.depth} half-move${snap.depth === 1 ? '' : 's'}`;
    this.summaryEl.textContent = final
      ? `Done. It searched ${snap.nodes.toLocaleString()} positions, looking ${plies} ahead. Of its ` +
        `${moves.length} possible moves it weighed ${exact} fully; for the other ${moves.length - exact} it only ` +
        `had to show they were no better than its best, and moved on.`
      : `Thinking… looking ${plies} ahead (${snap.nodes.toLocaleString()} positions so far). ` +
        `Best so far: ${snap.best.slice(0, 2)}→${snap.best.slice(2, 4)}.`;
  }

  // ---- persistent nodes ----
  upsert(id, parentId, t) {
    let n = this.scene.get(id);
    if (!n) {
      const parent = parentId ? this.scene.get(parentId) : null;
      n = {
        id, parentId,
        x: parent ? parent.x : t.x, y: parent ? parent.y : t.y,   // new nodes sprout from their parent
        r: 0, alpha: 0, hue: t.hue,
        g: svgEl('g'), circle: svgEl('circle', { r: 0 }),
        lbl: svgEl('text', { class: 'lbl' }), sc: svgEl('text', { class: 'sc' }),
        edge: parentId ? svgEl('path', { class: 'edge' }) : null,
      };
      n.g.append(n.circle, n.lbl, n.sc);
      this.nodeLayer.appendChild(n.g);
      if (n.edge) this.edgeLayer.appendChild(n.edge);
      this.scene.set(id, n);
    }
    n.dead = false;
    n.tx = t.x; n.ty = t.y; n.tr = t.r; n.thue = t.hue; n.talpha = 1;
    n.label = t.label; n.score = t.score; n.side = !!t.side;
    return n;
  }

  requestFrame() {
    if (!this.raf) this.raf = requestAnimationFrame(() => { this.raf = 0; this.tick(); });
  }

  tick() {
    const k = reduceMotion ? 1 : 0.16;   // easing speed: each frame closes 16% of the remaining gap
    let moving = false;
    const ease = (a, b) => {
      const d = b - a;
      if (Math.abs(d) < 0.15) return b;
      moving = true;
      return a + d * k;
    };
    for (const [id, n] of this.scene) {
      n.x = ease(n.x, n.tx); n.y = ease(n.y, n.ty); n.r = ease(n.r, n.tr);
      n.alpha = ease(n.alpha, n.talpha); n.hue = ease(n.hue, n.thue);
      if (n.dead && n.alpha < 0.03) {
        n.g.remove();
        if (n.edge) n.edge.remove();
        this.scene.delete(id);
        continue;
      }
      this.draw(n);
    }
    // Edges follow their (moving) endpoints.
    for (const n of this.scene.values()) {
      if (!n.edge) continue;
      const p = this.scene.get(n.parentId);
      if (!p || n.kind === 'more') { n.edge.setAttribute('d', ''); continue; }
      const x1 = p.x + (p.kind === 'root' ? p.r : p.r), y1 = p.y;
      const mx = (x1 + n.x) / 2;
      n.edge.setAttribute('d', `M${x1},${y1} C${mx},${y1} ${mx},${n.y} ${n.x - n.r},${n.y}`);
      const onPath = (n.kind === 'cand' && n.best) || n.onBestPath;
      n.edge.setAttribute('class', 'edge' + (onPath ? ' chosen' : '') + (this.final && onPath ? ' final' : ''));
      n.edge.style.opacity = String(Math.min(n.alpha, p.alpha) * (onPath ? 1 : 0.6));
    }
    if (moving) this.requestFrame();
  }

  draw(n) {
    n.g.setAttribute('transform', `translate(${n.x.toFixed(1)},${n.y.toFixed(1)})`);
    n.g.style.opacity = String(Math.max(0, Math.min(1, n.alpha)));
    n.circle.setAttribute('r', Math.max(0, n.r).toFixed(1));
    if (n.kind === 'root') n.circle.setAttribute('fill', 'var(--accent)');
    else n.circle.setAttribute('fill', `hsl(${Math.round(n.hue)}, 55%, 52%)`);
    n.circle.setAttribute('class', 'node' + (n.bound ? ' bound' : '') + (n.kind === 'cand' && n.best ? ' chosen' : '') +
      (n.kind === 'cand' && n.best && this.final ? ' final' : ''));
    if (n.kind === 'more') n.circle.setAttribute('class', 'node hidden');
    const r = Math.max(0, n.r);
    if (n.side) {
      n.lbl.setAttribute('class', 'lbl start'); n.sc.setAttribute('class', 'sc start');
      n.lbl.setAttribute('x', (r + 6).toFixed(1)); n.lbl.setAttribute('y', n.kind === 'more' ? 3 : -1);
      n.sc.setAttribute('x', (r + 6).toFixed(1)); n.sc.setAttribute('y', n.kind === 'more' ? 3 : 9);
      if (n.kind === 'more') n.sc.setAttribute('class', 'more start');
    } else {
      n.lbl.setAttribute('x', 0); n.lbl.setAttribute('y', (-r - 5).toFixed(1));
      n.sc.setAttribute('x', 0); n.sc.setAttribute('y', (r + 11).toFixed(1));
    }
    if (n.lbl.textContent !== n.label) n.lbl.textContent = n.label;
    if (n.sc.textContent !== n.score) n.sc.textContent = n.score;
  }
}
