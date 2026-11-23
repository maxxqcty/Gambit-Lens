// Screen code for the move review: the move list, the evaluation graph, the feedback card, the legend and the
// end-of-game summary. (The logic lives in review.js / grading.js; this file only draws.)
import { GRADES, describe, evalSeries } from './grading.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

// +0.4 / -1.2 / M3 / -M2 from centipawns
export function fmtCp(cp) {
  if (Math.abs(cp) >= 29000) return (cp < 0 ? '-M' : 'M') + Math.ceil((30000 - Math.abs(cp)) / 2);
  const p = cp / 100;
  return (p > 0 ? '+' : '') + p.toFixed(1);
}

// A small round badge with the grade's symbol, coloured by grade.
export function gradeBadge(grade, extra = '') {
  const g = GRADES[grade];
  return `<i class="gdot ${extra}" style="--c:${g.color}" title="${g.label}">${esc(g.symbol)}</i>`;
}

export function renderLegend(el) {
  el.innerHTML = Object.entries(GRADES).map(([key, g]) => `<li>${gradeBadge(key)}<span>${g.label}</span></li>`).join('');
}

// The numbered move list: "1. e4 [Book]   e5 [Book]". Every move is a button: pressing it shows that position.
// `activePly` is the number of half-moves shown on the board (entries.length = the live game).
export function renderMoveList(listEl, statusEl, entries, pending, activePly = entries.length) {
  const rows = [];
  for (const e of entries) {
    if (e.side === 'w' || !rows.length) rows.push({ w: e.side === 'w' ? e : null, b: e.side === 'b' ? e : null });
    else rows[rows.length - 1].b = e;
  }
  const cell = (e) => {
    if (!e) return '<span class="mv empty"></span>';
    const badge = e.status === 'pending' ? '<i class="gdot pending"></i>'
      : e.grade ? gradeBadge(e.grade) : '<i class="gdot none">–</i>';
    const label = `Move ${Math.floor(e.ply / 2) + 1}, ${e.san}${e.grade ? ', ' + GRADES[e.grade].label : ''}`;
    return `<button type="button" class="mv ${e.mover === 'human' ? 'mine' : ''}" data-ply="${e.ply + 1}" aria-label="${esc(label)}"` +
      `${activePly === e.ply + 1 ? ' aria-current="true"' : ''}><b>${esc(e.san)}</b>${badge}</button>`;
  };
  listEl.innerHTML = rows.map((r, i) => `<li><span class="num">${i + 1}.</span>${cell(r.w)}${cell(r.b)}</li>`).join('');
  const active = listEl.querySelector('[aria-current]');
  if (active) active.scrollIntoView({ block: 'nearest' });
  statusEl.textContent = entries.length === 0 ? 'No moves yet' : pending ? `Reviewing… (${pending})` : '';
}

// The evaluation graph: the white area is White's share of the winning chances after each move, so the
// line rises when White is better. A dot sits on every graded move; clicking the graph jumps to that move.
const GRAPH = { w: 240, h: 64 };
export function renderEvalGraph(svg, entries, activePly = entries.length) {
  const n = entries.length;
  if (n === 0) { svg.innerHTML = ''; svg.classList.add('empty'); return; }
  svg.classList.remove('empty');
  const series = evalSeries(entries);
  const x = (i) => (n === 0 ? 0 : (i / n) * GRAPH.w);
  const y = (pct) => GRAPH.h * (1 - pct / 100);
  const line = series.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.pct).toFixed(1)}`).join(' ');
  const area = `${line} L${GRAPH.w},${GRAPH.h} L0,${GRAPH.h} Z`;
  const dots = entries.map((e, i) => {
    if (!e.grade) return '';
    const g = GRADES[e.grade], on = activePly === i + 1;
    return `<circle cx="${x(i + 1).toFixed(1)}" cy="${y(series[i + 1].pct).toFixed(1)}" r="${on ? 4 : 2.4}" fill="${g.color}" ` +
      `stroke="${on ? '#fff' : 'rgba(0,0,0,0.45)'}" stroke-width="${on ? 1.6 : 0.8}"/>`;
  }).join('');
  const marker = activePly >= 0 && activePly <= n
    ? `<line class="now" x1="${x(activePly).toFixed(1)}" x2="${x(activePly).toFixed(1)}" y1="0" y2="${GRAPH.h}"/>` : '';
  svg.setAttribute('viewBox', `0 0 ${GRAPH.w} ${GRAPH.h}`);
  svg.innerHTML = `<path class="area" d="${area}"/><line class="mid" x1="0" x2="${GRAPH.w}" y1="${GRAPH.h / 2}" y2="${GRAPH.h / 2}"/>` +
    `<path class="line" d="${line}"/>${marker}${dots}`;
}

// Which half-move does a click at this x position on the graph mean? (0 = the start, entries.length = now)
export function plyFromGraphClick(svg, clientX, n) {
  const r = svg.getBoundingClientRect();
  const frac = Math.min(1, Math.max(0, (clientX - r.left) / Math.max(1, r.width)));
  return Math.round(frac * n);
}

// "You 87% · Engine 92%" in the panel header.
export function renderAccuracy(el, review, humanSide) {
  const fmt = (s) => (s.accuracy === null ? '–' : `${Math.round(s.accuracy)}%`);
  const mine = review.summary(humanSide), theirs = review.summary(humanSide === 'w' ? 'b' : 'w');
  if (mine.accuracy === null && theirs.accuracy === null) { el.hidden = true; return; }
  el.hidden = false;
  el.innerHTML = `<span>You <b>${fmt(mine)}</b></span><span>Engine <b>${fmt(theirs)}</b></span><small>accuracy</small>`;
}

// The explanation of the move being looked at (shown while stepping through the game).
export function renderDetail(el, entry) {
  if (!entry || !entry.grade) { el.hidden = true; return; }
  const g = GRADES[entry.grade];
  const { detail } = describe({ grade: entry.grade, bestSan: entry.bestSan, forced: entry.forced });
  const evalLine = entry.analysis
    ? `Evaluation ${fmtCp(entry.analysis.bestScore)} with the best move, ${fmtCp(entry.analysis.playedScore)} after ${entry.mover === 'human' ? 'yours' : 'this move'}`
    : '';
  el.hidden = false;
  el.style.setProperty('--c', g.color);
  el.innerHTML = `${gradeBadge(entry.grade, 'big')}<div><p class="d-title">${esc(entry.san)} <span>${g.label}</span></p>` +
    `<p class="d-text">${esc(detail)}</p>${evalLine ? `<p class="d-eval">${esc(evalLine)}</p>` : ''}</div>`;
}

// The card that tells you how your last move was graded.
export class Feedback {
  constructor(root) {
    this.root = root;
    this.badge = root.querySelector('.fb-badge');
    this.title = root.querySelector('.fb-title');
    this.detail = root.querySelector('.fb-detail');
    this.eval = root.querySelector('.fb-eval');
    this.timer = 0;
    root.addEventListener('click', () => this.hide());
  }
  pending() {
    clearTimeout(this.timer);
    this.root.hidden = false;
    this.root.dataset.state = 'pending';
    this.root.style.setProperty('--c', '#8089a0');
    this.badge.innerHTML = '<i class="spinner"></i>';
    this.title.textContent = 'Reviewing your move…';
    this.detail.textContent = '';
    this.eval.textContent = '';
  }
  show(entry) {
    clearTimeout(this.timer);
    const g = GRADES[entry.grade];
    const { detail } = describe({ grade: entry.grade, bestSan: entry.bestSan, forced: entry.forced });
    this.root.hidden = false;
    this.root.dataset.state = entry.grade;
    this.root.style.setProperty('--c', g.color);
    this.badge.textContent = g.symbol;
    this.title.textContent = `${entry.san} is ${g.phrase}`;
    this.detail.textContent = detail;
    this.eval.textContent = entry.analysis
      ? `Evaluation ${fmtCp(entry.analysis.bestScore)} with the best move, ${fmtCp(entry.analysis.playedScore)} after yours`
      : '';
    this.timer = setTimeout(() => this.hide(), 9000);
  }
  hide() {
    clearTimeout(this.timer);
    this.root.hidden = true;
  }
}

// "You 87% [★ 5] [✓ 2] ..." and the same for the engine, shown on the game-over card.
export function renderSummary(el, review, humanSide) {
  const side = (label, key) => {
    const s = review.summary(key);
    const acc = s.accuracy === null ? '–' : `${Math.round(s.accuracy)}%`;
    const chips = Object.entries(GRADES)
      .filter(([k]) => s.counts[k] > 0)
      .map(([k, g]) => `<span class="chip" title="${g.label}">${gradeBadge(k)}<b>${s.counts[k]}</b></span>`)
      .join('');
    return `<div class="sum-col"><p class="sum-who">${label}</p><p class="sum-acc">${acc}<small>accuracy</small></p><div class="sum-chips">${chips || '<span class="muted">no graded moves</span>'}</div></div>`;
  };
  const other = humanSide === 'w' ? 'b' : 'w';
  el.innerHTML = side('You', humanSide) + side('Engine', other);
}
