#include "tt.h"

void TranspositionTable::resize(size_t megabytes) {
    size_t want = megabytes * 1024 * 1024 / sizeof(TTEntry);
    size_t n = 1;
    while (n * 2 <= want) n *= 2;  // power of two, so the index is just key & mask
    entries_.assign(n, TTEntry{});
    mask_ = n - 1;
}

void TranspositionTable::clear() {
    for (TTEntry& e : entries_) e = TTEntry{};
}

bool TranspositionTable::probe(uint64_t key, TTEntry& out) const {
    if (entries_.empty()) return false;
    const TTEntry& e = entries_[key & mask_];
    if (e.bound == BOUND_NONE || e.key != key) return false;
    out = e;
    return true;
}

void TranspositionTable::store(uint64_t key, Move move, int score, int depth, TTBound bound) {
    if (entries_.empty()) return;
    TTEntry& e = entries_[key & mask_];
    e.key = key;
    e.move = move;
    e.score = static_cast<int16_t>(score);
    e.depth = static_cast<int16_t>(depth);
    e.bound = bound;
}
