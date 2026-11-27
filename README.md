# Pathfinder: Terrain Route Planner

![tests](https://github.com/Agrim1305/Pathfinder/actions/workflows/tests.yml/badge.svg)

![Pathfinder finding a walking route across Adelaide's CBD](docs/screenshots/demo.gif)

Finds the lowest-effort route across terrain with hills and obstacles, and shows why the
choice of search algorithm matters. BFS, Dijkstra (Uniform Cost Search) and A\* are
implemented from scratch in Python with no external dependencies.

**[Try it in your browser](https://agrim1305.github.io/Pathfinder/)**: the site opens on the real walking network of Adelaide's city centre, and its **[grid demo](https://agrim1305.github.io/Pathfinder/grid/)** shows how the searches work, step by step. The four views are below. The grid demo opens on `maps/detour.txt`, the map behind the figures further down, and `python benchmark.py` reproduces them. The browser version is a JavaScript copy of the same algorithms, and CI checks it gives identical results to the Python code on every map.

## What this shows

1. **“Shortest” depends on what you count.** BFS counts turns, so it often walks further.
   Dijkstra and A\* count metres.
2. **A\* does the same job with less work.** It aims at the flag, so it skips streets heading
   the wrong way. Across 300 random walks it checked a median of 77% fewer junctions than
   Dijkstra for exactly the same route.
3. **The answers are checked.** Every route matches NetworkX, an independent graph library,
   on all 300 test walks.

Walking times assume about 5 km/h with no waits at crossings.

**On the grid:** counting steps is not enough. On the demo map, BFS (which only
counts steps) walks straight over a hill and pays **35% more effort** than the best route of
the same length, and A\* finds that best route while expanding **59% fewer nodes** than Dijkstra.

![Both routes take 26 steps; the BFS route (orange) goes over the hill, the lowest-effort route (blue) goes around it](docs/routes.png)

## Four views

Every number on screen comes from a real run of the three searches. Light and dark themes
follow your system, and the button in the header cycles System, Light and Dark. Every view
has the same timeline: play or pause (Space), step back or forward (the arrow keys, ten at a
time with Shift) and a speed from 0.25x to 4x that stays in the link. On a phone the panel
becomes a sheet over the map: drag or tap its handle to show a one-line summary, half of it
or all of it, and the map refits the route into what still shows. In Step through a long
press on a cell pauses there.

**Adelaide CBD**, the front page: BFS, Dijkstra and A\* on the real walking network, in 2D
or 3D. The map fills the window and a panel beside it walks through three steps: choose
your walk (search for a place or street, or pick on the map), compare the routes (one card
per search: walking time, distance, junctions checked and search time; point at a card to
see its search on the map) and what just happened. A first visit opens with a short
example. Pause or step during the race and a chip on the map names the junction being
checked and how far it is from the start.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/adelaide-dark.png">
  <img alt="Adelaide CBD in 3D beside the three-step panel: A* and Dijkstra find the same 20 min walk, A* checking 314 junctions to Dijkstra's 2,979, and the BFS route is 5 min longer" src="docs/screenshots/adelaide-light.png">
</picture>

On a phone (390 x 844, dark theme) the same page puts the panel in a sheet at the foot of the
screen; here it is at its lowest, with the walk framed above the map's buttons.

<img alt="Adelaide CBD on a phone in the dark theme: the walk from War Memorial Dr to Gouger St on the 3D map, the map's buttons and timeline above a sheet that shows the walk's summary, 20 min on foot" src="docs/screenshots/phone-adelaide-dark.png" width="300">

**Grid 2D**: the same searches on a hilly grid, laid out like the Adelaide page: the map on
the left and a panel on the right that sets up the board, compares the routes and says what
happened. Scrub through every step, hover a cell for its real g, h and f, turn on "Cells A\*
skipped" under Layers to see what the heuristic saves, move the pins, dig or fill the creek,
and pick a bundled map or shuffle a random one from a seed.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/grid-2d-dark.png">
  <img alt="Grid 2D on the detour map: BFS climbs the hill, A* goes around it and takes 59% fewer nodes off the queue than Dijkstra" src="docs/screenshots/grid-2d-light.png">
</picture>

**Grid 3D**: the same run and timeline on a lit terrain model; the 2D/3D switch sits at the
top right of the map. Drag to move it, right-drag or Ctrl and drag to turn and tilt it, or use
the compass and the turn and tilt buttons. The map style picker offers Terrain, Topo, Clay
and Night.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/grid-3d-dark.png">
  <img alt="Grid 3D: the hill and the creek as a lit model, with the BFS route over the hill and the best route around it" src="docs/screenshots/grid-3d-light.png">
</picture>

**Step through** (the switch at the top of the grid's panel): a debugger for one search.
Step a line of pseudocode at a time (the pop, the goal and stale checks, closing the node,
each neighbour, each push), a whole expansion, or Continue to the next pause point: the goal
popped, a stale pop, a neighbour skipped as closed, a cell getting a cheaper g, or any cell
you pick from its tooltip. Each has a back version. A variables panel, the queue (the entry
just pushed highlighted, the one just popped struck out) and a log of every line, which you
can click to go back to, follow along, and the map rings the node being expanded.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/step-through-dark.png">
  <img alt="Step through paused on a stale pop on Detour: A* takes (1,1) off the queue a second time and skips it, with the variables, the queue and the log beside the map" src="docs/screenshots/step-through-light.png">
</picture>

### Run it locally

The pages load their data over HTTP, so serve `docs/` rather than opening the files:

```bash
cd docs && python -m http.server 8000
```

Then open http://localhost:8000/ for Adelaide and http://localhost:8000/grid/ for the grid.

## The problem

Each cell of the grid has an elevation, and some cells are blocked. Moving to a
neighbouring cell (up, down, left or right) costs:

```
cost = 1 + max(0, elevation_to - elevation_from)
```

So walking downhill or on the flat costs 1, and climbing costs extra. The goal is the
route from start to finish with the lowest total cost.

## Results

![Dijkstra examines cells on the hill; A* skips it and examines 45% fewer](docs/explored.png)

Reproduce these with `python benchmark.py`. "Nodes" counts every node taken off the
search queue. A\* uses the Manhattan heuristic.

| Map                      | BFS cost | Best cost (UCS and A\*) | BFS nodes | UCS nodes | A\* nodes | A\* saving vs UCS |
| ------------------------ | -------- | ----------------------- | --------- | --------- | --------- | ----------------- |
| small (5×5)              | 8        | 8                       | 27        | 26        | 16        | 38%               |
| choice (8×8)             | 14       | 14                      | 112       | 75        | 41        | 45%               |
| maze (11×11)             | 20       | 20                      | 96        | 96        | 90        | 6%                |
| open (10×10)             | 18       | 18                      | 180       | 180       | 180       | 0%                |
| large (20×20)            | 67       | 54                      | 618       | 618       | 553       | 11%               |
| detour (14×14), demo map | 35       | 26                      | 331       | 331       | 137       | 59%               |

What the numbers show:

- **BFS ignores cost.** It only counts steps, so on the large map it picks a 38-step route
  that costs 67, when another 38-step route costs 54.
- **A\* only helps when the heuristic has something to say.** It saves 45% on `choice`,
  where the goal direction is clear, and nothing on a flat open grid, where every route
  of the same length ties.
- **UCS and A\* always agree on the best cost**, which the tests check on every map.

## Real city: Adelaide CBD

**[Open the Adelaide map](https://agrim1305.github.io/Pathfinder/)**, the front page of the site (screenshot above).

![A first visit: the welcome card, the example walk with each step of the panel outlined in turn while the three searches race, then Central Market typed in as the destination, and the Dijkstra card pointed at to show the junctions it checked](docs/screenshots/first-visit.gif)

BFS, Dijkstra and A\* also run on the real walking network of Adelaide's city centre: 7,539
junctions and 11,602 street and path segments from OpenStreetMap, with 4,799 buildings
drawn in 2D or 3D. Choose a start and a destination by name or on the map, and all three
searches run again and race on a timeline of about 7 seconds.

- Tests check all three against NetworkX on 300 random walks. Dijkstra and A\* match the
  shortest distance exactly, and BFS matches the fewest-segment count. Across those walks
  A\* expands a median of 23% as many junctions as Dijkstra.
- A regression test covers a real bug. Edge lengths were measured on unrounded points while
  the A\* heuristic used rounded ones, so the straight-line estimate could exceed an edge by
  up to 0.7 m. That broke consistency and returned routes up to 0.4 m too long. Lengths are
  now measured on the stored points.
- To rebuild the data, install the tools' requirements (Shapely and NetworkX), then download
  and prepare it. [ARCHITECTURE.md](ARCHITECTURE.md) explains each step.

  ```bash
  pip install -r tools/requirements.txt
  python tools/fetch_adelaide.py && python tools/prep_adelaide.py
  ```

Map data © OpenStreetMap contributors, ODbL.

## Performance

On the Adelaide walking network, A\* finds a route in a median of 0.13 ms, and 99% of
walks finish within 1.1 ms, timed on one core over 1,000 seeded random walks. It checks a
median of 77% fewer junctions than Dijkstra, and 1,000 of 1,000 walks match Dijkstra's
distance exactly. [BENCHMARKS.md](BENCHMARKS.md) has the method, the tables for each search
and walk length, and the one command that reruns it.

## Quick start

Requires Python 3.10 or newer. No packages to install.

```bash
# Lowest-cost route with A*
python pathfinder.py release maps/choice.txt astar manhattan

# Same map with Dijkstra (UCS), and with BFS for comparison
python pathfinder.py release maps/choice.txt ucs
python pathfinder.py release maps/choice.txt bfs

# Debug mode: the route plus how often, and in what order, each cell was visited
python pathfinder.py debug maps/large.txt astar manhattan

# Compare all algorithms on all maps
python benchmark.py

# Redraw the README images (optional, needs matplotlib)
pip install matplotlib
python visualize.py
```

## Tests

```bash
python -m unittest discover -s tests -v
for t in tests/compare_js.js tests/test_*.js; do node "$t"; done
```

13 Python tests for the grid search, 7 that check the Adelaide searches against NetworkX,
and Node checks for the browser code: `compare_js.js` (the demo matches the Python code),
`test_trace.js` (recording a trace never changes a search), `test_layers.js` (the numbers on
the page, such as the cells A\* skipped), `test_terrain.js`, `test_view.js` (the shared map
camera), `test_labels.js` (map labels never overlap each other, a pin or a control),
`test_generate.js` (a seed always gives the same random map, with the pins connected),
`test_claims.js` (the figures quoted on the site, such as "77% fewer junctions", match a fresh
measurement), `test_debug.js` (every line Step through shows matches the real search's trace,
stepping back is exact, and pause points stop at the right lines), `test_text.js` (the Adelaide pin names, place search and summary sentence) and
`test_contrast.js` (every text and control colour meets WCAG AA in both themes).
Two scripts check the pages themselves in headless Chrome. `node tools/check_layout.js
http://localhost:8000/` checks that both pages fit at 1440 x 900, 1920 x 1080, 390 x 844
and 768 x 1024 in both themes, with every control at least 44 px on a phone, and
`node tools/check_pages.js http://localhost:8000/` drives the controls: the search boxes,
cards, timeline and keys, Step through's debugger, and the phone sheet's taps, drags, flicks
and long press.
GitHub Actions runs them all on every push. The Adelaide tests need Node and NetworkX
(`pip install -r tools/requirements.txt`) and skip themselves without them; CI installs both
and fails if they skip. The grid tests check that:

- every algorithm returns a legal path (adjacent steps, no obstacles, no repeated cells)
  on every map, with both A\* heuristics
- UCS and A\* find the same optimal cost, and BFS never takes more steps than either
- A\* never expands more nodes than UCS
- the figures in the results table stay correct
- edge cases behave: unreachable goal, start equal to goal, a single-cell grid, and
  uphill versus downhill costs

## Design decisions

- **Binary heap priority queue.** UCS and A\* use `heapq`, so each push and pop is
  O(log n). An insertion counter breaks ties, which keeps the order stable and avoids
  comparing positions.
- **Hash-set closed list.** Checking whether a node was already expanded is O(1).
- **Parent pointers, not path copies.** Each node stores the single node it came from,
  and the route is rebuilt once at the goal. An earlier version copied the whole partial
  path into every queue entry, which costs O(path length) memory per entry. Parent
  pointers keep it at O(V) overall, with identical output.
- **Admissible heuristics.** Every step costs at least 1, so Manhattan distance never
  overestimates the remaining cost, and A\* stays optimal. Euclidean is also provided.

## Map format

```
# lines starting with # are comments
rows cols
start_row start_col    (1-indexed)
end_row end_col        (1-indexed)
elevation grid, space-separated, X for an obstacle
```

`generate_maps.py` rebuilds the bundled maps, and its parameters can be changed to make
new ones.

## Project structure

```
pathfinder.py        search algorithms, cost model and command-line interface
benchmark.py         compares every algorithm on every map
visualize.py         draws the README images (needs matplotlib)
docs/index.html      the front page: the Adelaide CBD map
docs/adelaide/       Adelaide code and data: graph.js (searches), map.js (2D and 3D map),
                     text.js (pin names, place search, summary sentence)
docs/grid/           the grid demo: Grid 2D, Grid 3D and Step through
docs/                shared engine files (pathfinder.js, terrain.js, runs.js, generate.js,
                     debug.js for Step through)
docs/shared/         camera, theme, labels, search boxes, popovers, timeline and other shared code
example.py           using the module from Python
generate_maps.py     builds the test maps
maps/                six maps, from a 5×5 demo to a 20×20 random terrain, plus the browser demo map
tests/               unit tests, the browser check and the NetworkX check
tools/               downloads and prepares the Adelaide OpenStreetMap data; checks the page layout
ARCHITECTURE.md      how the pieces fit together
```

## Author

Agrim Sharma. Started as a university AI assignment, then extended with benchmarking,
tests and a more memory-efficient path reconstruction.
