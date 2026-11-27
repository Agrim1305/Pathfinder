# Architecture

## The pieces

- `pathfinder.py` is the reference: BFS, UCS (Dijkstra) and A\* on a grid, the cost rule
  `1 + max(0, climb)`, and the command-line interface. Python standard library only.
- `docs/pathfinder.js` is a line-for-line JavaScript port for the browser demo. It keeps the
  same neighbour order (up, down, left, right), the same `(priority, counter)` tie-breaking
  and the same lazy deletion. `tests/compare_js.js` runs both on every bundled map and fails
  if any path or visit count differs.
- `docs/index.html`, the front page, is the real-city demo. It runs the same three searches
  on Adelaide's walking network, described below; its code and data live in
  `docs/adelaide/`. `docs/adelaide/index.html` only forwards old links to the front page.
- `docs/grid/` is the grid demo (Grid 2D, Grid 3D and Step through). Both are static pages
  with no build step, served by GitHub Pages from `docs/`.

No page has a build step or a runtime dependency. Every script is a plain file that a page
loads with a `<script>` tag. The ones with pure logic also export themselves for Node, so the
tests run the exact code the pages run. Local files carry a version query (`app.js?v=25`),
bumped on every change, so a browser never mixes a cached old file with a new one.

## Shared code: `docs/shared/`

- **Camera, `view.js`.** Both maps use one camera, `{ th, tilt, k, cx, cy }`: turn, tilt (0
  is flat with north up), pixels per world unit and the world point at the centre. `P(x, y,
  z)` projects a world point to the canvas and `unP(X, Y)` takes a canvas pixel back to the
  ground. Input follows the usual map conventions. A drag moves the map: on pointerdown it
  finds the ground point under the pointer with `unP`, and on every move it solves for the
  camera centre that puts that point back under the pointer, so it holds exactly at any turn
  and tilt. Right-drag, or Ctrl or Cmd and drag, turns and tilts (3D only; 2D stays north
  up). Two fingers pinch to zoom and twist to turn around their midpoint, or tilt when they
  first move up or down together. The wheel and trackpad pinch zoom around the pointer, and
  Safari's trackpad rotation turns the map. Arrow keys move it, and Shift with the arrows
  turns and tilts. After a drag the map glides: the release speed is projected forward as if
  it slowed by 0.998 each millisecond, and an ease-out over about 1.5 s starts at that speed
  and lands there (capped, and off under reduced motion). `bindButtons()` wires the zoom,
  turn and tilt buttons and a compass that shows the heading and resets north up. It also
  tweens between 2D and 3D over 650 ms, frames a set of points, and sizes the canvas for
  HiDPI with a ResizeObserver. Its animation loop only runs while something moves. A page
  can take over a press with `grab()`, which the grid uses for dragging pins and painting
  cells. `tests/test_view.js` checks the maths, including that a grabbed point stays within
  0.5 px of the pointer at tilts of 0, 0.5 and 1.1.
- **Labels, `labels.js`.** Labels are placed in priority order: pins, then landmarks, then
  streets. Each label takes its first candidate spot that overlaps no label already placed,
  no pin, no control floating over the map and no edge of the canvas; with no free spot it is
  left out. `tests/test_labels.js` checks that placed boxes never overlap.
- **Theme, `theme.css` and `theme.js`.** One set of colour tokens with light and dark values
  for both pages. `theme.js` runs in `<head>`, so the right theme is set before the first
  paint. It follows the system until the header button picks Light or Dark, remembers the
  choice in localStorage and the URL hash, and fades colours for 300 ms (at once under
  reduced motion). The canvases listen and fade their own palettes. `tests/test_contrast.js`
  checks every text and control colour, and the map label colours, against WCAG AA.
- **Layout, `layout.css`.** Both pages share one map-app layout: from 1024 px wide the map
  fills the left of the window, 16 px in from every edge, with a 400 px panel on the right
  that scrolls on its own, so the page never does. Over the map sit an info button, the
  2D/3D switch, Layers, the timeline bar and the map buttons. From 768 to 1023 px the map
  sits above the panel. Below 768 px the panel becomes a bottom sheet over a full-screen
  map, with the same content: `sheet()` in `ui.js` gives it three heights (a peek at the
  handle and a one-line summary, half and full), follows a drag on the handle 1:1, carries a
  flick on to the next height, and steps up on a tap or Enter. The sheet is fixed to the foot
  of the screen at full height and slides with a transform, so moving it never lays the page
  out again; the map's buttons ride just above it. At half and full the timeline moves into
  the sheet under the summary, so nothing floats over the map (in Step through it drops its
  step buttons there, since the debugger's sit just below). When the sheet settles at peek
  or half the map refits the walk or the board into what still shows, unless a finger is on
  the map or it has been moved by hand since the last fit. Every control is at least 44 px
  there. `tools/check_layout.js` checks the fit at
  1440 x 900, 1920 x 1080, 390 x 844 and 768 x 1024 for both pages, and
  `tools/check_pages.js` drives the controls, the sheet included; both use
  `tools/chrome.js` to run a fresh headless Chrome.
- **Page controls, `ui.js`.** A search box with a list that follows the ARIA combobox
  pattern (arrows move through the matches, Enter picks, Escape puts the chosen value
  back), popovers that close on Escape or a click elsewhere, "?" toggletips whose bubble is
  a live region, and the timeline bar both pages use: step back, play or pause, step
  forward, a scrubber, the position in the page's own words ("314 junctions checked",
  "Step 40 of 137") and a speed from 0.25x to 4x, kept in the URL hash as `speed=`. Space
  plays and pauses, and Left and Right step one (ten with Shift), anywhere but a text box
  or the map, whose arrow keys move it. The page owns the clock; the bar only shows it and
  reports clicks and keys.
- **`scroll.js`** marks rows that scroll sideways on narrow screens, so CSS can fade out the
  edge with more to see.

## The grid demo: `docs/grid/`

### Terrain model: `docs/terrain.js`

The search runs on the exact grid values; the terrain is only for display. Impassable cells
become a creek: each takes the average height of the dry ground around it, so it follows the
land instead of leaving a pit. The heightfield samples each cell 3 times per side, blends the
four nearest cell centres, and softens the result with two passes of a 3x3 blur. Then it
carves the water: every water vertex sits a fixed depth below the lowest dry vertex beside it,
after the blur, so the banks stay crisp and slope down inside the creek cells. Hillshade comes
from a light at the top left, and contour lines at every whole height come from marching
squares over the heightfield. The four map styles (Terrain, Topo, Clay, Night) are colour
functions of height, light and water, plus a few tokens each. `tests/test_terrain.js` checks
that it is deterministic, that water sits below the ground beside it, that contour points lie
on their level, and that every style gives valid colours.

### One renderer, flat or tilted

`board.js` draws everything on top of the ground through the shared camera: the search
layers, routes, marker, pins and labels. Every point sits on the terrain surface, so the same
code works flat or tilted. For the ground itself it calls `grid3d.js` whenever the camera is
tilted, and otherwise draws one cached image of the shaded terrain. So switching between Grid
2D and Grid 3D is just a camera tween on the same canvas, and keeps the run, the pins and the
timeline.

`grid3d.js` uses the painter's algorithm: the heightfield's sub-quads are sorted back to
front by their depth after turning and drawn in that order, with the survey grid and contour
lines stroked as it goes, so a hill hides the lines behind it. The model sits on a diorama
base with sides in soil colour and a soft shadow underneath. While the camera moves, it draws
one quad per cell instead of nine and drops the contours, and the full detail returns 150 ms
after the camera stops, the usual detail-while-moving trick: on the 20 by 20 map that is 60
fps while turning, against 55 fps with full detail.

### Why 3D follows the timeline instead of its own clock

There is one clock: the timeline in `app.js`. Each frame works out how far along it is (how
many steps of the search, how much of the routes, how far the marker has walked) and the
renderer draws that state. The 3D view has no animation of its own, so pausing, stepping and
scrubbing work the same in 2D and 3D, switching views never restarts anything, and reduced
motion only has to jump the one clock to the end.

### Why canvas 2D instead of WebGL

WebGL would need either a library such as Three.js or a few hundred lines of shader and
buffer code, against the rule of no runtime dependencies and no build step. The scenes are
small: at most 28 by 28 cells, or 7,056 sub-quads, and the Adelaide map's few thousand
buildings. Canvas 2D draws them fast enough, it already draws the text, routes and labels,
and the same code runs on every browser without a GPU context to lose.

### Step through and the trace

`search()` in `docs/pathfinder.js` takes an optional trace array. For every node taken off
the queue it records the node, its g and f, whether it was stale or the goal, how many
neighbours it pushed or skipped, the queue size and the next few entries in the queue. It
only reads the search's state, and `tests/test_trace.js` checks that every map and algorithm
gives the same path, cost, visit order and node count with the trace on and off. `runs.js`
turns the traces into what the page shows: costs, nodes taken off the queue (stale ones
included) and distinct cells, the cells A\* skipped and the headline. `tests/test_layers.js`
checks these numbers.

### Step through: the debugger, `docs/debug.js`

The trace has one entry per node taken off the queue; the debugger needs one per line of
pseudocode. `build()` records the search as line events in the order `search()` runs them:
push the start, then for each node popped the goal check, the stale check, the close, and for
each neighbour the closed check and, if it is open, the push, with the same neighbour order,
step costs, heuristic and (priority, counter) ordering. The queue is kept as a sorted list;
with unique counters its order is exactly the order the heap pops in. `Replay` rebuilds the
state after any line (queue, closed set, node, neighbour) by applying the events from the
start, so going back is exact rather than undone. A line, an expansion (the next close) and
Continue (the next event a pause point matches) are searches through the events, forward or
back. `tests/test_debug.js` checks, on every bundled map and all three searches, that the
events pop the same nodes as the trace, stale and goal alike, push and skip the same
neighbours, and that after every line the queue and closed sizes match it, the queue's first
entries too; that forward then back gives an identical state; and that on Detour each pause
point stops at exactly the events worked out independently from the trace. In Step through
the timeline counts lines, and the map rings the node being expanded, outlines the neighbour
being checked and draws an arrow from parent to child. A cell becomes a pause point from its tooltip's
button, from P on the focused map, or on a touch screen from a long press (550 ms without
moving), which also keeps the tap that ends it from moving a pin.

### Random maps: `docs/generate.js`

Maps come from a seed and use mulberry32, a small 32-bit generator, for every random choice,
never `Math.random`, so a link with `seed=` reproduces the map exactly. Ground is the sum of 1
to 3 smooth hills; creeks are channels one cell wide that start at an edge and wander inward
without touching another creek. The pins go on the dry cells nearest opposite corners, and if
they are not connected the next seed is tried and the link records the seed actually used.
`tests/test_generate.js` checks 1,500 maps.

## Adelaide CBD pipeline

The map data goes through two scripts before the browser sees it. Both live in `tools/`, and
`tools/requirements.txt` lists what they need (Shapely for prep, NetworkX for the tests).

### 1. Download: `tools/fetch_adelaide.py`

One Overpass query fetches everything in a box from West Terrace to East Terrace and from
South Terrace to just north of Adelaide Oval (latitude -34.938 to -34.912, longitude 138.583
to 138.617). It asks for buildings, highways, water, parks and grass, and rail and tram lines,
all with full geometry. Overpass often answers 429 or 504 when it's busy, so the script tries
up to four times with a growing wait. It writes `data/adelaide_raw.json`, about 9 MB, which
`.gitignore` keeps out of the repo.

### 2. Prepare: `tools/prep_adelaide.py`

This turns the raw download into `docs/adelaide/data/adelaide_cbd.json`, about 820 KB.

- **Projection to local metres.** Each point becomes metres east and south of a fixed point
  in Victoria Square (-34.9255, 138.6000), using an equirectangular projection. Across a box
  about 3 km wide the error is well under 0.1%, and the maths in the browser stays plain
  Euclidean.
- **Half-metre integer storage.** Every coordinate is stored as a whole number of half
  metres. That keeps the JSON small and is far finer than the map can show.
- **Buildings.** Outlines are repaired with Shapely if they're invalid, then simplified to
  0.6 m. The height comes from the `height` tag, or `building:levels` × 3.3 m + 1 m, or a
  typical 7 m or 10 m by footprint area when neither exists. Those estimated buildings are
  flagged, and the page draws their roofs a shade darker.
- **Walking network.** Every highway type a person can walk on is kept, except ways tagged
  `access=private`, `access=no` or `foot=no`. Only the largest connected component survives, so every pair of
  junctions has a route.
- **Degree-2 contraction.** A node with exactly two neighbours is just a bend in the road, so
  it folds into the segment that runs through it. The exception is a node where the road
  class changes, which stays so each segment has one class. What's left is 7,539 junctions
  and 11,602 segments. Each segment keeps its bend points for drawing.
- **Labels and default pins.** The script picks street label positions and landmark names,
  and places the default start near Adelaide Oval and the flag on Gouger St by Central
  Market.

### 3. One search file for the browser and Node: `docs/adelaide/graph.js`

`graph.js` is a plain script. In the browser it sets `window.AdelaideGraph`; under Node it is
a CommonJS module. The page and `tests/adelaide_routes.js` load the same file, so the
NetworkX tests in `tests/test_adelaide_routes.py` check the exact code the page runs, on 300
seeded random pairs of junctions.

The searches follow the grid rules: a FIFO queue for BFS and a binary heap for the others,
ordered by `(priority, insertion counter)`, with lazy deletion (a junction can sit in the
heap more than once, and stale copies are skipped when they come out) and a junction closed
the first time it is popped. Dijkstra and A\* count metres; BFS counts segments. A\*'s
heuristic is the straight-line distance to the flag.

`map.js` draws the map on a canvas in 2D or 3D and handles the controls. It doesn't search;
it calls `graph.js`.

### 4. Why edge lengths are measured on the stored points

A\* may close a junction the first time it pops it only if the heuristic is consistent: for
every segment from `u` to `v`, `h(u) <= length(u, v) + h(v)`. The heuristic is a straight
line between stored (rounded) junction positions.

An earlier version took segment lengths from the original, unrounded points. Rounding can
move a segment's two ends apart, so the straight line between the stored ends could be up to
0.7 m longer than the segment's measured length. That broke consistency, and A\* returned
routes up to 0.4 m longer than Dijkstra's.

Now `graph.js` measures every segment along its stored points when it loads. The straight
line between a segment's ends can never be longer than a path through those same points
(the triangle inequality), so the heuristic is consistent by construction.
`test_heuristic_is_consistent` checks every segment. The data file still carries the old
length (tenths of a metre, unrounded) in each segment's third field; `graph.js` ignores it.

### 5. The page

`docs/index.html` loads the map data with `<link rel="preload">`, so it downloads alongside
the scripts. CSS sizes the map before the data arrives, so nothing jumps when it appears.

From 1024 px wide the map fills the left of the window and a 400 px panel on the right
scrolls on its own; the page itself never scrolls. The panel has three numbered steps:

1. **Choose your walk.** From and To search the 11 landmarks and every named street
   (`text.js`: names that start with what you typed, then a word that does, then the rest;
   places first). A street starts at its junction nearest the street's middle. "Pick on map"
   turns the cursor into a crosshair until a click (Enter picks the middle of the map,
   Escape cancels); a plain click on the map sets the start, then the destination. A pin
   set on the map is named after the nearest named street ("Grenfell St") or landmark
   ("near Rundle Mall") within 60 m, or else "a path near" the nearest named street. Any new
   walk runs the searches and replays them at once; "Find routes" replays and reframes.
2. **Compare the routes.** One card per search. Pointing at a card, or focusing it, fades
   the other layers back on the map and shows that search's junctions and route; a click
   keeps it there until a second click.
3. **What just happened.** One sentence built from the run, then "Learn how it works",
   closed at first and remembered in localStorage.

The replay takes about 7 seconds whatever the junction counts: the three searches race at
one junction per step for 4.5 s (at most 40 ms a step), each route draws in 0.9 s once its
own search finishes, then a marker walks the shortest route. Steps advance with elapsed
time, not one per frame, so A\* visibly finishes first; the speed control scales that clock.
While paused or stepping during the race, a chip on the map names the junction the search
in focus (or the first still going) checked last, rings it, and gives its walking distance
from the start. That distance comes from running the same search to that junction, so
`graph.js` is unchanged. A first visit shows a welcome card
(remembered in localStorage); "Start with an example" plays the example walk and outlines
each step for 1.5 s, except under reduced motion. `tools/check_layout.js` checks the fit
in headless Chrome, in both themes, on a first and a return visit.
`docs/adelaide/palette.js` holds the map's light and dark colours; the page fades between
them with the theme. `docs/adelaide/index.html` forwards old links to the front page, and the
front page sends old grid links (`#view=`, `#map=`) on to `grid/`.

## Status

The feature list is complete, and Pathfinder is frozen: no further features are planned.
It holds the Adelaide CBD map (three searches racing on the real walking network, in 2D and
3D), the grid in 2D and 3D, the Step through debugger, the phone sheet, the latency benchmark
(BENCHMARKS.md), and the checks described above: the unit and NetworkX tests in CI, and the
layout and page checks in `tools/`.

Known limits. Nothing has been checked by hand in Safari (desktop or iOS), with a trackpad's
pinch and rotate gestures, or on a real phone; the pages have only been driven in headless
Chrome, with touch emulated for the phone sizes. From 768 to 1023 px the map sits above the
panel rather than beside a drawer. Benchmark timings come from one machine.
