import { getDocument, GlobalWorkerOptions } from '/pdfjs/build/pdf.mjs';
import { api, el } from './client.js';
import { startTracking } from './tracking.js';

GlobalWorkerOptions.workerSrc = '/pdfjs/build/pdf.worker.mjs';

async function openReader() {
  const token = location.pathname.split('/').at(-1);
  const endpoint = '/read/' + token;
  const status = document.querySelector('#reader-status');
  const { title, pages } = await api(endpoint);
  document.querySelector('#reader-title').textContent = title;
  document.title = title + ' | PitchMorgue';

  const pdf = await getDocument({
    url: '/api' + endpoint + '/pdf',
    cMapUrl: '/pdfjs/cmaps/',
    standardFontDataUrl: '/pdfjs/standard_fonts/',
    wasmUrl: '/pdfjs/wasm/',
    isEvalSupported: false,
  }).promise;
  if (pdf.numPages !== pages) throw new Error('This PDF could not be displayed.');

  const layout = await Promise.all(Array.from({ length: pages }, (_, index) =>
    pdf.getPage(index + 1).catch(() => null),
  ));
  const frames = [];
  const root = document.querySelector('#slides');
  for (let number = 1; number <= pages; number++) {
    const element = el('section', 'slide');
    element.setAttribute('aria-label', 'Slide ' + number);
    element.id = 'slide-' + number;
    const figure = el('div', 'slide-figure');
    const viewport = layout[number - 1]?.getViewport({ scale: 1 });
    if (viewport) figure.style.aspectRatio = viewport.width + ' / ' + viewport.height;
    const placeholder = el('p', 'muted slide-placeholder', 'Loading slide ' + number + '…');
    figure.append(placeholder);
    element.append(el('h2', 'sr-only', 'Slide ' + number), figure, el('span', 'slide-caption', String(number)));
    frames.push({ element, figure, placeholder, number, canvas: null, rendering: false, nearby: false });
    root.append(element);
  }

  async function paint(frame) {
    if (frame.canvas || frame.rendering) return;
    frame.rendering = true;
    const canvas = document.createElement('canvas');
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', 'Slide ' + frame.number);
    try {
      const page = layout[frame.number - 1];
      if (!page) throw new Error('Unavailable PDF page');
      if (!frame.nearby) return;
      const original = page.getViewport({ scale: 1 });
      const display = Math.min(frame.figure.clientWidth * Math.min(devicePixelRatio, 2), 1800);
      const scale = Math.min(display / original.width, 2200 / original.height);
      const viewport = page.getViewport({ scale });
      canvas.width = Math.max(1, Math.ceil(viewport.width));
      canvas.height = Math.max(1, Math.ceil(viewport.height));
      frame.figure.prepend(canvas);
      await page.render({ canvas, viewport }).promise;
      if (frame.nearby) {
        frame.canvas = canvas;
        frame.placeholder.hidden = true;
      }
    } catch {
      frame.placeholder.textContent = 'Slide ' + frame.number + ' could not be displayed.';
    } finally {
      if (frame.canvas !== canvas) canvas.remove();
      frame.rendering = false;
    }
  }

  const frameByElement = new Map(frames.map((frame) => [frame.element, frame]));
  const observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      const frame = frameByElement.get(entry.target);
      frame.nearby = entry.isIntersecting;
      if (frame.nearby) {
        void paint(frame);
      } else if (frame.canvas) {
        frame.canvas.width = 1;
        frame.canvas.height = 1;
        frame.canvas.remove();
        frame.canvas = null;
        frame.placeholder.hidden = false;
      }
    }
  }, { rootMargin: '100% 0px' });
  frames.forEach(({ element }) => observer.observe(element));

  const controls = document.querySelector('#reader-controls');
  const pageInput = document.querySelector('#slide-number');
  const next = document.querySelector('#next');
  const previous = document.querySelector('#previous');
  const progress = document.querySelector('#document-progress');
  pageInput.max = pages;
  document.querySelector('#slide-total').textContent = '/ ' + pages;
  controls.hidden = false;
  status.hidden = true;

  let current = 1;
  function goTo(number) {
    const index = Math.max(1, Math.min(pages, Number(number) || current));
    pageInput.value = index;
    frames[index - 1].element.scrollIntoView({ block: 'start' });
  }
  previous.addEventListener('click', () => goTo(current - 1));
  next.addEventListener('click', () => goTo(current + 1));
  pageInput.addEventListener('change', () => goTo(pageInput.valueAsNumber));

  function refreshPosition() {
    const top = document.querySelector('.reader-header').getBoundingClientRect().bottom;
    let active = 0;
    let firstVisible = 0;
    let visibleThrough = 0;
    for (const { figure, number } of frames) {
      const rect = figure.getBoundingClientRect();
      if (rect.top >= innerHeight) break;
      const visible = Math.max(0, Math.min(rect.bottom, innerHeight) - Math.max(rect.top, top));
      if (visible > 0 && !firstVisible) firstVisible = number;
      if (visible >= Math.min(64, rect.height / 4)) {
        visibleThrough = number;
        if (!active) active = number;
      }
    }
    active ||= firstVisible;
    current = active || current;
    if (document.activeElement !== pageInput) pageInput.value = current;
    previous.disabled = current === 1;
    next.disabled = current === pages;
    const end = frames.at(-1).figure.getBoundingClientRect().bottom + scrollY;
    const start = root.getBoundingClientRect().top + scrollY;
    const depth = Math.round(100 * Math.max(0, Math.min(1, (innerHeight + scrollY - start) / Math.max(1, end - start))));
    progress.value = depth;
    return { active, visibleThrough, depth };
  }

  startTracking(endpoint, pages, refreshPosition);
}

openReader().catch((error) => {
  const status = document.querySelector('#reader-status');
  status.textContent = error.message;
  status.classList.add('error');
});
