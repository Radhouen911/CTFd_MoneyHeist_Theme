/* CTUC CTF - soundtrack: the audio of the landing video, played by one global element.
   Loaded once (not a soft-navigation page script), so it keeps playing between pages.
   On the home page the muted background video follows its clock. */
(() => {
  "use strict";
  if (window.DCMUSIC) return;
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch { /* blocked */ } },
  };
  const el = document.getElementById("music-tool"); if (!el) return;
  const btn = el.querySelector("#music-toggle"), vol = el.querySelector("#music-vol");
  const audio = new Audio(); audio.loop = true; audio.preload = "none";
  let on = store.get("dc.music", "0") === "1";
  let v = Math.min(1, Math.max(0, parseFloat(store.get("dc.music.vol", "0.5"))));
  if (Number.isNaN(v)) v = 0.5;
  audio.volume = v; vol.value = String(Math.round(v * 100));
  const t0 = parseFloat(store.get("dc.music.t", "0")) || 0;
  let loaded = false;
  const load = () => {
    if (loaded) return; loaded = true;
    audio.src = el.dataset.src; audio.preload = "auto";
    if (t0 > 0) audio.addEventListener("loadedmetadata", () => { try { audio.currentTime = t0 % (audio.duration || 1e9); } catch { /* ignore */ } }, { once: true });
  };
  const paint = () => {
    btn.setAttribute("aria-pressed", String(on && v > 0));
    btn.title = on && v > 0 ? "Music on (click to stop)" : "Music off (click to play)";
    vol.setAttribute("aria-valuetext", Math.round(v * 100) + "%");
  };
  const play = () => { if (!on || v === 0) return; load(); audio.play().then(unhook).catch(() => { /* waits for a gesture */ }); };
  const gesture = () => play();
  const EV = ["pointerdown", "keydown", "touchstart"];
  const unhook = () => EV.forEach((e) => window.removeEventListener(e, gesture, true));
  EV.forEach((e) => window.addEventListener(e, gesture, true));
  btn.addEventListener("click", (e) => {
    e.stopPropagation();
    on = !(on && v > 0);
    if (on && v === 0) { v = 0.5; audio.volume = v; vol.value = "50"; store.set("dc.music.vol", "0.5"); }
    store.set("dc.music", on ? "1" : "0"); paint();
    if (on) play(); else audio.pause();
  });
  vol.addEventListener("input", () => {
    v = vol.value / 100; audio.volume = v; store.set("dc.music.vol", String(v));
    if (v === 0) audio.pause(); else if (on) play();
    paint();
  });
  vol.addEventListener("pointerdown", (e) => e.stopPropagation());
  setInterval(() => { if (!audio.paused) store.set("dc.music.t", String(audio.currentTime)); }, 2000);
  paint(); play();
  window.DCMUSIC = { audio, playing: () => !audio.paused };
})();
