// perft: count the leaves of the legal-move tree to a fixed depth.
// The standard way to prove a move generator is correct.
#pragma once
#include <cstdint>

#include "board.h"

uint64_t perft(Board& board, int depth);

// Prints the node count under each root move ("e2e4: 13160"), then the total.
// Comparing this against a trusted engine pinpoints which move is wrong.
uint64_t perftDivide(Board& board, int depth);
