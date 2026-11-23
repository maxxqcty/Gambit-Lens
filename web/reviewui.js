// Screen code for the move review: the move list, the feedback card, the legend and the end-of-game summary.
// (The logic lives in review.js / grading.js; this file only draws.)
import { GRADES, describe } from './grading.js';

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

// The numbered move list: "1. e4 [Book]   e5 [Book]" with a grade badge beside every move.
export function renderMoveList(listEl, statusEl, entries, pending) {
  const rows = [];
  for (const e of entries) {
    if (e.side === 'w' || !rows.length) rows.push({ w: e.side === 'w' ? e : null, b: e.side === 'b' ? e : null });
    else rows[rows.length - 1].b = e;
  }
  const cell = (e) => {
    if (!e) return '<span class="mv empty"></span>';
    const badge = e.status === 'pending' ? '<i class="gdot pending"></i>'
      : e.grade ? gradeBadge(e.grade) : '<i class="gdot none">–</i>';
    return `<span class="mv ${e.mover === 'human' ? 'mine' : ''}"><b>${esc(e.san)}</b>${badge}</span>`;
  };
  listEl.innerHTML = rows.map((r, i) => `<li><span class="num">${i + 1}.</span>${cell(r.w)}${cell(r.b)}</li>`).join('');
  listEl.scrollTop = listEl.scrollHeight;
  statusEl.textContent = entries.length === 0 ? 'No moves yet' : pending ? `Reviewing… (${pending})` : '';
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
