#include "movegen.h"

#include "bitboard.h"

namespace {

void addMove(MoveList& list, Square from, Square to, uint8_t flags, uint8_t promo = NO_PIECE_TYPE) {
    Move m;
    m.from = static_cast<uint8_t>(from);
    m.to = static_cast<uint8_t>(to);
    m.promo = promo;
    m.flags = flags;
    list.add(m);
}

void addPromotions(MoveList& list, Square from, Square to, uint8_t flags) {
    for (PieceType p : {QUEEN, ROOK, BISHOP, KNIGHT}) addMove(list, from, to, flags, p);
}

// Pseudo-legal: obeys how pieces move, but may leave our own king in check.
// If capturesOnly, only captures and promotions are produced.
void generatePseudoLegal(const Board& b, MoveList& list, bool capturesOnly) {
    const Color us = b.sideToMove(), them = opposite(us);
    const Bitboard own = b.occupiedBy(us), enemy = b.occupiedBy(them), occ = b.occupied();
    const int up = us == WHITE ? 8 : -8;
    const int startRank = us == WHITE ? 1 : 6;
    const int promoRank = us == WHITE ? 7 : 0;

    // Pawns
    Bitboard pawns = b.pieces(us, PAWN);
    while (pawns) {
        Square from = popLsb(pawns);
        Square one = from + up;
        if (!(occ & squareBb(one))) {
            if ((one >> 3) == promoRank) {
                addPromotions(list, from, one, MF_NONE);
            } else if (!capturesOnly) {
                addMove(list, from, one, MF_NONE);
                Square two = one + up;
                if ((from >> 3) == startRank && !(occ & squareBb(two)))
                    addMove(list, from, two, MF_DOUBLE);
            }
        }
        Bitboard caps = pawnAttacks[us][from] & enemy;
        while (caps) {
            Square to = popLsb(caps);
            if ((to >> 3) == promoRank) addPromotions(list, from, to, MF_CAPTURE);
            else addMove(list, from, to, MF_CAPTURE);
        }
        if (b.epSquare() != NO_SQUARE && (pawnAttacks[us][from] & squareBb(b.epSquare())))
            addMove(list, from, b.epSquare(), MF_CAPTURE | MF_EP);
    }

    // Knights, bishops, rooks, queens, king: move to any attacked square not holding our piece.
    for (PieceType pt : {KNIGHT, BISHOP, ROOK, QUEEN, KING}) {
        Bitboard pcs = b.pieces(us, pt);
        while (pcs) {
            Square from = popLsb(pcs);
            Bitboard att;
            switch (pt) {
                case KNIGHT: att = knightAttacks[from]; break;
                case BISHOP: att = bishopAttacks(from, occ); break;
                case ROOK: att = rookAttacks(from, occ); break;
                case QUEEN: att = queenAttacks(from, occ); break;
                default: att = kingAttacks[from]; break;
            }
            att &= ~own;
            if (capturesOnly) att &= enemy;
            while (att) {
                Square to = popLsb(att);
                addMove(list, from, to, (enemy & squareBb(to)) ? MF_CAPTURE : MF_NONE);
            }
        }
    }

    // Castling: rights present, king and rook really there, squares between empty,
    // and the king does not start in, pass through, or land in check.
    if (!capturesOnly) {
        const int base = us == WHITE ? 0 : 56;
        const int ooRight = us == WHITE ? WHITE_OO : BLACK_OO;
        const int oooRight = us == WHITE ? WHITE_OOO : BLACK_OOO;
        const bool kingHome = b.pieces(us, KING) & squareBb(base + 4);
        if (kingHome && (b.castlingRights() & ooRight) && (b.pieces(us, ROOK) & squareBb(base + 7)) &&
            !(occ & (squareBb(base + 5) | squareBb(base + 6))) && !b.squareAttacked(base + 4, them) &&
            !b.squareAttacked(base + 5, them) && !b.squareAttacked(base + 6, them))
            addMove(list, base + 4, base + 6, MF_CASTLE);
        if (kingHome && (b.castlingRights() & oooRight) && (b.pieces(us, ROOK) & squareBb(base + 0)) &&
            !(occ & (squareBb(base + 1) | squareBb(base + 2) | squareBb(base + 3))) &&
            !b.squareAttacked(base + 4, them) && !b.squareAttacked(base + 3, them) &&
            !b.squareAttacked(base + 2, them))
            addMove(list, base + 4, base + 2, MF_CASTLE);
    }
}

void filterLegal(Board& b, const MoveList& pseudo, MoveList& out) {
    const Color us = b.sideToMove();
    out.count = 0;
    for (int i = 0; i < pseudo.count; i++) {
        b.makeMove(pseudo.moves[i]);
        if (!b.squareAttacked(b.kingSquare(us), opposite(us))) out.add(pseudo.moves[i]);
        b.unmakeMove();
    }
}

}  // namespace

void generateMoves(Board& board, MoveList& list) {
    MoveList pseudo;
    generatePseudoLegal(board, pseudo, false);
    filterLegal(board, pseudo, list);
}

void generateCaptures(Board& board, MoveList& list) {
    MoveList pseudo;
    generatePseudoLegal(board, pseudo, true);
    filterLegal(board, pseudo, list);
}

Move parseUciMove(Board& board, const std::string& text) {
    if (text.size() < 4 || text.size() > 5) return Move{};
    if (text[0] < 'a' || text[0] > 'h' || text[1] < '1' || text[1] > '8' || text[2] < 'a' ||
        text[2] > 'h' || text[3] < '1' || text[3] > '8')
        return Move{};
    int from = (text[0] - 'a') + 8 * (text[1] - '1');
    int to = (text[2] - 'a') + 8 * (text[3] - '1');
    int promo = NO_PIECE_TYPE;
    if (text.size() == 5) {
        switch (text[4]) {
            case 'n': promo = KNIGHT; break;
            case 'b': promo = BISHOP; break;
            case 'r': promo = ROOK; break;
            case 'q': promo = QUEEN; break;
            default: return Move{};
        }
    }
    MoveList list;
    generateMoves(board, list);
    for (int i = 0; i < list.count; i++) {
        const Move& m = list.moves[i];
        if (m.from == from && m.to == to && m.promo == promo) return m;
    }
    return Move{};
}

GameResult gameResult(Board& board) {
    MoveList list;
    generateMoves(board, list);
    if (list.count == 0) return board.inCheck() ? GameResult::CHECKMATE : GameResult::STALEMATE;
    if (board.insufficientMaterial()) return GameResult::DRAW_MATERIAL;
    if (board.isFiftyMoveDraw()) return GameResult::DRAW_FIFTY;
    if (board.repetitionCount() >= 2) return GameResult::DRAW_REPETITION;
    return GameResult::ONGOING;
}
