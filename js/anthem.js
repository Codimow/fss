// National anthem button on the home page: Sayaun Thunga Phool Ka, US Navy Band recording (public domain).
(() => {
  const button = document.querySelector('.anthem');
  const anthem = new Audio('sounds/nepal-anthem.mp3');
  anthem.preload = 'none';

  function show(playing) {
    button.setAttribute('aria-pressed', String(playing));
    button.querySelector('span').textContent = playing ? 'Stop anthem' : 'National anthem';
  }
  function stop() {
    anthem.pause();
    anthem.currentTime = 0;
    show(false);
  }

  button.addEventListener('click', event => {
    event.preventDefault();
    if (!anthem.paused) return stop();
    show(true);
    anthem.play().catch(() => show(false));
  });
  anthem.addEventListener('ended', stop);
  // Leaving the page or starting the quiz stops it.
  document.querySelector('.play').addEventListener('click', stop);
  window.addEventListener('pagehide', stop);
})();
