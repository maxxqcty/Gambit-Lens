// Move ordering: try the most promising moves first so alpha-beta can cut off sooner.
#pragma once
#include "board.h"
#include "movegen.h"

// Sorts `list` best-first: the hash-table move (if any), then promotions and captures
// ordered "most valuable victim, least valuable attacker" (MVV-LVA), then quiet moves.
void orderMoves(const Board& board, MoveList& list, Move ttMove);
