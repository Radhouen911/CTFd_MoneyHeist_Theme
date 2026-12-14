/* Read-only adapter for the existing CTFd theme scripts on GitHub Pages. */
(() => {
  "use strict";

  let snapshot;
  const version = document.currentScript
    ? new URL(document.currentScript.src).searchParams.get("v")
    : null;
  const dataUrl = "/archive/data.json" + (version ? `?v=${encodeURIComponent(version)}` : "");
  const load = () => {
    if (!snapshot) {
      snapshot = fetch(dataUrl)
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
    let query;
    try {
      const url = new URL(path, location.origin);
      route = url.pathname.replace(/^\/api\/v1/, "").replace(/\/+$/, "") || "/";
      query = url.searchParams;
      data = await load();
    } catch (error) {
      return { success: false, status: 0, message: error instanceof Error ? error.message : "Archive data is unavailable." };
    }

    if (route === "/challenges") {
      return ok(data.challenges.map((challenge) => ({
        id: challenge.id,
        name: challenge.name,
        category: challenge.category,
        module_id: challenge.moduleId,
        module_name: challenge.moduleName,
        audiences: challenge.audiences,
        value: challenge.value,
        solves: challenge.solves,
        tags: [],
        solved_by_me: challenge.solves > 0,
      })));
    }
    if (route === "/scoreboard") {
      if (query.get("type") === "users") {
        return ok(data.memberStandings.map((member) => {
          const audience = data.audiences.find((entry) => entry.id === member.audienceIds[0]);
          return {
            account_id: member.id,
            account_url: `/users/${member.id}/`,
            name: member.name,
            score: member.score,
            pos: member.rank,
            team_id: member.teamId,
            team_name: member.team,
            audience_ids: member.audienceIds,
            bracket_id: audience?.id ?? null,
            bracket_name: audience?.name ?? null,
          };
        }));
      }
      return ok(data.standings.map((team) => {
        const bracket = data.brackets.find((entry) => entry.id === team.bracketId);
        return {
          account_id: team.id,
          account_url: `/teams/${team.id}/`,
          name: team.name,
          score: team.score,
          pos: team.rank,
          bracket_id: team.bracketId,
          bracket_name: bracket?.name ?? null,
          audience_ids: team.audienceIds,
          members: team.members.map((member) => ({
            id: member.id,
            name: member.name,
            account_url: `/users/${member.id}/`,
          })),
          member_count: team.memberCount,
        };
      }));
    }
    if (route === "/brackets") {
      if (query.get("type") === "users") {
        return ok(data.audiences.map((audience) => ({ ...audience, type: "users" })));
      }
      return ok(data.brackets);
    }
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
      const users = query.get("type") === "users";
      const bracketId = query.get("bracket_id");
      const unassigned = bracketId === "unassigned";
      let standings = users ? data.memberStandings : data.standings;
      if (users && bracketId && !unassigned) {
        standings = standings.filter((entry) => entry.audienceIds.includes(Number(bracketId)));
      } else if (!users && bracketId && !unassigned) {
        standings = standings.filter((entry) => entry.bracketId === Number(bracketId));
      } else if (unassigned) {
        standings = standings.filter((entry) => users ? !entry.audienceIds.length : !entry.bracketId);
      }
      const top = standings.slice(0, 10);
      const series = {};
      for (const entry of top) {
        const solves = data.events.filter((event) => {
          if (users) {
            return event.member === entry.name &&
              (!bracketId || (unassigned ? !event.audienceIds.length : event.audienceIds.includes(Number(bracketId))));
          }
          return event.team === entry.name &&
            (!bracketId || (unassigned ? !entry.bracketId : entry.bracketId === Number(bracketId)));
        }).map((event) => ({ date: event.date, value: event.points }));
        series[entry.id] = { name: entry.name, solves };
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
    const filter = document.querySelector(`[data-archive-cohort-filter="${CSS.escape(input.dataset.archiveFilter)}"]`);
    const rows = [...table.querySelectorAll("tbody tr")];
    let cohort = "all";
    const matchesCohort = (row) => {
      if (cohort === "all") return true;
      const ids = (row.dataset.cohortIds || "").split(",").filter(Boolean);
      return cohort === "unassigned" ? ids.length === 0 : ids.includes(cohort);
    };
    const applyFilters = () => {
      const query = input.value.trim().toLocaleLowerCase();
      rows.forEach((row) => {
        row.hidden = !matchesCohort(row) || !row.textContent.toLocaleLowerCase().includes(query);
      });
    };
    input.addEventListener("input", applyFilters);
    filter?.addEventListener("click", (event) => {
      const button = event.target.closest("[data-cohort]");
      if (!button) return;
      cohort = button.dataset.cohort;
      filter.querySelectorAll("[data-cohort]").forEach((item) => {
        item.setAttribute("aria-pressed", String(item === button));
      });
      applyFilters();
    });
    filter?.querySelectorAll("[data-cohort-count]").forEach((count) => {
      const value = count.closest("[data-cohort]")?.dataset.cohort;
      count.textContent = rows.filter((row) => {
        const ids = (row.dataset.cohortIds || "").split(",").filter(Boolean);
        return value === "all" || (value === "unassigned" ? ids.length === 0 : ids.includes(value));
      }).length.toString().padStart(2, "0");
    });
  });
})();
