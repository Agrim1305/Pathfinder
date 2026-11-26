# Benchmarks

Two benchmarks, both reproducible with one command.

## 1. Real map: Adelaide CBD walking network

`node tools/bench_adelaide.js 1000 42 5` (writes `docs/benchmarks/adelaide.json`)

- Graph: 7,539 junctions and 11,602 street segments from OpenStreetMap.
- Method: 1,000 seeded random walks. Each search is timed 5 times per walk and the median is kept, after a 200-walk warm-up so the JavaScript engine has compiled the search loop. Single thread.
- Machine: Apple M4 MacBook Air, macOS on arm64 (native, not a VM), Node 24.
- Correctness: A* returned exactly Dijkstra's distance on 1,000 of 1,000 walks. Separately, `tests/test_adelaide_routes.py` checks every route against NetworkX.

| Search   | p50      | p95      | p99      | Median junctions expanded | Queries/s, one core |
|----------|----------|----------|----------|---------------------------|---------------------|
| BFS      | 0.29 ms  | 0.56 ms  | 0.60 ms  | 3,797                     | ~3,400              |
| Dijkstra | 0.67 ms  | 1.38 ms  | 1.48 ms  | 3,776                     | ~1,500              |
| A*       | 0.13 ms  | 0.75 ms  | 1.11 ms  | 709                       | ~4,400              |

BFS is fast but wrong for walking: it minimises the number of segments, not metres.

By walk length (median time, Dijkstra vs A*):

| Walk length    | Walks | Dijkstra | A*       | A* expands |
|----------------|-------|----------|----------|------------|
| under 500 m    | 63    | 0.031 ms | 0.007 ms | 85% fewer  |
| 500 m to 1 km  | 157   | 0.156 ms | 0.025 ms | 85% fewer  |
| 1 to 2 km      | 402   | 0.585 ms | 0.107 ms | 82% fewer  |
| over 2 km      | 378   | 1.120 ms | 0.397 ms | 69% fewer  |

What this says: the straight-line estimate helps most on short walks, where the goal direction is obvious, and less on long ones that cross the whole city centre. Even the slowest A* walk (p99) takes about 1.1 ms, so at this scale the search itself is not the bottleneck; a service would be limited by request handling and data transfer first. That is the baseline to beat before adding speed-ups such as contraction hierarchies.

Limits: timings are in-process (no network or serialisation), on one machine, with the city centre only. Numbers on other hardware will differ; the junction counts will not.

## 2. Grid maps (the original assignment)

`python benchmark.py` prints path cost and nodes expanded for BFS, Dijkstra (UCS) and A* (Manhattan) on the six maps in `maps/`. A* saves 0% on `open` (no obstacles, many equal-cost paths) and 59% on `detour`.
