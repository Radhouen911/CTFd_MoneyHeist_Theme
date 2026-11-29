/* CTUC CTF - home page overview: leaderboard, challenges and announcements, straight from the CTFd API. */
(() => {
  "use strict";
  if (!window.DC || window.DC.D.page !== "home") return;
  const { $, $$, api, esc, pad } = window.DC;

  $$("[data-ts]").forEach((el) => {
    const t = +el.dataset.ts; if (!t) return;
    el.textContent = new Date(t * 1000).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
  });

  const lb = $("#home-lb"), ch = $("#home-ch"), nt = $("#home-nt");
  const none = (msg) => `<li class="empty">${esc(msg)}</li>`;

  (async () => {
    const r = await api("/scoreboard");
    if (!lb) return;
    if (!r.success || !Array.isArray(r.data) || !r.data.length) { lb.innerHTML = none(r.status === 403 ? "Scores are hidden." : "No scores yet."); return; }
    lb.innerHTML = r.data.slice(0, 5).map((t) => `<li><span class="pos num">${pad(t.pos)}</span><a href="${esc(t.account_url)}">${esc(t.name)}</a><span class="num">${t.score}</span></li>`).join("");
  })();

  (async () => {
    const r = await api("/challenges");
    if (!ch) return;
    if (!r.success || !Array.isArray(r.data)) {
      ch.innerHTML = none(r.status === 401 || r.status === 403 ? (window.DC.D.authed === "true" ? "Jobs open when the clock reaches zero." : "Join the gang to see the jobs.") : "Jobs are not available right now.");
      return;
    }
    if (!r.data.length) { ch.innerHTML = none("No jobs yet."); return; }
    const cats = {}; r.data.forEach((c) => (cats[c.category] = (cats[c.category] || 0) + 1));
    const latest = [...r.data].sort((a, b) => b.id - a.id).slice(0, 4);
    ch.innerHTML = `<li><span class="num">${pad(r.data.length)}</span><span>jobs</span><small>${Object.keys(cats).length} floors</small></li>` +
      latest.map((c) => `<li><span class="pos">&gt;</span><a href="${window.DC.ROOT}/challenges#c${c.id}">${esc(c.name)}</a><span class="num">${c.value}</span></li>`).join("") +
      `<li><span></span><small>${Object.entries(cats).map(([k, v]) => `${esc(k)} ${v}`).join(" / ")}</small><span></span></li>`;
  })();

  (async () => {
    const r = await api("/notifications");
    if (!nt) return;
    const list = r.success && Array.isArray(r.data) ? [...r.data].sort((a, b) => b.id - a.id).slice(0, 3) : [];
    if (!list.length) { nt.innerHTML = '<div class="note"><span>Radio silence. The Professor has not said a word yet.</span></div>'; return; }
    nt.innerHTML = list.map((n) => `<div class="note"><small><span class="tx-id">TX #${pad(n.id)}</span> &middot; ${esc(new Date(n.date).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }))}</small><b>${esc(n.title)}</b><span>${esc((n.content || "").slice(0, 120))}</span></div>`).join("");
  })();
})();

/* leaving the landing page: flash the screen, swap the hero art, then follow the link */
(() => {
  if (!window.DC || window.DC.D.page !== "home") return;
  const art = document.getElementById("hero-art"); if (!art) return;
  let fl = document.getElementById("dc-flash");
  if (!fl) { fl = document.createElement("div"); fl.id = "dc-flash"; fl.className = "dcflash"; fl.setAttribute("aria-hidden", "true"); document.body.appendChild(fl); }
  const ac = window.DCPAGE && window.DCPAGE.ac ? window.DCPAGE.ac.signal : undefined;
  let busy = false;
  document.addEventListener("click", (e) => {
    if (busy || window.__dcFlashed) return;
    const a = e.target.closest && e.target.closest("a[href]");
    if (!a || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    if (a.target === "_blank" || a.hasAttribute("download")) return;
    const u = new URL(a.href, location.href);
    if (u.origin !== location.origin || (u.pathname === location.pathname && u.search === location.search)) return;
    e.preventDefault(); e.stopImmediatePropagation();
    busy = true; window.__dcFlashed = true;
    art.classList.add("flipped");
    fl.classList.remove("go"); void fl.offsetWidth; fl.classList.add("go");
    setTimeout(() => { busy = true; a.click(); }, 380);
  }, { capture: true, signal: ac });
})();

/* landing: environmental video behind the left hero column.
   Loaded only on wide screens without reduced motion; the poster stays as the static fallback. */
(() => {
  if (!window.DC || window.DC.D.page !== "home") return;
  const v = document.getElementById("hero-vid"); if (!v) return;
  const wide = matchMedia("(min-width: 901px)").matches;
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const lowData = navigator.connection && navigator.connection.saveData;
  if (!wide || calm || lowData) return;
  const ac = window.DCPAGE && window.DCPAGE.ac ? window.DCPAGE.ac.signal : undefined;
  v.src = v.dataset.src; v.preload = "auto";
  const go = () => v.play().catch(() => {});
  v.addEventListener("canplay", () => { v.classList.add("live"); go(); }, { once: true });
  // keep the picture on the soundtrack's clock while the music plays
  const sync = setInterval(() => {
    const m = window.DCMUSIC; if (!m || !m.playing() || v.readyState < 2) return;
    if (Math.abs(v.currentTime - m.audio.currentTime) > 0.35) v.currentTime = m.audio.currentTime;
  }, 1500);
  ac && ac.addEventListener("abort", () => clearInterval(sync));
  // soften the loop point: dip just before the end, come back once it restarts
  v.addEventListener("timeupdate", () => {
    const d = v.duration || 0;
    if (d && d - v.currentTime < 0.7) v.classList.add("seam");
    else if (v.currentTime < 0.7 && v.classList.contains("seam")) setTimeout(() => v.classList.remove("seam"), 120);
  }, { signal: ac });
  // pause when the tab is hidden or the hero is scrolled away
  document.addEventListener("visibilitychange", () => (document.hidden ? v.pause() : go()), { signal: ac });
  const io = new IntersectionObserver(([e]) => (e.isIntersecting ? go() : v.pause()));
  io.observe(v); ac && ac.addEventListener("abort", () => { io.disconnect(); v.pause(); v.removeAttribute("src"); v.load(); });
})();
