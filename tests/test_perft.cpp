#include "board.h"
#include "movegen.h"
#include "perft.h"
#include "test.h"

// perft(depth) counts every leaf of the legal-move tree. If our move generator
// has any bug, these well-known counts will not match.
static void checkPerft(const char* fen, std::initializer_list<uint64_t> expected) {
    Board b;
    CHECK(b.setFen(fen));
    int depth = 1;
    for (uint64_t want : expected) {
        uint64_t got = perft(b, depth);
        if (got != want) {
            std::printf("    perft(%d) of %s: got %llu, want %llu\n", depth, fen,
                        static_cast<unsigned long long>(got), static_cast<unsigned long long>(want));
        }
        CHECK_EQ(got, want);
        depth++;
    }
    CHECK_EQ(b.toFen(), std::string(fen));  // perft must leave the board untouched
}

TEST(perft_start_position) {
    checkPerft(Board::START_FEN, {20, 400, 8902, 197281, 4865609});
}

TEST(perft_kiwipete) {
    checkPerft("r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1",
               {48, 2039, 97862, 4085603});
}

TEST(perft_position3_en_passant_pins) {
    checkPerft("8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1", {14, 191, 2812, 43238, 674624});
}

TEST(perft_position4_promotions_and_castling) {
    checkPerft("r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1",
               {6, 264, 9467, 422333});
}

TEST(perft_position5) {
    checkPerft("rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8",
               {44, 1486, 62379, 2103487});
}

TEST(movegen_parse_uci_move) {
    Board b;
    b.setFen("1r2k3/P7/8/8/8/8/8/4K3 w - - 0 1");
    Move m = parseUciMove(b, "a7a8n");  // underpromotion
    CHECK(!m.isNull());
    CHECK_EQ(m.promo, static_cast<uint8_t>(KNIGHT));
    CHECK(!parseUciMove(b, "a7b8r").isNull());   // capture-promotion
    CHECK(parseUciMove(b, "a7a8").isNull());     // promotion piece required
    CHECK(parseUciMove(b, "e1e5").isNull());     // not a legal move

    b.setFen(Board::START_FEN);
    CHECK(parseUciMove(b, "e2e5").isNull());
    CHECK(!parseUciMove(b, "e2e4").isNull());
    CHECK(parseUciMove(b, "zz").isNull());
}

TEST(movegen_checkmate_and_stalemate_have_no_moves) {
    Board b;
    MoveList list;
    b.setFen("7k/5Q2/6K1/8/8/8/8/8 b - - 0 1");  // stalemate: black king h8
    generateMoves(b, list);
    CHECK_EQ(list.count, 0);
    CHECK(!b.inCheck());
    b.setFen("R5k1/5ppp/8/8/8/8/8/6K1 b - - 0 1");  // back-rank mate
    generateMoves(b, list);
    CHECK_EQ(list.count, 0);
    CHECK(b.inCheck());
}

TEST(movegen_captures_are_a_subset_of_all_moves) {
    Board b;
    b.setFen("r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1");
    MoveList all, caps;
    generateMoves(b, all);
    generateCaptures(b, caps);
    CHECK(caps.count > 0 && caps.count < all.count);
    for (int i = 0; i < caps.count; i++) {
        bool found = false;
        for (int j = 0; j < all.count; j++) found |= (all.moves[j] == caps.moves[i]);
        CHECK(found);
    }
}
