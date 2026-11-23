#include "bitboard.h"

Bitboard knightAttacks[64];
Bitboard kingAttacks[64];
Bitboard pawnAttacks[2][64];

std::string squareName(Square s) {
    std::string name;
    name += static_cast<char>('a' + (s & 7));
    name += static_cast<char>('1' + (s >> 3));
    return name;
}

std::string moveToUci(Move m) {
    std::string s = squareName(m.from) + squareName(m.to);
    if (m.promo != NO_PIECE_TYPE) s += "nbrq"[m.promo - KNIGHT];
    return s;
}

namespace {

// Walk from square s in direction (df, dr) until the board edge or a blocker.
Bitboard ray(Square s, int df, int dr, Bitboard occupied) {
    Bitboard result = 0;
    int f = (s & 7) + df, r = (s >> 3) + dr;
    while (f >= 0 && f < 8 && r >= 0 && r < 8) {
        Square t = r * 8 + f;
        result |= squareBb(t);
        if (occupied & squareBb(t)) break;
        f += df;
        r += dr;
    }
    return result;
}

// Attacks from s by a "leaper" that jumps by the given offsets, staying on board.
Bitboard leaper(Square s, const int (*offsets)[2], int n) {
    Bitboard result = 0;
    for (int i = 0; i < n; i++) {
        int f = (s & 7) + offsets[i][0], r = (s >> 3) + offsets[i][1];
        if (f >= 0 && f < 8 && r >= 0 && r < 8) result |= squareBb(r * 8 + f);
    }
    return result;
}

}  // namespace

Bitboard rookAttacks(Square s, Bitboard occupied) {
    return ray(s, 1, 0, occupied) | ray(s, -1, 0, occupied) | ray(s, 0, 1, occupied) |
           ray(s, 0, -1, occupied);
}

Bitboard bishopAttacks(Square s, Bitboard occupied) {
    return ray(s, 1, 1, occupied) | ray(s, 1, -1, occupied) | ray(s, -1, 1, occupied) |
           ray(s, -1, -1, occupied);
}

void initBitboards() {
    static const int knightOffsets[8][2] = {{1, 2},  {2, 1},  {2, -1},  {1, -2},
                                            {-1, -2}, {-2, -1}, {-2, 1}, {-1, 2}};
    static const int kingOffsets[8][2] = {{1, 0}, {1, 1},   {0, 1},  {-1, 1},
                                          {-1, 0}, {-1, -1}, {0, -1}, {1, -1}};
    static const int whitePawn[2][2] = {{-1, 1}, {1, 1}};
    static const int blackPawn[2][2] = {{-1, -1}, {1, -1}};
    for (Square s = 0; s < 64; s++) {
        knightAttacks[s] = leaper(s, knightOffsets, 8);
        kingAttacks[s] = leaper(s, kingOffsets, 8);
        pawnAttacks[WHITE][s] = leaper(s, whitePawn, 2);
        pawnAttacks[BLACK][s] = leaper(s, blackPawn, 2);
    }
}
