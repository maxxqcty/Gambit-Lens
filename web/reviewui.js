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

// The evaluation graph. The curve is White's share of the winning chances after each move: above the middle line
// White is ahead (light fill), below it Black is (dark fill). Graded moves get a dot; the notable ones (brilliant
// moves and the costly mistakes) are bigger so the turning points of the game stand out. It is drawn at the real
// pixel size of the element, so circles stay round.
const NOTABLE = new Set(['brilliant', 'mistake', 'miss', 'blunder']);
const PAD = 10;

// A smooth curve through the points that never overshoots between them (monotone cubic), as an SVG path.
function smoothPath(pts) {
  const n = pts.length;
  if (n < 2) return `M${pts[0].x},${pts[0].y}`;
  const dx = [], m = [], t = new Array(n);
  for (let i = 0; i < n - 1; i++) { dx[i] = pts[i + 1].x - pts[i].x; m[i] = (pts[i + 1].y - pts[i].y) / dx[i]; }
  t[0] = m[0]; t[n - 1] = m[n - 2];
  for (let i = 1; i < n - 1; i++) t[i] = m[i - 1] * m[i] <= 0 ? 0 : (m[i - 1] + m[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (m[i] === 0) { t[i] = 0; t[i + 1] = 0; continue; }
    const a = t[i] / m[i], b = t[i + 1] / m[i], h = Math.hypot(a, b);
    if (h > 3) { t[i] = (3 * a / h) * m[i]; t[i + 1] = (3 * b / h) * m[i]; }
  }
  let d = `M${pts[0].x.toFixed(1)},${pts[0].y.toFixed(1)}`;
  for (let i = 0; i < n - 1; i++) {
    const k = dx[i] / 3;
    d += ` C${(pts[i].x + k).toFixed(1)},${(pts[i].y + t[i] * k).toFixed(1)} ${(pts[i + 1].x - k).toFixed(1)},${(pts[i + 1].y - t[i + 1] * k).toFixed(1)} ${pts[i + 1].x.toFixed(1)},${pts[i + 1].y.toFixed(1)}`;
  }
  return d;
}

export function renderEvalGraph(svg, entries, activePly = entries.length) {
  const n = entries.length;
  const box = svg.parentElement && svg.parentElement.classList.contains('ml-chart') ? svg.parentElement : null;
  if (n === 0) {   // before the first move: an empty frame with a hint, so the graph is always there to find
    const W0 = Math.max(120, Math.round(svg.clientWidth || 360)), H0 = Math.max(60, Math.round(svg.clientHeight || 128));
    svg.setAttribute('viewBox', `0 0 ${W0} ${H0}`);
    svg.innerHTML = `<line class="mid" x1="0" x2="${W0}" y1="${H0 / 2}" y2="${H0 / 2}"/>`;
    svg.classList.add('empty'); if (box) { box.hidden = false; box.classList.add('blank'); } return;
  }
  if (box) box.classList.remove('blank');
  svg.classList.remove('empty');
  if (box) box.hidden = false;
  const W = Math.max(120, Math.round(svg.clientWidth || 360)), H = Math.max(60, Math.round(svg.clientHeight || 120));
  const series = evalSeries(entries);
  const x = (i) => (n === 1 ? W / 2 : (i / n) * W);
  // quiet games stay near 50%, so the vertical scale is stretched a little (x2.4, clamped) to keep the curve readable
  const y = (pct) => PAD + (H - 2 * PAD) * (1 - Math.min(100, Math.max(0, 50 + (pct - 50) * 2.4)) / 100);
  const mid = y(50);
  const pts = series.map((p, i) => ({ x: x(i), y: y(p.pct) }));
  if (n === 1) pts[0].x = 0;
  const curve = smoothPath(pts);
  const area = `${curve} L${pts[pts.length - 1].x.toFixed(1)},${mid.toFixed(1)} L${pts[0].x.toFixed(1)},${mid.toFixed(1)} Z`;
  const grid = [25, 75].map((v) => `<line class="grid" x1="0" x2="${W}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}"/>`).join('');
  const dots = entries.map((e, i) => {
    if (!e.grade || activePly === i + 1) return '';
    const g = GRADES[e.grade], big = NOTABLE.has(e.grade);
    return `<circle cx="${pts[i + 1].x.toFixed(1)}" cy="${pts[i + 1].y.toFixed(1)}" r="${big ? 4.2 : 2.3}" fill="${g.color}" ` +
      `stroke="${big ? 'rgba(10,12,18,0.85)' : 'none'}" stroke-width="${big ? 1.6 : 0}"/>`;
  }).join('');
  const at = activePly >= 0 && activePly <= n ? activePly : null;
  const active = at === null ? '' :
    `<line class="now" x1="${pts[at].x.toFixed(1)}" x2="${pts[at].x.toFixed(1)}" y1="${PAD - 4}" y2="${H - PAD + 4}"/>` +
    `<circle class="nowdot" cx="${pts[at].x.toFixed(1)}" cy="${pts[at].y.toFixed(1)}" r="5.5" fill="${at > 0 && entries[at - 1].grade ? GRADES[entries[at - 1].grade].color : '#e3bd6e'}"/>`;
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.innerHTML =
    `<defs><clipPath id="evUp"><rect x="0" y="0" width="${W}" height="${mid.toFixed(1)}"/></clipPath>` +
    `<clipPath id="evDown"><rect x="0" y="${mid.toFixed(1)}" width="${W}" height="${(H - mid).toFixed(1)}"/></clipPath>` +
    `<linearGradient id="evWhite" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fbf7ee" stop-opacity="0.95"/><stop offset="1" stop-color="#fbf7ee" stop-opacity="0.35"/></linearGradient>` +
    `<linearGradient id="evBlack" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0b0e15" stop-opacity="0.35"/><stop offset="1" stop-color="#0b0e15" stop-opacity="0.9"/></linearGradient></defs>` +
    `${grid}<path class="area-w" d="${area}" clip-path="url(#evUp)"/><path class="area-b" d="${area}" clip-path="url(#evDown)"/>` +
    `<line class="mid" x1="0" x2="${W}" y1="${mid.toFixed(1)}" y2="${mid.toFixed(1)}"/><path class="line" d="${curve}"/>${active}${dots}`;
}

// What the hover tooltip says for a half-move: "12. Nf3", its grade and the evaluation after it.
export function graphTip(entries, ply) {
  if (ply <= 0) return { title: 'Start', grade: null, detail: 'Equal position' };
  const e = entries[ply - 1];
  if (!e) return null;
  const cp = evalSeries(entries)[ply].cp;
  const g = e.grade ? GRADES[e.grade] : null;
  return { title: `${Math.floor((ply - 1) / 2) + 1}${e.side === 'w' ? '.' : '…'} ${e.san}`, grade: g, detail: `Evaluation ${fmtCp(cp)}` };
}

// Which half-move does a click at this x position on the graph mean? (0 = the start, entries.length = now)
export function plyFromGraphClick(svg, clientX, n) {
  const r = svg.getBoundingClientRect();
  const frac = Math.min(1, Math.max(0, (clientX - r.left) / Math.max(1, r.width)));
  return Math.round(frac * n);
}

// Two cards at the top of the panel: your accuracy and the engine's, each with a bar.
export function renderAccuracy(el, review, humanSide) {
  const mine = review.summary(humanSide), theirs = review.summary(humanSide === 'w' ? 'b' : 'w');
  if (!review.entries.length) { el.hidden = true; return; }   // shown from the first move; '–' until a move is scored (book moves are not)
  const card = (label, s, cls) => {
    const v = s.accuracy === null ? null : Math.round(s.accuracy);
    return `<span class="acc ${cls}" title="${v === null ? 'Opening (book) moves are not scored; accuracy starts after the opening' : 'Accuracy'}"><span class="acc-who">${label}</span>` +
      `<b>${v === null ? '–' : v}${v === null ? '' : '<small>%</small>'}</b>` +
      `<i class="acc-bar"><i style="width:${v === null ? 0 : v}%"></i></i></span>`;
  };
  el.hidden = false;
  el.innerHTML = card('You', mine, 'you') + card('Engine', theirs, 'eng') + '<small class="acc-note">accuracy</small>';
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
