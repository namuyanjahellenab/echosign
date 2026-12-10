// Welcome slides: Next / Skip / Get started, dots, swipe (touch or mouse drag) and arrow keys.

const $ = (sel) => document.querySelector(sel);

export function initWelcome({ onFinish }) {
  const screen = document.querySelector('section[data-route="welcome"]');
  const viewport = $('#welcome-viewport');
  const track = $('#welcome-track');
  const slides = [...track.children];
  const dots = [...document.querySelectorAll('#welcome-dots .dot')];
  const next = $('#welcome-next');
  const hint = $('#welcome-hint');
  const last = slides.length - 1;
  let index = 0;

  function go(i) {
    index = Math.max(0, Math.min(last, i));
    track.style.transform = `translateX(${-index * 100}%)`;
    slides.forEach((slide, k) => {
      const current = k === index;
      slide.inert = !current;                 // off-screen slides are not focusable
      slide.setAttribute('aria-hidden', String(!current));
    });
    dots.forEach((dot, k) => dot.setAttribute('aria-current', String(k === index)));
    next.textContent = index === last ? 'Get started' : 'Next';
    hint.hidden = index === last;
  }

  next.addEventListener('click', () => (index === last ? onFinish() : go(index + 1)));
  $('#welcome-skip').addEventListener('click', onFinish);
  dots.forEach((dot) => dot.addEventListener('click', () => go(Number(dot.dataset.slide))));

  document.addEventListener('keydown', (e) => {
    if (screen.hidden || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.target instanceof Element && e.target.closest('input, textarea, select')) return;
    if (e.key === 'ArrowRight') { go(index + 1); e.preventDefault(); }
    if (e.key === 'ArrowLeft') { go(index - 1); e.preventDefault(); }
  });

  // Swipe: follow the finger (or mouse), then settle on the nearest slide.
  let drag = null;
  viewport.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, active: false, width: viewport.clientWidth };
  });
  viewport.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    if (!drag.active) {
      if (Math.abs(dx) < 8 || Math.abs(dx) < Math.abs(dy)) return;
      drag.active = true;
      viewport.setPointerCapture(e.pointerId);
      viewport.classList.add('is-dragging');
    }
    // Resist at the first and last slide.
    const atEdge = (index === 0 && dx > 0) || (index === last && dx < 0);
    drag.dx = atEdge ? dx / 3 : dx;
    track.style.transform = `translateX(calc(${-index * 100}% + ${drag.dx}px))`;
  });
  const end = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const { active, dx, width } = drag;
    drag = null;
    viewport.classList.remove('is-dragging');
    if (!active) return;
    const threshold = Math.min(60, width * 0.15);
    if (dx <= -threshold) go(index + 1);
    else if (dx >= threshold) go(index - 1);
    else go(index);
  };
  viewport.addEventListener('pointerup', end);
  viewport.addEventListener('pointercancel', end);

  go(0);
  return { reset: () => go(0) };
}
