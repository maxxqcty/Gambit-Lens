#include "search.h"

#include "eval.h"
#include "movegen.h"
#include "ordering.h"

namespace {

struct Searcher {
    Board& b;
    const SearchLimits& limits;
    uint64_t nodes = 0;

    Searcher(Board& board, const SearchLimits& l) : b(board), limits(l) {}

    // Quiescence search: at the depth limit, keep playing captures and promotions until the
    // position is "quiet", so we never score a position in the middle of an exchange
    // (the "horizon effect": e.g. taking a defended pawn with the queen looks free if we stop
    // before the recapture).
    // "Stand pat": the side to move may also decline to capture, so the static score is a floor.
    int quiesce(int alpha, int beta) {
        nodes++;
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

        MoveList list;
        generateMoves(b, list);
        if (list.count == 0) return b.inCheck() ? -MATE + ply : 0;  // checkmate or stalemate
        if (limits.useOrdering) orderMoves(b, list, Move{});

        for (int i = 0; i < list.count; i++) {
            b.makeMove(list.moves[i]);
            int score = -alphaBeta(depth - 1, -beta, -alpha, ply + 1);
            b.unmakeMove();
            if (score >= beta) return beta;
            if (score > alpha) alpha = score;
        }
        return alpha;
    }
};

}  // namespace

void searchClearTT() {}

SearchResult search(Board& board, const SearchLimits& limits) {
    SearchResult result;
    MoveList list;
    generateMoves(board, list);
    if (list.count == 0) {
        result.score = board.inCheck() ? -MATE : 0;
        return result;
    }
    if (limits.useOrdering) orderMoves(board, list, Move{});

    Searcher s(board, limits);
    int alpha = -INF;
    result.best = list.moves[0];
    for (int i = 0; i < list.count; i++) {
        board.makeMove(list.moves[i]);
        int score = -s.alphaBeta(limits.depth - 1, -INF, -alpha, 1);
        board.unmakeMove();
        if (score > alpha) {
            alpha = score;
            result.best = list.moves[i];
        }
    }
    result.score = alpha;
    result.depth = limits.depth;
    result.nodes = s.nodes;
    return result;
}
