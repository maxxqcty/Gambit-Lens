// Move review: how good was a move compared with the best one available?
// (This is what lets the page label a move Best / Good / Mistake / Blunder, and spot sacrifices.)
#pragma once
#include <string>

struct MoveAnalysis {
    bool ok = false;             // false if the FEN or the move was not valid
    std::string bestMove;        // the engine's choice in the position, "" if there are no legal moves
    int bestScore = 0;           // centipawns for the side that moved, after best play
    int playedScore = 0;         // the same, after the move that was actually played
    bool playedIsBest = false;
    int depth = 0;               // how deep the engine looked
    int legalCount = 0;          // number of legal moves in the position (1 = a forced move)
    int sacrifice = 0;           // material (centipawns) the mover gives up for nothing once the captures settle
    std::string fenAfter;        // the position after the move
};

// Looks at `fen`, finds the best move (thinking for about `movetimeMs`, at most `maxDepth` half-moves),
// then scores the move `uci` that was played. Returns false if the FEN is malformed or the move is illegal.
bool analyzeMove(const std::string& fen, const std::string& uci, int movetimeMs, int maxDepth, MoveAnalysis& out);
