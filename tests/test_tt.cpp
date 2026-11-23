#include "board.h"
#include "search.h"
#include "test.h"
#include "tt.h"
#include "bench.h"

TEST(tt_stores_and_probes_entries) {
    TranspositionTable t;
    t.resize(1);
    Move m;
    m.from = 12;
    m.to = 28;
    TTEntry e;
    CHECK(!t.probe(0x1234, e));
    t.store(0x1234, m, 77, 5, BOUND_EXACT);
    CHECK(t.probe(0x1234, e));
    CHECK_EQ(e.score, 77);
    CHECK_EQ(e.depth, 5);
    CHECK_EQ(e.bound, static_cast<uint8_t>(BOUND_EXACT));
    CHECK(e.move == m);
    CHECK(!t.probe(0x9999, e));  // a different position must not match
    t.clear();
    CHECK(!t.probe(0x1234, e));
}

TEST(search_with_tt_agrees_on_tactics) {
    const char* fens[] = {
        "6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1",   // mate in 1
        "7k/8/8/8/8/8/1R6/R5K1 w - - 0 1",        // mate in 2
        "4k3/8/8/3q4/8/8/8/3QK3 w - - 0 1",       // hanging queen
    };
    int depths[] = {3, 5, 4};
    for (int i = 0; i < 3; i++) {
        SearchLimits off, on;
        off.depth = on.depth = depths[i];
        off.useTT = false;
        Board a, b;
        a.setFen(fens[i]);
        b.setFen(fens[i]);
        searchClearTT();
        SearchResult ra = search(a, off);
        searchClearTT();
        SearchResult rb = search(b, on);
        CHECK_EQ(ra.score, rb.score);
        CHECK(ra.best == rb.best);
    }
}

TEST(search_tt_reduces_nodes) {
    uint64_t withTT = 0, withoutTT = 0;
    for (int i = 0; i < BENCH_FEN_COUNT; i++) {
        for (bool tt : {false, true}) {
            Board b;
            b.setFen(BENCH_FENS[i]);
            SearchLimits lim;
            lim.depth = 6;
            lim.useTT = tt;
            searchClearTT();
            (tt ? withTT : withoutTT) += search(b, lim).nodes;
        }
    }
    std::printf("    nodes at depth 6: without TT %llu, with TT %llu\n",
                static_cast<unsigned long long>(withoutTT), static_cast<unsigned long long>(withTT));
    CHECK(withTT < withoutTT);
}
