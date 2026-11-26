// Headless Chrome for the page checks (tools/check_layout.js and
// tools/check_pages.js): a fresh browser profile each run, driven over the
// DevTools protocol. Needs Node 22 or later. Set CHROME if Chrome is not in
// the usual macOS place.
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");

const CHROME = process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function launch() {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "pathfinder-check-"));
  const port = 9300 + Math.floor(Math.random() * 600);
  const proc = spawn(CHROME, ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, "--no-first-run", "--hide-scrollbars", "about:blank"], { stdio: "ignore" });
  for (let i = 0; i < 80; i++) {
    try {
      await fetch(`http://127.0.0.1:${port}/json/version`);
      break;
    } catch (e) {
      await sleep(100);
    }
  }

  // One tab at a given size. touch: a phone (touch events, mobile viewport); reduce: reduced motion.
  async function page({ w = 1440, h = 900, touch = false, reduce = false } = {}) {
    const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: "PUT" })).json();
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((r) => (ws.onopen = r));
    let id = 0;
    const pending = new Map(), errors = [];
    ws.onmessage = (m) => {
      const d = JSON.parse(m.data);
      if (d.id && pending.has(d.id)) pending.get(d.id)(d.result || d.error), pending.delete(d.id);
      if (d.method === "Runtime.exceptionThrown") errors.push(JSON.stringify(d.params.exceptionDetails).slice(0, 400));
      if (d.method === "Runtime.consoleAPICalled" && d.params.type === "error") errors.push(JSON.stringify(d.params.args).slice(0, 300));
    };
    const send = (method, params = {}) => new Promise((r) => { pending.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
    await send("Runtime.enable");
    await send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: touch });
    await send("Emulation.setFocusEmulationEnabled", { enabled: true });
    if (touch) await send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
    await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: reduce ? "reduce" : "no-preference" }] });
    const p = {
      send,
      errors,
      // the value of a script run in the page (a thrown error comes back as a string)
      async js(expression) {
        const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
        if (r.exceptionDetails) return "JS ERROR " + JSON.stringify(r.exceptionDetails).slice(0, 300);
        return r.result && r.result.value;
      },
      // load a page (or reload this one) and wait until ready is true and the fonts are in
      async go(url, ready = "true") {
        await send(url ? "Page.navigate" : "Page.reload", url ? { url } : {});
        await p.wait(ready);
      },
      async wait(ready = "true") {
        await sleep(200);
        for (let i = 0; i < 200; i++) {
          if (await p.js(`(() => { try { return !!(${ready}) && document.fonts.status === "loaded"; } catch (e) { return false; } })()`)) break;
          await sleep(100);
        }
        await sleep(300);
      },
      async key(key, code, vk, modifiers = 0) {
        // Enter and Space carry their text, so they press a focused button as a real key would
        const text = key === "Enter" ? "\r" : key === " " ? " " : undefined;
        await send("Input.dispatchKeyEvent", { type: "keyDown", key, code, windowsVirtualKeyCode: vk, modifiers, text });
        await send("Input.dispatchKeyEvent", { type: "keyUp", key, code, windowsVirtualKeyCode: vk, modifiers });
      },
      move: (x, y) => send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y }),
      async click(x, y) {
        for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
      },
      centre: (sel) => p.js(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`),
      async clickSel(sel) {
        await p.click(...(await p.centre(sel)));
      },
      // one finger: start, moves, end; each point [x, y]
      touch: (type, x, y) => send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] }),
      async tap(x, y, holdMs = 40) {
        await p.touch("touchStart", x, y);
        await sleep(holdMs);
        await p.touch("touchEnd", x, y);
      },
      async shot(file) {
        const s = await send("Page.captureScreenshot", { format: "png" });
        fs.writeFileSync(file, Buffer.from(s.data, "base64"));
      },
      async close() {
        await fetch(`http://127.0.0.1:${port}/json/close/${target.id}`);
        ws.close();
      },
    };
    return p;
  }

  async function close() {
    const gone = new Promise((r) => proc.once("exit", r));
    proc.kill();
    await gone;
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
  }
  return { page, close };
}

module.exports = { launch, sleep };
