// Fixed positions used to measure search improvements (nodes searched at a given depth).
#pragma once

constexpr int BENCH_FEN_COUNT = 5;
extern const char* const BENCH_FENS[BENCH_FEN_COUNT];

// Searches every benchmark position to `depth` and prints nodes and time. Returns total nodes.
unsigned long long runBench(int depth);
