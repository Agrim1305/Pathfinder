// Checks the layout in headless Chrome, light and dark, from a fresh browser
// profile: the Adelaide page on a first visit (with the welcome card) and a
// return visit, and the grid in 2D, 3D and Step through.
//
// Desktop, 1440 x 900 and 1920 x 1080:
//   - the page itself never scrolls, down or sideways
//   - the panel fills the right of the window below the header, and the map
//     sits 16 px in from the header, the window edges and the panel, with
//     16 px corners that the canvas rounds itself (nothing clips popovers)
//   - nothing in the panel is wider than the panel
//   - on Adelaide, step 1 and the first result card show without scrolling
//     the panel, and the welcome card shows on the first visit only
//   - on the grid, step 1 shows without scrolling the panel; in Step through
//     the debugger fills the panel, its variables and queue show in full,
//     and the log, which scrolls, is at least 60 px tall
//
// Phone, 390 x 844 (the panel is a bottom sheet):
//   - the page never scrolls, and the header takes at most two rows
//   - the map fills the screen under the header
//   - the sheet runs along the bottom: at peek it shows just the handle and
//     the summary; tapping the handle takes it to half, then full, then back
//   - every map control that shows sits on the map above the sheet, clear of
//     the buttons at the top of the map; at half and full the timeline sits
//     in the sheet, so nothing floats over the map, and in Step through it
//     has no step buttons of its own
//   - at peek and at half, the whole walk (Adelaide: both routes and both
//     pins) or the whole board (grid) is in the map that shows, between the
//     header and the sheet
//   - every button, link, list and box in view is at least 44 x 44 px
//
// Tablet, 768 x 1024 (the map above the panel):
//   - nothing scrolls sideways, the map sits 16 px in with all its controls
//     inside it, the panel follows the map, and there is no sheet handle
//
// It saves a screenshot of each (reduced motion, so the replay shows its end;
// phones with the sheet at peek).
//
// Serve docs/ first (python -m http.server 8000 --directory docs), then:
//   node tools/check_layout.js http://localhost:8000/ [screenshot folder]
const path = require("path");
const { launch } = require("./chrome.js");

const [base = "http://localhost:8000/", outDir] = process.argv.slice(2);
const THEMES = ["light", "dark"];
const ADELAIDE = { ready: "!!window.app", must: ["#step1", ".rc"] };
const GRID = { ready: "!!document.querySelector('.tl-label').textContent", must: ["#setup"] };
const PAGES = [
  Object.assign({ name: "adelaide-welcome", path: "?first", welcome: true }, ADELAIDE),
  Object.assign({ name: "adelaide", path: "?return", welcome: false }, ADELAIDE),
  Object.assign({ name: "grid-2d", path: "grid/?a", hash: "view=2d&" }, GRID),
  Object.assign({ name: "grid-3d", path: "grid/?b", hash: "view=3d&" }, GRID),
  Object.assign({ name: "grid-step", path: "grid/?c", hash: "mode=step&" }, GRID, { must: ["#vars", "#queue"] }),
];

// Runs in the page; returns a list of problems. must: what has to show without scrolling the panel.
const DESKTOP = (must) => `(() => {
  const r = (el) => el.getBoundingClientRect(), bad = [];
  const doc = document.documentElement, panel = document.getElementById("panel"), map = document.querySelector(".map"), top = document.querySelector(".top");
  if (doc.scrollHeight > innerHeight || doc.scrollWidth > innerWidth) bad.push("the page scrolls: " + doc.scrollWidth + " x " + doc.scrollHeight);
  const p = r(panel), m = r(map), h = r(top);
  const near = (a, b) => Math.abs(a - b) <= 1;
  if (!near(p.top, h.bottom) || !near(p.right, innerWidth) || !near(p.bottom, innerHeight)) bad.push("the panel does not fill the right of the window");
  const gaps = [m.top - h.bottom, m.left, innerHeight - m.bottom, p.left - m.right].map(Math.round);
  if (gaps.some((g) => Math.abs(g - 16) > 1)) bad.push("the map is not 16 px in all round (top, left, bottom, right: " + gaps.join(", ") + ")");
  const ms = getComputedStyle(map), cs = getComputedStyle(map.querySelector("canvas"));
  if (ms.borderTopLeftRadius !== "16px" || cs.borderTopLeftRadius !== "15px" || ms.overflow !== "visible") bad.push("the map corners are not rounded on the canvas, or the map clips");
  if (panel.scrollWidth > panel.clientWidth) bad.push("something in the panel is wider than it");
  if (getComputedStyle(panel).overflowY === "hidden" && panel.scrollHeight > panel.clientHeight + 1) bad.push("the panel cuts off " + (panel.scrollHeight - panel.clientHeight) + " px");
  const log = document.getElementById("log");
  if (log && log.offsetParent && log.clientHeight < 60) bad.push("the log is only " + log.clientHeight + " px tall");
  for (const sel of ${JSON.stringify(must)}) if (r(document.querySelector(sel)).bottom > p.bottom) bad.push(sel + " needs the panel scrolled to see it");
  return bad;
})()`;

const PHONE = () => `(() => {
  const r = (el) => el.getBoundingClientRect(), bad = [], near = (a, b) => Math.abs(a - b) <= 1.5;
  const doc = document.documentElement, panel = document.getElementById("panel"), map = document.querySelector(".map"), top = document.querySelector(".top"), handle = document.getElementById("sheetHandle");
  const W = innerWidth, H = innerHeight, h = r(top), m = r(map);
  if (doc.scrollHeight > H || doc.scrollWidth > W) bad.push("the page scrolls: " + doc.scrollWidth + " x " + doc.scrollHeight);
  if (h.height > 124) bad.push("the header is " + Math.round(h.height) + " px tall");
  if (!near(m.top, h.bottom) || !near(m.left, 0) || !near(m.right, W) || !near(m.bottom, H)) bad.push("the map does not fill the screen under the header");
  const shows = (el) => el.offsetParent !== null && getComputedStyle(el).visibility !== "hidden" && r(el).width > 0;
  const tops = [...document.querySelectorAll(".map-tl > *, .map-tr > *")].filter(shows).map(r);
  const TARGETS = "button:not(.qtip):not(.rc-pin), a, select, input:not([type=checkbox]), summary, .lay";
  // the sheet is full height and slides down, so what shows runs from its top to the screen's foot
  const look = (name, height) => {
    const p = r(panel);
    if (p.bottom < H - 1.5 || !near(p.left, 0) || !near(p.right, W)) bad.push(name + ": the sheet is not along the bottom");
    if (Math.abs(H - p.top - height) > 2) bad.push(name + ": " + Math.round(H - p.top) + " px of the sheet shows, not " + Math.round(height));
    for (const el of document.querySelectorAll(".map-bottom > *")) {
      if (!shows(el)) continue;
      const c = r(el);
      if (c.bottom > p.top + 0.5) bad.push(name + ": " + el.className + " is under the sheet");
      if (c.top < m.top || c.left < -0.5 || c.right > W + 0.5) bad.push(name + ": " + el.className + " is off the map");
      if (tops.some((t) => t.bottom > c.top && c.bottom > t.top && t.right > c.left && c.right > t.left)) bad.push(name + ": " + el.className + " overlaps the buttons at the top of the map");
    }
    for (const el of document.querySelectorAll(TARGETS)) {
      if (!shows(el)) continue;
      const b = r(el);
      if (b.bottom <= 0 || b.top >= H) continue;
      if (panel.contains(el) ? b.bottom <= p.top || b.top >= H : b.top >= p.top) continue; // out of sight
      if (b.width < 43.5 || b.height < 43.5) bad.push(name + ": a " + Math.round(b.width) + " x " + Math.round(b.height) + " px target, " + (el.getAttribute("aria-label") || el.textContent.trim().slice(0, 30) || el.className));
    }
  };
  // the walk's or the board's box on screen
  const box = () => {
    const mr = r(map);
    let b;
    if (window.app) {
      const a = window.app, D = a.D, pts = [];
      for (const ln of [a.res.al, a.res.bl]) if (ln) for (let i = 0; i < ln.pts.length; i += 2) pts.push(a.view.P(ln.pts[i], ln.pts[i + 1], 1.5));
      for (const v of [a.start, a.end]) pts.push(a.view.P(D.nx[v], D.ny[v], 1.5));
      b = [Math.min(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1])), Math.max(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[1]))];
    } else b = window.gridBoardBox();
    return [b[0] + mr.left, b[1] + mr.top, b[2] + mr.left, b[3] + mr.top];
  };
  const inView = (name) => {
    const b = box(), p = r(panel);
    if (b[0] < 0 || b[2] > W || b[1] < m.top || b[3] > p.top) bad.push(name + ": the " + (window.app ? "walk" : "board") + " is not all in the map that shows (" + b.map(Math.round).join(", ") + "; the map shows from " + Math.round(m.top) + " to " + Math.round(p.top) + ")");
  };
  const docked = (name, want) => {
    const inSheet = !!document.getElementById("timeline").closest(".sheet-top");
    if (inSheet !== want) bad.push(name + ": the timeline is " + (inSheet ? "in the sheet" : "on the map"));
    if (want && document.querySelector('[data-show="step"]')) {
      if (shows(document.querySelector(".tl-fwd")) || shows(document.querySelector(".tl-back"))) bad.push(name + ": the docked timeline still has step buttons in Step through");
      if (!shows(document.querySelector(".tl-scrub")) || !shows(document.querySelector(".tl-speed"))) bad.push(name + ": the docked timeline lost its scrubber or speed");
    }
  };
  const appH = r(document.querySelector(".app")).height, peek = r(document.querySelector(".sheet-top")).height;
  if (!document.getElementById("sheetSummary").textContent.trim()) bad.push("the sheet has no summary");
  look("peek", peek);
  docked("peek", false);
  inView("peek");
  handle.click();
  look("half", Math.max(peek + 160, Math.round(appH * 0.5)));
  docked("half", true);
  inView("half");
  if ([...document.querySelectorAll(".map-bottom > *")].some(shows)) bad.push("half: something still floats over the map");
  if (panel.scrollHeight <= panel.clientHeight) bad.push("half: the sheet has nothing more to scroll to");
  handle.click();
  look("full", appH - 8);
  docked("full", true);
  handle.click();
  if (panel.dataset.snap !== "peek") bad.push("tapping the handle at full does not go back to peek");
  return bad;
})()`;

const TABLET = () => `(() => {
  const r = (el) => el.getBoundingClientRect(), bad = [];
  const doc = document.documentElement, panel = document.getElementById("panel"), map = document.querySelector(".map"), h = r(document.querySelector(".top")), m = r(map), p = r(panel);
  if (doc.scrollWidth > innerWidth) bad.push("the page scrolls sideways: " + doc.scrollWidth);
  if (Math.abs(m.left - 16) > 1 || Math.abs(innerWidth - m.right - 16) > 1 || Math.abs(m.top - h.bottom - 16) > 1) bad.push("the map is not 16 px in");
  for (const el of document.querySelectorAll(".map-tl > *, .map-tr > *, .map-bottom > *")) {
    const c = r(el);
    if (c.width && (c.left < m.left || c.right > m.right || c.top < m.top || c.bottom > m.bottom)) bad.push(el.className + " sticks out of the map");
  }
  if (p.top < m.bottom) bad.push("the panel overlaps the map");
  if (panel.scrollWidth > panel.clientWidth) bad.push("something in the panel is wider than it");
  if (getComputedStyle(document.querySelector(".sheet-top")).display !== "none") bad.push("the sheet handle shows");
  return bad;
})()`;

const RUNS = [
  { w: 1440, h: 900, script: DESKTOP },
  { w: 1920, h: 1080, script: DESKTOP },
  { w: 390, h: 844, touch: true, script: PHONE },
  { w: 768, h: 1024, touch: true, script: TABLET },
];

(async () => {
  const chrome = await launch();
  let fails = 0;
  try {
    for (const run of RUNS)
      for (const theme of THEMES) {
        const p = await chrome.page({ w: run.w, h: run.h, touch: run.touch, reduce: true });
        for (const page of PAGES) fails += await check(p, page, theme, run);
        await p.close();
      }
  } finally {
    await chrome.close();
  }
  process.exit(fails ? 1 : 0);
})();

// Load one page, run its check, report and screenshot it; returns the number of problems.
async function check(p, page, theme, run) {
  await p.go(`${base}${page.path}#${page.hash || ""}theme=${theme}`, page.ready);
  if ("welcome" in page) {
    // Adelaide: forget or remember the welcome card, then load again
    await p.js(`(() => { try { localStorage.${page.welcome ? "removeItem" : "setItem"}("pathfinder-welcome-seen", "1"); } catch (e) {} })()`);
    await p.go(null, page.ready);
  }
  let problems = await p.js(run.script(page.must));
  if (!Array.isArray(problems)) problems = ["the check did not run: " + problems];
  if ("welcome" in page) {
    const shown = await p.js("!document.getElementById('welcome').hidden");
    if (shown !== page.welcome) problems.push(`the welcome card ${shown ? "shows" : "is missing"}`);
  }
  console.log(`${page.name}, ${run.w} x ${run.h} ${theme}: ${problems.length ? problems.join("; ") : "fits"}`);
  if (outDir) await p.shot(path.join(outDir, `${page.name}-${run.w}-${theme}.png`));
  return problems.length;
}
