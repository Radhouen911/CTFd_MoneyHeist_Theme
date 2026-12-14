/* DEAD CHANNEL — scoreboard that scales from 5 teams to thousands.
   Tiers: 1-3 podium, 4-10 detailed, 11+ compact one-liners. Search flattens to compact rows.
   Rows are chunked (infinite scroll + button), "jump to me" and a pinned "you" bar. */
(() => {
  "use strict";
  if (!window.DC || window.DC.D.page !== "scoreboard") return;
  const { $, $$, api, esc, pad, reduce } = window.DC;

  const $q = $("#sb-q"), $count = $("#sb-count"), $more = $("#sb-more"), $me = $("#sb-me"), $you = $("#you-bar");
  const $ladder = $("#ladder"), $crows = $("#crows"), $sent = $("#sentinel");
  const init = window.init || {};
  const CHUNK = 150, TOP = 10;
  const S = { mode: init.userMode === "teams" ? "teams" : "users", all: [], rows: [], view: [], shown: CHUNK, q: "", max: 1, lastPos: null, myIdx: -1, brackets: [], bracket: null };
  const $br = $("#sb-brackets");
  const $mode = $("#sb-mode");
  const store = window.DCFX?.store;
  let timer, io;

  const fmt = (n) => Number(n).toLocaleString();
  /* one point = EUR 10,000 printed at the Mint */
  const EUR = 10000;
  const money = (n) => "\u20ac " + (Number(n) * EUR).toLocaleString("en-US");
  const cash = (r) => `<span class="cash num">${money(r.score)}</span>`;
  const noun = () => S.mode === "teams" ? "teams" : "members";
  const brk = (r) => (r.bracket_name ? `<span class="br">${esc(r.bracket_name)}</span>` : "");
  const groupIds = (r) => S.mode === "teams"
    ? (r.bracket_id == null ? [] : [String(r.bracket_id)])
    : (r.audience_ids || []).map(String);
  const inGroup = (r, id) => id === null || (id === "unassigned" ? !groupIds(r).length : groupIds(r).includes(String(id)));
  const isMe = (r) => {
    const myId = S.mode === "teams" ? init.teamId : init.userId;
    return !!myId && String(r.account_id) === String(myId);
  };
  const roster = (r) => {
    if (S.mode === "teams") {
      const members = r.members || [];
      return `<div class="crew-roster">${members.length
        ? members.map((member) => `<a href="${esc(member.account_url)}">${esc(member.name)}</a>`).join("")
        : "No public members listed"}</div>`;
    }
    return r.team_name
      ? `<div class="crew-roster"><a href="/teams/${esc(r.team_id)}/">${esc(r.team_name)}</a></div>`
      : '<div class="crew-roster">No crew assignment</div>';
  };
  const w = (r) => (r.score / S.max).toFixed(3);
  const hl = (name) => {
    if (!S.q) return esc(name);
    const i = name.toLowerCase().indexOf(S.q.toLowerCase());
    if (i < 0) return esc(name);
    return esc(name.slice(0, i)) + "<mark>" + esc(name.slice(i, i + S.q.length)) + "</mark>" + esc(name.slice(i + S.q.length));
  };

  const podium = (r, i) => `<div class="rung top r${i + 1} ${isMe(r) ? "me" : ""}" data-id="${esc(r.account_id)}" style="--i:${i}">
      <div class="rank num">${pad(r.pos)}</div>
      <div class="who"><a href="${esc(r.account_url || "#")}">${hl(r.name)}</a>${brk(r)}${roster(r)}<div class="trace"><i data-w="${w(r)}"></i></div></div>
      <div class="pts num">${fmt(r.score)}${cash(r)}</div></div>`;
  const mid = (r, i) => `<div class="rung mid ${isMe(r) ? "me" : ""}" data-id="${esc(r.account_id)}" style="--i:${i}">
      <div class="rank num">${pad(r.pos)}</div>
      <div class="who"><a href="${esc(r.account_url || "#")}">${hl(r.name)}</a>${brk(r)}${roster(r)}<div class="trace"><i data-w="${w(r)}"></i></div></div>
      <div class="pts num">${fmt(r.score)}${cash(r)}</div></div>`;
  const crow = (r) => `<div class="crow ${isMe(r) ? "me" : ""}" data-id="${esc(r.account_id)}">
      <span class="rk num">${r.pos}</span>
      <span class="nm"><span><a href="${esc(r.account_url || "#")}">${hl(r.name)}</a>${brk(r)}</span>${roster(r)}</span>
      <span class="mt"><i style="transform:scaleX(${w(r)})"></i></span>
      <span class="pt num">${fmt(r.score)}<small class="cash-s">${money(r.score)}</small></span></div>`;

  function empty(title, msg, kind = "") {
    $ladder.innerHTML = `<div class="state ${kind}"><h3>${esc(title)}</h3><p>${esc(msg)}</p></div>`;
    $crows.innerHTML = ""; $more.hidden = true; $count.textContent = ""; $you.hidden = true;
  }

  function render() {
    const q = S.q.trim().toLowerCase();
    S.view = q ? S.rows.filter((r) =>
      r.name.toLowerCase().includes(q) ||
      (r.team_name || "").toLowerCase().includes(q) ||
      (r.members || []).some((member) => member.name.toLowerCase().includes(q))) : S.rows;
    if (q && !S.view.length) return empty("No match", `Nobody in The Crew matches "${S.q}".`);
    const tiered = !q;
    const head = tiered ? S.view.slice(0, TOP) : [];
    $ladder.innerHTML = head.map((r, i) => (i < 3 ? podium(r, i) : mid(r, i))).join("");
    requestAnimationFrame(() => $$(".trace i", $ladder).forEach((e) => (e.style.transform = `scaleX(${e.dataset.w})`)));
    const rest = tiered ? S.view.slice(TOP) : S.view;
    const slice = rest.slice(0, S.shown);
    $crows.innerHTML = slice.map(crow).join("");
    $more.hidden = slice.length >= rest.length;
    $more.textContent = `Load more (${fmt(rest.length - slice.length)} left)`;
    $count.textContent = q ? `${fmt(S.view.length)} of ${fmt(S.rows.length)} ${noun()}` : `${fmt(S.rows.length)} ${noun()}`;
  }

  function updateMe() {
    const myId = S.mode === "teams" ? init.teamId : init.userId;
    S.myIdx = myId ? S.rows.findIndex(isMe) : -1;
    $me.hidden = S.myIdx < 0;
    if (S.myIdx < 0 || S.rows.length <= TOP) { $you.hidden = true; return; }
    const r = S.rows[S.myIdx];
    $("#you-n").textContent = r.name;
    $("#you-p").textContent = "#" + r.pos;
    const up = S.rows[S.myIdx - 1], dn = S.rows[S.myIdx + 1];
    $("#you-d").textContent = up ? `${fmt(up.score - r.score)} pts behind #${up.pos}` : dn ? `leading by ${fmt(r.score - dn.score)} pts` : "";
    $you.hidden = false;
    if (S.lastPos !== null && S.lastPos !== r.pos) {
      window.DCFX?.play("notify");
    }
    S.lastPos = r.pos;
  }

  function locate() {
    if (S.myIdx < 0) return;
    if (S.q) { S.q = ""; $q.value = ""; }
    const need = S.myIdx - TOP + 40;
    if (need > S.shown) S.shown = need;
    render();
    const el = $(`[data-id="${CSS.escape(String(S.rows[S.myIdx].account_id))}"]`);
    if (!el) return;
    el.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "center" });
    el.classList.remove("flash-row"); void el.offsetWidth; el.classList.add("flash-row");
  }

  async function load(first) {
    if (first) $ladder.innerHTML = Array.from({ length: 6 }, () => '<div class="skel" style="height:72px;margin-top:10px"></div>').join("");
    const r = await api("/scoreboard?type=" + S.mode);
    if (!r.success) return empty("Feed offline", r.status === 403 ? "The scoreboard is hidden right now." : "Could not reach the scoreboard.", "err");
    S.all = (r.data || []).filter((x) => x && x.name != null);
    apply();
  }

  /* brackets: CTFd's own competition brackets (users or teams, matching the CTF mode).
     Picking one filters the standings, re-ranks inside the bracket and redraws the chart. */
  async function loadBrackets() {
    const r = await api("/brackets?type=" + S.mode);
    S.brackets = r.success ? (r.data || []).filter((b) => b && b.type === S.mode) : [];
    const saved = String(store?.get("dc.sb.bracket." + S.mode, "") || "");
    S.bracket = saved === "unassigned" || S.brackets.some((b) => String(b.id) === saved)
      ? (saved === "unassigned" ? saved : Number(saved))
      : null;
  }

  function tabs() {
    if (!S.brackets.length) { $br.hidden = true; return; }
    const total = S.all.length;
    const unassigned = S.all.filter((row) => !groupIds(row).length).length;
    const tab = (id, name, n) => `<button class="district" type="button" aria-pressed="${S.bracket === id}" data-br="${id ?? ""}">
      <span>${esc(name)}</span><span class="num">${pad(n)}</span>
      <span class="bar"><i style="--p:${total ? n / total : 0}"></i></span></button>`;
    $br.setAttribute("aria-label", S.mode === "teams" ? "Filter teams by bracket" : "Filter members by audience");
    $br.innerHTML = tab(null, "All " + noun(), total) +
      S.brackets.map((b) => tab(b.id, b.name, S.all.filter((row) => inGroup(row, b.id)).length)).join("") +
      (unassigned ? tab("unassigned", "Unassigned", unassigned) : "");
    $br.hidden = false;
  }

  function apply() {
    tabs();
    const mint = document.getElementById("mint-total");
    const inB = S.all.filter((row) => inGroup(row, S.bracket));
    S.rows = S.bracket === null ? inB : inB.map((row, i) => ({ ...row, pos: i + 1 }));
    if (mint) mint.textContent = money(S.rows.reduce((a, x) => a + Math.max(0, x.score), 0));
    if (!S.all.length) return empty("No signal yet", "Nobody has scored. The first vault is still shut.");
    if (!S.rows.length) {
      const b = S.brackets.find((x) => x.id === S.bracket);
      return empty("No signal yet", `Nobody in ${b ? b.name : "this cohort"} has scored yet.`);
    }
    S.max = Math.max(1, ...S.rows.map((x) => x.score));
    updateMe(); render();
  }

  $br.addEventListener("click", (e) => {
    const b = e.target.closest("[data-br]"); if (!b) return;
    const id = b.dataset.br === "" ? null : b.dataset.br === "unassigned" ? "unassigned" : Number(b.dataset.br);
    if (id === S.bracket) return;
    S.bracket = id; S.shown = CHUNK; S.lastPos = null;
    store?.set("dc.sb.bracket." + S.mode, id ?? "");
    window.DCFX?.play("click");
    apply(); chart();
  });

  /* top-10 score-over-time lines */
  const COLORS = ["#a855f7", "#48ddf5", "#647bff", "#f28ddc", "#f5e9a8", "#7ee0c3", "#ff9d6c", "#b6c2ff", "#c9a2ff", "#8fd8e8"];
  async function chart() {
    const want = S.bracket;
    const wantMode = S.mode;
    const params = new URLSearchParams({ type: S.mode });
    if (want !== null) params.set("bracket_id", String(want));
    const r = await api("/scoreboard/top/10?" + params.toString());
    if (want !== S.bracket || wantMode !== S.mode) return;
    const box0 = $("#sb-chart");
    if (!r.success || !r.data) { box0.hidden = true; return; }
    const series = Object.values(r.data).map((a) => ({
      name: a.name,
      pts: (a.solves || []).map((s) => ({ t: new Date(s.date).getTime(), v: s.value || 0 })).filter((p) => !isNaN(p.t)).sort((x, y) => x.t - y.t),
    })).filter((s) => s.pts.length);
    if (!series.length) { box0.hidden = true; return; }
    const all = series.flatMap((s) => s.pts.map((p) => p.t));
    const t0 = Math.min(...all), t1 = Math.max(Math.max(...all), t0 + 1);
    const W = 900, H = 200, P = 28;
    const max = Math.max(1, ...series.map((s) => s.pts.reduce((a, p) => a + p.v, 0)));
    const X = (t) => P + ((t - t0) / (t1 - t0)) * (W - P * 2), Y = (v) => H - P - (v / max) * (H - P * 2);
    const paths = series.map((s, i) => {
      let run = 0, d = `M${X(t0).toFixed(1)} ${Y(0).toFixed(1)}`;
      s.pts.forEach((p) => { d += ` L${X(p.t).toFixed(1)} ${Y(run).toFixed(1)}`; run += p.v; d += ` L${X(p.t).toFixed(1)} ${Y(run).toFixed(1)}`; });
      d += ` L${X(t1).toFixed(1)} ${Y(run).toFixed(1)}`;
      const c = COLORS[i % COLORS.length];
      return `<path class="ln" data-i="${i}" d="${d}" stroke="${c}" style="animation-delay:${i * 80}ms${reduce ? ";animation:none;stroke-dashoffset:0" : ""}"/>`;
    }).join("");
    const grid = [0, 0.5, 1].map((f) => `<line class="gl" x1="${P}" x2="${W - P}" y1="${Y(max * f)}" y2="${Y(max * f)}"/><text x="${P}" y="${Y(max * f) - 6}">${fmt(Math.round(max * f))} pts</text>`).join("");
    $("#sb-svg").innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Score over time for the top ${series.length}">${grid}${paths}</svg>`;
    $("#sb-legend").innerHTML = series.map((s, i) => `<button type="button" data-i="${i}"><i style="background:${COLORS[i % COLORS.length]}"></i><span>${esc(s.name)}</span></button>`).join("");
    const box = $("#sb-chart"), leg = $("#sb-legend");
    box.hidden = false;
    box.open = S.rows.length <= 30; // big fields: keep the list above the fold, chart one click away
    const hot = (i) => { box.classList.toggle("focus", i !== null); $$(".ln", box).forEach((l) => l.classList.toggle("hot", i !== null && +l.dataset.i === i)); };
    leg.onmouseover = (e) => { const b = e.target.closest("button"); if (b) hot(+b.dataset.i); };
    leg.onmouseleave = () => hot(null);
    leg.onfocusin = (e) => { const b = e.target.closest("button"); if (b) hot(+b.dataset.i); };
    leg.onfocusout = () => hot(null);
  }

  let qt;
  $q.addEventListener("input", () => { clearTimeout(qt); qt = setTimeout(() => { S.q = $q.value; S.shown = CHUNK; render(); }, 120); });
  $more.addEventListener("click", () => { S.shown += CHUNK * 2; render(); });
  $me.addEventListener("click", locate);
  $("#you-go").addEventListener("click", locate);
  $mode?.addEventListener("click", async (event) => {
    const button = event.target.closest("[data-score-mode]");
    if (!button || button.dataset.scoreMode === S.mode) return;
    S.mode = button.dataset.scoreMode;
    $mode.querySelectorAll("[data-score-mode]").forEach((item) => {
      item.setAttribute("aria-pressed", String(item === button));
    });
    S.q = ""; $q.value = ""; S.shown = CHUNK; S.lastPos = null;
    await loadBrackets();
    await load(true);
    chart();
  });
  if ("IntersectionObserver" in window) {
    io = new IntersectionObserver((en) => { if (en[0].isIntersecting && !$more.hidden) { S.shown += CHUNK; render(); } }, { rootMargin: "400px" });
    io.observe($sent);
  }
  loadBrackets().then(() => load(true)).then(chart);
  timer = setInterval(() => load(false), 30000);
  window.DCPAGE.ac.signal.addEventListener("abort", () => { clearInterval(timer); io && io.disconnect(); });
})();
