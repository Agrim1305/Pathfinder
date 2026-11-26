/*
 * Grid page: state, controls, the timeline, results and the URL hash.
 * Searches: pathfinder.js through runs.js. Landscape: terrain.js.
 * Drawing: board.js. Camera and map input: shared/view.js. Theme: shared/theme.js.
 */
(function () {
  "use strict";
  const PF = window.Pathfinder, T = window.Terrain, Runs = window.Runs, Board = window.Board, Gen = window.Generate;
  const $ = (id) => document.getElementById(id);
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const MAPS = { detour: "Detour", choice: "Choice", small: "Small", maze: "Maze", open: "Open field", large: "Large" };
  const DRAW_MS = 1200, WALK_MS = 2400, THEME_FADE_MS = 300, STYLE_FADE_MS = 400;
  const PAINT = ["creek", "raise", "lower"]; // editing tools, Grid 2D only
  const POSE_3D = { th: -0.62, tilt: 0.98 };
  const OVERLAY = { bfs: "bfs", ucs: "skipped", astar: "astar" }; // map colour for each algorithm
  const QUEUE_KIND = {
    bfs: "First in, first out: cells leave in the order they joined.",
    ucs: "Binary min-heap, ordered by g, the cost so far.",
    astar: "Binary min-heap, ordered by f = g + h.",
  };
  const QUEUE_NOTE = {
    bfs: "A cell can join the queue twice, from two neighbours. The later copy is skipped as stale when it comes out.",
    ucs: "A cell can sit in the heap twice. There is no decrease-key, so the cheaper copy comes out first and the older one is skipped as stale.",
    astar: "A cell can sit in the heap twice. There is no decrease-key, so the cheaper copy comes out first and the older one is skipped as stale.",
  };
  const HINTS = {
    start: "Click a dry cell to move the start, or drag a pin.",
    end: "Click a dry cell to move the flag, or drag a pin.",
    creek: "Click or drag to add creek, or to dry it out. Right-drag to move the map.",
    raise: "Click or drag to raise the ground by 1. Right-drag to move the map.",
    lower: "Click or drag to lower the ground by 1. Right-drag to move the map.",
  };

  const S = {
    map: "detour", base: null, grid: null, start: null, end: null, tool: "start", note: "",
    layers: { explored: true, skipped: false, bfs: true, best: true, numbers: false },
    t: 0, playing: false, last: 0, speed: 1, // speed: the timeline's control, 1 is the normal pace
    hover: null, focus: null,
    // Step through's pause points: where Continue stops (cells are "r,c")
    pauses: { goal: true, stale: false, closedNb: false, improved: false, cells: new Set() },
    random: Gen.settings(), // seed, size, creeks and hills for map=random
    mode: "compare", algo: "astar", view: "2d", styleChoice: "auto", style: "terrain", fromStyle: "terrain", fadeStart: 0, fadeMs: THEME_FADE_MS,
  };
  let R = null, terrain = null, terrainKey = "", labels = [], view = null, lastHash = "", tl = null;
  let camKey = "", moving = false, settle = 0; // whether the camera is moving, for the lighter 3D surface
  let dbg = { R: null, algo: "" }; // Step through's recorded lines, for the current run and algorithm
  let sheet = null, press = null, fitTo = null; // the panel as a bottom sheet on a phone; a touch that may become a long press; where the last fit left the camera

  const rows = () => S.grid.length, cols = () => S.grid[0].length;
  const same = (a, b) => a[0] === b[0] && a[1] === b[1];
  const dry = ([r, c]) => S.grid[r][c] !== -1;
  const clamp01 = (x) => Math.max(0, Math.min(1, x));

  // ---------- timeline: one clock for the search, the routes and the marker ----------
  // Compare steps through the nodes taken off the queue and runs as long as
  // the longest search; Step through steps through the chosen search's lines.
  function timing() {
    const N = S.mode === "step" ? debugRun().events.length - 1 : R.longest, stepMs = Math.max(8, Math.min(60, 5000 / N)), searchEnd = N * stepMs;
    return { N, stepMs, searchEnd, total: searchEnd + DRAW_MS + WALK_MS };
  }
  const stepAt = (t) => Math.min(timing().N, Math.floor(t / timing().stepMs + 1e-9));

  function seek(t) {
    S.t = Math.max(0, Math.min(timing().total, t));
    renderTimeline();
    view.kick();
  }
  function seekStep(k) {
    const tm = timing();
    seek(k >= tm.N ? tm.total : k * tm.stepMs);
  }
  function pause() {
    S.playing = false;
    renderTimeline();
  }
  function play() {
    const tm = timing();
    if (S.t >= tm.total) S.t = 0;
    if (reduce) return seek(tm.total); // no animation: show the final state at once
    S.playing = true;
    S.last = performance.now();
    renderTimeline();
    view.kick();
  }

  // ---------- the run ----------
  function refresh(how) {
    const key = `${rows()}x${cols()}:${encodeGrid()}`;
    if (key !== terrainKey) {
      // only rebuild the landscape when the ground changed, not when a pin moved
      terrainKey = key;
      terrain = T.buildTerrain(S.grid);
      labels = mapLabels();
    }
    R = Runs.solve(S.grid, S.start, S.end);
    renderResults();
    renderSparkline();
    writeHash();
    S.playing = false;
    if (how === "replay") {
      S.t = 0;
      play();
    } else seek(timing().total);
    renderTools();
  }

  // "Creek, impassable" goes over the creek itself: its candidate spots are the
  // creek cells and the gaps between neighbouring ones, nearest the middle first.
  function creekLabel() {
    const g = S.grid, cells = [];
    g.forEach((row, r) => row.forEach((v, c) => v === -1 && cells.push([r, c])));
    if (!cells.length) return [];
    const mr = cells.reduce((a, [r]) => a + r, 0) / cells.length, mc = cells.reduce((a, [, c]) => a + c, 0) / cells.length;
    const spots = [];
    for (const [r, c] of cells) {
      spots.push([c + 0.5, r + 0.5]);
      if (g[r][c + 1] === -1) spots.push([c + 1, r + 0.5]);
      if (g[r + 1] && g[r + 1][c] === -1) spots.push([c + 0.5, r + 1]);
    }
    spots.sort((a, b) => (a[0] - mc - 0.5) ** 2 + (a[1] - mr - 0.5) ** 2 - ((b[0] - mc - 0.5) ** 2 + (b[1] - mr - 0.5) ** 2));
    return [{ text: "Creek, impassable", water: true, at: spots.slice(0, 60) }];
  }

  // "Hill, elevation 9" on the highest ground, with a leader line, in 3D only.
  function hillLabel() {
    const top = Math.max(...S.grid.flat());
    if (top < 1) return [];
    const at = [];
    S.grid.forEach((row, r) => row.forEach((v, c) => v === top && at.push([c + 0.5, r + 0.5])));
    return [{ text: `Hill, elevation ${top}`, leader: true, lift: 0.05, at }];
  }
  const mapLabels = () => creekLabel().concat(S.view === "3d" ? hillLabel() : []);

  // A bundled map, or map=random: generated from the seed, which may move on
  // to a later seed if this one leaves the pins unconnected.
  function loadMap(name, keep = {}) {
    S.map = MAPS[name] || name === "random" ? name : "detour";
    if (S.map === "random") {
      S.base = Gen.generate(S.random);
      S.random = Gen.settings(S.base);
    } else S.base = PF.parseMap(window.PATHFINDER_MAPS[S.map]);
    S.grid = keep.grid || S.base.grid.map((row) => row.slice());
    S.start = keep.start || S.base.start.slice();
    S.end = keep.end || S.base.end.slice();
    $("map").value = S.map;
    renderRandom();
  }

  function renderRandom() {
    const on = S.map === "random", r = S.random;
    $("randomRow").hidden = !on;
    $("map").querySelector('[value="random"]').textContent = on ? `Random, ${r.size} by ${r.size}` : "Random map";
    if (!on) return;
    $("rSize").value = r.size;
    $("rCreeks").value = r.creeks;
    $("rHills").value = r.hills;
    $("rSeed").textContent = `seed ${r.seed}`;
  }

  // A new seed from the browser's crypto source; the map itself only uses the seeded generator.
  function shuffle() {
    S.random.seed = crypto.getRandomValues(new Uint32Array(1))[0];
    loadMap("random");
    S.tool = "start";
    S.note = "";
    refresh("replay");
    fitBoard(false);
  }

  const edited = () => S.grid.some((row, r) => row.some((v, c) => v !== S.base.grid[r][c]));

  // ---------- URL hash: view, map, pins and any edits (theme.js adds theme) ----------
  const encodeGrid = () => S.grid.map((row) => row.map((v) => (v === -1 ? "x" : v)).join("")).join("");
  function decodeGrid(str, base) {
    if (!str || str.length !== base.rows * base.cols || !/^[0-9x]+$/.test(str)) return null;
    return base.grid.map((row, r) => row.map((_, c) => (str[r * base.cols + c] === "x" ? -1 : Number(str[r * base.cols + c]))));
  }
  function decodePin(str, grid) {
    const m = /^(\d+)-(\d+)$/.exec(str || "");
    if (!m) return null;
    const p = [Number(m[1]), Number(m[2])];
    return p[0] < grid.length && p[1] < grid[0].length && grid[p[0]][p[1]] !== -1 ? p : null;
  }
  function readHash() {
    const p = new URLSearchParams(location.hash.slice(1));
    S.view = p.get("view") === "3d" ? "3d" : "2d";
    S.mode = p.get("mode") === "step" ? "step" : "compare";
    S.algo = Runs.ALGOS.includes(p.get("algo")) ? p.get("algo") : "astar";
    S.styleChoice = T.STYLES[p.get("style")] ? p.get("style") : "auto";
    const name = MAPS[p.get("map")] || p.get("map") === "random" ? p.get("map") : "detour";
    if (name === "random") S.random = Gen.settings({ seed: p.get("seed"), size: p.get("size"), creeks: p.get("creeks"), hills: p.get("hills") });
    const base = name === "random" ? Gen.generate(S.random) : PF.parseMap(window.PATHFINDER_MAPS[name]);
    const grid = decodeGrid(p.get("g"), base) || base.grid.map((row) => row.slice());
    let start = decodePin(p.get("s"), grid), end = decodePin(p.get("e"), grid);
    if (!start || !end || same(start, end)) start = end = null;
    if (start === null && (grid[base.start[0]][base.start[1]] === -1 || grid[base.end[0]][base.end[1]] === -1)) return loadMap(name);
    loadMap(name, { grid, start: start || undefined, end: end || undefined });
  }
  function writeHash() {
    const p = new URLSearchParams(location.hash.slice(1));
    p.set("view", S.view);
    if (S.mode === "step") (p.set("mode", "step"), p.set("algo", S.algo));
    else (p.delete("mode"), p.delete("algo"));
    if (S.styleChoice === "auto") p.delete("style");
    else p.set("style", S.styleChoice);
    p.set("map", S.map);
    p.set("s", S.start.join("-"));
    p.set("e", S.end.join("-"));
    if (edited()) p.set("g", encodeGrid());
    else p.delete("g");
    for (const k of ["seed", "size", "creeks", "hills"]) {
      if (S.map === "random") p.set(k, S.random[k]);
      else p.delete(k);
    }
    lastHash = "#" + p;
    if (lastHash !== location.hash) history.replaceState(null, "", lastHash);
  }

  // ---------- clicking, dragging and painting cells ----------
  // In 2D, the cell under the point. In 3D the ground is not flat, so take the
  // cell whose centre is nearest on screen (only dry cells when placing a pin).
  function cellAt(X, Y, dryOnly) {
    if (view.cam.tilt < 0.01) {
      const [u, v] = view.unP(X, Y), r = Math.floor(v), c = Math.floor(u);
      return r >= 0 && r < rows() && c >= 0 && c < cols() ? [r, c] : null;
    }
    let best = null, bd = view.cam.k ** 2;
    for (let r = 0; r < rows(); r++)
      for (let c = 0; c < cols(); c++) {
        if (dryOnly && S.grid[r][c] === -1) continue;
        const [x, y] = view.P(c + 0.5, r + 0.5, terrain.heightAt(c + 0.5, r + 0.5) * terrain.zScale);
        const d = (x - X) ** 2 + (y - Y) ** 2;
        if (d < bd) (bd = d), (best = [r, c]);
      }
    return best;
  }
  function note(text) {
    S.note = text;
    renderTools();
  }

  function apply(cell, stroke) {
    const [r, c] = cell, tool = S.tool, g = S.grid;
    if (tool === "start" || tool === "end") {
      if (!dry(cell)) return note("Creek cells can't hold a pin.");
      if (same(cell, tool === "start" ? S.end : S.start)) return note(tool === "start" ? "The flag is already there." : "The start is already there.");
      S[tool] = cell;
      S.tool = tool === "start" ? "end" : "start";
      S.note = "";
      return refresh("replay");
    }
    if (stroke.done.has(r * cols() + c)) return;
    stroke.done.add(r * cols() + c);
    if (tool === "creek") {
      if (same(cell, S.start) || same(cell, S.end)) return note("Pins can't sit in the creek. Move the pin first.");
      stroke.mode = stroke.mode || (g[r][c] === -1 ? "dry" : "creek");
      if (stroke.mode === "creek" && g[r][c] !== -1) g[r][c] = -1;
      else if (stroke.mode === "dry" && g[r][c] === -1) g[r][c] = Math.max(0, S.base.grid[r][c]);
      else return;
    } else {
      if (g[r][c] === -1) return note("Creek cells have no ground to raise or lower.");
      const v = Math.max(0, Math.min(9, g[r][c] + (tool === "raise" ? 1 : -1)));
      if (v === g[r][c]) return note(tool === "raise" ? "9 is the highest ground." : "0 is the lowest ground.");
      g[r][c] = v;
    }
    S.note = "";
    refresh("end");
  }

  // Pressing on a pin drags it, whatever the tool. Paint tools take the press
  // too, unless Shift is held to move the map.
  function grab(X, Y, e) {
    const cell = cellAt(X, Y);
    if (!cell) return null;
    const pin = same(cell, S.start) ? "start" : same(cell, S.end) ? "end" : null;
    if (pin) {
      let moved = false;
      return {
        move(x, y) {
          const to = cellAt(x, y, true);
          if (!to || !dry(to) || same(to, S[pin]) || same(to, pin === "start" ? S.end : S.start)) return;
          S[pin] = to;
          moved = true;
          refresh("end");
        },
        up() {
          if (moved) refresh("replay");
          else apply(cell, { done: new Set() });
        },
      };
    }
    if (!PAINT.includes(S.tool) || S.view === "3d" || e.shiftKey) return null;
    const stroke = { done: new Set() };
    apply(cell, stroke);
    let lx = X, ly = Y;
    return {
      // a fast drag can jump several cells between events, so paint the cells in between too
      move(x, y) {
        const n = Math.max(1, Math.ceil(Math.hypot(x - lx, y - ly) / (view.cam.k / 4)));
        for (let i = 1; i <= n; i++) {
          const to = cellAt(lx + ((x - lx) * i) / n, ly + ((y - ly) * i) / n);
          if (to) apply(to, stroke);
        }
        lx = x;
        ly = y;
      },
      up() {},
    };
  }

  // ---------- drawing ----------
  function frame(now) {
    let busy = false;
    const tm = timing();
    if (S.playing) {
      // a frame's timestamp can be a little older than the moment Play was pressed
      S.t = Math.min(tm.total, S.t + Math.max(0, now - S.last) * S.speed);
      S.last = now;
      if (S.t >= tm.total) S.playing = false;
      busy = S.playing;
      renderTimeline();
    }
    let fade = 1;
    if (S.fadeStart) {
      fade = clamp01((now - S.fadeStart) / S.fadeMs);
      if (fade < 1) busy = true;
      else S.fadeStart = 0;
    }
    if (S.fadeStart === 0) S.fromStyle = S.style;
    // keyboard: the cell under the centre of the map is the cursor
    const focused = $("cv").matches(":focus-visible");
    const f = focused ? cellAt(view.W / 2, view.H / 2) : null;
    if (String(f) !== String(S.focus)) {
      S.focus = f;
      renderTip();
    }
    // While the camera moves, Grid 3D draws a lighter surface. 150 ms after the
    // last move, a timer draws the full detail again.
    const ck = [view.cam.th, view.cam.tilt, view.cam.k, view.cam.cx, view.cam.cy].join();
    if (ck !== camKey) {
      camKey = ck;
      moving = true;
      clearTimeout(settle);
      settle = setTimeout(() => {
        moving = false;
        view.kick();
      }, 150);
    }
    const after = S.t - tm.searchEnd;
    let k = stepAt(S.t), kf = Math.min(tm.N, S.t / tm.stepMs), step = null, debug = null;
    if (S.mode === "step") {
      // in Step through the timeline counts lines; the board shows the state after that line
      const st = debugRun().replay.to(k);
      k = kf = st.pops;
      step = { algo: S.algo, queue: queueCounts(st) };
      const cur = st.cur && st.cur.node;
      debug = { cur, nb: st.nb, arrow: st.nb ? [cur, st.nb.n] : st.cur && st.cur.parent ? [st.cur.parent, cur] : null };
    }
    Board.draw(view, {
      moving: moving && view.cam.tilt > 1e-3,
      terrain, grid: S.grid, R, labels, start: S.start, end: S.end,
      k, kf, rise: !reduce, routeFrac: clamp01(after / DRAW_MS), walkFrac: clamp01((after - DRAW_MS) / WALK_MS),
      style: S.style, fromStyle: S.fromStyle, fade,
      layers: S.layers, hover: S.hover, focus: S.focus,
      step, debug,
      controls: MapLabels.controlBoxes(view.canvas, document.querySelectorAll("#mapbox .map-tl > *, #mapbox .map-tr > *, #mapbox .map-bottom > *, #panel")),
    });
    if (S.hover || S.focus) placeTip();
    return busy;
  }

  // The map style follows the theme (Terrain in light, Night in dark) until you pick one.
  const styleFor = (theme) => (S.styleChoice === "auto" ? (theme === "dark" ? "night" : "terrain") : S.styleChoice);
  function setStyle(name, fadeMs) {
    const ov = T.STYLES[name].overlay, box = $("mapbox");
    for (const k in ov) box.style.setProperty("--ov-" + k, ov[k]); // layer swatches match the map
    box.parentElement.style.setProperty("--ov-run", ov[OVERLAY[S.algo]]); // the legend sits under the map
    box.classList.toggle("dark-map", T.STYLES[name].dark);
    renderStylePicker();
    if (name === S.style) return;
    S.fromStyle = S.style;
    S.style = name;
    S.fadeMs = fadeMs;
    S.fadeStart = fadeMs && !reduce ? performance.now() : 0;
    view.kick();
  }

  // ---------- map style picker: a button that opens a short list ----------
  const STYLE_ROWS = [["auto", "Match theme", "Terrain in light, Night in dark."]].concat(
    ["terrain", "topo", "clay", "night"].map((k) => [k, T.STYLES[k].label, T.STYLES[k].description]),
  );
  function swatches(key) {
    const keys = key === "auto" ? ["terrain", "night"] : [key];
    return keys.map((k) => [T.colourFor(k, 0, 0.7, false), T.colourFor(k, 6, 0.7, false), T.colourFor(k, 0, 0.7, true)]
      .map((c) => `<i style="background:${T.css(c)}"></i>`).join("")).join("");
  }
  function renderStylePicker() {
    const row = STYLE_ROWS.find((r) => r[0] === S.styleChoice);
    $("styleName").textContent = `Map style: ${row[1]}`;
    $("styleSw").innerHTML = swatches(S.styleChoice);
    $("styleMenu").innerHTML = STYLE_ROWS.map(([k, name, text]) =>
      `<button type="button" data-style="${k}" aria-pressed="${k === S.styleChoice}"><span class="sws">${swatches(k)}</span><b>${name}</b><span class="dim">${text}</span></button>`).join("");
  }
  function openStyles(open) {
    $("styleMenu").hidden = !open;
    $("styleBtn").setAttribute("aria-expanded", String(open));
  }

  // ---------- Step through: a debugger, one line of the code at a time (../debug.js) ----------
  function debugRun() {
    if (dbg.R !== R || dbg.algo !== S.algo) {
      const events = Debug.build(S.algo, S.grid, S.start, S.end);
      dbg = { R, algo: S.algo, events, replay: new Debug.Replay(events, rows(), cols()), at: -1, logN: 0, flash: false };
      $("log").replaceChildren();
    }
    return dbg;
  }
  // copies of each cell waiting in the queue, for the rings on the map
  function queueCounts(st) {
    const counts = new Int32Array(rows() * cols());
    for (const e of st.q) counts[e.node[0] * cols() + e.node[1]]++;
    return counts;
  }
  const cellName = ([r, c]) => `(${r},${c})`;
  const esc = (x) => String(x).replace(/&/g, "&amp;").replace(/</g, "&lt;");

  function renderDebug(i) {
    const d = debugRun();
    if (d.at === i) return;
    d.at = i;
    const st = d.replay.to(i), e = d.events[i], run = R[S.algo], cost = S.algo !== "bfs", E = d.events.length;
    // the code, with an arrow at the line that just ran
    const now = Debug.LINE[e.type];
    $("code").innerHTML = Debug.CODE[S.algo].map((line, n) => `<span class="ln${n === now ? " now" : ""}">${esc(line)}</span>`).join("");
    // the variables; a value that changes flashes briefly
    const c = st.cur, nb = st.nb, none = "none", unused = "not used";
    const vals = [
      ["node", c ? cellName(c.node) : none],
      ["parent", c && c.parent ? cellName(c.parent) : none],
      ["queue size", fmt(st.q.length)],
      ["g", !c ? none : cost ? c.g : unused],
      ["h", !c ? none : S.algo === "astar" ? c.h : unused],
      ["f", !c ? none : cost ? c.f : unused],
      ["neighbour", nb ? cellName(nb.n) : none],
      ["its new g", !nb ? none : nb.closed ? "skipped" : !nb.entry ? "pending" : cost ? nb.entry.g : unused],
      ["closed size", fmt(st.nClosed)],
    ];
    const box = $("vars");
    if (!box.children.length) box.innerHTML = vals.map(([name]) => `<div><dt>${name}</dt><dd class="mono"></dd></div>`).join("");
    vals.forEach(([, v], n) => {
      const item = box.children[n], dd = item.lastElementChild, text = String(v);
      if (dd.textContent === text) return;
      dd.textContent = text;
      if (!d.flash) return;
      item.classList.remove("changed");
      void item.offsetWidth; // restart the flash
      item.classList.add("changed");
    });
    d.flash = true;
    // the queue, front first: the node just popped struck out, the entry just pushed highlighted
    const SHOW = 5, out = [], h = (q) => (S.algo === "astar" ? q.h : 0);
    const row = (cls, num, q, tag) => `<tr class="${cls}"><td>${num}</td><td>${cellName(q.node)}</td><td class="num">${q.g}</td><td class="num h">${h(q)}</td><td class="num"><b>${q.f}</b></td><td class="tag">${tag}</td></tr>`;
    if (c && e.type !== "empty") out.push(row("popped", "out", c, e.type === "goal" && e.hit ? "the flag" : "just popped"));
    let next = (e.type === "goal" && e.hit) || e.type === "empty"; // nothing comes out once the search stops
    st.q.forEach((q, n) => {
      const pushed = q === st.pushed;
      if (n >= SHOW && !pushed) return;
      if (n >= SHOW && pushed) out.push(`<tr><td colspan="6" class="tag">&hellip;</td></tr>`);
      const stale = st.isClosed(q.node);
      let tag = stale ? "stale" : "";
      if (!stale && !next) (next = true), (tag = "next out");
      if (pushed) tag = tag ? "just pushed, " + tag : "just pushed";
      out.push(row(pushed ? "pushed" : tag === "next out" ? "next" : "", n + 1, q, tag));
    });
    if (!st.q.length) out.push('<tr><td colspan="6" class="tag">The queue is empty.</td></tr>');
    else if (st.q.length > SHOW) out.push(`<tr><td colspan="6" class="tag">${fmt(st.q.length)} in the queue in all</td></tr>`);
    $("qBody").innerHTML = out.join("");
    $("queue").classList.toggle("no-cost", !cost);
    $("queue").classList.toggle("no-h", S.algo === "ucs");
    // the log: one sentence for each line run so far, kept scrolled to the latest
    const log = $("log");
    if (d.logN > i + 1) {
      while (d.logN > i + 1) log.lastElementChild.remove(), d.logN--;
    }
    const frag = document.createDocumentFragment();
    for (; d.logN < i + 1; d.logN++) {
      const li = document.createElement("li"), b = document.createElement("button");
      b.type = "button";
      b.dataset.i = d.logN;
      b.textContent = Debug.sentence(S.algo, d.events[d.logN], run);
      li.appendChild(b);
      frag.appendChild(li);
    }
    log.appendChild(frag);
    const was = log.querySelector('[aria-current="step"]');
    if (was) was.removeAttribute("aria-current");
    log.lastElementChild.firstChild.setAttribute("aria-current", "step");
    log.scrollTop = log.scrollHeight;
    // the controls at either end
    for (const [id, at] of [["dbgLineBack", 0], ["dbgExpBack", 0], ["dbgContBack", 0], ["dbgLine", E - 1], ["dbgExp", E - 1], ["dbgCont", E - 1]]) $(id).setAttribute("aria-disabled", String(i === at));
  }

  function renderPauses() {
    const p = S.pauses, n = Debug.PAUSES.filter((k) => p[k]).length + p.cells.size;
    $("pauseN").textContent = n ? String(n) : "";
    document.querySelectorAll("[data-pause]").forEach((b) => (b.checked = p[b.dataset.pause]));
    $("cellPauses").innerHTML = [...p.cells].map((k) => `<li><span>a step on cell (${k})</span><button type="button" class="btn sq" data-unpause="${k}" aria-label="Remove the pause on cell (${k})">&times;</button></li>`).join("");
  }
  function togglePause(cell) {
    const k = cell.join(","), cells = S.pauses.cells;
    if (cells.has(k)) cells.delete(k);
    else cells.add(k);
    renderPauses();
    renderTip();
  }

  // Keep the place when switching between Compare and Step through, or
  // between searches: count the nodes taken off the queue so far.
  function keepStep(change) {
    const before = timing(), k = stepAt(S.t), done = S.t >= before.total;
    const pops = S.mode === "step" ? debugRun().replay.to(k).pops : k;
    change();
    const tm = timing();
    S.playing = false;
    const at = S.mode === "step" ? Debug.eventOfPop(debugRun().events, Math.min(pops, R[S.algo].nodes)) : Math.min(pops, tm.N);
    S.t = done ? tm.total : at * tm.stepMs;
  }

  function renderMode() {
    const step = S.mode === "step";
    document.querySelectorAll(".step-only").forEach((el) => (el.hidden = !step));
    document.querySelectorAll(".compare-only").forEach((el) => (el.hidden = step));
    document.querySelectorAll("[data-mode]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.mode === S.mode)));
    $("panel").dataset.show = S.mode; // the debugger fills the panel in Step through
    $("tip").classList.toggle("interactive", step);
    renderTip();
    document.querySelectorAll("[data-cam]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.cam === S.view)));
    document.querySelectorAll("[data-algo]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.algo === S.algo)));
    $("mapbox").parentElement.style.setProperty("--ov-run", T.STYLES[S.style].overlay[OVERLAY[S.algo]]);
    renderTimeline();
    view.kick();
  }

  // "Compare | Step through" at the top of the panel
  function setMode(m) {
    keepStep(() => (S.mode = m));
    writeHash();
    renderMode();
  }

  function setAlgo(a) {
    keepStep(() => (S.algo = a));
    writeHash();
    renderMode();
  }

  // ---------- 2D and 3D: the same run and camera, tilted ----------
  function setView(v, instant) {
    S.view = v;
    if (v === "3d" && PAINT.includes(S.tool)) S.tool = "start";
    document.querySelectorAll("[data-cam]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.cam === v)));
    view.mode3d = v === "3d";
    fitBoard(instant);
    labels = mapLabels();
    writeHash();
    renderTools();
    view.kick();
  }

  // ---------- page text ----------
  const fmt = (n) => n.toLocaleString("en-AU");

  function renderResults() {
    const h = Runs.headline(R);
    $("headline").textContent = h.title;
    $("summary").textContent = h.text;
    const best = Math.min(...Runs.ALGOS.map((a) => R[a].cost ?? Infinity));
    const fewest = Math.min(...Runs.ALGOS.map((a) => R[a].nodes));
    $("results").innerHTML =
      '<div class="res-head"><span>Algorithm</span><span>Effort</span><span>Steps</span></div>' +
      Runs.ALGOS.map((a) => {
        const x = R[a], badges = [];
        if (x.path && x.cost === best) badges.push("best route");
        if (x.nodes === fewest) badges.push("fewest nodes");
        return `<div class="res-row">
          <span class="nm"><i class="k ${a}"></i>${x.name}${badges.map((b) => `<span class="badge">${b}</span>`).join("")}</span>
          <span class="mono">${x.path ? x.cost : "none"}</span><span class="mono">${x.path ? x.steps : "none"}</span>
          <span class="bar"><i class="${a}" style="width:${(100 * x.nodes) / R.longest}%"></i></span>
          <span class="nodes"><b class="mono">${fmt(x.nodes)}</b> nodes taken off the queue (includes stale), found in ${Timing.formatMs(x.ms)}</span>
        </div>`;
      }).join("");
    const fewer = R.ucs.nodes - R.astar.nodes;
    $("callout").hidden = !R.astar.path;
    $("callout").innerHTML = fewer > 0
      ? `<p class="big mono">${fmt(fewer)}</p><p class="lead">fewer nodes taken off the queue than Dijkstra</p>
         <p class="sub">${R.skipped.length
           ? `${fmt(R.skipped.length)} ${R.skipped.length === 1 ? "cell" : "cells"} Dijkstra expanded ${R.skipped.length === 1 ? "was" : "were"} never expanded by A*. Turn on Cells A* skipped to see them hatched on the map.`
           : "A* expanded every cell Dijkstra did. It saves by taking fewer stale copies off its queue."}</p>`
      : `<p class="big mono">0</p><p class="lead">nodes saved by A* on this board</p>
         <p class="sub">A* takes the same ${fmt(R.astar.nodes)} nodes off the queue as Dijkstra. Every route of the same length ties, so the heuristic can't rank them.</p>`;
  }

  function renderSparkline() {
    const N = R.longest, W = 600, H = 56, peak = Math.max(1, ...Runs.ALGOS.map((a) => R[a].peak));
    const x = (i) => ((i / N) * W).toFixed(1), y = (v) => (H - 2 - (v / peak) * (H - 6)).toFixed(1);
    const line = (a) => `<polyline class="${a}" points="0,${y(1)} ${R[a].trace.map((t, i) => `${x(i + 1)},${y(t.frontier)}`).join(" ")}" />`;
    const marks = ["astar", "ucs"].filter((a) => R[a].path).map((a) => `<line class="flag ${a}" x1="${x(R[a].nodes)}" x2="${x(R[a].nodes)}" y1="0" y2="${H}" />`);
    $("spark").innerHTML = `${marks.join("")}${["bfs", "ucs", "astar"].map(line).join("")}<line id="cursor" x1="0" x2="0" y1="0" y2="${H}" />`;
    $("peaks").innerHTML = Runs.ALGOS.map((a) => `<span class="${a}">${R[a].name} peak ${R[a].peak}</span>`).join(", ");
    $("flags").innerHTML = ["astar", "ucs"].filter((a) => R[a].path)
      .map((a) => `<span style="left:${(100 * R[a].nodes) / N}%">${R[a].name} reaches the flag</span>`).join("");
  }

  function renderTimeline() {
    const tm = timing(), k = stepAt(S.t), state = S.playing ? "playing" : S.t >= tm.total ? "done" : "paused";
    if (S.mode === "step") {
      // the scrubber moves a line at a time; the label still counts nodes taken off the queue
      tl(k, tm.N, state, `Step ${fmt(debugRun().replay.to(k).pops)} of ${fmt(R[S.algo].nodes)}`);
      renderDebug(k);
      $("qKind").textContent = QUEUE_KIND[S.algo];
      $("qTip").dataset.tip = QUEUE_NOTE[S.algo];
    } else tl(k, tm.N, state, `Step ${fmt(k)} of ${fmt(tm.N)}`);
    // what the sheet shows at its lowest, on a phone
    $("sheetSummary").textContent = S.mode === "step"
      ? `Step ${fmt(debugRun().replay.to(k).pops)} of ${fmt(R[S.algo].nodes)}: ${Debug.sentence(S.algo, debugRun().events[k], R[S.algo])}`
      : Runs.headline(R).title;
    const cur = $("cursor");
    if (cur) cur.setAttribute("x1", ((k / tm.N) * 600).toFixed(1)), cur.setAttribute("x2", ((k / tm.N) * 600).toFixed(1));
  }

  function renderTools() {
    document.querySelectorAll("[data-tool]").forEach((b) => {
      b.setAttribute("aria-pressed", String(b.dataset.tool === S.tool));
      b.hidden = S.view === "3d" && PAINT.includes(b.dataset.tool);
    });
    document.querySelectorAll("[data-layer]").forEach((b) => (b.checked = S.layers[b.dataset.layer]));
    $("hint").textContent = S.note || HINTS[S.tool];
    // turning and tilting are 3D only
    $("help").textContent = S.view === "3d" ? "Drag to move the map. Right-drag or Ctrl and drag to turn and tilt it. Scroll or pinch to zoom." : "Drag to move the map. Scroll or pinch to zoom.";
    $("resetMap").hidden = !edited();
  }

  // ---------- tooltip: the A* numbers for the cell under the pointer or the keyboard cursor ----------
  function tipText([r, c]) {
    const v = S.grid[r][c], k = r * cols() + c, A = S.mode === "step" ? R[S.algo] : R.astar;
    const head = v === -1 ? `Cell (${r}, ${c}), creek` : `Cell (${r}, ${c}), elevation ${v}`;
    const pin = same([r, c], S.start) ? "The start. " : same([r, c], S.end) ? "The flag. " : "";
    if (v === -1) return [head, "Creek, impassable"];
    const s = A.closeStep[k];
    if (s >= 0) {
      const t = A.trace[s], h = t.f - t.g;
      const cost = A.algo === "astar" ? `g ${t.g} + h ${h} = f ${t.f}` : A.algo === "ucs" ? `g ${t.g}` : null;
      return [head].concat(cost ? [cost] : [], `${pin}${A.name} expanded it at step ${s + 1} of ${A.nodes}`);
    }
    return [head, pin + (A.reached[k] ? `In ${A.name}'s queue, never expanded` : `Never reached by ${A.name}`)];
  }
  function renderTip() {
    const cell = S.hover || S.focus, tip = $("tip");
    tip.hidden = !cell;
    if (!cell) return;
    let html = tipText(cell).map((l, i) => (i ? `<span class="mono">${l}</span>` : `<b>${l}</b>`)).join("");
    // Step through: pause the debugger whenever this cell is pushed or popped
    if (S.mode === "step" && dry(cell)) {
      const on = S.pauses.cells.has(cell.join(","));
      html += `<button type="button" class="btn tip-btn" data-cellpause="${cell.join(",")}">${on ? "Remove the pause here" : "Pause on this cell"}</button>`;
      if (cell === S.focus && !S.hover) html += `<span class="tip-key">or press P</span>`;
    }
    tip.innerHTML = html;
  }
  function placeTip() {
    const cell = S.hover || S.focus, tip = $("tip");
    if (!cell || tip.hidden) return;
    const [X, Y] = view.P(cell[1] + 1, cell[0], terrain.heightAt(cell[1] + 1, cell[0]) * terrain.zScale);
    // in Step through the tooltip overlaps the cell's edge, so the pointer can reach its button
    const w = tip.offsetWidth, h = tip.offsetHeight, x = Math.min(view.W - w - 8, Math.max(8, X + (S.mode === "step" ? -6 : 6)));
    let y = Math.min(view.H - h - 8, Math.max(8, Y));
    // Pushed back onto a narrow map, the tooltip could cover its own cell: then it goes above the cell, or below.
    const z = (u, v) => terrain.heightAt(u, v) * terrain.zScale, mid = view.P(cell[1] + 0.5, cell[0] + 0.5, z(cell[1] + 0.5, cell[0] + 0.5));
    if (x < mid[0] + 6 && x + w > mid[0] - 6 && y < mid[1] + 6 && y + h > mid[1] - 6) {
      const above = view.P(cell[1] + 0.5, cell[0], z(cell[1] + 0.5, cell[0]))[1] - h - 8, below = view.P(cell[1] + 0.5, cell[0] + 1, z(cell[1] + 0.5, cell[0] + 1))[1] + 8;
      y = above >= 8 ? above : Math.min(view.H - h - 8, below);
    }
    tip.style.transform = `translate(${x}px, ${y}px)`;
  }

  // ---------- controls ----------
  // Frame the whole board between the buttons at the top of the map and the
  // timeline along the bottom; in 3D leave room for the hills.
  function fitBoard(instant) {
    const pts = [0, 0, cols(), rows()], d3 = view.mode3d;
    // on a phone, the board fits the map that shows above the sheet; in 3D the hill needs some of that room
    const phone = UI.phoneFit($("mapbox"), sheet.shown());
    if (phone && d3) (phone.fill[1] *= 0.72), (phone.nudge += 0.12 * phone.fill[1] * view.H);
    Object.assign(view.fitOpts, d3 ? { fill: [0.84, 0.62], nudge: 18 } : { fill: [0.86, 0.78], nudge: -12 }, phone);
    const pose = d3 ? POSE_3D : { th: 0, tilt: 0 };
    const k = view.framing(pts, pose.th, pose.tilt).k;
    view.kRange = [k * 0.6, k * 8];
    view.fit(pts, instant);
    fitTo = view.tween ? view.tween.to : Object.assign({}, view.cam);
  }
  // On a phone, when the sheet settles at peek or half, fit the board again
  // in the map that still shows, unless a finger is on the map or it has been moved by hand
  // since the last fit.
  function sheetMoved(snap) {
    if (snap === "full" || !view || !sheet || !sheet.phone() || view.drag || view.pinch || view.grabbed || view.ptrs.size) return;
    const moved = view.tween ? view.tween.to !== fitTo : fitTo && ["th", "tilt", "k", "cx", "cy"].some((k) => Math.abs(view.cam[k] - fitTo[k]) > 1e-6 * (1 + Math.abs(fitTo[k])));
    if (!moved) fitBoard(false);
  }
  // The board's box on screen, every corner at its height: for tools/check_layout.js.
  window.gridBoardBox = () => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let r = 0; r <= rows(); r++)
      for (let c = 0; c <= cols(); c++) {
        const [x, y] = view.P(c, r, terrain.heightAt(c, r) * terrain.zScale);
        (x0 = Math.min(x0, x)), (y0 = Math.min(y0, y)), (x1 = Math.max(x1, x)), (y1 = Math.max(y1, y));
      }
    return [x0, y0, x1, y1];
  };

  function bind() {
    const sel = $("map");
    for (const [name, label] of Object.entries(MAPS)) {
      const m = PF.parseMap(window.PATHFINDER_MAPS[name]);
      sel.add(new Option(`${label}, ${m.rows} by ${m.cols}`, name));
    }
    sel.add(new Option("Random map", "random"));
    $("shuffle").addEventListener("click", shuffle);
    for (const [id, key] of [["rSize", "size"], ["rCreeks", "creeks"], ["rHills", "hills"]])
      $(id).addEventListener("change", (e) => {
        // same seed, new settings
        S.random = Gen.settings(Object.assign({}, S.random, { [key]: e.target.value }));
        loadMap("random");
        S.note = "";
        refresh("replay");
        fitBoard(false);
      });
    sel.addEventListener("change", () => {
      if (sel.value === "random") return shuffle();
      loadMap(sel.value);
      S.tool = "start";
      S.note = "";
      refresh("replay");
      fitBoard(false);
    });
    document.querySelectorAll("[data-tool]").forEach((b) => b.addEventListener("click", () => {
      S.tool = b.dataset.tool;
      S.note = "";
      renderTools();
    }));
    document.querySelectorAll("[data-layer]").forEach((b) => b.addEventListener("change", () => {
      S.layers[b.dataset.layer] = b.checked;
      view.kick();
    }));
    UI.popover($("layersBtn"), $("layersPanel"), () => view && view.kick());
    const about = UI.popover($("aboutBtn"), $("aboutPanel"), () => view && view.kick());
    // "?" in the header opens the same help: about the board and moving the map
    $("helpBtn").addEventListener("click", (e) => {
      e.stopPropagation();
      about($("aboutPanel").hidden);
    });
    $("resetPins").addEventListener("click", () => {
      const s = S.base.start, e = S.base.end;
      if (!dry(s) || !dry(e)) return note("A pin's first cell is creek now. Reset the map first.");
      S.start = s.slice();
      S.end = e.slice();
      S.tool = "start";
      S.note = "";
      refresh("replay");
    });
    $("resetMap").addEventListener("click", () => {
      S.grid = S.base.grid.map((row) => row.slice());
      const moved = !dry(S.start) || !dry(S.end);
      if (moved) {
        S.start = S.base.start.slice();
        S.end = S.base.end.slice();
      }
      S.note = moved ? "The map is back to how it started, and so are the pins." : "";
      refresh("end");
    });
    sheet = UI.sheet($("panel"), $("sheetHandle"), { dock: $("timeline"), onChange: sheetMoved }); // the timeline moves into the sheet at half and full
    tl = UI.timeline($("timeline"), {
      toggle: () => (S.playing ? pause() : play()),
      step: (d) => {
        S.playing = false;
        seekStep(Math.max(0, Math.min(timing().N, stepAt(S.t) + d)));
      },
      seek: (k) => {
        S.playing = false;
        seekStep(k);
      },
      speed: (x) => (S.speed = x),
    });
    document.querySelectorAll("[data-mode]").forEach((b) => b.addEventListener("click", () => setMode(b.dataset.mode)));
    document.querySelectorAll("[data-cam]").forEach((b) => b.addEventListener("click", () => setView(b.dataset.cam, false)));
    document.querySelectorAll("[data-algo]").forEach((b) => b.addEventListener("click", () => setAlgo(b.dataset.algo)));
    // the debugger: a line, an expansion or to the next pause point, forward or back
    const go = (move) => () => {
      const d = debugRun(), i = stepAt(S.t), j = move(d.events, i);
      S.playing = false;
      seekStep(j);
    };
    for (const [id, move] of [
      ["dbgLine", (E, i) => Debug.line(E, i, 1)], ["dbgLineBack", (E, i) => Debug.line(E, i, -1)],
      ["dbgExp", (E, i) => Debug.expansion(E, i, 1)], ["dbgExpBack", (E, i) => Debug.expansion(E, i, -1)],
      ["dbgCont", (E, i) => Debug.cont(E, i, 1, S.pauses)], ["dbgContBack", (E, i) => Debug.cont(E, i, -1, S.pauses)],
    ]) {
      const b = $(id), run = go(move);
      b.addEventListener("click", () => b.getAttribute("aria-disabled") !== "true" && run());
    }
    $("log").addEventListener("click", (e) => {
      const b = e.target.closest("[data-i]");
      if (!b) return;
      S.playing = false;
      seekStep(Number(b.dataset.i));
    });
    UI.popover($("pauseBtn"), $("pausePanel"));
    document.querySelectorAll("[data-pause]").forEach((b) => b.addEventListener("change", () => ((S.pauses[b.dataset.pause] = b.checked), renderPauses())));
    $("cellPauses").addEventListener("click", (e) => {
      const b = e.target.closest("[data-unpause]");
      if (b) togglePause(b.dataset.unpause.split(",").map(Number));
    });
    $("tip").addEventListener("click", (e) => {
      const b = e.target.closest("[data-cellpause]");
      if (b) togglePause(b.dataset.cellpause.split(",").map(Number));
    });
    // the pointer can move from a cell onto its tooltip (Step through) without losing it
    $("tip").addEventListener("pointerleave", (e) => {
      if (e.relatedTarget === $("cv")) return;
      S.hover = null;
      renderTip();
      view.kick();
    });
    renderPauses();
    $("styleBtn").addEventListener("click", () => openStyles($("styleMenu").hidden));
    $("styleMenu").addEventListener("click", (e) => {
      const b = e.target.closest("[data-style]");
      if (!b) return;
      S.styleChoice = b.dataset.style;
      setStyle(styleFor(PathfinderTheme.current()), STYLE_FADE_MS);
      writeHash();
      openStyles(false);
      $("styleBtn").focus();
    });
    document.addEventListener("click", (e) => {
      if (!e.target.closest(".style-pick")) openStyles(false);
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !$("styleMenu").hidden) {
        openStyles(false);
        $("styleBtn").focus();
      }
    });
    $("fit").addEventListener("click", () => fitBoard(false));

    const cv = $("cv");
    cv.addEventListener("pointermove", (e) => {
      if (e.buttons) return;
      const r = cv.getBoundingClientRect(), cell = cellAt(e.clientX - r.left, e.clientY - r.top);
      if (String(cell) === String(S.hover)) return;
      S.hover = cell;
      renderTip();
      view.kick();
    });
    // Step through on a touch screen: a long press on a cell pauses on it (or
    // stops pausing on it) and shows its tooltip, without the tap that follows
    // moving a pin.
    cv.addEventListener("pointerdown", (e) => {
      if (e.pointerType !== "touch") return;
      S.longPressed = false; // (a long press on a pin leaves it set: the pin's drag takes the release)
      if (S.tipPinned) (S.tipPinned = false), (S.hover = null), renderTip();
      if (S.mode !== "step") return;
      const r = cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
      press = { x: e.clientX, y: e.clientY, timer: setTimeout(() => {
        press = null;
        const cell = cellAt(x, y, true);
        if (!cell || !dry(cell)) return;
        togglePause(cell);
        S.hover = cell;
        S.tipPinned = S.longPressed = true;
        renderTip();
        view.kick();
        if (navigator.vibrate) navigator.vibrate(10);
      }, 550) };
    });
    const endPress = () => press && (clearTimeout(press.timer), (press = null));
    cv.addEventListener("pointermove", (e) => press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 8 && endPress());
    cv.addEventListener("pointerup", endPress);
    cv.addEventListener("pointercancel", endPress);
    cv.addEventListener("pointerleave", (e) => {
      if (S.tipPinned) return; // a long press's tooltip stays until the next touch
      if (S.mode === "step" && $("tip").contains(e.relatedTarget)) return;
      S.hover = null;
      renderTip();
      view.kick();
    });
    cv.addEventListener("keydown", (e) => {
      if ((e.key === "Enter" || e.key === " ") && S.focus) {
        e.preventDefault();
        apply(S.focus, { done: new Set() });
      } else if ((e.key === "p" || e.key === "P") && S.mode === "step" && S.focus && dry(S.focus)) togglePause(S.focus);
    });
    cv.addEventListener("focus", () => view.kick());
    cv.addEventListener("blur", () => view.kick());
    addEventListener("resize", () => view.resize());
    // A pasted link: rerun only if the board or the pins changed, so switching
    // view or style keeps the run and the timeline.
    addEventListener("hashchange", () => {
      if (location.hash === lastHash) return;
      const runKey = () => [S.map, S.start, S.end, rows(), encodeGrid()].join("|");
      const before = runKey(), viewBefore = S.view;
      readHash();
      if (runKey() !== before) {
        refresh("end");
        fitBoard(false);
      }
      if (S.view !== viewBefore) setView(S.view, false);
      renderMode();
      setStyle(styleFor(PathfinderTheme.current()), STYLE_FADE_MS);
    });
  }

  // ---------- start ----------
  bind();
  readHash();
  view = new MapView($("cv"), {
    mode3d: S.view === "3d",
    pose3d: POSE_3D,
    height: () => $("mapbox").clientHeight, // the map box sets the size (../shared/layout.css)
    draw: frame,
    pick: (X, Y) => {
      if (S.longPressed) return (S.longPressed = false); // that press paused on a cell
      const cell = cellAt(X, Y, S.view === "3d");
      if (cell) apply(cell, { done: new Set() });
    },
    grab,
    keyStep: 1,
    fit: { minSpan: 1, kRange: [2, 400] }, // fitBoard() sets the rest
  });
  view.bindButtons($("ctl"));
  setStyle(styleFor(PathfinderTheme.current()), 0);
  PathfinderTheme.onChange((theme, fade) => setStyle(styleFor(theme), fade ? THEME_FADE_MS : 0));
  fitBoard(true);
  // open on the finished run, so the first view already makes the point
  refresh("end");
  renderMode();
})();
