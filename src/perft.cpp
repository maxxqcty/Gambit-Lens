#include "perft.h"

#include <cstdio>

#include "movegen.h"

uint64_t perft(Board& board, int depth) {
    if (depth == 0) return 1;
    MoveList list;
    generateMoves(board, list);
    if (depth == 1) return static_cast<uint64_t>(list.count);  // bulk counting at the leaves
    uint64_t nodes = 0;
    for (int i = 0; i < list.count; i++) {
        board.makeMove(list.moves[i]);
        nodes += perft(board, depth - 1);
        board.unmakeMove();
    }
    return nodes;
}

uint64_t perftDivide(Board& board, int depth) {
    MoveList list;
    generateMoves(board, list);
    uint64_t total = 0;
    for (int i = 0; i < list.count; i++) {
        board.makeMove(list.moves[i]);
        uint64_t n = depth <= 1 ? 1 : perft(board, depth - 1);
        board.unmakeMove();
        std::printf("%s: %llu\n", moveToUci(list.moves[i]).c_str(), static_cast<unsigned long long>(n));
        total += n;
    }
    std::printf("total: %llu\n", static_cast<unsigned long long>(total));
    return total;
}
