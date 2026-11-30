// Which sound a move should make. Pure (no audio here), so it can be tested.
//   pieces: the position BEFORE the move ({"e2": "P", ...}); uci: the move; mover: 'human' | 'engine'
//   result / inCheck: the state AFTER the move (result 0 = going on, 1 = checkmate, anything else = a draw)
export function cueFor({ pieces, uci, mover, result, inCheck }) {
  const from = uci.slice(0, 2), to = uci.slice(2, 4), piece = (pieces[from] || '').toLowerCase();
  const capture = !!pieces[to] || (piece === 'p' && from[0] !== to[0]);      // a pawn changing file onto an empty square is en passant
  if (result === 1) return mover === 'human' ? 'win' : 'lose';
  if (result !== 0) return 'draw';
  if (inCheck) return 'check';
  if (uci.length > 4) return 'promote';
  if (piece === 'k' && Math.abs(from.charCodeAt(0) - to.charCodeAt(0)) === 2) return 'castle';
  return capture ? 'capture' : 'move';
}
