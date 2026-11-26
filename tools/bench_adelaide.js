// Latency and work benchmark for the three searches on the real Adelaide CBD
// walking graph (docs/adelaide/graph.js, the exact code the page runs).
//
//   node tools/bench_adelaide.js [pairs=1000] [seed=42] [reps=5]
//
// Seeded random junction pairs, a warm-up pass so the JIT has compiled the
// hot loop, then each search timed `reps` times per pair and the median kept.
// Writes docs/benchmarks/adelaide.json and prints a summary.
const fs = require("fs");
const os = require("os");
const path = require("path");
const { performance } = require("perf_hooks");
const AG = require("../docs/adelaide/graph.js");

const root = path.join(__dirname, "..");
const raw = JSON.parse(fs.readFileSync(path.join(root, "docs/adelaide/data/adelaide_cbd.json"), "utf8"));
const G = AG.load(raw);
const PAIRS = Number(process.argv[2] || 1000);
let seed = Number(process.argv[3] || 42);
const REPS = Number(process.argv[4] || 5);
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

const pairs = [];
while (pairs.length < PAIRS) {
  const s = Math.floor(rnd() * G.N), t = Math.floor(rnd() * G.N);
  if (s !== t) pairs.push([s, t]);
}
const ALGS = ["bfs", "ucs", "astar"];
const NAMES = { bfs: "BFS", ucs: "Dijkstra", astar: "A*" };

// warm-up
for (let i = 0; i < Math.min(200, pairs.length); i++) for (const a of ALGS) AG.search(G, a, ...pairs[i]);

const q = (arr, p) => { const s = [...arr].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p * (s.length - 1)))]; };
const rows = { bfs: [], ucs: [], astar: [] };
let mismatches = 0;
for (const [s, t] of pairs) {
  let dU = null;
  for (const a of ALGS) {
    const times = [];
    let r;
    for (let k = 0; k < REPS; k++) { const t0 = performance.now(); r = AG.search(G, a, s, t); times.push(performance.now() - t0); }
    if (a === "ucs") dU = r.dist;
    if (a === "astar" && Math.abs(r.dist - dU) > 1e-6) mismatches++;
    rows[a].push({ ms: q(times, 0.5), expanded: r.order.length, pops: r.pops, dist: r.dist, found: !!r.path });
  }
}

const summary = {};
for (const a of ALGS) {
  const ms = rows[a].map((r) => r.ms), ex = rows[a].map((r) => r.expanded);
  const total = ms.reduce((x, y) => x + y, 0);
  summary[a] = {
    name: NAMES[a],
    p50_ms: +q(ms, 0.5).toFixed(3), p95_ms: +q(ms, 0.95).toFixed(3), p99_ms: +q(ms, 0.99).toFixed(3),
    median_expanded: q(ex, 0.5), p95_expanded: q(ex, 0.95),
    queries_per_sec_one_core: Math.round(rows[a].length / (total / 1000)),
  };
}
// by walk length (Dijkstra distance)
const buckets = [[0, 500, "under 500 m"], [500, 1000, "500 m to 1 km"], [1000, 2000, "1 to 2 km"], [2000, 1e9, "over 2 km"]];
const byLength = buckets.map(([lo, hi, label]) => {
  const idx = rows.ucs.map((r, i) => [r, i]).filter(([r]) => r.found && r.dist >= lo && r.dist < hi).map(([, i]) => i);
  const out = { label, walks: idx.length };
  for (const a of ["ucs", "astar"]) out[a] = { p50_ms: +q(idx.map((i) => rows[a][i].ms), 0.5).toFixed(3), median_expanded: q(idx.map((i) => rows[a][i].expanded), 0.5) };
  out.astar_saving = +(1 - out.astar.median_expanded / out.ucs.median_expanded).toFixed(3);
  return out;
});
const saving = rows.ucs.map((r, i) => 1 - rows.astar[i].expanded / r.expanded);
const result = {
  generated: new Date().toISOString(),
  graph: { junctions: G.N, segments: G.edges.length },
  method: { pairs: PAIRS, seed: Number(process.argv[3] || 42), reps_per_pair: REPS, timing: "median of reps per pair; single thread; after a 200-pair warm-up" },
  environment: { node: process.version, platform: `${os.platform()} ${os.arch()}`, cpu: (os.cpus()[0] || {}).model || "unknown", cores: os.cpus().length },
  correctness: { astar_equals_dijkstra_distance: PAIRS - mismatches, of: PAIRS },
  astar_median_saving_vs_dijkstra: +q(saving, 0.5).toFixed(3),
  summary, byLength,
};
fs.writeFileSync(path.join(root, "docs/benchmarks/adelaide.json"), JSON.stringify(result, null, 2) + "\n");
console.log(`Adelaide CBD: ${G.N} junctions, ${G.edges.length} segments, ${PAIRS} walks, ${result.environment.cpu} (${result.environment.platform}, Node ${process.version})`);
for (const a of ALGS) { const s = summary[a]; console.log(`${s.name.padEnd(9)} p50 ${s.p50_ms} ms  p95 ${s.p95_ms} ms  p99 ${s.p99_ms} ms  median expanded ${s.median_expanded}  ~${s.queries_per_sec_one_core} queries/s on one core`); }
console.log(`A* matched Dijkstra's distance on ${PAIRS - mismatches}/${PAIRS} walks; median ${(result.astar_median_saving_vs_dijkstra * 100).toFixed(1)}% fewer junctions`);
for (const b of byLength) console.log(`  ${b.label.padEnd(14)} ${String(b.walks).padStart(4)} walks  Dijkstra ${b.ucs.p50_ms} ms / A* ${b.astar.p50_ms} ms  (A* expands ${(b.astar_saving * 100).toFixed(0)}% fewer)`);
