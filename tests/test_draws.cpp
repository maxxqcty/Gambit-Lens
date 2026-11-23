#include "board.h"
#include "movegen.h"
#include "search.h"
#include "test.h"

static void play(Board& b, std::initializer_list<const char*> moves) {
    for (const char* m : moves) {
        Move mv = parseUciMove(b, m);
        CHECK(!mv.isNull());
        b.makeMove(mv);
    }
}

TEST(draws_repetition_is_detected_after_knights_return) {
    Board b;
    b.setFen(Board::START_FEN);
    CHECK(!b.isRepetition());
    play(b, {"g1f3", "g8f6", "f3g1"});
    CHECK(!b.isRepetition());
    play(b, {"f6g8"});  // back to the start position
    CHECK(b.isRepetition());
    CHECK_EQ(b.repetitionCount(), 1);
    play(b, {"g1f3", "g8f6", "f3g1", "f6g8"});
    CHECK_EQ(b.repetitionCount(), 2);  // third occurrence overall
}

TEST(draws_pawn_move_resets_repetition_window) {
    Board b;
    b.setFen(Board::START_FEN);
    play(b, {"g1f3", "g8f6", "f3g1", "f6g8", "e2e4"});
    CHECK(!b.isRepetition());
}

TEST(draws_fifty_move_rule) {
    Board b;
    b.setFen("4k3/8/8/8/8/8/8/R3K3 w - - 100 80");
    CHECK(b.isFiftyMoveDraw());
    b.setFen("4k3/8/8/8/8/8/8/R3K3 w - - 99 80");
    CHECK(!b.isFiftyMoveDraw());
}

TEST(draws_insufficient_material) {
    Board b;
    b.setFen("4k3/8/8/8/8/8/8/4K3 w - - 0 1");
    CHECK(b.insufficientMaterial());                       // K v K
    b.setFen("4k3/8/8/8/8/8/8/3NK3 w - - 0 1");
    CHECK(b.insufficientMaterial());                       // K+N v K
    b.setFen("4k3/8/8/8/8/8/8/2B1K3 w - - 0 1");
    CHECK(b.insufficientMaterial());                       // K+B v K
    b.setFen("4kb2/8/8/8/8/8/8/2B1K3 w - - 0 1");
    CHECK(b.insufficientMaterial());                       // bishops on the same colour
    b.setFen("2b1k3/8/8/8/8/8/8/2B1K3 w - - 0 1");
    CHECK(!b.insufficientMaterial());                      // bishops on opposite colours
    b.setFen("4k3/8/8/8/8/8/8/R3K3 w - - 0 1");
    CHECK(!b.insufficientMaterial());                      // K+R v K
    b.setFen("4k3/8/8/8/8/8/4P3/4K3 w - - 0 1");
    CHECK(!b.insufficientMaterial());                      // K+P v K
    b.setFen("4kn2/8/8/8/8/8/8/2B1K3 w - - 0 1");
    CHECK(!b.insufficientMaterial());                      // K+B v K+N
}

TEST(draws_game_result) {
    Board b;
    b.setFen(Board::START_FEN);
    CHECK_EQ(static_cast<int>(gameResult(b)), static_cast<int>(GameResult::ONGOING));
    b.setFen("R5k1/5ppp/8/8/8/8/8/6K1 b - - 0 1");
    CHECK_EQ(static_cast<int>(gameResult(b)), static_cast<int>(GameResult::CHECKMATE));
    b.setFen("7k/5Q2/6K1/8/8/8/8/8 b - - 0 1");
    CHECK_EQ(static_cast<int>(gameResult(b)), static_cast<int>(GameResult::STALEMATE));
    b.setFen("4k3/8/8/8/8/8/8/R3K3 w - - 100 80");
    CHECK_EQ(static_cast<int>(gameResult(b)), static_cast<int>(GameResult::DRAW_FIFTY));
    b.setFen("4k3/8/8/8/8/8/8/4K3 w - - 0 1");
    CHECK_EQ(static_cast<int>(gameResult(b)), static_cast<int>(GameResult::DRAW_MATERIAL));
    b.setFen(Board::START_FEN);
    play(b, {"g1f3", "g8f6", "f3g1", "f6g8", "g1f3", "g8f6", "f3g1", "f6g8"});
    CHECK_EQ(static_cast<int>(gameResult(b)), static_cast<int>(GameResult::DRAW_REPETITION));
}

TEST(draws_search_scores_a_repeated_position_as_a_draw) {
    // Black is a queen down, but Kf8-e8 would repeat the starting position: a draw is best.
    Board b;
    b.setFen("4k3/8/8/8/8/8/8/3QK3 w - - 0 1");
    play(b, {"d1d2", "e8f8", "d2d1"});
    SearchLimits lim;
    lim.depth = 3;
    SearchResult r = search(b, lim);
    CHECK_EQ(moveToUci(r.best), std::string("f8e8"));
    CHECK_EQ(r.score, 0);
}

TEST(draws_winning_side_avoids_repeating) {
    Board b;
    b.setFen("4k3/8/8/8/8/8/8/3QK3 w - - 0 1");
    play(b, {"d1d2", "e8f8", "d2d1", "f8e8"});  // back to the start, White to move
    SearchLimits lim;
    lim.depth = 6;
    SearchResult r = search(b, lim);
    CHECK(moveToUci(r.best) != "d1d2");  // would repeat an earlier position
    CHECK(r.score > 500);
}

TEST(draws_search_knows_insufficient_material_is_a_draw) {
    Board b;
    b.setFen("4k3/8/8/8/8/8/8/3NK3 w - - 0 1");
    SearchLimits lim;
    lim.depth = 3;
    CHECK_EQ(search(b, lim).score, 0);
}
