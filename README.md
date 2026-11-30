# Gambit Lens

A classic chess engine written from scratch in C++ (bitboards, legal move generation, material +
piece-square evaluation, alpha-beta search with move ordering, quiescence, iterative deepening and a
transposition table), compiled to WebAssembly and played through a small web page.


![Gambit Lens: the 3D board, with the engine's X-ray in red, the move list and the evaluation graph](docs/screenshot-3d.png)

A chess engine you can see inside. Every move you make is graded by a second engine, the evaluation graph and move list
show how the game swung, and the X-ray shows where the engine's search spent its time.

![The flat 2D board: the engine's search in red, your best options from the Hint button in blue](docs/screenshot-2d.png)

*The flat board: red arrows are where the engine's search went on its last move, blue arrows are your best options
from the **Hint** button. Percentages show how much of the search each move got.*

## Features

- **Play** against the engine at three levels, as White or Black, on a rotatable 3D board or a flat 2D one
- **Move review**: every move is graded (best, good, inaccuracy, blunder...) with an evaluation graph and move list; step back through the game, copy it as PGN
- **X-ray**: see where the engine's search looked, in red
- **Hint** and **Undo** buttons, with sound effects

## Play

    cd web
    python -m http.server 8765

then open http://127.0.0.1:8765 (a local server is needed; opening index.html from disk will not work).

The 3D board fills the whole page, with the title and controls floating over it: drag anywhere to rotate, scroll or pinch to zoom, double-click to reset the view. If a device has no WebGL, the page falls back to a flat board automatically.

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
| `src/analysis.*` | move review: best move vs the move played, and how much material was sacrificed |
| `src/wasm_api.cpp` | the functions JavaScript calls |
| `web/engine.js`, `web/engine.wasm` | the compiled engine |
| `web/board3d.js` | the 3D board: models, lighting, camera, animation (drawing only, no chess rules) |
| `web/vendor/` | three.js r160 (MIT licence) for the 3D board, and the bundled fonts (Manrope + Cormorant Garamond, SIL OFL; see `vendor/fonts/README.txt`) |
| `web/grading.js`, `web/review.js`, `web/san.js`, `web/book.js` | move grading rules, the review queue, move notation, the opening book |
| `web/reviewui.js` | the feedback card, move list and game summary |
| `web/chessutil.js`, `web/cue.js`, `web/heat.js`, `web/rpc.js` | small pure helpers: squares and FEN, which sound a move makes, the X-ray heat map, talking to the worker |
| `web/flatboard.js` | the flat 2D board: squares, piece slides, X-ray and hint arrows |
| `web/sound.js`, `web/sounds/` | sound effects: recorded clips with a synthesized fallback, and the mute switch |
| `web/worker.js`, `web/app.js`, `web/index.html`, `web/style.css` | the page and the game logic around the engine |
| `web/*.test.mjs` | tests for the pure modules (run each with `node web/<name>.test.mjs`) |

The terminal/UCI versions, tests and self-play tool were removed; they are still in git history
(`git log`, then `git checkout <commit> -- <path>`).

## Move grades

Every move (yours and the engine's) is reviewed by a second copy of the engine running in the background.
For each move it finds the best move, scores the position after the best move and after the move played,
and turns the difference into a loss of winning chances:

| Grade | When |
|-------|------|
| Brilliant | a good move (loss ≤ 2) that gives up at least a minor piece of material, when not already clearly winning |
| Best | the engine's own choice (or an equal one) |
| Excellent / Good | loses at most 2 / 5 winning-chance points |
| Book | the move leads into a known opening position (`web/book.js`, transpositions count) |
| Inaccuracy / Mistake / Blunder | loses up to 10 / 20 / more than 20 points |
| Miss | the opponent just slipped, you had a clear edge to take, and you did not take it |

The grades are only as good as the engine (roughly club strength), so treat them as a guide.

The moves panel shows an evaluation graph, live accuracy for both sides and every move with its grade. Click a move (or the graph, or use the arrow keys / Home / End inside the panel) to step through the game on the board; Esc or "Back to game" returns. "Copy PGN" exports the game for any chess site or app.

## Tests

    node web/grading.test.mjs     # grading rules and move notation
    node web/review.test.mjs      # the review queue, with a fake engine
    node web/book.test.mjs        # every opening line is legal; real positions graded by the compiled engine (needs `make wasm`)
