/* DEAD CHANNEL — secondary pages: settings, team ops, score traces, alerts. Needs dc.js (window.DC). */
(() => {
  "use strict";
  const { $, $$, D, api, esc, pad, reduce } = window.DC;
  const page = D.page;

  /* --- localised timestamps ------------------------------------------- */
  $$("[data-time]").forEach((el) => {
    const d = new Date(el.dataset.time);
    el.textContent = isNaN(d) ? "never" : d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
  });

  /* --- form helpers ---------------------------------------------------- */
  const readForm = (form) => {
    const out = {};
    $$("input[name], select[name], textarea[name]", form).forEach((el) => {
      if (["submit", "hidden"].includes(el.type) || el.name === "nonce") return;
      out[el.name] = el.type === "checkbox" ? el.checked : el.value;
    });
    return out;
  };
  // Only send what changed; convert fields[ID] into CTFd's {field_id, value} list.
  const diff = (now, initial) => {
    const data = { fields: [] };
    for (const k in now) {
      if (now[k] === initial[k]) continue;
      const m = k.match(/^fields\[(\d+)\]$/);
      if (m) data.fields.push({ field_id: +m[1], value: now[k] });
      else data[k] = now[k];
    }
    if (!data.fields.length) delete data.fields;
    return data;
  };
  const flat = (errs) => Object.values(errs || {}).flat().map(String);
  const say = (el, text, ok) => { if (!el) return; el.textContent = text; el.className = "formmsg " + (ok ? "ok" : "bad"); };
  const copy = async (input, btn) => {
    try { await navigator.clipboard.writeText(input.value); } catch { input.select(); document.execCommand("copy"); }
    const t = btn.textContent; btn.textContent = "Copied"; setTimeout(() => (btn.textContent = t), 1400);
  };

  /* ======================================================================
     ALERTS: unread badge + live toast (CTFd server-sent events)
     ====================================================================== */
  (function alerts() {
    if (D.authed !== "true") return;
    const KEY = "dc.alerts.seen";
    const get = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
    const set = (v) => { try { localStorage.setItem(KEY, String(v)); } catch { /* storage blocked */ } };
    const dot = $("#unread-dot");

    if (page === "notifications") {
      const max = +($(".feed")?.dataset.maxId || 0);
      if (max) set(max);
    }
    /* toasts stack (like the core theme): each one appears at once and closes on its own timer or on click */
    const toast = (n) => {
      const box = document.getElementById("toasts"); if (!box) return;
      const t = document.createElement("div");
      t.className = "toast tx"; t.setAttribute("role", "status");
      t.innerHTML = `<small class="tx-id">INCOMING TRANSMISSION #${String(n.id ?? "").padStart(2, "0")}</small><b>${esc(n.title || "Message from the Professor")}</b><span>${esc((n.content || "").slice(0, 160))}</span>`;
      box.appendChild(t);
      window.DCFX?.play("notify");
      const done = () => t.remove();
      t.addEventListener("click", done);
      setTimeout(done, n.type === "alert" ? 12000 : 8000);
    };
    window.__dcNotify = (n) => {
      toast(n);
      const d = document.getElementById("unread-dot"); if (d && D.page !== "notifications") d.hidden = false;
      if (n.id) set(Math.max(+get() || 0, n.id));
    };

    // unread dot on load: anything newer than what this browser has already seen (no toasts for old ones)
    if (page !== "notifications") (async () => {
      const seen = get();
      const r = await api("/notifications" + (seen ? "?since_id=" + seen : ""));
      if (!r.success || !Array.isArray(r.data)) return;
      if (seen === null) { set(Math.max(0, ...r.data.map((n) => n.id))); return; }
      if (r.data.length && dot) dot.hidden = false;
    })();

    // live: CTFd's server-sent events stream. One connection for the whole session (it survives soft navigation).
    if (!window.__dcSSE && "EventSource" in window) {
      const es = new EventSource((D.root || "") + "/events");
      es.addEventListener("notification", (e) => {
        try { const n = JSON.parse(e.data); window.__dcNotify && window.__dcNotify(n); } catch { /* malformed event */ }
      });
      window.__dcSSE = es;
    }
  })();

  /* ======================================================================
     SETTINGS
     ====================================================================== */
  if (page === "settings") {
    $$(".tab").forEach((t) => t.addEventListener("click", () => {
      $$(".tab").forEach((x) => x.setAttribute("aria-selected", String(x === t)));
      $$(".panel-pane").forEach((p) => (p.hidden = p.id !== "pane-" + t.dataset.tab));
    }));

    const form = $("#settings-form"), msg = $("#settings-msg");
    let initial = readForm(form);
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const data = diff(readForm(form), initial);
      if (!Object.keys(data).length) return say(msg, "// nothing changed", true);
      say(msg, "// saving...", true);
      const r = await api("/users/me", { method: "PATCH", body: JSON.stringify(data) });
      if (r.success) {
        say(msg, "// profile updated", true);
        ["password", "confirm"].forEach((n) => { const el = form.elements[n]; if (el) el.value = ""; });
        initial = readForm(form);
      } else say(msg, "// " + (flat(r.errors).join(" | ") || "update failed"), false);
    });

    const tform = $("#token-form"), reveal = $("#token-reveal"), table = $("#token-table"), empty = $("#token-empty");
    tform.addEventListener("submit", async (e) => {
      e.preventDefault();
      const body = {};
      if (tform.elements.expiration?.value) body.expiration = tform.elements.expiration.value;
      body.description = tform.elements.description?.value || "";
      const r = await api("/tokens", { method: "POST", body: JSON.stringify(body) });
      if (!r.success) { reveal.hidden = false; $("#token-value").value = ""; return say(null, "", false); }
      $("#token-value").value = r.data.value;
      reveal.hidden = false;
      const tr = document.createElement("tr");
      tr.dataset.token = r.data.id;
      tr.innerHTML = `<td class="num">now</td><td class="num">${esc(r.data.expiration ? new Date(r.data.expiration).toLocaleDateString() : "never")}</td>
        <td>${esc(body.description)}</td><td class="r"><button class="link-danger" data-revoke="${+r.data.id}">Revoke</button></td>`;
      $("tbody", table).prepend(tr);
      table.hidden = false; empty.hidden = true;
      tform.reset();
    });
    $("#token-copy").addEventListener("click", (e) => copy($("#token-value"), e.currentTarget));
    document.addEventListener("click", async (e) => {
      const b = e.target.closest("[data-revoke]"); if (!b) return;
      if (b.dataset.armed !== "1") { b.dataset.armed = "1"; b.textContent = "Sure?"; setTimeout(() => { b.dataset.armed = ""; b.textContent = "Revoke"; }, 3000); return; }
      const r = await api("/tokens/" + b.dataset.revoke, { method: "DELETE" });
      if (r.success) {
        b.closest("tr").remove();
        if (!$("tbody tr", table)) { table.hidden = true; empty.hidden = false; }
      }
    }, { signal: window.DCPAGE.ac.signal });
  }

  /* ======================================================================
     TEAM (captain commands)
     ====================================================================== */
  if (page === "team-private") {
    const root = $(".page");
    if (root.dataset.captain === "true") {
      const panes = $$(".cmd-pane");
      $$("[data-cmd]").forEach((b) => b.addEventListener("click", async () => {
        const target = $("#cmd-" + b.dataset.cmd);
        const open = target.hidden;
        panes.forEach((p) => (p.hidden = true));
        target.hidden = !open;
        if (open && b.dataset.cmd === "invite") {
          const msg = $(".formmsg", target);
          say(msg, "// generating link...", true);
          const r = await api("/teams/me/members", { method: "POST" });
          if (r.success) {
            $("#invite-link").value = `${location.origin}${D.root}/teams/invite?code=${r.data.code}`;
            say(msg, "", true);
          } else say(msg, "// " + (flat(r.errors).join(" | ") || "could not create invite"), false);
        }
      }));

      const tf = $("#team-form"), tmsg = $(".formmsg", tf);
      let initial = readForm(tf);
      tf.addEventListener("submit", async (e) => {
        e.preventDefault();
        const data = diff(readForm(tf), initial);
        if (!Object.keys(data).length) return say(tmsg, "// nothing changed", true);
        const r = await api("/teams/me", { method: "PATCH", body: JSON.stringify(data) });
        if (r.success) { say(tmsg, "// team updated", true); initial = readForm(tf); }
        else say(tmsg, "// " + (flat(r.errors).join(" | ") || "update failed"), false);
      });

      const cf = $("#captain-form");
      cf.addEventListener("submit", async (e) => {
        e.preventDefault();
        const msg = $(".formmsg", cf);
        const r = await api("/teams/me", { method: "PATCH", body: JSON.stringify({ captain_id: +cf.elements.captain_id.value }) });
        if (r.success) location.reload();
        else say(msg, "// " + (flat(r.errors).join(" | ") || "transfer failed"), false);
      });

      $("#invite-copy").addEventListener("click", (e) => copy($("#invite-link"), e.currentTarget));

      const conf = $("#disband-confirm"), go = $("#disband-go");
      conf.addEventListener("input", () => (go.disabled = conf.value !== root.dataset.team));
      go.addEventListener("click", async () => {
        const msg = $(".formmsg", $("#cmd-disband"));
        const r = await api("/teams/me", { method: "DELETE" });
        if (r.success) location.href = D.root + "/team";
        else say(msg, "// " + (flat(r.errors).join(" | ") || "could not disband"), false);
      });
    }
  }

  /* ======================================================================
     SCORE TRACE (users + teams): cumulative points as a drawn line
     ====================================================================== */
  $$("[data-chart]").forEach(async (host) => {
    const { kind, id } = host.dataset;
    const out = $(".trace-chart", host), meta = $(".trace-meta", host);
    const [sv, aw, fl] = await Promise.all([
      api(`/${kind}/${id}/solves`), api(`/${kind}/${id}/awards`), api(`/${kind}/${id}/fails`),
    ]);
    if (!sv.success) { out.innerHTML = '<div class="state"><h3>No trace</h3><p>Score data is hidden or unavailable.</p></div>'; return; }

    const ev = [
      ...(sv.data || []).map((s) => ({ t: new Date(s.date).getTime(), v: s.challenge?.value || 0, cat: s.challenge?.category })),
      ...((aw.data || []).map((a) => ({ t: new Date(a.date).getTime(), v: a.value || 0 }))),
    ].filter((e) => !isNaN(e.t)).sort((a, b) => a.t - b.t);

    if (!ev.length) { out.innerHTML = '<div class="state"><h3>No signal yet</h3><p>The trace starts with the first solve.</p></div>'; return; }

    let run = 0;
    const pts = ev.map((e) => ({ t: e.t, y: (run += e.v) }));
    const W = 800, H = 220, P = 28;
    const t0 = pts[0].t, t1 = Math.max(pts[pts.length - 1].t, t0 + 1), max = Math.max(1, run);
    const X = (t) => P + ((t - t0) / (t1 - t0)) * (W - P * 2);
    const Y = (y) => H - P - (y / max) * (H - P * 2);
    // step line: hold the score until the next event
    let d = `M${X(t0).toFixed(1)} ${Y(0).toFixed(1)}`, prev = 0;
    pts.forEach((p) => { d += ` L${X(p.t).toFixed(1)} ${Y(prev).toFixed(1)} L${X(p.t).toFixed(1)} ${Y(p.y).toFixed(1)}`; prev = p.y; });
    const last = pts[pts.length - 1];
    const area = `${d} L${X(last.t).toFixed(1)} ${Y(0).toFixed(1)} L${X(t0).toFixed(1)} ${Y(0).toFixed(1)}Z`;
    const grid = [0, 0.5, 1].map((f) => `<line class="grid-l" x1="${P}" x2="${W - P}" y1="${Y(max * f)}" y2="${Y(max * f)}"/><text x="${P}" y="${Y(max * f) - 6}">${Math.round(max * f)}</text>`).join("");
    out.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Score over time, ending at ${run} points">
      ${grid}<path class="area" d="${area}"/><path class="line" d="${d}" ${reduce ? 'style="animation:none;stroke-dashoffset:0"' : ""}/>
      <circle class="pt" cx="${X(last.t)}" cy="${Y(last.y)}" r="4"/></svg>`;

    // category breakdown + accuracy, in the site's own 47.2%-style numbers
    const cats = {};
    (sv.data || []).forEach((s) => { const c = s.challenge?.category || "other"; cats[c] = (cats[c] || 0) + 1; });
    const nS = sv.meta?.count ?? (sv.data || []).length, nF = fl.success ? (fl.meta?.count ?? (fl.data || []).length) : 0;
    const acc = nS + nF ? (nS / (nS + nF)) * 100 : 0;
    meta.innerHTML =
      `<div class="meter">Accuracy <b class="num">${acc.toFixed(1)}%</b><i style="--p:${acc / 100}"></i></div>` +
      Object.entries(cats).sort((a, b) => b[1] - a[1]).map(([c, n]) =>
        `<div class="meter">${esc(c)} <b class="num">${n} solved</b><i style="--p:${n / nS}"></i></div>`).join("");
  });
})();
