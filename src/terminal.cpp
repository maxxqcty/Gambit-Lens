#include "terminal.h"

#include <algorithm>
#include <cctype>
#include <iostream>
#include <sstream>

#include "board.h"
#include "movegen.h"
#include "search.h"

namespace {

const char* HELP =
    "Type a move like e2e4 (e7e8q to promote). Commands: moves, new [white|black], fen <FEN>, help, quit.";

// Prints the end-of-game message; returns true if the game is over.
bool announceResult(Board& board, std::ostream& out) {
    switch (gameResult(board)) {
        case GameResult::ONGOING: return false;
        case GameResult::CHECKMATE:
            out << "Checkmate! " << (board.sideToMove() == WHITE ? "Black" : "White") << " wins.\n";
            break;
        case GameResult::STALEMATE: out << "Stalemate. The game is a draw.\n"; break;
        case GameResult::DRAW_REPETITION: out << "Draw by threefold repetition.\n"; break;
        case GameResult::DRAW_FIFTY: out << "Draw by the fifty-move rule.\n"; break;
        case GameResult::DRAW_MATERIAL: out << "Draw by insufficient material.\n"; break;
    }
    return true;
}

}  // namespace

void terminalLoop(std::istream& in, std::ostream& out, int movetimeMs) {
    Board board;
    Color human = WHITE;
    bool gameOver = false;
    bool needBoard = true;

    out << "ChessEngine. " << HELP << "\n";
    for (;;) {
        if (needBoard) {
            out << "\n" << board.toString();
            gameOver = announceResult(board, out);
            needBoard = false;
        }

        // The engine's turn.
        if (!gameOver && board.sideToMove() != human) {
            SearchLimits lim;
            lim.movetimeMs = movetimeMs;
            SearchResult r = search(board, lim);
            board.makeMove(r.best);
            out << "Engine plays " << moveToUci(r.best) << " (depth " << r.depth << ", score " << r.score
                << ")\n";
            needBoard = true;
            continue;
        }

        out << (board.sideToMove() == WHITE ? "White" : "Black") << " to move> ";
        out.flush();
        std::string line;
        if (!std::getline(in, line)) return;
        std::istringstream ss(line);
        std::string cmd;
        if (!(ss >> cmd)) continue;
        std::transform(cmd.begin(), cmd.end(), cmd.begin(), [](unsigned char c) { return std::tolower(c); });

        if (cmd == "quit" || cmd == "exit") return;
        if (cmd == "help") {
            out << HELP << "\n";
        } else if (cmd == "moves") {
            MoveList list;
            generateMoves(board, list);
            for (int i = 0; i < list.count; i++) out << moveToUci(list.moves[i]) << " ";
            out << "\n";
        } else if (cmd == "new") {
            std::string side;
            ss >> side;
            human = (side == "black") ? BLACK : WHITE;
            board.setFen(Board::START_FEN);
            needBoard = true;
        } else if (cmd == "fen") {
            std::string fen;
            std::getline(ss, fen);
            if (board.setFen(fen)) {
                human = board.sideToMove();  // you play whichever side is to move
                needBoard = true;
            } else {
                out << "Invalid FEN.\n";
            }
        } else if (gameOver) {
            out << "The game is over. Type 'new' to play again or 'quit'.\n";
        } else {
            Move m = parseUciMove(board, cmd);
            if (m.isNull()) {
                out << "Illegal move: " << cmd << ". Type 'moves' to list the legal ones.\n";
            } else {
                board.makeMove(m);
                needBoard = true;
            }
        }
    }
}
