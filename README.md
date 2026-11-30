<div align="center">

<img src="web/logo.svg" alt="Gambit Lens logo" width="112" height="112">

# Gambit Lens

**A chess engine you can see inside.**

Play a from-scratch C++ engine in your browser, get every move graded, and watch where its search is looking.

![C++17](https://img.shields.io/badge/C%2B%2B-17-00599C?logo=cplusplus&logoColor=white)
![WebAssembly](https://img.shields.io/badge/WebAssembly-654FF0?logo=webassembly&logoColor=white)
![three.js](https://img.shields.io/badge/three.js-r160-black?logo=threedotjs&logoColor=white)
![No build step](https://img.shields.io/badge/web%20app-no%20build%20step-3fb68b)

**[Play it live](https://maxxqcty.github.io/Gambit-Lens/)**

[Features](#features) · [Quick start](#quick-start) · [Move grades](#move-grades) · [How it works](#how-it-works) · [Project layout](#project-layout)

<br>

<img src="docs/screenshot-3d.png" alt="Gambit Lens: the 3D board with the engine's X-ray in red, the move list and the evaluation graph" width="900">

</div>

<br>

## Features

| | |
|---|---|
| ♞ **Play the engine** | Three levels (Easy, Medium, Hard), as White or Black, on a rotatable **3D board** or a flat **2D** one. Falls back to 2D automatically if WebGL is missing. |
| 📊 **Every move graded** | A second copy of the engine reviews each move in the background: Brilliant, Best, Good, Inaccuracy, Blunder and more, with an **evaluation graph** and live accuracy for both sides. |
| 🔬 **X-ray** | See where the engine's search spent its time: a heat map and arrows on the board, with the share of effort each candidate move got. |
| 💡 **Hint** | Ask for your best options on your turn. They show up in blue, and nothing is shown unless you ask. |
| ↩️ **Undo** | Take back your last move and the engine's reply (button or `Ctrl+Z`). |
| ⏪ **Step through the game** | Click any move, the graph, or use the arrow keys to look back; `Esc` returns to the game. |
| 📋 **Export** | **Copy PGN** to paste the game into any chess site or app. |
| 🔊 **Sound** | Recorded move, capture, castle, check and game-end sounds, with a mute button. |

<div align="center">

<img src="docs/screenshot-2d.png" alt="The flat 2D board: the engine's search in red, your best options from the Hint button in blue" width="900">

<sub>The flat board. <b>Red</b> shows where the engine's search went on its last move; <b>blue</b> shows your best options from the Hint button.<br>The percentages are how much of the search each move received.</sub>

</div>

<br>

## Quick start

The easiest way is the **[live version](https://maxxqcty.github.io/Gambit-Lens/)**. To run it yourself:

```bash
cd web
python -m http.server 8765
```

Then open **http://127.0.0.1:8765**. A local server is needed because the engine is WebAssembly, so opening `index.html` straight from disk will not work.

**On the 3D board:** drag to rotate, scroll or pinch to zoom, double-click to reset the view.

### Rebuild the engine

Only needed after changing the C++. It requires the [Emscripten SDK](https://emscripten.org/), then:

```bash
make wasm
```

### Host it yourself

It is a static site: publish the `web/` folder on any host that serves files over HTTPS (it must serve `.wasm` as `application/wasm`, which all the usual ones do). This repo deploys it to GitHub Pages with `.github/workflows/pages.yml` on every push to `main`.

### Run the tests

```bash
node web/grading.test.mjs
node web/review.test.mjs
node web/book.test.mjs
node web/modules.test.mjs
```

<br>

## Move grades

Every move (yours and the engine's) is reviewed by a second copy of the engine running in the background.
For each move it finds the best move, scores the position after the best move and after the move played,
and turns the difference into a loss of winning chances:

| Grade | When |
|-------|------|
| **Brilliant** | a good move (loss ≤ 2) that gives up at least a minor piece of material, when not already clearly winning |
| **Best** | the engine's own choice (or an equal one) |
| **Excellent / Good** | loses at most 2 / 5 winning-chance points |
| **Book** | the move leads into a known opening position (`web/book.js`, transpositions count) |
| **Inaccuracy / Mistake / Blunder** | loses up to 10 / 20 / more than 20 points |
| **Miss** | the opponent just slipped, you had a clear edge to take, and you did not take it |

> The grades are only as good as the engine (roughly club strength), so treat them as a guide, not a verdict.

The moves panel shows the evaluation graph, live accuracy for both sides and every move with its grade. Click a move (or the graph, or use the arrow keys / `Home` / `End` inside the panel) to step through the game on the board.

<br>

## How it works

```
 ┌────────────┐  clicks   ┌────────────┐   moves    ┌──────────────────────┐
 │  The page  │ ────────► │   app.js   │ ─────────► │  Web Worker          │
 │ 3D / 2D    │ ◄──────── │ game state │ ◄───────── │  engine.wasm (C++)   │
 └────────────┘  drawing  └─────┬──────┘   replies  │  plays the game      │
                                │                   └──────────────────────┘
                                │ every move         ┌──────────────────────┐
                                └──────────────────► │  Second Web Worker   │
                                                     │  grades moves, runs  │
                                                     │  the hint search     │
                                                     └──────────────────────┘
```

- All chess logic lives in the **C++ engine**: bitboards, legal move generation, material plus piece-square evaluation, alpha-beta search with move ordering, quiescence, iterative deepening and a transposition table.
- The engine is compiled to **WebAssembly** and runs in a **Web Worker**, so the page stays smooth while it thinks.
- A **second worker** runs its own engine copy to grade moves and work out hints, so reviewing never slows the game down.
- The page itself is plain ES modules: **no framework and no bundler**.

<br>

## Project layout

<details>
<summary><b>Show the file table</b></summary>

<br>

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
| `web/flatboard.js` | the flat 2D board: squares, piece slides, X-ray and hint arrows |
| `web/grading.js`, `web/review.js`, `web/san.js`, `web/book.js` | move grading rules, the review queue, move notation, the opening book |
| `web/reviewui.js` | the feedback card, move list and game summary |
| `web/sidepanel.js` | the evaluation bar and the two player cards |
| `web/chessutil.js`, `web/cue.js`, `web/heat.js`, `web/rpc.js` | small pure helpers: squares and FEN, which sound a move makes, the X-ray heat map, talking to the worker |
| `web/sound.js`, `web/sounds/` | sound effects: recorded clips with a synthesized fallback, and the mute switch |
| `web/worker.js`, `web/app.js`, `web/index.html`, `web/style.css` | the page and the game logic around the engine |
| `web/vendor/` | three.js r160 (MIT licence) for the 3D board, and the bundled fonts (Manrope + Cormorant Garamond, SIL OFL; see `vendor/fonts/README.txt`) |
| `web/*.test.mjs` | tests for the grading rules, review queue, opening book and the small helper modules |

The terminal/UCI versions, tests and self-play tool were removed from the C++ side; they are still in git history
(`git log`, then `git checkout <commit> -- <path>`).

</details>

<br>

## Credits

- [three.js](https://threejs.org/) r160 (MIT) for the 3D board
- [Manrope](https://fonts.google.com/specimen/Manrope) and [Cormorant Garamond](https://fonts.google.com/specimen/Cormorant+Garamond) (SIL Open Font License)
