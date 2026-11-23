#include "search.h"

#include "eval.h"
#include "movegen.h"

namespace {

// Negamax with alpha-beta pruning.
//
// Negamax: a position is worth the NEGATIVE of the best score the opponent can get from it,
// so one function serves both sides.
// Alpha-beta: alpha is the best score we are already guaranteed, beta is the best the
// opponent will allow. If a move scores >= beta the opponent would never let us get here,
// so the remaining moves can be skipped without changing the answer.
int alphaBeta(Board& b, int depth, int alpha, int beta, int ply, uint64_t& nodes) {
    nodes++;
    if (depth == 0) return evaluate(b);

    MoveList list;
    generateMoves(b, list);
    if (list.count == 0) return b.inCheck() ? -MATE + ply : 0;  // checkmate or stalemate

    for (int i = 0; i < list.count; i++) {
        b.makeMove(list.moves[i]);
        int score = -alphaBeta(b, depth - 1, -beta, -alpha, ply + 1, nodes);
        b.unmakeMove();
        if (score >= beta) return beta;
        if (score > alpha) alpha = score;
    }
    return alpha;
}

}  // namespace

SearchResult search(Board& board, const SearchLimits& limits) {
    SearchResult result;
    MoveList list;
    generateMoves(board, list);
    if (list.count == 0) {
        result.score = board.inCheck() ? -MATE : 0;
        return result;
    }

    int alpha = -INF;
    result.best = list.moves[0];
    for (int i = 0; i < list.count; i++) {
        board.makeMove(list.moves[i]);
        int score = -alphaBeta(board, limits.depth - 1, -INF, -alpha, 1, result.nodes);
        board.unmakeMove();
        if (score > alpha) {
            alpha = score;
            result.best = list.moves[i];
        }
    }
    result.score = alpha;
    result.depth = limits.depth;
    return result;
}
