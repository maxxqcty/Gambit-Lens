// Tests for the small pure modules: chessutil.js, cue.js, heat.js. Run with:  node web/modules.test.mjs
import { parsePieces, sqName, squareIndex, sideToMove, isWhitePiece, screenCell } from './chessutil.js';
import { cueFor } from './cue.js';
import { heatCss, heatFrom } from './heat.js';
import { piecesOf } from './sidepanel.js';

let failed = 0, passed = 0;
const ok = (cond, msg) => { if (cond) passed++; else { failed++; console.log('FAIL ' + msg); } };

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

// ---------------------------------------------------------------- chessutil
ok(sqName(0, 0) === 'a1' && sqName(7, 7) === 'h8' && sqName(4, 3) === 'e4', 'sqName');
ok(squareIndex('a1') === 0 && squareIndex('h1') === 7 && squareIndex('a2') === 8 && squareIndex('h8') === 63, 'squareIndex is a1=0 ... h8=63');
ok(sideToMove(START) === 'w' && sideToMove('8/8/8/8/8/8/8/8 b - - 0 1') === 'b', 'sideToMove');
ok(isWhitePiece('K') && !isWhitePiece('k'), 'isWhitePiece');
{
  const p = parsePieces(START);
  ok(Object.keys(p).length === 32, 'the start position has 32 pieces');
  ok(p.e1 === 'K' && p.e8 === 'k' && p.d1 === 'Q' && p.a8 === 'r' && p.h2 === 'P' && p.b7 === 'p', 'pieces are on the right squares');
  ok(p.e4 === undefined, 'empty squares are absent');
  const q = parsePieces('4k3/8/8/8/3Pp3/8/8/4K3 b - d3 0 1');
  ok(q.d4 === 'P' && q.e4 === 'p' && Object.keys(q).length === 4, 'digits skip empty squares');
  ok(JSON.stringify(piecesOf(START)) === JSON.stringify(p), 'the side panel uses the same parser');
}
ok(screenCell('a1', true).c === 0 && screenCell('a1', true).r === 7, 'a1 is bottom-left for White');
ok(screenCell('a1', false).c === 7 && screenCell('a1', false).r === 0, 'a1 is top-right for Black');
ok(screenCell('e4', true).r === 4 && screenCell('e4', false).r === 3, 'rows flip with the orientation');

// ---------------------------------------------------------------- cue (which sound a move makes)
{
  const pieces = parsePieces(START);
  const base = { pieces, mover: 'human', result: 0, inCheck: false };
  ok(cueFor({ ...base, uci: 'e2e4' }) === 'move', 'a plain move');
  ok(cueFor({ ...base, pieces: { ...pieces, e4: 'p' }, uci: 'd2e4' }) === 'capture', 'a capture');
  ok(cueFor({ pieces: { e5: 'P', d5: 'p', e1: 'K' }, uci: 'e5d6', mover: 'human', result: 0, inCheck: false }) === 'capture', 'en passant counts as a capture');
  ok(cueFor({ pieces: { e1: 'K', h1: 'R' }, uci: 'e1g1', mover: 'human', result: 0, inCheck: false }) === 'castle', 'castling');
  ok(cueFor({ pieces: { e1: 'K' }, uci: 'e1e2', mover: 'human', result: 0, inCheck: false }) === 'move', 'a one-square king move is not castling');
  ok(cueFor({ pieces: { a7: 'P' }, uci: 'a7a8q', mover: 'human', result: 0, inCheck: false }) === 'promote', 'promotion');
  ok(cueFor({ ...base, uci: 'e2e4', inCheck: true }) === 'check', 'check beats a plain move');
  ok(cueFor({ ...base, uci: 'e2e4', inCheck: true, result: 1 }) === 'win', 'mate by you is a win');
  ok(cueFor({ ...base, uci: 'e2e4', mover: 'engine', inCheck: true, result: 1 }) === 'lose', 'mate by the engine is a loss');
  ok(cueFor({ ...base, uci: 'e2e4', result: 2 }) === 'draw' && cueFor({ ...base, uci: 'e2e4', result: 5 }) === 'draw', 'any other result is a draw');
}

// ---------------------------------------------------------------- heat
ok(heatCss(0.05) === 'transparent' && heatCss(0.05, true) === 'transparent', 'faint squares are not coloured');
ok(heatCss(1).startsWith('hsla(0,') && heatCss(1, true).startsWith('hsla(225,'), 'full heat is red for the engine and blue for the hint');
{
  ok(heatFrom({ squares: new Array(64).fill(0), moves: [] }, START) === null, 'no search effort means no heat map');
  const squares = new Array(64).fill(0);
  squares[squareIndex('e2')] = 100; squares[squareIndex('e4')] = 400; squares[squareIndex('d4')] = 25;
  const h = heatFrom({ squares, moves: [{ uci: 'e2e4', n: 700 }, { uci: 'd2d4', n: 250 }, { uci: 'a2a3', n: 10 }, { uci: 'h2h3', n: 40 }] }, START);
  ok(h.levels[squareIndex('e4')] === 1, 'the busiest square is level 1');
  ok(Math.abs(h.levels[squareIndex('e2')] - 0.5) < 1e-9, 'levels use the square root of the share (100/400 -> 0.5)');
  ok(h.moves[0].san === 'e4' && h.moves[0].from === 'e2' && h.moves[0].to === 'e4' && h.moves[0].share === 1, 'the top move is named in chess notation');
  ok(h.moves[1].san === 'd4' && h.moves[1].pct === 25, 'the share of all effort is a percentage (250 of 1000)');
  ok(h.moves.length === 2 && !h.moves.some((m) => m.san === 'a3' || m.san === 'h3'), 'moves with under 8% of the best effort (10 and 40 of 700) are dropped');
  ok(typeof h.key === 'string' && h.key.includes('e2e4700'), 'the key identifies this exact result');
}

console.log(`${failed ? 'FAILED' : 'ALL PASSED'}: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
