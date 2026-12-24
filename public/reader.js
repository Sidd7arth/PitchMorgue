import { getDocument, GlobalWorkerOptions } from '/pdfjs/build/pdf.mjs';
import { el, errorMessage, find, getSharedDeck, sharedPdfUrl } from './client.js';
import { startTracking } from './tracking.js';

GlobalWorkerOptions.workerSrc = '/pdfjs/build/pdf.worker.mjs';

/**
 * @typedef {{
 *   element: HTMLElement,
 *   figure: HTMLDivElement,
 *   placeholder: HTMLParagraphElement,
 *   number: number,
 *   canvas: HTMLCanvasElement | null,
 *   rendering: boolean,
 *   nearby: boolean
 * }} SlideFrame
 */

async function openReader() {
  const token = location.pathname.split('/').at(-1);
  if (!token) throw new Error('This share link is missing its token.');
  const status = find(document, '#reader-status', 'p');
  const { title, pages } = await getSharedDeck(token);
  find(document, '#reader-title', 'h1').textContent = title;
  document.title = title + ' | PitchMorgue';

  const pdf = await getDocument({
    url: sharedPdfUrl(token),
    cMapUrl: '/pdfjs/cmaps/',
    standardFontDataUrl: '/pdfjs/standard_fonts/',
    wasmUrl: '/pdfjs/wasm/',
  }).promise;
  if (pdf.numPages !== pages) throw new Error('This PDF could not be displayed.');

  const layout = await Promise.all(Array.from({ length: pages }, (_, index) =>
    pdf.getPage(index + 1).catch(() => null),
  ));
  /** @type {SlideFrame[]} */
  const frames = [];
  const root = find(document, '#slides', 'div');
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

  /** @param {SlideFrame} frame */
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

  /** @type {Map<Element, SlideFrame>} */
  const frameByElement = new Map(frames.map((frame) => [frame.element, frame]));
  const observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      const frame = frameByElement.get(entry.target);
      if (!frame) continue;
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

  const controls = find(document, '#reader-controls', 'div');
  const pageInput = find(document, '#slide-number', 'input');
  const next = find(document, '#next', 'button');
  const previous = find(document, '#previous', 'button');
  const progress = find(document, '#document-progress', 'progress');
  const header = find(document, '.reader-header', 'header');
  pageInput.max = String(pages);
  find(document, '#slide-total', 'span').textContent = '/ ' + pages;
  controls.hidden = false;
  status.hidden = true;

  let current = 1;
  /** @param {number} number */
  function goTo(number) {
    const requested = Number.isFinite(number) ? Math.trunc(number) : current;
    const index = Math.max(1, Math.min(pages, requested));
    pageInput.value = String(index);
    frames[index - 1]?.element.scrollIntoView({ block: 'start' });
  }
  previous.addEventListener('click', () => goTo(current - 1));
  next.addEventListener('click', () => goTo(current + 1));
  pageInput.addEventListener('change', () => goTo(pageInput.valueAsNumber));

  function refreshPosition() {
    const top = header.getBoundingClientRect().bottom;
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
    if (document.activeElement !== pageInput) pageInput.value = String(current);
    previous.disabled = current === 1;
    next.disabled = current === pages;
    const bounds = root.getBoundingClientRect();
    const end = (frames.at(-1)?.figure.getBoundingClientRect().bottom ?? bounds.bottom) + scrollY;
    const start = bounds.top + scrollY;
    const depth = Math.round(100 * Math.max(0, Math.min(1, (innerHeight + scrollY - start) / Math.max(1, end - start))));
    progress.value = depth;
    return { active, visibleThrough, depth };
  }

  startTracking(token, pages, refreshPosition);
}

openReader().catch((error) => {
  const status = find(document, '#reader-status', 'p');
  status.textContent = errorMessage(error);
  status.classList.add('error');
});
