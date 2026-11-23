#include <cstdlib>
#include <cstring>
#include <iostream>

#include "bench.h"
#include "bitboard.h"

int main(int argc, char** argv) {
    initBitboards();
    if (argc >= 2 && std::strcmp(argv[1], "bench") == 0) {
        int depth = argc >= 3 ? std::atoi(argv[2]) : 5;
        runBench(depth);
        return 0;
    }
    std::cout << "chess-engine (usage: engine.exe bench [depth])\n";
    return 0;
}
