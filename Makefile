# Browser build only. Needs the Emscripten SDK on PATH (run emsdk_env first).
# Output: web/engine.js + web/engine.wasm

SRCS := src/bitboard.cpp src/board.cpp src/eval.cpp src/movegen.cpp src/ordering.cpp \
        src/search.cpp src/tt.cpp src/analysis.cpp src/wasm_api.cpp
EXPORTS := ['_engine_new_game','_engine_set_position','_engine_play_move','_engine_best_move','_engine_fen','_engine_legal_moves','_engine_result','_engine_in_check','_engine_analyze','_engine_replay_lines','_engine_heat','_engine_root_effort']

wasm: web/engine.js

web/engine.js: $(SRCS) $(wildcard src/*.h)
	em++ $(SRCS) -std=c++17 -O2 -Isrc \
	  -sALLOW_MEMORY_GROWTH=1 -sMODULARIZE=1 -sEXPORT_NAME=createEngine \
	  -sEXPORTED_FUNCTIONS="$(EXPORTS)" -sEXPORTED_RUNTIME_METHODS="['cwrap','UTF8ToString']" \
	  -o $@

clean:
	-rm -f web/engine.js web/engine.wasm

.PHONY: wasm clean
