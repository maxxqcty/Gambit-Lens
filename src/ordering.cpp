#include "ordering.h"

#include "eval.h"

namespace {

const int VALUE[7] = {PAWN_VALUE, KNIGHT_VALUE, BISHOP_VALUE, ROOK_VALUE, QUEEN_VALUE, 20000, 0};

int moveScore(const Board& b, const Move& m, Move ttMove) {
    if (!ttMove.isNull() && m == ttMove) return 1000000;
    int score = 0;
    PieceType victim = b.pieceTypeAt(m.to);
    if (m.flags & MF_EP) victim = PAWN;
    if (victim != NO_PIECE_TYPE) {
        PieceType attacker = b.pieceTypeAt(m.from);
        // Big victim first; among equal victims, the cheapest attacker first.
        score += 100000 + VALUE[victim] * 10 - VALUE[attacker] / 10;
    }
    if (m.promo != NO_PIECE_TYPE) score += 50000 + VALUE[m.promo];
    return score;
}

}  // namespace

void orderMoves(const Board& board, MoveList& list, Move ttMove) {
    int scores[256];
    for (int i = 0; i < list.count; i++) scores[i] = moveScore(board, list.moves[i], ttMove);
    // Insertion sort, highest score first. Lists are short, so this is fast enough.
    for (int i = 1; i < list.count; i++) {
        Move m = list.moves[i];
        int s = scores[i];
        int j = i - 1;
        while (j >= 0 && scores[j] < s) {
            list.moves[j + 1] = list.moves[j];
            scores[j + 1] = scores[j];
            j--;
        }
        list.moves[j + 1] = m;
        scores[j + 1] = s;
    }
}
