// WebAssembly entry points: a tiny C API around one global game, called from JavaScript.
// Built only for the browser (`make wasm`); the desktop engine does not use this file.
#include <emscripten.h>

#include <string>
#include <vector>

#include "bitboard.h"
#include "board.h"
#include "movegen.h"
#include "search.h"

// Sends a message to the web page while the search is still running (the engine runs in a Web
// Worker). The page uses these to animate the search tree depth by depth.
EM_JS(void, js_post_trace, (const char* json), {
    if (typeof postMessage === 'function') postMessage({type : 'trace', json : UTF8ToString(json)});
});

namespace {
Board game;
std::string reply;  // storage for strings returned to JavaScript (valid until the next call)
bool initialised = false;

// Writes one tree node as JSON. Scores are always from the point of view of the side that was to
// move at the root (the engine): positive = good for the engine. Replies (ply 2) are negated for that.
void writeNode(std::string& out, const TraceNode& n, int ply) {
    const int score = ply == 1 ? n.score : -n.score;
    out += "{\"m\":\"" + moveToUci(n.move) + "\",\"s\":" + std::to_string(score) +
           ",\"k\":" + std::to_string(n.kind) + ",\"c\":" + (n.cached ? "1" : "0") +
           ",\"n\":" + std::to_string(n.nodes);
    if (ply == 1) {
        // Which replies to show (at most 3): the reply that decides this move's value (the last
        // one that improved on the others), the cutoff reply that refuted it (always last, if any),
        // then the first replies the search looked at.
        const size_t keep = 3, total = n.children.size();
        std::vector<bool> shown(total, false);
        size_t count = 0;
        for (size_t i = total; i-- > 0 && count < keep;)
            if (n.children[i].kind == TraceNode::EXACT) { shown[i] = true; count++; break; }
        if (total && n.children[total - 1].kind == TraceNode::CUTOFF && !shown[total - 1] && count < keep) {
            shown[total - 1] = true;
            count++;
        }
        for (size_t i = 0; i < total && count < keep; i++)
            if (!shown[i]) { shown[i] = true; count++; }
        out += ",\"more\":" + std::to_string(total - count + static_cast<size_t>(n.skipped)) + ",\"ch\":[";
        bool first = true;
        for (size_t i = 0; i < total; i++) {
            if (!shown[i]) continue;
            if (!first) out += ",";
            first = false;
            writeNode(out, n.children[i], 2);
        }
        out += "]";
    }
    out += "}";
}

// The whole snapshot of one completed search depth.
std::string snapshotJson(const SearchResult& r, const TraceNode& root) {
    std::string best = r.best.isNull() ? "" : moveToUci(r.best);
    std::string out = "{\"depth\":" + std::to_string(r.depth) + ",\"score\":" + std::to_string(r.score) +
                      ",\"nodes\":" + std::to_string(r.nodes) + ",\"best\":\"" + best + "\",\"moves\":[";
    for (size_t i = 0; i < root.children.size(); i++) {
        if (i) out += ",";
        writeNode(out, root.children[i], 1);
    }
    return out + "]}";
}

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
// makes the engine weaker: this is how the difficulty levels work). After each completed depth it
// posts the search tree so far to the page. Returns the best move in UCI form ("" if none).
EMSCRIPTEN_KEEPALIVE const char* engine_best_move(int movetimeMs, int maxDepth) {
    ensureInit();
    SearchLimits lim;
    lim.movetimeMs = movetimeMs;
    lim.depth = maxDepth < 1 ? 1 : (maxDepth > 64 ? 64 : maxDepth);
    TraceNode root;
    lim.trace = &root;
    lim.onInfo = [&root](const SearchResult& r, int64_t) {
        const std::string json = snapshotJson(r, root);
        js_post_trace(json.c_str());
    };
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
