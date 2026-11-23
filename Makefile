CXX      ?= g++
CXXFLAGS ?= -std=c++17 -O2 -Wall -Wextra -Isrc -pthread
LDFLAGS  ?= -static

# wasm_api.cpp is only for the browser build (it needs emscripten.h).
NATIVE_SRCS := $(filter-out src/wasm_api.cpp,$(wildcard src/*.cpp))
LIB_SRCS    := $(filter-out src/main.cpp,$(NATIVE_SRCS))
TEST_SRCS   := $(wildcard tests/*.cpp)

# Sources the browser build needs: the engine core, no threads, no terminal/UCI front ends.
WASM_SRCS := src/bitboard.cpp src/board.cpp src/eval.cpp src/movegen.cpp src/ordering.cpp \
             src/search.cpp src/tt.cpp src/wasm_api.cpp
WASM_EXPORTS := ['_engine_new_game','_engine_set_position','_engine_play_move','_engine_best_move','_engine_fen','_engine_legal_moves','_engine_result','_engine_in_check']

all: engine.exe

engine.exe: $(NATIVE_SRCS) $(wildcard src/*.h)
	$(CXX) $(CXXFLAGS) $(NATIVE_SRCS) -o $@ $(LDFLAGS)

tests.exe: $(LIB_SRCS) $(TEST_SRCS) $(wildcard src/*.h) $(wildcard tests/*.h)
	$(CXX) $(CXXFLAGS) -Itests $(LIB_SRCS) $(TEST_SRCS) -o $@ $(LDFLAGS)

test: tests.exe
	./tests.exe

# Browser build: needs the Emscripten SDK on PATH (run emsdk_env first). Output goes to web/.
wasm: web/engine.js

web/engine.js: $(WASM_SRCS) $(wildcard src/*.h)
	em++ $(WASM_SRCS) -std=c++17 -O2 -Isrc \
	  -sALLOW_MEMORY_GROWTH=1 -sMODULARIZE=1 -sEXPORT_NAME=createEngine \
	  -sEXPORTED_FUNCTIONS="$(WASM_EXPORTS)" -sEXPORTED_RUNTIME_METHODS="['cwrap']" \
	  -o $@

clean:
	-rm -f engine.exe tests.exe web/engine.js web/engine.wasm

.PHONY: all test clean wasm
