# Chess engine (C++ from scratch)

A classic chess engine: bitboards, legal move generation (verified with perft), material + piece-square
evaluation, alpha-beta search with move ordering, quiescence, iterative deepening and a transposition table.
No chess libraries, no neural networks.

## Build and test (Windows, MinGW-w64 g++ and make)

    make            # builds engine.exe
    make test       # builds and runs the unit tests (including perft)

## Play it

- **Terminal:** `engine.exe` (optional thinking time in ms: `engine.exe 2000`). Type moves like `e2e4`;
  `help` lists commands.
- **Chess GUI** (Cute Chess, Arena, ...): add `engine.exe` with the argument `--uci`.
- **Browser:** `make wasm` (needs Emscripten: run `C:\Users\Admin\emsdk\emsdk_env.ps1` first), then
  `cd web && python -m http.server 8765` and open http://127.0.0.1:8765. `web/engine.js` and
  `web/engine.wasm` are committed, so you can skip `make wasm` unless you change the C++.

## Measure it

- `engine.exe bench 6` prints nodes searched on five fixed positions (see `docs/benchmarks.md`).
- `python tools/selfplay.py --games 40 --movetime 100 --a-opts "Ordering=false,Quiescence=false,TT=false"`
  plays the full engine against a version with the search improvements switched off.

## Source map

| File | What it does |
|------|--------------|
| `src/bitboard.*` | bit tricks, attack tables |
| `src/board.*` | position, FEN, make/unmake, Zobrist hash, draw rules |
| `src/movegen.*`, `src/perft.*` | legal moves, perft |
| `src/eval.*` | evaluation |
| `src/search.*`, `src/ordering.*`, `src/tt.*` | search, move ordering, transposition table |
| `src/uci.*`, `src/terminal.*`, `src/wasm_api.cpp` | the three front ends |
