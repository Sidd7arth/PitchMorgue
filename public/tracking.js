import { sendMeasurements, startSession } from './client.js';

function createVisitor() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  const view = new DataView(bytes.buffer);
  view.setUint8(6, (view.getUint8(6) & 15) | 64);
  view.setUint8(8, (view.getUint8(8) & 63) | 128);
  const hex = Array.from(bytes, (value) => value.toString(16).padStart(2, '0')).join('');
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}

/** @param {string} token */
function visitorForLink(token) {
  const key = 'pitchmorgue-visitor:/read/' + token;
  const fresh = createVisitor();
  try {
    const saved = localStorage.getItem(key);
    if (saved && /^[0-9a-f-]{36}$/.test(saved)) return saved;
    localStorage.setItem(key, fresh);
  } catch {
    // Reading still works when the browser blocks local storage.
  }
  return fresh;
}

/**
 * @param {string} token
 * @param {number} pages
 * @param {() => { active: number, visibleThrough: number, depth: number }} measure
 */
export function startTracking(token, pages, measure) {
  const times = Array.from({ length: pages }, () => 0);
  const visitor = visitorForLink(token);
  /** @type {string | undefined} */
  let sessionId;
  let opening = false;
  let active = 0;
  let furthest = 0;
  let depth = 0;
  let last = performance.now();
  let paused = document.hidden;
  /** @type {number | undefined} */
  let pendingFrame;

  function sample() {
    const now = performance.now();
    const elapsed = times[active - 1];
    if (!paused && elapsed !== undefined) times[active - 1] = elapsed + Math.min(5000, now - last);
    last = now;
    if (document.hidden) return;
    const position = measure();
    active = position.active;
    furthest = Math.max(furthest, position.visibleThrough);
    depth = Math.max(depth, position.depth);
  }

  async function flush() {
    sample();
    if (!sessionId) {
      if (opening || document.hidden) return;
      opening = true;
      try {
        const session = await startSession(token, { visitor });
        sessionId = session.id;
      } catch {
        return;
      } finally {
        opening = false;
      }
    }

    if (!furthest) return;
    try {
      await sendMeasurements(token, sessionId, {
        furthest,
        depth,
        times: times.slice(0, furthest).map(Math.round),
      });
    } catch {
      // The next cumulative update will include this time.
    }
  }

  function updatePosition() {
    if (pendingFrame) return;
    pendingFrame = requestAnimationFrame(() => {
      pendingFrame = undefined;
      sample();
    });
  }

  document.addEventListener('visibilitychange', () => {
    sample();
    paused = document.hidden;
    void flush();
  });
  addEventListener('scroll', updatePosition, { passive: true });
  addEventListener('resize', updatePosition);
  addEventListener('pagehide', () => {
    void flush();
    paused = true;
  });
  addEventListener('pageshow', () => {
    last = performance.now();
    paused = document.hidden;
    updatePosition();
  });

  void flush();
  setInterval(() => { if (!document.hidden) void flush(); }, 3000);
}
