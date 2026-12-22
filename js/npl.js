// Nepal Premier League round: "SIX!" or "OUT!" when the host marks an answer.
(() => {
  "use strict";
  const ball = '<svg class="ball" viewBox="0 0 100 100"><circle cx="50" cy="50" r="46" fill="#c3202c"/><path d="M36 8q22 42 0 84M50 5q22 45 0 90" fill="none" stroke="#fff" stroke-width="3" stroke-dasharray="6 4"/></svg>';
  const stumps = '<svg class="stumps" viewBox="0 0 200 220">'
    + [52, 92, 132].map(x => `<rect class="stump" x="${x}" y="30" width="16" height="190" rx="7" fill="#f4d9a0" stroke="#06092a" stroke-width="4"/>`).join("")
    + [58, 100].map(x => `<rect class="bail" x="${x}" y="18" width="42" height="12" rx="6" fill="#ffc52e" stroke="#06092a" stroke-width="4"/>`).join("")
    + "</svg>";
  let audio;

  // Bat crack for a six, falling thud for a wicket. Follows the quiz's sound toggle.
  function sound(six) {
    let enabled = true;
    try { enabled = localStorage.getItem("quiz-mania-sound") !== "false"; } catch {}
    if (!enabled || !window.AudioContext) return;
    audio ??= new AudioContext();
    audio.resume();
    const now = audio.currentTime;
    for (const [from, to, at, length] of six
      ? [[1400, 180, 0, .09], [520, 1040, .12, .5], [780, 1560, .2, .55]]
      : [[220, 60, 0, .35], [160, 45, .16, .45]]) {
      const note = audio.createOscillator();
      const gain = audio.createGain();
      note.type = six ? "triangle" : "square";
      note.frequency.setValueAtTime(from, now + at);
      note.frequency.exponentialRampToValueAtTime(to, now + at + length);
      gain.gain.setValueAtTime(six ? .16 : .09, now + at);
      gain.gain.exponentialRampToValueAtTime(.001, now + at + length);
      note.connect(gain).connect(audio.destination);
      note.start(now + at);
      note.stop(now + at + length);
    }
  }

  // Capture phase: the quiz re-renders the button away during its own click handler.
  document.addEventListener("click", event => {
    const button = event.target.closest?.('[data-question^="npl"] :is([data-action="score-correct"], [data-action="score-wrong"])');
    if (!button || button.disabled || button.textContent.includes("Cancel")) return;
    const six = button.dataset.action === "score-correct";
    document.querySelector(".npl-fx")?.remove();
    const layer = document.createElement("div");
    layer.className = six ? "npl-fx six" : "npl-fx out";
    layer.setAttribute("aria-hidden", "true");
    layer.innerHTML = (six ? ball : stumps) + `<strong>${six ? "SIX!" : "OUT!"}</strong>`;
    document.body.append(layer);
    setTimeout(() => layer.remove(), 1700);
    sound(six);
  }, true);
})();
