/* Read-only adapter for the existing CTFd theme scripts on GitHub Pages. */
(() => {
  "use strict";

  let snapshot;
  const load = () => {
    if (!snapshot) {
      snapshot = fetch("/archive/data.json")
        .then((response) => {
          if (!response.ok) throw new Error(`Archive data returned ${response.status}.`);
          return response.json();
        })
        .catch((error) => {
          snapshot = null;
          throw error;
        });
    }
    return snapshot;
  };
  const ok = (data) => ({ success: true, data });
  const notFound = () => ({ success: false, status: 404, message: "This record is not in the archive." });
  const readonly = () => ({ success: false, status: 403, message: "This is a read-only archive." });

  function solveRows(records) {
    return (records || []).map((row) => ({
      id: row.id,
      date: row.date,
      value: row.value,
      challenge: {
        id: row.challenge.id,
        name: row.challenge.name,
        category: row.challenge.category,
        value: row.challenge.value,
      },
    }));
  }

  async function api(path, options = {}) {
    if (options.method && options.method !== "GET") return readonly();
    let data;
    let route;
    try {
      const url = new URL(path, location.origin);
      route = url.pathname.replace(/^\/api\/v1/, "").replace(/\/+$/, "") || "/";
      data = await load();
    } catch (error) {
      return { success: false, status: 0, message: error instanceof Error ? error.message : "Archive data is unavailable." };
    }

    if (route === "/challenges") {
      return ok(data.challenges.map((challenge) => ({
        id: challenge.id,
        name: challenge.name,
        category: challenge.category,
        value: challenge.value,
        solves: challenge.solves,
        tags: [],
        solved_by_me: challenge.solves > 0,
      })));
    }
    if (route === "/scoreboard") {
      return ok(data.standings.map((team) => ({
        account_id: team.id,
        account_url: `/teams/${team.id}/`,
        name: team.name,
        score: team.score,
        pos: team.rank,
        bracket_id: null,
        bracket_name: null,
      })));
    }
    if (route === "/brackets") return ok([]);
    if (route === "/notifications") return ok([]);
    if (route === "/challenges/attempt" || route === "/unlocks") return readonly();

    const challengeMatch = route.match(/^\/challenges\/(\d+)$/);
    if (challengeMatch) {
      const challenge = data.challenges.find((entry) => entry.id === Number(challengeMatch[1]));
      if (!challenge) return notFound();
      return ok({
        ...challenge,
        type: "standard",
        connection_info: "",
        max_attempts: null,
        files: challenge.files.map((file) => file.url),
        hints: [],
      });
    }

    const chartMatch = route.match(/^\/scoreboard\/top\/10$/);
    if (chartMatch) {
      const top = data.standings.slice(0, 10);
      const series = {};
      for (const team of top) {
        const solves = data.events
          .filter((event) => event.team === team.name)
          .map((event) => ({ date: event.date, value: event.points }));
        series[team.id] = { name: team.name, solves };
      }
      return ok(series);
    }

    const profileMatch = route.match(/^\/(teams|users)\/(\d+)\/(solves|awards|fails)$/);
    if (profileMatch) {
      const [, kind, rawId, section] = profileMatch;
      if (section !== "solves") return ok([]);
      const collection = kind === "teams" ? data.teams : data.members;
      const profile = collection.find((entry) => entry.id === Number(rawId));
      return profile ? ok(solveRows(profile.solveRecords)) : notFound();
    }

    const hintMatch = route.match(/^\/hints\/\d+$/);
    if (hintMatch) return notFound();
    return notFound();
  }

  window.DC_ARCHIVE = { api };

  document.querySelectorAll("[data-archive-filter]").forEach((input) => {
    const table = document.querySelector(`[data-archive-table="${CSS.escape(input.dataset.archiveFilter)}"]`);
    if (!table) return;
    input.addEventListener("input", () => {
      const query = input.value.trim().toLocaleLowerCase();
      table.querySelectorAll("tbody tr").forEach((row) => {
        row.hidden = !row.textContent.toLocaleLowerCase().includes(query);
      });
    });
  });
})();
