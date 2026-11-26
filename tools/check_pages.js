// Drives both pages in headless Chrome, from a fresh profile, and checks the
// controls work: the Adelaide page with motion on and with reduced motion,
// the grid's Compare and Step through views, and on a phone the bottom sheet
// (tap, drag, flick and keys) and the long press that pauses on a cell.
//
// Serve docs/ first (python -m http.server 8000 --directory docs), then:
//   node tools/check_pages.js http://localhost:8000/
const { launch, sleep } = require("./chrome.js");

const base = process.argv[2] || "http://localhost:8000/";
const EM_DASH = String.fromCharCode(0x2014);
let pass = 0, fail = 0;
const ok = (cond, msg) => (cond ? pass++ : (fail++, console.log("FAIL:", msg)));

// ---------- Adelaide ----------
async function adelaide(chrome, reduce) {
  const p = await chrome.page({ w: 1440, h: 900, reduce });
  const js = p.js, key = p.key, A = (e) => js(e);
  await p.go(base + "?a" + (reduce ? "r" : "") + "#theme=light", "!!window.app");
  // each run starts as a first visit
  await A("localStorage.clear()");
  await p.go(null, "!!window.app");

  // first visit
  ok(await A("!document.getElementById('welcome').hidden"), "welcome card on a first visit");
  ok(await A("app.t === 0 && !app.playing"), "the walk waits behind the card");
  await p.clickSel("#welcomeGo");
  await sleep(100);
  ok(await A("document.getElementById('welcome').hidden && localStorage.getItem('pathfinder-welcome-seen') === '1'"), "Start closes the card and remembers it");
  if (reduce) {
    ok(await A("document.getElementById('tour').hidden && !document.querySelector('.touring')"), "no tour under reduced motion");
    ok(await A("app.t === app.res.tm.total && !app.playing"), "reduced motion shows the end at once");
  } else {
    ok(await A("app.playing && document.getElementById('step1').classList.contains('touring')"), "the example plays and the tour outlines step 1");
    await sleep(1600);
    ok(await A("document.getElementById('step2').classList.contains('touring')"), "the tour moves to step 2");
    await sleep(1600);
    ok(await A("document.getElementById('step3').classList.contains('touring')"), "then step 3");
    await sleep(1600);
    ok(await A("document.getElementById('tour').hidden"), "the tour ends by itself");
    await sleep(2600);
    ok(await A("!app.playing && app.t === app.res.tm.total"), "the replay ends within about 7 s");
    await A("app.tour()");
    await key("Escape", "Escape", 27);
    ok(await A("document.getElementById('tour').hidden"), "Escape skips the tour");
    await sleep(800);
  }
  ok(await A("Math.abs(app.res.tm.total - 7000) < 1"), "the example replays in 7 s");

  // From and To
  await p.clickSel("#from");
  await p.send("Input.insertText", { text: "rund" });
  await sleep(50);
  ok(await A("[...document.querySelectorAll('#fromList [role=option]')].map((o) => o.firstChild.textContent).join('|') === 'Rundle Mall|Rundle Rd|Rundle St|Little Rundle St'"), "the list filters as you type");
  await key("ArrowDown", "ArrowDown", 40);
  await key("ArrowDown", "ArrowDown", 40);
  ok(await A("document.getElementById('from').getAttribute('aria-activedescendant') === 'fromList-1'"), "arrows move the active option");
  await key("Enter", "Enter", 13);
  await sleep(50);
  ok(await A("document.getElementById('from').value === 'Rundle Rd' && app.D.edges.some((e) => e.nm === app.D.names.indexOf('Rundle Rd') && (e.a === app.start || e.b === app.start))"), "Enter picks it and the start moves onto Rundle Rd");
  await p.clickSel("#to");
  await p.send("Input.insertText", { text: "zzz" });
  await key("Escape", "Escape", 27);
  ok(await A("document.getElementById('to').value !== 'zzz'"), "Escape puts the value back");
  await p.clickSel("#to");
  await p.send("Input.insertText", { text: "Rundle Rd" });
  await key("Enter", "Enter", 13);
  ok(await A("/already your start/.test(document.getElementById('hint').textContent)"), "the same place twice is refused, with a note");
  const [s0, e0] = await A("[app.start, app.end]");
  await p.clickSel("#swap");
  ok(await A(`app.start === ${e0} && app.end === ${s0}`), "swap");

  // pick on the map
  await p.clickSel('[data-pick="end"]');
  ok(await A("app.picking === 'end' && !document.getElementById('pickChip').hidden && document.activeElement === document.getElementById('cv')"), "Pick on map");
  await key("Escape", "Escape", 27);
  ok(await A("app.picking === null && document.activeElement.dataset.pick === 'end'"), "Escape cancels and returns focus");
  await p.clickSel('[data-pick="end"]');
  const endBefore = await A("app.end");
  await key("Enter", "Enter", 13);
  ok(await A(`app.picking === null && app.end !== ${endBefore}`), "Enter picks the middle of the map");
  const [mx, my] = await A("(() => { const r = document.getElementById('cv').getBoundingClientRect(); return [r.left + r.width / 2 - 140, r.top + r.height / 2 - 60]; })()");
  await p.clickSel('[data-pick="start"]');
  await p.click(mx, my);
  await sleep(50);
  ok(await A("app.picking === null && app.next === 'end' && /sets your destination/.test(document.getElementById('hint').textContent)"), "a click while picking sets that pin");
  const eBefore = await A("app.end");
  await p.click(mx + 260, my + 140);
  await sleep(50);
  ok(await A(`app.end !== ${eBefore} && document.getElementById('to').value === AdelaideText.placeName(app.D, app.end, app.D.places)`), "a plain click sets the destination, named after its street");

  // the cards
  const [bx, by] = await p.centre('.rc[data-alg="B"]');
  await p.move(bx, by);
  await sleep(30);
  ok(await A("app.focus === 'B'"), "pointing at a card shows its search");
  await p.move(700, 400);
  await sleep(30);
  ok(await A("app.focus === null"), "and leaving it clears it");
  await p.click(bx, by);
  await p.move(700, 400);
  ok(await A("app.pinned === 'B' && app.focus === 'B'"), "a click keeps it");
  await p.click(bx, by);
  ok(await A("app.pinned === null"), "a second click shows all");
  await p.move(700, 400);

  // Layers, About and the tips
  await p.clickSel("#layersBtn");
  await p.clickSel('[data-layer="bfs"]');
  ok(await A("app.layers.bfs === false"), "a layer turns off");
  await p.clickSel('[data-layer="bfs"]');
  await key("Escape", "Escape", 27);
  ok(await A("document.getElementById('layersPanel').hidden && document.activeElement.id === 'layersBtn'"), "Escape closes Layers");
  await p.clickSel("#aboutBtn");
  ok(await A("/OpenStreetMap/.test(document.getElementById('aboutPanel').textContent) && /Drag to move/.test(document.getElementById('help').textContent)"), "About has the credit and the help");
  await p.click(700, 500);
  await p.clickSel('.rc[data-alg="A"] .qtip');
  ok(await A("document.querySelector('.qtip-bubble').textContent === document.querySelector('.rc[data-alg=A] .qtip').dataset.tip && app.pinned === null"), "a tip shows without pinning the card");
  await key("Escape", "Escape", 27);
  ok(await A("document.querySelector('.qtip-bubble').textContent === ''"), "Escape hides the tip");

  // the timeline
  await p.clickSel("#find");
  ok(await A(reduce ? "app.t === app.res.tm.total" : "app.playing"), "Find routes replays");
  await A("document.activeElement.blur(); app.seek(50)");
  await sleep(60);
  ok(await A("document.querySelector('.tl-label').textContent === '50 junctions checked'"), "the label counts junctions checked");
  ok(await A("!document.getElementById('nowChip').hidden && / from the start$/.test(document.getElementById('nowWhat').textContent)"), "the now-checking chip while paused");
  await key("ArrowRight", "ArrowRight", 39);
  await key("ArrowRight", "ArrowRight", 39, 8);
  ok(await A("app.stepAt(app.t) === 61"), "Right steps one, Shift+Right ten");
  await key("ArrowLeft", "ArrowLeft", 37, 8);
  await key("ArrowLeft", "ArrowLeft", 37);
  ok(await A("app.stepAt(app.t) === 50"), "Left and Shift+Left step back");
  await p.clickSel(".tl-back");
  ok(await A("app.stepAt(app.t) === 49"), "the back button");
  await A("document.activeElement.blur()"); // Space on a focused button presses that button
  await key(" ", "Space", 32);
  ok(await A(reduce ? "app.t === app.res.tm.total" : "app.playing"), "Space plays");
  if (!reduce) {
    await key(" ", "Space", 32);
    ok(await A("!app.playing"), "Space pauses");
  }
  await A("(() => { const s = document.querySelector('.tl-speed'); s.value = '2'; s.dispatchEvent(new Event('change')); })()");
  ok(await A("app.speed === 2 && /speed=2/.test(location.hash) && /theme=light/.test(location.hash)"), "speed is kept in the hash beside the theme");
  await A("(() => { const s = document.querySelector('.tl-speed'); s.value = '1'; s.dispatchEvent(new Event('change')); })()");
  ok(await A("!/speed=/.test(location.hash)"), "1x leaves the hash");

  // remembered across a reload
  await A("document.getElementById('learn').open = true");
  await sleep(50);
  await p.go(null, "!!window.app");
  ok(await A("document.getElementById('learn').open && document.getElementById('welcome').hidden"), "Learn and the welcome card are remembered");

  // accessible names
  const ax = await p.send("Accessibility.getFullAXTree");
  const nodes = ax.nodes || [];
  const names = nodes.filter((n) => n.role && n.role.value === "combobox").map((n) => n.name && n.name.value);
  ok(names.join("|") === "From|To|Playback speed", "comboboxes are named: " + names.join("|"));
  ok(!nodes.some((n) => n.role && n.role.value === "button" && !(n.name && n.name.value)), "every button has a name");
  ok(!(await A("document.body.innerText")).includes(EM_DASH), "no em dashes on the page");
  ok(!p.errors.length, "no errors: " + p.errors.join(" "));
  await p.close();
}

// ---------- the grid ----------
async function grid(chrome) {
  const p = await chrome.page({ w: 1440, h: 900 });
  const A = (e) => p.js(e), key = p.key;
  const ready = "!!document.querySelector('.tl-label').textContent";
  const label = () => A("document.querySelector('.tl-label').textContent");
  await p.go(base + "grid/?g#view=2d&theme=light&speed=4", ready);
  ok((await A("document.querySelector('.tl-speed').value")) === "4", "speed=4 from the hash");
  const end = await label();
  ok(/^Step (\d[\d,]*) of \1$/.test(end), "opens on the finished run: " + end);
  const N = Number(end.split(" of ")[1].replace(/,/g, ""));
  await key("ArrowLeft", "ArrowLeft", 37);
  await key("ArrowLeft", "ArrowLeft", 37, 8);
  ok((await label()) === `Step ${N - 11} of ${N}`, "Left and Shift+Left step back");
  await A("document.activeElement.blur()");
  await key(" ", "Space", 32);
  await sleep(150);
  ok((await A("document.querySelector('.tl-play').dataset.state")) === "playing", "Space plays");
  await key(" ", "Space", 32);
  await A("(() => { const s = document.querySelector('.tl-speed'); s.value = '0.5'; s.dispatchEvent(new Event('change')); })()");
  await A(`document.querySelector('[data-cam="3d"]').click()`);
  await sleep(300);
  ok(await A("/view=3d/.test(location.hash) && /speed=0\\.5/.test(location.hash)"), "speed survives the grid's own hash");

  // the mode switch and old links
  await p.go(base + "grid/?m#view=2d&theme=light", ready);
  ok(await A("document.querySelector('.mode-seg [data-mode=compare]').getAttribute('aria-pressed') === 'true'"), "opens on Compare");
  await A("document.querySelector('.mode-seg [data-mode=step]').click()");
  ok(await A("/mode=step/.test(location.hash) && !document.getElementById('dbg').hidden && document.getElementById('setup').hidden"), "Step through shows the debugger");
  await A("document.querySelector('.mode-seg [data-mode=compare]').click()");
  ok(await A(`!/mode=step/.test(location.hash) && document.querySelector('[data-cam="2d"]').getAttribute('aria-pressed') === 'true'`), "back to Compare, still 2D");
  await p.go(base + "grid/?o#view=3d", ready);
  ok(await A(`document.querySelector('[data-cam="3d"]').getAttribute('aria-pressed') === 'true'`), "#view=3d opens 3D");
  await p.go(base + "?old#mode=step", ready);
  ok(await A("location.pathname.endsWith('/grid/') && document.querySelector('.mode-seg [data-mode=step]').getAttribute('aria-pressed') === 'true'"), "an old #mode=step link opens Step through on the grid");
  await A("document.getElementById('layersBtn').click()");
  ok(await A("!document.querySelector('.legend').hidden && document.querySelector('[data-layer=explored]').closest('label').hidden"), "Step through's Layers shows the legend");
  await key("Escape", "Escape", 27);
  await A("document.querySelector('.mode-seg [data-mode=compare]').click()");
  await A("document.getElementById('aboutBtn').click()");
  ok(await A("/Drag to move/.test(document.getElementById('help').textContent)"), "About shows the help");
  await key("Escape", "Escape", 27);
  await p.clickSel("#helpBtn");
  ok(await A("!document.getElementById('aboutPanel').hidden"), "? in the grid's header opens the help");
  await key("Escape", "Escape", 27);

  // the debugger
  await p.go(base + "grid/?d#view=2d&mode=step&theme=light", ready);
  const at = () => A("Number(document.querySelector('.tl-scrub').value)");
  const now = () => A("document.querySelector('#code .now').textContent.trim()");
  const last = () => A("document.querySelector('#log [aria-current]').textContent");
  await A("(() => { const s = document.querySelector('.tl-scrub'); s.value = 0; s.dispatchEvent(new Event('input')); })()");
  ok((await now()).startsWith("heap.push(start") && /^Pushed the start \(0,0\)/.test(await last()), "line 0 pushes the start");
  await A("document.getElementById('dbgLine').click()");
  ok((await at()) === 1 && (await now()).startsWith("node = heap.pop_min()"), "Step line runs the pop");
  await A("document.getElementById('dbgExp').click()");
  ok((await now()).startsWith("closed.add(node)"), "Step expansion runs to the next close");
  const exp = await at();
  await A("document.getElementById('dbgExp').click()");
  await A("document.getElementById('dbgExpBack').click()");
  ok((await at()) === exp, "and back again");
  await A("document.querySelector('[data-pause=stale]').click()");
  await A("document.getElementById('dbgCont').click()");
  const stale = await at();
  ok(/a stale copy, skipped$/.test(await last()) && (await A("!!document.querySelector('#qBody tr.popped')")), "Continue stops on a stale pop, the popped row struck out");
  await A("document.getElementById('dbgCont').click()");
  await A("document.getElementById('dbgContBack').click()");
  ok((await at()) === stale, "Continue back");
  for (let n = 0; n < 40 && !/^Pushed/.test(await last()); n++) await A("document.getElementById('dbgLine').click()");
  ok(await A("!!document.querySelector('#qBody tr.pushed') && document.querySelectorAll('#vars .changed').length > 0"), "a push highlights its row and flashes the changed values");
  await A("document.querySelector('#log [data-i=\"3\"]').click()");
  ok((await at()) === 3, "a log line goes back to it");
  // pause on a cell from its tooltip, with the mouse
  const [cx, cy] = await A("(() => { const r = document.getElementById('cv').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()");
  await p.move(cx, cy);
  await sleep(100);
  const btn = await A("(() => { const b = document.querySelector('#tip [data-cellpause]'); if (!b) return null; const r = b.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2, b.dataset.cellpause]; })()");
  ok(!!btn, "the tooltip offers Pause on this cell");
  if (btn) {
    await p.move(btn[0], btn[1]);
    await sleep(60);
    await p.click(btn[0], btn[1]);
    await sleep(60);
    ok(await A(`document.getElementById('pauseN').textContent === "3" && document.getElementById('cellPauses').textContent.includes("(${btn[2]})")`), "the cell joins the pause points");
    await A("document.querySelector('[data-unpause]').click()");
  }
  await A("document.querySelector('[data-algo=bfs]').click()");
  ok(await A("document.getElementById('queue').classList.contains('no-cost') && /pop_front/.test(document.getElementById('code').textContent)"), "BFS shows its own code and no costs");
  ok(!(await A("document.body.innerText")).includes(EM_DASH), "no em dashes on the grid");
  ok(!p.errors.length, "no errors on the grid: " + p.errors.join(" "));
  await p.close();
}

// ---------- phones: the bottom sheet ----------
async function phone(chrome, reduce) {
  const p = await chrome.page({ w: 390, h: 844, touch: true, reduce });
  const A = (e) => p.js(e);
  await p.go(base + "?p" + (reduce ? "r" : "") + "#theme=light", "!!window.app");
  await A("localStorage.setItem('pathfinder-welcome-seen', '1')");
  await p.go(null, "!!window.app");
  await A("app.playing = false"); // the replay's frames would slow the synthetic touches down
  const snap = () => A("document.getElementById('panel').dataset.snap");
  const height = () => A("Math.round(innerHeight - document.getElementById('panel').getBoundingClientRect().top)"); // how much of the sheet shows
  ok((await snap()) === "peek", "the sheet opens at peek");
  ok(/ to .+ on foot$/.test(await A("document.getElementById('sheetSummary').textContent")), "peek shows the walk and its time");
  ok((await A("getComputedStyle(document.getElementById('panel')).transitionDuration")).startsWith(reduce ? "0s" : "0.26s"), reduce ? "no slide under reduced motion" : "the sheet slides");
  // a tap on the handle goes up a step, and from full back to peek
  const [hx, hy] = await p.centre("#sheetHandle");
  for (const want of ["half", "full", "peek"]) {
    await p.tap(hx, (await p.centre("#sheetHandle"))[1]);
    await sleep(reduce ? 50 : 800); // the sheet slides in 260 ms; the map refits in 650 ms
    ok((await snap()) === want, "a tap on the handle: " + want);
  }
  // a drag follows the finger, then settles on the nearest height
  const h0 = await height();
  await p.touch("touchStart", hx, hy);
  for (let y = hy; y >= hy - 220; y -= 20) (await p.touch("touchMove", hx, y)), await sleep(30);
  ok(Math.abs((await height()) - (h0 + 220)) <= 2, "the sheet follows the finger while dragged: " + (await height()) + " for " + (h0 + 220));
  await sleep(150); // a slow finish, not a flick
  await p.touch("touchEnd", hx, hy - 220);
  await sleep(reduce ? 50 : 800); // the sheet slides in 260 ms; the map refits in 650 ms
  ok((await snap()) === "half", "a slow drag settles on the nearest height");
  // a quick flick down carries on to peek
  const [fx, fy] = await p.centre("#sheetHandle");
  await p.touch("touchStart", fx, fy);
  for (let i = 1; i <= 3; i++) await p.touch("touchMove", fx, fy + i * 16); // as fast as the browser takes them
  await p.touch("touchEnd", fx, fy + 48);
  await sleep(reduce ? 50 : 800); // the sheet slides in 260 ms; the map refits in 650 ms
  ok((await snap()) === "peek", "a flick down carries on to peek");
  // Enter on the handle works too
  await A("document.getElementById('sheetHandle').focus()");
  await p.key("Enter", "Enter", 13);
  await sleep(reduce ? 50 : 800); // the sheet slides in 260 ms; the map refits in 650 ms
  ok((await snap()) === "half" && (await A("document.getElementById('sheetHandle').getAttribute('aria-expanded')")) === "true", "Enter on the handle opens it");
  // the map's buttons can be reached at peek
  await A("app.sheet.to('peek')");
  await sleep(reduce ? 50 : 800); // the sheet slides in 260 ms; the map refits in 650 ms
  const k0 = await A("app.view.cam.k");
  const [zx, zy] = await p.centre('[data-act="in"]');
  await p.tap(zx, zy);
  await sleep(100);
  ok((await A("app.view.cam.k")) > k0, "a tap on Zoom in above the peeking sheet zooms");
  // Pick on map gets the sheet out of the way
  await A("app.sheet.to('half')");
  await A("document.querySelector('[data-pick=end]').click()");
  ok((await snap()) === "peek" && (await A("app.picking")) === "end", "Pick on map lowers the sheet");
  await p.key("Escape", "Escape", 27);
  // the timeline moves into the sheet at half and back at peek; the map refits when the sheet settles
  const cam = () => A("JSON.stringify(['k', 'cx', 'cy'].map((k) => app.view.cam[k].toFixed(4)))");
  await A("app.fit(true)");
  const atPeek = await cam();
  await A("app.sheet.to('half')");
  await sleep(reduce ? 50 : 800);
  ok(await A("!!document.getElementById('timeline').closest('.sheet-top')"), "at half the timeline is in the sheet");
  ok((await cam()) !== atPeek, "at half the map refits to the strip that still shows");
  await A("app.sheet.to('peek')");
  await sleep(reduce ? 50 : 800);
  ok(await A("!!document.getElementById('timeline').closest('.map-bottom')"), "at peek the timeline is back on the map");
  ok((await cam()) === atPeek, "and back at peek the walk is framed as before");
  // moved by hand: no refit until the next fit
  const [mx, my] = await A("(() => { const r = document.getElementById('cv').getBoundingClientRect(); return [r.left + r.width / 2, r.top + 160]; })()");
  await p.touch("touchStart", mx, my);
  for (let i = 1; i <= 6; i++) await p.touch("touchMove", mx + i * 10, my);
  await p.touch("touchEnd", mx + 60, my);
  await sleep(reduce ? 50 : 1800); // and the glide after it (about 1.5 s)
  const moved = await cam();
  await A("app.sheet.to('half')");
  await sleep(reduce ? 50 : 800);
  ok((await cam()) === moved, "after the map is moved by hand, the sheet settling leaves it alone");
  await A("app.sheet.to('peek')");
  ok(!p.errors.length, "no errors on the phone: " + p.errors.join(" "));

  // Step through: a long press pauses on a cell, a tap still moves the start
  const ready = "!!document.querySelector('.tl-label').textContent";
  await p.go(base + "grid/?p" + (reduce ? "r" : "") + "#view=2d&mode=step&theme=light", ready);
  ok(/^Step \d+ of \d+: /.test(await A("document.getElementById('sheetSummary').textContent")), "peek shows the debugger's line");
  await A("document.getElementById('sheetHandle').click()");
  await sleep(reduce ? 50 : 400);
  ok(await A("(() => { const shows = (s) => getComputedStyle(document.querySelector(s)).display !== 'none'; return !!document.getElementById('timeline').closest('.sheet-top') && !shows('.tl-back') && !shows('.tl-fwd') && shows('.tl-play') && shows('.tl-scrub') && shows('.tl-speed') && shows('#dbgLine'); })()"), "in Step through the docked timeline drops its step buttons for the debugger's");
  await A("document.getElementById('sheetHandle').click(); document.getElementById('sheetHandle').click()"); // back to peek
  const [cx, cy] = await A("(() => { const r = document.getElementById('cv').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 3]; })()");
  const pins = () => A("new URLSearchParams(location.hash.slice(1)).get('s')");
  const s0 = await pins();
  await p.tap(cx, cy, 750);
  await sleep(100);
  ok((await A("document.getElementById('pauseN').textContent")) === "2" && (await A("/Remove the pause here/.test(document.getElementById('tip').textContent)")), "a long press pauses on the cell and shows its tooltip");
  ok((await pins()) === s0, "the long press does not move the start");
  await p.tap(cx, cy, 750);
  await sleep(100);
  ok((await A("document.getElementById('pauseN').textContent")) === "1", "a second long press removes the pause");
  await p.tap(cx + 30, cy + 30, 40);
  await sleep(200);
  ok((await pins()) !== s0, "a plain tap still moves the start");
  ok(!p.errors.length, "no errors on the phone grid: " + p.errors.join(" "));
  await p.close();
}

(async () => {
  const chrome = await launch();
  try {
    await adelaide(chrome, false);
    console.log(`Adelaide: ${pass} passed, ${fail} failed`);
    const [p1, f1] = [pass, fail];
    await adelaide(chrome, true);
    console.log(`Adelaide, reduced motion: ${pass - p1} passed, ${fail - f1} failed`);
    const [p2, f2] = [pass, fail];
    await grid(chrome);
    console.log(`Grid: ${pass - p2} passed, ${fail - f2} failed`);
    const [p3, f3] = [pass, fail];
    await phone(chrome, false);
    console.log(`Phone: ${pass - p3} passed, ${fail - f3} failed`);
    const [p4, f4] = [pass, fail];
    await phone(chrome, true);
    console.log(`Phone, reduced motion: ${pass - p4} passed, ${fail - f4} failed`);
  } finally {
    await chrome.close();
  }
  console.log(`${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
