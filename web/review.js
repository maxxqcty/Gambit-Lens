// The move-review controller: queues every move played for analysis, grades it, and keeps the
// results (for the move list, the badge, and the end-of-game summary).
//
// It has no screen code. The page gives it two functions that talk to the engine's analysis worker
// (`analyze` and `replay`) and a callback to say when a move has been graded. That keeps it testable
// with a fake engine (see review.test.mjs).
import { BOOK_LINES } from './book.js';
import { accuracy, classify, tally } from './grading.js';
import { toSan } from './san.js';

// Two positions are "the same opening position" if the pieces, side to move and castling rights match;
// the en passant square and the move counters are ignored so that transpositions count.
export const positionKey = (fen) => fen.split(' ').slice(0, 3).join(' ');

export class Review {
  // analyze(fen, uci, ms, depth) -> Promise<{ok, best, bestScore, playedScore, isBest, sacrifice, legalCount, ...}>
  // replay(text) -> Promise<string>: the FEN after every move of every opening line, one per row
  constructor({ analyze, replay, bookLines = BOOK_LINES, onChange = () => {}, ms = 450, depth = 12 }) {
    this.analyze = analyze;
    this.replay = replay;
    this.bookLines = bookLines;
    this.onChange = onChange;
    this.ms = ms;
    this.depth = depth;
    this.bookKeys = new Set();
    this.entries = [];
    this.pending = 0;
    this.generation = 0;
    this.chain = Promise.resolve();
  }

  // Loads the opening book into memory (positions, not move lists, so transpositions are recognised).
  async init() {
    if (!this.bookLines.length) return;
    const text = await this.replay(this.bookLines.join('\n'));
    for (const row of String(text).split('\n')) if (row && !row.startsWith('!')) this.bookKeys.add(positionKey(row));
  }

  // A new game: forget everything. Analyses still running will notice and drop their result.
  reset() {
    this.generation++;
    this.entries = [];
    this.pending = 0;
    this.chain = Promise.resolve();
  }

  // Takes back moves: keeps the first n. Analyses still queued for the removed ones are skipped.
  truncate(n) {
    for (const e of this.entries.splice(n)) e.removed = true;
  }

  // Resolves when everything queued so far has been graded (or has failed).
  settled() { return this.chain; }

  // move: {side: 'w'|'b', mover: 'human'|'engine', fenBefore, uci, fenAfter, pieces (before), legal (before)}
  addMove(move) {
    const entry = { ...move, ply: this.entries.length, status: 'pending', grade: null, loss: null, san: null };
    entry.san = toSan({ pieces: move.pieces, uci: move.uci, legal: move.legal, check: !!move.check, mate: !!move.mate });
    this.entries.push(entry);
    this.pending++;
    const gen = this.generation;
    this.chain = this.chain.then(() => this.process(entry, gen)).catch(() => {});
    return entry;
  }

  async process(entry, gen) {
    if (gen !== this.generation) return;
    if (entry.removed) { this.pending--; return; }
    try {
      const previous = this.entries[entry.ply - 1];
      const opponentLoss = previous && previous.loss ? previous.loss : 0;
      if (this.bookKeys.has(positionKey(entry.fenAfter))) {
        this.finish(entry, gen, classify({ analysis: null, bookMove: true }), null);
        return;
      }
      const analysis = await this.analyze(entry.fenBefore, entry.uci, this.ms, this.depth);
      if (gen !== this.generation) return;
      if (!analysis || !analysis.ok) throw new Error('analysis failed');
      this.finish(entry, gen, classify({ analysis, opponentLoss }), analysis);
    } catch (err) {
      if (gen !== this.generation) return;
      if (entry.removed) { this.pending--; return; }
      entry.status = 'failed';
      this.pending--;
      this.onChange(entry);
    }
  }

  finish(entry, gen, result, analysis) {
    if (gen !== this.generation) return;
    if (entry.removed) { this.pending--; return; }
    entry.grade = result.grade;
    entry.loss = result.loss;
    entry.forced = result.forced;
    entry.status = 'done';
    if (analysis) {
      entry.analysis = analysis;
      entry.evalBefore = analysis.bestScore / 100;      // pawns, for the player who moved
      entry.evalAfter = analysis.playedScore / 100;
      if (analysis.best) entry.bestSan = toSan({ pieces: entry.pieces, uci: analysis.best, legal: entry.legal });
    }
    this.pending--;
    this.onChange(entry);
  }

  // Counts and accuracy for one side ('w' or 'b'). Book moves are counted but not scored for accuracy.
  summary(side) {
    const mine = this.entries.filter((e) => e.side === side && e.status === 'done');
    const scored = mine.filter((e) => e.grade !== 'book');
    return {
      moves: mine.length,
      counts: tally(mine.map((e) => e.grade)),
      accuracy: accuracy(scored.map((e) => e.loss)),
    };
  }
}
