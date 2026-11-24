// Search: look ahead through the tree of moves to pick the best one.
#pragma once
#include <utility>
#include <vector>
#include <atomic>
#include <cstdint>
#include <functional>

#include "board.h"
#include "types.h"

constexpr int MATE = 30000;  // score of "I deliver mate now"; mate in N plies scores MATE - N
constexpr int INF = 32000;

struct SearchResult;

struct SearchLimits {
    int depth = 64;           // maximum depth in plies
    int64_t movetimeMs = 0;   // 0 = no time limit
    // Switches for each improvement, so tests and benchmarks can measure them one at a time.
    bool useOrdering = true;
    bool useQuiescence = true;
    bool useTT = true;
    // Called after each completed depth with the result so far and the elapsed milliseconds
    // (the UCI front end uses it to print "info" lines).
    std::function<void(const SearchResult&, int64_t)> onInfo;
};

// The expected line of play from this position, read from the transposition table (empty if unknown).
std::vector<Move> searchPV(Board b, int maxLen);

// X-ray heatmap of the last search: positions searched behind the engine's candidate moves to each square (a1..h8).
const uint32_t* searchHeat();
// Positions searched behind each candidate move of the last search (all depths added up).
const std::vector<std::pair<Move, uint64_t>>& searchRootEffort();

struct SearchResult {
    Move best;           // null move if there are no legal moves
    int score = 0;       // centipawns from the side to move's view; +-MATE-ish for forced mates
    int depth = 0;       // depth of the last completed search
    uint64_t nodes = 0;
};

// Set to true (from another thread) to make a running search stop and return the best move of
// the last completed depth. search() clears it when it starts.
extern std::atomic<bool> stopSearch;

SearchResult search(Board& board, const SearchLimits& limits);

// Resize the transposition table (also empties it). Do not call while a search is running.
void searchSetHashMB(int megabytes);

// Empty the transposition table (call between unrelated games/searches in tests and benchmarks).
void searchClearTT();
