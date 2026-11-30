// The X-ray heat map: turns the engine's raw "where did the search spend its time" numbers into
// something the board can draw. No screen code here.
import { lineToSan } from './sidepanel.js';

// CSS colour of one square of the flat board for a heat level 0..1 (red/yellow for the engine, blue for the hint)
export const heatCss = (v, blue = false) => (v < 0.12 ? 'transparent' : blue
  ? `hsla(${Math.round(190 + 35 * v)}, 95%, ${Math.round(66 - 16 * v)}%, ${(0.14 + 0.4 * v).toFixed(2)})`
  : `hsla(${Math.round(55 - 55 * v)}, 100%, ${Math.round(58 - 8 * v)}%, ${(0.12 + 0.38 * v).toFixed(2)})`);

// data: {squares: 64 counts, moves: [{uci, n}]} from the worker; fen: the position that was searched.
// Returns null if nothing was searched, else {levels, counts, moves, key}:
//   levels: 64 numbers 0..1 (square root of the share, so the main candidates stand out and minor ones still show)
//   moves:  the top candidates by search effort: {from, to, share (vs the best), pct (of all effort), san}
export function heatFrom(data, fen) {
  const counts = data.squares;
  const max = Math.max(...counts);
  if (!max) return null;
  const levels = counts.map((c) => Math.sqrt(c / max));
  const total = data.moves.reduce((a, m) => a + m.n, 0) || 1;
  const best = Math.max(...data.moves.map((m) => m.n), 1);
  const moves = data.moves.slice().sort((a, b) => b.n - a.n).slice(0, 4)
    .filter((m, i) => i === 0 || m.n / best >= 0.08)
    .map((m) => ({ from: m.uci.slice(0, 2), to: m.uci.slice(2, 4), share: m.n / best, pct: Math.round((100 * m.n) / total), san: lineToSan(fen, m.uci)[0] }));
  return { levels, counts, moves, key: data.moves.map((m) => m.uci + m.n).join() };
}
