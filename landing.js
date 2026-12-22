(() => {
  const guide = document.querySelector('dialog');
  const pages = guide.querySelector('.pages');
  const links = guide.querySelectorAll('nav a');
  const sound = document.getElementById('sound');
  const expand = document.getElementById('expand');
  const play = document.querySelector('.play');
  const soundKey = 'quiz-mania-sound';
  let audio;

  // One popup page per team, built from the team links along the bottom.
  document.querySelectorAll('.menu footer a').forEach((link, index, links) => {
    const step = (offset, label, path) => {
      const target = links[(index + offset + links.length) % links.length];
      return `<a class="squad-step" data-step="${offset}" href="${target.hash}" aria-label="${label}: ${target.textContent}">
        <svg viewBox="0 0 32 32" aria-hidden="true"><path d="${path}"/></svg></a>`;
    };
    pages.insertAdjacentHTML('beforeend', `
      <section hidden class="squad" id="${link.hash.slice(1)}">
        <div class="squad-bar">
          ${step(-1, 'Previous team', 'M20 6L10 16l10 10')}
          <h2>${QuizArt.teamMascot(index, 96)}${link.textContent}</h2>
          ${step(1, 'Next team', 'M12 6l10 10-10 10')}
        </div>
        ${QuizArt.teamPhotos(index)}
      </section>`);
  });

  function setSound(enabled) {
    sound.setAttribute('aria-pressed', String(enabled));
    sound.title = enabled ? 'Mute sounds' : 'Enable sounds';
  }

  function syncSound() {
    try {
      const preference = localStorage.getItem(soundKey);
      if (preference !== null) {
        setSound(preference === 'true');
      } else {
        const saved = JSON.parse(localStorage.getItem('fss-quiz-2082-session-v1'));
        setSound(saved?.session?.sound !== false);
      }
    } catch {}
  }

  function chime() {
    if (sound.getAttribute('aria-pressed') !== 'true' || !window.AudioContext) return;
    audio ??= new AudioContext();
    if (audio.state === 'suspended') audio.resume();
    const note = audio.createOscillator();
    const volume = audio.createGain();
    const start = audio.currentTime;
    note.frequency.setValueAtTime(590, start);
    note.frequency.exponentialRampToValueAtTime(880, start + .08);
    volume.gain.setValueAtTime(.001, start);
    volume.gain.exponentialRampToValueAtTime(.055, start + .01);
    volume.gain.exponentialRampToValueAtTime(.001, start + .16);
    note.connect(volume).connect(audio.destination);
    note.start(start);
    note.stop(start + .17);
  }

  sound.addEventListener('click', () => {
    const enabled = sound.getAttribute('aria-pressed') !== 'true';
    setSound(enabled);
    try { localStorage.setItem(soundKey, String(enabled)); } catch {}
    chime();
  });
  window.addEventListener('pageshow', syncSound);

  expand.hidden = !document.fullscreenEnabled;
  expand.addEventListener('click', async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      expand.hidden = true;
    }
  });
  document.addEventListener('fullscreenchange', () => {
    const active = Boolean(document.fullscreenElement);
    expand.setAttribute('aria-pressed', String(active));
    expand.title = active ? 'Exit fullscreen' : 'Fullscreen';
  });

  function showGuide() {
    const current = document.getElementById(location.hash.slice(1));
    if (!current || !pages.contains(current) || !current.matches('section')) {
      guide.close();
      return;
    }
    for (const section of pages.children) section.hidden = section !== current;
    for (const link of links) {
      if (link.hash === location.hash || link.hash === '#teams' && current.matches('.squad')) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    }
    guide.setAttribute('aria-label', current.querySelector('h2').textContent);
    if (!guide.open) guide.showModal();
    pages.scrollTop = 0;
  }

  function closeGuide() {
    if (history.state?.fromMenu) history.back();
    else {
      history.replaceState(null, '', location.href.split('#')[0]);
      guide.close();
    }
  }

  document.addEventListener('click', event => {
    const link = event.target.closest('a[href^="#"]');
    if (!link || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (guide.open) history.replaceState(history.state, '', link.hash);
    else history.pushState({ fromMenu: true }, '', link.hash);
    showGuide();
    chime();
  });
  document.getElementById('close').addEventListener('click', closeGuide);
  guide.addEventListener('cancel', event => {
    event.preventDefault();
    closeGuide();
  });
  guide.addEventListener('click', event => {
    if (event.target === guide) closeGuide();
  });
  window.addEventListener('hashchange', showGuide);
  guide.addEventListener('keydown', event => {
    const offset = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (!offset || event.ctrlKey || event.metaKey || event.altKey) return;
    pages.querySelector(`.squad:not([hidden]) [data-step="${offset}"]`)?.click();
  });
  window.addEventListener('keydown', event => {
    if (event.key === 'Enter' && !guide.open && event.target === document.body &&
        !event.ctrlKey && !event.metaKey && !event.altKey && !event.repeat) play.click();
  });
  showGuide();
})();
