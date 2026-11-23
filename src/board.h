// The chess position: where every piece is, whose turn it is, and the
// bookkeeping needed for the special rules (castling, en passant, 50-move rule).
#pragma once
#include <string>
#include <vector>

#include "types.h"

class Board {
public:
    static const char* const START_FEN;

    Board();

    // Load a position from FEN. Returns false (and leaves the board unchanged) if malformed.
    bool setFen(const std::string& fen);
    std::string toFen() const;
    std::string toString() const;  // ASCII diagram for the terminal

    Color sideToMove() const { return stm_; }
    Bitboard pieces(Color c, PieceType pt) const { return pieces_[c][pt]; }
    Bitboard occupiedBy(Color c) const { return occ_[c]; }
    Bitboard occupied() const { return occ_[WHITE] | occ_[BLACK]; }
    PieceType pieceTypeAt(Square s) const { return mailbox_[s]; }
    Square kingSquare(Color c) const;
    int castlingRights() const { return castling_; }
    Square epSquare() const { return ep_; }
    int halfmoveClock() const { return halfmove_; }
    int fullmoveNumber() const { return fullmove_; }
    uint64_t hash() const { return key_; }

    // Play a move. The move must be legal (or at least pseudo-legal) in this position.
    // Castling, en passant and double pushes are recognised from the board itself,
    // so callers only need from / to / promo.
    void makeMove(Move m);
    void unmakeMove();  // undo the last makeMove

    bool squareAttacked(Square s, Color by) const;
    bool inCheck() const { return squareAttacked(kingSquare(stm_), opposite(stm_)); }

    // Draw rules.
    // How many EARLIER times the current position (same side to move, castling, en passant) has
    // occurred since the last pawn move or capture. 1 = second occurrence; 2 = threefold repetition.
    int repetitionCount() const;
    bool isRepetition() const { return repetitionCount() >= 1; }
    bool isFiftyMoveDraw() const { return halfmove_ >= 100; }
    // Neither side can possibly checkmate: K v K, K+minor v K, or only same-coloured bishops.
    bool insufficientMaterial() const;

    // Number of moves made since setFen (for repetition detection).
    int plyCount() const { return static_cast<int>(history_.size()); }
    // Hash of the position `back` moves ago (0 = current position).
    uint64_t hashBack(int back) const;

private:
    struct EmptyTag {};
    explicit Board(EmptyTag);  // empty board with no pieces (used while parsing FEN)

    struct Undo {
        Move move;
        PieceType captured;
        Square captureSquare;
        int castling;
        Square ep;
        int halfmove;
        uint64_t key;
    };

    void clear();
    void putPiece(Color c, PieceType pt, Square s);
    void removePiece(Color c, PieceType pt, Square s);
    uint64_t computeKey() const;

    Bitboard pieces_[2][6];
    Bitboard occ_[2];
    PieceType mailbox_[64];
    Color stm_;
    int castling_;
    Square ep_;
    int halfmove_;
    int fullmove_;
    uint64_t key_;
    std::vector<Undo> history_;
    std::vector<uint64_t> keyHistory_;  // keys of all earlier positions
};
