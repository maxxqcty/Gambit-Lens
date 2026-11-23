// Transposition table: a big cache of positions already searched.
// The same position can be reached by different move orders ("transpositions"); remembering
// the result saves searching it again, and the remembered best move helps move ordering.
#pragma once
#include <cstdint>
#include <vector>

#include "types.h"

// What the stored score means relative to the true value of the position:
enum TTBound : uint8_t {
    BOUND_NONE = 0,
    BOUND_EXACT,  // score is the true value
    BOUND_LOWER,  // search failed high: true value is >= score
    BOUND_UPPER,  // search failed low: true value is <= score
};

struct TTEntry {
    uint64_t key = 0;
    int16_t score = 0;
    int16_t depth = 0;
    uint8_t bound = BOUND_NONE;
    Move move;
};

class TranspositionTable {
public:
    void resize(size_t megabytes);  // also clears
    void clear();
    bool empty() const { return entries_.empty(); }
    // Returns true and fills `out` if this exact position (full 64-bit key) is stored.
    bool probe(uint64_t key, TTEntry& out) const;
    // Always replaces whatever was in the slot (simple and good enough here).
    void store(uint64_t key, Move move, int score, int depth, TTBound bound);

private:
    std::vector<TTEntry> entries_;
    size_t mask_ = 0;
};
