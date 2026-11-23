#include "eval.h"

#include "bitboard.h"

namespace {

const int PIECE_VALUE[6] = {PAWN_VALUE, KNIGHT_VALUE, BISHOP_VALUE, ROOK_VALUE, QUEEN_VALUE, 0};

// Piece-square tables: a small bonus or penalty for where a piece stands.
// Written the way you see a board from White's side: first row = rank 8, last row = rank 1,
// columns a..h. (Values follow the well-known "simplified evaluation function" tables.)
// For White, square s (0 = a1) reads entry s ^ 56; for Black the board is mirrored, so s itself.
const int PST[6][64] = {
    // pawn
    {0,  0,  0,   0,   0,   0,  0,  0,
     50, 50, 50,  50,  50,  50, 50, 50,
     10, 10, 20,  30,  30,  20, 10, 10,
     5,  5,  10,  25,  25,  10, 5,  5,
     0,  0,  0,   20,  20,  0,  0,  0,
     5,  -5, -10, 0,   0,   -10, -5, 5,
     5,  10, 10,  -20, -20, 10, 10, 5,
     0,  0,  0,   0,   0,   0,  0,  0},
    // knight
    {-50, -40, -30, -30, -30, -30, -40, -50,
     -40, -20, 0,   0,   0,   0,   -20, -40,
     -30, 0,   10,  15,  15,  10,  0,   -30,
     -30, 5,   15,  20,  20,  15,  5,   -30,
     -30, 0,   15,  20,  20,  15,  0,   -30,
     -30, 5,   10,  15,  15,  10,  5,   -30,
     -40, -20, 0,   5,   5,   0,   -20, -40,
     -50, -40, -30, -30, -30, -30, -40, -50},
    // bishop
    {-20, -10, -10, -10, -10, -10, -10, -20,
     -10, 0,   0,   0,   0,   0,   0,   -10,
     -10, 0,   5,   10,  10,  5,   0,   -10,
     -10, 5,   5,   10,  10,  5,   5,   -10,
     -10, 0,   10,  10,  10,  10,  0,   -10,
     -10, 10,  10,  10,  10,  10,  10,  -10,
     -10, 5,   0,   0,   0,   0,   5,   -10,
     -20, -10, -10, -10, -10, -10, -10, -20},
    // rook
    {0,  0,  0,  0,  0,  0,  0,  0,
     5,  10, 10, 10, 10, 10, 10, 5,
     -5, 0,  0,  0,  0,  0,  0,  -5,
     -5, 0,  0,  0,  0,  0,  0,  -5,
     -5, 0,  0,  0,  0,  0,  0,  -5,
     -5, 0,  0,  0,  0,  0,  0,  -5,
     -5, 0,  0,  0,  0,  0,  0,  -5,
     0,  0,  0,  5,  5,  0,  0,  0},
    // queen
    {-20, -10, -10, -5, -5, -10, -10, -20,
     -10, 0,   0,   0,  0,  0,   0,   -10,
     -10, 0,   5,   5,  5,  5,   0,   -10,
     -5,  0,   5,   5,  5,  5,   0,   -5,
     0,   0,   5,   5,  5,  5,   0,   -5,
     -10, 5,   5,   5,  5,  5,   0,   -10,
     -10, 0,   5,   0,  0,  0,   0,   -10,
     -20, -10, -10, -5, -5, -10, -10, -20},
    // king, middlegame: stay tucked away behind the pawns
    {-30, -40, -40, -50, -50, -40, -40, -30,
     -30, -40, -40, -50, -50, -40, -40, -30,
     -30, -40, -40, -50, -50, -40, -40, -30,
     -30, -40, -40, -50, -50, -40, -40, -30,
     -20, -30, -30, -40, -40, -30, -30, -20,
     -10, -20, -20, -20, -20, -20, -20, -10,
     20,  20,  0,   0,   0,   0,   20,  20,
     20,  30,  10,  0,   0,   10,  30,  20},
};

// King, endgame: come to the middle, where the king is a useful fighting piece.
const int KING_ENDGAME[64] = {
    -50, -40, -30, -20, -20, -30, -40, -50,
    -30, -20, -10, 0,   0,   -10, -20, -30,
    -30, -10, 20,  30,  30,  20,  -10, -30,
    -30, -10, 30,  40,  40,  30,  -10, -30,
    -30, -10, 30,  40,  40,  30,  -10, -30,
    -30, -10, 20,  30,  30,  20,  -10, -30,
    -30, -30, 0,   0,   0,   0,   -30, -30,
    -50, -30, -30, -30, -30, -30, -30, -50};

// Material of one side excluding pawns and king.
int pieceMaterial(const Board& b, Color c) {
    int m = 0;
    for (int pt = KNIGHT; pt <= QUEEN; pt++) m += popcount(b.pieces(c, static_cast<PieceType>(pt))) * PIECE_VALUE[pt];
    return m;
}

// Score for one colour: material plus piece-square bonuses.
int scoreSide(const Board& b, Color c, bool endgame) {
    int score = 0;
    for (int pt = PAWN; pt <= KING; pt++) {
        Bitboard bb = b.pieces(c, static_cast<PieceType>(pt));
        while (bb) {
            Square s = popLsb(bb);
            int idx = c == WHITE ? (s ^ 56) : s;
            if (pt == KING) score += endgame ? KING_ENDGAME[idx] : PST[KING][idx];
            else score += PIECE_VALUE[pt] + PST[pt][idx];
        }
    }
    return score;
}

}  // namespace

int evaluate(const Board& b) {
    // Endgame once both sides are down to roughly a queen-and-a-minor-piece or less.
    bool endgame = pieceMaterial(b, WHITE) <= 1300 && pieceMaterial(b, BLACK) <= 1300;
    int score = scoreSide(b, WHITE, endgame) - scoreSide(b, BLACK, endgame);
    return b.sideToMove() == WHITE ? score : -score;
}
