(() => {
  "use strict";

  const STORAGE_KEY = "fss-quiz-2082-session-v1";
  const TRANSFER_KEY = "quiz-session=";
  const defaults = window.QUIZ_DATA?.teams ?? [];
  const stage = document.getElementById("winners-stage");
  const art = window.QuizArt;
  let transferredPayload = null;
  let storageUnavailable = false;
  let revealed = false;
  let scoresChanged = false;
  let renderedScores = "";

  function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, character => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    })[character]);
  }

  function parsePayload(value, encoded = false) {
    try {
      const content = encoded ? decodeURIComponent(value) : value;
      const payload = typeof content === "string" ? JSON.parse(content) : content;
      return payload?.version === 1 && Array.isArray(payload.session?.teams) && payload.session.teams.length === defaults.length
        ? payload
        : null;
    } catch {
      return null;
    }
  }

  function readPayload() {
    try {
      return parsePayload(window.localStorage.getItem(STORAGE_KEY)) ?? transferredPayload;
    } catch {
      storageUnavailable = true;
      return transferredPayload;
    }
  }

  // Local file pages have separate storage in some browsers. Transfer only the
  // current session through local navigation, before the quiz app hydrates.
  if (location.protocol === "file:" && location.hash.startsWith("#" + TRANSFER_KEY)) {
    transferredPayload = parsePayload(location.hash.slice(TRANSFER_KEY.length + 1), true);
    if (transferredPayload) {
      try {
        const previous = readPayload();
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify({
          version: 1,
          session: transferredPayload.session,
          history: previous?.history ?? [],
        }));
      } catch {
        storageUnavailable = true;
      }
      history.replaceState(history.state, "", location.href.split("#")[0]);
    }
  }

  function sessionForLink() {
    const saved = readPayload();
    const scoreButtons = [...document.querySelectorAll('.team-score-edit[data-team-id]')];
    if (scoreButtons.length !== defaults.length) return saved;
    const teams = defaults.map((team, index) => {
      const button = scoreButtons.find(item => item.dataset.teamId === team.id);
      const displayedScore = Number.parseInt(button?.textContent ?? "", 10);
      return {
        ...team,
        ...saved?.session.teams[index],
        id: team.id,
        name: team.name,
        score: Number.isFinite(displayedScore) ? displayedScore : saved?.session.teams[index]?.score ?? 0,
      };
    });
    return { version: 1, session: { ...saved?.session, teams } };
  }

  function prepareFileNavigation(event) {
    if (location.protocol !== "file:") return;
    const link = event.target.closest?.("a[href]");
    if (!link) return;
    const destination = new URL(link.href, location.href);
    const filename = destination.pathname.split("/").pop();
    const directory = location.pathname.slice(0, location.pathname.lastIndexOf("/") + 1);
    if (destination.protocol !== "file:" || destination.pathname !== directory + filename) return;
    if (!["quiz.html", "quiz-b.html", "quiz-c.html", "leaderboard.html", "winners.html"].includes(filename)) return;
    const payload = sessionForLink();
    if (!payload) return;
    destination.hash = TRANSFER_KEY + encodeURIComponent(JSON.stringify({ version: 1, session: payload.session }));
    link.href = destination.href;
  }

  for (const event of ["pointerdown", "focusin", "contextmenu", "click", "auxclick"]) {
    document.addEventListener(event, prepareFileNavigation, true);
  }

  if (!stage) return;

  function rankedTeams(payload) {
    const teams = defaults.map((team, index) => {
      const rawScore = Number(payload?.session.teams[index]?.score ?? 0);
      const score = Number.isFinite(rawScore) ? Math.min(9999, Math.max(-9999, Math.round(rawScore))) : 0;
      return { ...team, score, index };
    }).sort((a, b) => b.score - a.score);
    return teams.map(team => ({ ...team, rank: teams.findIndex(item => item.score === team.score) + 1 }));
  }

  function hasScores(payload, teams) {
    if (!payload) return false;
    const session = payload.session;
    return teams.some(team => team.score !== 0)
      || Boolean(session.usedQuestionIds?.length || session.usedRapidSetIds?.length || session.log?.length);
  }

  function teamImage(team, size) {
    return art?.teamMascot(team.index, size) ?? "";
  }

  function showReady(payload, teams) {
    const available = hasScores(payload, teams);
    const unmarked = payload?.session.activeQuestion && !payload.session.activeQuestion.resolved
      || payload?.session.rapid && !payload.session.rapid.finished;
    const heading = available ? "Ready to reveal the winners?" : storageUnavailable ? "Scores are unavailable" : "No scores yet";
    const note = !available
      ? storageUnavailable ? "Open the leaderboard in the browser where you ran the quiz." : "Record an answer or adjust a team score to show the winners."
      : scoresChanged ? "The scores changed. Reveal the updated results when marking is finished."
      : unmarked ? "A question is still open. Only recorded points will be shown."
      : "Reveal the recorded scores when marking is finished.";
    stage.setAttribute("aria-labelledby", "results-title");
    stage.innerHTML = `
      <section class="reveal-stage">
        <div class="reveal-copy">
          <h1 id="results-title">${heading}</h1>
          <p>${note}</p>
          ${available
            ? `<button type="button" class="winners-primary" data-winners-action="reveal">${art?.trophy(30) ?? ""}Reveal winners</button>`
            : '<a class="winners-primary" href="quiz.html">Back to quiz</a>'}
          <div class="reveal-teams" aria-label="Participating teams">${teams.map(team => `<span aria-label="${escapeHtml(team.name)}">${teamImage(team, 48)}</span>`).join("")}</div>
        </div>
        <img class="reveal-bird" src="pics/bird.svg" alt="Quiz Mania bird mascot" width="400" height="400">
      </section>`;
  }

  function confetti() {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return "";
    const colors = ["#07488e", "#ffffff", "#e99727", "#2c8997"];
    return `<div class="reveal-confetti" aria-hidden="true">${Array.from({ length: 28 }, (_, index) => `<i style="--x:${(index * 37 + 8) % 100}%;--delay:${index % 7 * 90}ms;--color:${colors[index % colors.length]}"></i>`).join("")}</div>`;
  }

  function showWinners(teams) {
    const leaders = teams.filter(team => team.rank === 1);
    const others = teams.filter(team => team.rank !== 1);
    const tied = new Set(teams.map(team => team.score)).size !== teams.length;
    stage.setAttribute("aria-labelledby", "results-title");
    stage.innerHTML = `
      <div class="results-heading">
        <h1 id="results-title" tabindex="-1">${leaders.length === 1 ? "Quiz champions" : "Joint winners"}</h1>
        <button class="winners-secondary" type="button" data-winners-action="replay">Replay reveal</button>
      </div>
      <section class="champions" data-winners-count="${leaders.length}" aria-label="First place">
        ${confetti()}
        ${art?.trophy(64) ?? ""}
        <div class="champion-teams">
          ${leaders.map(team => `<div class="champion-team">${teamImage(team, 144)}<h2>${escapeHtml(team.name)}</h2></div>`).join("")}
        </div>
        <p class="champion-score"><strong>${leaders[0].score}</strong><span>points${leaders.length > 1 ? " each" : ""}</span></p>
      </section>
      ${others.length ? `<ol class="runner-list" aria-label="Remaining standings">${others.map(team => `
        <li value="${team.rank}">
          <span class="runner-place"><span class="winners-sr-only">Place </span>${team.rank}</span>
          ${teamImage(team, 64)}
          <h2>${escapeHtml(team.name)}</h2>
          <p class="runner-score"><strong>${team.score}</strong>points</p>
        </li>`).join("")}</ol>` : ""}
      ${tied ? '<p class="winners-note">Tied teams share the same place.</p>' : ""}`;
  }

  function render() {
    const payload = readPayload();
    const teams = rankedTeams(payload);
    renderedScores = JSON.stringify(teams.map(team => [team.id, team.score]));
    if (revealed && hasScores(payload, teams)) showWinners(teams);
    else showReady(payload, teams);
  }

  document.addEventListener("click", async event => {
    const button = event.target.closest?.("[data-winners-action]");
    if (!button) return;
    if (button.dataset.winnersAction === "reveal") {
      revealed = true;
      scoresChanged = false;
      render();
      document.getElementById("results-title").focus({ preventScroll: true });
    } else if (button.dataset.winnersAction === "replay") {
      revealed = false;
      render();
      stage.querySelector('[data-winners-action="reveal"]')?.focus({ preventScroll: true });
    } else if (button.dataset.winnersAction === "fullscreen") {
      try {
        if (document.fullscreenElement) await document.exitFullscreen();
        else await document.documentElement.requestFullscreen();
      } catch {
        button.textContent = "Fullscreen unavailable";
      }
    }
  });

  document.addEventListener("fullscreenchange", () => {
    const button = document.querySelector('[data-winners-action="fullscreen"]');
    button.textContent = document.fullscreenElement ? "Exit fullscreen" : "Fullscreen";
    button.setAttribute("aria-pressed", String(Boolean(document.fullscreenElement)));
  });

  window.addEventListener("storage", event => {
    if (event.key !== STORAGE_KEY && event.key !== null) return;
    const teams = rankedTeams(readPayload());
    if (renderedScores === JSON.stringify(teams.map(team => [team.id, team.score]))) return;
    scoresChanged = true;
    revealed = false;
    render();
  });

  render();
})();
