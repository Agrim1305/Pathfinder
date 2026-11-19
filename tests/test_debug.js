// Checks the Step through debugger (docs/debug.js) against the real search.
//   - On every bundled map, for all three searches, the line events take the
//     same nodes off the queue as the trace pathfinder.js records, stale and
//     goal alike, push and skip the same neighbours, and after every line the
//     queue and closed sizes match the trace (the queue's first entries too).
//   - Stepping forward then back, by a line, an expansion or to a pause
//     point, returns exactly the same state.
//   - On Detour, each pause point stops at exactly the right events.
// Run from the project root: node tests/test_debug.js
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const PF = require("../docs/pathfinder.js");
const Debug = require("../docs/debug.js");

let checks = 0;
const ok = (cond, msg) => (assert.ok(cond, msg), checks++);
const same = ([a, b], [c, d]) => a === c && b === d;
const maps = fs.readdirSync(path.join(__dirname, "..", "maps")).filter((f) => f.endsWith(".txt")).map((f) => f.slice(0, -4));
const load = (m) => PF.parseMap(fs.readFileSync(path.join(__dirname, "..", "maps", m + ".txt"), "utf8"));
const trace = (algo, m) => {
  const t = [];
  PF.search(algo, m.rows, m.cols, m.start, m.end, m.grid, "manhattan", t);
  return t;
};

// ---------- every line against the real trace ----------
for (const name of maps) {
  const m = load(name);
  for (const algo of ["bfs", "ucs", "astar"]) {
    const where = `${name}, ${algo}`, T = trace(algo, m), E = Debug.build(algo, m.grid, m.start, m.end);
    const R = new Debug.Replay(E, m.rows, m.cols);
    let size = 0, closed = 0, p = -1, pushed = 0, skipped = 0;
    const endOfExpansion = () => {
      // the trace notes the queue after each node taken off it
      if (p < 0) return;
      const t = T[p];
      assert.strictEqual(pushed, t.pushed, `${where}: pushes for node ${p}`);
      assert.strictEqual(skipped, t.skipped, `${where}: closed neighbours skipped for node ${p}`);
      assert.strictEqual(R.q.length, t.frontier, `${where}: queue size after node ${p}`);
      const front = R.q.slice(0, t.queue.length).map((e) => ({ node: e.node, g: e.g, f: e.f, stale: R.isClosed(e.node) }));
      assert.deepStrictEqual(front, t.queue, `${where}: the queue's first entries after node ${p}`);
      checks += 5;
    };
    E.forEach((e, i) => {
      if (e.type === "pop") endOfExpansion();
      R.to(i);
      if (e.type === "init") size = 1;
      else if (e.type === "pop") {
        p++;
        size--;
        pushed = skipped = 0;
        const t = T[p];
        assert.ok(t && same(e.item.node, t.node) && e.item.g === t.g && e.item.f === t.f, `${where}: node ${p} taken off the queue`);
        checks++;
      } else if (e.type === "goal") assert.strictEqual(e.hit, T[p].goal, `${where}: goal check ${p}`);
      else if (e.type === "stale") assert.strictEqual(e.hit, T[p].stale, `${where}: stale check ${p}`);
      else if (e.type === "close") closed++;
      else if (e.type === "nb" && e.closed) skipped++;
      else if (e.type === "push") (size++, pushed++);
      // every line: the queue and closed sizes
      assert.strictEqual(R.q.length, size, `${where}: queue size at line ${i}`);
      assert.strictEqual(R.nClosed, closed, `${where}: closed size at line ${i}`);
      checks += 2;
    });
    endOfExpansion();
    ok(p === T.length - 1, `${where}: every node the trace took off the queue, and no more`);
    ok(!!T[T.length - 1].goal === (E[E.length - 1].type === "goal"), `${where}: ends the same way`);
  }
}

// ---------- forward then back gives the same state ----------
const detour = load("detour");
for (const algo of ["bfs", "ucs", "astar"]) {
  const E = Debug.build(algo, detour.grid, detour.start, detour.end);
  const R = new Debug.Replay(E, detour.rows, detour.cols);
  const at = (i) => R.to(i).snapshot();
  const P = { goal: true, stale: true, closedNb: false, improved: true, cells: new Set(["4,4"]) };
  for (let i = 0; i < E.length; i += 7) {
    const here = at(i);
    for (const [fwd, back, what] of [
      [(j) => Debug.line(E, j, 1), (j) => Debug.line(E, j, -1), "a line"],
      [(j) => Debug.expansion(E, j, 1), (j) => Debug.expansion(E, j, -1), "an expansion"],
      [(j) => Debug.cont(E, j, 1, P), (j) => Debug.cont(E, j, -1, P), "to a pause point"],
    ]) {
      const j = fwd(i);
      if (j === i || j === E.length - 1) continue; // nothing ahead to come back from
      at(j);
      // back lands on the step it came from when that step is itself a stop
      const stop = what === "a line" || (what === "an expansion" ? E[i].type === "close" : Debug.pausesAt(E[i], P));
      const k = back(j);
      if (stop) assert.strictEqual(k, i, `${algo}: forward then back ${what} from line ${i}`);
      assert.deepStrictEqual(at(k), stop ? here : at(k), "");
      assert.deepStrictEqual(at(i), here, `${algo}: state at line ${i} is the same after going to ${j} and back`);
      checks += 2;
    }
  }
}

// ---------- pause points on Detour ----------
{
  const algo = "astar", T = trace(algo, detour), E = Debug.build(algo, detour.grid, detour.start, detour.end);
  const stops = (P) => {
    const out = [];
    for (let i = 0; ; ) {
      const j = Debug.cont(E, i, 1, P);
      if (j === i || !Debug.pausesAt(E[j], P)) break; // ran to the end
      out.push(j);
      i = j;
    }
    return out;
  };
  const none = { goal: false, stale: false, closedNb: false, improved: false, cells: new Set() };
  // goal popped: once, on the goal check of the last node
  const goal = stops(Object.assign({}, none, { goal: true }));
  ok(goal.length === 1 && E[goal[0]].type === "goal" && E[goal[0]].hit && E[goal[0]].pop === T.length - 1, "goal popped stops once, at the flag");
  // stale pop: once for every stale entry in the trace, on its stale check
  const stale = stops(Object.assign({}, none, { stale: true }));
  const staleT = T.map((t, i) => (t.stale ? i : -1)).filter((i) => i >= 0);
  ok(staleT.length > 0, "Detour has stale pops to stop at");
  assert.deepStrictEqual(stale.map((j) => [E[j].type, E[j].pop]), staleT.map((p) => ["stale", p]), "stale pop stops at every stale entry");
  checks++;
  // neighbour skipped as closed: once per neighbour the trace skipped
  const closedNb = stops(Object.assign({}, none, { closedNb: true }));
  ok(closedNb.every((j) => E[j].type === "nb" && E[j].closed), "closed-neighbour stops are closed neighbours");
  ok(closedNb.length === T.reduce((a, t) => a + t.skipped, 0), "one stop per neighbour skipped as closed");
  // g improved: worked out again here from the trace alone. On Detour,
  // Dijkstra finds a cheaper way to a waiting cell 3 times; A*, whose
  // heuristic is consistent, never does.
  for (const [a, count] of [["ucs", 3], ["astar", 0]]) {
    const Ta = trace(a, detour), Ea = Debug.build(a, detour.grid, detour.start, detour.end);
    const cols = detour.cols, best = new Map([[detour.start[0] * cols + detour.start[1], 0]]), closedSet = new Set(), want = [];
    Ta.forEach((t, p) => {
      if (t.stale || t.goal) return;
      const [r, c] = t.node;
      closedSet.add(r * cols + c);
      for (const [nr, nc] of PF.getNeighbours(r, c, detour.rows, cols, detour.grid)) {
        const k = nr * cols + nc;
        if (closedSet.has(k)) continue;
        const g = t.g + PF.stepCost(detour.grid, r, c, nr, nc);
        if (best.has(k) && g < best.get(k)) want.push([p, nr, nc, g]);
        best.set(k, Math.min(best.has(k) ? best.get(k) : Infinity, g));
      }
    });
    const got = [];
    for (let i = 0; ; ) {
      const j = Debug.cont(Ea, i, 1, Object.assign({}, none, { improved: true }));
      if (j === i || !(Ea[j].type === "push" && Ea[j].improved)) break;
      got.push([Ea[j].pop, ...Ea[j].n, Ea[j].entry.g]);
      i = j;
    }
    assert.deepStrictEqual(got, want, `${a}: g improved stops at exactly the cheaper pushes`);
    ok(want.length === count, `${a} on Detour: ${count} cheaper pushes, found ${want.length}`);
  }
  // pause on this cell: every time the cell is pushed or taken off the queue
  // (a cell A* takes off the queue twice, the second time stale)
  const [cr, cc] = T.find((t) => t.stale).node, cellKey = cr + "," + cc;
  const onCell = stops(Object.assign({}, none, { cells: new Set([cellKey]) }));
  const pops = T.filter((t) => same(t.node, [cr, cc])).length;
  const pushes = E.filter((e) => e.type === "push" && same(e.n, [cr, cc])).length;
  ok(onCell.length === pops + pushes && pops > 0, `pause on ${cellKey}: ${pops} pops and ${pushes} pushes`);
  ok(onCell.every((j) => (E[j].type === "pop" && same(E[j].item.node, [cr, cc])) || (E[j].type === "push" && same(E[j].n, [cr, cc]))), "cell stops are that cell");
  // several at once stop at the union, in order
  const all = stops({ goal: true, stale: true, closedNb: false, improved: false, cells: new Set([cellKey]) });
  assert.deepStrictEqual(all, [...new Set([...stale, ...onCell, ...goal])].sort((a, b) => a - b), "pause points combine");
  checks++;
}

// ---------- the log's sentences ----------
{
  const E = Debug.build("astar", detour.grid, detour.start, detour.end), run = { cost: 26, steps: 26 };
  const push = E.find((e) => e.type === "push");
  ok(Debug.sentence("astar", push, run) === `Pushed ${Debug.cell(push.n)}: g ${push.entry.g} + h ${push.entry.h} = ${push.entry.f}`, "a push reads like Pushed (2,8): g 8 + h 18 = 26");
  ok(E.every((e) => !/\u2014/.test(Debug.sentence("astar", e, run))), "no em dashes in the log");
}

console.log(`${checks} of ${checks} debugger checks pass on ${maps.length} maps`);
