// WebAssembly entry points: a tiny C API around one global game, called from JavaScript.
// Built only for the browser (`make wasm`); the desktop engine does not use this file.
#include <emscripten.h>

#include <string>

#include "analysis.h"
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
// makes the engine weaker: this is how the difficulty levels work). Returns the best move in UCI
// form ("" if there is none).
EMSCRIPTEN_KEEPALIVE const char* engine_best_move(int movetimeMs, int maxDepth) {
    ensureInit();
    SearchLimits lim;
    lim.movetimeMs = movetimeMs;
    lim.depth = maxDepth < 1 ? 1 : (maxDepth > 64 ? 64 : maxDepth);
    // After every finished depth, tell the page what the engine is thinking: the depth, the score (for the side
    // to move), the positions searched so far, the time, and the line it expects (UCI moves separated by spaces).
    // The search runs inside a Web Worker, so this posts straight to the page.
    lim.onInfo = [](const SearchResult& r, int64_t ms) {
        std::string line;
        if (!r.best.isNull()) {
            // the root position itself is not kept in the table, so start from the best move and follow it from there
            Board next = game;
            next.makeMove(r.best);
            line = moveToUci(r.best);
            for (const Move& m : searchPV(next, 7)) line += " " + moveToUci(m);
        }
        EM_ASM({ postMessage({ info: { depth: $0, score: $1, nodes: $2, ms: $3, pv: UTF8ToString($4) } }); },
               r.depth, r.score, (double)r.nodes, (double)ms, line.c_str());
    };
    SearchResult r = search(game, lim);
    reply = r.best.isNull() ? "" : moveToUci(r.best);
    return reply.c_str();
}

// Reviews one move for the move-grading feature. Looks at the position `fen` (about `movetimeMs` ms, at most
// `maxDepth` half-moves), finds the best move, and scores the move `uci` that was actually played.
// Returns JSON; this uses its own board, so it never disturbs the game in progress.
EMSCRIPTEN_KEEPALIVE const char* engine_analyze(const char* fen, const char* uci, int movetimeMs, int maxDepth) {
    ensureInit();
    MoveAnalysis a;
    if (!analyzeMove(fen, uci, movetimeMs, maxDepth, a)) {
        reply = "{\"ok\":false}";
        return reply.c_str();
    }
    reply = "{\"ok\":true,\"best\":\"" + a.bestMove + "\",\"bestScore\":" + std::to_string(a.bestScore) +
            ",\"playedScore\":" + std::to_string(a.playedScore) + ",\"isBest\":" + (a.playedIsBest ? "true" : "false") +
            ",\"depth\":" + std::to_string(a.depth) + ",\"legalCount\":" + std::to_string(a.legalCount) +
            ",\"sacrifice\":" + std::to_string(a.sacrifice) + ",\"fenAfter\":\"" + a.fenAfter + "\"}";
    return reply.c_str();
}

// Replays opening lines (one per row, UCI moves separated by spaces) from the start position and returns the
// FEN after every move, one per row. A line with an illegal move stops there and adds "!ERR line move text".
EMSCRIPTEN_KEEPALIVE const char* engine_replay_lines(const char* text) {
    ensureInit();
    reply.clear();
    std::string all(text), row;
    int lineNo = 0;
    for (size_t pos = 0; pos <= all.size(); pos++) {
        if (pos < all.size() && all[pos] != '\n') { row += all[pos]; continue; }
        Board b;
        std::string token;
        int moveNo = 0;
        row += ' ';
        for (char c : row) {
            if (c != ' ') { token += c; continue; }
            if (token.empty()) continue;
            Move m = parseUciMove(b, token);
            if (m.isNull()) { reply += "!ERR " + std::to_string(lineNo) + " " + std::to_string(moveNo) + " " + token + "\n"; break; }
            b.makeMove(m);
            reply += b.toFen() + "\n";
            moveNo++;
            token.clear();
        }
        row.clear();
        lineNo++;
    }
    return reply.c_str();
}

// The last search's X-ray heatmap: 64 comma-separated counts, a1..h8.
EMSCRIPTEN_KEEPALIVE const char* engine_heat() {
    const uint32_t* h = searchHeat();
    reply.clear();
    for (int i = 0; i < 64; i++) reply += (i ? "," : "") + std::to_string(h[i]);
    return reply.c_str();
}

// The last search's effort per candidate move: "e2e4 1234,d2d4 980,..." (UCI move, positions searched).
EMSCRIPTEN_KEEPALIVE const char* engine_root_effort() {
    reply.clear();
    for (const auto& e : searchRootEffort())
        reply += (reply.empty() ? "" : ",") + moveToUci(e.first) + " " + std::to_string(e.second);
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
