// Search: look ahead through the tree of moves to pick the best one.
#pragma once
#include <atomic>
#include <cstdint>
#include <functional>
#include <vector>

#include "board.h"
#include "types.h"

constexpr int MATE = 30000;  // score of "I deliver mate now"; mate in N plies scores MATE - N
constexpr int INF = 32000;

// One move in the search tree, recorded for the "how the engine thinks" diagram.
// Only the first TRACE_MAX_PLY levels are kept (our candidate moves and the replies to them).
constexpr int TRACE_MAX_PLY = 2;
struct TraceNode {
    enum Kind : uint8_t {
        EXACT = 0,    // searched fully: `score` is this move's value
        AT_MOST = 1,  // proved to be no better than the best move found so far, then stopped
        CUTOFF = 2,   // so good for the side moving that the opponent would never allow the
                      // position: the other moves at the parent were never searched
    };
    Move move;
    int score = 0;       // value for the side that played `move` (centipawns)
    uint8_t kind = EXACT;
    bool cached = false; // answered from the transposition table (already searched earlier)
    int skipped = 0;     // moves never searched after a cutoff among this node's children
    uint64_t nodes = 0;  // positions searched below this move
    std::vector<TraceNode> children;
};

struct SearchResult;

struct SearchLimits {
    int depth = 64;           // maximum depth in plies
    int64_t movetimeMs = 0;   // 0 = no time limit
    // Switches for each improvement, so tests and benchmarks can measure them one at a time.
    bool useOrdering = true;
    bool useQuiescence = true;
    bool useTT = true;
    // If set, filled with the search tree of the last completed depth (see TraceNode).
    TraceNode* trace = nullptr;
    // Called after each completed depth with the result so far and the elapsed milliseconds
    // (the UCI front end uses it to print "info" lines).
    std::function<void(const SearchResult&, int64_t)> onInfo;
};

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
