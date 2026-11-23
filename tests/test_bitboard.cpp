#include "bitboard.h"
#include "test.h"

struct BbInit {
    BbInit() { initBitboards(); }
};
static BbInit bbInit;

TEST(bitboard_popcount_and_lsb) {
    CHECK_EQ(popcount(0xFFULL), 8);
    CHECK_EQ(lsb(squareBb(37)), 37);
    Bitboard b = squareBb(3) | squareBb(40);
    CHECK_EQ(popLsb(b), 3);
    CHECK_EQ(b, squareBb(40));
}

TEST(bitboard_knight_attacks) {
    CHECK_EQ(popcount(knightAttacks[0]), 2);   // a1
    CHECK_EQ(popcount(knightAttacks[27]), 8);  // d4
}

TEST(bitboard_king_attacks) {
    CHECK_EQ(popcount(kingAttacks[0]), 3);
    CHECK_EQ(popcount(kingAttacks[27]), 8);
}

TEST(bitboard_pawn_attacks) {
    CHECK_EQ(popcount(pawnAttacks[WHITE][12]), 2);  // e2 attacks d3, f3
    CHECK(pawnAttacks[WHITE][12] & squareBb(19));
    CHECK(pawnAttacks[WHITE][12] & squareBb(21));
    CHECK_EQ(popcount(pawnAttacks[WHITE][8]), 1);   // a2 attacks b3 only
    CHECK(pawnAttacks[BLACK][52] & squareBb(43));   // e7 attacks d6
}

TEST(bitboard_slider_attacks) {
    CHECK_EQ(popcount(rookAttacks(27, 0)), 14);
    CHECK_EQ(popcount(bishopAttacks(27, 0)), 13);
    Bitboard r = rookAttacks(0, squareBb(3));  // blocker on d1
    CHECK(r & squareBb(3));                    // blocker square is attacked
    CHECK(!(r & squareBb(4)));                 // but not beyond it
}

TEST(bitboard_square_names) {
    CHECK_EQ(squareName(0), std::string("a1"));
    CHECK_EQ(squareName(63), std::string("h8"));
    CHECK_EQ(squareName(28), std::string("e4"));
}
