// Records the README demo GIF from the live site: the example walk (War
// Memorial Dr to Gouger St), Find routes, the three searches racing and both
// routes drawing at 1x, then a 2 s hold on the result. 1280 x 800, dark
// theme, 2x pixels, in headless Chrome (tools/chrome.js).
//
// The recording is deterministic. The page loads on the same walk and
// camera every time, and instead of filming it in real time this script
// moves the replay's clock itself, one frame at a time (1/15 s), and takes a
// screenshot at each step, so no frame is dropped and the result plays at
// exactly 1x. A screenshot has no cursor, so none shows. ffmpeg then builds
// the GIF (palettegen and paletteuse).
//
//   node tools/record_demo.js [url] [out.gif]
// Defaults: https://agrim1305.github.io/Pathfinder/ and docs/screenshots/demo.gif.
// Needs ffmpeg on the PATH. Set FPS or WIDTH to change the GIF's frame rate or width.
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");
const { launch, sleep } = require("./chrome.js");

const SITE = "https://agrim1305.github.io/Pathfinder/";

// Open the Adelaide page on the example walk, as a return visit (no welcome
// card), at w x h CSS pixels and `scale` device pixels per CSS pixel.
async function openAdelaide(chrome, { url = SITE, w = 1280, h = 800, scale = 2, theme = "dark" } = {}) {
  const p = await chrome.page({ w, h });
  await p.send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: scale, mobile: false });
  const at = `${url}?demo#theme=${theme}`;
  await p.go(at, "!!window.app");
  await p.js("localStorage.setItem('pathfinder-welcome-seen', '1')");
  await p.go(null, "!!window.app");
  await sleep(800); // fonts and the first frames settle
  return p;
}

// Wait until the page has drawn a new frame.
const painted = (p) => p.js("new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))");

// Click Find routes, then step the replay from its start to its end, one
// frame every 1000/fps ms, saving a screenshot for each to dir. Returns the
// number of frames written.
async function recordRace(p, dir, { fps = 15, lead = 0.5, hold = 2 } = {}) {
  let n = 0;
  const shot = async () => {
    await painted(p);
    await p.shot(path.join(dir, `f${String(n++).padStart(4, "0")}.png`));
  };
  // the walk at its start, before the click
  await p.js("app.playing = false; app.seek(0); app.view.kick()");
  for (let i = 0; i < Math.round(lead * fps); i++) await shot();
  // Find routes, then take over the clock: speed 0 keeps the page from
  // moving it on in real time, and each step sets it.
  await p.clickSel("#find");
  await p.js("app.speed = 0; app.t = 0; app.playing = true; app.view.kick()");
  const total = await p.js("app.res.tm.total");
  for (let t = 0; t < total; t += 1000 / fps) {
    await p.js(`app.t = ${t}; app.view.kick()`);
    await shot();
  }
  await p.js("app.t = app.res.tm.total; app.view.kick()");
  for (let i = 0; i < Math.round(hold * fps); i++) await shot();
  return n;
}

// The frames as a GIF: scaled to width px, one palette for the whole clip.
function encodeGif(dir, out, { fps = 15, width = 900 } = {}) {
  const vf = `scale=${width}:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=256:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle`;
  const r = spawnSync("ffmpeg", ["-y", "-loglevel", "error", "-framerate", String(fps), "-i", path.join(dir, "f%04d.png"), "-vf", vf, "-loop", "0", out], { stdio: "inherit" });
  if (r.status !== 0) throw new Error("ffmpeg failed");
  return fs.statSync(out).size;
}

module.exports = { openAdelaide, recordRace, encodeGif, painted, SITE };

if (require.main === module) {
  (async () => {
    const [url = SITE, out = path.join(__dirname, "..", "docs", "screenshots", "demo.gif")] = process.argv.slice(2);
    const fps = Number(process.env.FPS || 15), width = Number(process.env.WIDTH || 900);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pathfinder-demo-"));
    const chrome = await launch();
    try {
      const p = await openAdelaide(chrome, { url });
      const frames = await recordRace(p, dir, { fps });
      if (p.errors.length) console.log("page errors:", p.errors);
      const bytes = encodeGif(dir, out, { fps, width });
      console.log(`${frames} frames at ${fps} fps (${(frames / fps).toFixed(1)} s), ${width} px wide: ${out}, ${(bytes / 1e6).toFixed(2)} MB`);
    } finally {
      await chrome.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  })();
}
