// Move grading: turns the engine's analysis of a move into Brilliant / Best / ... / Blunder.
// Pure logic with no screen code, so it can be tested on its own (see grading.test.mjs).
//
// How it works. For each move the engine reports two scores for the player who moved:
//   bestScore    how good the position is if they play the engine's favourite move
//   playedScore  how good it is after the move they actually played
// Both are converted to a "winning chance" (0-100), and the drop between them is the move's LOSS.
// The loss decides the grade; a few extra rules recognise book moves, sacrifices (Brilliant) and
// missed opportunities (Miss).

const MATE_BOUND = 29000;            // |score| above this means "forced mate"

export const GRADES = {
  brilliant:  { label: 'Brilliant',  phrase: 'a brilliant move',  symbol: '!!', color: '#1baca6' },
  best:       { label: 'Best',       phrase: 'the best move',     symbol: '★',  color: '#81b64c' },
  excellent:  { label: 'Excellent',  phrase: 'an excellent move', symbol: '!',  color: '#96bc4b' },
  good:       { label: 'Good',       phrase: 'a good move',       symbol: '✓',  color: '#a3b18a' },
  book:       { label: 'Book',       phrase: 'a book move',       symbol: 'B',  color: '#a88865' },
  inaccuracy: { label: 'Inaccuracy', phrase: 'an inaccuracy',     symbol: '?!', color: '#f7c631' },
  mistake:    { label: 'Mistake',    phrase: 'a mistake',         symbol: '?',  color: '#ffa459' },
  miss:       { label: 'Miss',       phrase: 'a miss',            symbol: '✕',  color: '#ff7769' },
  blunder:    { label: 'Blunder',    phrase: 'a blunder',         symbol: '??', color: '#fa412d' },
};

// Loss thresholds, in winning-chance points (0-100). A move losing at most this much is...
export const LIMITS = { best: 0.25, excellent: 2, good: 5, inaccuracy: 10, mistake: 20 };   // above `mistake`: a blunder
const BRILLIANT = { maxLoss: 2, minSacrifice: 150, minScore: -100, maxAlreadyWinning: 600 };
const MISS = { opponentLoss: 10, minLoss: 10, minEdge: 150, minScoreAfter: -150 };

// Centipawns (from one player's point of view) -> that player's winning chance, 0..100.
// The curve is the logistic one used by Lichess: +3 pawns is about 75%, +9 pawns about 98%.
export function winPercent(cp) {
  if (cp >= MATE_BOUND) return 100;
  if (cp <= -MATE_BOUND) return 0;
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
}

// How many winning-chance points did the move give away compared with the best move? Never negative.
export function lossBetween(bestScore, playedScore) {
  return Math.max(0, winPercent(bestScore) - winPercent(playedScore));
}

// analysis: {bestScore, playedScore, isBest, sacrifice, legalCount}  (null for a book move)
// bookMove: the move led to a position from a known opening line
// opponentLoss: how much the OPPONENT's previous move gave away (0 if unknown)
export function classify({ analysis, bookMove = false, opponentLoss = 0 }) {
  if (bookMove) return { grade: 'book', loss: 0, forced: false };
  if (!analysis) return null;

  if (analysis.legalCount === 1) return { grade: 'best', loss: 0, forced: true };   // nothing else was possible

  const loss = analysis.isBest ? 0 : lossBetween(analysis.bestScore, analysis.playedScore);
  const best = analysis.bestScore, played = analysis.playedScore;
  const mateAvailable = best >= MATE_BOUND;

  // A good move that gives up real material and keeps the position healthy is Brilliant,
  // unless the player was already completely winning (then it is just a strong move).
  if (loss <= BRILLIANT.maxLoss && analysis.sacrifice >= BRILLIANT.minSacrifice && played >= BRILLIANT.minScore &&
      (best <= BRILLIANT.maxAlreadyWinning || mateAvailable)) {
    return { grade: 'brilliant', loss, forced: false };
  }

  // The opponent just gave something away, the player had a clear edge to grab, and didn't take it.
  if (opponentLoss >= MISS.opponentLoss && loss >= MISS.minLoss && played > MISS.minScoreAfter &&
      (best >= MISS.minEdge || mateAvailable)) {
    return { grade: 'miss', loss, forced: false };
  }

  let grade;
  if (analysis.isBest || loss < LIMITS.best) grade = 'best';
  else if (loss <= LIMITS.excellent) grade = 'excellent';
  else if (loss <= LIMITS.good) grade = 'good';
  else if (loss <= LIMITS.inaccuracy) grade = 'inaccuracy';
  else if (loss <= LIMITS.mistake) grade = 'mistake';
  else grade = 'blunder';
  return { grade, loss, forced: false };
}

// Average accuracy (0-100) for a list of per-move losses. This is the formula Lichess publishes.
export function accuracy(losses) {
  if (!losses.length) return null;
  const each = losses.map((l) => Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * l) - 3.1669)));
  return each.reduce((a, b) => a + b, 0) / each.length;
}

// Counts how many moves got each grade. Every grade is present, with 0 if none.
export function tally(grades) {
  const counts = Object.fromEntries(Object.keys(GRADES).map((g) => [g, 0]));
  for (const g of grades) if (g in counts) counts[g]++;
  return counts;
}

// A short title and a one-line explanation to show under the grade.
export function describe({ grade, bestSan, forced = false }) {
  const better = bestSan ? ` ${bestSan} was` : ' There was a move that was';
  const text = {
    brilliant: 'A sound sacrifice: you gave up material for a stronger position.',
    best: forced ? 'The only legal move.' : 'The best move in the position.',
    excellent: bestSan ? `Almost as strong as the best move, ${bestSan}.` : 'Almost as strong as the best move.',
    good: `A solid move.${better} slightly stronger.`,
    book: 'A well-known opening move.',
    inaccuracy: `Not quite precise.${better} more accurate.`,
    mistake: `This gives up part of your advantage.${better} better.`,
    miss: `Your opponent slipped, but this does not take advantage of it.${better} stronger.`,
    blunder: `This loses a lot.${better} much stronger.`,
  }[grade];
  return { title: GRADES[grade].label, detail: text };
}

// The evaluation after every move, always from White's side of the board (for the graph).
// Entry 0 is the starting position. Moves with no analysis (book moves, or moves still being reviewed)
// keep the previous value, so the line stays continuous.
export function evalSeries(entries) {
  const series = [{ cp: 0, pct: 50 }];
  let cp = 0;
  for (const e of entries) {
    if (e.analysis) cp = e.side === 'w' ? e.analysis.playedScore : -e.analysis.playedScore;
    series.push({ cp, pct: winPercent(cp) });
  }
  return series;
}
