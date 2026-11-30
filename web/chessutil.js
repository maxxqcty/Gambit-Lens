// Small pure helpers for squares and FEN strings, shared by the page, the side panel and the tests.
export const FILES = 'abcdefgh';

// file 0..7, rank 0..7 -> "a1".."h8"
export const sqName = (file, rank) => FILES[file] + (rank + 1);

// "e4" -> 0..63 (a1 = 0, h1 = 7, a2 = 8, ...), the order the engine reports its heat map in
export const squareIndex = (sq) => FILES.indexOf(sq[0]) + 8 * (Number(sq[1]) - 1);

export const sideToMove = (fen) => fen.split(' ')[1];
export const isWhitePiece = (p) => p === p.toUpperCase();

// FEN placement -> {"e4": "P", ...}  (upper case = White)
export function parsePieces(fen) {
  const map = {};
  fen.split(' ')[0].split('/').forEach((row, i) => {
    let file = 0;
    for (const ch of row) {
      if (/\d/.test(ch)) file += Number(ch);
      else map[sqName(file++, 7 - i)] = ch;
    }
  });
  return map;
}

// Where a square sits on screen (column, row from the top), with your side at the bottom.
export function screenCell(sq, humanWhite) {
  const file = FILES.indexOf(sq[0]), rank = Number(sq[1]) - 1;
  return { c: humanWhite ? file : 7 - file, r: humanWhite ? 7 - rank : rank };
}
