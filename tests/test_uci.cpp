#include <chrono>
#include <sstream>

#include "board.h"
#include "movegen.h"
#include "terminal.h"
#include "test.h"
#include "uci.h"

static std::string runUci(const std::string& input) {
    std::istringstream in(input);
    std::ostringstream out;
    uciLoop(in, out);
    return out.str();
}

static bool contains(const std::string& text, const std::string& what) {
    return text.find(what) != std::string::npos;
}

// The move named on the "bestmove" line, or "" if there is none.
static std::string bestmoveOf(const std::string& output) {
    size_t p = output.rfind("bestmove ");
    if (p == std::string::npos) return "";
    std::istringstream line(output.substr(p + 9));
    std::string mv;
    line >> mv;
    return mv;
}

TEST(uci_handshake) {
    std::string out = runUci("uci\nisready\n");
    CHECK(contains(out, "id name"));
    CHECK(contains(out, "uciok"));
    CHECK(contains(out, "option name Hash"));
    CHECK(contains(out, "readyok"));
}

TEST(uci_bestmove_is_legal_after_a_move_list) {
    std::string out = runUci("position startpos moves e2e4 e7e5 g1f3\ngo depth 3\n");
    Board b;
    for (const char* m : {"e2e4", "e7e5", "g1f3"}) b.makeMove(parseUciMove(b, m));
    CHECK(contains(out, "info depth 3"));
    CHECK(!parseUciMove(b, bestmoveOf(out)).isNull());
}

TEST(uci_handles_castling_and_promotion_in_move_lists) {
    const char* fen = "r3k2r/8/8/8/8/8/6p1/R3K2R w KQkq - 0 1";
    std::string out = runUci(std::string("position fen ") + fen + " moves e1c1 g2h1q\ngo depth 2\n");
    Board b;
    b.setFen(fen);
    for (const char* m : {"e1c1", "g2h1q"}) {
        Move mv = parseUciMove(b, m);
        CHECK(!mv.isNull());
        b.makeMove(mv);
    }
    CHECK(!parseUciMove(b, bestmoveOf(out)).isNull());
}

TEST(uci_ignores_unknown_commands_and_bad_input) {
    std::string out = runUci("foobar baz\nposition fen garbage\nposition startpos moves e2e5\nisready\n");
    CHECK(contains(out, "readyok"));
}

TEST(uci_go_movetime_returns_in_time) {
    auto t0 = std::chrono::steady_clock::now();
    std::string out = runUci("position startpos\ngo movetime 100\n");
    auto ms = std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::steady_clock::now() - t0).count();
    CHECK(ms < 250);
    Board b;
    CHECK(!parseUciMove(b, bestmoveOf(out)).isNull());
}

TEST(uci_go_with_clock_times_returns_a_move_quickly) {
    auto t0 = std::chrono::steady_clock::now();
    std::string out = runUci("position startpos\ngo wtime 3000 btime 3000 winc 0 binc 0\n");
    auto ms = std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::steady_clock::now() - t0).count();
    CHECK(ms < 1000);
    Board b;
    CHECK(!parseUciMove(b, bestmoveOf(out)).isNull());
}

TEST(uci_go_infinite_stops_at_end_of_input) {
    auto t0 = std::chrono::steady_clock::now();
    std::string out = runUci("position startpos\ngo infinite\n");
    auto ms = std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::steady_clock::now() - t0).count();
    CHECK(ms < 2000);
    Board b;
    CHECK(!parseUciMove(b, bestmoveOf(out)).isNull());
}

TEST(uci_reports_mate_scores) {
    std::string out = runUci("position fen 6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1\ngo depth 3\n");
    CHECK(contains(out, "score mate 1"));
    CHECK_EQ(bestmoveOf(out), std::string("a1a8"));
}

TEST(uci_newgame_and_hash_option_do_not_crash) {
    std::string out = runUci("ucinewgame\nsetoption name Hash value 32\nisready\nposition startpos\ngo depth 2\n");
    CHECK(contains(out, "readyok"));
    CHECK(!bestmoveOf(out).empty());
}

TEST(uci_no_legal_moves_gives_null_bestmove) {
    std::string out = runUci("position fen 7k/5Q2/6K1/8/8/8/8/8 b - - 0 1\ngo depth 2\n");
    CHECK_EQ(bestmoveOf(out), std::string("0000"));
}

static std::string runTerminal(const std::string& input) {
    std::istringstream in(input);
    std::ostringstream out;
    terminalLoop(in, out, 50);
    return out.str();
}

TEST(terminal_rejects_illegal_moves_and_plays_legal_ones) {
    std::string out = runTerminal("e2e5\nnonsense\ne2e4\nquit\n");
    CHECK(contains(out, "Illegal move: e2e5"));
    CHECK(contains(out, "Illegal move: nonsense"));
    CHECK(contains(out, "Engine plays"));
}

TEST(terminal_announces_checkmate) {
    std::string out = runTerminal("fen 6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1\na1a8\nquit\n");
    CHECK(contains(out, "Checkmate"));
    CHECK(contains(out, "White wins"));
}

TEST(terminal_announces_stalemate_and_draws) {
    CHECK(contains(runTerminal("fen 7k/8/5K2/8/8/8/6Q1/8 w - - 0 1\ng2g6\nquit\n"), "Stalemate"));
    CHECK(contains(runTerminal("fen 4k3/8/8/8/8/8/3p4/4K3 w - - 0 1\ne1d2\nquit\n"), "insufficient material"));
}

TEST(uci_feature_options_switch_search_improvements_off) {
    // Qxd5?? loses the queen to exd5. Only quiescence search sees that at depth 1.
    const char* pos = "position fen 4k3/8/4p3/3p4/8/8/8/3QK3 w - - 0 1\n";
    std::string on = runUci(std::string(pos) + "go depth 1\n");
    std::string off = runUci(std::string("setoption name Quiescence value false\n") + pos + "go depth 1\n");
    CHECK(bestmoveOf(on) != "d1d5");
    CHECK_EQ(bestmoveOf(off), std::string("d1d5"));
    std::string out = runUci("uci\n");
    CHECK(contains(out, "option name Ordering type check"));
    CHECK(contains(out, "option name Quiescence type check"));
    CHECK(contains(out, "option name TT type check"));
}

TEST(uci_gameresult_command_reports_the_state_of_the_game) {
    CHECK(contains(runUci("position startpos\ngameresult\n"), "gameresult ongoing"));
    CHECK(contains(runUci("position fen R5k1/5ppp/8/8/8/8/8/6K1 b - - 0 1\ngameresult\n"), "gameresult checkmate"));
    CHECK(contains(runUci("position fen 7k/5Q2/6K1/8/8/8/8/8 b - - 0 1\ngameresult\n"), "gameresult stalemate"));
    CHECK(contains(runUci("position fen 4k3/8/8/8/8/8/8/4K3 w - - 0 1\ngameresult\n"), "gameresult material"));
    CHECK(contains(runUci("position fen 4k3/8/8/8/8/8/8/R3K3 w - - 100 80\ngameresult\n"), "gameresult fifty"));
    CHECK(contains(runUci("position startpos moves g1f3 g8f6 f3g1 f6g8 g1f3 g8f6 f3g1 f6g8\ngameresult\n"),
                   "gameresult repetition"));
}
