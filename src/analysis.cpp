#include "analysis.h"

#include <algorithm>

#include "bitboard.h"
#include "board.h"
#include "eval.h"
#include "movegen.h"
#include "search.h"

namespace {

const int PIECE_VALUE[6] = {PAWN_VALUE, KNIGHT_VALUE, BISHOP_VALUE, ROOK_VALUE, QUEEN_VALUE, 0};

// Total value of one side's pieces (the king is not counted: it can never be traded).
int material(const Board& b, Color c) {
    int sum = 0;
    for (int pt = PAWN; pt <= QUEEN; pt++) sum += popcount(b.pieces(c, static_cast<PieceType>(pt))) * PIECE_VALUE[pt];
    return sum;
}

// Who wins the pieces once all the captures have been played out? Only material counts here, so this
// answers "after the dust settles, did the side that just moved give something up?".
// Returns the material balance from the point of view of the side to move; either side may stop capturing.
int settleCaptures(Board& b, int alpha, int beta, int ply) {
    const Color us = b.sideToMove();
    const int standPat = material(b, us) - material(b, opposite(us));
    if (ply >= 12) return standPat;
    if (standPat >= beta) return beta;
    if (standPat > alpha) alpha = standPat;

    MoveList list;
    generateCaptures(b, list);
    for (int i = 0; i < list.count; i++) {
        b.makeMove(list.moves[i]);
        const int score = -settleCaptures(b, -beta, -alpha, ply + 1);
        b.unmakeMove();
        if (score >= beta) return beta;
        if (score > alpha) alpha = score;
    }
    return alpha;
}

}  // namespace

bool analyzeMove(const std::string& fen, const std::string& uci, int movetimeMs, int maxDepth, MoveAnalysis& out) {
    out = MoveAnalysis{};
    Board board;
    if (!board.setFen(fen)) return false;
    const Move played = parseUciMove(board, uci);
    if (played.isNull()) return false;

    MoveList legal;
    generateMoves(board, legal);
    out.legalCount = legal.count;

    const Color mover = board.sideToMove();
    const int materialBefore = material(board, mover) - material(board, opposite(mover));

    // 1. What was the best move here, and how good is the position with it?
    SearchLimits limits;
    limits.movetimeMs = movetimeMs;
    limits.depth = std::max(1, maxDepth);
    searchClearTT();
    const SearchResult best = search(board, limits);
    out.bestMove = best.best.isNull() ? "" : moveToUci(best.best);
    out.bestScore = best.score;
    out.depth = best.depth;
    out.playedIsBest = !best.best.isNull() && best.best == played;

    // 2. How good is the position after the move that was actually played?
    board.makeMove(played);
    out.fenAfter = board.toFen();
    if (out.playedIsBest || legal.count == 1) {
        out.playedIsBest = true;
        out.playedScore = out.bestScore;           // the same position, so the same score
    } else {
        SearchLimits reply;
        reply.depth = std::max(1, best.depth - 1);   // one move less deep, because we are one move further on
        const SearchResult after = search(board, reply);
        out.playedScore = -after.score;              // the search scores for the OTHER side; flip it
    }

    // 3. Did the move give up material that is not won back? (Used to spot sacrifices.)
    const int materialAfter = -settleCaptures(board, -INF, INF, 0);   // from the mover's point of view
    out.sacrifice = std::max(0, materialBefore - materialAfter);
    board.unmakeMove();

    out.ok = true;
    return true;
}
