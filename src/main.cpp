#include <cstdlib>
#include <cstring>
#include <iostream>

#include "bench.h"
#include "bitboard.h"
#include "terminal.h"
#include "uci.h"

int main(int argc, char** argv) {
    initBitboards();
    std::ios::sync_with_stdio(false);
    std::cin.tie(nullptr);

    if (argc >= 2 && std::strcmp(argv[1], "--uci") == 0) {
        uciLoop(std::cin, std::cout);
    } else if (argc >= 2 && std::strcmp(argv[1], "bench") == 0) {
        runBench(argc >= 3 ? std::atoi(argv[2]) : 5);
    } else {
        // Optional: engine.exe [movetime in ms], default 1000.
        int movetime = argc >= 2 ? std::atoi(argv[1]) : 1000;
        terminalLoop(std::cin, std::cout, movetime > 0 ? movetime : 1000);
    }
    return 0;
}
