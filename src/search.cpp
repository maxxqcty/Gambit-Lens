#include "search.h"

#include <chrono>
#include <cstdlib>

#include "eval.h"
#include "movegen.h"
#include "ordering.h"

std::atomic<bool> stopSearch{false};

namespace {

using Clock = std::chrono::steady_clock;

struct Searcher {
    Board& b;
    const SearchLimits& limits;
    Clock::time_point start;
    uint64_t nodes = 0;
    bool stopped = false;  // set when time ran out or stop was requested; unwind and discard
    bool mayStop = false;  // depth 1 always completes, so we always have a move to return

    Searcher(Board& board, const SearchLimits& l) : b(board), limits(l), start(Clock::now()) {}

    int64_t elapsedMs() const {
        return std::chrono::duration_cast<std::chrono::milliseconds>(Clock::now() - start).count();
    }

    // Checked every 2048 nodes: cheap enough not to slow the search down.
    void checkStop() {
        if (!mayStop || (nodes & 2047) != 0) return;
        if (stopSearch.load(std::memory_order_relaxed) ||
            (limits.movetimeMs > 0 && elapsedMs() >= limits.movetimeMs))
            stopped = true;
    }

    // Quiescence search: at the depth limit, keep playing captures and promotions until the
    // position is "quiet", so we never score a position in the middle of an exchange
    // (the "horizon effect": e.g. taking a defended pawn with the queen looks free if we stop
    // before the recapture).
    // "Stand pat": the side to move may also decline to capture, so the static score is a floor.
    int quiesce(int alpha, int beta) {
        nodes++;
        checkStop();
        if (stopped) return 0;
        int standPat = evaluate(b);
        if (standPat >= beta) return beta;
        if (standPat > alpha) alpha = standPat;

        MoveList list;
        generateCaptures(b, list);
        if (limits.useOrdering) orderMoves(b, list, Move{});
        for (int i = 0; i < list.count; i++) {
            b.makeMove(list.moves[i]);
            int score = -quiesce(-beta, -alpha);
            b.unmakeMove();
            if (stopped) return 0;
            if (score >= beta) return beta;
            if (score > alpha) alpha = score;
        }
        return alpha;
    }

    // Negamax with alpha-beta pruning.
    //
    // Negamax: a position is worth the NEGATIVE of the best score the opponent can get from it,
    // so one function serves both sides.
    // Alpha-beta: alpha is the best score we are already guaranteed, beta is the best the
    // opponent will allow. If a move scores >= beta the opponent would never let us get here,
    // so the remaining moves can be skipped without changing the answer.
    int alphaBeta(int depth, int alpha, int beta, int ply) {
        if (depth == 0) {
            if (limits.useQuiescence) return quiesce(alpha, beta);
            nodes++;
            return evaluate(b);
        }
        nodes++;
        checkStop();
        if (stopped) return 0;

        MoveList list;
        generateMoves(b, list);
        if (list.count == 0) return b.inCheck() ? -MATE + ply : 0;  // checkmate or stalemate
        if (limits.useOrdering) orderMoves(b, list, Move{});

        for (int i = 0; i < list.count; i++) {
            b.makeMove(list.moves[i]);
            int score = -alphaBeta(depth - 1, -beta, -alpha, ply + 1);
            b.unmakeMove();
            if (stopped) return 0;
            if (score >= beta) return beta;
            if (score > alpha) alpha = score;
        }
        return alpha;
    }

    // Search the root position to a fixed depth. `list` is already ordered; returns false if
    // the search was interrupted (then the partial result must be thrown away).
    bool searchRoot(MoveList& list, int depth, Move& bestMove, int& bestScore) {
        int alpha = -INF;
        bestMove = list.moves[0];
        for (int i = 0; i < list.count; i++) {
            b.makeMove(list.moves[i]);
            int score = -alphaBeta(depth - 1, -INF, -alpha, 1);
            b.unmakeMove();
            if (stopped) return false;
            if (score > alpha) {
                alpha = score;
                bestMove = list.moves[i];
            }
        }
        bestScore = alpha;
        return true;
    }
};

}  // namespace

void searchClearTT() {}

SearchResult search(Board& board, const SearchLimits& limits) {
    stopSearch = false;
    SearchResult result;
    MoveList list;
    generateMoves(board, list);
    if (list.count == 0) {
        result.score = board.inCheck() ? -MATE : 0;
        return result;
    }

    Searcher s(board, limits);
    result.best = list.moves[0];

    // Iterative deepening: search depth 1, then 2, then 3, ... Each pass is cheap compared to
    // the next, and the previous best move is tried first, which makes the deeper pass faster.
    // It also means that when time runs out we can return the best move of the last COMPLETED depth.
    for (int depth = 1; depth <= limits.depth; depth++) {
        s.mayStop = depth > 1;
        if (limits.useOrdering) orderMoves(board, list, result.best);
        Move best;
        int score;
        if (!s.searchRoot(list, depth, best, score)) break;  // interrupted: keep the previous depth
        result.best = best;
        result.score = score;
        result.depth = depth;

        // A forced mate within the searched depth cannot be improved on.
        if (MATE - std::abs(score) <= depth) break;
        // The next depth costs several times this one; do not start it if over half the time is gone.
        if (limits.movetimeMs > 0 && s.elapsedMs() * 2 > limits.movetimeMs) break;
    }
    result.nodes = s.nodes;
    return result;
}
