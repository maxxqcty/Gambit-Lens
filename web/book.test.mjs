// Replays every opening-book line through the compiled engine and checks it. Run with:  node web/book.test.mjs
// (needs web/engine.js, i.e. `make wasm` first)
import { createRequire } from 'node:module';
import { BOOK_LINES } from './book.js';
import { positionKey } from './review.js';

const require = createRequire(import.meta.url);
const createEngine = require('./engine.js');

let failed = 0, passed = 0;
const ok = (cond, msg) => { if (cond) passed++; else { failed++; console.log('FAIL ' + msg); } };

const M = await createEngine();
const replay = M.cwrap('engine_replay_lines', 'string', ['string']);
const analyze = M.cwrap('engine_analyze', 'string', ['string', 'string', 'number', 'number']);

const out = replay(BOOK_LINES.join('\n')).split('\n').filter(Boolean);
const errors = out.filter((l) => l.startsWith('!ERR'));
ok(errors.length === 0, 'every move of every book line is legal' + (errors.length ? ': ' + errors.slice(0, 5).join(' | ') : ''));
ok(BOOK_LINES.length > 100, `the book has ${BOOK_LINES.length} lines`);

const keys = new Set(out.filter((l) => !l.startsWith('!')).map(positionKey));
ok(keys.size > 600, `and ${keys.size} different positions`);

// Transpositions: the same position reached by a different move order is still in the book.
const fenAfter = (moves) => {
  const lines = replay(moves);
  return lines.split('\n').filter(Boolean).pop();
};
const a = fenAfter('d2d4 g8f6 c2c4 e7e6'), b = fenAfter('c2c4 e7e6 d2d4 g8f6');
ok(positionKey(a) === positionKey(b), 'a transposition gives the same position key');
ok(positionKey(a) !== positionKey(fenAfter('e2e4')), 'different positions give different keys');
ok(keys.has(positionKey(fenAfter('e2e4 e7e5 g1f3 b8c6'))), '1.e4 e5 2.Nf3 Nc6 is in the book');
ok(keys.has(positionKey(fenAfter('g1f3 e7e5 e2e4 b8c6'))), '... and so is the same position reached as 1.Nf3 e5 2.e4 Nc6 (a transposition)');
ok(!keys.has(positionKey(fenAfter('a2a3 h7h6 h2h3 a7a6'))), 'a nonsense opening is not in the book');
ok(!keys.has(positionKey(fenAfter('e2e4 e7e5 d1h5 b8c6 f1c4 g8f6'))), '... and neither is a well-known beginner trap line');

// The engine's analysis comes back well formed.
const r = JSON.parse(analyze('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', 'e2e4', 200, 6));
ok(r.ok && r.legalCount === 20 && typeof r.bestScore === 'number' && typeof r.playedScore === 'number' && r.fenAfter.startsWith('rnbqkbnr/pppppppp/8/8/4P3'), 'engine_analyze returns a complete answer');
ok(JSON.parse(analyze('garbage', 'e2e4', 100, 4)).ok === false, 'and rejects a bad position without crashing');

// ---- real positions, graded by the real engine and the real grading rules ----
import { classify } from './grading.js';
const gradeOf = (fen, uci, opts = {}) => {
  const a = JSON.parse(analyze(fen, uci, 1500, 12));
  return { ...classify({ analysis: a, ...opts }), a };
};
// The Legal mate: 5.Nxe5!! sacrifices the queen (…Bxd1 6.Bxf7+ Ke7 7.Nd5#). The famous brilliancy.
const LEGAL = 'rn1qkbnr/ppp2p1p/3p2p1/4p3/2B1P1b1/2N2N2/PPPP1PPP/R1BQK2R w KQkq - 0 5';
const legal = gradeOf(LEGAL, 'f3e5');
ok(legal.grade === 'brilliant', 'Nxe5!! in the Legal mate is graded Brilliant (got ' + legal.grade + ', sacrifice ' + legal.a.sacrifice + ', best ' + legal.a.bestScore + ')');
// The same position with a harmless developing move throws away the mate.
const dull = gradeOf(LEGAL, 'e1g1');
ok(['inaccuracy', 'mistake', 'blunder', 'miss'].includes(dull.grade), 'castling instead throws the mate away (White is still winning, so it is only a small drop: ' + dull.grade + ')');
// Taking a free queen is simply Best; hanging your own queen is a Blunder.
ok(gradeOf('4k3/8/8/3q4/8/8/8/3QK3 w - - 0 1', 'd1d5').grade === 'best', 'capturing a free queen is Best');
ok(gradeOf('4k3/8/8/3q4/8/8/8/3QK3 w - - 0 1', 'e1e2').grade === 'blunder', 'ignoring it is a Blunder');
// A pointless "sacrifice" that just loses a queen is a blunder, never Brilliant.
ok(gradeOf('4k3/8/3p4/4p3/8/8/8/Q3K3 w - - 0 1', 'a1e5').grade === 'blunder', 'Qxe5?? dxe5 giving up the queen for a pawn is a Blunder, not a Brilliant');
// A quiet developing move early on is fine.
ok(['best', 'excellent', 'good'].includes(gradeOf('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1', 'e7e5').grade), 'a normal reply is Best, Excellent or Good');

console.log(`${failed ? 'FAILED' : 'ALL PASSED'}: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
