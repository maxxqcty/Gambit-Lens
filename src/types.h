// Basic types shared by every part of the engine.
#pragma once
#include <cstdint>
#include <string>

// A bitboard is a 64-bit number with one bit per square.
// Square 0 = a1, 1 = b1, ... 7 = h1, 8 = a2, ... 63 = h8.
using Bitboard = uint64_t;
using Square = int;
constexpr Square NO_SQUARE = 64;

enum Color : int { WHITE = 0, BLACK = 1 };
inline Color opposite(Color c) { return c == WHITE ? BLACK : WHITE; }

enum PieceType : int { PAWN, KNIGHT, BISHOP, ROOK, QUEEN, KING, NO_PIECE_TYPE };

// Move flag bits.
enum MoveFlags : uint8_t {
    MF_NONE = 0,
    MF_CAPTURE = 1,  // includes en passant
    MF_EP = 2,       // en passant capture
    MF_DOUBLE = 4,   // pawn double push
    MF_CASTLE = 8,   // king moves two squares; rook moves too
};

struct Move {
    uint8_t from = 0;
    uint8_t to = 0;
    uint8_t promo = NO_PIECE_TYPE;  // piece promoted to, or NO_PIECE_TYPE
    uint8_t flags = MF_NONE;

    bool isNull() const { return from == to; }
    bool operator==(const Move& o) const {
        return from == o.from && to == o.to && promo == o.promo;
    }
    bool operator!=(const Move& o) const { return !(*this == o); }
};

// "e2e4", "e7e8q"
std::string moveToUci(Move m);

// Castling rights bits.
enum CastlingRights : int {
    WHITE_OO = 1,
    WHITE_OOO = 2,
    BLACK_OO = 4,
    BLACK_OOO = 8,
};
