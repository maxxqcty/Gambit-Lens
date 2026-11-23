// UCI (Universal Chess Interface): the standard text protocol chess GUIs use to talk to engines
// (Cute Chess, Arena, Lichess bots, ...).
#pragma once
#include <iosfwd>

// Reads UCI commands from `in` until "quit" or end of input, writing replies to `out`.
// Searches run on a worker thread so "stop" can interrupt them. At end of input a running
// "go infinite" is stopped; any other running search is allowed to finish first.
void uciLoop(std::istream& in, std::ostream& out);
