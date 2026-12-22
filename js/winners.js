(() => {
  "use strict";

  const STORAGE_KEY = "fss-quiz-2082-session-v1";
  const TRANSFER_KEY = "quiz-session=";
  const defaults = window.QUIZ_DATA?.teams ?? [];
  const stage = document.getElementById("winners-stage");
  const art = window.QuizArt;
  let transferredPayload = null;
  let storageUnavailable = false;
  let step = 0; // 0 is the start screen, then one step per finishing place
  let showPodium = false; // final standings, after the champion screen
  let drumrollTimer = 0;
  let audio = null;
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

  // Bottom strip, laid out like the team strip on the landing page.
  function teamStrip(teams, showPlaces) {
    return `<ol class="team-strip" aria-label="${showPlaces ? "Remaining standings" : "Teams"}">${teams.map(team => `
      <li${showPlaces ? ` value="${team.rank}"` : ""}>
        ${showPlaces ? `<span class="strip-place"><span class="winners-sr-only">Place </span>${team.rank}</span>` : ""}
        ${teamImage(team, 72)}
        <div><h2>${escapeHtml(team.name)}</h2>${showPlaces ? `<p>${team.score} points</p>` : ""}</div>
      </li>`).join("")}</ol>`;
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
    stage.innerHTML = `
      <section class="winners-poster ready">
        <img class="ready-mascot" src="pics/panda.svg" alt="">
        <div class="ready-copy">
          <h1 id="results-title" class="winners-title" tabindex="-1">${heading}</h1>
          <p>${note}</p>
          ${available
            ? '<button type="button" class="winners-primary" data-winners-action="reveal">Start the results</button>'
            : '<a class="winners-primary" href="quiz.html">Back to quiz</a>'}
        </div>
        <img class="ready-mascot" src="pics/bird.svg" alt="">
      </section>
      ${teamStrip([...teams].sort((a, b) => a.index - b.index), false)}`;
  }

  function scoreBurst(score) {
    const points = Array.from({ length: 36 }, (_, index) => {
      const radius = index % 2 ? 43 : 49;
      const angle = index * Math.PI / 18;
      return `${(50 + radius * Math.cos(angle)).toFixed(1)},${(50 + radius * Math.sin(angle)).toFixed(1)}`;
    }).join(" ");
    return `<p class="score-burst"><svg viewBox="0 0 100 100" aria-hidden="true"><polygon points="${points}"/></svg><strong>${score}</strong><span>points</span></p>`;
  }

  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const SOUND_KEY = "quiz-mania-sound";
  const ordinal = rank => ["1st", "2nd", "3rd", "4th"][rank - 1] ?? `${rank}th`;
  // Finishing places from last to first. Tied teams share one step.
  const placesOf = teams => [...new Set(teams.map(team => team.rank))].sort((a, b) => b - a);

  function soundOn() {
    try {
      const saved = localStorage.getItem(SOUND_KEY);
      if (saved !== null) return saved === "true";
    } catch {}
    return readPayload()?.session.sound !== false;
  }

  // One note, or a noise hit when frequency is 0. Times are seconds from now.
  function tone(frequency, at, length, volume = .08) {
    const start = audio.currentTime + at;
    const gain = audio.createGain();
    gain.gain.setValueAtTime(volume, start);
    gain.gain.exponentialRampToValueAtTime(.001, start + length);
    gain.connect(audio.destination);
    let source;
    if (frequency) {
      source = audio.createOscillator();
      source.type = "triangle";
      source.frequency.value = frequency;
    } else {
      const buffer = audio.createBuffer(1, Math.ceil(audio.sampleRate * length), audio.sampleRate);
      const data = buffer.getChannelData(0);
      for (let index = 0; index < data.length; index++) data[index] = Math.random() * 2 - 1;
      source = audio.createBufferSource();
      source.buffer = buffer;
    }
    source.connect(gain);
    source.start(start);
    source.stop(start + length);
  }

  function playSound(kind) {
    if (!soundOn() || !window.AudioContext) return;
    audio ??= new AudioContext();
    audio.resume();
    if (kind === "place") {
      tone(523, 0, .18);
      tone(784, .12, .35);
    } else if (kind === "drumroll") {
      for (let index = 0; index < 48; index++) tone(0, index * .05, .07, .02 + index * .0022);
    } else {
      tone(0, 0, .5, .18);
      [[523, 0], [659, .14], [784, .28], [1047, .44]].forEach(([note, at]) => tone(note, at, .3, .12));
      [523, 659, 784, 1047].forEach(note => tone(note, .72, 1.6, .07));
    }
  }

  // Two cannons from the bottom corners, then a slow fall. Removes itself.
  function burstConfetti() {
    if (reducedMotion.matches) return;
    document.querySelector(".confetti")?.remove();
    const canvas = document.createElement("canvas");
    canvas.className = "confetti";
    canvas.setAttribute("aria-hidden", "true");
    canvas.width = innerWidth;
    canvas.height = innerHeight;
    document.body.append(canvas);
    const context = canvas.getContext("2d");
    const colors = ["#ffc52e", "#ffffff", "#ff736d", "#5fb8ed", "#2fc58b"];
    const scale = canvas.height / 900;
    const pieces = Array.from({ length: 260 }, (_, index) => {
      const left = index % 2 === 0;
      return {
        x: left ? 0 : canvas.width,
        y: canvas.height,
        vx: (left ? 1 : -1) * Math.random() * canvas.width / 75,
        vy: -(12 + Math.random() * 20) * scale,
        spin: Math.random() * Math.PI,
        color: colors[index % colors.length],
      };
    });
    const started = performance.now();
    let previous = started;
    requestAnimationFrame(function frame(now) {
      const delta = Math.min(3, (now - previous) / 16.7);
      previous = now;
      context.clearRect(0, 0, canvas.width, canvas.height);
      for (const piece of pieces) {
        piece.vx *= Math.pow(.985, delta);
        piece.vy = Math.min(piece.vy + .5 * scale * delta, 3.2 * scale);
        piece.x += (piece.vx + Math.sin(piece.spin) * 1.4) * delta;
        piece.y += piece.vy * delta;
        piece.spin += .12 * delta;
        context.save();
        context.translate(piece.x, piece.y);
        context.rotate(piece.spin);
        context.fillStyle = piece.color;
        context.fillRect(-6, -10 * Math.abs(Math.cos(piece.spin * 1.7)), 12, 20 * Math.abs(Math.cos(piece.spin * 1.7)));
        context.restore();
      }
      if (now - started < 7000 && canvas.isConnected) requestAnimationFrame(frame);
      else canvas.remove();
    });
  }

  function countUp(element) {
    const target = Number(element.dataset.count);
    if (reducedMotion.matches) return;
    const started = performance.now();
    element.textContent = "0";
    requestAnimationFrame(function frame(now) {
      const progress = Math.min(1, (now - started) / 1100);
      element.textContent = String(Math.round(target * (1 - (1 - progress) ** 3)));
      if (progress < 1) requestAnimationFrame(frame);
    });
  }

  function controls(label) {
    return `<button type="button" class="winners-primary" data-winners-action="next">${label}</button>`;
  }

  // Columns keep the landing page team order. `fresh` is the place revealed by this step.
  function showStandings(teams, lowestShown, fresh) {
    const top = Math.max(...teams.map(team => team.score), 1);
    const next = placesOf(teams)[step];
    const heading = showPodium ? "Final standings" : `${ordinal(lowestShown)} place`;
    stage.innerHTML = `
      <section class="winners-poster standings">
        <h1 id="results-title" class="winners-title" tabindex="-1">${heading}</h1>
        <ol class="podium" aria-label="Standings">${[...teams].sort((a, b) => a.index - b.index).map(team => {
          const shown = team.rank >= lowestShown;
          return `<li data-team="${team.index}" class="${shown ? "shown" : "hidden-place"}${team.rank === fresh ? " fresh" : ""}" style="--height:${shown ? Math.max(.12, team.score / top) : .12}">
            <div class="podium-team">${teamImage(team, 160)}<h2>${escapeHtml(team.name)}</h2></div>
            <div class="plinth">
              ${shown ? `<strong ${team.rank === fresh ? `data-count="${team.score}"` : ""}>${team.score}</strong><span>${ordinal(team.rank)}</span>` : '<strong aria-hidden="true">?</strong><span class="winners-sr-only">Not revealed</span>'}
            </div>
          </li>`;
        }).join("")}</ol>
        ${showPodium ? controls("Back to the champions") : controls(next === 1 ? "Reveal the champions" : `Reveal ${ordinal(next)} place`)}
      </section>`;
    stage.querySelectorAll("[data-count]").forEach(countUp);
  }

  function showDrumroll() {
    stage.innerHTML = `
      <section class="winners-poster drumroll">
        <i class="spotlight" aria-hidden="true"></i><i class="spotlight" aria-hidden="true"></i>
        <h1 id="results-title" class="winners-title" tabindex="-1">And the winners are&hellip;</h1>
        ${controls("Show now")}
      </section>`;
  }

  function showWinners(teams) {
    const leaders = teams.filter(team => team.rank === 1);
    const [winner] = leaders;
    const more = teams.length > leaders.length;
    stage.innerHTML = `
      ${leaders.length === 1 ? `
      <section class="winners-poster champion">
        <h1 id="results-title" class="winners-title" tabindex="-1">${escapeHtml(winner.name)} <em>win!</em></h1>
        <div class="champion-mascot">${teamImage(winner, 280)}</div>
        ${art?.teamPhotos(winner.index) ?? ""}
        ${scoreBurst(winner.score)}
        ${more ? controls("See final standings") : ""}
      </section>` : `
      <section class="winners-poster joint">
        <h1 id="results-title" class="winners-title" tabindex="-1">Joint winners</h1>
        <p class="joint-score">${winner.score} points each</p>
        <div class="joint-teams" data-winners-count="${leaders.length}">
          ${leaders.map(team => `<div><h2>${teamImage(team, 72)}${escapeHtml(team.name)}</h2>${art?.teamPhotos(team.index) ?? ""}</div>`).join("")}
        </div>
        ${more ? controls("See final standings") : ""}
      </section>`}`;
    const score = stage.querySelector(".score-burst strong");
    if (score) {
      score.dataset.count = winner.score;
      countUp(score);
    }
  }

  function render() {
    const payload = readPayload();
    const teams = rankedTeams(payload);
    renderedScores = JSON.stringify(teams.map(team => [team.id, team.score]));
    const places = placesOf(teams);
    if (!step || !hasScores(payload, teams)) {
      step = 0;
      showReady(payload, teams);
    } else if (showPodium) showStandings(teams, 1);
    else if (step < places.length) showStandings(teams, places[step - 1], places[step - 1]);
    else if (drumrollTimer) showDrumroll();
    else showWinners(teams);
    const sound = document.querySelector('[data-winners-action="sound"]');
    sound.textContent = soundOn() ? "Sound on" : "Sound off";
    document.querySelector('[data-winners-action="replay"]').hidden = !step;
  }

  function stopShow() {
    clearTimeout(drumrollTimer);
    drumrollTimer = 0;
    showPodium = false;
    document.querySelector(".confetti")?.remove();
    audio?.close();
    audio = null;
  }

  function celebrate() {
    clearTimeout(drumrollTimer);
    drumrollTimer = 0;
    render();
    playSound("fanfare");
    burstConfetti();
    focusStage();
  }

  function focusStage() {
    (stage.querySelector('[data-winners-action="next"], [data-winners-action="reveal"]') ?? document.getElementById("results-title"))
      .focus({ preventScroll: true });
  }

  // Forward one step. The button, Space, Enter and presentation clickers all land here.
  function advance() {
    const teams = rankedTeams(readPayload());
    if (!hasScores(readPayload(), teams)) return;
    const total = placesOf(teams).length;
    if (drumrollTimer) return celebrate();
    if (step === total) {
      showPodium = !showPodium;
      render();
    } else {
      step += 1;
      scoresChanged = false;
      if (step === total) {
        if (reducedMotion.matches) return celebrate();
        drumrollTimer = setTimeout(celebrate, 2600);
        render();
        playSound("drumroll");
      } else {
        render();
        playSound("place");
      }
    }
    focusStage();
  }

  function back() {
    if (!step) return;
    const wasPodium = showPodium;
    stopShow();
    if (!wasPodium) step -= 1;
    render();
    focusStage();
  }

  document.addEventListener("click", async event => {
    const button = event.target.closest?.("[data-winners-action]");
    if (!button) return;
    const action = button.dataset.winnersAction;
    if (action === "reveal" || action === "next") advance();
    else if (action === "replay") {
      stopShow();
      step = 0;
      render();
      focusStage();
    } else if (action === "sound") {
      const enabled = !soundOn();
      try { localStorage.setItem(SOUND_KEY, String(enabled)); } catch {}
      if (!enabled) { audio?.close(); audio = null; }
      button.textContent = enabled ? "Sound on" : "Sound off";
    } else if (action === "fullscreen") {
      try {
        if (document.fullscreenElement) await document.exitFullscreen();
        else await document.documentElement.requestFullscreen();
      } catch {
        button.textContent = "Fullscreen unavailable";
      }
    }
  });

  document.addEventListener("keydown", event => {
    if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
    const forward = ["ArrowRight", "PageDown", " ", "Enter"].includes(event.key);
    // A focused button or link keeps its own Space and Enter behaviour.
    if ((event.key === " " || event.key === "Enter") && event.target.closest?.("a, button")) return;
    if (forward) { event.preventDefault(); advance(); }
    else if (event.key === "ArrowLeft" || event.key === "PageUp") { event.preventDefault(); back(); }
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
    stopShow();
    step = 0;
    render();
  });

  render();
})();
