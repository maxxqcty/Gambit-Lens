# Benchmarks

`engine.exe bench N` searches five fixed positions (start, Kiwipete, and perft positions 3-5) to depth N
and prints nodes searched and time. Fewer nodes for the same depth means the search prunes better.

| Step | Change | Depth | Total nodes | Time |
|------|--------|-------|-------------|------|
| 1 | Alpha-beta + MVV-LVA move ordering | 5 | 432,975 | 159 ms |
| 2 | + quiescence search (more nodes, but no horizon blunders) | 5 | 557,467 | 194 ms |
| 3 | + iterative deepening (nodes now include depths 1..4 too) | 5 | 551,860 | 196 ms |

Unordered alpha-beta, depth 4 (test `search_move_ordering_reduces_nodes_without_changing_scores`): 179,832 nodes.
With ordering, depth 4: 44,844 nodes.
