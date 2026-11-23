#include "board.h"
#include "eval.h"
#include "movegen.h"
#include "search.h"
#include "test.h"

static SearchResult searchFen(const char* fen, int depth) {
    Board b;
    CHECK(b.setFen(fen));
    SearchLimits lim;
    lim.depth = depth;
    return search(b, lim);
}

// Reference: plain negamax with no pruning. Alpha-beta must return the same score.
static int plainNegamax(Board& b, int depth, int ply) {
    if (depth == 0) return evaluate(b);
    MoveList list;
    generateMoves(b, list);
    if (list.count == 0) return b.inCheck() ? -MATE + ply : 0;
    int best = -INF;
    for (int i = 0; i < list.count; i++) {
        b.makeMove(list.moves[i]);
        int s = -plainNegamax(b, depth - 1, ply + 1);
        b.unmakeMove();
        if (s > best) best = s;
    }
    return best;
}

TEST(search_finds_mate_in_one) {
    SearchResult r = searchFen("6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1", 2);
    CHECK_EQ(moveToUci(r.best), std::string("a1a8"));
    CHECK_EQ(r.score, MATE - 1);
}

TEST(search_finds_mate_in_two) {
    SearchResult r = searchFen("7k/8/8/8/8/8/1R6/R5K1 w - - 0 1", 4);
    CHECK_EQ(r.score, MATE - 3);
    std::string m = moveToUci(r.best);
    CHECK(m == "b2b7" || m == "a1a7");  // both start a two-move ladder mate
}

TEST(search_takes_a_hanging_queen) {
    SearchResult r = searchFen("4k3/8/8/3q4/8/8/8/3QK3 w - - 0 1", 2);
    CHECK_EQ(moveToUci(r.best), std::string("d1d5"));
}

TEST(search_scores_stalemate_as_a_draw_without_crashing) {
    SearchResult r = searchFen("7k/5Q2/6K1/8/8/8/8/8 b - - 0 1", 3);
    CHECK_EQ(r.score, 0);
    CHECK(r.best.isNull());
}

TEST(search_scores_being_checkmated) {
    SearchResult r = searchFen("R5k1/5ppp/8/8/8/8/8/6K1 b - - 0 1", 3);
    CHECK_EQ(r.score, -MATE);
    CHECK(r.best.isNull());
}

TEST(search_does_not_stalemate_when_winning) {
    // Qg6?? would be stalemate; any other queen move keeps the win.
    SearchResult r = searchFen("7k/8/5K2/8/8/8/6Q1/8 w - - 0 1", 3);
    CHECK(moveToUci(r.best) != "g2g6");
    CHECK(r.score > 500);
}

TEST(search_alpha_beta_matches_plain_negamax) {
    const char* fens[] = {
        Board::START_FEN,
        "r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1",
        "8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1",
    };
    for (const char* fen : fens) {
        Board b;
        b.setFen(fen);
        int want = plainNegamax(b, 3, 0);
        SearchResult r = searchFen(fen, 3);
        CHECK_EQ(r.score, want);
    }
}
