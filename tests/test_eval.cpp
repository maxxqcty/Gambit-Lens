#include "board.h"
#include "eval.h"
#include "test.h"

static int evalFen(const char* fen) {
    Board b;
    CHECK(b.setFen(fen));
    return evaluate(b);
}

TEST(eval_start_position_is_balanced) { CHECK_EQ(evalFen(Board::START_FEN), 0); }

TEST(eval_extra_queen_is_worth_about_a_queen_for_the_side_to_move) {
    int white = evalFen("rnb1kbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1");
    int black = evalFen("rnb1kbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR b KQkq - 0 1");
    CHECK(white > 800 && white < 1000);
    CHECK_EQ(black, -white);  // score is always from the side to move's point of view
}

TEST(eval_is_colour_symmetric) {
    // The same position with colours swapped and the board flipped must score the same.
    int a = evalFen("r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3");
    int b = evalFen("rnbqkb1r/pppp1ppp/5n2/4p3/4P3/2N5/PPPP1PPP/R1BQKBNR b KQkq - 2 3");
    CHECK_EQ(a, b);
}

TEST(eval_prefers_centralised_knight) {
    int centre = evalFen("4k3/8/8/8/3N4/8/8/4K3 w - - 0 1");
    int corner = evalFen("4k3/8/8/8/8/8/8/N3K3 w - - 0 1");
    CHECK(centre > corner);
}

TEST(eval_king_goes_to_the_centre_in_the_endgame) {
    int home = evalFen("4k3/8/8/8/8/8/8/4K3 w - - 0 1");
    int centre = evalFen("4k3/8/8/8/4K3/8/8/8 w - - 0 1");
    CHECK(centre > home);
}

TEST(eval_prefers_advanced_pawns) {
    int back = evalFen("4k3/8/8/8/8/8/4P3/4K3 w - - 0 1");
    int advanced = evalFen("4k3/8/8/4P3/8/8/8/4K3 w - - 0 1");
    CHECK(advanced > back);
}
