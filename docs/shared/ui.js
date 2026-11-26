/*
 * Small page controls shared by the pages: a search box with a list (the
 * ARIA combobox pattern), popovers, "?" toggletips and the timeline bar.
 * Styles are in theme.css.
 *
 * Plain script: sets window.UI.
 */
(function () {
  "use strict";

  // ---------- combobox: a text box that filters a list as you type ----------
  // o.search(text) returns entries ({ label, hint }); o.pick(entry) is called
  // with the one chosen. status is a live region for the number of matches.
  // Returns set(text) to show a value chosen some other way.
  function combobox(input, list, o) {
    let items = [], active = -1, value = input.value;
    const setActive = (i) => {
      active = i;
      [...list.children].forEach((li, j) => li.setAttribute("aria-selected", String(j === i)));
      if (i < 0) return input.removeAttribute("aria-activedescendant");
      input.setAttribute("aria-activedescendant", list.children[i].id);
      list.children[i].scrollIntoView({ block: "nearest" });
    };
    const open = (on) => {
      list.hidden = !on;
      input.setAttribute("aria-expanded", String(on));
      if (!on) setActive(-1);
    };
    const render = () => {
      // the box still shows the chosen value: list everything, not just that
      items = o.search(input.value === value ? "" : input.value);
      list.replaceChildren(...items.map((e, i) => {
        const li = document.createElement("li"), name = document.createElement("span"), hint = document.createElement("span");
        li.id = `${list.id}-${i}`;
        li.setAttribute("role", "option");
        li.setAttribute("aria-selected", "false");
        name.textContent = e.label;
        hint.textContent = e.hint || "";
        hint.className = "hint";
        li.append(name, hint);
        return li;
      }));
      open(items.length > 0);
      if (o.status) o.status.textContent = items.length ? `${items.length} ${items.length === 1 ? "match" : "matches"}. Use the up and down arrows to choose.` : "No matches.";
    };
    const choose = (i) => {
      const e = items[i];
      if (!e) return;
      value = input.value = e.label;
      open(false);
      o.pick(e);
    };
    const revert = () => {
      input.value = value;
      open(false);
    };
    input.addEventListener("input", render);
    input.addEventListener("click", () => {
      input.select();
      if (list.hidden) render();
    });
    input.addEventListener("keydown", (e) => {
      const n = items.length;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        if (list.hidden) return render();
        if (n) setActive(e.key === "ArrowDown" ? (active + 1) % n : active <= 0 ? n - 1 : active - 1);
      } else if (e.key === "Enter" && !list.hidden && n) {
        e.preventDefault();
        choose(Math.max(0, active));
      } else if (e.key === "Escape" && (!list.hidden || input.value !== value)) {
        e.preventDefault();
        e.stopPropagation();
        revert();
      }
    });
    // leaving the box puts back the chosen value, but switching windows keeps what you typed
    input.addEventListener("blur", () => document.hasFocus() && revert());
    list.addEventListener("pointerdown", (e) => e.preventDefault()); // keep focus in the box
    list.addEventListener("click", (e) => {
      const li = e.target.closest("[role=option]");
      if (li) choose([...list.children].indexOf(li));
    });
    return (text) => {
      value = input.value = text;
    };
  }

  // ---------- popovers: a button that shows and hides a panel ----------
  const pops = [];
  function popover(button, panel, onToggle) {
    const set = (on) => {
      if (on) pops.forEach((p) => p !== set && p(false)); // one at a time
      panel.hidden = !on;
      button.setAttribute("aria-expanded", String(on));
      if (onToggle) onToggle(on);
    };
    set.button = button;
    set.panel = panel;
    pops.push(set);
    button.addEventListener("click", () => set(panel.hidden));
    set(false);
    return set;
  }
  document.addEventListener("pointerdown", (e) => {
    for (const p of pops) if (!p.panel.hidden && !p.panel.contains(e.target) && !p.button.contains(e.target)) p(false);
  });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    const p = pops.find((q) => !q.panel.hidden);
    if (!p) return;
    p(false);
    p.button.focus();
    e.stopImmediatePropagation();
  });

  // ---------- "?" toggletips ----------
  // A button with data-tip shows that text in a bubble: on click (it stays
  // until a second click, Escape or a click elsewhere) or while the mouse is
  // over it. The bubble is a live region, so screen readers read it out.
  const bubble = document.createElement("div");
  bubble.className = "qtip-bubble";
  bubble.setAttribute("role", "status");
  let owner = null, pinned = false;
  const hideTip = () => {
    owner = null;
    pinned = false;
    bubble.textContent = "";
  };
  const showTip = (b, pin) => {
    owner = b;
    pinned = pin;
    bubble.textContent = b.dataset.tip;
    const r = b.getBoundingClientRect(), w = Math.min(280, innerWidth - 24);
    bubble.style.width = w + "px";
    bubble.style.left = Math.max(12, Math.min(innerWidth - w - 12, r.left + r.width / 2 - w / 2)) + "px";
    const below = r.bottom + 8, h = bubble.offsetHeight;
    bubble.style.top = (below + h < innerHeight - 8 ? below : r.top - 8 - h) + "px";
  };
  document.addEventListener("DOMContentLoaded", () => document.body.appendChild(bubble));
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-tip]");
    if (b) return owner === b && pinned ? hideTip() : showTip(b, true);
    if (owner && !bubble.contains(e.target)) hideTip();
  });
  document.addEventListener("pointerover", (e) => {
    const b = e.pointerType === "mouse" && e.target.closest("[data-tip]");
    if (b && !pinned) showTip(b, false);
  });
  document.addEventListener("pointerout", (e) => {
    const b = e.target.closest("[data-tip]");
    if (b && b === owner && !pinned && !b.contains(e.relatedTarget)) hideTip();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && owner) {
      hideTip();
      e.stopImmediatePropagation();
    }
  });
  document.addEventListener("scroll", () => owner && hideTip(), true);

  // ---------- one value in the URL hash, leaving the others alone ----------
  const hashGet = (key) => new URLSearchParams(location.hash.slice(1)).get(key);
  function hashSet(key, value) {
    const p = new URLSearchParams(location.hash.slice(1));
    if (value == null) p.delete(key);
    else p.set(key, value);
    const h = p.toString();
    history.replaceState(null, "", h ? "#" + h : location.pathname + location.search);
  }

  // ---------- timeline: step back, play or pause, step forward, a scrubber, the position and the speed ----------
  // root holds .tl-back, .tl-play, .tl-fwd, .tl-scrub, .tl-label and .tl-speed.
  // The page owns the clock: o.toggle() plays or pauses, o.step(d) moves d
  // steps (1 or 10, back or forward), o.seek(k) jumps to step k and
  // o.speed(x) sets how fast it plays (1 is the page's normal pace). The speed
  // is kept in the URL hash as speed=. Keys, anywhere but a text box or the
  // map: Space plays and pauses, Left and Right step one, with Shift ten.
  // Returns render(k, N, state, text), where state is "playing", "paused" or
  // "done" and text says what the position means.
  const SPEEDS = [0.25, 0.5, 1, 2, 4];
  function timeline(root, o) {
    const q = (c) => root.querySelector(c);
    const play = q(".tl-play"), back = q(".tl-back"), fwd = q(".tl-fwd"), scrub = q(".tl-scrub"), label = q(".tl-label"), speed = q(".tl-speed");
    // aria-disabled rather than disabled, so a button keeps focus at either end
    const live = (b) => b.getAttribute("aria-disabled") !== "true";
    play.addEventListener("click", () => o.toggle());
    back.addEventListener("click", (e) => live(back) && o.step(e.shiftKey ? -10 : -1));
    fwd.addEventListener("click", (e) => live(fwd) && o.step(e.shiftKey ? 10 : 1));
    scrub.addEventListener("input", () => o.seek(Number(scrub.value)));
    const setSpeed = (x, save) => {
      speed.value = String(x);
      o.speed(x);
      if (save) hashSet("speed", x === 1 ? null : x);
    };
    const fromHash = () => {
      const x = Number(hashGet("speed") || 1);
      setSpeed(SPEEDS.includes(x) ? x : 1, false);
    };
    fromHash();
    addEventListener("hashchange", fromHash); // a pasted link with another speed
    speed.addEventListener("change", () => setSpeed(Number(speed.value), true));
    document.addEventListener("keydown", (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
      const t = e.target, tag = t.tagName, type = tag === "INPUT" ? t.type : "";
      // text boxes, lists and the map (whose arrow keys move it) keep their keys
      if (t.isContentEditable || tag === "TEXTAREA" || tag === "SELECT" || tag === "CANVAS" || (type && type !== "range" && type !== "checkbox")) return;
      if (e.key === " ") {
        if (tag === "BUTTON" || tag === "A" || tag === "SUMMARY" || type === "checkbox") return; // Space presses those
        e.preventDefault();
        o.toggle();
      } else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        e.preventDefault();
        o.step((e.key === "ArrowRight" ? 1 : -1) * (e.shiftKey ? 10 : 1));
      }
    });
    let shown = "";
    return (k, N, state, text) => {
      const key = [k, N, state, text].join("|");
      if (key === shown) return;
      shown = key;
      scrub.max = N;
      scrub.value = k;
      scrub.setAttribute("aria-valuetext", text);
      label.textContent = text;
      play.dataset.state = state;
      play.setAttribute("aria-label", state === "playing" ? "Pause" : state === "done" ? "Play again" : "Play");
      back.setAttribute("aria-disabled", String(k <= 0));
      fwd.setAttribute("aria-disabled", String(state === "done"));
    };
  }

  // ---------- bottom sheet: the panel on phones (below 768 px) ----------
  // The panel slides up over the map, with three heights: peek (the handle
  // and a one-line summary), half and full. Drag the handle and the sheet
  // follows the finger; let go and it settles on the nearest height, or a
  // flick carries it on to the next. Tap the handle, or press Enter or Space
  // on it, to go up a step, and from full back to peek. At half and full the
  // element in opts.dock (the timeline) moves into the top of the sheet,
  // under the summary, so nothing floats over the map; at peek it goes back.
  // opts.onChange(snap, shown) is called after every move, with how many
  // pixels of the sheet will show. Wider than 767 px it does nothing.
  //
  // The sheet is always full height and slides with a transform, so moving
  // it never lays the page out again. On the panel's parent: --sheet-h is
  // how much shows (the map's buttons ride on it), --sheet-full the full
  // height, and --sheet-pad the part below the screen, as padding so the
  // panel can still scroll to its end.
  const PHONE = matchMedia("(max-width: 767px)");
  const SNAPS = ["peek", "half", "full"];
  const SNAP_SAY = { peek: "Show more of the panel", half: "Show all of the panel", full: "Show less of the panel" };
  function sheet(panel, handle, opts = {}) {
    const host = panel.parentElement, top = handle.parentElement, summary = top.querySelector(".sheet-summary"), bar = opts.dock;
    const home = bar && { parent: bar.parentElement, next: bar.nextSibling };
    let snap = "peek", drag = null, shown = 0;
    const heights = () => {
      // peek: the handle and the summary, whether or not the timeline sits under them
      const H = host.clientHeight, peek = summary.offsetTop + summary.offsetHeight + 11;
      return { peek, half: Math.round(Math.max(peek + 160, H * 0.5)), full: H - 8 };
    };
    const dock = (on) => {
      if (!bar) return;
      if (on && bar.parentElement !== top) top.appendChild(bar);
      else if (!on && bar.parentElement === top) home.parent.insertBefore(bar, home.next);
    };
    const show = (h) => {
      shown = Math.round(h);
      host.style.setProperty("--sheet-h", shown + "px");
    };
    const to = (name) => {
      snap = name;
      if (!PHONE.matches) return dock(false);
      dock(name !== "peek");
      const H = heights();
      panel.dataset.snap = host.dataset.snap = name;
      if (name === "peek") panel.scrollTop = 0;
      host.style.setProperty("--sheet-full", H.full + "px");
      host.style.setProperty("--sheet-pad", H.full - H[name] + "px");
      show(H[name]);
      handle.setAttribute("aria-label", SNAP_SAY[name]);
      handle.setAttribute("aria-expanded", String(name !== "peek"));
      if (opts.onChange) opts.onChange(name, H[name]);
    };
    const next = () => to(SNAPS[(SNAPS.indexOf(snap) + 1) % SNAPS.length]);
    handle.addEventListener("pointerdown", (e) => {
      if (!PHONE.matches) return;
      handle.setPointerCapture(e.pointerId);
      drag = { y: e.clientY, h: shown, moved: false, trail: [[e.timeStamp, e.clientY]] };
      panel.classList.add("dragging");
    });
    handle.addEventListener("pointermove", (e) => {
      if (!drag) return;
      const dy = e.clientY - drag.y, H = heights();
      if (Math.abs(dy) > 6) drag.moved = true;
      if (!drag.moved) return;
      show(Math.max(H.peek, Math.min(H.full, drag.h - dy))); // follows the finger 1:1
      drag.trail.push([e.timeStamp, e.clientY]);
      while (drag.trail.length > 2 && e.timeStamp - drag.trail[0][0] > 100) drag.trail.shift();
    });
    const release = (e) => {
      if (!drag) return;
      const d = drag;
      drag = null;
      panel.classList.remove("dragging");
      if (!d.moved) return e.type === "pointerup" && next(); // a tap
      // A flick (faster than 0.4 px/ms) goes on to the next height that way;
      // a slower release settles on the nearest height.
      const [t0, y0] = d.trail[0], v = (e.clientY - y0) / Math.max(1, e.timeStamp - t0), H = heights();
      if (Math.abs(v) >= 0.4) {
        const ahead = v < 0 ? SNAPS.filter((s) => H[s] > shown + 1) : SNAPS.filter((s) => H[s] < shown - 1).reverse();
        return to(ahead[0] || (v < 0 ? "full" : "peek"));
      }
      to(SNAPS.reduce((a, b) => (Math.abs(H[b] - shown) < Math.abs(H[a] - shown) ? b : a)));
    };
    handle.addEventListener("pointerup", release);
    handle.addEventListener("pointercancel", release);
    handle.addEventListener("click", (e) => e.detail === 0 && next()); // Enter or Space; a tap is handled on pointerup
    new ResizeObserver(() => !drag && PHONE.matches && to(snap)).observe(host);
    PHONE.addEventListener("change", () => {
      if (PHONE.matches) return to(snap);
      dock(false);
      for (const v of ["--sheet-h", "--sheet-full", "--sheet-pad"]) host.style.removeProperty(v);
      delete panel.dataset.snap;
      delete host.dataset.snap;
    });
    to(snap);
    return { to, get: () => snap, phone: () => PHONE.matches, shown: () => shown };
  }

  // On a phone, the fit options that frame a route in the part of the map
  // that shows: below the buttons at its top, and above the sheet (which
  // shows `shown` px) and every control riding on the map above it, with
  // 12 px to spare. Worked out from the layout and the sheet's settled
  // height, since the sheet and the controls may still be sliding. Null on
  // wider screens. For MapView.fitOpts: fill is the share of the map to
  // fill, nudge how far below its middle to centre.
  function phoneFit(map, shown) {
    if (!PHONE.matches) return null;
    const m = map.getBoundingClientRect(), H = m.height;
    let top = 0, bottom = H - shown;
    for (const el of map.querySelectorAll(".map-tl > *, .map-tr > *")) {
      const r = el.getBoundingClientRect();
      if (r.height) top = Math.max(top, r.bottom - m.top);
    }
    // the controls along the bottom ride 12 px above the sheet (see layout.css)
    const row = map.querySelector(".map-bottom");
    if (row) {
      const base = H - 12 - row.offsetHeight - shown;
      for (const el of row.children)
        if (el.offsetHeight && getComputedStyle(el).visibility !== "hidden") bottom = Math.min(bottom, base + el.offsetTop);
    }
    (top += 12), (bottom -= 12);
    return { fill: [0.86, Math.max(0.15, (bottom - top) / H)], nudge: (top + bottom) / 2 - H / 2 };
  }

  window.UI = { combobox, popover, timeline, hashGet, hashSet, sheet, phoneFit };
})();
