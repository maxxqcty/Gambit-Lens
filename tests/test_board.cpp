#include "bitboard.h"
#include "board.h"
#include "test.h"

// Build a move from UCI text like "e2e4" or "e7e8q". Flags are left empty on purpose:
// makeMove works out castling / en passant / double push from the board itself.
static Move uci(const char* s) {
    Move m;
    m.from = static_cast<uint8_t>((s[0] - 'a') + 8 * (s[1] - '1'));
    m.to = static_cast<uint8_t>((s[2] - 'a') + 8 * (s[3] - '1'));
    if (s[4]) {
        switch (s[4]) {
            case 'n': m.promo = KNIGHT; break;
            case 'b': m.promo = BISHOP; break;
            case 'r': m.promo = ROOK; break;
            case 'q': m.promo = QUEEN; break;
        }
    }
    return m;
}

static const char* KIWIPETE = "r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1";

TEST(board_fen_round_trip) {
    Board b;
    CHECK(b.setFen(Board::START_FEN));
    CHECK_EQ(b.toFen(), std::string(Board::START_FEN));
    CHECK(b.setFen(KIWIPETE));
    CHECK_EQ(b.toFen(), std::string(KIWIPETE));
}

TEST(board_fen_rejects_malformed) {
    Board b;
    CHECK(b.setFen(KIWIPETE));
    CHECK(!b.setFen("garbage"));
    CHECK(!b.setFen(""));
    CHECK(!b.setFen("rnbqkbnrr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"));  // 9 files
    CHECK(!b.setFen("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP w KQkq - 0 1"));            // 7 ranks
    CHECK(!b.setFen("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR x KQkq - 0 1"));   // bad side
    CHECK(!b.setFen("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQXBNR w KQkq - 0 1"));   // bad piece
    CHECK(!b.setFen("rnbq1bnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"));   // no black king
    CHECK(!b.setFen("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq z9 0 1"));  // bad ep
    // A failed setFen leaves the previous position untouched.
    CHECK_EQ(b.toFen(), std::string(KIWIPETE));
}

TEST(board_make_unmake_restores_position_and_hash) {
    Board b;
    b.setFen(Board::START_FEN);
    uint64_t h0 = b.hash();
    b.makeMove(uci("e2e4"));
    CHECK_EQ(b.toFen(), std::string("rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1"));
    CHECK(b.hash() != h0);
    b.unmakeMove();
    CHECK_EQ(b.toFen(), std::string(Board::START_FEN));
    CHECK_EQ(b.hash(), h0);
}

TEST(board_hash_matches_for_transposed_move_orders) {
    Board a, b;
    a.setFen(Board::START_FEN);
    b.setFen(Board::START_FEN);
    for (const char* m : {"g1f3", "g8f6", "b1c3", "b8c6"}) a.makeMove(uci(m));
    for (const char* m : {"b1c3", "b8c6", "g1f3", "g8f6"}) b.makeMove(uci(m));
    CHECK_EQ(a.hash(), b.hash());
    CHECK_EQ(a.toFen(), b.toFen());
}

TEST(board_castling_moves_the_rook_and_unmakes) {
    Board b;
    const char* fen = "r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1";
    b.setFen(fen);
    b.makeMove(uci("e1g1"));
    CHECK_EQ(b.toFen(), std::string("r3k2r/8/8/8/8/8/8/R4RK1 b kq - 1 1"));
    b.makeMove(uci("e8c8"));
    CHECK_EQ(b.toFen(), std::string("2kr3r/8/8/8/8/8/8/R4RK1 w - - 2 2"));
    b.unmakeMove();
    b.unmakeMove();
    CHECK_EQ(b.toFen(), std::string(fen));
}

TEST(board_en_passant_capture_and_unmake) {
    Board b;
    const char* fen = "4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 2";
    b.setFen(fen);
    b.makeMove(uci("e5d6"));
    CHECK_EQ(b.toFen(), std::string("4k3/8/3P4/8/8/8/8/4K3 b - - 0 2"));
    b.unmakeMove();
    CHECK_EQ(b.toFen(), std::string(fen));
}

TEST(board_promotion_capture_and_unmake) {
    Board b;
    const char* fen = "1r2k3/P7/8/8/8/8/8/4K3 w - - 0 1";
    b.setFen(fen);
    b.makeMove(uci("a7b8q"));
    CHECK_EQ(b.toFen(), std::string("1Q2k3/8/8/8/8/8/8/4K3 b - - 0 1"));
    b.unmakeMove();
    CHECK_EQ(b.toFen(), std::string(fen));
}

TEST(board_capturing_a_rook_removes_that_castling_right) {
    Board b;
    b.setFen("r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1");
    b.makeMove(uci("a1a8"));  // white rook takes black rook: loses Q, black loses q
    CHECK_EQ(b.toFen(), std::string("R3k2r/8/8/8/8/8/8/4K2R b Kk - 0 1"));
}

TEST(board_square_attacked_and_check) {
    Board b;
    b.setFen("4k3/8/8/8/8/8/4r3/4K3 w - - 0 1");
    CHECK(b.inCheck());
    CHECK(b.squareAttacked(4, BLACK));   // e1 attacked by the black rook
    CHECK(b.squareAttacked(11, BLACK));  // d2: along the rook's rank
    CHECK(!b.squareAttacked(3, BLACK));  // d1: not on the rook's lines
    b.setFen(Board::START_FEN);
    CHECK(!b.inCheck());
    CHECK(b.squareAttacked(20, WHITE));  // e3 covered by d2/f2 pawns
    CHECK(!b.squareAttacked(36, WHITE)); // e5 not covered
}
