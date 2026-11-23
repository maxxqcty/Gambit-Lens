#include "bench.h"

#include <chrono>
#include <cstdio>

#include "board.h"
#include "search.h"

const char* const BENCH_FENS[BENCH_FEN_COUNT] = {
    "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
    "r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1",
    "8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1",
    "r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1",
    "rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8",
};

unsigned long long runBench(int depth) {
    using clock = std::chrono::steady_clock;
    unsigned long long total = 0;
    auto start = clock::now();
    for (int i = 0; i < BENCH_FEN_COUNT; i++) {
        Board b;
        b.setFen(BENCH_FENS[i]);
        searchClearTT();
        SearchLimits lim;
        lim.depth = depth;
        SearchResult r = search(b, lim);
        std::printf("position %d: best %s score %d nodes %llu\n", i + 1, moveToUci(r.best).c_str(),
                    r.score, static_cast<unsigned long long>(r.nodes));
        total += r.nodes;
    }
    auto ms = std::chrono::duration_cast<std::chrono::milliseconds>(clock::now() - start).count();
    std::printf("total nodes %llu in %lld ms\n", total, static_cast<long long>(ms));
    return total;
}
