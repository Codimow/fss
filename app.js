(() => {
  "use strict";

  const DATA = window.QUIZ_DATA;
  if (!DATA || !Array.isArray(DATA.teams) || !Array.isArray(DATA.rounds)) {
    throw new Error("QUIZ_DATA is missing. Ensure data.js loads before app.js.");
  }

  const DEFAULT_TEAMS = DATA.teams;
  const ROUNDS = DATA.rounds;
  const STORAGE_KEY = "fss-quiz-2082-session-v1";
  const SOUND_KEY = "quiz-mania-sound";
  const TEAM_COLORS = ["#1d4ed8", "#e0a800", "#0f8a5f", "#d93025"];
  // Hardcoded team names, in TEAM_COLORS order. Always win over saved
  // sessions and the setup modal (member counts stay editable there).
  const TEAM_NAMES = ["Blue Avengers", "Yellow Lions", "Green Emeralds", "Red Tigers"];
  const ART = window.QuizArt || null;
  const isLeaderboard = document.body.dataset.view === "leaderboard";
  // Gambling tiers run low → high stakes everywhere they appear
  // (Gold +10/-5, Diamond +20/-10, Platinum +30/-15).
  const TIER_ORDER = ["Gold", "Diamond", "Platinum"];
  const TIER_COLORS = {
    Gold: "#e0a800",
    Diamond: "#1aa0c0",
    Platinum: "#7d8fa8",
  };
  const TIER_ICONS = { Gold: "medal", Diamond: "gem", Platinum: "crown" };
  const TIER_RISK = { Gold: "Low risk", Diamond: "Mid risk", Platinum: "High risk" };

  // Derive display order from the questions' marks (ascending) so the
  // picker can never drift out of step with the scoring in the data.
  function gamblingTiers(round) {
    const seen = new Map();
    for (const q of round?.questions ?? []) {
      if (q.tier && !seen.has(q.tier)) seen.set(q.tier, q.marks ?? 0);
    }
    const tiers = [...seen.entries()]
      .sort((a, b) => a[1] - b[1])
      .map(([tier]) => tier);
    return tiers.length ? tiers : [...TIER_ORDER];
  }

  function tierIcon(tier, size = 20, cls = "") {
    const name = TIER_ICONS[tier];
    return name && Icons[name] ? Icons[name](size, cls) : "";
  }

  const questionLookup = new Map();
  for (const round of ROUNDS) {
    for (const q of round.questions) {
      questionLookup.set(q.id, { round, question: q });
    }
  }

  const mixedRound = ROUNDS.find((r) => r.id === "mixed");
  const MIXED_CATEGORIES = Array.from(
    new Set((mixedRound?.questions ?? []).map((q) => q.category).filter(Boolean))
  );
  const rapidRound = ROUNDS.find((r) => r.id === "rapid");
  const TOTAL_QUESTIONS = ROUNDS.reduce(
    (sum, r) => sum + (r.kind === "rapid" ? (r.sets?.length ?? 0) * 10 : r.questions.length),
    0
  );

  // ---------- Helpers ----------
  function esc(val) {
    return String(val ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function cn(...parts) {
    return parts.filter(Boolean).join(" ");
  }

  function normalizeAssetPath(p) {
    if (!p) return "";
    return p.startsWith("/") ? p.slice(1) : p;
  }

  function getRound(roundId) {
    return ROUNDS.find((r) => r.id === roundId);
  }

  function getRapidSet(setId) {
    return rapidRound?.sets?.find((s) => s.id === setId);
  }

  function getQuestion(questionId) {
    return questionLookup.get(questionId)?.question;
  }

  function uid() {
    return Math.random().toString(36).slice(2, 10);
  }

  function getDirection(session, roundId) {
    return session.directions[roundId] ?? getRound(roundId)?.direction ?? "cw";
  }

  function getTeam(teams, teamId) {
    return teamId ? teams.find((t) => t.id === teamId) : undefined;
  }

  function stepTeam(teams, currentId, dir) {
    const idx = Math.max(0, teams.findIndex((t) => t.id === currentId));
    return teams[(idx + (dir === "cw" ? 1 : -1) + teams.length) % teams.length];
  }

  function offsetTeam(teams, currentId, offset, dir) {
    const idx = Math.max(0, teams.findIndex((t) => t.id === currentId));
    return teams[(idx + (dir === "cw" ? 1 : -1) * offset + 4 * teams.length) % teams.length];
  }

  function defaultTimerForRound(round) {
    const total = round?.timers?.[0] ?? 30;
    return { total, remaining: total, running: false, endsAt: null };
  }

  function stopTimer(timer) {
    return { ...timer, running: false, endsAt: null };
  }

  function getAnsweringTeam(session, round) {
    const active = session.activeQuestion;
    if (!active) return null;
    if (round.kind === "buzzer") {
      return getTeam(session.teams, active.answeringTeamId) ?? null;
    }
    const base =
      getTeam(session.teams, active.answeringTeamId) ??
      getTeam(session.teams, session.activeTeamId) ??
      session.teams[0];
    if (!base) return null;
    const chain = Array.isArray(active.passChain) ? active.passChain : [];
    if (round.scoring.transferable && chain.length) {
      const passedTo = getTeam(session.teams, chain[chain.length - 1]);
      if (passedTo) return passedTo;
    }
    const passIdx = round.scoring.transferable ? active.passIndex : 0;
    return offsetTeam(session.teams, base.id, passIdx, getDirection(session, round.id));
  }

  function getRoundProgress(session, round) {
    if (round.kind === "rapid") {
      return { used: session.usedRapidSetIds.length, total: round.sets?.length ?? 0 };
    }
    return {
      used: round.questions.filter((q) => session.usedQuestionIds.includes(q.id)).length,
      total: round.questions.length,
    };
  }

  function isQuestionUsed(session, questionId) {
    return session.usedQuestionIds.includes(questionId);
  }

  function addUnique(arr, item) {
    return arr.includes(item) ? arr : [...arr, item];
  }

  function formatTime(sec) {
    const s = Math.max(0, Math.ceil(sec));
    const m = Math.floor(s / 60);
    return `${String(m).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
  }

  function clampInt(val, min, max, fallback) {
    const num = typeof val === "number" ? val : Number(val);
    return Number.isFinite(num) ? Math.min(max, Math.max(min, Math.round(num))) : fallback;
  }

  function createInitialSession() {
    return {
      teams: DEFAULT_TEAMS.map((t, idx) => ({ ...t, name: TEAM_NAMES[idx] ?? t.name, score: 0 })),
      activeRoundId: ROUNDS[0].id,
      activeTeamId: DEFAULT_TEAMS[0].id,
      directions: Object.fromEntries(ROUNDS.map((r) => [r.id, r.direction])),
      memberIndex: Object.fromEntries(DEFAULT_TEAMS.map((t) => [t.id, 0])),
      usedQuestionIds: [],
      usedRapidSetIds: [],
      activeQuestion: null,
      rapid: null,
      mixed: null,
      timer: defaultTimerForRound(ROUNDS[0]),
      sound: true,
      log: [],
    };
  }

  function sanitizeSession(raw) {
    const base = createInitialSession();
    if (!raw || typeof raw !== "object") return base;

    const teams =
      Array.isArray(raw.teams) && raw.teams.length === 4
        ? raw.teams.map((t, idx) => {
            const obj = t && typeof t === "object" ? t : {};
            return {
              id: base.teams[idx].id,
              name: TEAM_NAMES[idx] ?? base.teams[idx].name,
              members: clampInt(obj.members, 1, 12, 3),
              score: clampInt(obj.score, -9999, 9999, 0),
            };
          })
        : base.teams;

    const activeTeamId = teams.some((t) => t.id === raw.activeTeamId)
      ? raw.activeTeamId
      : teams[0].id;
    const activeRoundId = getRound(raw.activeRoundId ?? "")
      ? raw.activeRoundId
      : base.activeRoundId;

    const directions = { ...base.directions };
    if (raw.directions && typeof raw.directions === "object") {
      for (const r of ROUNDS) {
        const d = raw.directions[r.id];
        if (d === "cw" || d === "ccw") directions[r.id] = d;
      }
    }

    const memberIndex = { ...base.memberIndex };
    if (raw.memberIndex && typeof raw.memberIndex === "object") {
      for (const t of teams) {
        memberIndex[t.id] = clampInt(raw.memberIndex[t.id], 0, t.members - 1, 0);
      }
    }

    const validQ = new Set(questionLookup.keys());
    const usedQuestionIds = Array.isArray(raw.usedQuestionIds)
      ? Array.from(new Set(raw.usedQuestionIds.filter((id) => typeof id === "string" && validQ.has(id))))
      : [];

    const validSets = new Set((rapidRound?.sets ?? []).map((s) => s.id));
    const usedRapidSetIds = Array.isArray(raw.usedRapidSetIds)
      ? Array.from(new Set(raw.usedRapidSetIds.filter((id) => typeof id === "string" && validSets.has(id))))
      : [];

    let activeQuestion = null;
    if (raw.activeQuestion && typeof raw.activeQuestion === "object" && typeof raw.activeQuestion.questionId === "string") {
      const found = questionLookup.get(raw.activeQuestion.questionId);
      if (found) {
        const aq = raw.activeQuestion;
        const outcome =
          aq.outcome === "correct" ||
          aq.outcome === "wrong" ||
          aq.outcome === "audience" ||
          aq.outcome === "no-buzz"
            ? aq.outcome
            : null;
        const passChain = Array.isArray(aq.passChain)
          ? aq.passChain.filter((id) => teams.some((t) => t.id === id)).slice(0, 3)
          : [];
        activeQuestion = {
          roundId: found.round.id,
          questionId: aq.questionId,
          passIndex: passChain.length ? passChain.length : clampInt(aq.passIndex, 0, 3, 0),
          passChain,
          revealed: !!aq.revealed,
          resolved: !!aq.resolved,
          outcome,
          answeringTeamId: typeof aq.answeringTeamId === "string" ? aq.answeringTeamId : null,
          support: !!aq.support,
          buzzPhase: aq.buzzPhase === "answer" ? "answer" : "window",
        };
      }
    }

    let rapid = null;
    if (raw.rapid && typeof raw.rapid === "object") {
      const setObj = typeof raw.rapid.setId === "string" ? getRapidSet(raw.rapid.setId) : undefined;
      if (setObj && teams.some((t) => t.id === raw.rapid.teamId)) {
        const idx = clampInt(raw.rapid.index, 0, Math.max(0, setObj.questions.length - 1), 0);
        const phase = ["live", "review", "done"].includes(raw.rapid.phase)
          ? raw.rapid.phase
          : raw.rapid.finished
            ? "done"
            : "live";
        rapid = {
          teamId: raw.rapid.teamId,
          setId: setObj.id,
          index: idx,
          correct: clampInt(raw.rapid.correct, 0, 10, 0),
          revealed: !!raw.rapid.revealed && phase === "live",
          phase,
          finished: phase === "done",
          verdicts: Array.from({ length: setObj.questions.length }, (_, i) =>
            raw.rapid.verdicts?.[i] === "correct" || raw.rapid.verdicts?.[i] === "wrong"
              ? raw.rapid.verdicts[i]
              : "pending"
          ),
          maxIndex: clampInt(raw.rapid.maxIndex, 0, Math.max(0, setObj.questions.length - 1), idx),
          awarded: clampInt(raw.rapid.awarded, 0, 100000, 0),
          startedAt: typeof raw.rapid.startedAt === "number" ? raw.rapid.startedAt : Date.now(),
        };
      }
    }

    let mixed = null;
    if (raw.mixed && typeof raw.mixed === "object") {
      if (
        typeof raw.mixed.category === "string" &&
        MIXED_CATEGORIES.includes(raw.mixed.category) &&
        teams.some((t) => t.id === raw.mixed.teamId)
      ) {
        mixed = { category: raw.mixed.category, teamId: raw.mixed.teamId };
      }
    }

    const roundObj = getRound(activeRoundId) ?? ROUNDS[0];
    const defaultTimer = defaultTimerForRound(roundObj);
    let timer = defaultTimer;
    if (raw.timer && typeof raw.timer === "object") {
      const total = clampInt(raw.timer.total, 1, 3600, defaultTimer.total);
      const remaining = clampInt(raw.timer.remaining, 0, total, total);
      timer = { total, remaining, running: false, endsAt: null };
    }

    const log = Array.isArray(raw.log)
      ? raw.log
          .filter((entry) => !!entry && typeof entry === "object" && typeof entry.label === "string")
          .slice(-60)
          .map((entry) => ({
            id: typeof entry.id === "string" ? entry.id : uid(),
            at: typeof entry.at === "number" ? entry.at : Date.now(),
            teamId: typeof entry.teamId === "string" ? entry.teamId : null,
            delta: typeof entry.delta === "number" ? entry.delta : 0,
            label: entry.label,
            roundId: typeof entry.roundId === "string" ? entry.roundId : null,
            questionId: typeof entry.questionId === "string" ? entry.questionId : null,
            note: typeof entry.note === "string" ? entry.note : undefined,
          }))
      : [];

    return {
      teams,
      activeRoundId: rapid ? "rapid" : activeRoundId,
      activeTeamId,
      directions,
      memberIndex,
      usedQuestionIds,
      usedRapidSetIds,
      activeQuestion: rapid ? null : activeQuestion,
      rapid,
      mixed,
      timer,
      sound: typeof raw.sound === "boolean" ? raw.sound : true,
      log,
    };
  }

  function appendLog(session, entry) {
    return {
      ...session,
      log: [...session.log, { ...entry, id: uid(), at: Date.now() }].slice(-60),
    };
  }

  function resolveActiveQuestion(session, round, active, outcome, teamId, delta, label) {
    const question = getQuestion(active.questionId);
    const usedQuestionIds = addUnique(session.usedQuestionIds, active.questionId);

    let next = {
      ...session,
      teams: session.teams.map((t) => (t.id === teamId ? { ...t, score: t.score + delta } : t)),
      usedQuestionIds,
      activeQuestion: {
        ...active,
        revealed: true,
        resolved: true,
        outcome,
      },
      timer: stopTimer(session.timer),
    };

    next = appendLog(next, {
      teamId,
      delta,
      label,
      roundId: round.id,
      questionId: active.questionId,
    });

    if (round.kind === "mixed") {
      const cat = question?.category;
      const catQuestions = round.questions.filter((q) => q.category === cat);
      if (catQuestions.filter((q) => usedQuestionIds.includes(q.id)).length >= catQuestions.length) {
        const curTeam = getTeam(session.teams, session.activeTeamId) ?? session.teams[0];
        const nextTeam = stepTeam(session.teams, curTeam.id, getDirection(session, round.id));
        next = { ...next, mixed: null, activeTeamId: nextTeam.id };
      } else if (cat && session.mixed?.category === cat) {
        next = { ...next, mixed: session.mixed };
      }
      return next;
    }

    if (round.kind === "individual") {
      const curTeam = getTeam(next.teams, next.activeTeamId) ?? next.teams[0];
      const curMember = next.memberIndex[curTeam.id] ?? 0;
      if (curMember + 1 < curTeam.members) {
        return {
          ...next,
          memberIndex: { ...next.memberIndex, [curTeam.id]: curMember + 1 },
        };
      }
      const curRound = getRound(next.activeRoundId);
      const nextTeam = stepTeam(
        next.teams,
        curTeam.id,
        curRound ? getDirection(next, curRound.id) : "cw"
      );
      return {
        ...next,
        memberIndex: { ...next.memberIndex, [curTeam.id]: 0 },
        activeTeamId: nextTeam.id,
      };
    }

    if (round.kind === "buzzer") {
      return next;
    }

    const curRound = getRound(next.activeRoundId);
    if (!curRound) return next;
    const curTeam = getTeam(next.teams, next.activeTeamId) ?? next.teams[0];
    const nextTeam = stepTeam(next.teams, curTeam.id, getDirection(next, curRound.id));
    return { ...next, activeTeamId: nextTeam.id };
  }

  function rapidPhase(run) {
    return run?.phase || (run?.finished ? "done" : "live");
  }

  function normalizeRapidVerdicts(run, setObj) {
    const src = Array.isArray(run?.verdicts) ? run.verdicts : [];
    return Array.from({ length: setObj.questions.length }, (_, i) =>
      src[i] === "correct" || src[i] === "wrong" ? src[i] : "pending"
    );
  }

  function beginRapidReview(session, note) {
    const run = session.rapid;
    if (!run || run.finished) return session;
    const setObj = getRapidSet(run.setId);
    if (!setObj) return session;
    const next = {
      ...session,
      rapid: {
        ...run,
        phase: "review",
        finished: false,
        revealed: false,
        verdicts: normalizeRapidVerdicts(run, setObj),
        maxIndex: Math.max(run.maxIndex ?? run.index, run.index),
      },
      usedRapidSetIds: addUnique(session.usedRapidSetIds, run.setId),
      timer: stopTimer(session.timer),
    };
    return appendLog(next, {
      teamId: run.teamId,
      delta: 0,
      label: `${setObj.name} ended · marking answers`,
      roundId: rapidRound.id,
      questionId: null,
      note,
    });
  }

  function awardRapidRun(session) {
    const run = session.rapid;
    if (!run || rapidPhase(run) !== "review") return session;
    const setObj = getRapidSet(run.setId);
    if (!setObj) return session;
    const verdicts = normalizeRapidVerdicts(run, setObj);
    const reached = Math.min(Math.max(run.maxIndex ?? run.index, run.index) + 1, setObj.questions.length);
    if (verdicts.slice(0, reached).includes("pending")) return session;
    const correctCount = verdicts.slice(0, reached).filter((v) => v === "correct").length;
    const marksEach = rapidRound.scoring?.correct ?? 10;
    const delta = correctCount * marksEach;
    const nextTeam = stepTeam(session.teams, run.teamId, getDirection(session, rapidRound.id));
    const next = {
      ...session,
      teams: session.teams.map((t) => (t.id === run.teamId ? { ...t, score: t.score + delta } : t)),
      rapid: {
        ...run,
        phase: "done",
        finished: true,
        revealed: false,
        verdicts,
        correct: correctCount,
        awarded: delta,
      },
      timer: stopTimer(session.timer),
      activeTeamId: nextTeam.id,
    };
    return appendLog(next, {
      teamId: run.teamId,
      delta,
      label: `${setObj.name} · ${correctCount}/${setObj.questions.length} correct`,
      roundId: rapidRound.id,
      questionId: null,
      note: "Rapid Fire marks awarded",
    });
  }

  // ---------- Icons (1:1 match with original SVG paths) ----------
  function svgIcon(paths, size = 16, cls = "") {
    return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"${
      cls ? ` class="${esc(cls)}"` : ""
    }>${paths}</svg>`;
  }

  const Icons = {
    volumeOn: (s, c) =>
      svgIcon(
        `<path d="M11 5 6 9H3v6h3l5 4V5Z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.5 5.5a9 9 0 0 1 0 13"/>`,
        s,
        c
      ),
    volumeOff: (s, c) =>
      svgIcon(`<path d="M11 5 6 9H3v6h3l5 4V5Z"/><path d="m16 9 5 6M21 9l-5 6"/>`, s, c),
    maximize: (s, c) => svgIcon(`<path d="M4 9V4h5M20 15v5h-5M15 4h5v5M9 20H4v-5"/>`, s, c),
    minimize: (s, c) => svgIcon(`<path d="M9 4v5H4M15 20v-5h5M20 9h-5V4M4 15h5v5"/>`, s, c),
    sliders: (s, c) =>
      svgIcon(
        `<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>`,
        s,
        c
      ),
    undo: (s, c) =>
      svgIcon(`<path d="m9 7-5 5 5 5"/><path d="M20 17a7 7 0 0 0-7-7H4"/>`, s, c),
    reset: (s, c) =>
      svgIcon(`<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>`, s, c),
    lock: (s, c) =>
      svgIcon(
        `<rect x="4.5" y="10" width="15" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/><path d="M12 14v2"/>`,
        s,
        c
      ),
    check: (s, c) => svgIcon(`<path d="m5 12 4.5 4.5L19 7"/>`, s, c),
    close: (s, c) => svgIcon(`<path d="M6 6l12 12M18 6 6 18"/>`, s, c),
    play: (s, c) =>
      svgIcon(`<path d="M8 5.5v13l10-6.5-10-6.5Z" fill="currentColor" stroke="none"/>`, s, c),
    pause: (s, c) =>
      svgIcon(
        `<rect x="6.5" y="5.5" width="3.5" height="13" rx="1" fill="currentColor" stroke="none"/><rect x="14" y="5.5" width="3.5" height="13" rx="1" fill="currentColor" stroke="none"/>`,
        s,
        c
      ),
    crown: (s, c) =>
      svgIcon(`<path d="M3 8l4.5 3L12 5l4.5 6L21 8l-2 10H5L3 8Z"/><path d="M5 18h14"/>`, s, c),
    medal: (s, c) =>
      svgIcon(
        `<path d="m9.5 13.5-3-8.5h4L12 9l1.5-4h4l-3 8.5"/><circle cx="12" cy="15" r="4.5"/><circle cx="12" cy="15" r="1.4" fill="currentColor" stroke="none"/>`,
        s,
        c
      ),
    gem: (s, c) =>
      svgIcon(
        `<path d="M6 3h12l4 6-10 13L2 9Z"/><path d="M11 3 8 9l4 13 4-13-3-6"/><path d="M2 9h20"/>`,
        s,
        c
      ),
    users: (s, c) =>
      svgIcon(
        `<circle cx="9" cy="8" r="3"/><path d="M3.5 19a5.5 5.5 0 0 1 11 0"/><path d="M16 5.5a3 3 0 0 1 0 5.5M17.5 14.5A5.5 5.5 0 0 1 20.5 19"/>`,
        s,
        c
      ),
    user: (s, c) =>
      svgIcon(`<circle cx="12" cy="8" r="3.5"/><path d="M5.5 20a6.5 6.5 0 0 1 13 0"/>`, s, c),
    mic: (s, c) =>
      svgIcon(
        `<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3M9 21h6"/>`,
        s,
        c
      ),
    arrowRight: (s, c) => svgIcon(`<path d="M4 12h16M14 6l6 6-6 6"/>`, s, c),
    plus: (s, c) => svgIcon(`<path d="M12 5v14M5 12h14"/>`, s, c),
    minus: (s, c) => svgIcon(`<path d="M5 12h14"/>`, s, c),
    pencil: (s, c) =>
      svgIcon(`<path d="m4 20 4.5-1L20 7.5 16.5 4 5 15.5 4 20Z"/><path d="m14.5 6 3.5 3.5"/>`, s, c),
    audio: (s, c) => svgIcon(`<path d="M3 10v4M7 7v10M11 4v16M15 8v8M19 10v4"/>`, s, c),
    image: (s, c) =>
      svgIcon(
        `<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><circle cx="9" cy="10" r="1.5"/><path d="m4 17 5-4 4 3 3-3 4 4"/>`,
        s,
        c
      ),
    paperclip: (s, c) =>
      svgIcon(
        `<path d="M20 11.5 12 19.5a5 5 0 0 1-7-7l8-8a3.5 3.5 0 0 1 5 5l-8 8a2 2 0 0 1-3-3l7-7"/>`,
        s,
        c
      ),
    alert: (s, c) =>
      svgIcon(`<path d="M12 3 2.5 20h19L12 3Z"/><path d="M12 9v5M12 17.5v.01"/>`, s, c),
  };

  // ---------- Style classes ----------
  const FOCUS_RING =
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/60 focus-visible:ring-offset-2 focus-visible:ring-offset-ink";
  const BTN_ICON = cn(
    "inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-panel text-secondary transition-colors hover:border-gold/50 hover:text-gold disabled:cursor-not-allowed disabled:opacity-35",
    FOCUS_RING
  );
const BTN_SECONDARY = cn(
    "inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-white/15 bg-panel px-4 py-2 text-[14px] font-semibold text-ivory transition-colors hover:border-gold/50 hover:text-gold disabled:cursor-not-allowed disabled:opacity-35",
    FOCUS_RING
  );
  const BTN_PRIMARY = cn(
    "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-gold bg-gold px-5 py-2 text-[14px] font-semibold text-snow transition-colors hover:bg-gold-bright disabled:cursor-not-allowed disabled:opacity-35",
    FOCUS_RING
  );
  const BTN_CORRECT = cn(
    "inline-flex min-h-14 items-center justify-center gap-2 rounded-xl border border-correct bg-correct px-4 py-3 text-[16px] font-semibold text-snow transition-colors hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-35",
    FOCUS_RING
  );
  const BTN_PENALTY = cn(
    "inline-flex min-h-14 items-center justify-center gap-2 rounded-xl border-2 border-penalty/70 bg-panel px-4 py-3 text-[16px] font-semibold text-penalty transition-colors hover:bg-penalty hover:text-snow disabled:cursor-not-allowed disabled:opacity-35",
    FOCUS_RING
  );

  // ---------- Web Audio ----------
  let audioCtx = null;

  function ensureAudioCtx() {
    const Ctor = window.AudioContext || window.webkitAudioContext;
    if (!Ctor) return null;
    if (!audioCtx) audioCtx = new Ctor();
    if (audioCtx.state === "suspended") {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  function unlockAudio() {
    try {
      ensureAudioCtx();
    } catch {}
  }

  function playTick() {
    try {
      const ctx = ensureAudioCtx();
      if (!ctx) return;
      const t = ctx.currentTime + 0.005;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "square";
      osc.frequency.setValueAtTime(1800, t);
      gain.gain.setValueAtTime(0.12, t);
      gain.gain.exponentialRampToValueAtTime(1e-4, t + 0.03);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.04);
    } catch {}
  }

  function playBuzzer() {
    try {
      const ctx = ensureAudioCtx();
      if (!ctx) return;
      const t = ctx.currentTime + 0.01;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(1e-4, t);
      gain.gain.exponentialRampToValueAtTime(0.9, t + 0.02);
      gain.gain.setValueAtTime(0.9, t + 1.1);
      gain.gain.exponentialRampToValueAtTime(1e-4, t + 1.2);
      gain.connect(ctx.destination);
      for (const freq of [110, 116]) {
        const osc = ctx.createOscillator();
        osc.type = "sawtooth";
        osc.frequency.setValueAtTime(freq, t);
        osc.connect(gain);
        osc.start(t);
        osc.stop(t + 1.2);
      }
    } catch {}
  }

  // ---------- Store & UI Ephemeral State ----------
  const store = {
    session: createInitialSession(),
    history: [],
  };
  let hydrated = false;
  let saveState = "loading";
  let savedAt = null;
  let saveTimerId = null;
  let timerIntervalId = null;

  // Ephemeral UI state (preserved across renders where appropriate)
  let modal = null; // null | { kind: "setup" } | { kind: "reset" } | { kind: "adjust", teamId } | { kind: "leave-round", roundId } | { kind: "close-question" } | { kind: "rules" }
  let enlargedImage = false;
  let selectedTier = null;
  let selectedOption = null;
  let passPickerFor = null; // questionId whose "pass to team" picker is open
  let rapidTeamId = store.session.activeTeamId;
  let resetConfirmMode = null; // null | "scores" | "new"
  let setupDraft = null; // array of { id, name, members }
  let adjustDraft = null; // { teamId, amount: "5", mode: "add"|"deduct", reason: "" }
  let lastQuestionKey = null;
  const mediaClips = new Map(); // questionId -> { url, name, kind }
  let prevFocusEl = null;
  let leaderboardMarkup = "";

  let prevTimerSnapshot = {
    remaining: store.session.timer.remaining,
    running: store.session.timer.running,
  };

  function checkTimerSound() {
    const prev = prevTimerSnapshot;
    const curr = {
      remaining: store.session.timer.remaining,
      running: store.session.timer.running,
    };
    prevTimerSnapshot = curr;
    if (hydrated && store.session.sound) {
      if (prev.running && !curr.running && curr.remaining === 0) {
        playBuzzer();
      } else if (curr.running && curr.remaining < prev.remaining) {
        playTick();
      }
    }
  }

  function scheduleSave() {
    if (!hydrated) return;
    if (saveTimerId) window.clearTimeout(saveTimerId);
    saveTimerId = window.setTimeout(() => {
      try {
        const payload = { version: 1, session: store.session, history: store.history };
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
        saveState = "saved";
        savedAt = Date.now();
      } catch {
        saveState = "error";
      }
      updateHeaderSaveStatus();
    }, 250);
  }

  function syncTimerLoop() {
    if (store.session.timer.running) {
      if (!timerIntervalId) {
        timerIntervalId = window.setInterval(tickTimer, 250);
      }
    } else if (timerIntervalId) {
      window.clearInterval(timerIntervalId);
      timerIntervalId = null;
    }
  }

  function tickTimer() {
    const t = store.session.timer;
    if (!t.running || t.endsAt === null) return;
    const remaining = Math.max(0, Math.ceil((t.endsAt - Date.now()) / 1000));
    if (remaining === t.remaining) return;

    const nextTimer = {
      ...t,
      remaining,
      running: remaining > 0,
      endsAt: remaining > 0 ? t.endsAt : null,
    };
    const nextSession = { ...store.session, timer: nextTimer };
    const run = nextSession.rapid;

    if (remaining === 0 && run && !run.finished) {
      store.history = [...store.history, store.session].slice(-40);
      store.session = beginRapidReview(nextSession, "Time up");
      checkTimerSound();
      syncTimerLoop();
      scheduleSave();
      renderAll();
      return;
    }

    store.session = nextSession;
    checkTimerSound();
    syncTimerLoop();
    scheduleSave();
    if (!updateTimerInPlace()) {
      renderAll();
    }
  }

  function updateSession(updater, recordHistory = true) {
    const next = updater(store.session);
    if (next === store.session) return;
    if (recordHistory) {
      store.history = [...store.history, store.session].slice(-40);
    }
    store.session = next;
    checkTimerSound();
    syncTimerLoop();
    scheduleSave();
    renderAll();
  }

  // ---------- Actions ----------
  const Actions = {
    openQuestion(questionId) {
      passPickerFor = null;
      updateSession((s) => {
        const round = getRound(s.activeRoundId);
        const q = getQuestion(questionId);
        if (!round || !q || isQuestionUsed(s, questionId) || (s.rapid && !s.rapid.finished)) {
          return s;
        }
        const mixed =
          round.kind === "mixed" && q.category
            ? s.mixed?.category === q.category
              ? s.mixed
              : { teamId: s.activeTeamId, category: q.category }
            : s.mixed;
        return {
          ...s,
          mixed,
          activeQuestion: {
            roundId: round.id,
            questionId,
            passIndex: 0,
            passChain: [],
            revealed: false,
            resolved: false,
            outcome: null,
            answeringTeamId: round.kind === "buzzer" ? null : s.activeTeamId,
            support: false,
            buzzPhase: "window",
          },
          timer: defaultTimerForRound(round),
        };
      });
    },

    closeQuestion() {
      enlargedImage = false;
      passPickerFor = null;
      updateSession((s) => {
        const round = getRound(s.activeRoundId);
        return {
          ...s,
          activeQuestion: null,
          timer: round ? defaultTimerForRound(round) : s.timer,
        };
      });
    },

    revealAnswer() {
      updateSession((s) => {
        const aq = s.activeQuestion;
        if (!aq || aq.revealed) return s;
        return { ...s, activeQuestion: { ...aq, revealed: true } };
      });
    },

    scoreCorrect() {
      passPickerFor = null;
      updateSession((s) => {
        const round = getRound(s.activeQuestion?.roundId ?? "");
        const aq = s.activeQuestion;
        if (!round || !aq || aq.resolved) return s;
        const team = getAnsweringTeam(s, round);
        const q = getQuestion(aq.questionId);
        if (!team || !q) return s;
        let pts = q.marks ?? round.scoring.correct;
        if (round.scoring.transferable && aq.passIndex > 0) {
          pts = round.scoring.pass ?? round.scoring.correct;
        }
        let label = `Correct · +${pts}`;
        if (round.kind === "buzzer") label = `Buzzer correct · +${pts}`;
        else if (round.scoring.transferable && aq.passIndex > 0) {
          label = `Passed answer · +${pts}`;
        }
        return resolveActiveQuestion(s, round, aq, "correct", team.id, pts, label);
      });
    },

    scoreWrong() {
      const current = store.session;
      const currentRound = getRound(current.activeQuestion?.roundId ?? "");
      const currentAq = current.activeQuestion;
      if (
        currentRound &&
        currentAq &&
        !currentAq.resolved &&
        currentRound.scoring.transferable &&
        currentAq.passIndex < 3
      ) {
        passPickerFor = passPickerFor === currentAq.questionId ? null : currentAq.questionId;
        renderAll();
        return;
      }
      passPickerFor = null;
      updateSession((s) => {
        const round = getRound(s.activeQuestion?.roundId ?? "");
        const aq = s.activeQuestion;
        if (!round || !aq || aq.resolved) return s;
        const team = getAnsweringTeam(s, round);
        if (!team) return s;

        const q = getQuestion(aq.questionId);
        let delta = 0;
        let outcome = round.scoring.audience ? "audience" : "wrong";
        let label = round.scoring.audience ? "Missed · audience" : "Wrong · 0";

        if (round.kind === "gambling") {
          delta = -(q?.penalty ?? round.scoring.penalty ?? 0);
          outcome = "wrong";
          label = `Wrong · −${Math.abs(delta)}`;
        } else if (round.kind === "buzzer") {
          delta = -(q?.penalty ?? round.scoring.penalty ?? 10);
          outcome = "wrong";
          label = `Wrong / no answer · −${Math.abs(delta)}`;
        } else if (round.scoring.transferable) {
          outcome = "audience";
          label = "All teams missed · audience";
        } else if (round.scoring.audience) {
          label = "Missed · to audience";
        }
        return resolveActiveQuestion(s, round, aq, outcome, team.id, delta, label);
      });
    },

    passTo(teamId) {
      passPickerFor = null;
      updateSession((s) => {
        const round = getRound(s.activeQuestion?.roundId ?? "");
        const aq = s.activeQuestion;
        if (!round || !aq || aq.resolved || !round.scoring.transferable) return s;
        const chain = Array.isArray(aq.passChain) ? aq.passChain : [];
        if (chain.length >= 3) return s;
        const nextTeam = getTeam(s.teams, teamId);
        if (!nextTeam) return s;
        const currentTeam = getAnsweringTeam(s, round);
        if (currentTeam && currentTeam.id === nextTeam.id) return s;
        const passChain = [...chain, nextTeam.id];
        const passIndex = passChain.length;
        const duration =
          round.timers?.[Math.min(passIndex, round.timers.length - 1)] ?? 30;
        return appendLog(
          {
            ...s,
            activeQuestion: {
              ...aq,
              passIndex,
              passChain,
              revealed: false,
              support: false,
            },
            timer: { total: duration, remaining: duration, running: false, endsAt: null },
          },
          {
            teamId: nextTeam.id,
            delta: 0,
            label: "Passed · +0",
            roundId: round.id,
            questionId: aq.questionId,
            note: `${currentTeam?.name ?? "Team"} missed → ${nextTeam.name}`,
          }
        );
      });
    },

    noBuzz() {
      updateSession((s) => {
        const round = getRound(s.activeQuestion?.roundId ?? "");
        const aq = s.activeQuestion;
        if (!round || !aq || aq.resolved || round.kind !== "buzzer") return s;
        return resolveActiveQuestion(s, round, aq, "no-buzz", null, 0, "No buzz · no score");
      });
    },

    selectBuzzTeam(teamId) {
      unlockAudio();
      updateSession((s) => {
        const round = getRound(s.activeQuestion?.roundId ?? "");
        const aq = s.activeQuestion;
        if (!round || !aq || aq.resolved || round.kind !== "buzzer") return s;
        if (!s.teams.some((t) => t.id === teamId)) return s;
        if (aq.answeringTeamId === teamId) return s;
        const duration = round.timers[1] ?? 5;
        return {
          ...s,
          activeQuestion: { ...aq, answeringTeamId: teamId, buzzPhase: "answer" },
          timer: {
            total: duration,
            remaining: duration,
            running: true,
            endsAt: Date.now() + duration * 1000,
          },
        };
      });
    },

    selectRound(roundId) {
      selectedTier = null;
      passPickerFor = null;
      updateSession((s) => {
        const round = getRound(roundId);
        if (!round || (s.rapid && !s.rapid.finished)) return s;
        return {
          ...s,
          activeRoundId: round.id,
          activeQuestion: null,
          rapid: s.rapid?.finished ? null : s.rapid,
          timer: defaultTimerForRound(round),
        };
      });
    },

    setDirection(dir) {
      updateSession((s) => ({
        ...s,
        directions: { ...s.directions, [s.activeRoundId]: dir },
      }));
    },

    setActiveTeam(teamId) {
      rapidTeamId = teamId;
      passPickerFor = null;
      updateSession((s) => {
        if (!s.teams.some((t) => t.id === teamId) || (s.rapid && !s.rapid.finished)) return s;
        const aq = s.activeQuestion;
        const round = getRound(s.activeRoundId);
        if (aq && !aq.resolved && round && getAnsweringTeam(s, round)?.id === teamId) return s;
        if (aq && !aq.resolved && round && round.kind !== "buzzer") {
          return {
            ...s,
            activeTeamId: teamId,
            mixed: null,
            activeQuestion: {
              ...aq,
              answeringTeamId: teamId,
              passIndex: 0,
              passChain: [],
              revealed: false,
              support: false,
            },
            timer: defaultTimerForRound(round),
          };
        }
        if (aq || s.activeTeamId !== teamId) {
          return {
            ...s,
            activeTeamId: teamId,
            mixed: s.mixed && s.mixed.teamId !== teamId ? null : s.mixed,
          };
        }
        return s;
      });
    },

    chooseMixedCategory(category) {
      updateSession((s) => {
        const round = getRound(s.activeRoundId);
        if (!round || round.kind !== "mixed") return s;
        if (s.mixed && s.mixed.category !== category) return s;
        const avail = round.questions.filter(
          (q) => q.category === category && !isQuestionUsed(s, q.id)
        );
        if (!avail.length) return s;
        return { ...s, mixed: { teamId: s.activeTeamId, category } };
      });
    },

    setTimerPreset(sec) {
      updateSession(
        (s) => ({
          ...s,
          timer: { total: sec, remaining: sec, running: false, endsAt: null },
        }),
        false
      );
    },

    toggleTimer() {
      unlockAudio();
      updateSession((s) => {
        if (s.rapid?.finished || s.activeQuestion?.resolved) return s;
        const t = s.timer;
        if (t.running) {
          const remaining =
            t.endsAt === null ? t.remaining : Math.max(0, Math.ceil((t.endsAt - Date.now()) / 1000));
          return { ...s, timer: { ...t, remaining, running: false, endsAt: null } };
        }
        const rem = t.remaining <= 0 ? t.total : t.remaining;
        return {
          ...s,
          timer: { ...t, remaining: rem, running: true, endsAt: Date.now() + rem * 1000 },
        };
      }, false);
    },

    resetTimer() {
      updateSession(
        (s) => ({
          ...s,
          timer: { ...s.timer, remaining: s.timer.total, running: false, endsAt: null },
        }),
        false
      );
    },

    adjustScore(teamId, delta, reason) {
      updateSession((s) => {
        const team = s.teams.find((t) => t.id === teamId);
        const rounded = Math.round(delta);
        if (!team || rounded === 0) return s;
        const next = {
          ...s,
          teams: s.teams.map((t) => (t.id === teamId ? { ...t, score: t.score + rounded } : t)),
        };
        return appendLog(next, {
          teamId,
          delta: rounded,
          label: "Manual adjustment",
          roundId: s.activeRoundId,
          questionId: null,
          note: (reason || "").trim() || undefined,
        });
      });
    },

    updateTeams(updated) {
      updateSession((s) => {
        const teams = s.teams.map((t, idx) => {
          const match = updated.find((u) => u.id === t.id);
          return match
            ? {
                ...t,
                name: TEAM_NAMES[idx] ?? t.name,
                members: Math.min(12, Math.max(1, Math.round(match.members))),
              }
            : t;
        });
        const memberIndex = { ...s.memberIndex };
        for (const t of teams) {
          memberIndex[t.id] = Math.min(memberIndex[t.id] ?? 0, t.members - 1);
        }
        return { ...s, teams, memberIndex };
      });
    },

    resetScores() {
      updateSession((s) => {
        const next = {
          ...s,
          teams: s.teams.map((t) => ({ ...t, score: 0 })),
        };
        return appendLog(next, {
          teamId: null,
          delta: 0,
          label: "All scores reset",
          roundId: s.activeRoundId,
          questionId: null,
          note: "Question progress kept",
        });
      });
    },

    newSession() {
      selectedTier = null;
      selectedOption = null;
      enlargedImage = false;
      updateSession((s) => ({
        ...createInitialSession(),
        sound: s.sound,
      }));
    },

    undo() {
      if (!store.history.length) return;
      const last = store.history[store.history.length - 1];
      store.history = store.history.slice(0, -1);
      store.session = { ...last, sound: store.session.sound, timer: stopTimer(last.timer) };
      checkTimerSound();
      syncTimerLoop();
      scheduleSave();
      renderAll();
    },

    toggleSound() {
      const turningOn = !store.session.sound;
      try { window.localStorage.setItem(SOUND_KEY, String(turningOn)); } catch {}
      updateSession((s) => ({ ...s, sound: !s.sound }), false);
      if (turningOn) {
        unlockAudio();
        playTick();
      }
    },

    startRapid(setId, teamId) {
      rapidTeamId = teamId;
      updateSession((s) => {
        if (s.rapid && !s.rapid.finished) return s;
        const setObj = getRapidSet(setId);
        if (!setObj || s.usedRapidSetIds.includes(setId) || !s.teams.some((t) => t.id === teamId)) {
          return s;
        }
        const run = {
          teamId,
          setId,
          index: 0,
          correct: 0,
          revealed: false,
          phase: "live",
          finished: false,
          verdicts: Array.from({ length: setObj.questions.length }, () => "pending"),
          maxIndex: 0,
          awarded: 0,
          startedAt: Date.now(),
        };
        return appendLog(
          {
            ...s,
            activeRoundId: rapidRound.id,
            activeTeamId: teamId,
            rapid: run,
            activeQuestion: null,
            timer: { total: 60, remaining: 60, running: false, endsAt: null },
          },
          {
            teamId,
            delta: 0,
            label: `${setObj.name} started`,
            roundId: rapidRound.id,
            questionId: null,
          }
        );
      });
    },

    rapidReveal() {
      updateSession((s) => {
        const run = s.rapid;
        if (!run || run.finished || rapidPhase(run) !== "live" || run.revealed) return s;
        return { ...s, rapid: { ...run, revealed: true } };
      });
    },

    rapidNext() {
      updateSession((s) => {
        const run = s.rapid;
        const setObj = run && !run.finished ? getRapidSet(run.setId) : null;
        if (!run || !setObj || rapidPhase(run) !== "live" || run.index >= setObj.questions.length - 1) return s;
        const nextIndex = run.index + 1;
        return {
          ...s,
          rapid: { ...run, index: nextIndex, maxIndex: Math.max(run.maxIndex ?? run.index, nextIndex), revealed: false },
        };
      });
    },

    rapidPrevious() {
      updateSession((s) => {
        const run = s.rapid;
        if (!run || run.finished || rapidPhase(run) !== "live" || run.index === 0) return s;
        return { ...s, rapid: { ...run, index: run.index - 1, revealed: false } };
      });
    },

    finishRapid(note = "Ended by coordinator") {
      updateSession((s) => beginRapidReview(s, note));
    },

    rapidVerdict(index, verdict) {
      updateSession((s) => {
        const run = s.rapid;
        if (!run || rapidPhase(run) !== "review") return s;
        const setObj = getRapidSet(run.setId);
        if (!setObj || !Number.isInteger(index) || index < 0 || index >= setObj.questions.length) return s;
        const reached = Math.min(Math.max(run.maxIndex ?? run.index, run.index) + 1, setObj.questions.length);
        if (index >= reached) return s;
        const verdicts = normalizeRapidVerdicts(run, setObj);
        verdicts[index] = verdicts[index] === verdict ? "pending" : verdict;
        return { ...s, rapid: { ...run, verdicts } };
      });
    },

    rapidMarkAll() {
      updateSession((s) => {
        const run = s.rapid;
        if (!run || rapidPhase(run) !== "review") return s;
        const setObj = getRapidSet(run.setId);
        if (!setObj) return s;
        const reached = Math.min(Math.max(run.maxIndex ?? run.index, run.index) + 1, setObj.questions.length);
        const verdicts = normalizeRapidVerdicts(run, setObj).map((v, i) => (i < reached ? "correct" : v));
        return { ...s, rapid: { ...run, verdicts } };
      });
    },

    rapidClearVerdicts() {
      updateSession((s) => {
        const run = s.rapid;
        if (!run || rapidPhase(run) !== "review") return s;
        const setObj = getRapidSet(run.setId);
        if (!setObj) return s;
        return { ...s, rapid: { ...run, verdicts: normalizeRapidVerdicts(run, setObj).map(() => "pending") } };
      });
    },

    rapidAward() {
      updateSession((s) => awardRapidRun(s));
    },

    closeRapid() {
      updateSession((s) =>
        s.rapid?.finished ? { ...s, rapid: null, timer: defaultTimerForRound(rapidRound) } : s
      );
    },
  };

  // ---------- Modal helpers ----------
  function openModal(nextModal) {
    if (!modal) prevFocusEl = document.activeElement;
    resetConfirmMode = null;
    if (nextModal.kind === "setup") {
      setupDraft = store.session.teams.map((t) => ({ id: t.id, name: t.name, members: t.members }));
    } else if (nextModal.kind === "adjust") {
      adjustDraft = { teamId: nextModal.teamId, amount: "5", mode: "add", reason: "" };
    }
    modal = nextModal;
    renderModal();
  }

  function closeModal() {
    if (!modal) return;
    modal = null;
    resetConfirmMode = null;
    setupDraft = null;
    adjustDraft = null;
    renderModal();
    if (prevFocusEl && typeof prevFocusEl.focus === "function") {
      prevFocusEl.focus();
    }
    prevFocusEl = null;
  }

  // ---------- Rendering Components ----------
  function getHeaderStatusText() {
    if (saveState === "loading") return "Loading";
    if (saveState === "error") return "Not saved";
    if (savedAt) {
      const formatted = new Intl.DateTimeFormat("en-GB", {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: false,
      }).format(savedAt);
      return `Saved ${formatted}`;
    }
    return "Saved";
  }

  function updateHeaderSaveStatus() {
    const el = document.getElementById("header-save-status");
    if (!el) return;
    const text = getHeaderStatusText();
    const dotColor =
      saveState === "error" ? "bg-penalty" : saveState === "loading" ? "bg-snow/50" : "bg-sun";
    el.setAttribute("aria-label", text);
    el.setAttribute("title", text);
    el.innerHTML = `<span class="h-1.5 w-1.5 rounded-full ${dotColor}"></span><span class="truncate">${esc(text)}</span>`;
  }

  function renderHeader() {
    const s = store.session;
    const undoCount = store.history.length;
    const isFs = !!document.fullscreenElement;
    const statusText = getHeaderStatusText();
    const dotColor =
      saveState === "error" ? "bg-penalty" : saveState === "loading" ? "bg-snow/50" : "bg-sun";

    if (isLeaderboard) {
      document.getElementById("header-slot").innerHTML = `
        <header class="desk-head">
          <a class="school-name" href="index.html"><img src="pics/logo.jpg" alt="Fluorescent Secondary School"><h1>Quiz Mania</h1><span>2083</span></a>
          <a class="leaderboard-back" href="quiz.html">Back to quiz</a>
          <div class="host-tools"><button type="button" data-action="toggle-fullscreen" aria-label="Fullscreen" aria-pressed="${isFs}">${isFs ? Icons.minimize(18) : Icons.maximize(18)}</button></div>
        </header>`;
      return;
    }
    document.getElementById("header-slot").innerHTML = `
      <header class="desk-head">
        <a class="school-name" href="index.html" aria-label="Quiz Mania main menu">
          <img src="pics/logo.jpg" alt="Fluorescent Secondary School">
          <h1>Quiz Mania</h1><span>2083</span>
        </a>
        <div id="header-save-status" role="status" title="${esc(statusText)}">
          <span class="h-1.5 w-1.5 rounded-full ${dotColor}"></span>
          <span>${esc(statusText)}</span>
        </div>
        <div class="host-tools" role="group" aria-label="Quiz controls">
          <button type="button" data-action="undo" ${undoCount ? '' : 'disabled'} aria-label="Undo last action" title="Undo (${undoCount}) · U">${Icons.undo(18)}</button>
          <button type="button" data-action="toggle-sound" aria-pressed="${s.sound}" aria-label="Alert sound" title="${s.sound ? 'Mute' : 'Enable'} alert sound">
            ${s.sound ? Icons.volumeOn(18) : Icons.volumeOff(18)}
          </button>
          <button type="button" data-action="toggle-fullscreen" aria-pressed="${isFs}" aria-label="Fullscreen" title="${isFs ? 'Leave fullscreen' : 'Fullscreen'}">
            ${isFs ? Icons.minimize(18) : Icons.maximize(18)}
          </button>
        </div>
        <a class="leaderboard-link" href="leaderboard.html" target="_blank" rel="noopener" aria-label="Open leaderboard in a new tab">${Icons.crown(18)}<span>Leaderboard</span></a>
        <div class="host-tools" role="group" aria-label="Session settings">
          <button type="button" data-action="open-setup" aria-label="Team setup" title="Team setup">${Icons.users(18)}<span>Teams</span></button>
          <button type="button" data-action="open-reset" aria-label="Reset session" title="Reset session">${Icons.reset(17)}<span>Reset</span></button>
        </div>
      </header>
    `;
  }

  function renderScoreboard(micTeamId) {
    const session = store.session;
    const micLocked = session.rapid && !session.rapid.finished;
    const round = getRound(session.activeRoundId);
    const choosingBuzz = round.kind === "buzzer" && session.activeQuestion && !session.activeQuestion.resolved;
    document.getElementById("scoreboard-slot").innerHTML = `
      <section class="team-picker" aria-labelledby="team-picker-title">
        <div class="team-picker-heading">
          <h2 id="team-picker-title">${choosingBuzz ? "Who buzzed first?" : "Choose team"}</h2>
          ${micLocked ? '<span>Finish the current set to change teams</span>' : ''}
        </div>
        <div class="team-choices" role="group" aria-label="${choosingBuzz ? 'Buzzer team' : 'Team on the mic'}">
          ${session.teams.map((team, index) => {
            const onMic = team.id === micTeamId;
            return `<article class="team-choice${onMic ? ' is-selected' : ''}" style="--team:${TEAM_COLORS[index]}">
              <button class="choose-team" type="button" data-action="${choosingBuzz ? 'select-buzz-team' : 'set-mic'}" data-team-id="${esc(team.id)}" aria-pressed="${onMic}" aria-label="${choosingBuzz ? 'Select' : 'Put'} ${esc(team.name)}${choosingBuzz ? ' as buzzer team' : ' on the mic'}" ${micLocked ? 'disabled' : ''}>
                ${ART ? ART.teamMascot(index, 58) : ''}
                <span class="team-choice-copy"><strong>${esc(team.name)}</strong><span class="team-choice-status">${onMic ? `${Icons.mic(14)}On the mic` : 'Choose team'}</span></span>
                <span class="team-choice-check" aria-hidden="true">${Icons.check(18)}</span>
              </button>
              <button class="team-score-edit" type="button" data-action="adjust-team" data-team-id="${esc(team.id)}" aria-label="Adjust ${esc(team.name)} score, ${team.score} points" title="Adjust score"><span>${team.score} <small>pts</small></span>${Icons.pencil(13)}</button>
            </article>`;
          }).join('')}
        </div>
      </section>`;
  }

  function renderLeaderboard() {
    const session = store.session;
    const sorted = [...session.teams].sort((a, b) => b.score - a.score);
    const used = session.usedQuestionIds.length + session.usedRapidSetIds.length * 10;
    const tied = sorted.filter(team => team.score === sorted[0].score).length > 1;
    const allEqual = sorted.every(team => team.score === sorted[0].score);
    const complete = (!session.rapid || session.rapid.finished) && ROUNDS.every(round => {
      const progress = getRoundProgress(session, round);
      return progress.used === progress.total;
    });
    const round = getRound(session.activeRoundId);
    const markup = `
      <section class="leaderboard" aria-labelledby="leaderboard-title">
        <div class="leaderboard-intro">
          <div><h2 id="leaderboard-title">Leaderboard</h2><p>${complete ? 'Final scores' : `${esc(round.name)} · ${used} of ${TOTAL_QUESTIONS} questions used`}</p></div>
          <img src="pics/bird.svg" width="400" height="410" alt="" aria-hidden="true">
        </div>
        <ol class="leaderboard-standings" aria-label="Team rankings" aria-live="polite" aria-atomic="true">
          ${sorted.map((team, index) => {
            const rank = sorted.findIndex(entry => entry.score === team.score) + 1;
            const teamIndex = session.teams.indexOf(team);
            const leading = rank === 1 && !allEqual;
            return `<li class="leaderboard-row${leading ? ' is-leading' : ''}" style="--team:${TEAM_COLORS[teamIndex]}">
              <span class="leaderboard-rank"><span class="sr-only">Rank </span>${rank}</span>
              ${ART ? ART.teamMascot(teamIndex, 80) : ''}
              <div class="leaderboard-team"><h3>${esc(team.name)}</h3>${leading ? `<span>${Icons.crown(16)}${tied ? 'Joint leaders' : complete ? 'Quiz champions' : 'In the lead'}</span>` : ''}</div>
              <div class="leaderboard-points"><strong>${team.score}</strong><span>points</span></div>
            </li>`;
          }).join('')}
        </ol>
      </section>`;
    if (markup !== leaderboardMarkup) {
      document.getElementById("main-stage").innerHTML = markup;
      leaderboardMarkup = markup;
    }
  }

  function roundLinks() {
    return ROUNDS.map((round, index) => {
      const { used, total } = getRoundProgress(store.session, round);
      const current = round.id === store.session.activeRoundId;
      return `
        <button type="button" data-action="select-round" data-round-id="${esc(round.id)}" ${current ? 'aria-current="step"' : ''}>
          <span>${String(index + 1).padStart(2, '0')}</span>
          <strong>${esc(round.name.replace(/ Round$/, ''))}</strong>
          <span>${used === total ? Icons.check(15) : ''}${used}/${total}</span>
        </button>
      `;
    });
  }

  function roundIndex() {
    const links = roundLinks();
    const groups = [];
    for (let start = 0; start < links.length; start += 4) {
      const group = links.slice(start, start + 4);
      groups.push(`<div class="round-group">${group.join('')}</div>`);
    }
    return `<nav class="round-index" aria-label="All rounds">${groups.join('')}</nav>`;
  }

  function turnOrder(round) {
    const session = store.session;
    const direction = getDirection(session, round.id);
    return `
      <div class="directions" role="group" aria-label="Turn direction">
        ${['cw', 'ccw'].map(value => `
          <button type="button" data-action="set-direction" data-dir="${value}" aria-pressed="${direction === value}">
            ${value === 'cw' ? 'Clockwise' : 'Anticlockwise'}
          </button>`).join('')}
      </div>
      <ol class="turn-list">
        ${session.teams.map((entry, index) => {
          const team = offsetTeam(session.teams, session.activeTeamId, index, direction);
          const teamIndex = session.teams.indexOf(team);
          const member = (session.memberIndex[team.id] ?? 0) + 1;
          return `<li>
            <span>${String(index + 1).padStart(2, '0')}</span>
            ${ART ? ART.teamMascot(teamIndex, 40) : ''}
            <strong>${esc(team.name)}</strong>
            ${round.kind === 'individual' ? `Member ${member}/${team.members}` : ''}
            ${index === 0 ? Icons.mic(18) : ''}
          </li>`;
        }).join('')}
      </ol>
    `;
  }

  function renderTimerHtml(timer, presets, label, disabled = false) {
    const low = timer.remaining <= 5;
    const zero = timer.remaining === 0;
    const pct = timer.total > 0 ? (timer.remaining / timer.total) * 100 : 0;
    const uniquePresets = Array.from(new Set(presets));
    const formatted = formatTime(timer.remaining);

    return `
      <div data-timer-box class="${cn(
        "border-2 px-5 py-4 transition-colors",
        zero ? "border-penalty bg-penalty/[0.06]" : timer.running ? "border-gold bg-panel" : "border-ivory bg-panel"
      )}">
        <div class="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
          <div class="min-w-[160px]">
            <span class="flex items-center gap-1.5">${ART ? ART.timerFriend(28) : ""}<span class="eyebrow">${esc(label)}</span></span>
            <div data-timer-readout role="timer" aria-label="${esc(label)}: ${formatted} remaining" class="${cn(
              "mt-1 font-display text-[clamp(4rem,7vw,6.5rem)] font-extrabold leading-[0.85] tabular-nums",
              low ? "text-penalty" : "text-gold"
            )}">${formatted}</div>
          </div>
          <div class="flex items-center gap-2">
            <button type="button" data-action="timer-toggle" ${disabled ? "disabled" : ""} class="${cn(
              "inline-flex min-h-10 items-center gap-2 rounded-lg border px-4 text-[13px] font-medium transition-colors",
              timer.running
                ? "border-white/10 bg-white/[0.04] text-ivory hover:border-white/25 hover:bg-white/[0.07]"
                : "border-gold bg-gold text-snow hover:bg-gold-bright",
              "disabled:cursor-not-allowed disabled:opacity-35",
              FOCUS_RING
            )}" aria-label="${timer.running ? "Pause clock (Space)" : "Start clock (Space)"}">
              ${timer.running ? Icons.pause(14) : Icons.play(14)}
              <span>${timer.running ? "Pause" : "Start"}</span>
              <kbd class="ml-1 hidden rounded border border-ink/25 px-1.5 py-0.5 font-mono text-[10px] font-normal opacity-60 sm:inline">Space</kbd>
            </button>
            <button type="button" data-action="timer-reset" class="${BTN_ICON}" ${disabled ? "disabled" : ""} aria-label="Reset clock" title="Reset clock">
              ${Icons.reset(15)}
            </button>
          </div>
        </div>
        <div class="mt-4 h-3 overflow-hidden bg-white/[0.1]">
          <div data-timer-bar class="${cn(
            "h-full transition-[width] duration-300 ease-linear",
            low ? "bg-penalty" : timer.running ? "bg-sun" : "bg-sun/50"
          )}" style="width:${pct}%"></div>
        </div>
        ${
          uniquePresets.length > 1
            ? `<div class="mt-3 flex flex-wrap items-center gap-1.5">
                <span class="mr-1 text-[11px] text-muted">Presets</span>
                ${uniquePresets
                  .map(
                    (sec) => `
                    <button type="button" data-action="timer-preset" data-sec="${sec}" ${disabled ? "disabled" : ""} aria-pressed="${
                      timer.total === sec
                    }" class="${cn(
                      "h-8 rounded-lg border px-2.5 text-[12px] font-bold tabular-nums transition-colors",
                      timer.total === sec
                        ? "border-gold bg-gold text-snow"
                        : "border-white/15 text-muted hover:border-gold hover:text-gold",
                      "disabled:cursor-not-allowed disabled:opacity-35",
                      FOCUS_RING
                    )}">${sec}s</button>
                  `
                  )
                  .join("")}
              </div>`
            : ""
        }
      </div>
    `;
  }

  function updateTimerInPlace() {
    const box = document.querySelector("[data-timer-box]");
    const readout = document.querySelector("[data-timer-readout]");
    const bar = document.querySelector("[data-timer-bar]");
    if (!box || !readout || !bar) return false;

    const t = store.session.timer;
    const low = t.remaining <= 5;
    const zero = t.remaining === 0;
    const pct = t.total > 0 ? (t.remaining / t.total) * 100 : 0;
    const formatted = formatTime(t.remaining);

    box.className = cn(
      "border-2 px-5 py-4 transition-colors",
      zero ? "border-penalty bg-penalty/[0.06]" : t.running ? "border-gold bg-panel" : "border-ivory bg-panel"
    );
    readout.className = cn(
      "mt-1 font-display text-[clamp(4rem,7vw,6.5rem)] font-extrabold leading-[0.85] tabular-nums",
      low ? "text-penalty" : "text-gold"
    );
    readout.textContent = formatted;
    bar.className = cn(
      "h-full transition-[width] duration-300 ease-linear",
      low ? "bg-penalty" : t.running ? "bg-sun" : "bg-sun/50"
    );
    bar.style.width = `${pct}%`;

    if (zero) {
      // Update toggle button icon/label when timer reaches 0 and stops
      const toggleBtn = box.querySelector('[data-action="timer-toggle"]');
      if (toggleBtn) {
        toggleBtn.className = cn(
          "inline-flex min-h-10 items-center gap-2 rounded-lg border px-4 text-[13px] font-medium transition-colors",
          "border-gold bg-gold text-snow hover:bg-gold-bright",
          "disabled:cursor-not-allowed disabled:opacity-35",
          FOCUS_RING
        );
        toggleBtn.setAttribute("aria-label", "Start clock (Space)");
        toggleBtn.innerHTML = `${Icons.play(14)}<span>Start</span><kbd class="ml-1 hidden rounded border border-ink/25 px-1.5 py-0.5 font-mono text-[10px] font-normal opacity-60 sm:inline">Space</kbd>`;
      }
    }
    return true;
  }

  function renderNumberTile(numStr, used, qId, sublabel = "", accent = "") {
    return `
      <button type="button" data-action="open-question" data-question-id="${esc(qId)}" ${
        used ? "disabled" : ""
      } aria-label="Question ${esc(numStr)}${used ? ", already used" : ", available"}" class="${cn(
      "group relative flex min-h-24 flex-col items-center justify-center border-2 px-2 py-3 transition-colors",
      used
        ? "cursor-not-allowed border-dashed border-white/25 bg-transparent text-muted opacity-60"
        : "border-gold bg-panel text-gold hover:bg-gold hover:text-snow",
      FOCUS_RING
    )}"${!used && accent ? ` style="border-color:${accent}33"` : ""}>
        <span class="font-display text-[48px] font-bold leading-none tabular-nums">${esc(numStr)}</span>
        ${!used && ART ? `<span class="tile-spark">${ART.sparkle(14)}</span>` : ""}
        ${
          used
            ? `<span class="mt-1.5 flex items-center gap-1 text-[11px] text-muted">${Icons.check(11)} Used</span>`
            : sublabel
            ? `<span class="mt-1.5 text-[11px] font-semibold tabular-nums opacity-70">${esc(sublabel)}</span>`
            : ""
        }
      </button>
    `;
  }

  function renderQuestionBank(round) {
    const s = store.session;
    if (round.kind === "mixed") {
      const cat = s.mixed?.category ?? null;
      const catTeam = s.teams.find((t) => t.id === s.mixed?.teamId);
      const catQs = cat ? round.questions.filter((q) => q.category === cat) : [];

      return `
        <div class="space-y-4">
          ${
            cat
              ? `<div class="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/8 bg-white/[0.03] px-4 py-2.5">
                  <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span class="text-[12px] text-muted">Category</span>
                    <span class="text-[13px] font-medium text-ivory">${esc(cat)}</span>
                    <span class="text-[12px] text-muted">· ${esc(catTeam?.name ?? "Team")} stays until all four are asked</span>
                  </div>
                  <span class="font-mono text-[11px] tabular-nums text-secondary">${
                    catQs.filter((q) => s.usedQuestionIds.includes(q.id)).length
                  }/4</span>
                </div>`
              : `<p class="text-[13px] leading-relaxed text-secondary">The active team picks one category. Ask all four questions in it before the turn moves on.</p>`
          }
          <div class="grid grid-cols-2 gap-2.5 lg:grid-cols-3">
            ${MIXED_CATEGORIES.map((cName) => {
              const qs = round.questions.filter((q) => q.category === cName);
              const asked = qs.filter((q) => s.usedQuestionIds.includes(q.id)).length;
              const allDone = asked >= qs.length;
              const disabled = !!(cat && cat !== cName) || allDone;
              const active = cat === cName;
              return `
                <button type="button" data-action="choose-category" data-category="${esc(cName)}" ${
                  disabled ? "disabled" : ""
                } aria-pressed="${active}" class="${cn(
                "group min-h-[78px] rounded-lg border px-3.5 py-3 text-left transition-colors",
                active
                  ? "border-white/20 bg-white/[0.055]"
                  : "border-white/8 bg-white/[0.02] hover:border-white/20 hover:bg-white/[0.04]",
                disabled && "cursor-not-allowed opacity-35",
                FOCUS_RING
              )}">
                  <span class="flex items-center justify-between gap-2">
                    <span class="text-[13px] font-medium leading-snug text-ivory">${esc(cName)}</span>
                    ${allDone ? Icons.check(12, "shrink-0 text-correct") : ""}
                  </span>
                  <span class="mt-1 flex items-center justify-between gap-2 text-[11px] text-muted">
                    <span>${asked}/4 asked</span>
                    ${disabled && !allDone ? Icons.lock(12) : `<span>${allDone ? "Done" : "Choose"}</span>`}
                  </span>
                  <span class="mt-2 block h-[2px] overflow-hidden rounded bg-white/6">
                    <span class="${cn(
                      "block h-full",
                      active ? "bg-gold" : allDone ? "bg-correct/60" : "bg-white/20"
                    )}" style="width:${(asked / 4) * 100}%"></span>
                  </span>
                </button>
              `;
            }).join("")}
          </div>
          ${
            cat
              ? `<div class="rounded-xl border border-white/6 bg-white/[0.02] p-4">
                  <div class="mb-3 flex items-center justify-between gap-2">
                    <span class="text-[12px] font-medium text-secondary">${esc(cat)} questions</span>
                    <span class="font-mono text-[11px] tabular-nums text-muted">${
                      catQs.length - catQs.filter((q) => s.usedQuestionIds.includes(q.id)).length
                    } left</span>
                  </div>
                  <div class="grid grid-cols-4 gap-2">
                    ${catQs
                      .map((q, idx) =>
                        renderNumberTile(
                          String(idx + 1).padStart(2, "0"),
                          s.usedQuestionIds.includes(q.id),
                          q.id
                        )
                      )
                      .join("")}
                  </div>
                </div>`
              : ""
          }
        </div>
      `;
    }

    if (round.kind === "gambling") {
      return `
        <div class="space-y-4">
          <div>
            <div class="mb-2 flex flex-wrap items-center justify-between gap-2">
              <h4 class="text-[12px] font-medium text-secondary">Choose a tier</h4>
              <span class="text-[11px] text-muted">Low → high stakes</span>
            </div>
            <div class="grid gap-2.5 sm:grid-cols-3">
              ${gamblingTiers(round)
                .map((tier) => {
                  const qs = round.questions.filter((q) => q.tier === tier);
                  const asked = qs.filter((q) => s.usedQuestionIds.includes(q.id)).length;
                  const done = qs.length > 0 && asked >= qs.length;
                  const selected = selectedTier === tier;
                  const sample = qs[0];
                  const color = TIER_COLORS[tier] ?? "#1aa3e8";
                  return `
                    <button type="button" data-action="select-tier" data-tier="${tier}" ${
                      done ? "disabled" : ""
                    } aria-pressed="${selected}" aria-label="${tier}, ${TIER_RISK[tier] ?? ""}, plus ${sample?.marks ?? 0} marks for a correct answer, minus ${sample?.penalty ?? 0} for a wrong one" class="${cn(
                    "group min-h-[104px] rounded-lg border px-3.5 py-3 text-left transition-colors",
                    selected
                      ? "bg-white/[0.055]"
                      : "border-white/8 bg-white/[0.02] hover:border-white/20 hover:bg-white/[0.04]",
                    done && "cursor-not-allowed opacity-35",
                    FOCUS_RING
                  )}"${
                    selected
                      ? ` style="border-color:${color};background-color:${color}14"`
                      : ""
                  }>
                      <span class="flex items-center justify-between gap-2">
                        <span class="flex items-center gap-2.5">
                          <span class="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border" style="color:${color};border-color:${color}55;background-color:${color}14">${tierIcon(tier, 18)}</span>
                          <span class="text-[13px] font-semibold text-ivory">${tier}</span>
                        </span>
                        ${done ? Icons.check(12, "shrink-0 text-correct") : `<span class="text-[11px] text-muted">${TIER_RISK[tier] ?? ""}</span>`}
                      </span>
                      <span class="mt-2 flex items-center justify-between gap-2 font-mono text-[12px] tabular-nums">
                        <span class="text-secondary">${asked}/${qs.length} asked</span>
                        <span><span class="text-correct">+${sample?.marks ?? 0}</span> <span class="text-muted">correct</span> <span class="text-muted">·</span> <span class="text-penalty">−${sample?.penalty ?? 0}</span> <span class="text-muted">wrong</span></span>
                      </span>
                      <span class="mt-2 block h-[2px] overflow-hidden rounded bg-white/6">
                        <span class="${cn("block h-full", done && "bg-correct/60")}"${!done ? ` style="width:${qs.length ? (asked / qs.length) * 100 : 0}%;background-color:${selected ? color : "rgba(255,255,255,0.2)"}"` : ` style="width:${qs.length ? (asked / qs.length) * 100 : 0}%"`}></span>
                      </span>
                    </button>
                  `;
                })
                .join("")}
            </div>
          </div>
          ${
            selectedTier
              ? `<div class="rounded-xl border border-white/6 bg-white/[0.02] p-4">
                  <div class="mb-3 flex items-center justify-between gap-2">
                    <span class="flex items-center gap-2">
                      <span class="inline-flex h-7 w-7 items-center justify-center rounded-md border" style="color:${TIER_COLORS[selectedTier]};border-color:${TIER_COLORS[selectedTier]}55;background-color:${TIER_COLORS[selectedTier]}14">${tierIcon(selectedTier, 16)}</span>
                      <span class="text-[12px] font-semibold" style="color:${TIER_COLORS[selectedTier]}">${selectedTier} questions</span>
                    </span>
                    <span class="text-[11px] text-muted">One question per turn</span>
                  </div>
                  <div class="grid grid-cols-4 gap-2">
                    ${round.questions
                      .filter((q) => q.tier === selectedTier)
                      .map((q, idx) =>
                        renderNumberTile(
                          String(idx + 1).padStart(2, "0"),
                          s.usedQuestionIds.includes(q.id),
                          q.id,
                          `+${q.marks ?? 0} / −${q.penalty ?? 0}`,
                          TIER_COLORS[selectedTier]
                        )
                      )
                      .join("")}
                  </div>
                </div>`
              : `<p class="text-[13px] leading-relaxed text-muted">Pick a tier, low to high stakes — Gold, then Diamond, then Platinum — to see its four questions. The team must choose a tier and a question before hearing it.</p>`
          }
        </div>
      `;
    }

    if (round.kind === "rapid") {
      if (!s.teams.some((t) => t.id === rapidTeamId)) rapidTeamId = s.activeTeamId;
      const sets = round.sets ?? [];
      const chosenTeam = s.teams.find((t) => t.id === rapidTeamId);
      return `
        <div class="space-y-4">
          <div>
            <div class="mb-2 flex flex-wrap items-center justify-between gap-2">
              <h4 class="text-[12px] font-medium text-secondary">Team on the clock</h4>
              <span class="text-[11px] text-muted">Each set can be used once</span>
            </div>
            <div class="grid grid-cols-2 gap-2 sm:grid-cols-4">
              ${s.teams
                .map((team, idx) => {
                  const selected = team.id === rapidTeamId;
                  return `
                    <button type="button" data-action="select-rapid-team" data-team-id="${esc(team.id)}" aria-pressed="${selected}" class="${cn(
                    "flex items-center gap-2.5 rounded-lg border px-3 py-2.5 text-left transition-colors",
                    selected
                      ? "border-white/20 bg-white/[0.055]"
                      : "border-white/8 bg-white/[0.02] hover:border-white/20",
                    FOCUS_RING
                  )}">
                      ${ART ? ART.teamMascot(idx, 28) : ''}
                      <span class="min-w-0 flex-1">
                        <span class="block truncate text-[13px] font-medium text-ivory">${esc(team.name)}</span>
                        <span class="block font-mono text-[11px] tabular-nums text-muted">${team.score} pts</span>
                      </span>
                    </button>
                  `;
                })
                .join("")}
            </div>
          </div>
          <div class="grid gap-2.5 sm:grid-cols-2 2xl:grid-cols-4">
            ${sets
              .map((setObj) => {
                const used = s.usedRapidSetIds.includes(setObj.id);
                return `
                  <button type="button" data-action="start-rapid" data-set-id="${esc(setObj.id)}" ${
                    used ? "disabled" : ""
                  } class="${cn(
                  "group relative overflow-hidden rounded-xl border px-4 py-3.5 text-left transition-colors",
                  used
                    ? "cursor-not-allowed border-white/5 opacity-40"
                    : "border-white/8 bg-white/[0.02] hover:border-white/20 hover:bg-white/[0.04]",
                  FOCUS_RING
                )}">
                    <div class="flex items-start justify-between gap-2">
                      <span class="font-mono text-[28px] leading-none tracking-[-0.03em] text-ivory">${esc(
                        setObj.name.replace("Set ", "")
                      )}</span>
                      ${
                        used
                          ? `<span class="inline-flex items-center gap-1 text-[11px] text-muted">${Icons.check(11)} Used</span>`
                          : `<span class="inline-flex h-8 w-8 items-center justify-center rounded-full border border-white/10 text-secondary transition-colors group-hover:border-gold/50 group-hover:text-gold">${Icons.play(12)}</span>`
                      }
                    </div>
                    <span class="mt-3 block text-[12px] text-secondary">${setObj.questions.length} questions · 60-second set</span>
                    <span class="mt-0.5 block text-[11px] text-muted">${
                      used ? "Completed" : `Start with ${esc(chosenTeam?.name ?? "team")}`
                    }</span>
                  </button>
                `;
              })
              .join("")}
          </div>
          <p class="text-[12px] leading-relaxed text-muted">Start with the team you picked above. When the clock ends (or you end the set), mark each answer correct or wrong in the review list — the desk adds 10 marks per correct answer to the team score automatically.</p>
        </div>
      `;
    }

    if (round.kind === "media") {
      const groups = [
        { key: "sound", label: "Sound", icon: Icons.audio(14, "text-muted"), qs: round.questions.filter((q) => q.media === "sound") },
        { key: "sight", label: "Sight", icon: Icons.image(14, "text-muted"), qs: round.questions.filter((q) => q.media === "sight") },
      ];
      return `
        <div class="grid gap-3 sm:grid-cols-2">
          ${groups
            .map((grp) => {
              const openCount = grp.qs.filter((q) => !s.usedQuestionIds.includes(q.id)).length;
              return `
                <div class="rounded-xl border border-white/6 bg-white/[0.02] p-4">
                  <div class="mb-3 flex items-center gap-2">
                    ${grp.icon}
                    <span class="text-[12px] font-medium text-ivory">${grp.label}</span>
                    <span class="ml-auto font-mono text-[11px] tabular-nums text-muted">${openCount} open</span>
                  </div>
                  <div class="grid grid-cols-4 gap-2">
                    ${grp.qs
                      .map((q, idx) =>
                        renderNumberTile(
                          String(idx + 1).padStart(2, "0"),
                          s.usedQuestionIds.includes(q.id),
                          q.id
                        )
                      )
                      .join("")}
                  </div>
                </div>
              `;
            })
            .join("")}
        </div>
      `;
    }

    return `
      <div class="grid grid-cols-4 gap-3 sm:grid-cols-5 2xl:grid-cols-6">
        ${round.questions
          .map((q, idx) =>
            renderNumberTile(
              String(idx + 1).padStart(2, "0"),
              s.usedQuestionIds.includes(q.id),
              q.id
            )
          )
          .join("")}
      </div>
    `;
  }

  function renderRoundStage(round) {
    const s = store.session;
    const roundNumber = ROUNDS.findIndex((r) => r.id === round.id) + 1;
    const progress = getRoundProgress(s, round);
    const activeTeam = s.teams.find((t) => t.id === s.activeTeamId);
    const showDirection = round.kind !== "buzzer" && round.kind !== "rapid";
    const memberNum = (s.memberIndex[activeTeam?.id ?? ""] ?? 0) + 1;
    const complete = progress.total > 0 && progress.used >= progress.total;
    const previous = ROUNDS[roundNumber - 2];
    const next = ROUNDS[roundNumber];

    let bodyHtml = "";
    if (complete) {
      const sorted = [...s.teams].sort((a, b) => b.score - a.score);
      bodyHtml = `
        <div>
          <div class="flex items-center gap-3 rounded-lg border border-correct/20 bg-correct/[0.05] px-4 py-3">
            ${Icons.check(16, "text-correct")}
            <p class="text-[13px] text-secondary">Every ${round.kind === "rapid" ? "set" : "question"} in this round has been asked.</p>
          </div>
          <div class="mt-5">
            <h4 class="text-[13px] font-medium text-secondary">Leaderboard</h4>
            <ol class="mt-3 space-y-1">
              ${sorted
                .map(
                  (team, idx) => `
                  <li class="flex items-center gap-3 rounded-lg border border-white/6 px-4 py-2.5">
                    <span class="${cn("font-mono text-[13px] tabular-nums", idx === 0 ? "text-gold" : "text-muted")}">${String(idx + 1).padStart(2, "0")}</span>
                    ${ART ? ART.teamMascot(s.teams.indexOf(team), 32) : ''}
                    <span class="min-w-0 flex-1 truncate text-[13px] font-medium text-ivory">${esc(team.name)}</span>
                    <span class="font-mono text-[15px] tabular-nums text-ivory">${team.score}</span>
                  </li>
                `
                )
                .join("")}
            </ol>
          </div>
        </div>
      `;
    } else {
      bodyHtml = renderQuestionBank(round);
    }

    return `
      <section class="round-board stage-in" data-round="${round.id}" aria-labelledby="round-name">
        <div class="round-info">
          <nav class="round-switch" aria-label="Round controls">
            <button type="button" data-action="open-rounds" aria-haspopup="dialog">
              ${svgIcon('<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>', 16)}
              All rounds
            </button>
            ${[previous, next].map((target, index) => `
              <button type="button" data-action="select-round" data-round-id="${esc(target?.id ?? '')}" ${target ? '' : 'disabled'} aria-label="${index ? 'Next' : 'Previous'} round" title="${esc(target?.name ?? '')}">
                ${Icons.arrowRight(20)}
              </button>`).join('')}
          </nav>
          <div class="round-title" aria-live="polite">
            <p>Round ${String(roundNumber).padStart(2, '0')} / ${ROUNDS.length}</p>
            <h2 id="round-name">${esc(round.name)}</h2>
            <div class="round-count">
              ${complete ? 'Round complete' : `${progress.used} of ${progress.total} ${round.kind === 'rapid' ? 'sets' : 'questions'} used`}
              ${round.kind === 'individual' && !complete ? ` · Member ${memberNum}/${activeTeam?.members ?? 1}` : ''}
            </div>
            <progress value="${progress.used}" max="${progress.total}" aria-label="Round progress"></progress>
          </div>
          <div class="round-mascot" aria-hidden="true"><img src="pics/rounds/${esc(round.id)}.svg" width="480" height="480" alt="" decoding="async"></div>
          <div class="round-options">
            <button type="button" data-action="open-rules" aria-haspopup="dialog">${svgIcon('<path d="M12 6C9 4 6 4 2 5V19Q7 17 12 20Q17 17 22 19V5Q17 3 12 6V20"/>', 17)}Rules</button>
            ${showDirection ? `<button type="button" data-action="open-order" aria-haspopup="dialog">${Icons.users(17)}Turn order</button>` : ''}
          </div>
        </div>
        <div class="round-content" role="group" aria-label="${complete ? 'Round results' : 'Question bank'}">${bodyHtml}</div>
      </section>
    `;
  }

  function renderQuestionStage(round, active) {
    const s = store.session;
    const q = getQuestion(active.questionId);
    if (!q) return "";

    if (lastQuestionKey !== active.questionId) {
      lastQuestionKey = active.questionId;
      selectedOption = null;
      enlargedImage = false;
    }

    const roundNumber = ROUNDS.findIndex((r) => r.id === round.id) + 1;
    const listForNumbering = q.category
      ? round.questions.filter((item) => item.category === q.category)
      : q.tier
      ? round.questions.filter((item) => item.tier === q.tier)
      : q.media
      ? round.questions.filter((item) => item.media === q.media)
      : round.questions;
    const qNum = listForNumbering.findIndex((item) => item.id === q.id) + 1;

    const correctOptIdx = q.options
      ? q.options.findIndex((o) => o.trim().toLowerCase() === q.answer.trim().toLowerCase())
      : -1;
    const timerLabel =
      round.kind === "buzzer"
        ? active.answeringTeamId
          ? "Answer clock"
          : "Buzz window"
        : round.kind === "media"
        ? "Clip clock"
        : "Round clock";

    // Scoring footer logic
    const currentTeam = getAnsweringTeam(s, round);
    const baseTeam =
      getTeam(s.teams, active.answeringTeamId) ??
      getTeam(s.teams, s.activeTeamId) ??
      s.teams[0];
    const passChain = Array.isArray(active.passChain) ? active.passChain : [];
    const askedTeams = [baseTeam, ...passChain.map((id) => getTeam(s.teams, id))].filter(Boolean);
    const passPickerOpen = passPickerFor === active.questionId;
    const buzzerUnselected = round.kind === "buzzer" && !active.answeringTeamId;
    const memberNum = (s.memberIndex[s.activeTeamId] ?? 0) + 1;
    const activeTeam = getTeam(s.teams, s.activeTeamId) ?? s.teams[0];

    let correctLabel = `Correct · +${round.scoring.correct}`;
    if (round.scoring.transferable && active.passIndex > 0) {
      correctLabel = `Passed answer · +${round.scoring.pass ?? round.scoring.correct}`;
    }
    if (q.marks !== undefined) correctLabel = `Correct · +${q.marks}`;
    if (round.kind === "buzzer") correctLabel = `Correct · +${round.scoring.correct}`;

    const allPassed = round.scoring.transferable && active.passIndex >= 3;
    let wrongLabel = "Wrong · 0";
    if (round.kind === "gambling") {
      wrongLabel = `Wrong · −${q.penalty ?? round.scoring.penalty ?? 0}`;
    } else if (round.kind === "buzzer") {
      wrongLabel = `Wrong · −${round.scoring.penalty ?? 10}`;
    } else if (round.scoring.transferable && !allPassed) {
      wrongLabel = passPickerOpen ? "Cancel pass" : "Wrong · choose team";
    } else if (allPassed || round.scoring.audience) {
      wrongLabel = "Pass to audience";
    }

    const logEntry = [...s.log].reverse().find((l) => l.questionId === active.questionId);
    const tone =
      logEntry && logEntry.delta > 0 ? "correct" : logEntry && logEntry.delta < 0 ? "penalty" : "neutral";

    let footerHtml = "";
    if (active.resolved) {
      const resolvedTeam = logEntry?.teamId ? getTeam(s.teams, logEntry.teamId) : null;
      footerHtml = `
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div class="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">
            <span class="${cn(
              "inline-flex h-6 w-6 items-center justify-center rounded-full border",
              tone === "correct"
                ? "border-correct/30 bg-correct/[0.08] text-correct"
                : tone === "penalty"
                ? "border-penalty/30 bg-penalty/[0.08] text-penalty"
                : "border-white/10 text-muted"
            )}">${Icons.check(13)}</span>
            <span class="text-[14px] font-medium text-ivory">${esc(logEntry?.label ?? "Question resolved")}</span>
            ${resolvedTeam ? `<span class="text-[12px] text-muted">${esc(resolvedTeam.name)}</span>` : ""}
          </div>
          <button type="button" data-action="continue-question" class="${cn(BTN_SECONDARY, "text-[12px]")}">
            Continue ${Icons.arrowRight(12)}
          </button>
        </div>
      `;
    } else {
      footerHtml = `
        <div>
          <div class="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p class="eyebrow">On the mic</p>
              ${
                round.kind === "buzzer"
                  ? `<p class="mt-1.5 text-[13px] leading-relaxed text-secondary">${
                      active.answeringTeamId
                        ? "Score the selected team when they answer."
                        : "Select the team that buzzed."
                    }</p>`
                  : `<div class="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span class="flex items-center gap-2">
                        ${ART && currentTeam ? ART.teamMascot(s.teams.indexOf(currentTeam), 32) : ''}
                        <span class="text-[20px] font-medium tracking-[-0.01em] text-ivory">${esc(
                          currentTeam?.name ?? "—"
                        )}</span>
                      </span>
                      ${
                        round.kind === "individual"
                          ? `<span class="inline-flex items-center gap-1.5 text-[12px] text-muted">${Icons.users(13)}Member ${memberNum} of ${activeTeam.members}</span>`
                          : q.category
                          ? `<span class="text-[12px] text-muted">${esc(q.category)}</span>`
                          : ""
                      }
                    </div>`
              }
            </div>
          </div>

          ${
            round.kind === "buzzer"
              ? `<div class="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  ${s.teams
                    .map((team, idx) => {
                      const picked = active.answeringTeamId === team.id;
                      const color = TEAM_COLORS[idx % TEAM_COLORS.length];
                      return `
                        <button type="button" data-action="select-buzz-team" data-team-id="${esc(team.id)}" aria-pressed="${picked}" class="${cn(
                        "relative flex min-h-14 items-center gap-2.5 rounded-lg border px-3 py-2.5 text-left transition-colors",
                        picked ? "bg-white/[0.055]" : "border-white/8 bg-white/[0.02] hover:border-white/20"
                      )}"${picked ? ` style="border-color:${color}"` : ""}>
                          ${ART ? ART.teamMascot(idx, 28) : ''}
                          <span class="min-w-0">
                            <span class="block truncate text-[13px] font-medium text-ivory">${esc(team.name)}</span>
                            <span class="block font-mono text-[11px] text-muted">${
                              picked ? "Buzzed" : `+${round.scoring.correct} / −${round.scoring.penalty ?? 10}`
                            }</span>
                          </span>
                          ${picked ? Icons.check(12, "ml-auto shrink-0 text-correct") : ""}
                        </button>
                      `;
                    })
                    .join("")}
                </div>`
              : ""
          }

          ${
            round.scoring.transferable
              ? `<div class="mt-4">
                  <div class="mb-1.5 flex items-center justify-between gap-2">
                    <span class="text-[11px] font-medium text-secondary">Asked so far</span>
                    <span class="text-[11px] text-muted">${passChain.length}/3 passes</span>
                  </div>
                  <div class="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                    ${askedTeams
                      .map((team, idx) => {
                        const isCur = idx === askedTeams.length - 1;
                        const color = TEAM_COLORS[s.teams.indexOf(team) % TEAM_COLORS.length];
                        return `
                          <div class="flex items-center gap-1.5">
                            <div class="${cn(
                              "flex min-w-[104px] items-center gap-2 rounded-md border px-2.5 py-2 transition-colors",
                              isCur ? "border-gold/40 bg-gold/[0.05]" : "border-white/5 opacity-40"
                            )}">
                              <span class="h-1.5 w-1.5 shrink-0 rounded-full" style="background-color:${color}"></span>
                              <span class="${cn("truncate text-[12px]", isCur ? "font-medium text-ivory" : "text-muted")}">${esc(
                          team.name
                        )}</span>
                              <span class="ml-auto font-mono text-[11px] tabular-nums text-muted">+${
                                idx === 0 ? round.scoring.correct : round.scoring.pass ?? 0
                              }</span>
                            </div>
                            ${idx < askedTeams.length - 1 ? Icons.arrowRight(11, "shrink-0 text-white/20") : ""}
                          </div>
                        `;
                      })
                      .join("")}
                  </div>
                </div>`
              : ""
          }

          <div class="mt-4 grid gap-2 sm:grid-cols-2">
            <button type="button" data-action="score-correct" class="${BTN_CORRECT}" ${buzzerUnselected ? "disabled" : ""}>
              ${Icons.check(15)}${esc(correctLabel)}
            </button>
            <button type="button" data-action="score-wrong" class="${BTN_PENALTY}" ${buzzerUnselected ? "disabled" : ""}>
              ${round.scoring.transferable && !allPassed ? Icons.arrowRight(15) : ""}${esc(wrongLabel)}
            </button>
          </div>
          ${
            round.scoring.transferable && !allPassed && passPickerOpen
              ? `<div class="mt-2.5 rounded-xl border border-gold/25 bg-gold/[0.04] p-3">
                  <div class="flex flex-wrap items-center justify-between gap-2">
                    <p class="text-[12px] font-medium text-ivory">Pass this question to…</p>
                    <button type="button" data-action="cancel-pass" class="${cn(BTN_SECONDARY, "min-h-8 px-2.5 py-1 text-[11px]")}">Cancel</button>
                  </div>
                  <div class="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                    ${s.teams
                      .map((team, idx) => {
                        const isCurrent = team.id === currentTeam?.id;
                        const askedBefore = askedTeams.some((t) => t.id === team.id);
                        return `<button type="button" data-action="pass-to" data-team-id="${esc(team.id)}" ${
                          isCurrent ? "disabled" : ""
                        } class="${cn(
                          "flex items-center gap-2 rounded-lg border px-2.5 py-2 text-left transition-colors",
                          isCurrent
                            ? "cursor-not-allowed border-white/5 opacity-40"
                            : "border-white/10 hover:border-gold/50 hover:bg-gold/[0.06]",
                          FOCUS_RING
                        )}">
                          ${ART ? ART.teamMascot(idx, 22) : ""}
                          <span class="min-w-0 flex-1">
                            <span class="block truncate text-[12px] font-medium text-ivory">${esc(team.name)}</span>
                            <span class="block text-[10px] text-muted">${
                              isCurrent ? "On the mic" : askedBefore ? "Already asked" : `Pass · +${round.scoring.pass ?? 0}`
                            }</span>
                          </span>
                        </button>`;
                      })
                      .join("")}
                  </div>
                </div>`
              : ""
          }
          ${
            round.kind === "buzzer" && !active.answeringTeamId
              ? `<button type="button" data-action="no-buzz" class="${cn(BTN_SECONDARY, "mt-2 w-full text-[12px] text-muted")}">No buzz · close question with no score</button>`
              : ""
          }
        </div>
      `;
    }

    // A locally attached file overrides the clip bundled in data.js.
    const clip =
      mediaClips.get(q.id) ??
      (q.clip
        ? {
            url: normalizeAssetPath(q.clip),
            name: q.clip.split("/").pop(),
            kind: /\.(mp4|webm|mov)$/i.test(q.clip) ? "video" : "audio",
          }
        : null);
    const imgSrc = normalizeAssetPath(q.image);

    return `
      <div class="stage-in" data-round="${round.id}" data-question="${esc(q.id)}">
        <div class="panel overflow-hidden">
          <div class="flex items-start justify-between gap-4 border-b border-white/6 px-6 py-5">
            <div class="min-w-0">
              <p class="eyebrow">Round ${String(roundNumber).padStart(2, "0")} · Question ${String(qNum).padStart(2, "0")}</p>
              <div class="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1">
                ${ART ? ART.roundBadge(round, 44) : ""}
                <h2 class="font-display text-[30px] font-bold uppercase leading-none text-ivory">${esc(round.name)}</h2>
                ${
                  q.category
                    ? `<span class="rounded-full bg-raised px-2.5 py-0.5 text-[12px] font-semibold text-secondary">${esc(q.category)}</span>`
                    : ""
                }
                ${
                  q.tier
                    ? `<span class="inline-flex items-center gap-1.5 rounded-full bg-sun px-2.5 py-0.5 text-[12px] font-bold text-ivory">${tierIcon(q.tier, 13)}${esc(q.tier)} · +${q.marks} / −${q.penalty}</span>`
                    : ""
                }
              </div>
            </div>
            <button type="button" data-action="close-question" class="${BTN_ICON}" aria-label="${
              active.resolved ? "Close question" : "Close question without scoring"
            }" title="${active.resolved ? "Close question" : "Close without scoring"}">
              ${Icons.close(16)}
            </button>
          </div>

          <div class="grid gap-6 px-6 py-6 xl:grid-cols-[minmax(0,1fr)_340px] xl:items-start">
            <div class="min-w-0">
              <div class="${q.image ? "grid gap-6 lg:grid-cols-[minmax(0,320px)_minmax(0,1fr)] lg:items-start" : ""}">
                ${
                  q.image
                    ? `<div class="rounded-xl border border-white/8 bg-white/[0.02] p-2">
                        <button type="button" data-action="enlarge-image" aria-label="Enlarge image" title="Click to enlarge" class="relative mx-auto aspect-square w-full max-w-[320px] cursor-zoom-in rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/60">
                          <img src="${esc(imgSrc)}" alt="Four pictures that share one answer" decoding="async" class="object-contain" style="position:absolute;height:100%;width:100%;left:0;top:0;right:0;bottom:0;color:transparent">
                        </button>
                        <p class="mt-1.5 text-center text-[11px] text-muted">Click the image to enlarge</p>
                      </div>`
                    : ""
                }
                <div class="min-w-0">
                  <p class="eyebrow">Question</p>
                  <h3 class="mt-3 text-[clamp(1.75rem,3.2vw,2.75rem)] font-bold leading-[1.18] tracking-[-0.025em] text-ivory">${esc(q.question)}</h3>
                  ${
                    q.options
                      ? `<div class="mt-5 grid gap-2 sm:grid-cols-2" aria-label="Multiple choice options">
                          ${q.options
                            .map((opt, idx) => {
                              const isCorrectShown = active.revealed && idx === correctOptIdx;
                              const isSelected = selectedOption === idx;
                              const isWrongSelected = isSelected && idx !== correctOptIdx;
                              const isDimmed = active.revealed && !isCorrectShown && !isWrongSelected && selectedOption !== null;
                              return `
                                <button type="button" data-action="pick-option" data-option-index="${idx}" ${
                                  active.revealed || active.resolved ? "disabled" : ""
                                } aria-pressed="${isSelected}" class="${cn(
                                "flex items-center gap-3 border-2 px-4 py-3.5 text-left transition-colors",
                                isCorrectShown
                                  ? "border-correct bg-correct/[0.08]"
                                  : isWrongSelected
                                  ? "border-penalty bg-penalty/[0.06]"
                                  : "border-white/15 bg-panel hover:border-gold disabled:hover:border-white/15",
                                isDimmed && "opacity-45"
                              )}">
                                  <span class="${cn(
                                    "inline-flex h-9 w-9 shrink-0 items-center justify-center border font-display text-[22px] font-bold",
                                    isCorrectShown
                                      ? "border-correct bg-correct text-snow"
                                      : isWrongSelected
                                      ? "border-penalty bg-penalty text-snow"
                                      : "border-gold/20 bg-raised text-gold"
                                  )}">${String.fromCharCode(65 + idx)}</span>
                                  <span class="${cn(
                                    "text-[17px] font-semibold leading-snug",
                                    isCorrectShown || isSelected ? "text-ivory" : "text-secondary"
                                  )}">${esc(opt)}</span>
                                  ${
                                    isCorrectShown
                                      ? `<span class="ml-auto pt-0.5 text-[11px] font-medium text-correct">Correct</span>`
                                      : ""
                                  }
                                </button>
                              `;
                            })
                            .join("")}
                        </div>`
                      : ""
                  }
                  ${
                    q.media
                      ? `<div class="mt-5">
                          <div class="rounded-xl border border-white/8 p-4">
                            <div class="flex flex-wrap items-center gap-3">
                              <span class="inline-flex h-8 w-8 items-center justify-center rounded-md border border-white/10 text-muted">
                                ${q.media === "sound" ? Icons.audio(15) : Icons.image(15)}
                              </span>
                              <div class="min-w-0 flex-1">
                                <p class="flex items-baseline gap-2 text-[12px] font-medium text-ivory">
                                  ${q.media === "sound" ? "Sound clip" : "Sight clip"}
                                  <span class="text-[11px] font-normal text-muted">local file</span>
                                </p>
                                <p class="mt-0.5 truncate text-[12px] text-muted">${esc(clip ? clip.name : "No clip attached")}</p>
                              </div>
                              <input id="media-file-input" type="file" accept="audio/*,video/*" class="sr-only" aria-label="Attach local audio or video clip">
                              <button type="button" data-action="attach-media" class="${BTN_SECONDARY}">
                                ${Icons.paperclip(12)}${clip ? "Replace" : "Attach local file"}
                              </button>
                              <button type="button" data-action="play-media" ${!clip ? "disabled" : ""} class="${cn(
                                "inline-flex min-h-10 items-center gap-1.5 rounded-lg border px-4 py-2 text-[13px] font-medium transition-colors",
                                clip
                                  ? "border-gold/40 bg-gold/[0.08] text-gold hover:bg-gold/[0.14]"
                                  : "cursor-not-allowed border-white/8 text-muted opacity-50",
                                FOCUS_RING
                              )}">${Icons.play(12)} Play clip</button>
                            </div>
                            ${
                              clip
                                ? `<div class="mt-3">${
                                    clip.kind === "video"
                                      ? `<video id="media-player" src="${esc(clip.url)}" controls class="max-h-56 w-full rounded-md border border-white/10 bg-black"></video>`
                                      : `<audio id="media-player" src="${esc(clip.url)}" controls class="h-9 w-full"></audio>`
                                  }</div>`
                                : ""
                            }
                          </div>
                        </div>`
                      : ""
                  }
                </div>
              </div>

              <div class="mt-5">
                ${
                  active.revealed
                    ? `<div class="stage-in flex items-stretch border-2 border-ivory bg-sun">
                        <p class="flex items-center bg-ivory px-4 font-display text-[22px] font-bold uppercase text-sun">Answer</p>
                        <p class="px-5 py-4 text-[clamp(1.4rem,2.6vw,2.1rem)] font-bold leading-tight tracking-[-0.01em] text-ivory">${esc(q.answer)}</p>
                      </div>`
                    : `<div class="flex items-center justify-between gap-3 border-2 border-dashed border-white/25 px-5 py-3.5">
                        <span class="flex items-center gap-2 text-[14px] font-medium text-muted">${ART ? ART.bankFriend(24) : ""}Answer hidden</span>
                        <button type="button" data-action="reveal-answer" class="${cn(BTN_PRIMARY, "shrink-0")}">
                          Reveal answer
                          <kbd class="hidden rounded border border-snow/40 px-1.5 py-0.5 font-mono text-[10px] font-normal opacity-80 sm:inline">R</kbd>
                        </button>
                      </div>`
                }
              </div>
            </div>

            <div class="xl:sticky xl:top-5">
              ${renderTimerHtml(s.timer, round.timers, timerLabel, active.resolved)}
            </div>
          </div>

          <div class="border-t border-white/10 px-6 py-5">
            ${footerHtml}
          </div>
        </div>
      </div>
    `;
  }

  function renderRapidStage(run) {
    const s = store.session;
    const setObj = getRapidSet(run.setId);
    const pair = setObj?.questions[run.index];
    const team = s.teams.find((t) => t.id === run.teamId);
    if (!setObj || !pair || !team) return "";

    const teamLogo = ART ? ART.teamMascot(s.teams.indexOf(team), 32) : '';
    const isLast = run.index >= setObj.questions.length - 1;

    const phase = rapidPhase(run);
    const verdicts = normalizeRapidVerdicts(run, setObj);
    const marksEach = rapidRound.scoring?.correct ?? 10;
    const reached = Math.min(Math.max(run.maxIndex ?? run.index, run.index) + 1, setObj.questions.length);
    const correctCount = verdicts.slice(0, reached).filter((v) => v === "correct").length;
    const pendingCount = verdicts.slice(0, reached).filter((v) => v === "pending").length;

    const verdictRow = (item, idx, readOnly) => {
      const v = verdicts[idx];
      const isReached = idx < reached;
      const badge =
        !isReached || v === "pending"
          ? `<span class="text-[12px] font-semibold text-muted">${isReached ? "To mark" : "Not reached"}</span>`
          : v === "correct"
            ? `<span class="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold" style="background-color:#2f9e78;color:#fff">${Icons.check(12)}Correct</span>`
            : `<span class="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold" style="background-color:#e2503f;color:#fff">${Icons.close(12)}Wrong</span>`;
      const controls =
        readOnly || !isReached
          ? badge
          : `<span class="flex items-center gap-2">
              <button type="button" data-action="rapid-verdict" data-index="${idx}" data-verdict="correct" aria-pressed="${v === "correct"}" class="${BTN_SECONDARY}"${v === "correct" ? ' style="background-color:#2f9e78;border-color:#0b1530;color:#fff"' : ""}>${Icons.check(13)}Correct</button>
              <button type="button" data-action="rapid-verdict" data-index="${idx}" data-verdict="wrong" aria-pressed="${v === "wrong"}" class="${BTN_SECONDARY}"${v === "wrong" ? ' style="background-color:#e2503f;border-color:#0b1530;color:#fff"' : ""}>${Icons.close(13)}Wrong</button>
            </span>`;
      return `
        <div class="flex flex-wrap items-center gap-3 rounded-xl border border-white/8 px-4 py-3${isReached ? "" : " opacity-50"}">
          <span class="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-gold text-[12px] font-bold tabular-nums text-gold">${String(idx + 1).padStart(2, "0")}</span>
          <div class="min-w-0 flex-1">
            <p class="text-[15px] font-medium leading-snug text-ivory">${esc(item[0])}</p>
            <p class="mt-0.5 text-[13px] leading-snug text-gold-bright"><span class="font-semibold">Answer:</span> ${esc(item[1])}</p>
          </div>
          ${controls}
        </div>`;
    };

    if (phase === "done") {
      return `
        <div class="stage-in">
          <div class="panel overflow-hidden">
            <div class="flex flex-wrap items-center justify-between gap-3 border-b border-white/6 px-6 py-5">
              <div>
                <p class="eyebrow">Rapid Fire · ${esc(setObj.name)}</p>
                <h2 class="mt-1 flex items-center gap-2.5 text-[20px] font-medium tracking-[-0.01em] text-ivory">${teamLogo}${esc(team.name)} · +${run.awarded ?? correctCount * marksEach} marks</h2>
                <p class="mt-1 text-[13px] text-muted">${correctCount}/${setObj.questions.length} correct · ${marksEach} marks each · ${reached}/${setObj.questions.length} asked</p>
              </div>
              <button type="button" data-action="close-rapid" class="${BTN_SECONDARY}">
                Back to rounds ${Icons.arrowRight(12)}
              </button>
            </div>
            <div class="space-y-2.5 px-6 py-5">
              ${setObj.questions.map((item, idx) => verdictRow(item, idx, true)).join("")}
            </div>
          </div>
        </div>
      `;
    }

    if (phase === "review") {
      return `
        <div class="stage-in">
          <div class="panel overflow-hidden">
            <div class="flex flex-wrap items-start justify-between gap-4 border-b border-white/6 px-6 py-5">
              <div>
                <p class="eyebrow">Rapid Fire · ${esc(setObj.name)} · Mark answers</p>
                <div class="mt-1 flex items-center gap-2.5">
                  ${teamLogo}
                  <h2 class="text-[20px] font-medium tracking-[-0.01em] text-ivory">${esc(team.name)}</h2>
                </div>
                <p class="mt-1 text-[13px] text-muted">${correctCount} correct · +${correctCount * marksEach} marks${pendingCount ? ` · ${pendingCount} to mark` : ""}</p>
              </div>
              <span class="font-mono text-[13px] tabular-nums text-muted">${reached}/${String(setObj.questions.length).padStart(2, "0")} asked</span>
            </div>
            <div class="space-y-2.5 px-6 py-5" style="padding-bottom:118px">
              ${setObj.questions.map((item, idx) => verdictRow(item, idx, false)).join("")}
            </div>
            <div class="px-6 py-4" style="position:fixed;left:50%;transform:translateX(-50%);bottom:16px;width:min(760px,92vw);z-index:40;background:#fff;border:2px solid #0b1530;border-radius:16px;box-shadow:6px 6px 0 #0b1530;padding:14px 18px">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div class="flex items-center gap-2">
                  <button type="button" data-action="rapid-mark-all" class="${BTN_SECONDARY}">All correct</button>
                  <button type="button" data-action="rapid-clear" class="${BTN_SECONDARY}">Clear marks</button>
                </div>
                <button type="button" data-action="rapid-award" class="${BTN_PRIMARY}" ${pendingCount ? "disabled" : ""}>Award +${correctCount * marksEach} marks & finish ${Icons.arrowRight(13)}</button>
              </div>
              ${pendingCount ? `<p class="mt-2 text-[12px] text-muted">Mark every asked question (${reached - pendingCount}/${reached} marked) to award marks.</p>` : ""}
            </div>
          </div>
        </div>
      `;
    }

    return `
      <div class="stage-in">
        <div class="panel overflow-hidden">
          <div class="flex flex-wrap items-start justify-between gap-4 border-b border-white/6 px-6 py-5">
            <div>
              <p class="eyebrow">Rapid Fire · ${esc(setObj.name)}</p>
              <div class="mt-1 flex items-center gap-2.5">
                ${teamLogo}
                <h2 class="text-[20px] font-medium tracking-[-0.01em] text-ivory">${esc(team.name)}</h2>
              </div>
            </div>
            <span class="font-mono text-[13px] tabular-nums text-muted">${String(run.index + 1).padStart(2, "0")}/${String(
      setObj.questions.length
    ).padStart(2, "0")}</span>
          </div>

          <div class="px-6 pt-5">
            ${renderTimerHtml(s.timer, [60], "Rapid clock", false)}
          </div>

          <div class="px-6 py-6">
            <div class="flex gap-1">
              ${setObj.questions
                .map(
                  (_, idx) =>
                    `<span class="${cn(
                      "h-0.5 flex-1 rounded-full",
                      idx < (run.maxIndex ?? run.index) ? "bg-gold/40" : idx === run.index ? "bg-gold" : "bg-white/8"
                    )}"></span>`
                )
                .join("")}
            </div>
            <h3 class="mt-6 text-[clamp(1.5rem,2.6vw,2.1rem)] font-medium leading-[1.2] tracking-[-0.02em] text-ivory">${esc(pair[0])}</h3>
            <div class="mt-5">
              ${
                run.revealed
                  ? `<div class="rounded-xl border border-gold/25 bg-gold/[0.045] px-5 py-4">
                      <p class="eyebrow text-gold">Answer</p>
                      <p class="mt-2 text-[clamp(1.1rem,1.9vw,1.4rem)] font-medium leading-snug text-gold-bright">${esc(pair[1])}</p>
                    </div>`
                  : `<button type="button" data-action="rapid-reveal" class="${BTN_PRIMARY}">Reveal answer</button>`
              }
            </div>
          </div>

          <div class="border-t border-white/6 px-6 py-4">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="flex items-center gap-2">
                <button type="button" data-action="rapid-prev" class="${BTN_SECONDARY}" ${run.index === 0 ? "disabled" : ""}>Previous</button>
                <button type="button" data-action="rapid-finish" class="${BTN_SECONDARY}">End set & review</button>
              </div>
              ${
                isLast
                  ? `<button type="button" data-action="rapid-finish" class="${BTN_PRIMARY}">Finish & review answers ${Icons.arrowRight(13)}</button>`
                  : `<button type="button" data-action="rapid-next" class="${BTN_PRIMARY}">Next question ${Icons.arrowRight(13)}</button>`
              }
            </div>
          </div>
        </div>
      </div>
    `;
  }

  function renderResetControlsHtml() {
    return `
      <div class="space-y-2">
        <div class="rounded-lg border border-white/8 px-4 py-3">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div class="flex-1">
              <p class="text-[13px] font-medium text-ivory">Reset scores</p>
              <p class="mt-0.5 text-[12px] leading-relaxed text-muted">Sets every team to zero. Question progress and names are kept.</p>
            </div>
            <button type="button" data-action="toggle-reset-confirm" data-mode="scores" class="${BTN_SECONDARY}">Reset scores</button>
          </div>
        </div>
        <div class="rounded-lg border border-penalty/15 px-4 py-3">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div class="flex-1">
              <p class="text-[13px] font-medium text-ivory">New session</p>
              <p class="mt-0.5 text-[12px] leading-relaxed text-muted">Clears scores, used questions, rapid sets and team setup. Undo can still restore it.</p>
            </div>
            <button type="button" data-action="toggle-reset-confirm" data-mode="new" class="${cn(
              BTN_SECONDARY,
              "border-penalty/25 text-penalty hover:border-penalty/45"
            )}">New session</button>
          </div>
        </div>
        ${
          resetConfirmMode
            ? `<div role="alert" class="${cn(
                "rounded-lg border px-4 py-3",
                resetConfirmMode === "new" ? "border-penalty/35 bg-penalty/[0.05]" : "border-gold/25 bg-gold/[0.04]"
              )}">
                <div class="flex items-start gap-3">
                  ${Icons.alert(16, cn("mt-0.5 shrink-0", resetConfirmMode === "new" ? "text-penalty" : "text-gold"))}
                  <div class="min-w-0 flex-1">
                    <p class="text-[13px] font-medium text-ivory">${
                      resetConfirmMode === "new"
                        ? "Start a completely new session?"
                        : "Set every score back to zero?"
                    }</p>
                    <p class="mt-0.5 text-[12px] leading-relaxed text-muted">${
                      resetConfirmMode === "new"
                        ? "Scores, used questions, and member counts (three per team) are cleared. Team names stay fixed."
                        : "This keeps the questions already used."
                    }</p>
                    <div class="mt-2.5 flex gap-2">
                      <button type="button" data-action="confirm-reset" data-mode="${resetConfirmMode}" class="${cn(
                "inline-flex min-h-10 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[13px] font-medium transition-colors",
                resetConfirmMode === "new"
                  ? "border-penalty/40 bg-penalty/[0.1] text-penalty hover:bg-penalty/[0.16]"
                  : "border-gold/40 bg-gold/[0.08] text-gold hover:bg-gold/[0.14]"
              )}">
                        ${Icons.reset(12)}
                        ${resetConfirmMode === "new" ? "Yes, new session" : "Yes, reset scores"}
                      </button>
                      <button type="button" data-action="cancel-reset-confirm" class="${BTN_SECONDARY}">Cancel</button>
                    </div>
                  </div>
                </div>
              </div>`
            : ""
        }
      </div>
    `;
  }

  function renderDialogShell({ eyebrow, title, description = "", bodyHtml, footerHtml = "", size = "md" }) {
    const sizeCls = { sm: "max-w-md", md: "max-w-lg", lg: "max-w-2xl" }[size];
    const dialogArt = !ART
      ? ""
      : /rules|session/i.test(eyebrow ?? "")
        ? ART.trophy(46)
        : /adjust/i.test(eyebrow ?? "")
          ? ART.bankFriend(46)
          : ART.sparkle(46);
    return `
      <div data-modal-backdrop class="fixed inset-0 z-50 flex items-end justify-center bg-ivory/45 p-0 sm:items-center sm:p-6">
        <div role="dialog" aria-modal="true" aria-labelledby="dialog-title" ${
          description ? 'aria-describedby="dialog-desc"' : ""
        } class="${cn(
          "stage-in relative max-h-[92vh] w-full overflow-y-auto rounded-t-3xl border border-white/10 bg-panel sm:rounded-3xl",
          sizeCls
        )}">
          <div class="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-white/8 bg-panel px-6 py-5 sm:px-7">
            <div class="flex min-w-0 items-start gap-3">
              ${dialogArt}
              <div class="min-w-0">
                ${eyebrow ? `<p class="eyebrow">${esc(eyebrow)}</p>` : ""}
                <h2 id="dialog-title" class="mt-1.5 text-[24px] font-bold leading-tight tracking-[-0.02em] text-ivory">${esc(title)}</h2>
                ${
                  description
                    ? `<p id="dialog-desc" class="mt-1.5 max-w-prose text-[13px] leading-relaxed text-muted">${esc(description)}</p>`
                    : ""
                }
              </div>
            </div>
            <button type="button" data-action="close-modal" class="${BTN_ICON}" aria-label="Close dialog">
              ${Icons.close(16)}
            </button>
          </div>
          <div class="px-6 py-5 sm:px-7">${bodyHtml}</div>
          ${
            footerHtml
              ? `<div class="sticky bottom-0 border-t border-white/8 bg-panel px-6 py-4 sm:px-7">${footerHtml}</div>`
              : ""
          }
        </div>
      </div>
    `;
  }

  function renderModal() {
    const root = document.getElementById("dialog-root");
    const s = store.session;

    if (!modal && !enlargedImage) {
      document.body.style.overflow = "";
      root.innerHTML = "";
      return;
    }

    document.body.style.overflow = "hidden";

    if (enlargedImage && s.activeQuestion) {
      const q = getQuestion(s.activeQuestion.questionId);
      if (q?.image) {
        const imgSrc = normalizeAssetPath(q.image);
        root.innerHTML = `
          <div role="dialog" aria-modal="true" aria-label="Enlarged question image" data-action="close-enlarge" class="fixed inset-0 z-50 flex items-center justify-center bg-ivory/90 p-6">
            <div class="relative h-full w-full">
              <img src="${esc(imgSrc)}" alt="Four pictures that share one answer" decoding="async" class="object-contain" style="position:absolute;height:100%;width:100%;left:0;top:0;right:0;bottom:0;color:transparent">
            </div>
            <button type="button" data-action="close-enlarge" class="${cn(BTN_ICON, "absolute right-5 top-5 bg-panel")}" aria-label="Close enlarged image">
              ${Icons.close(16)}
            </button>
          </div>
        `;
        return;
      }
    }

    if (!modal) {
      root.innerHTML = "";
      return;
    }

    if (modal.kind === "rounds") {
      const completed = ROUNDS.filter(round => {
        const progress = getRoundProgress(s, round);
        return progress.total && progress.used === progress.total;
      }).length;
      const used = s.usedQuestionIds.length + 10 * s.usedRapidSetIds.length;
      root.innerHTML = renderDialogShell({
        eyebrow: `${completed}/${ROUNDS.length} rounds complete · ${used}/${TOTAL_QUESTIONS} questions used`,
        title: "All rounds",
        bodyHtml: roundIndex(),
        size: "lg",
      });
    } else if (modal.kind === "order") {
      const round = getRound(s.activeRoundId);
      root.innerHTML = renderDialogShell({
        eyebrow: round.name,
        title: "Turn order",
        bodyHtml: turnOrder(round),
      });
    } else if (modal.kind === "rules") {
      const round = getRound(s.activeRoundId) ?? ROUNDS[0];
      const roundNumber = ROUNDS.findIndex((r) => r.id === round.id) + 1;
      const bodyHtml = `
        <div class="grid gap-8 md:grid-cols-[minmax(0,1.5fr)_minmax(210px,0.85fr)]">
          <div>
            <h3 class="text-[13px] font-bold text-gold">How the round runs</h3>
            <ul class="mt-3 space-y-2.5">
              ${round.rules
                .map(
                  (rule, idx) => `
                  <li class="flex gap-3 text-[16px] leading-relaxed text-ivory">
                    <span class="w-6 shrink-0 pt-px font-display text-[22px] font-bold leading-none text-gold">${idx + 1}</span>
                    <span>${esc(rule)}</span>
                  </li>
                `
                )
                .join("")}
            </ul>
          </div>
          <div class="rounded-2xl bg-raised p-5">
            <h3 class="text-[13px] font-bold text-gold">Scoring</h3>
            <dl class="mt-3.5 space-y-2.5">
              <div class="flex items-baseline justify-between gap-3">
                <dt class="text-[13px] text-muted">Correct answer</dt>
                <dd class="font-mono text-[14px] leading-none tabular-nums text-correct">+${round.scoring.correct}</dd>
              </div>
              <div class="flex items-baseline justify-between gap-3">
                <dt class="text-[13px] text-muted">Passed answer</dt>
                <dd class="font-mono text-[14px] leading-none tabular-nums text-ivory">${
                  round.scoring.pass !== undefined ? `+${round.scoring.pass}` : "—"
                }</dd>
              </div>
              <div class="flex items-baseline justify-between gap-3">
                <dt class="text-[13px] text-muted">Wrong answer</dt>
                <dd class="font-mono text-[14px] leading-none tabular-nums text-penalty">${
                  round.scoring.penalty ? `−${round.scoring.penalty}` : "0"
                }</dd>
              </div>
              <div class="flex items-baseline justify-between gap-3 border-t border-white/6 pt-2.5">
                <dt class="text-[13px] text-muted">Clock</dt>
                <dd class="font-mono text-[12px] leading-none tabular-nums text-secondary">${Array.from(
                  new Set(round.timers)
                )
                  .map((t) => `${t}s`)
                  .join(" · ")}</dd>
              </div>
            </dl>
            <p class="mt-3 border-t border-white/6 pt-3 text-[12px] leading-relaxed text-muted">${[
              round.scoring.transferable ? "Transferable" : "No passing",
              round.scoring.audience ? "Audience fallback" : null,
            ]
              .filter(Boolean)
              .join(" · ")}</p>
          </div>
        </div>
      `;
      root.innerHTML = renderDialogShell({
        eyebrow: `Round ${String(roundNumber).padStart(2, "0")} rules`,
        title: round.name,
        bodyHtml,
        size: "lg",
      });
    } else if (modal.kind === "reset") {
      root.innerHTML = renderDialogShell({
        eyebrow: "Session control",
        title: "Reset session",
        description: "Choose how much of the desk to clear.",
        bodyHtml: `<div id="reset-controls-slot">${renderResetControlsHtml()}</div>`,
        footerHtml: `<div class="flex justify-end"><button type="button" data-action="close-modal" class="${BTN_SECONDARY}">Close</button></div>`,
        size: "md",
      });
    } else if (modal.kind === "setup") {
      const valid = true;
      const bodyHtml = `
        <form id="team-setup-form">
          <div class="space-y-2">
            ${setupDraft
              .map((team, idx) => `
                  <div class="setup-team">
                      ${ART ? ART.teamMascot(idx, 38) : ''}
                      <strong>${esc(team.name)}</strong>
                      <span>Members</span>
                      <div class="flex items-center rounded-md border border-white/10">
                          <button type="button" data-action="draft-member" data-team-id="${esc(team.id)}" data-delta="-1" ${
                            team.members <= 1 ? "disabled" : ""
                          } class="${cn(
                            "inline-flex h-8 w-8 items-center justify-center text-muted transition-colors hover:text-ivory disabled:opacity-25",
                            FOCUS_RING
                          )}" aria-label="Remove a member from ${esc(team.name || "team")}">${Icons.minus(12)}</button>
                          <span data-member-count="${esc(team.id)}" class="w-8 text-center font-mono text-[12px] tabular-nums text-ivory">${team.members}</span>
                          <button type="button" data-action="draft-member" data-team-id="${esc(team.id)}" data-delta="1" ${
                            team.members >= 12 ? "disabled" : ""
                          } class="${cn(
                            "inline-flex h-8 w-8 items-center justify-center text-muted transition-colors hover:text-ivory disabled:opacity-25",
                            FOCUS_RING
                          )}" aria-label="Add a member to ${esc(team.name || "team")}">${Icons.plus(12)}</button>
                      </div>
                  </div>
                `)
              .join("")}
          </div>
        </form>
        <div class="mt-6 border-t border-white/8 pt-5">
          <p class="eyebrow text-penalty">Reset session</p>
          <p class="mb-3 mt-1 text-[12px] leading-relaxed text-muted">Reset scores for a rehearsal, or clear everything and start fresh. Undo in the header reverses either.</p>
          <div id="reset-controls-slot">${renderResetControlsHtml()}</div>
        </div>
      `;
      const footerHtml = `
        <div class="flex flex-wrap items-center justify-between gap-3">
          <span id="setup-validation-msg" class="text-[12px] text-muted">${valid ? "" : "Every team needs a name"}</span>
          <div class="ml-auto flex gap-2">
            <button type="button" data-action="close-modal" class="${BTN_SECONDARY}">Cancel</button>
            <button id="setup-save-btn" type="submit" form="team-setup-form" ${valid ? "" : "disabled"} class="${BTN_PRIMARY}">Save setup</button>
          </div>
        </div>
      `;
      root.innerHTML = renderDialogShell({
        eyebrow: "Session",
        title: "Team setup",
        description: "Member counts for the four teams. Team names and colours are fixed.",
        bodyHtml,
        footerHtml,
        size: "lg",
      });
    } else if (modal.kind === "adjust") {
      const teamIdx = s.teams.findIndex((t) => t.id === adjustDraft.teamId);
      const team = s.teams[teamIdx];
      if (!team) {
        closeModal();
        return;
      }
      const mag = Math.min(9999, Math.max(0, Math.round(Number(adjustDraft.amount) || 0)));
      const delta = adjustDraft.mode === "add" ? mag : -mag;
      const after = team.score + delta;

      const bodyHtml = `
        <form id="adjust-score-form">
          <div class="rounded-lg border border-white/8 px-4 py-3">
            <div class="flex items-center justify-between gap-2">
              <span class="flex items-center gap-2 text-[13px] font-medium text-ivory">
                ${ART ? ART.teamMascot(teamIdx, 32) : ''}
                ${esc(team.name)}
              </span>
              <span class="font-mono text-[12px] tabular-nums text-muted">Current ${team.score}</span>
            </div>
            <div class="mt-3 flex items-end justify-between border-t border-white/6 pt-3">
              <span class="text-[12px] text-muted">After adjustment</span>
              <span id="adjust-after" class="${cn(
                "font-mono text-[28px] leading-none tabular-nums tracking-[-0.03em]",
                after < 0 ? "text-penalty" : "text-ivory"
              )}">${after}</span>
            </div>
          </div>
          <div class="mt-4">
            <label for="adjust-amount" class="text-[12px] font-medium text-secondary">Amount</label>
            <div class="mt-1.5 flex gap-1.5">
              <div class="flex flex-1 items-center rounded-md border border-white/10 bg-white/[0.02] focus-within:border-gold/50">
                <button type="button" data-action="adjust-mode" data-mode="deduct" aria-pressed="${
                  adjustDraft.mode === "deduct"
                }" aria-label="Deduct marks" class="${cn(
        "inline-flex h-10 w-10 items-center justify-center rounded-l-md border-r border-white/8 transition-colors",
        adjustDraft.mode === "deduct" ? "bg-penalty/15 text-penalty" : "text-muted hover:text-ivory",
        FOCUS_RING
      )}">${Icons.minus(14)}</button>
                <input id="adjust-amount" type="number" min="0" max="9999" step="1" value="${esc(
                  adjustDraft.amount
                )}" class="min-w-0 flex-1 bg-transparent px-3 py-2 font-mono text-[16px] tabular-nums text-ivory focus:outline-none">
                <button type="button" data-action="adjust-mode" data-mode="add" aria-pressed="${
                  adjustDraft.mode === "add"
                }" aria-label="Add marks" class="${cn(
        "inline-flex h-10 w-10 items-center justify-center rounded-r-md border-l border-white/8 transition-colors",
        adjustDraft.mode === "add" ? "bg-correct/15 text-correct" : "text-muted hover:text-ivory",
        FOCUS_RING
      )}">${Icons.plus(14)}</button>
              </div>
              ${[1, 5, 10, 20]
                .map(
                  (preset) => `
                  <button type="button" data-action="adjust-preset" data-amount="${preset}" class="${cn(
                    "min-w-10 rounded-md border px-2 font-mono text-[11px] tabular-nums transition-colors",
                    adjustDraft.amount === String(preset)
                      ? "border-gold/40 text-gold"
                      : "border-white/8 text-muted hover:border-white/20 hover:text-ivory",
                    FOCUS_RING
                  )}">${preset}</button>
                `
                )
                .join("")}
            </div>
          </div>
          <div class="mt-4">
            <label for="adjust-reason" class="text-[12px] font-medium text-secondary">Reason <span class="text-muted">(optional)</span></label>
            <input id="adjust-reason" value="${esc(
              adjustDraft.reason
            )}" maxlength="80" placeholder="e.g. corrected score sheet" class="mt-1.5 w-full rounded-md border border-white/10 bg-white/[0.02] px-3 py-2 text-[13px] text-ivory placeholder:text-muted focus:border-gold/50 focus:outline-none">
          </div>
        </form>
      `;
      const footerHtml = `
        <div class="flex justify-end gap-2">
          <button type="button" data-action="close-modal" class="${BTN_SECONDARY}">Cancel</button>
          <button id="adjust-submit-btn" type="submit" form="adjust-score-form" ${
            mag === 0 ? "disabled" : ""
          } class="${BTN_PRIMARY}">${adjustDraft.mode === "add" ? "Add" : "Deduct"} ${mag} marks</button>
        </div>
      `;
      root.innerHTML = renderDialogShell({
        eyebrow: "Manual adjustment",
        title: "Adjust team score",
        description: "Use this for corrections or desk rulings. Undo reverses it.",
        bodyHtml,
        footerHtml,
        size: "sm",
      });
    } else if (modal.kind === "leave-round" || modal.kind === "close-question") {
      const isLeave = modal.kind === "leave-round";
      const bodyHtml = `
        <div class="flex gap-3">
          <span class="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-penalty/30 bg-penalty/10 text-penalty">
            ${Icons.alert(17)}
          </span>
          <p class="pt-1 text-[13px] leading-relaxed text-muted">${
            isLeave
              ? "The open question has not been scored. It will stay in the bank and will not be marked used."
              : "This question stays unused and can be asked again later. No team scores will change."
          }</p>
        </div>
      `;
      const footerHtml = `
        <div class="flex justify-end gap-2">
          <button type="button" data-action="close-modal" class="${BTN_SECONDARY}">Keep it open</button>
          <button type="button" data-action="confirm-danger-modal" class="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-penalty/40 bg-penalty/[0.08] px-4 py-2 text-[13px] font-medium text-penalty transition-colors hover:bg-penalty/[0.14] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-penalty/60 focus-visible:ring-offset-2 focus-visible:ring-offset-ink">
            ${Icons.alert(13)}
            ${isLeave ? "Leave round" : "Close question"}
          </button>
        </div>
      `;
      root.innerHTML = renderDialogShell({
        eyebrow: isLeave ? "Unscored question" : "Cancel question",
        title: isLeave ? "Leave this round?" : "Close without scoring?",
        bodyHtml,
        footerHtml,
        size: "sm",
      });
    }

    const focusables = getModalFocusables();
    const selected = root.querySelector('.directions [aria-pressed="true"], .round-index [aria-current]');
    window.setTimeout(() => (selected ?? focusables[0])?.focus(), 30);
  }

  function getModalFocusables() {
    const dlg = document.querySelector('#dialog-root [role="dialog"]');
    if (!dlg) return [];
    return Array.from(
      dlg.querySelectorAll(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
      )
    ).filter((el) => el.offsetParent !== null);
  }

  function renderAll() {
    const s = store.session;
    const round = getRound(s.activeRoundId) ?? ROUNDS[0];
    const aq = s.activeQuestion;
    const rapid = s.rapid;

    const micTeamId =
      rapid && !rapid.finished
        ? rapid.teamId
        : round.kind === "buzzer"
        ? aq && !aq.resolved
          ? aq.answeringTeamId
          : null
        : aq && !aq.resolved
        ? getAnsweringTeam(s, round)?.id ?? s.activeTeamId
        : s.activeTeamId;

    if (isLeaderboard) {
      if (!document.querySelector("#header-slot .desk-head")) renderHeader();
      renderLeaderboard();
      return;
    }
    const focusedTeam = document.activeElement?.closest('.choose-team, .team-score-edit');
    const focusAction = focusedTeam?.dataset.action;
    const focusTeamId = focusedTeam?.dataset.teamId;
    const mainStage = document.getElementById("main-stage");
    const roundsSlot = document.getElementById("rounds-slot");
    renderHeader();
    renderScoreboard(micTeamId);
    if (roundsSlot) {
      roundsSlot.hidden = Boolean(aq || rapid);
      roundsSlot.innerHTML = roundsSlot.hidden ? '' : roundIndex();
    }

    if (round.kind === "rapid" && rapid) {
      mainStage.innerHTML = renderRapidStage(rapid);
    } else if (aq) {
      mainStage.innerHTML = renderQuestionStage(round, aq);
    } else {
      mainStage.innerHTML = renderRoundStage(round);
    }

    renderModal();
    if (focusAction && focusTeamId && !modal) {
      document.querySelector(`[data-action="${focusAction}"][data-team-id="${focusTeamId}"]`)?.focus({ preventScroll: true });
    }
  }

  // ---------- Event Delegation ----------
  document.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-action]");
    if (!btn) return;
    const action = btn.getAttribute("data-action");

    switch (action) {
      case "undo":
        Actions.undo();
        break;
      case "toggle-sound":
        Actions.toggleSound();
        break;
      case "toggle-fullscreen":
        try {
          if (document.fullscreenElement) {
            document.exitFullscreen().catch(() => {});
          } else {
            document.documentElement.requestFullscreen().catch(() => {});
          }
        } catch {}
        break;
      case "open-setup":
        openModal({ kind: "setup" });
        break;
      case "open-reset":
        openModal({ kind: "reset" });
        break;
      case "open-rounds":
        openModal({ kind: "rounds" });
        break;
      case "open-order":
        openModal({ kind: "order" });
        break;
      case "open-rules":
        openModal({ kind: "rules" });
        break;
      case "close-modal":
        closeModal();
        break;
      case "adjust-team":
        openModal({ kind: "adjust", teamId: btn.getAttribute("data-team-id") });
        break;
      case "set-mic":
        Actions.setActiveTeam(btn.getAttribute("data-team-id"));
        break;
      case "select-round": {
        const targetId = btn.getAttribute("data-round-id");
        if (modal?.kind === "rounds") closeModal();
        const s = store.session;
        if (targetId && targetId !== s.activeRoundId && (!s.rapid || s.rapid.finished)) {
          if (s.activeQuestion && !s.activeQuestion.resolved) {
            openModal({ kind: "leave-round", roundId: targetId });
          } else {
            Actions.selectRound(targetId);
            document.querySelector('[data-action="open-rounds"]')?.focus({ preventScroll: true });
          }
        }
        break;
      }
      case "set-direction":
        Actions.setDirection(btn.getAttribute("data-dir"));
        break;
      case "open-question":
        Actions.openQuestion(btn.getAttribute("data-question-id"));
        break;
      case "choose-category":
        Actions.chooseMixedCategory(btn.getAttribute("data-category"));
        break;
      case "select-tier": {
        const tier = btn.getAttribute("data-tier");
        selectedTier = selectedTier === tier ? null : tier;
        renderAll();
        break;
      }
      case "select-rapid-team":
        rapidTeamId = btn.getAttribute("data-team-id");
        renderAll();
        break;
      case "start-rapid":
        Actions.startRapid(btn.getAttribute("data-set-id"), rapidTeamId);
        break;
      case "rapid-reveal":
        Actions.rapidReveal();
        break;
      case "rapid-next":
        Actions.rapidNext();
        break;
      case "rapid-prev":
        Actions.rapidPrevious();
        break;
      case "rapid-finish":
        Actions.finishRapid("Reached last question");
        break;
      case "rapid-verdict":
        Actions.rapidVerdict(Number(btn.getAttribute("data-index")), btn.getAttribute("data-verdict"));
        break;
      case "rapid-mark-all":
        Actions.rapidMarkAll();
        break;
      case "rapid-clear":
        Actions.rapidClearVerdicts();
        break;
      case "rapid-award":
        Actions.rapidAward();
        break;
      case "close-rapid":
        Actions.closeRapid();
        break;
      case "close-question": {
        const aq = store.session.activeQuestion;
        if (!aq || aq.resolved) {
          Actions.closeQuestion();
        } else {
          openModal({ kind: "close-question" });
        }
        break;
      }
      case "continue-question":
        Actions.closeQuestion();
        break;
      case "reveal-answer":
        Actions.revealAnswer();
        break;
      case "score-correct":
        Actions.scoreCorrect();
        break;
      case "score-wrong":
        Actions.scoreWrong();
        break;
      case "pass-to":
        Actions.passTo(btn.getAttribute("data-team-id"));
        break;
      case "cancel-pass":
        passPickerFor = null;
        renderAll();
        break;
      case "no-buzz":
        Actions.noBuzz();
        break;
      case "select-buzz-team":
        Actions.selectBuzzTeam(btn.getAttribute("data-team-id"));
        break;
      case "pick-option": {
        const idx = Number(btn.getAttribute("data-option-index"));
        const aq = store.session.activeQuestion;
        const q = aq ? getQuestion(aq.questionId) : null;
        if (!q || !q.options || aq.revealed || aq.resolved) break;
        selectedOption = idx;
        const correctIdx = q.options.findIndex(
          (o) => o.trim().toLowerCase() === q.answer.trim().toLowerCase()
        );
        if (idx === correctIdx) {
          Actions.revealAnswer();
          Actions.scoreCorrect();
        } else {
          renderAll();
        }
        break;
      }
      case "enlarge-image":
        enlargedImage = true;
        renderModal();
        break;
      case "close-enlarge":
        enlargedImage = false;
        renderModal();
        break;
      case "attach-media": {
        const input = document.getElementById("media-file-input");
        if (input) input.click();
        break;
      }
      case "play-media": {
        const player = document.getElementById("media-player");
        if (player) {
          player.currentTime = 0;
          player.play().catch(() => {});
        }
        break;
      }
      case "timer-toggle":
        Actions.toggleTimer();
        break;
      case "timer-reset":
        Actions.resetTimer();
        break;
      case "timer-preset":
        Actions.setTimerPreset(Number(btn.getAttribute("data-sec")));
        break;
      case "toggle-reset-confirm": {
        const mode = btn.getAttribute("data-mode");
        resetConfirmMode = resetConfirmMode === mode ? null : mode;
        const slot = document.getElementById("reset-controls-slot");
        if (slot) slot.innerHTML = renderResetControlsHtml();
        break;
      }
      case "cancel-reset-confirm": {
        resetConfirmMode = null;
        const slot = document.getElementById("reset-controls-slot");
        if (slot) slot.innerHTML = renderResetControlsHtml();
        break;
      }
      case "confirm-reset": {
        const mode = btn.getAttribute("data-mode");
        resetConfirmMode = null;
        closeModal();
        if (mode === "scores") Actions.resetScores();
        else if (mode === "new") Actions.newSession();
        break;
      }
      case "confirm-danger-modal": {
        if (modal?.kind === "leave-round") {
          const rId = modal.roundId;
          closeModal();
          Actions.selectRound(rId);
        } else if (modal?.kind === "close-question") {
          closeModal();
          Actions.closeQuestion();
        }
        break;
      }
      case "draft-member": {
        if (!setupDraft) break;
        const tId = btn.getAttribute("data-team-id");
        const d = Number(btn.getAttribute("data-delta"));
        setupDraft = setupDraft.map((t) =>
          t.id === tId ? { ...t, members: Math.min(12, Math.max(1, t.members + d)) } : t
        );
        renderModal();
        break;
      }
      case "adjust-mode": {
        if (!adjustDraft) break;
        adjustDraft.mode = btn.getAttribute("data-mode");
        renderModal();
        break;
      }
      case "adjust-preset": {
        if (!adjustDraft) break;
        adjustDraft.amount = btn.getAttribute("data-amount");
        renderModal();
        break;
      }
      default:
        break;
    }
  });

  document.addEventListener("change", (e) => {
    if (e.target && e.target.id === "media-file-input") {
      const file = e.target.files?.[0];
      const qId = store.session.activeQuestion?.questionId;
      if (!file || !qId) return;
      const old = mediaClips.get(qId);
      if (old) URL.revokeObjectURL(old.url);
      mediaClips.set(qId, {
        url: URL.createObjectURL(file),
        name: file.name,
        kind: file.type.startsWith("video") ? "video" : "audio",
      });
      renderAll();
    }
  });

  document.addEventListener("input", (e) => {
    const target = e.target;
    if (!target) return;

    if (target.id === "adjust-amount" && adjustDraft) {
      adjustDraft.amount = target.value;
      const team = store.session.teams.find((t) => t.id === adjustDraft.teamId);
      if (team) {
        const mag = Math.min(9999, Math.max(0, Math.round(Number(adjustDraft.amount) || 0)));
        const delta = adjustDraft.mode === "add" ? mag : -mag;
        const after = team.score + delta;
        const afterEl = document.getElementById("adjust-after");
        const submitBtn = document.getElementById("adjust-submit-btn");
        if (afterEl) {
          afterEl.textContent = String(after);
          afterEl.className = cn(
            "font-mono text-[28px] leading-none tabular-nums tracking-[-0.03em]",
            after < 0 ? "text-penalty" : "text-ivory"
          );
        }
        if (submitBtn) {
          submitBtn.disabled = mag === 0;
          submitBtn.textContent = `${adjustDraft.mode === "add" ? "Add" : "Deduct"} ${mag} marks`;
        }
        document.querySelectorAll('[data-action="adjust-preset"]').forEach((pBtn) => {
          const active = adjustDraft.amount === pBtn.getAttribute("data-amount");
          pBtn.className = cn(
            "min-w-10 rounded-md border px-2 font-mono text-[11px] tabular-nums transition-colors",
            active ? "border-gold/40 text-gold" : "border-white/8 text-muted hover:border-white/20 hover:text-ivory",
            FOCUS_RING
          );
        });
      }
    } else if (target.id === "adjust-reason" && adjustDraft) {
      adjustDraft.reason = target.value;
    }
  });

  document.addEventListener("submit", (e) => {
    if (e.target.id === "team-setup-form" && setupDraft) {
      e.preventDefault();
      if (!setupDraft.every((t) => t.name.trim().length > 0)) return;
      const cleaned = setupDraft.map((t) => ({ ...t, name: t.name.trim() }));
      closeModal();
      Actions.updateTeams(cleaned);
    } else if (e.target.id === "adjust-score-form" && adjustDraft) {
      e.preventDefault();
      const mag = Math.min(9999, Math.max(0, Math.round(Number(adjustDraft.amount) || 0)));
      if (mag === 0) return;
      const delta = adjustDraft.mode === "add" ? mag : -mag;
      const { teamId, reason } = adjustDraft;
      closeModal();
      Actions.adjustScore(teamId, delta, reason.trim());
    }
  });

  document.addEventListener("mousedown", (e) => {
    if (e.target.hasAttribute && e.target.hasAttribute("data-modal-backdrop")) {
      closeModal();
    }
  });

  document.addEventListener("fullscreenchange", () => {
    renderHeader();
  });

  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (enlargedImage) {
        e.preventDefault();
        enlargedImage = false;
        renderModal();
        return;
      }
      if (modal) {
        e.preventDefault();
        closeModal();
        return;
      }
    }

    if (modal && e.key === "Tab") {
      const focusables = getModalFocusables();
      if (!focusables.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
      return;
    }

    if (isLeaderboard) return;
    const target = e.target;
    const inEditable = !!target?.closest("input, textarea, select, [contenteditable='true']");
    if (modal || enlargedImage || inEditable || e.metaKey || e.ctrlKey || e.altKey) return;

    if (e.code === "Space") {
      if (target?.closest("button, a, [role='button'], summary")) return;
      if (!store.session.activeQuestion && !store.session.rapid) return;
      e.preventDefault();
      if (store.session.rapid && rapidPhase(store.session.rapid) !== "live") return;
      Actions.toggleTimer();
      return;
    }

    const key = e.key.toLowerCase();
    if (key === "r") {
      if (store.session.rapid && !store.session.rapid.finished) {
        e.preventDefault();
        Actions.rapidReveal();
      } else if (store.session.activeQuestion) {
        e.preventDefault();
        Actions.revealAnswer();
      }
    } else if (key === "u") {
      e.preventDefault();
      Actions.undo();
    }
  });

  // ---------- Hydrate & Boot ----------
  function hydrate() {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object" && parsed.version === 1 && parsed.session) {
          store.session = sanitizeSession(parsed.session);
          store.history = Array.isArray(parsed.history)
            ? parsed.history.slice(-40).map((h) => sanitizeSession(h))
            : [];
          rapidTeamId = store.session.activeTeamId;
        }
      }
    } catch {}
    try {
      const preference = window.localStorage.getItem(SOUND_KEY);
      if (preference !== null) store.session.sound = preference === "true";
    } catch {}
    hydrated = true;
    saveState = "saved";
    prevTimerSnapshot = {
      remaining: store.session.timer.remaining,
      running: store.session.timer.running,
    };
    renderAll();
  }

  if (isLeaderboard) {
    window.addEventListener("storage", event => {
      if (event.key !== STORAGE_KEY && event.key !== null) return;
      let next = null;
      try { next = event.newValue ? JSON.parse(event.newValue) : null; } catch { return; }
      store.session = sanitizeSession(next?.session);
      renderAll();
    });
  }

  hydrate();
})();
