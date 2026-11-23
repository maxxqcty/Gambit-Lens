#include "search.h"

#include <chrono>
#include <cstdlib>

#include "eval.h"
#include "movegen.h"
#include "ordering.h"
#include "tt.h"

std::atomic<bool> stopSearch{false};

namespace {

using Clock = std::chrono::steady_clock;

TranspositionTable ttable;  // shared by all searches; sized on first use
constexpr int TT_DEFAULT_MB = 16;

// Mate scores count plies from the ROOT (MATE - ply). A table entry may be reused at a
// different ply, so it stores the distance from the entry's own position instead.
constexpr int MATE_BOUND = MATE - 1000;
int toTT(int score, int ply) {
    if (score >= MATE_BOUND) return score + ply;
    if (score <= -MATE_BOUND) return score - ply;
    return score;
}
int fromTT(int score, int ply) {
    if (score >= MATE_BOUND) return score - ply;
    if (score <= -MATE_BOUND) return score + ply;
    return score;
}

struct Searcher {
    Board& b;
    const SearchLimits& limits;
    Clock::time_point start;
    uint64_t nodes = 0;
    bool stopped = false;  // set when time ran out or stop was requested; unwind and discard
    bool mayStop = false;  // depth 1 always completes, so we always have a move to return

    Searcher(Board& board, const SearchLimits& l) : b(board), limits(l), start(Clock::now()) {}

    int64_t elapsedMs() const {
        return std::chrono::duration_cast<std::chrono::milliseconds>(Clock::now() - start).count();
    }

    // Checked every 2048 nodes: cheap enough not to slow the search down.
    void checkStop() {
        if (!mayStop || (nodes & 2047) != 0) return;
        if (stopSearch.load(std::memory_order_relaxed) ||
            (limits.movetimeMs > 0 && elapsedMs() >= limits.movetimeMs))
            stopped = true;
    }

    // Quiescence search: at the depth limit, keep playing captures and promotions until the
    // position is "quiet", so we never score a position in the middle of an exchange
    // (the "horizon effect": e.g. taking a defended pawn with the queen looks free if we stop
    // before the recapture).
    // "Stand pat": the side to move may also decline to capture, so the static score is a floor.
    int quiesce(int alpha, int beta) {
        nodes++;
        checkStop();
        if (stopped) return 0;
        int standPat = evaluate(b);
        if (standPat >= beta) return beta;
        if (standPat > alpha) alpha = standPat;

        MoveList list;
        generateCaptures(b, list);
        if (limits.useOrdering) orderMoves(b, list, Move{});
        for (int i = 0; i < list.count; i++) {
            b.makeMove(list.moves[i]);
            int score = -quiesce(-beta, -alpha);
            b.unmakeMove();
            if (stopped) return 0;
            if (score >= beta) return beta;
            if (score > alpha) alpha = score;
        }
        return alpha;
    }

    // Negamax with alpha-beta pruning.
    //
    // Negamax: a position is worth the NEGATIVE of the best score the opponent can get from it,
    // so one function serves both sides.
    // Alpha-beta: alpha is the best score we are already guaranteed, beta is the best the
    // opponent will allow. If a move scores >= beta the opponent would never let us get here,
    // so the remaining moves can be skipped without changing the answer.
    int alphaBeta(int depth, int alpha, int beta, int ply, TraceNode* node = nullptr) {
        if (depth == 0) {
            if (limits.useQuiescence) return quiesce(alpha, beta);
            nodes++;
            return evaluate(b);
        }
        nodes++;
        checkStop();
        if (stopped) return 0;

        // A position that already occurred in this game or line can be repeated again, so it
        // is scored as a draw. (Checked before the table: the table knows nothing about history.)
        if (b.isRepetition()) return 0;

        // Have we searched this position before, at least this deeply?
        const uint64_t key = b.hash();
        Move ttMove;
        TTEntry entry;
        if (limits.useTT && ttable.probe(key, entry)) {
            ttMove = entry.move;
            if (entry.depth >= depth) {
                int s = fromTT(entry.score, ply);
                if (entry.bound == BOUND_EXACT) {
                    if (node) node->cached = true;
                    return s < alpha ? alpha : (s > beta ? beta : s);
                }
                if (entry.bound == BOUND_LOWER && s >= beta) {
                    if (node) node->cached = true;
                    return beta;
                }
                if (entry.bound == BOUND_UPPER && s <= alpha) {
                    if (node) node->cached = true;
                    return alpha;
                }
            }
        }

        MoveList list;
        generateMoves(b, list);
        if (list.count == 0) return b.inCheck() ? -MATE + ply : 0;  // checkmate or stalemate
        if (b.isFiftyMoveDraw() || b.insufficientMaterial()) return 0;
        if (limits.useOrdering) orderMoves(b, list, ttMove);

        const int originalAlpha = alpha;
        Move bestMove;
        for (int i = 0; i < list.count; i++) {
            TraceNode* child = nullptr;
            if (node && ply < TRACE_MAX_PLY) {
                node->children.emplace_back();
                child = &node->children.back();
                child->move = list.moves[i];
            }
            const uint64_t nodesBefore = nodes;
            b.makeMove(list.moves[i]);
            int score = -alphaBeta(depth - 1, -beta, -alpha, ply + 1, child);
            b.unmakeMove();
            if (stopped) return 0;
            if (child) {
                child->score = score;
                child->nodes = nodes - nodesBefore;
                child->kind = score >= beta ? TraceNode::CUTOFF : (score > alpha ? TraceNode::EXACT : TraceNode::AT_MOST);
            }
            if (score >= beta) {
                if (node) node->skipped = list.count - i - 1;
                if (limits.useTT) ttable.store(key, list.moves[i], toTT(beta, ply), depth, BOUND_LOWER);
                return beta;
            }
            if (score > alpha) {
                alpha = score;
                bestMove = list.moves[i];
            }
        }
        if (limits.useTT)
            ttable.store(key, bestMove, toTT(alpha, ply), depth,
                         alpha > originalAlpha ? BOUND_EXACT : BOUND_UPPER);
        return alpha;
    }

    // Search the root position to a fixed depth. `list` is already ordered; returns false if
    // the search was interrupted (then the partial result must be thrown away).
    bool searchRoot(MoveList& list, int depth, Move& bestMove, int& bestScore, TraceNode* root = nullptr) {
        int alpha = -INF;
        bestMove = list.moves[0];
        for (int i = 0; i < list.count; i++) {
            TraceNode* child = nullptr;
            if (root) {
                root->children.emplace_back();
                child = &root->children.back();
                child->move = list.moves[i];
            }
            const uint64_t nodesBefore = nodes;
            b.makeMove(list.moves[i]);
            int score = -alphaBeta(depth - 1, -INF, -alpha, 1, child);
            b.unmakeMove();
            if (stopped) return false;
            if (child) {
                child->score = score;
                child->nodes = nodes - nodesBefore;
                child->kind = score > alpha ? TraceNode::EXACT : TraceNode::AT_MOST;
            }
            if (score > alpha) {
                alpha = score;
                bestMove = list.moves[i];
            }
        }
        bestScore = alpha;
        return true;
    }
};

}  // namespace

void searchClearTT() { ttable.clear(); }

void searchSetHashMB(int megabytes) { ttable.resize(static_cast<size_t>(megabytes < 1 ? 1 : megabytes)); }

SearchResult search(Board& board, const SearchLimits& limits) {
    stopSearch = false;
    if (limits.useTT && ttable.empty()) ttable.resize(TT_DEFAULT_MB);
    SearchResult result;
    MoveList list;
    generateMoves(board, list);
    if (list.count == 0) {
        result.score = board.inCheck() ? -MATE : 0;
        return result;
    }

    Searcher s(board, limits);
    result.best = list.moves[0];

    // Iterative deepening: search depth 1, then 2, then 3, ... Each pass is cheap compared to
    // the next, and the previous best move is tried first, which makes the deeper pass faster.
    // It also means that when time runs out we can return the best move of the last COMPLETED depth.
    for (int depth = 1; depth <= limits.depth; depth++) {
        s.mayStop = depth > 1;
        if (limits.useOrdering) orderMoves(board, list, result.best);
        Move best;
        int score;
        TraceNode iterationTrace;  // this depth's tree; kept only if the depth completes
        if (!s.searchRoot(list, depth, best, score, limits.trace ? &iterationTrace : nullptr))
            break;  // interrupted: keep the previous depth
        if (limits.trace) *limits.trace = std::move(iterationTrace);
        result.best = best;
        result.score = score;
        result.depth = depth;
        result.nodes = s.nodes;
        if (limits.onInfo) limits.onInfo(result, s.elapsedMs());

        // A forced mate within the searched depth cannot be improved on.
        if (MATE - std::abs(score) <= depth) break;
        // The next depth costs several times this one; do not start it if over half the time is gone.
        if (limits.movetimeMs > 0 && s.elapsedMs() * 2 > limits.movetimeMs) break;
    }
    result.nodes = s.nodes;
    return result;
}
