// Static evaluation: how good is this position, without looking ahead?
#pragma once
#include "board.h"

constexpr int PAWN_VALUE = 100;
constexpr int KNIGHT_VALUE = 320;
constexpr int BISHOP_VALUE = 330;
constexpr int ROOK_VALUE = 500;
constexpr int QUEEN_VALUE = 900;

// Score in centipawns (100 = one pawn) from the point of view of the side to move:
// positive means the side to move is better.
int evaluate(const Board& board);
