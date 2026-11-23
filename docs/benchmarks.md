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
| 4 | + transposition table | 5 | total nodes 313240 in 139 ms |
| 4 | (same build) | 7 | total nodes 5576430 in 2428 ms |

TT effect (test `search_tt_reduces_nodes`, depth 6, five positions): 2,752,370 nodes without table, 1,213,733 with.
