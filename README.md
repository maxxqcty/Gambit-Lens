# Chess engine for the browser

A classic chess engine written from scratch in C++ (bitboards, legal move generation, material +
piece-square evaluation, alpha-beta search with move ordering, quiescence, iterative deepening and a
transposition table), compiled to WebAssembly and played through a small web page.

## Play

    cd web
    python -m http.server 8765

then open http://127.0.0.1:8765 (a local server is needed; opening index.html from disk will not work).

## Rebuild the engine (only after changing the C++)

Needs the Emscripten SDK (`C:\Users\Admin\emsdk\emsdk_env.ps1`), then `make wasm`.

## Files

| File | What it does |
|------|--------------|
| `src/bitboard.*` | bit tricks, attack tables |
| `src/board.*` | position, FEN, make/unmake, hashing, draw rules |
| `src/movegen.*` | legal moves, game result |
| `src/eval.*` | evaluation |
| `src/search.*`, `src/ordering.*`, `src/tt.*` | search, move ordering, transposition table |
| `src/wasm_api.cpp` | the functions JavaScript calls |
| `web/engine.js`, `web/engine.wasm` | the compiled engine |
| `web/worker.js`, `web/app.js`, `web/index.html`, `web/style.css` | the page |

The terminal/UCI versions, tests and self-play tool were removed; they are still in git history
(`git log`, then `git checkout <commit> -- <path>`).
