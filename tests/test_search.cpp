#include <atomic>
#include <chrono>
#include <thread>

#include "bench.h"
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
        // Pure fixed-depth alpha-beta (no quiescence, no table): ordering must not change the score.
        SearchLimits lim;
        lim.depth = 3;
        lim.useQuiescence = false;
        lim.useTT = false;
        SearchResult r = search(b, lim);
        CHECK_EQ(r.score, want);
    }
}

// Total nodes searched over the benchmark positions with the given options.
static uint64_t benchNodes(int depth, bool ordering) {
    uint64_t total = 0;
    for (int i = 0; i < BENCH_FEN_COUNT; i++) {
        Board b;
        CHECK(b.setFen(BENCH_FENS[i]));
        SearchLimits lim;
        lim.depth = depth;
        lim.useOrdering = ordering;
        lim.useQuiescence = false;
        lim.useTT = false;
        total += search(b, lim).nodes;
    }
    return total;
}

TEST(search_move_ordering_reduces_nodes_without_changing_scores) {
    uint64_t unordered = benchNodes(4, false);
    uint64_t ordered = benchNodes(4, true);
    std::printf("    nodes at depth 4: unordered %llu, ordered %llu\n",
                static_cast<unsigned long long>(unordered), static_cast<unsigned long long>(ordered));
    CHECK(ordered < unordered);
    for (int i = 0; i < BENCH_FEN_COUNT; i++) {
        Board a, b;
        a.setFen(BENCH_FENS[i]);
        b.setFen(BENCH_FENS[i]);
        SearchLimits off, on;
        off.depth = on.depth = 3;
        off.useQuiescence = on.useQuiescence = false;
        off.useTT = on.useTT = false;
        off.useOrdering = false;
        CHECK_EQ(search(a, off).score, search(b, on).score);
    }
}

TEST(search_quiescence_avoids_losing_the_queen_for_a_defended_pawn) {
    // Qxd5?? exd5. At depth 1 the horizon hides the recapture unless quiescence looks at captures.
    const char* fen = "4k3/8/4p3/3p4/8/8/8/3QK3 w - - 0 1";
    Board b;
    b.setFen(fen);
    SearchLimits lim;
    lim.depth = 1;
    lim.useTT = false;
    lim.useQuiescence = false;
    CHECK_EQ(moveToUci(search(b, lim).best), std::string("d1d5"));  // shows the horizon problem
    lim.useQuiescence = true;
    SearchResult r = search(b, lim);
    CHECK(moveToUci(r.best) != "d1d5");
    CHECK(r.score > 500);  // still a queen against two pawns
}

TEST(search_respects_movetime_and_returns_a_legal_move) {
    Board b;
    b.setFen(Board::START_FEN);
    SearchLimits lim;
    lim.movetimeMs = 200;
    auto t0 = std::chrono::steady_clock::now();
    SearchResult r = search(b, lim);
    auto ms = std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::steady_clock::now() - t0).count();
    CHECK(ms < 300);
    CHECK(r.depth >= 1);
    CHECK(!parseUciMove(b, moveToUci(r.best)).isNull());
    CHECK_EQ(b.toFen(), std::string(Board::START_FEN));  // board restored after an aborted search
}

TEST(search_stops_on_request_with_the_last_completed_depth) {
    Board b;
    b.setFen("r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1");
    std::string before = b.toFen();
    std::thread stopper([] {
        std::this_thread::sleep_for(std::chrono::milliseconds(100));
        stopSearch = true;
    });
    auto t0 = std::chrono::steady_clock::now();
    SearchResult r = search(b, SearchLimits{});  // depth 64: would run "forever"
    auto ms = std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::steady_clock::now() - t0).count();
    stopper.join();
    CHECK(ms < 1000);
    CHECK(r.depth >= 1 && r.depth < 64);
    CHECK(!parseUciMove(b, moveToUci(r.best)).isNull());
    CHECK_EQ(b.toFen(), before);
}

TEST(search_iterative_deepening_reports_the_requested_depth) {
    Board b;
    b.setFen(Board::START_FEN);
    SearchLimits lim;
    lim.depth = 4;
    SearchResult r = search(b, lim);
    CHECK_EQ(r.depth, 4);
}
