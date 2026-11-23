#include "uci.h"

#include <algorithm>
#include <atomic>
#include <chrono>
#include <cstdlib>
#include <iostream>
#include <mutex>
#include <sstream>
#include <thread>
#include <vector>

#include "board.h"
#include "movegen.h"
#include "search.h"

namespace {

// Mate scores are reported as "mate N" (N in full moves, negative when we are being mated).
std::string scoreText(int score) {
    if (score >= MATE - 1000) return "mate " + std::to_string((MATE - score + 1) / 2);
    if (score <= -MATE + 1000) return "mate -" + std::to_string((MATE + score + 1) / 2);
    return "cp " + std::to_string(score);
}

// How long to think when the GUI gives us clock times instead of a fixed move time.
int64_t timeBudgetMs(int64_t timeLeft, int64_t increment, int movesToGo) {
    int64_t horizon = movesToGo > 0 ? std::min(movesToGo, 40) : 30;  // expect about this many more moves
    int64_t budget = timeLeft / horizon + increment / 2;
    int64_t cap = timeLeft > 100 ? timeLeft - 50 : timeLeft / 2;  // never flag ourselves
    return std::max<int64_t>(5, std::min(budget, cap));
}

// One-word name of a game state; used by the (non-standard) "gameresult" command that the
// self-play tool uses as referee.
const char* resultName(GameResult r) {
    switch (r) {
        case GameResult::ONGOING: return "ongoing";
        case GameResult::CHECKMATE: return "checkmate";
        case GameResult::STALEMATE: return "stalemate";
        case GameResult::DRAW_REPETITION: return "repetition";
        case GameResult::DRAW_FIFTY: return "fifty";
        case GameResult::DRAW_MATERIAL: return "material";
    }
    return "ongoing";
}

class UciEngine {
public:
    UciEngine(std::istream& in, std::ostream& out) : in_(in), out_(out) {}

    void run() {
        std::string line;
        while (std::getline(in_, line)) {
            std::istringstream ss(line);
            std::string cmd;
            ss >> cmd;
            if (cmd == "uci") {
                say("id name ChessEngine 1.0");
                say("id author enolpeaxlian120");
                say("option name Hash type spin default 16 min 1 max 1024");
                // Switches for the search improvements, so one build can play an older "version" of itself.
                say("option name Ordering type check default true");
                say("option name Quiescence type check default true");
                say("option name TT type check default true");
                say("uciok");
            } else if (cmd == "isready") {
                say("readyok");
            } else if (cmd == "ucinewgame") {
                stopAndJoin();
                searchClearTT();
                board_.setFen(Board::START_FEN);
            } else if (cmd == "setoption") {
                setOption(ss);
            } else if (cmd == "position") {
                stopAndJoin();
                setPosition(ss);
            } else if (cmd == "go") {
                stopAndJoin();
                go(ss);
            } else if (cmd == "gameresult") {
                say(std::string("gameresult ") + resultName(gameResult(board_)));
            } else if (cmd == "stop") {
                stopAndJoin();
            } else if (cmd == "quit") {
                break;
            }
            // Anything else (including "ponderhit", "debug", unknown words) is ignored, as UCI asks.
        }
        // End of input. "go infinite" would never finish by itself; anything else may complete.
        if (infinite_) stopAndJoin();
        else join();
    }

private:
    void say(const std::string& s) {
        std::lock_guard<std::mutex> lock(outMutex_);
        out_ << s << "\n";
        out_.flush();
    }

    void join() {
        if (worker_.joinable()) worker_.join();
    }

    // The worker clears stopSearch when a search starts, so a "stop" that arrives just before
    // that moment could be lost. Keep asking until the worker reports it has finished.
    void stopAndJoin() {
        while (worker_.joinable() && !searchDone_) {
            stopSearch = true;
            std::this_thread::sleep_for(std::chrono::milliseconds(1));
        }
        join();
        infinite_ = false;
    }

    void setOption(std::istringstream& ss) {
        std::string word, name, value;
        ss >> word;  // "name"
        while (ss >> word && word != "value") name += (name.empty() ? "" : " ") + word;
        ss >> value;
        const bool on = value != "false";
        if (name == "Hash") {
            int mb = std::atoi(value.c_str());
            if (mb >= 1 && mb <= 1024) searchSetHashMB(mb);
        } else if (name == "Ordering") {
            useOrdering_ = on;
        } else if (name == "Quiescence") {
            useQuiescence_ = on;
        } else if (name == "TT") {
            useTT_ = on;
        }
    }

    void setPosition(std::istringstream& ss) {
        std::vector<std::string> tokens;
        std::string t;
        while (ss >> t) tokens.push_back(t);

        size_t i = 0;
        std::string fen;
        if (i < tokens.size() && tokens[i] == "startpos") {
            fen = Board::START_FEN;
            i++;
        } else if (i < tokens.size() && tokens[i] == "fen") {
            i++;
            while (i < tokens.size() && tokens[i] != "moves") fen += (fen.empty() ? "" : " ") + tokens[i++];
        } else {
            say("info string position: expected startpos or fen");
            return;
        }

        Board next;
        if (!next.setFen(fen)) {
            say("info string invalid FEN: " + fen);
            return;
        }
        if (i < tokens.size() && tokens[i] == "moves") {
            for (i++; i < tokens.size(); i++) {
                Move m = parseUciMove(next, tokens[i]);
                if (m.isNull()) {
                    say("info string illegal move ignored: " + tokens[i]);
                    break;
                }
                next.makeMove(m);
            }
        }
        board_ = next;
    }

    void go(std::istringstream& ss) {
        SearchLimits lim;
        lim.useOrdering = useOrdering_;
        lim.useQuiescence = useQuiescence_;
        lim.useTT = useTT_;
        int64_t wtime = -1, btime = -1, winc = 0, binc = 0, movetime = 0;
        int movestogo = 0;
        bool haveDepth = false, infiniteFlag = false;
        std::string word;
        while (ss >> word) {
            if (word == "depth") { ss >> lim.depth; haveDepth = true; }
            else if (word == "movetime") ss >> movetime;
            else if (word == "wtime") ss >> wtime;
            else if (word == "btime") ss >> btime;
            else if (word == "winc") ss >> winc;
            else if (word == "binc") ss >> binc;
            else if (word == "movestogo") ss >> movestogo;
            else if (word == "infinite") infiniteFlag = true;
        }
        lim.depth = std::max(1, std::min(lim.depth, 64));

        const bool whiteToMove = board_.sideToMove() == WHITE;
        const int64_t myTime = whiteToMove ? wtime : btime;
        const int64_t myInc = whiteToMove ? winc : binc;
        if (movetime > 0) lim.movetimeMs = movetime;
        else if (myTime >= 0) lim.movetimeMs = timeBudgetMs(myTime, myInc, movestogo);
        else if (!haveDepth) infiniteFlag = true;  // plain "go" or "go infinite": run until "stop"
        infinite_ = infiniteFlag && lim.movetimeMs == 0 && !haveDepth;

        lim.onInfo = [this](const SearchResult& r, int64_t ms) {
            std::ostringstream info;
            info << "info depth " << r.depth << " score " << scoreText(r.score) << " nodes " << r.nodes
                 << " time " << ms << " nps " << (ms > 0 ? r.nodes * 1000 / static_cast<uint64_t>(ms) : r.nodes)
                 << " pv " << moveToUci(r.best);
            say(info.str());
        };

        searchDone_ = false;
        Board copy = board_;  // the worker owns its own board
        worker_ = std::thread([this, copy, lim]() mutable {
            SearchResult r = search(copy, lim);
            say("bestmove " + (r.best.isNull() ? std::string("0000") : moveToUci(r.best)));
            searchDone_ = true;
        });
    }

    std::istream& in_;
    std::ostream& out_;
    std::mutex outMutex_;
    Board board_;
    std::thread worker_;
    std::atomic<bool> searchDone_{true};
    bool infinite_ = false;
    bool useOrdering_ = true, useQuiescence_ = true, useTT_ = true;
};

}  // namespace

void uciLoop(std::istream& in, std::ostream& out) {
    UciEngine engine(in, out);
    engine.run();
}
