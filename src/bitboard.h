// Bitboard helpers and precomputed attack tables.
#pragma once
#include <string>

#include "types.h"

inline int popcount(Bitboard b) { return __builtin_popcountll(b); }
// Index of the lowest set bit. b must be non-zero.
inline Square lsb(Bitboard b) { return __builtin_ctzll(b); }
// Remove and return the lowest set bit's index. b must be non-zero.
inline Square popLsb(Bitboard& b) {
    Square s = lsb(b);
    b &= b - 1;
    return s;
}
inline Bitboard squareBb(Square s) { return 1ULL << s; }

std::string squareName(Square s);  // 0 -> "a1"

// Squares attacked by a piece standing on each square (no blockers involved).
extern Bitboard knightAttacks[64];
extern Bitboard kingAttacks[64];
extern Bitboard pawnAttacks[2][64];  // [color of the pawn][square]

// Sliding attacks stop at the first blocker (the blocker square is included).
Bitboard rookAttacks(Square s, Bitboard occupied);
Bitboard bishopAttacks(Square s, Bitboard occupied);
inline Bitboard queenAttacks(Square s, Bitboard occupied) {
    return rookAttacks(s, occupied) | bishopAttacks(s, occupied);
}

// Must be called once at startup, before any table is used.
void initBitboards();
