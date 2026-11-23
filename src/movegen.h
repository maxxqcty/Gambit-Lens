// Legal move generation.
#pragma once
#include <string>

#include "board.h"
#include "types.h"

struct MoveList {
    Move moves[256];
    int count = 0;
    void add(Move m) { moves[count++] = m; }
};

// All legal moves for the side to move. The board is taken by non-const reference
// because legality is tested by playing each move and checking the king is safe;
// the board is always restored before returning.
void generateMoves(Board& board, MoveList& list);

// Legal captures and promotions only (used by quiescence search).
void generateCaptures(Board& board, MoveList& list);

// Parse "e2e4" / "e7e8q". Returns a null move (from == to) if the text is not a legal move.
Move parseUciMove(Board& board, const std::string& text);

enum class GameResult { ONGOING, CHECKMATE, STALEMATE, DRAW_REPETITION, DRAW_FIFTY, DRAW_MATERIAL };

// Has the game ended? Checkmate and stalemate take priority; repetition means threefold.
GameResult gameResult(Board& board);
