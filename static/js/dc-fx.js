/* DEAD CHANNEL — FX engine: ASCII field, glitch/warp, synthesized sfx, top-bar behaviour.
   Loads first; exposes window.DCFX for the page scripts. Everything degrades silently. */
(() => {
  "use strict";
  window.DCPAGE = { ac: new AbortController() }; // aborted whenever the page content is swapped
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const D = document.body.dataset;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch { /* blocked */ } },
  };
  const state = { sfx: store.get("dc.sfx", "1") === "1" };
  let activated = false;

  /* ======================================================================
     SFX — tiny WebAudio synth, no assets
     ====================================================================== */
  let ac = null;
  const audio = () => {
    if (!ac) { const A = window.AudioContext || window.webkitAudioContext; if (!A) return null; ac = new A(); }
    if (ac.state === "suspended") ac.resume();
    return ac;
  };
  function tone(freq, dur = 0.08, type = "square", vol = 0.04, slide = 0, at = 0) {
    const c = audio(); if (!c) return;
    const t = c.currentTime + at, o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.linearRampToValueAtTime(Math.max(30, freq + slide), t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(c.destination); o.start(t); o.stop(t + dur + 0.02);
  }
  function noise(dur = 0.15, vol = 0.04, hp = 1800, at = 0, lp = 0) {
    const c = audio(); if (!c) return;
    const n = Math.floor(c.sampleRate * dur), buf = c.createBuffer(1, n, c.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 3);
    const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = buf; f.type = "highpass"; f.frequency.value = hp; g.gain.value = vol;
    let out = s.connect(f);
    if (lp) { const l = c.createBiquadFilter(); l.type = "lowpass"; l.frequency.value = lp; out = out.connect(l); }
    out.connect(g).connect(c.destination); s.start(c.currentTime + at);
  }
  /* a short metallic knock: damped sine thump + a filtered click on top */
  const knock = (f, vol, at = 0) => { tone(f, 0.09, "sine", vol, -f * 0.4, at); noise(0.03, vol * 0.6, 2200, at, 7000); };
  const SFX = {
    click() { noise(0.018, 0.05, 3000, 0, 9000); tone(240, 0.03, "sine", 0.02, -60); },               // switch
    hover() { noise(0.008, 0.012, 5000); },
    tick() { noise(0.012, 0.06, 2600, 0, 8000); tone(1150, 0.008, "triangle", 0.012); },              // dial detent
    open() { noise(0.22, 0.03, 500, 0, 2400); knock(95, 0.07, 0.18); },                               // bolt slides, lands
    ok() { knock(70, 0.09); knock(110, 0.07, 0.11); noise(0.35, 0.02, 300, 0.12, 1400); tone(52, 0.5, "sine", 0.06, -12, 0.11); }, // heavy lock clunk
    bad() { [0, 0.16].forEach((t) => tone(330, 0.12, "square", 0.025, 0, t)); [0.08, 0.24].forEach((t) => tone(262, 0.12, "square", 0.025, 0, t)); }, // alarm
    glitch() { noise(0.1, 0.03, 2600); },
    notify() { noise(0.12, 0.02, 1200, 0, 3500); tone(880, 0.08, "sine", 0.03, 0, 0.12); tone(880, 0.08, "sine", 0.03, 0, 0.26); }, // radio squelch + two pips
    on() { noise(0.018, 0.05, 3000, 0, 9000); tone(300, 0.04, "sine", 0.02, -80); },
  };
  /* recorded safe-dial tick (assets/safe_tick.mp3), decoded once, retriggered on every bolt hover */
  const TICK_URL = ((document.currentScript && document.currentScript.src) || "").replace(/js\/dc-fx\.js.*$/, "assets/safe_tick.mp3");
  let tickBuf = null, tickSrc = null, tickLoading = false;
  const loadTick = () => {
    const c = audio(); if (!c || tickBuf || tickLoading || !TICK_URL) return;
    tickLoading = true;
    fetch(TICK_URL).then((r) => r.arrayBuffer()).then((b) => c.decodeAudioData(b)).then((b) => { tickBuf = b; }).catch(() => { tickLoading = false; });
  };
  SFX.safe = () => {
    const c = audio(); if (!c) return;
    if (!tickBuf) { loadTick(); SFX.tick(); return; }
    try { tickSrc && tickSrc.stop(); } catch { /* already ended */ }
    const src = c.createBufferSource(), g = c.createGain();
    src.buffer = tickBuf; g.gain.value = 0.7; src.connect(g).connect(c.destination); src.start(); tickSrc = src;
  };
  const play = (name) => { if (!state.sfx || !activated) return; try { SFX[name]?.(); } catch { /* audio blocked */ } };

  /* ======================================================================
     AUDIO GESTURE + SFX TOGGLE. There is no music; browsers only allow sound after a first gesture.
     ====================================================================== */
  const NB = 48, spec = new Float32Array(NB), lv = { bass: 0, mid: 0, beat: 0 };
  let mix = 0, analyser = null, music = null; // kept as inert values: the 3D scene reads them (always idle now)
  const levels = () => lv;
  const onFirstGesture = () => { if (activated) return; activated = true; audio(); loadTick(); };
  ["pointerdown", "keydown", "touchstart"].forEach((e) => addEventListener(e, onFirstGesture, { passive: true }));
  function paintToggles() {
    const b = $("#sfx-toggle"); if (!b) return;
    b.setAttribute("aria-pressed", String(state.sfx));
    b.title = `Sound effects: ${state.sfx ? "on" : "off"}`;
  }
  $("#sfx-toggle")?.addEventListener("click", () => {
    state.sfx = !state.sfx; store.set("dc.sfx", state.sfx ? "1" : "0"); paintToggles(); play("on");
  });
  paintToggles();

  /* ======================================================================
     WARP — SVG displacement burst on any element
     ====================================================================== */
  function warp(el, ms = 320, amp = 36) {
    if (reduce || !el) return;
    const t = $("#dc-turb"), d = $("#dc-disp"); if (!t || !d) return;
    el.style.filter = "url(#dc-warp)";
    const t0 = performance.now();
    const f = (now) => {
      const p = (now - t0) / ms;
      if (p >= 1) { d.setAttribute("scale", "0"); el.style.filter = ""; return; }
      d.setAttribute("scale", (amp * Math.sin(p * Math.PI)).toFixed(1));
      t.setAttribute("baseFrequency", `0.004 ${(0.15 + Math.random() * 0.6).toFixed(3)}`);
      requestAnimationFrame(f);
    };
    requestAnimationFrame(f);
  }

  /* glitch-ready headings (captured before any scramble rewrites them) */
  const decorate = () => $$(".display, .page-head h1").forEach((el) => {
    if (el.dataset.text) { el.classList.add("glitch"); return; }
    const txt = el.innerText.trim(); if (!txt) return;
    el.dataset.text = txt; el.classList.add("glitch");
  });
  decorate();

  /* ======================================================================
     TOP BAR: menu, hamburger, clock, click/hover sfx, page transitions
     ====================================================================== */
  const bar = $(".bar");
  $("#burger")?.addEventListener("click", (e) => {
    const open = bar.classList.toggle("open"); e.currentTarget.setAttribute("aria-expanded", String(open));
  });
  const closeMenu = () => { $("#menu-panel")?.classList.remove("on"); $("#menu-btn")?.setAttribute("aria-expanded", "false"); };
  document.addEventListener("click", (e) => {
    const mb = e.target.closest("#menu-btn");
    if (mb) { const on = $("#menu-panel").classList.toggle("on"); mb.setAttribute("aria-expanded", String(on)); return; }
    if (!e.target.closest(".menu")) closeMenu();
  });
  addEventListener("keydown", (e) => { if (e.key === "Escape") { closeMenu(); bar?.classList.remove("open"); } });

  const clock = $("#sys-clock");
  if (clock) {
    const tick = () => { const n = new Date(); clock.textContent = [n.getHours(), n.getMinutes(), n.getSeconds()].map((x) => String(x).padStart(2, "0")).join(":"); };
    tick(); setInterval(tick, 1000);
  }

  // delegated feedback sounds
  document.addEventListener("click", (e) => {
    if (e.target.closest("#sfx-toggle")) return;
    if (e.target.closest("a, button, .tile, .chip, .district")) play("click");
  });
  let lastHover = 0;
  document.addEventListener("mouseover", (e) => {
    const t = e.target.closest(".links a, .tile, .district, .chip");
    if (!t || t === document._lastHover) return;
    document._lastHover = t;
    const now = performance.now(); if (now - lastHover < 70) return; lastHover = now;
    play("hover");
  });

  // glitch-out page transition
  document.addEventListener("click", (e) => {
    const a = e.target.closest("a[href]");
    if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    if (a.target && a.target !== "_self") return;
    if (a.hasAttribute("download") || a.dataset.noFx !== undefined) return;
    let u; try { u = new URL(a.href, location.href); } catch { return; }
    if (u.origin !== location.origin || !/^https?:$/.test(u.protocol)) return;
    if (u.pathname === location.pathname && u.search === location.search) return;
    e.preventDefault();
    go(a.href, true);
  });
  addEventListener("popstate", () => go(location.href, false));
  // POST forms (login, register, reset...) submit in the background too, without a full reload
  document.addEventListener("submit", (e) => {
    const f = e.target;
    if (e.defaultPrevented || !(f instanceof HTMLFormElement) || (f.method || "").toLowerCase() !== "post") return;
    if ((f.target && f.target !== "_self") || f.dataset.noFx !== undefined || !f.closest("main")) return;
    let u; try { u = new URL(f.action || location.href, location.href); } catch { return; }
    if (u.origin !== location.origin) return;
    e.preventDefault();
    go(u.href, true, { method: "POST", body: new FormData(f, e.submitter) }, f);
  });

  /* ======================================================================
     SOFT NAVIGATION - the page content is swapped in place, so the music, the analyser and the
     ASCII field keep running across pages. Anything unexpected falls back to a normal load.
     ====================================================================== */
  const PAGE_JS = ["js/dc.js", "js/dc-board.js", "js/dc-pages.js", "js/dc-home.js"];
  let navId = 0;
  const runScript = (src, text) => new Promise((res) => {
    const n = document.createElement("script");
    if (src) { n.src = src; n.onload = n.onerror = () => res(); } else { n.textContent = text; }
    document.body.appendChild(n); if (!src) res();
  });
  async function go(url, push, opts, form) {
    const my = ++navId, hard = () => { if (form) form.submit(); else location.href = url; };
    try {
      if (!window.fetch || !window.DOMParser) return hard();
      const t0 = performance.now();
      if (!reduce) { play("glitch"); document.body.classList.add("leaving"); warp($("main"), 260, 60); }
      const res = await fetch(url, { credentials: "same-origin", ...(opts || {}) });
      const type = res.headers.get("content-type") || "";
      if (!type.includes("text/html") || new URL(res.url).origin !== location.origin) return hard();
      const doc = new DOMParser().parseFromString(await res.text(), "text/html");
      const nb = doc.body, nm = doc.querySelector("main");
      if (!nm || !doc.querySelector(".bar")) return hard();
      const wait = 210 - (performance.now() - t0);
      if (!reduce && wait > 0) await new Promise((r) => setTimeout(r, wait));
      if (my !== navId) return; // a newer navigation took over

      window.DCPAGE.ac.abort(); window.DCPAGE = { ac: new AbortController() };
      for (const k of ["page", "root", "nonce", "authed", "start", "end"]) document.body.dataset[k] = nb.dataset[k] || "";
      document.title = doc.title;
      doc.head.querySelectorAll('link[rel="stylesheet"]').forEach((l) => {
        if (![...document.head.querySelectorAll('link[rel="stylesheet"]')].some((x) => x.href === l.href)) document.head.appendChild(l.cloneNode());
      });
      const init = [...doc.head.querySelectorAll("script:not([src])")].find((x) => x.textContent.includes("window.init"));
      if (init) await runScript(null, init.textContent);
      const nl = doc.querySelector("#links"), ol = $("#links"); if (nl && ol) ol.innerHTML = nl.innerHTML;
      // signing in or out changes the account block of the bar (the music controls are left alone)
      const na = doc.querySelector(".bar-tools .menu, .bar-tools .cta-links"), oa = $(".bar-tools .menu, .bar-tools .cta-links");
      if (na && oa && na.outerHTML !== oa.outerHTML) oa.replaceWith(document.importNode(na, true));
      $("main").replaceWith(document.importNode(nm, true));
      if (push && res.url !== location.href) history.pushState({ dc: 1 }, "", res.url);
      const hash = new URL(res.url).hash;
      scrollTo(0, 0); if (hash) document.getElementById(decodeURIComponent(hash.slice(1)))?.scrollIntoView();
      document.body.classList.remove("leaving"); $(".bar")?.classList.remove("open");
      closeMenu(); decorate();
      // our page scripts always re-run (they read the new DOM); other scripts only when not already loaded
      const have = new Set([...document.scripts].map((x) => x.getAttribute("src")).filter(Boolean));
      for (const p of PAGE_JS) {
        const el = [...document.scripts].find((x) => (x.getAttribute("src") || "").includes(p));
        if (el) await runScript(el.getAttribute("src"));
      }
      for (const s of nb.querySelectorAll("script")) {
        const src = s.getAttribute("src");
        if (src ? have.has(src) : !s.textContent.trim()) continue;
        if (src && PAGE_JS.concat("js/dc-fx.js").some((p) => src.includes(p))) continue;
        await runScript(src, s.textContent);
      }
      document.dispatchEvent(new Event("dc:page"));
    } catch (err) { console.warn("soft navigation failed, loading normally:", err); hard(); }
  }
  addEventListener("pageshow", () => document.body.classList.remove("leaving"));

  window.DCFX = {
    play, warp, state, store, levels,
    debug: () => ({ ctx: ac && ac.state, sfx: state.sfx }),
  };
})();
