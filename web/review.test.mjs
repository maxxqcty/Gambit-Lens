// Tests for review.js (the move-review controller) using a fake engine. Run with:  node web/review.test.mjs
import { Review, positionKey } from './review.js';

let failed = 0, passed = 0;
const ok = (cond, msg) => { if (cond) passed++; else { failed++; console.log('FAIL ' + msg); } };
const tick = () => new Promise((r) => setTimeout(r, 5));

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const AFTER_E4 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1';
const PIECES = { g1: 'N', e2: 'P', e1: 'K', e8: 'k' };

// ---------------------------------------------------------------- positionKey
ok(positionKey(AFTER_E4) === positionKey('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 5 9'), 'the en passant square and the move counters do not matter');
ok(positionKey(AFTER_E4) !== positionKey('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 1'), 'but the side to move does');
ok(positionKey(AFTER_E4) !== positionKey('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b Qkq - 0 1'), 'and so do the castling rights');

// A fake engine: each call is recorded and answered from a script.
function makeReview({ script = [], bookFens = [AFTER_E4], hold = null } = {}) {
  const calls = [], changes = [];
  const analyze = async (fen, uci, ms, depth) => {
    calls.push({ fen, uci, ms, depth });
    if (hold) await hold;
    const next = script.shift();
    if (next instanceof Error) throw next;
    return next || { ok: false };
  };
  const replay = async () => bookFens.join('\n') + '\n';
  const review = new Review({ analyze, replay, bookLines: ['e2e4'], onChange: (e) => changes.push(e), ms: 321, depth: 9 });
  return { review, calls, changes };
}
const move = (over) => ({ side: 'w', fenBefore: START, uci: 'g1f3', fenAfter: 'x b KQkq - 1 1', pieces: PIECES, legal: ['g1f3', 'g1h3', 'e2e4'], mover: 'human', ...over });
const result = (over) => ({ ok: true, best: 'g1f3', bestScore: 20, playedScore: 20, isBest: true, depth: 8, legalCount: 20, sacrifice: 0, fenAfter: 'x', ...over });

// ---------------------------------------------------------------- a book move is graded without the engine
{
  const { review, calls, changes } = makeReview();
  await review.init();
  const e = review.addMove(move({ uci: 'e2e4', fenAfter: AFTER_E4 }));
  await review.settled();
  ok(e.grade === 'book' && e.status === 'done', 'a move into a known position is a Book move');
  ok(calls.length === 0, 'and the engine is not even asked');
  ok(changes.length === 1 && changes[0] === e, 'the page is told when it is done');
}

// ---------------------------------------------------------------- a normal move is analysed with the configured effort
{
  const { review, calls } = makeReview({ script: [result()] });
  await review.init();
  const e = review.addMove(move());
  ok(e.status === 'pending' && e.grade === null, 'a move is pending until the analysis arrives');
  await review.settled();
  ok(calls.length === 1 && calls[0].fen === START && calls[0].uci === 'g1f3' && calls[0].ms === 321 && calls[0].depth === 9, 'the engine is asked about the position BEFORE the move, with the configured effort');
  ok(e.grade === 'best' && e.loss === 0 && e.status === 'done', 'the best move is graded Best');
  ok(e.bestSan === 'Nf3', 'the engine\'s best move is turned into readable notation');
}

// ---------------------------------------------------------------- a worse move names the better one
{
  const { review } = makeReview({ script: [result({ best: 'e2e4', isBest: false, bestScore: 40, playedScore: -300 })] });
  await review.init();
  const e = review.addMove(move());
  await review.settled();
  ok(e.grade === 'blunder' && e.bestSan === 'e4' && e.loss > 20, 'a move that drops the evaluation is a Blunder and the better move is named (e4)');
  ok(e.evalBefore === 0.4 && e.evalAfter === -3, 'the evaluation before and after are kept, in pawns');
}

// ---------------------------------------------------------------- the opponent's slip makes a missed chance a Miss
{
  const { review } = makeReview({ script: [
    result({ isBest: false, best: 'g1f3', bestScore: 0, playedScore: -300 }),                  // the engine (Black) blunders...
    result({ isBest: false, best: 'e2e4', bestScore: 300, playedScore: 60 }),                  // ...and the player does not punish it
  ] });
  await review.init();
  const opp = review.addMove(move({ side: 'b', mover: 'engine', uci: 'g8f6' }));
  const mine = review.addMove(move({ side: 'w', mover: 'human' }));
  await review.settled();
  ok(opp.grade === 'blunder' && mine.grade === 'miss', 'after the opponent\'s blunder, failing to take the chance is a Miss');
}
{
  const { review } = makeReview({ script: [result({ bestScore: 0, playedScore: 0 }), result({ isBest: false, best: 'e2e4', bestScore: 300, playedScore: 60 })] });
  await review.init();
  review.addMove(move({ side: 'b', mover: 'engine', uci: 'g8f6' }));
  const mine = review.addMove(move({ side: 'w' }));
  await review.settled();
  ok(mine.grade !== 'miss', 'but not if the opponent played well');
}

// ---------------------------------------------------------------- moves are processed in order
{
  const order = [];
  const analyze = async (fen, uci) => { order.push(uci); await tick(); return result({ best: uci }); };
  const review = new Review({ analyze, replay: async () => '', bookLines: [], onChange: () => {}, ms: 1, depth: 1 });
  await review.init();
  ['a', 'b', 'c'].forEach((u, i) => review.addMove(move({ uci: u + '1' + 'a' + '2', ply: i })));
  await review.settled();
  ok(order.join() === 'a1a2,b1a2,c1a2', 'moves are analysed one after another, in the order they were played');
  ok(review.pending === 0, 'and nothing is left pending');
}

// ---------------------------------------------------------------- failures do not stop the chain
{
  const { review } = makeReview({ script: [new Error('boom'), result()] });
  await review.init();
  const bad = review.addMove(move());
  const good = review.addMove(move({ side: 'b', uci: 'g8f6' }));
  await review.settled();
  ok(bad.grade === null && bad.status === 'failed', 'if the engine fails, that move simply has no grade');
  ok(good.grade === 'best', 'and the next move is still graded');
}
{
  const { review } = makeReview({ script: [{ ok: false }] });
  await review.init();
  const e = review.addMove(move());
  await review.settled();
  ok(e.grade === null && e.status === 'failed', 'an answer saying "not ok" is treated the same way');
}

// ---------------------------------------------------------------- starting a new game throws away old work
{
  let release; const hold = new Promise((r) => { release = r; });
  const { review, changes } = makeReview({ script: [result()], hold });
  await review.init();
  review.addMove(move());
  review.reset();
  release();
  await review.settled();
  await tick();
  ok(review.entries.length === 0 && changes.length === 0, 'a result that arrives after "new game" is dropped, not shown');
  const e2 = review.addMove(move({ uci: 'e2e4', fenAfter: AFTER_E4 }));
  await review.settled();
  ok(e2.grade === 'book', 'and the next game works normally');
}

// ---------------------------------------------------------------- summary
{
  const { review } = makeReview({ script: [
    result(),                                                                                  // w: best
    result({ isBest: false, bestScore: 0, playedScore: -300, best: 'e2e4' }),                  // b: blunder
    result({ isBest: false, bestScore: 0, playedScore: -90, best: 'e2e4' }),                   // w: inaccuracy-ish
  ] });
  await review.init();
  review.addMove(move({ side: 'w', uci: 'e2e4', fenAfter: AFTER_E4 }));                        // book (no analysis used)
  review.addMove(move({ side: 'w' }));
  review.addMove(move({ side: 'b', uci: 'g8f6' }));
  review.addMove(move({ side: 'w' }));
  await review.settled();
  const w = review.summary('w'), b = review.summary('b');
  ok(w.counts.book === 1 && w.counts.best === 1 && w.moves === 3, 'the summary counts a side\'s moves by grade');
  ok(b.counts.blunder === 1 && b.moves === 1, 'for each side separately');
  ok(w.accuracy !== null && b.accuracy !== null && w.accuracy > b.accuracy, 'the side that played better has the higher accuracy');
  ok(review.summary('w').accuracy < 100 && review.summary('w').accuracy > 50, 'and accuracy is a sensible percentage');
  const none = makeReview().review;
  ok(none.summary('w').accuracy === null && none.summary('w').moves === 0, 'with no moves there is no accuracy');
}

// ---------------------------------------------------------------- taking moves back
{
  let release;
  const hold = new Promise((r) => { release = r; });
  const { review, changes } = makeReview({ script: [result(), result(), result()], hold });
  await review.init();
  const a = review.addMove(move({ uci: 'g1f3' }));
  const b = review.addMove(move({ side: 'b', uci: 'g8f6' }));
  const c = review.addMove(move({ uci: 'f3g5' }));
  review.truncate(1);
  ok(review.entries.length === 1 && review.entries[0] === a, 'truncate keeps only the first moves');
  release();
  await review.settled();
  ok(a.status === 'done', 'a move that is kept is still graded');
  ok(b.status === 'pending' && c.status === 'pending' && b.grade === null, 'a removed move is never graded');
  ok(!changes.includes(b) && !changes.includes(c), 'and the page is not told about it');
  ok(review.pending === 0, 'the pending count still returns to zero');
}

console.log(`${failed ? 'FAILED' : 'ALL PASSED'}: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
