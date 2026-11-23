#include "board.h"

#include <cctype>
#include <cstring>
#include <sstream>

#include "bitboard.h"

const char* const Board::START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

namespace {

// Zobrist hashing: every (piece, square), castling-rights set, en-passant file and
// side-to-move gets a fixed random number; a position's hash is the XOR of the
// numbers for what is on the board. XOR makes updating after a move cheap.
struct Zobrist {
    uint64_t piece[2][6][64];
    uint64_t castling[16];
    uint64_t epFile[8];
    uint64_t side;

    Zobrist() {
        uint64_t state = 0x9E3779B97F4A7C15ULL;  // fixed seed: hashes are reproducible
        auto next = [&state]() {
            state ^= state << 13;
            state ^= state >> 7;
            state ^= state << 17;
            return state;
        };
        for (auto& c : piece)
            for (auto& p : c)
                for (auto& s : p) s = next();
        for (auto& c : castling) c = next();
        for (auto& e : epFile) e = next();
        side = next();
    }
};
const Zobrist Z;

// When a piece moves from or to a square, castling rights are ANDed with this mask.
struct CastleMasks {
    int mask[64];
    CastleMasks() {
        for (int& m : mask) m = 15;
        mask[4] = 15 & ~(WHITE_OO | WHITE_OOO);   // e1
        mask[0] = 15 & ~WHITE_OOO;                // a1
        mask[7] = 15 & ~WHITE_OO;                 // h1
        mask[60] = 15 & ~(BLACK_OO | BLACK_OOO);  // e8
        mask[56] = 15 & ~BLACK_OOO;               // a8
        mask[63] = 15 & ~BLACK_OO;                // h8
    }
};
const CastleMasks CM;

const char PIECE_CHARS[] = "pnbrqk";

}  // namespace

Board::Board() {
    clear();
    setFen(START_FEN);
}

Board::Board(EmptyTag) { clear(); }

void Board::clear() {
    for (auto& c : pieces_)
        for (Bitboard& b : c) b = 0;
    occ_[WHITE] = occ_[BLACK] = 0;
    for (PieceType& p : mailbox_) p = NO_PIECE_TYPE;
    stm_ = WHITE;
    castling_ = 0;
    ep_ = NO_SQUARE;
    halfmove_ = 0;
    fullmove_ = 1;
    key_ = 0;
    history_.clear();
    keyHistory_.clear();
}

void Board::putPiece(Color c, PieceType pt, Square s) {
    pieces_[c][pt] |= squareBb(s);
    occ_[c] |= squareBb(s);
    mailbox_[s] = pt;
    key_ ^= Z.piece[c][pt][s];
}

void Board::removePiece(Color c, PieceType pt, Square s) {
    pieces_[c][pt] &= ~squareBb(s);
    occ_[c] &= ~squareBb(s);
    mailbox_[s] = NO_PIECE_TYPE;
    key_ ^= Z.piece[c][pt][s];
}

Square Board::kingSquare(Color c) const { return lsb(pieces_[c][KING]); }

uint64_t Board::computeKey() const {
    uint64_t k = 0;
    for (int c = 0; c < 2; c++)
        for (int pt = 0; pt < 6; pt++) {
            Bitboard b = pieces_[c][pt];
            while (b) k ^= Z.piece[c][pt][popLsb(b)];
        }
    k ^= Z.castling[castling_];
    if (ep_ != NO_SQUARE) k ^= Z.epFile[ep_ & 7];
    if (stm_ == BLACK) k ^= Z.side;
    return k;
}

bool Board::setFen(const std::string& fen) {
    std::istringstream in(fen);
    std::string placement, side, castle, ep;
    int halfmove = 0, fullmove = 1;
    if (!(in >> placement >> side)) return false;
    if (!(in >> castle)) castle = "-";
    if (!(in >> ep)) ep = "-";
    if (in >> halfmove) {
        if (!(in >> fullmove)) fullmove = 1;
    } else {
        halfmove = 0;
    }
    if (halfmove < 0 || fullmove < 1) return false;

    Board tmp{EmptyTag{}};

    // 1. Piece placement, rank 8 first.
    int rank = 7, file = 0;
    for (char ch : placement) {
        if (ch == '/') {
            if (file != 8 || rank == 0) return false;
            rank--;
            file = 0;
        } else if (ch >= '1' && ch <= '8') {
            file += ch - '0';
            if (file > 8) return false;
        } else {
            const char* p = std::strchr(PIECE_CHARS, std::tolower(static_cast<unsigned char>(ch)));
            if (!p || *p == '\0' || file >= 8) return false;
            PieceType pt = static_cast<PieceType>(p - PIECE_CHARS);
            Color c = std::isupper(static_cast<unsigned char>(ch)) ? WHITE : BLACK;
            if (pt == PAWN && (rank == 0 || rank == 7)) return false;
            tmp.putPiece(c, pt, rank * 8 + file);
            file++;
        }
    }
    if (rank != 0 || file != 8) return false;
    if (popcount(tmp.pieces_[WHITE][KING]) != 1 || popcount(tmp.pieces_[BLACK][KING]) != 1)
        return false;

    // 2. Side to move.
    if (side == "w") tmp.stm_ = WHITE;
    else if (side == "b") tmp.stm_ = BLACK;
    else return false;

    // 3. Castling rights.
    if (castle != "-") {
        for (char ch : castle) {
            switch (ch) {
                case 'K': tmp.castling_ |= WHITE_OO; break;
                case 'Q': tmp.castling_ |= WHITE_OOO; break;
                case 'k': tmp.castling_ |= BLACK_OO; break;
                case 'q': tmp.castling_ |= BLACK_OOO; break;
                default: return false;
            }
        }
    }

    // 4. En passant square.
    if (ep != "-") {
        if (ep.size() != 2 || ep[0] < 'a' || ep[0] > 'h') return false;
        int r = ep[1] - '1';
        // Must be rank 6 when White is to move, rank 3 when Black is to move.
        if (r != (tmp.stm_ == WHITE ? 5 : 2)) return false;
        tmp.ep_ = r * 8 + (ep[0] - 'a');
    }

    tmp.halfmove_ = halfmove;
    tmp.fullmove_ = fullmove;
    tmp.key_ = 0;
    tmp.key_ = tmp.computeKey();

    *this = tmp;
    return true;
}

std::string Board::toFen() const {
    std::string s;
    for (int rank = 7; rank >= 0; rank--) {
        int empty = 0;
        for (int file = 0; file < 8; file++) {
            Square sq = rank * 8 + file;
            PieceType pt = mailbox_[sq];
            if (pt == NO_PIECE_TYPE) {
                empty++;
                continue;
            }
            if (empty) s += static_cast<char>('0' + empty), empty = 0;
            char ch = PIECE_CHARS[pt];
            s += (occ_[WHITE] & squareBb(sq)) ? static_cast<char>(std::toupper(ch)) : ch;
        }
        if (empty) s += static_cast<char>('0' + empty);
        if (rank) s += '/';
    }
    s += stm_ == WHITE ? " w " : " b ";
    if (castling_ == 0) s += '-';
    if (castling_ & WHITE_OO) s += 'K';
    if (castling_ & WHITE_OOO) s += 'Q';
    if (castling_ & BLACK_OO) s += 'k';
    if (castling_ & BLACK_OOO) s += 'q';
    s += ' ';
    s += ep_ == NO_SQUARE ? "-" : squareName(ep_);
    s += ' ' + std::to_string(halfmove_) + ' ' + std::to_string(fullmove_);
    return s;
}

std::string Board::toString() const {
    std::string s;
    for (int rank = 7; rank >= 0; rank--) {
        s += static_cast<char>('1' + rank);
        s += "  ";
        for (int file = 0; file < 8; file++) {
            Square sq = rank * 8 + file;
            PieceType pt = mailbox_[sq];
            char ch = '.';
            if (pt != NO_PIECE_TYPE) {
                ch = PIECE_CHARS[pt];
                if (occ_[WHITE] & squareBb(sq)) ch = static_cast<char>(std::toupper(ch));
            }
            s += ch;
            s += ' ';
        }
        s += '\n';
    }
    s += "\n   a b c d e f g h\n";
    return s;
}

bool Board::squareAttacked(Square s, Color by) const {
    // A pawn of colour `by` attacks s if a pawn of the OTHER colour standing on s would attack it.
    if (pawnAttacks[opposite(by)][s] & pieces_[by][PAWN]) return true;
    if (knightAttacks[s] & pieces_[by][KNIGHT]) return true;
    if (kingAttacks[s] & pieces_[by][KING]) return true;
    Bitboard occ = occupied();
    if (bishopAttacks(s, occ) & (pieces_[by][BISHOP] | pieces_[by][QUEEN])) return true;
    if (rookAttacks(s, occ) & (pieces_[by][ROOK] | pieces_[by][QUEEN])) return true;
    return false;
}

uint64_t Board::hashBack(int back) const {
    if (back == 0) return key_;
    int idx = static_cast<int>(keyHistory_.size()) - back;
    return idx >= 0 ? keyHistory_[idx] : 0;
}

int Board::repetitionCount() const {
    // Positions can only repeat since the last irreversible move (pawn move or capture), and
    // only after an even number of plies (same side to move).
    int count = 0;
    const int size = static_cast<int>(keyHistory_.size());
    for (int back = 2; back <= halfmove_ && back <= size; back += 2)
        if (keyHistory_[size - back] == key_) count++;
    return count;
}

bool Board::insufficientMaterial() const {
    Bitboard heavy = 0;
    for (int c = 0; c < 2; c++) heavy |= pieces_[c][PAWN] | pieces_[c][ROOK] | pieces_[c][QUEEN];
    if (heavy) return false;
    const int knights = popcount(pieces_[WHITE][KNIGHT] | pieces_[BLACK][KNIGHT]);
    const Bitboard bishops = pieces_[WHITE][BISHOP] | pieces_[BLACK][BISHOP];
    if (knights + popcount(bishops) <= 1) return true;
    if (knights == 0) {
        const Bitboard darkSquares = 0xAA55AA55AA55AA55ULL;  // a1 is dark
        return (bishops & darkSquares) == 0 || (bishops & ~darkSquares) == 0;
    }
    return false;
}

void Board::makeMove(Move m) {
    const Color us = stm_, them = opposite(us);
    const PieceType pt = mailbox_[m.from];

    Undo u;
    u.move = m;
    u.captured = NO_PIECE_TYPE;
    u.captureSquare = NO_SQUARE;
    u.castling = castling_;
    u.ep = ep_;
    u.halfmove = halfmove_;
    u.key = key_;
    history_.push_back(u);
    keyHistory_.push_back(key_);

    // Clear the old en-passant square and castling rights from the hash (re-added below).
    if (ep_ != NO_SQUARE) key_ ^= Z.epFile[ep_ & 7];
    key_ ^= Z.castling[castling_];

    // Captures. En passant: a pawn moves diagonally onto an empty square.
    Undo& rec = history_.back();
    if (mailbox_[m.to] != NO_PIECE_TYPE) {
        rec.captured = mailbox_[m.to];
        rec.captureSquare = m.to;
    } else if (pt == PAWN && ((m.from ^ m.to) & 7)) {
        rec.captured = PAWN;
        rec.captureSquare = us == WHITE ? m.to - 8 : m.to + 8;
    }
    if (rec.captured != NO_PIECE_TYPE) removePiece(them, rec.captured, rec.captureSquare);

    // Move the piece (promoting if asked to).
    removePiece(us, pt, m.from);
    putPiece(us, m.promo != NO_PIECE_TYPE ? static_cast<PieceType>(m.promo) : pt, m.to);

    // Castling: the king moved two files, so bring the rook across.
    if (pt == KING && (m.to - m.from == 2 || m.from - m.to == 2)) {
        Square rookFrom, rookTo;
        if (m.to > m.from) rookFrom = m.from + 3, rookTo = m.from + 1;  // king side
        else rookFrom = m.from - 4, rookTo = m.from - 1;                // queen side
        removePiece(us, ROOK, rookFrom);
        putPiece(us, ROOK, rookTo);
    }

    // En-passant square after a double pawn push.
    ep_ = NO_SQUARE;
    if (pt == PAWN && (m.to - m.from == 16 || m.from - m.to == 16)) ep_ = (m.from + m.to) / 2;

    castling_ &= CM.mask[m.from] & CM.mask[m.to];

    halfmove_ = (pt == PAWN || rec.captured != NO_PIECE_TYPE) ? 0 : halfmove_ + 1;
    if (us == BLACK) fullmove_++;
    stm_ = them;

    key_ ^= Z.castling[castling_];
    if (ep_ != NO_SQUARE) key_ ^= Z.epFile[ep_ & 7];
    key_ ^= Z.side;
}

void Board::unmakeMove() {
    const Undo u = history_.back();
    history_.pop_back();
    keyHistory_.pop_back();

    const Color them = stm_, us = opposite(stm_);  // stm_ is currently the opponent of the mover
    const Move m = u.move;
    const bool promoted = m.promo != NO_PIECE_TYPE;
    const PieceType movedNow = mailbox_[m.to];
    const PieceType original = promoted ? PAWN : movedNow;

    removePiece(us, movedNow, m.to);
    putPiece(us, original, m.from);

    if (u.captured != NO_PIECE_TYPE) putPiece(them, u.captured, u.captureSquare);

    if (original == KING && (m.to - m.from == 2 || m.from - m.to == 2)) {
        Square rookFrom, rookTo;
        if (m.to > m.from) rookFrom = m.from + 3, rookTo = m.from + 1;
        else rookFrom = m.from - 4, rookTo = m.from - 1;
        removePiece(us, ROOK, rookTo);
        putPiece(us, ROOK, rookFrom);
    }

    castling_ = u.castling;
    ep_ = u.ep;
    halfmove_ = u.halfmove;
    if (us == BLACK) fullmove_--;
    stm_ = us;
    key_ = u.key;
}
