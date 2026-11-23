// Search: look ahead through the tree of moves to pick the best one.
#pragma once
#include <cstdint>

#include "board.h"
#include "types.h"

constexpr int MATE = 30000;  // score of "I deliver mate now"; mate in N plies scores MATE - N
constexpr int INF = 32000;

struct SearchLimits {
    int depth = 64;           // maximum depth in plies
    int64_t movetimeMs = 0;   // 0 = no time limit
};

struct SearchResult {
    Move best;           // null move if there are no legal moves
    int score = 0;       // centipawns from the side to move's view; +-MATE-ish for forced mates
    int depth = 0;       // depth of the last completed search
    uint64_t nodes = 0;
};

SearchResult search(Board& board, const SearchLimits& limits);
