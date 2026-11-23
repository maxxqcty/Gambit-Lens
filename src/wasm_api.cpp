// WebAssembly entry points: a tiny C API around one global game, called from JavaScript.
// Built only for the browser (`make wasm`); the desktop engine does not use this file.
#include <emscripten.h>

#include <string>

#include "bitboard.h"
#include "board.h"
#include "movegen.h"
#include "search.h"

namespace {
Board game;
std::string reply;  // storage for strings returned to JavaScript (valid until the next call)
bool initialised = false;

void ensureInit() {
    if (initialised) return;
    initBitboards();
    searchSetHashMB(8);
    initialised = true;
}
}  // namespace

extern "C" {

EMSCRIPTEN_KEEPALIVE void engine_new_game() {
    ensureInit();
    game.setFen(Board::START_FEN);
    searchClearTT();
}

// Returns 1 on success, 0 if the FEN is malformed.
EMSCRIPTEN_KEEPALIVE int engine_set_position(const char* fen) {
    ensureInit();
    return game.setFen(fen) ? 1 : 0;
}

// Plays a move like "e2e4" / "e7e8q". Returns 1 if it was legal and played, 0 otherwise.
EMSCRIPTEN_KEEPALIVE int engine_play_move(const char* uci) {
    ensureInit();
    Move m = parseUciMove(game, uci);
    if (m.isNull()) return 0;
    game.makeMove(m);
    return 1;
}

// Thinks for at most `movetimeMs` and looks at most `maxDepth` half-moves ahead (a lower depth
// makes the engine weaker: this is how the difficulty levels work). Returns the best move in
// UCI form ("" if there is none).
EMSCRIPTEN_KEEPALIVE const char* engine_best_move(int movetimeMs, int maxDepth) {
    ensureInit();
    SearchLimits lim;
    lim.movetimeMs = movetimeMs;
    lim.depth = maxDepth < 1 ? 1 : (maxDepth > 64 ? 64 : maxDepth);
    SearchResult r = search(game, lim);
    reply = r.best.isNull() ? "" : moveToUci(r.best);
    return reply.c_str();
}

EMSCRIPTEN_KEEPALIVE const char* engine_fen() {
    ensureInit();
    reply = game.toFen();
    return reply.c_str();
}

// All legal moves for the side to move, space separated ("e2e3 e2e4 ...").
EMSCRIPTEN_KEEPALIVE const char* engine_legal_moves() {
    ensureInit();
    MoveList list;
    generateMoves(game, list);
    reply.clear();
    for (int i = 0; i < list.count; i++) {
        if (i) reply += ' ';
        reply += moveToUci(list.moves[i]);
    }
    return reply.c_str();
}

// 0 ongoing, 1 checkmate (side to move lost), 2 stalemate, 3 repetition, 4 fifty-move, 5 material.
EMSCRIPTEN_KEEPALIVE int engine_result() {
    ensureInit();
    return static_cast<int>(gameResult(game));
}

EMSCRIPTEN_KEEPALIVE int engine_in_check() {
    ensureInit();
    return game.inCheck() ? 1 : 0;
}

}  // extern "C"
