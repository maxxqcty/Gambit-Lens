// Standard algebraic notation ("Nf3", "exd5", "O-O", "a8=Q+") from the data the page already has.
// Pure logic, tested in grading.test.mjs.

// pieces: {"e4": "P", ...} BEFORE the move.   uci: "e2e4" / "e7e8q".
// legal: every legal move in that position as UCI strings (used to tell two identical pieces apart).
// check / mate: whether the move gives check / checkmate (known from the position afterwards).
export function toSan({ pieces, uci, legal = [], check = false, mate = false }) {
  const from = uci.slice(0, 2), to = uci.slice(2, 4), promo = uci[4];
  const piece = pieces[from];
  if (!piece) return uci;
  const type = piece.toLowerCase();
  const suffix = mate ? '#' : check ? '+' : '';

  // Castling is a king moving two files.
  if (type === 'k' && Math.abs(from.charCodeAt(0) - to.charCodeAt(0)) === 2) {
    return (to > from ? 'O-O' : 'O-O-O') + suffix;
  }

  const capture = !!pieces[to] || (type === 'p' && from[0] !== to[0]);   // the second case is en passant
  if (type === 'p') {
    return (capture ? from[0] + 'x' : '') + to + (promo ? '=' + promo.toUpperCase() : '') + suffix;
  }

  // Other pieces: if another piece of the same kind can also reach the square, say which one.
  const rivals = legal
    .map((m) => m.slice(0, 2))
    .filter((f, i) => f !== from && pieces[f] === piece && legal[i].slice(2, 4) === to);
  let who = '';
  if (rivals.length) {
    const sameFile = rivals.some((f) => f[0] === from[0]);
    const sameRank = rivals.some((f) => f[1] === from[1]);
    if (!sameFile) who = from[0];
    else if (!sameRank) who = from[1];
    else who = from;
  }
  return type.toUpperCase() + who + (capture ? 'x' : '') + to + suffix;
}
