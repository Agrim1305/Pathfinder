/*
 * Step through as a debugger: one search, one line of pseudocode at a time.
 *
 * build() records a search as line events, in the order the search in
 * pathfinder.js runs them: push the start, then for each node taken off the
 * queue: pop, the goal check, the stale check (already closed?), close, and
 * for each neighbour the closed check and, if it is open, the push. It uses
 * the same neighbour order, step costs, heuristic and (priority, counter)
 * ordering, and tests/test_debug.js checks every event against the trace the
 * real search records. Replay rebuilds the state at any event by applying
 * the recording from the start, so stepping back is exact. Pause points
 * and the event log's sentences are worked out from the events too.
 *
 * Pure code, no DOM. In the browser it sets window.Debug; in Node it is a
 * CommonJS module.
 */
(function (root) {
  "use strict";
  const node = typeof module !== "undefined" && module.exports;
  const PF = node ? require("./pathfinder.js") : root.Pathfinder;

  // The pseudocode, and the line each kind of event runs.
  const CODE = {
    bfs: ["queue.push(start)", "while queue is not empty:", "  node = queue.pop_front()", "  if node is goal: return path", "  if node in closed: continue", "  closed.add(node)", "  for n in neighbours(node):", "    if n not in closed:", "      queue.push(n)", "return no route"],
    ucs: ["heap.push(start, priority 0)", "while heap is not empty:", "  node = heap.pop_min()", "  if node is goal: return path", "  if node in closed: continue", "  closed.add(node)", "  for n in neighbours(node):", "    if n not in closed:", "      heap.push(n, g + cost(node, n))", "return no route"],
    astar: ["heap.push(start, priority h(start))", "while heap is not empty:", "  node = heap.pop_min()", "  if node is goal: return path", "  if node in closed: continue", "  closed.add(node)", "  for n in neighbours(node):", "    if n not in closed:", "      heap.push(n, g + cost(node, n) + h(n))", "return no route"],
  };
  const LINE = { init: 0, pop: 2, goal: 3, stale: 4, close: 5, nb: 7, push: 8, empty: 9 };
  const PAUSES = ["goal", "stale", "closedNb", "improved"];

  const before = (a, b) => (a.f !== b.f ? a.f < b.f : a.c < b.c); // the queue's order: priority, then counter

  // Line events for one search. An entry is { node, g, h, f, c, parent }:
  // c is the push counter that breaks ties, as in pathfinder.js.
  function build(algo, grid, start, end) {
    const rows = grid.length, cols = grid[0].length, [er, ec] = end;
    const h = (r, c) => (algo === "astar" ? Math.abs(r - er) + Math.abs(c - ec) : 0);
    const closed = new Uint8Array(rows * cols), best = new Float64Array(rows * cols).fill(Infinity);
    const q = [], events = [];
    let counter = 0, pop = -1;
    const insert = (e) => {
      let lo = 0, hi = q.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (before(q[mid], e)) lo = mid + 1;
        else hi = mid;
      }
      q.splice(lo, 0, e);
    };
    const first = { node: start, g: 0, h: h(...start), f: h(...start), c: 0, parent: null };
    best[start[0] * cols + start[1]] = 0;
    insert(first);
    events.push({ type: "init", entry: first, pop });
    while (q.length) {
      const item = q.shift(), [r, c] = item.node, k = r * cols + c;
      pop++;
      events.push({ type: "pop", item, pop });
      const goal = r === er && c === ec;
      events.push({ type: "goal", item, pop, hit: goal });
      if (goal) return events;
      const stale = !!closed[k];
      events.push({ type: "stale", item, pop, hit: stale });
      if (stale) continue;
      closed[k] = 1;
      events.push({ type: "close", item, pop });
      for (const n of PF.getNeighbours(r, c, rows, cols, grid)) {
        const nk = n[0] * cols + n[1];
        events.push({ type: "nb", item, pop, n, closed: !!closed[nk] });
        if (closed[nk]) continue;
        counter++;
        const g = algo === "bfs" ? 0 : item.g + PF.stepCost(grid, r, c, n[0], n[1]);
        const entry = { node: n, g, h: h(...n), f: algo === "bfs" ? 0 : g + h(...n), c: counter, parent: item.node };
        // a cheaper way to a cell already waiting in the queue (BFS counts no cost)
        const improved = algo !== "bfs" && best[nk] < Infinity && g < best[nk];
        events.push({ type: "push", item, pop, n, entry, improved, was: best[nk] < Infinity ? best[nk] : null });
        best[nk] = Math.min(best[nk], g);
        insert(entry);
      }
    }
    events.push({ type: "empty", pop });
    return events;
  }

  // The search's state after any event, rebuilt by applying the events in order.
  class Replay {
    constructor(events, rows, cols) {
      this.events = events;
      this.cols = cols;
      this.size = rows * cols;
      this.reset();
    }
    reset() {
      this.i = -1;
      this.q = [];
      this.closed = new Uint8Array(this.size);
      this.nClosed = 0;
      this.pops = 0;
      this.cur = null; // the node being expanded
      this.nb = null; // the neighbour being checked
      this.pushed = null; // the entry this event pushed
    }
    apply(e) {
      this.pushed = null;
      if (e.type === "init") this.q.push(e.entry);
      else if (e.type === "pop") {
        this.q.shift();
        this.pops++;
        this.cur = e.item;
        this.nb = null;
      } else if (e.type === "close") {
        this.closed[e.item.node[0] * this.cols + e.item.node[1]] = 1;
        this.nClosed++;
      } else if (e.type === "nb") this.nb = { n: e.n, closed: e.closed, entry: null };
      else if (e.type === "push") {
        let lo = 0, hi = this.q.length;
        while (lo < hi) {
          const mid = (lo + hi) >> 1;
          if (before(this.q[mid], e.entry)) lo = mid + 1;
          else hi = mid;
        }
        this.q.splice(lo, 0, e.entry);
        this.nb = { n: e.n, closed: false, entry: e.entry };
        this.pushed = e.entry;
      } else if (e.type === "empty") this.cur = this.nb = null;
    }
    // Move to event i, forward from here or again from the start.
    to(i) {
      i = Math.max(0, Math.min(this.events.length - 1, i));
      if (i < this.i) this.reset();
      while (this.i < i) this.apply(this.events[++this.i]);
      return this;
    }
    // A plain copy of the state, for tests and for spotting what changed.
    snapshot() {
      return {
        i: this.i, pops: this.pops, nClosed: this.nClosed, cur: this.cur, nb: this.nb, pushed: this.pushed,
        q: this.q.map((e) => [e.node.join(), e.g, e.f, e.c]).join(";"),
        closed: Array.from(this.closed).join(""),
      };
    }
    isClosed([r, c]) {
      return !!this.closed[r * this.cols + c];
    }
  }

  // ---------- moving through the events ----------
  const key = ([r, c]) => r + "," + c;
  // Does event e stop Continue? pauses: { goal, stale, closedNb, improved, cells: Set of "r,c" }
  function pausesAt(e, p) {
    return (
      (p.goal && e.type === "goal" && e.hit) ||
      (p.stale && e.type === "stale" && e.hit) ||
      (p.closedNb && e.type === "nb" && e.closed) ||
      (p.improved && e.type === "push" && e.improved) ||
      (p.cells && p.cells.size > 0 && ((e.type === "pop" && p.cells.has(key(e.item.node))) || (e.type === "push" && p.cells.has(key(e.n)))))
    );
  }
  // The next (dir 1) or previous (dir -1) event that matches, or the last or first event.
  function seekTo(events, i, dir, match) {
    for (let j = i + dir; j >= 0 && j < events.length; j += dir) if (match(events[j])) return j;
    return dir > 0 ? events.length - 1 : 0;
  }
  const line = (events, i, dir) => Math.max(0, Math.min(events.length - 1, i + dir));
  const expansion = (events, i, dir) => seekTo(events, i, dir, (e) => e.type === "close");
  const cont = (events, i, dir, p) => seekTo(events, i, dir, (e) => pausesAt(e, p));
  // The event where the k-th node comes off the queue (k from 1), for keeping
  // a place when switching between Compare and Step through.
  function eventOfPop(events, k) {
    if (k <= 0) return 0;
    const j = events.findIndex((e) => e.type === "pop" && e.pop === k - 1);
    return j < 0 ? events.length - 1 : j;
  }

  // ---------- the event log, one plain sentence per line ----------
  const cell = ([r, c]) => `(${r},${c})`;
  function costText(algo, e) {
    if (algo === "astar") return `: g ${e.g} + h ${e.h} = ${e.f}`;
    if (algo === "ucs") return ` with g ${e.g}`;
    return "";
  }
  function sentence(algo, e, run) {
    switch (e.type) {
      case "init":
        return `Pushed the start ${cell(e.entry.node)}${costText(algo, e.entry)}`;
      case "pop":
        return `Popped ${cell(e.item.node)}${costText(algo, e.item)}`;
      case "goal":
        return e.hit
          ? `${cell(e.item.node)} is the flag, so the search stops: the route ${algo === "bfs" ? `takes ${run.steps} steps` : `costs ${run.cost}`}`
          : `${cell(e.item.node)} is not the flag`;
      case "stale":
        return e.hit ? `${cell(e.item.node)} is already closed: a stale copy, skipped` : `${cell(e.item.node)} is not closed yet`;
      case "close":
        return `Closed ${cell(e.item.node)}`;
      case "nb":
        return e.closed ? `Neighbour ${cell(e.n)} is already closed: skipped` : `Neighbour ${cell(e.n)} is not closed`;
      case "push":
        return `Pushed ${cell(e.n)}${costText(algo, e.entry)}${e.improved ? `, cheaper than its g ${e.was} so far` : ""}`;
      default:
        return "The queue is empty, so there is no route";
    }
  }

  const api = { CODE, LINE, PAUSES, build, Replay, pausesAt, line, expansion, cont, eventOfPop, sentence, cell };
  if (node) module.exports = api;
  else root.Debug = api;
})(typeof window !== "undefined" ? window : globalThis);
