/* DEAD CHANNEL — vanilla JS, talks to the stock CTFd REST API. */
(() => {
  "use strict";

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const D = document.body.dataset;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const pad = (n) => String(n).padStart(2, "0");
  const esc = (s) =>
    String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  const ROOT = D.root || "";
  async function api(path, opts = {}) {
    if (D.archive === "true") return window.DC_ARCHIVE.api(path, opts);
    try {
      const res = await fetch(ROOT + "/api/v1" + path, {
        credentials: "same-origin",
        ...opts,
        headers: { Accept: "application/json", "Content-Type": "application/json", "CSRF-Token": D.nonce, ...(opts.headers || {}) },
      });
      const body = await res.json().catch(() => ({}));
      return { status: res.status, ...body };
    } catch (e) {
      return { status: 0, success: false, errors: { network: "unreachable" } };
    }
  }

  window.DC = { $, $$, D, ROOT, api, esc, pad, reduce };

  /* --- text scramble --------------------------------------------------- */
  const GLYPHS = "!<>-_/[]{}=+*^?#01";
  function scramble(el, text, dur = 650) {
    text = text ?? el.dataset.scramble ?? el.textContent;
    if (reduce) { el.textContent = text; return; }
    const t0 = performance.now();
    const step = (now) => {
      const p = Math.min(1, (now - t0) / dur);
      let out = "";
      for (let i = 0; i < text.length; i++) {
        out += text[i] === " " || i < p * text.length ? text[i] : GLYPHS[(Math.random() * GLYPHS.length) | 0];
      }
      el.textContent = out;
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
  $$("[data-scramble]").forEach((el) => scramble(el));

  /* --- boot log (home + auth) ----------------------------------------- */
  function boot(host, lines) {
    if (!host) return;
    host.innerHTML = "";
    const cur = document.createElement("span");
    cur.className = "cur";
    let timer, dead = false;
    let i = 0;
    const next = () => {
      if (dead) return;
      if (i >= lines.length) { host.appendChild(cur); return; }
      const row = document.createElement("div");
      const [label, state] = lines[i++];
      row.innerHTML = `${esc(label)} <span class="ok">${esc(state)}</span>`;
      host.insertBefore(row, cur.parentNode ? cur : null);
      host.appendChild(cur);
      timer = setTimeout(next, reduce ? 0 : 340 + Math.random() * 260);
    };
    next();
    window.DCPAGE.ac.signal.addEventListener("abort", () => { dead = true; clearTimeout(timer); });
  }
  boot($("#auth-log"), [
    ["> checkpoint", "armed"],
    ["> face scan", "masked"],
    ["> awaiting codename", "..."],
  ]);

  /* --- countdown ------------------------------------------------------- */
  (function clock() {
    const val = $("#clock-val"), label = $("#clock-label");
    if (!val) return;
    if (D.archive === "true") { label.textContent = "Status"; val.textContent = "ARCHIVED"; return; }
    const start = +D.start || 0, end = +D.end || 0;
    if (!start && !end) { label.textContent = "Schedule"; val.textContent = "UNTIMED"; return; }
    const tick = () => {
      const now = Date.now() / 1000;
      let target, text;
      if (start && now < start) { target = start; text = "Heist starts in"; }
      else if (end && now < end) { target = end; text = "Escape window closes in"; }
      else { label.textContent = "Status"; val.textContent = "HEIST OVER"; return false; }
      let s = Math.max(0, Math.floor(target - now));
      const d = Math.floor(s / 86400); s %= 86400;
      const h = Math.floor(s / 3600); s %= 3600;
      const m = Math.floor(s / 60); s %= 60;
      label.textContent = text;
      val.innerHTML = `${pad(d)}<i>:</i>${pad(h)}<i>:</i>${pad(m)}<i>:</i>${pad(s)}`;
      return true;
    };
    if (!tick()) return;
    const id = setInterval(() => { if (!tick()) clearInterval(id); }, 1000);
    window.DCPAGE.ac.signal.addEventListener("abort", () => clearInterval(id));
  })();

  /* --- tiny, safe markdown (escape first, then format) ---------------- */
  function mdLite(src) {
    return esc(src || "")
      .split(/\n{2,}/)
      .map((p) =>
        "<p>" +
        p
          .replace(/`([^`]+)`/g, "<code>$1</code>")
          .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
          .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>')
          .replace(/\n/g, "<br>") +
        "</p>"
      )
      .join("");
  }

  /* ======================================================================
     CHALLENGES
     ====================================================================== */
  function challengesPage() {
    const stage = $("#stage"), wheel = $("#wheel"), items = $("#items"), rim = $("#rim"), focus = $("#focus"), sstate = $("#stage-state");
    const rail = $("#districts"), moduleRail = $("#archive-modules"), cons = $("#console"), veil = $("#veil");
    const S = { list: [], view: [], cat: "ALL", module: null, open: null, opener: null, q: "", hide: false };
    const $q = $("#q"), $hide = $("#hide-solved"), $count = $("#count"), $spin = $("#spin"), listEl = $("#list");
    const store = window.DCFX?.store;
    const sfx = (nm) => window.DCFX?.play(nm);

    /* ---- wheel state: pos is a fractional index into S.view and wraps around ---- */
    const W = { pos: 0, target: 0, tween: null, drag: null, last: -1, w: 0, h: 0, R: 300, sp: 72, ax: 80, cx: 0, cy: 0, step: 0.2, raf: 0, nodes: new Map(), active: -1 };
    const cnt = () => S.view.length;
    const wrap = (i) => ((i % cnt()) + cnt()) % cnt();
    // shortest signed distance from a to b on the circle
    const delta = (a, b) => { const m = cnt(); let d = (((b - a) % m) + m) % m; if (d > m / 2) d -= m; return d; };
    const small = () => W.w < 520;

    function stateBlock(kind, title, msg, action = "") {
      stage.classList.add("empty");
      sstate.innerHTML = `<div class="state ${kind}"><h3>${esc(title)}</h3><p>${esc(msg)}</p>${action}</div>`;
      rail.innerHTML = "";
    }

    async function load() {
      stage.classList.remove("empty"); stage.classList.add("loading");
      const r = await api("/challenges");
      stage.classList.remove("loading");
      if (!r.success) {
        const denied = r.status === 403 || r.status === 401;
        return stateBlock("err", denied ? "Access denied" : "Signal lost",
          denied ? "The grid only talks to registered operators. Authenticate to see the jobs."
                 : "Could not reach the jobs feed. The network may be down or the CTF paused.",
          denied ? '<a class="btn" href="/login">Authenticate <span class="arrow">&rarr;</span></a>'
                 : '<button class="btn ghost" id="retry">Retry uplink</button>');
      }
      S.list = r.data || [];
      if (!S.list.length) {
        return stateBlock("", "The vault room is empty", "The Professor has not posted any jobs yet. Check back when the clock hits zero.");
      }
      render();
      const h = location.hash.match(/^#c(\d+)$/);
      if (h) { const i = S.view.findIndex((c) => c.id === +h[1]); if (i >= 0) { W.pos = W.target = i; place(); } open(+h[1]); }
    }

    function render(keepId) {
      const cats = [...new Set(S.list.map((c) => c.category))].sort();
      rail.innerHTML =
        ["ALL", ...cats].map((c) => {
          const set = c === "ALL" ? S.list : S.list.filter((x) => x.category === c);
          const solved = set.filter((x) => x.solved_by_me).length;
          return `<button class="district" aria-pressed="${S.cat === c}" data-cat="${esc(c)}">
            <span>${esc(c)}</span><span class="num">${pad(solved)}/${pad(set.length)}</span>
            <span class="bar"><i style="--p:${set.length ? solved / set.length : 0}"></i></span></button>`;
        }).join("");

      if (moduleRail && D.archive === "true") {
        const modules = [...new Map(S.list.filter((challenge) => challenge.module_id != null)
          .map((challenge) => [challenge.module_id, challenge.module_name])).entries()]
          .map(([id, name]) => ({ id: Number(id), name }))
          .sort((a, b) => a.id - b.id);
        const unassigned = S.list.filter((challenge) => challenge.module_id == null).length;
        const moduleTab = (id, name, count) => `<button class="district" type="button" aria-pressed="${S.module === id}" data-module="${id ?? ""}">
          <span>${esc(name)}</span><span class="num">${pad(count)}</span></button>`;
        moduleRail.innerHTML = moduleTab(null, "All modules", S.list.length) +
          modules.map((module) => moduleTab(module.id, module.name, S.list.filter((challenge) => challenge.module_id === module.id).length)).join("") +
          (unassigned ? moduleTab("unassigned", "Unassigned", unassigned) : "");
        moduleRail.hidden = false;
      }

      const q = S.q.trim().toLowerCase();
      const prev = keepId ?? S.view[W.active]?.id;
      S.view = S.list.filter((c) =>
        (S.cat === "ALL" || c.category === S.cat) && !(S.hide && c.solved_by_me) &&
        (S.module === null || (S.module === "unassigned" ? c.module_id == null : c.module_id === S.module)) &&
        (!q || c.name.toLowerCase().includes(q) || c.category.toLowerCase().includes(q) ||
          (c.module_name || "").toLowerCase().includes(q) ||
          (c.tags || []).some((t) => String(t.value).toLowerCase().includes(q))));
      if ($count) $count.textContent = `${S.view.length} / ${S.list.length} jobs`;
      const vals = S.list.map((c) => c.value).sort((a, b) => b - a);
      S.bigCut = vals[Math.max(0, Math.floor(vals.length * 0.12) - 1)];
      stage.classList.toggle("empty", !S.view.length);
      sstate.innerHTML = S.view.length ? "" : '<div class="state"><h3>Nothing here</h3><p>No job matches that filter.</p></div>';
      // keep the same contract in focus when the list changes under it
      const keep = S.view.findIndex((c) => c.id === prev);
      W.pos = W.target = keep >= 0 ? keep : 0; W.tween = null; W.last = -1;
      for (const el of W.nodes.values()) el.remove();
      W.nodes.clear(); W.active = -1;
      layout(); place(); renderList(); renderVault();
    }

    /* ---- structured list (default view) ---- */
    const DIFF = /^(easy|medium|hard|insane)$/i;
    function renderList() {
      if (!listEl) return;
      if (!S.view.length) { listEl.innerHTML = ""; return; }
      const groups = {};
      S.view.forEach((c) => (groups[c.category] = groups[c.category] || []).push(c));
      listEl.classList.toggle("nodiff", !S.view.some((c) => (c.tags || []).some((t) => DIFF.test(String(t.value).trim()))));
      const head = '<div class="lrow lh" aria-hidden="true"><span></span><span>Job</span><span class="ct">Floor</span><span class="df">Level</span><span style="text-align:right">Points</span><span class="sv" style="text-align:right">Solves</span></div>';
      listEl.innerHTML = head + Object.keys(groups).sort().map((cat) => '<h3 class="lgroup">' + esc(cat) + '</h3>' + groups[cat].sort((a, b) => a.value - b.value).map((c) => {
        const d = (c.tags || []).map((t) => String(t.value).trim().toLowerCase()).find((v) => DIFF.test(v));
        return `<button class="lrow ${c.solved_by_me ? "solved" : ""}" role="listitem" type="button" data-id="${c.id}" aria-label="${esc(c.name)}, ${c.value} points${c.solved_by_me ? ", solved" : ""}"><i class="mk"></i><span class="nm">${esc(c.name)}</span><span class="ct">${esc(c.category)}</span><span class="df">${d ? `<span class="pill ${d}">${esc(d)}</span>` : ""}</span><span class="pt num">${c.value}</span><span class="sv num">${c.solves ?? 0}</span></button>`;
      }).join("")).join("");
    }
    listEl?.addEventListener("click", (e) => { const b = e.target.closest(".lrow[data-id]"); if (!b) return; S.opener = b; open(+b.dataset.id); });

    /* ---- vault door view: every job is a bolt on the door; cracked jobs are retracted ---- */
    const vaultEl = $("#vault");
    const V = { key: "", ids: [], idx: -1, spinning: false };
    function renderVault() {
      if (!vaultEl) return;
      const n = S.view.length;
      const order = S.view.slice().sort((a, b) => a.category.localeCompare(b.category) || a.value - b.value);
      const key = order.map((c) => c.id).join(",");
      const solvedN = S.list.filter((c) => c.solved_by_me).length;
      vaultEl.classList.toggle("opened", !!S.list.length && solvedN === S.list.length);
      if (key !== V.key) {
        V.key = key; V.ids = order.map((c) => c.id);
        const w = Math.max(5, Math.min(22, (2 * Math.PI * 240 * 0.55) / Math.max(1, n)));
        let b = "", sl = "";
        order.forEach((c, i) => {
          const a = (-90 + (i * 360) / n).toFixed(3);
          const h = (c.value >= S.bigCut ? 1.3 : 1) * w, y = (-h / 2).toFixed(2);
          const rot = `translate(300 300) rotate(${a})`;
          sl += `<g transform="${rot}"><rect x="240" y="${(-h / 2 - 2.5).toFixed(2)}" width="52" height="${(h + 5).toFixed(2)}" fill="#050508" stroke="#2a2a35" stroke-width="0.75"/></g>`;
          b += `<g class="bolt${c.solved_by_me ? " solved" : ""}" data-id="${c.id}" tabindex="0" role="button" aria-label="${esc(c.name)}, ${c.value} points${c.solved_by_me ? ", cracked" : ""}" transform="${rot}">
            <rect class="hit" x="196" y="${(-h * 1.3).toFixed(2)}" width="100" height="${(h * 2.6).toFixed(2)}"/>
            <g class="bolt-in"><rect class="body" x="196" y="${y}" width="56" height="${h.toFixed(2)}"/>
            <path class="edge" d="M197 ${(-h / 2 + 1.2).toFixed(2)}H251"/>
            <rect class="ins" x="201" y="${(-h * 0.22).toFixed(2)}" width="20" height="${(h * 0.44).toFixed(2)}"/>
            <rect class="tail" x="246" y="${y}" width="6" height="${h.toFixed(2)}"/></g></g>`;
        });
        $("#v-slots", vaultEl).innerHTML = sl;
        $("#v-bolts", vaultEl).innerHTML = b;
      } else {
        order.forEach((c) => $(`.bolt[data-id="${c.id}"]`, vaultEl)?.classList.toggle("solved", !!c.solved_by_me));
      }
      $("#v-count", vaultEl).textContent = `${pad(solvedN)}/${pad(S.list.length)}`;
      const keep = V.ids.indexOf(S.view[W.active]?.id);
      const first = order.findIndex((c) => !c.solved_by_me);
      vaultFocus(keep >= 0 ? keep : Math.max(0, first), true);
    }
    function vaultFocus(i, quiet) {
      if (!V.ids.length) { focus.innerHTML = ""; return; }
      i = Math.max(0, Math.min(V.ids.length - 1, i));
      const id = V.ids[i], at = S.view.findIndex((c) => c.id === id);
      vaultEl.querySelectorAll(".bolt.on").forEach((e) => e.classList.remove("on"));
      $(`.bolt[data-id="${id}"]`, vaultEl)?.classList.add("on");
      const ang = -90 + (i * 360) / V.ids.length;
      $("#v-handle", vaultEl).style.transform = `rotate(${(ang * 0.5).toFixed(1)}deg)`;
      if (at < 0) return;
      if (V.idx !== i || !quiet) { const changed = V.idx !== i; V.idx = i; W.active = at; paintFocus(); if (!quiet && changed) sfx("safe"); }
    }
    vaultEl?.addEventListener("pointerover", (e) => { const b = e.target.closest(".bolt"); if (b) vaultFocus(V.ids.indexOf(+b.dataset.id)); });
    vaultEl?.addEventListener("focusin", (e) => { const b = e.target.closest(".bolt"); if (b) vaultFocus(V.ids.indexOf(+b.dataset.id)); });
    function vaultOpen(b) {
      if (!b) return;
      vaultEl.classList.add("turning");
      sfx("open");
      setTimeout(() => { vaultEl.classList.remove("turning"); S.opener = b; open(+b.dataset.id); }, 260);
    }
    vaultEl?.addEventListener("click", (e) => vaultOpen(e.target.closest(".bolt")));
    vaultEl?.addEventListener("keydown", (e) => {
      const b = e.target.closest && e.target.closest(".bolt"); if (!b) return;
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); vaultOpen(b); }
      else if (["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp"].includes(e.key)) {
        e.preventDefault();
        const i = V.ids.indexOf(+b.dataset.id) + (e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : -1);
        $(`.bolt[data-id="${V.ids[(i + V.ids.length) % V.ids.length]}"]`, vaultEl)?.focus();
      }
    });
    function vaultSpin() {
      const unsolved = S.view.filter((c) => !c.solved_by_me), pool = unsolved.length ? unsolved : S.view;
      if (!pool.length || V.spinning) return;
      V.spinning = true; stage.classList.add("spinning");
      const target = V.ids.indexOf(pool[(Math.random() * pool.length) | 0].id);
      let k = 0, i = V.idx < 0 ? 0 : V.idx; const steps = 18 + ((Math.random() * 10) | 0);
      const run = () => {
        i = (i + 1) % V.ids.length; k++; vaultFocus(i);
        if (k < steps || i !== target) setTimeout(run, 40 + Math.pow(k / steps, 3) * 160);
        else { V.spinning = false; stage.classList.remove("spinning"); sfx("ok"); }
      };
      run();
    }

    let curView = "vault";
    const setView = (v) => {
      curView = v;
      stage.classList.toggle("view-list", v === "list"); stage.classList.toggle("view-vault", v === "vault"); document.body.classList.toggle("list-mode", v === "list");
      $$(".seg button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.view === v)));
      store?.set("dc.view", v); sfx("click");
      if (v === "wheel") requestAnimationFrame(() => { if (wheel.clientWidth) { layout(); W.nodes.forEach((el) => el.remove()); W.nodes.clear(); place(); } });
      if (v === "vault") { V.idx = -1; renderVault(); }
    };
    $$(".seg button").forEach((b) => b.addEventListener("click", () => setView(b.dataset.view)));
    { const pv = store?.get("dc.view", "vault"); setView(pv === "list" ? "list" : "vault"); }

    /* ---- geometry ---- */
    function layout() {
      W.w = wheel.clientWidth; W.h = wheel.clientHeight;
      W.sp = small() ? 62 : 76;
      W.R = Math.max(220, W.h * (small() ? 0.78 : 0.7));
      W.ax = small() ? 70 : Math.min(W.w * 0.18 + 40, 150) + W.R * 0.18; // x of the active node
      W.cx = W.ax - W.R; W.cy = W.h / 2;
      W.step = W.sp / W.R;
      wheel.style.setProperty("--ax", W.ax + "px");
      rim.setAttribute("viewBox", `0 0 ${W.w} ${W.h}`);
      const ticks = Math.round((Math.PI * 2) / W.step);
      let t = `<circle class="r0" cx="${W.cx}" cy="${W.cy}" r="${W.R}"/><circle class="r1" cx="${W.cx}" cy="${W.cy}" r="${W.R - 34}"/><circle class="r2" cx="${W.cx}" cy="${W.cy}" r="${W.R + 26}"/><g id="ticks">`;
      for (let k = 0; k < ticks; k++) {
        const a = (k / ticks) * 360, major = k % 5 === 0;
        t += `<line x1="${W.cx + W.R - (major ? 30 : 14)}" y1="${W.cy}" x2="${W.cx + W.R - 2}" y2="${W.cy}" transform="rotate(${a} ${W.cx} ${W.cy})" class="${major ? "tk maj" : "tk"}"/>`;
      }
      rim.innerHTML = t + "</g>";
      W.ticks = $("#ticks", rim);
      W.step = (Math.PI * 2) / ticks; // exact, so the rim and the nodes stay aligned
    }

    /* ---- place the nodes on the arc and rotate the rim ---- */
    function mkNode(c, idx) {
      const el = document.createElement("button");
      el.type = "button"; el.className = "wi" + (c.solved_by_me ? " solved" : "") + (c.value >= S.bigCut ? " big" : "");
      el.dataset.idx = idx; el.dataset.id = c.id; el.tabIndex = -1;
      el.setAttribute("aria-label", `${c.name}, ${c.value} points`);
      el.innerHTML = `<i class="dot"></i><span class="wi-t"><span class="wi-c">${esc(c.category)}</span><span class="wi-n">${esc(c.name)}</span></span><span class="wi-v num">${c.value}</span>`;
      return el;
    }
    function place() {
      const m = cnt(); if (!m || !W.ticks) return;
      const maxA = small() ? 0.95 : 0.9; // radians of arc that stay visible
      const reach = Math.min(Math.floor(m / 2), Math.ceil(maxA / W.step));
      const base = Math.round(W.pos), want = new Set();
      for (let k = -reach; k <= reach; k++) {
        const raw = base + k, idx = wrap(raw), key = raw;
        want.add(key);
        let el = W.nodes.get(key);
        if (!el) { el = mkNode(S.view[idx], idx); W.nodes.set(key, el); items.appendChild(el); }
        const d = raw - W.pos, th = d * W.step, ad = Math.abs(d);
        const x = W.cx + W.R * Math.cos(th), y = W.cy + W.R * Math.sin(th);
        el.style.transform = `translate3d(${x.toFixed(1)}px, ${(y - 28).toFixed(1)}px, 0) scale(${(1 - Math.min(ad, 5) * 0.045).toFixed(3)})`;
        el.style.opacity = Math.max(0, 1 - Math.pow(Math.abs(th) / maxA, 1.6)).toFixed(3);
        el.classList.toggle("on", ad < 0.5);
      }
      for (const [key, el] of W.nodes) if (!want.has(key)) { el.remove(); W.nodes.delete(key); }
      W.ticks.setAttribute("transform", `rotate(${(-W.pos * W.step * 180 / Math.PI).toFixed(3)} ${W.cx} ${W.cy})`);
      const a = wrap(Math.round(W.pos));
      if (a !== W.active) { W.active = a; paintFocus(); if (W.last !== -1) sfx("tick"); W.last = a; }
    }

    function paintFocus() {
      const c = S.view[W.active]; if (!c) { focus.innerHTML = ""; return; }
      const tags = (c.tags || []).slice(0, 4).map((t) => /^(easy|medium|hard|insane)$/i.test(String(t.value).trim()) ? `<span class="pill ${String(t.value).trim().toLowerCase()}">${esc(t.value)}</span>` : `<span>${esc(t.value)}</span>`).join("");
      const moduleTag = c.module_name ? `<span class="pill">${esc(c.module_name)}</span>` : "";
      focus.classList.toggle("solved", !!c.solved_by_me);
      focus.classList.toggle("long", c.name.length > 22 && c.name.length <= 40);
      focus.classList.toggle("xlong", c.name.length > 40);
      focus.innerHTML = `
        <div class="eyebrow">${esc(c.category)} // #${pad(c.id)}</div>
        <h2 class="focus-n">${esc(c.name)}</h2>
        <div class="focus-v"><b class="num">${c.value}</b><span>pts</span></div>
        <div class="focus-m"><span><b class="num">${c.solves ?? 0}</b> solved</span>${c.solved_by_me ? '<span class="ok">cracked</span>' : "<span>sealed</span>"}</div>
        ${tags || moduleTag ? `<div class="focus-t">${moduleTag}${tags}</div>` : ""}
        <button class="btn" type="button" data-open="${c.id}">Open job <span class="arrow">&rarr;</span></button>`;
      focus.classList.remove("swap"); void focus.offsetWidth; focus.classList.add("swap");
    }

    /* ---- motion: eased follow, a tween for the spin, inertia after a drag ---- */
    let lastT = 0;
    function tick() {
      cancelAnimationFrame(W.raf);
      const frame = (now) => {
        const dt = Math.min(0.05, (now - (lastT || now)) / 1000); lastT = now;
        let moving = false;
        if (W.tween) {
          const p = Math.min(1, (now - W.tween.t0) / W.tween.dur);
          W.pos = W.tween.from + (W.tween.to - W.tween.from) * (1 - Math.pow(1 - p, 4));
          if (p >= 1) { W.pos = W.target = W.tween.to; W.tween = null; } else moving = true;
        } else if (!W.drag && Math.abs(W.target - W.pos) > 0.002) {
          W.pos += (W.target - W.pos) * (1 - Math.exp(-dt * 10)); moving = true;
        } else if (!W.drag) W.pos = W.target;
        place();
        if (moving || W.drag) W.raf = requestAnimationFrame(frame); else lastT = 0;
      };
      W.raf = requestAnimationFrame(frame);
    }
    const rotateTo = (t) => { if (!cnt()) return; W.tween = null; W.target = t; tick(); };
    const stepBy = (d) => rotateTo(Math.round(W.target) + d);
    function spin() {
      if (curView === "vault") return vaultSpin();
      if (!cnt() || W.tween) return;
      const pool = S.view.map((c, i) => (c.solved_by_me ? -1 : i)).filter((i) => i >= 0);
      const list = pool.length ? pool : S.view.map((_, i) => i);
      const idx = list[(Math.random() * list.length) | 0];
      const from = W.pos, m = cnt();
      const to = Math.round(from) + (((idx - wrap(Math.round(from))) % m) + m) % m + m * (3 + ((Math.random() * 2) | 0));
      W.tween = { from, to, t0: performance.now(), dur: 3200 + Math.random() * 700 }; W.target = to;
      stage.classList.add("spinning"); sfx("open"); tick();
      setTimeout(() => { stage.classList.remove("spinning"); sfx("ok"); }, W.tween.dur);
    }

    /* ---- input ---- */
    let wheelAcc = 0, wheelT = 0;
    wheel.addEventListener("wheel", (e) => {
      if (!cnt()) return;
      e.preventDefault();
      const now = performance.now(); if (now - wheelT > 140) wheelAcc = 0; wheelT = now;
      wheelAcc += e.deltaY;
      if (Math.abs(wheelAcc) > 40) { stepBy(wheelAcc > 0 ? 1 : -1); wheelAcc = 0; }
    }, { passive: false });
    wheel.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || !cnt()) return;
      W.tween = null; W.lastDragMoved = 0;
      W.drag = { y: e.clientY, pos: W.pos, moved: 0, id: e.pointerId, t: performance.now(), py: e.clientY, v: 0 };
    });
    addEventListener("pointermove", (e) => {
      const d = W.drag; if (!d) return;
      const dy = e.clientY - d.y; d.moved = Math.max(d.moved, Math.abs(dy));
      if (d.moved > 6 && !d.cap) { d.cap = true; wheel.classList.add("drag"); tick(); }
      if (!d.cap) return;
      const now = performance.now(); d.v = (e.clientY - d.py) / Math.max(1, now - d.t); d.py = e.clientY; d.t = now;
      W.pos = W.target = d.pos - dy / W.sp;
    }, { signal: window.DCPAGE.ac.signal });
    addEventListener("pointerup", () => {
      const d = W.drag; if (!d) return;
      wheel.classList.remove("drag");
      if (d.cap) { W.target = Math.round(W.pos - d.v * 240 / W.sp); W.drag = null; tick(); setTimeout(() => { d.moved = 0; }, 0); }
      else W.drag = null;
      W.lastDragMoved = d.moved;
    }, { signal: window.DCPAGE.ac.signal });
    items.addEventListener("click", (e) => {
      const b = e.target.closest(".wi"); if (!b || W.lastDragMoved > 6) { W.lastDragMoved = 0; return; }
      const i = +b.dataset.idx;
      if (i === W.active) { S.opener = b; open(S.view[i].id); }
      else { const base = Math.round(W.pos); rotateTo(base + delta(wrap(base), i)); }
    });
    focus.addEventListener("click", (e) => {
      const b = e.target.closest("[data-open]"); if (!b) return;
      S.opener = b; open(+b.dataset.open);
    });
    $spin?.addEventListener("click", spin);
    addEventListener("keydown", (e) => {
      if (S.open || e.target.closest?.("input, textarea, select") || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "ArrowDown" || e.key === "ArrowRight" || e.key === "j") { e.preventDefault(); stepBy(1); }
      else if (e.key === "ArrowUp" || e.key === "ArrowLeft" || e.key === "k") { e.preventDefault(); stepBy(-1); }
      else if (e.key === "Enter" && e.target === wheel && S.view[W.active]) { S.opener = wheel; open(S.view[W.active].id); }
    }, { signal: window.DCPAGE.ac.signal });
    const ro = new ResizeObserver(() => { if (!wheel.clientWidth || !cnt()) return; layout(); W.nodes.forEach((el) => el.remove()); W.nodes.clear(); place(); });
    ro.observe(wheel);
    window.DCPAGE.ac.signal.addEventListener("abort", () => { ro.disconnect(); cancelAnimationFrame(W.raf); });

    /* --- console --- */
    // CTFd renders the description on the server (cmark, raw HTML allowed) and ships it in `view`;
    // using that output is what makes the text identical to the core theme.
    function descHTML(c) {
      try {
        if (c.view) {
          const doc = new DOMParser().parseFromString(c.view, "text/html");
          const el = doc.querySelector(".challenge-desc");
          if (el) {
            el.querySelectorAll(".swarm-instance-panel").forEach((n) => n.remove()); // the console draws its own instance panel
            return el.innerHTML;
          }
        }
      } catch { /* fall through */ }
      return mdLite(c.description);
    }
    function bodyHTML(c) {
      const files = (c.files || []).map((f) => {
        const name = decodeURIComponent(f.split("?")[0].split("/").pop());
        return `<a href="${esc(f)}" download><span>${esc(name)}</span><span class="acid">GET</span></a>`;
      }).join("");
      const hints = (c.hints || []).map((h) => h.content
        ? `<div class="hint" data-hid="${h.id}"><span class="md">${mdLite(h.content)}</span><span class="dim">open</span></div>`
        : `<div class="hint"><span>Favour #${h.id} <span class="cost num">-${h.cost || 0} pts</span></span><button data-hint="${h.id}">Call in</button></div>`).join("");
      const conn = c.connection_info ? `<div class="conn"><span>Target</span><code>${esc(c.connection_info)}</code></div>` : "";
      let extra = "";
      if (c.type === "secure_coding" && !(c.view || "").includes("/secure-coding/")) { // the plugin's own view already carries this button
        extra = `<div><h3 class="block-title">Environment</h3>
          <a class="btn" href="${ROOT}/secure-coding/${c.id}" target="_blank" rel="noopener noreferrer">Open the secure coding IDE <span class="arrow">&rarr;</span></a>
          <p class="dim">No flag. This job solves itself once your code passes every check.</p></div>`;
      } else if (c.type === "swarm") {
        extra = `<div class="swarm" data-cid="${c.id}"><h3 class="block-title">Instance</h3>
          <div><button class="btn" type="button" data-swarm="spawn">Spawn instance</button></div>
          <div class="swarm-run" hidden><a class="swarm-link" target="_blank" rel="noopener noreferrer"></a>
            <span class="swarm-state"></span><span class="swarm-time num"></span><button class="btn ghost" type="button" data-swarm="stop">Stop</button></div>
          <div class="swarm-err red" role="alert"></div></div>`;
      }
      return `
        <div class="eyebrow">${esc(c.category)}</div>
        <h2 class="display">${esc(c.name)}</h2>
        <div class="meta"><span><b class="num">${c.value}</b> pts</span><span><b class="num">${c.solves ?? 0}</b> solved</span>
          ${c.max_attempts ? `<span><b class="num">${c.max_attempts}</b> max tries</span>` : ""}</div>
        <div class="desc md">${descHTML(c)}</div>
        ${extra}
        ${conn ? `<div><h3 class="block-title">Target</h3>${conn}</div>` : ""}
        ${files ? `<div class="files"><h3 class="block-title">Payload</h3>${files}</div>` : ""}
        ${hints ? `<div id="hints"><h3 class="block-title">The Professor's notes</h3>${hints}</div>` : ""}`;
    }

    async function open(id) {
      S.open = id;
      history.replaceState(null, "", "#c" + id);
      cons.classList.add("on"); veil.classList.add("on");
      window.DCFX?.play("open");
      cons.setAttribute("aria-hidden", "false");
      const body = $(".console-body", cons), prompt = $(".prompt", cons);
      $(".cid", cons).textContent = "job // " + pad(id);
      body.innerHTML = '<div class="skel" style="height:44px;width:40%"></div><div class="skel" style="height:90px"></div><div class="skel" style="height:140px"></div>';
      prompt.className = "prompt"; $(".prompt-msg", cons).textContent = "";
      const r = await api("/challenges/" + id);
      if (S.open !== id) return;
      if (!r.success) {
        body.innerHTML = `<div class="state err"><h3>Locked</h3><p>${esc(r.message || "This job is not available to you.")}</p></div>`;
        return;
      }
      const c = r.data;
      body.innerHTML = bodyHTML(c);
      // unlocked hints come back as markdown source; swap in the server-rendered html
      $$(".hint[data-hid]", body).forEach(async (hb) => {
        const h = await api("/hints/" + hb.dataset.hid);
        if (h.success && h.data.html && S.open === id) $(".md", hb).innerHTML = h.data.html;
      });
      const solved = S.list.find((x) => x.id === id)?.solved_by_me;
      const noFlag = c.type === "secure_coding";
      prompt.hidden = noFlag || D.archive === "true";
      if (D.archive === "true") {
        const note = document.createElement("div");
        note.className = "state";
        note.innerHTML = "<h3>Archived job</h3><p>This event is over. Challenge files are available for reference; submissions are disabled.</p>";
        body.appendChild(note);
      }
      swarmInit();
      const input = $("input", cons), btn = $(".btn", cons);
      input.disabled = btn.disabled = !!solved;
      input.value = "";
      if (solved) { prompt.classList.add("good"); $(".prompt-msg", cons).textContent = "// vault already open. nice."; }
      else setTimeout(() => input.focus(), 350);
    }

    /* --- docker swarm instance panel (plugin: ctfd_docker_swarm) --- */
    let swarmTimer = null;
    // The plugin answers {success, instance}; failures are {success:false, error} (503 capacity, 429 rate
    // limit) or a CTFd-style {message}. Signed-out requests are redirected to an HTML login page.
    const swarmReq = async (path, method) => {
      try {
        const r = await fetch(ROOT + path, { method, credentials: "same-origin", redirect: "manual",
          headers: { Accept: "application/json", "Content-Type": "application/json", "CSRF-Token": D.nonce } });
        if (r.type === "opaqueredirect" || r.status === 401 || r.status === 403) return { success: false, error: "Sign in to use instances." };
        const d = await r.json().catch(() => null);
        if (!d) return { success: false, error: `Unexpected reply from the instance service (${r.status}).` };
        if (r.status === 429 && !d.error && !d.message) d.error = "Too many requests. Wait a few seconds.";
        return d;
      } catch { return { success: false, error: "Could not reach the instance service." }; }
    };
    function swarmRender(panel, info) {
      clearInterval(swarmTimer);
      const spawn = $('[data-swarm="spawn"]', panel).parentElement, run = $(".swarm-run", panel);
      $(".swarm-err", panel).textContent = "";
      if (!info) { spawn.hidden = false; run.hidden = true; return; }
      spawn.hidden = true; run.hidden = false;
      const a = $(".swarm-link", panel);
      // Use the scheme/port from the plugin status. Hardcoding http:// and
      // omitting the port sent players to the host's nginx/CTFd instead of
      // Traefik's challenge port (e.g. https://<subdomain>:8443/).
      const scheme = info.scheme || "https";
      const port = info.port || "8443";
      a.href = scheme + "://" + info.subdomain + ":" + port + "/";
      a.textContent = info.subdomain + ":" + port;
      $(".swarm-state", panel).textContent = info.status && info.status !== "running" ? info.status : "";
      const t = $(".swarm-time", panel);
      const tick = () => {
        const s = Math.round(info.expires_at - Date.now() / 1000);
        t.textContent = s <= 0 ? "expired" : `${Math.floor(s / 60)}:${pad(s % 60)}`;
        if (s <= 0) { clearInterval(swarmTimer); setTimeout(() => { if (panel.isConnected) swarmInit(); }, 1500); } // the reaper removed it
      };
      tick(); swarmTimer = setInterval(tick, 1000); window.DCPAGE.ac.signal.addEventListener("abort", () => clearInterval(swarmTimer), { once: true });
    }
    async function swarmInit() {
      const panel = $(".swarm", cons); if (!panel) return;
      const d = await swarmReq("/swarm/status/" + panel.dataset.cid, "GET");
      swarmRender(panel, d.instance);
    }
    async function swarmAct(btn) {
      const panel = btn.closest(".swarm"), act = btn.dataset.swarm, label = btn.textContent;
      btn.disabled = true; btn.textContent = act === "spawn" ? "Spawning..." : "Stopping...";
      const cid = panel.dataset.cid;
      const d = await swarmReq(`/swarm/${act}/${cid}`, "POST");
      btn.disabled = false; btn.textContent = label;
      if (!panel.isConnected || panel.dataset.cid !== cid) return; // the console moved on meanwhile
      if (d.success) swarmRender(panel, act === "spawn" ? d.instance : null);
      else $(".swarm-err", panel).textContent = d.error || d.message || `Failed to ${act} instance.`;
    }

    function close() {
      clearInterval(swarmTimer);
      S.open = null;
      cons.classList.remove("on"); veil.classList.remove("on");
      cons.setAttribute("aria-hidden", "true");
      history.replaceState(null, "", location.pathname + location.search);
      S.opener?.focus();
    }

    async function submit(e) {
      e.preventDefault();
      const input = $("input", cons), btn = $(".btn", cons), prompt = $(".prompt", cons), msg = $(".prompt-msg", cons);
      const flag = input.value.trim();
      if (!flag || !S.open) return;
      btn.disabled = true; msg.textContent = "// validating...";
      prompt.classList.remove("bad", "good");
      const r = await api("/challenges/attempt", { method: "POST", body: JSON.stringify({ challenge_id: S.open, submission: flag }) });
      btn.disabled = false;
      const st = r.data?.status, text = r.data?.message || r.message || "";
      void prompt.offsetWidth; // restart shake animation
      if (st === "correct" || st === "already_solved") {
        prompt.classList.add("good");
        msg.textContent = "// " + (text || "vault open. bella ciao.");
        input.disabled = btn.disabled = true;
        const c = S.list.find((x) => x.id === S.open);
        if (c && st === "correct") {
          c.solved_by_me = true; c.solves = (c.solves ?? 0) + 1; render(c.id);
          window.DCFX?.play("ok");
          window.DCFX?.warp(cons, 420, 28);
        }
      } else {
        prompt.classList.add("bad");
        window.DCFX?.play("bad");
        msg.textContent = "// " + (text || (r.status === 429 ? "slow down. the police are listening." : "wrong code. the alarm is ticking."));
        input.select();
      }
    }

    async function unlockHint(id, el) {
      el.disabled = true;
      const u = await api("/unlocks", { method: "POST", body: JSON.stringify({ target: id, type: "hints" }) });
      if (!u.success && !(u.errors && JSON.stringify(u.errors).includes("already"))) {
        el.textContent = "Denied"; return;
      }
      const h = await api("/hints/" + id);
      if (h.success) el.closest(".hint").innerHTML = `<span class="md">${h.data.html || mdLite(h.data.content)}</span><span class="dim">open</span>`;
    }

    let qt;
    $q?.addEventListener("input", () => { clearTimeout(qt); qt = setTimeout(() => { S.q = $q.value; if (S.list.length) render(); }, 120); });
    $hide?.addEventListener("click", () => { S.hide = !S.hide; $hide.setAttribute("aria-pressed", String(S.hide)); if (S.list.length) render(); });
    rail.addEventListener("click", (e) => {
      const b = e.target.closest(".district"); if (!b) return;
      S.cat = b.dataset.cat; render(); sfx("click");
    });
    moduleRail?.addEventListener("click", (e) => {
      const b = e.target.closest("[data-module]"); if (!b) return;
      const value = b.dataset.module;
      S.module = value === "" ? null : value === "unassigned" ? value : Number(value);
      render(); sfx("click");
    });
    sstate.addEventListener("click", (e) => { if (e.target.closest("#retry")) load(); });
    cons.addEventListener("click", (e) => {
      if (e.target.closest(".x")) close();
      const h = e.target.closest("[data-hint]"); if (h) unlockHint(+h.dataset.hint, h);
      const sw = e.target.closest("[data-swarm]"); if (sw) swarmAct(sw);
    });
    $("form", cons).addEventListener("submit", submit);
    veil.addEventListener("click", close);
    addEventListener("keydown", (e) => { if (e.key === "Escape" && S.open) close(); }, { signal: window.DCPAGE.ac.signal });

    load();
  }
  if (D.page === "challenges") challengesPage();
})();
