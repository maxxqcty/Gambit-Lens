// A simple way to play the engine in the terminal, without a GUI.
#pragma once
#include <iosfwd>

// You play White by default and type moves like "e2e4" ("e7e8q" to promote).
// Commands: help, moves, new [white|black], fen <FEN>, quit.
// The engine thinks for `movetimeMs` milliseconds per move.
void terminalLoop(std::istream& in, std::ostream& out, int movetimeMs = 1000);
