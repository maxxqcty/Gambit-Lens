// Unit tests for grading.js and san.js. Run with:  node web/grading.test.mjs   (no dependencies)
import { GRADES, winPercent, lossBetween, classify, accuracy, tally, describe, evalSeries } from './grading.js';
import { buildPgn, resultTag } from './pgn.js';
import { toSan } from './san.js';

let failed = 0, passed = 0;
const ok = (cond, msg) => { if (cond) passed++; else { failed++; console.log('FAIL ' + msg); } };
const near = (a, b, tol) => Math.abs(a - b) <= tol;
const MATE = 30000;

// ---------------------------------------------------------------- win probability
ok(near(winPercent(0), 50, 1e-9), 'an equal position is a 50% chance');
ok(near(winPercent(300), 75.1, 0.5), '+3 pawns is about a 75% chance');
ok(near(winPercent(-300), 24.9, 0.5), '-3 pawns is about a 25% chance');
ok(winPercent(MATE - 3) === 100 && winPercent(-MATE + 3) === 0, 'mate scores are 100% / 0%');
ok(winPercent(100) > winPercent(50) && winPercent(50) > winPercent(0), 'it rises with the score');
ok(lossBetween(100, 100) === 0 && lossBetween(100, 300) === 0, 'a move can never lose a negative amount');
ok(near(lossBetween(300, 0), 25.1, 0.5), 'dropping from +3 to equal costs about 25 points of winning chances');

// ---------------------------------------------------------------- the grade ladder
const a = (over) => ({ bestScore: 0, playedScore: 0, isBest: false, sacrifice: 0, legalCount: 30, ...over });
// A played score that loses exactly `loss` win-percentage points compared with `best`.
const inverse = (wp) => Math.log(wp / (100 - wp)) / 0.00368208;
const playedFor = (best, loss) => Math.round(inverse(winPercent(best) - loss));
const grade = (over, ctx = {}) => classify({ analysis: a(over), ...ctx }).grade;

ok(grade({ isBest: true }) === 'best', 'the engine\'s own choice is Best');
ok(grade({ bestScore: 20, playedScore: 20 }) === 'best', 'an equally good move is Best');
ok(grade({ bestScore: 0, playedScore: playedFor(0, 1) }) === 'excellent', 'a loss of about 1 point is Excellent');
ok(grade({ bestScore: 0, playedScore: playedFor(0, 1.9) }) === 'excellent', '... up to 2 points');
ok(grade({ bestScore: 0, playedScore: playedFor(0, 3) }) === 'good', 'about 3 points is Good');
ok(grade({ bestScore: 0, playedScore: playedFor(0, 4.9) }) === 'good', '... up to 5');
ok(grade({ bestScore: 0, playedScore: playedFor(0, 7) }) === 'inaccuracy', 'about 7 points is an Inaccuracy');
ok(grade({ bestScore: 0, playedScore: playedFor(0, 9.9) }) === 'inaccuracy', '... up to 10');
ok(grade({ bestScore: 0, playedScore: playedFor(0, 15) }) === 'mistake', 'about 15 points is a Mistake');
ok(grade({ bestScore: 0, playedScore: playedFor(0, 19.9) }) === 'mistake', '... up to 20');
ok(grade({ bestScore: 0, playedScore: playedFor(0, 25) }) === 'blunder', 'more than 20 points is a Blunder');
ok(grade({ bestScore: 300, playedScore: -600 }) === 'blunder', 'going from +3 to -6 is a Blunder');
ok(grade({ bestScore: MATE - 1, playedScore: 0 }) === 'blunder', 'throwing away a mate in one is a Blunder');
ok(grade({ bestScore: -50, playedScore: -50 }) === 'best', 'the best move in a worse position is still Best');

// ---------------------------------------------------------------- book moves
ok(grade({ bestScore: 0, playedScore: -400 }, { bookMove: true }) === 'book', 'a move that stays in the opening book is a Book move, whatever its score');
ok(classify({ analysis: null, bookMove: true }).grade === 'book', 'a book move needs no analysis at all');

// ---------------------------------------------------------------- forced moves
const forced = classify({ analysis: a({ legalCount: 1, bestScore: -900, playedScore: -900 }) });
ok(forced.grade === 'best' && forced.forced === true, 'the only legal move is Best (and marked forced)');

// ---------------------------------------------------------------- brilliant
ok(grade({ isBest: true, sacrifice: 320, bestScore: 80, playedScore: 80 }) === 'brilliant', 'a sound sacrifice of a piece is Brilliant');
ok(grade({ bestScore: 80, playedScore: playedFor(80, 1.5), sacrifice: 500 }) === 'brilliant', 'a near-best sacrifice (Excellent-sized loss) is Brilliant too');
ok(grade({ isBest: true, sacrifice: 100, bestScore: 80, playedScore: 80 }) === 'best', 'giving up only a pawn is not a Brilliant');
ok(grade({ isBest: true, sacrifice: 320, bestScore: 900, playedScore: 900 }) === 'best', 'sacrificing when already completely winning is just Best');
ok(grade({ isBest: true, sacrifice: 320, bestScore: -300, playedScore: -300 }) === 'best', 'a sacrifice in a position that is still losing is not Brilliant');
ok(grade({ isBest: true, sacrifice: 900, bestScore: MATE - 5, playedScore: MATE - 5 }) === 'brilliant', 'a queen sacrifice that forces mate is Brilliant');
ok(grade({ bestScore: 100, playedScore: playedFor(100, 25), sacrifice: 320 }) === 'blunder', 'a sacrifice that is a real mistake is still a Blunder, never Brilliant');
ok(grade({ isBest: true, sacrifice: 320, legalCount: 1 }) === 'best', 'a forced move cannot be Brilliant');
ok(grade({ isBest: true, sacrifice: 320, bestScore: 80, playedScore: 80 }, { bookMove: true }) === 'book', 'book beats brilliant');

// ---------------------------------------------------------------- miss
const slipped = { opponentLoss: 18 };                        // the opponent's last move gave away 18 points
ok(grade({ bestScore: 300, playedScore: 60 }, slipped) === 'miss', 'failing to punish an opponent\'s slip when you had a clear edge is a Miss');
ok(grade({ bestScore: 300, playedScore: 290 }, slipped) === 'excellent' || grade({ bestScore: 300, playedScore: 290 }, slipped) === 'best' || grade({ bestScore: 300, playedScore: 290 }, slipped) === 'good', 'a good reply to a slip is not a Miss');
ok(grade({ bestScore: 300, playedScore: 60 }, { opponentLoss: 2 }) !== 'miss', 'no Miss if the opponent did not slip');
ok(grade({ bestScore: 20, playedScore: -100 }, slipped) !== 'miss', 'no Miss if there was no big edge to grab');
ok(grade({ bestScore: 300, playedScore: -900 }, slipped) === 'blunder', 'but throwing everything away after a slip is a Blunder');
ok(grade({ bestScore: MATE - 3, playedScore: 150 }, slipped) === 'miss', 'missing a mate after an opponent slip is a Miss');

// ---------------------------------------------------------------- accuracy and summary
ok(accuracy([]) === null, 'no moves, no accuracy');
ok(near(accuracy([0, 0, 0]), 100, 0.01), 'perfect moves give 100% accuracy');
ok(near(accuracy([10]), 63.6, 0.6), 'a 10 point loss is worth about 64% accuracy');
ok(accuracy([0, 30]) < accuracy([0, 10]) && accuracy([0, 10]) < accuracy([0, 0]), 'bigger losses lower the average');
ok(accuracy([80]) >= 0, 'accuracy never goes negative');
const t = tally(['best', 'best', 'blunder', 'book', 'brilliant', 'good']);
ok(t.best === 2 && t.blunder === 1 && t.book === 1 && t.brilliant === 1 && t.good === 1 && t.mistake === 0, 'the summary counts every grade');
ok(Object.keys(t).length === Object.keys(GRADES).length, 'and has an entry for each of the nine grades');

// ---------------------------------------------------------------- the grades themselves
const names = ['brilliant', 'best', 'excellent', 'good', 'book', 'inaccuracy', 'mistake', 'miss', 'blunder'];
ok(names.every((n) => GRADES[n] && GRADES[n].phrase && GRADES[n].label && GRADES[n].symbol && /^#[0-9a-f]{6}$/i.test(GRADES[n].color)), 'all nine grades have a label, a symbol and a colour');
ok(Object.keys(GRADES).length === 9, 'exactly the nine requested grades exist');
ok(GRADES.brilliant.label === 'Brilliant' && GRADES.miss.label === 'Miss' && GRADES.book.label === 'Book', 'labels read naturally');

// ---------------------------------------------------------------- explanations
const d1 = describe({ grade: 'mistake', loss: 15, bestSan: 'Nf3', playedSan: 'a3', before: 0.3, after: -0.8 });
ok(/Nf3/.test(d1.detail) && d1.title === 'Mistake', 'a mistake names the better move');
ok(/Nf3/.test(describe({ grade: 'blunder', bestSan: 'Nf3' }).detail), 'a blunder names the better move');
ok(!/undefined|NaN/.test(JSON.stringify(describe({ grade: 'best' }))), 'a best move needs no extra information');
ok(!/undefined|NaN/.test(JSON.stringify(describe({ grade: 'book' }))), 'a book move reads cleanly');
ok(names.every((n) => describe({ grade: n, bestSan: 'Qd4' }).detail.length > 5), 'every grade has an explanation');

// ---------------------------------------------------------------- SAN (the move names used in explanations)
const start = { a1: 'R', b1: 'N', c1: 'B', d1: 'Q', e1: 'K', f1: 'B', g1: 'N', h1: 'R', a2: 'P', b2: 'P', c2: 'P', d2: 'P', e2: 'P', f2: 'P', g2: 'P', h2: 'P',
  a8: 'r', b8: 'n', c8: 'b', d8: 'q', e8: 'k', f8: 'b', g8: 'n', h8: 'r', a7: 'p', b7: 'p', c7: 'p', d7: 'p', e7: 'p', f7: 'p', g7: 'p', h7: 'p' };
ok(toSan({ pieces: start, uci: 'e2e4', legal: ['e2e4', 'g1f3'] }) === 'e4', 'a pawn push is just the square');
ok(toSan({ pieces: start, uci: 'g1f3', legal: ['g1f3', 'g1h3'] }) === 'Nf3', 'a knight move gets its letter');
const cap = { e4: 'P', d5: 'p', e1: 'K', e8: 'k' };
ok(toSan({ pieces: cap, uci: 'e4d5', legal: ['e4d5', 'e4e5'] }) === 'exd5', 'a pawn capture shows the file it came from');
ok(toSan({ pieces: { d4: 'N', e5: 'p', e1: 'K', e8: 'k' }, uci: 'd4e5', legal: ['d4e5'] }) === 'Nxe5', 'a capture has an x');
ok(toSan({ pieces: { b1: 'N', f3: 'N', e1: 'K', e8: 'k' }, uci: 'b1d2', legal: ['b1d2', 'f3d2'] }) === 'Nbd2', 'two knights that can go to d2: name the file');
ok(toSan({ pieces: { b1: 'N', b5: 'N', e1: 'K', e8: 'k' }, uci: 'b1d2', legal: ['b1d2', 'b5d6'] }) === 'Nd2', 'no ambiguity if the other knight cannot reach it');
ok(toSan({ pieces: { b1: 'N', b5: 'N', e1: 'K', e8: 'k' }, uci: 'b1d4', legal: ['b1d4', 'b5d4'] }) === 'N1d4', 'knights on the same file: name the rank');
ok(toSan({ pieces: { a1: 'R', h1: 'R', e1: 'K', e8: 'k' }, uci: 'a1d1', legal: ['a1d1', 'h1d1'] }) === 'Rad1', 'rooks too');
ok(toSan({ pieces: { e1: 'K', h1: 'R', e8: 'k' }, uci: 'e1g1', legal: ['e1g1'] }) === 'O-O', 'kingside castling');
ok(toSan({ pieces: { e1: 'K', a1: 'R', e8: 'k' }, uci: 'e1c1', legal: ['e1c1'] }) === 'O-O-O', 'queenside castling');
ok(toSan({ pieces: { e8: 'k', h8: 'r', e1: 'K' }, uci: 'e8g8', legal: ['e8g8'] }) === 'O-O', 'Black castles the same way');
ok(toSan({ pieces: { a7: 'P', e1: 'K', e8: 'k' }, uci: 'a7a8q', legal: ['a7a8q', 'a7a8n'] }) === 'a8=Q', 'promotion');
ok(toSan({ pieces: { a7: 'P', b8: 'r', e1: 'K', e8: 'k' }, uci: 'a7b8n', legal: ['a7b8n'] }) === 'axb8=N', 'capturing promotion');
ok(toSan({ pieces: { e5: 'P', d5: 'p', e1: 'K', e8: 'k' }, uci: 'e5d6', legal: ['e5d6'] }) === 'exd6', 'en passant is written as a pawn capture');
ok(toSan({ pieces: { e1: 'K', a1: 'R', e8: 'k' }, uci: 'a1a8', legal: ['a1a8'], check: true }) === 'Ra8+', 'check gets a +');
ok(toSan({ pieces: { e1: 'K', a1: 'R', e8: 'k' }, uci: 'a1a8', legal: ['a1a8'], check: true, mate: true }) === 'Ra8#', 'mate gets a #');
ok(toSan({ pieces: { e1: 'K', e8: 'k' }, uci: 'e1e2', legal: ['e1e2'] }) === 'Ke2', 'king moves');
ok(toSan({ pieces: { e4: 'P', e1: 'K', e8: 'k' }, uci: 'e4e5', legal: ['e4e5'] }) === 'e5', 'quiet pawn push has no file prefix');

// ---------------------------------------------------------------- evaluation series (for the graph)
{
  const w = (san, cp) => ({ side: 'w', san, analysis: cp === null ? null : { playedScore: cp }, status: cp === null ? 'done' : 'done' });
  const b = (san, cp) => ({ side: 'b', san, analysis: cp === null ? null : { playedScore: cp }, status: 'done' });
  const s = evalSeries([w('e4', null), b('e5', null), w('Nf3', 80), b('Nc6', 60), w('Bb5', null)]);
  ok(s.length === 6 && s[0].cp === 0 && near(s[0].pct, 50, 1e-9), 'the series has a starting point plus one per move, level at the start');
  ok(s[1].cp === 0 && s[2].cp === 0, 'book moves (no analysis) keep the evaluation from before');
  ok(s[3].cp === 80 && s[3].pct > 50, 'a score for White is shown from the White side');
  ok(s[4].cp === -60 && s[4].pct < 50, 'a score of +60 for BLACK is -60 from the White side');
  ok(s[5].cp === -60, 'and an unanalysed move carries the last value forward');
  ok(evalSeries([b('e5', MATE - 2)])[1].pct === 0, 'Black delivering mate is 0% for White');
  ok(evalSeries([]).length === 1, 'an empty game is just the starting point');
}

// ---------------------------------------------------------------- PGN export
{
  const e = (side, san) => ({ side, san });
  const date = new Date(2026, 10, 5);
  const pgn = buildPgn({ entries: [e('w', 'e4'), e('b', 'e5'), e('w', 'Nf3')], humanWhite: true, result: '*', date });
  ok(/^\[Event "[^"]+"\]/m.test(pgn) && /\[Date "2026\.11\.05"\]/.test(pgn), 'the PGN has an Event header and a Date in the standard format');
  ok(/\[White "You"\]/.test(pgn) && /\[Black "Chess Engine"\]/.test(pgn), 'the player names follow the colour you played');
  ok(/\[Result "\*"\]/.test(pgn), 'the result header is there');
  ok(/1\. e4 e5 2\. Nf3 \*\s*$/.test(pgn), 'the moves are numbered, ending with the result');
  const black = buildPgn({ entries: [e('w', 'd4')], humanWhite: false, result: '*', date });
  ok(/\[White "Chess Engine"\]/.test(black) && /\[Black "You"\]/.test(black), 'playing Black swaps the names');
  const long = buildPgn({ entries: Array.from({ length: 60 }, (_, i) => e(i % 2 ? 'b' : 'w', 'Nf3')), humanWhite: true, result: '1/2-1/2', date });
  ok(long.split('\n').every((l) => l.length <= 82), 'long games wrap, so no line is too long to paste');
  ok(buildPgn({ entries: [], humanWhite: true, result: '*', date }).trim().endsWith('*'), 'an empty game is still valid');
  ok(resultTag({ result: 1, sideToMove: 'b' }) === '1-0' && resultTag({ result: 1, sideToMove: 'w' }) === '0-1', 'checkmate: the side to move has lost');
  ok(resultTag({ result: 2, sideToMove: 'w' }) === '1/2-1/2' && resultTag({ result: 5, sideToMove: 'b' }) === '1/2-1/2', 'stalemate and other draws are 1/2-1/2');
  ok(resultTag({ result: 0, sideToMove: 'w' }) === '*', 'a game in progress is *');
}

console.log(`${failed ? 'FAILED' : 'ALL PASSED'}: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
