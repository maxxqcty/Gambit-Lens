#!/usr/bin/env python3
"""Play two engine configurations against each other over UCI and report the result.

Both sides are the same engine.exe (or two different executables) started with different UCI
options, e.g. baseline = all search improvements off, candidate = everything on.

    python tools/selfplay.py --games 40 --movetime 100 \
        --a-opts Ordering=false,Quiescence=false,TT=false --b-opts ""

Every opening is played twice with colours swapped, so neither side gets the better colour.
A third engine process acts as referee: it knows the rules (checkmate, stalemate,
repetition, fifty-move, insufficient material) through the engine's `gameresult` command.
"""
import argparse
import math
import os
import subprocess
import sys

OPENINGS = [
    "e2e4 e7e5",
    "d2d4 d7d5",
    "c2c4 e7e5 b1c3",
    "g1f3 d7d5 g2g3",
    "e2e4 c7c5 g1f3",
    "d2d4 g8f6 c2c4 e7e6",
    "e2e4 e7e6 d2d4 d7d5",
    "e2e4 c7c6 d2d4 d7d5",
    "d2d4 d7d5 c2c4 e7e6",
    "g1f3 g8f6 c2c4 b7b6",
]


class Engine:
    def __init__(self, exe, options):
        self.proc = subprocess.Popen(
            [os.path.abspath(exe), "--uci"], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL, text=True, bufsize=1)
        self.send("uci")
        self.read_until("uciok")
        for name, value in options.items():
            self.send(f"setoption name {name} value {value}")
        self.send("isready")
        self.read_until("readyok")

    def send(self, line):
        self.proc.stdin.write(line + "\n")
        self.proc.stdin.flush()

    def read_until(self, prefix):
        while True:
            line = self.proc.stdout.readline()
            if not line:
                raise RuntimeError("engine exited unexpectedly")
            if line.startswith(prefix):
                return line.strip()

    def new_game(self):
        self.send("ucinewgame")
        self.send("isready")
        self.read_until("readyok")

    def best_move(self, moves, movetime):
        self.send("position startpos" + (" moves " + " ".join(moves) if moves else ""))
        self.send(f"go movetime {movetime}")
        return self.read_until("bestmove").split()[1]

    def game_result(self, moves):
        self.send("position startpos" + (" moves " + " ".join(moves) if moves else ""))
        self.send("gameresult")
        return self.read_until("gameresult").split()[1]

    def close(self):
        try:
            self.send("quit")
            self.proc.wait(timeout=5)
        except Exception:
            self.proc.kill()


def parse_options(text):
    options = {}
    for part in filter(None, (p.strip() for p in text.split(","))):
        name, _, value = part.partition("=")
        options[name.strip()] = value.strip()
    return options


def play_game(white, black, referee, opening, movetime, max_plies):
    """Returns +1 if White won, -1 if Black won, 0 for a draw."""
    moves = opening.split()
    white.new_game()
    black.new_game()
    while len(moves) < max_plies:
        result = referee.game_result(moves)
        if result == "checkmate":
            # The side to move has been mated, so the side that just moved won.
            return -1 if len(moves) % 2 == 0 else 1
        if result != "ongoing":
            return 0
        mover = white if len(moves) % 2 == 0 else black
        move = mover.best_move(moves, movetime)
        if move == "0000":
            return 0
        moves.append(move)
    return 0


def elo_from_score(score):
    score = min(max(score, 0.001), 0.999)
    return -400.0 * math.log10(1.0 / score - 1.0)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--exe-a", default="engine.exe")
    ap.add_argument("--exe-b", default="engine.exe")
    ap.add_argument("--a-opts", default="", help="UCI options for A, e.g. Ordering=false,TT=false")
    ap.add_argument("--b-opts", default="", help="UCI options for B")
    ap.add_argument("--games", type=int, default=40, help="total games (rounded up to an even number)")
    ap.add_argument("--movetime", type=int, default=100, help="milliseconds per move")
    ap.add_argument("--max-plies", type=int, default=200, help="declare a draw after this many plies")
    args = ap.parse_args()

    a = Engine(args.exe_a, parse_options(args.a_opts))
    b = Engine(args.exe_b, parse_options(args.b_opts))
    referee = Engine(args.exe_b, {})
    wins = draws = losses = 0  # from B's point of view
    games = 0
    try:
        pairs = (args.games + 1) // 2
        for i in range(pairs):
            opening = OPENINGS[i % len(OPENINGS)]
            for b_is_white in (True, False):
                white, black = (b, a) if b_is_white else (a, b)
                r = play_game(white, black, referee, opening, args.movetime, args.max_plies)
                b_result = r if b_is_white else -r
                if b_result > 0:
                    wins += 1
                elif b_result < 0:
                    losses += 1
                else:
                    draws += 1
                games += 1
                print(f"game {games}: opening '{opening}' B as {'White' if b_is_white else 'Black'}"
                      f" -> {'B wins' if b_result > 0 else 'A wins' if b_result < 0 else 'draw'}"
                      f"   (B: +{wins} ={draws} -{losses})", flush=True)
    finally:
        for e in (a, b, referee):
            e.close()

    score = (wins + 0.5 * draws) / games
    print(f"\nB vs A over {games} games at {args.movetime} ms/move: +{wins} ={draws} -{losses}, "
          f"score {score:.1%}, estimated Elo difference {elo_from_score(score):+.0f}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
