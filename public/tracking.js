import { api, postJson } from './client.js';

function createVisitor() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes, (value) => value.toString(16).padStart(2, '0')).join('');
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}

function visitorForLink(endpoint) {
  const key = 'pitchmorgue-visitor:' + endpoint;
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

export function startTracking(endpoint, pages, measure) {
  const times = Array(pages).fill(0);
  const sessionEndpoint = endpoint + '/sessions';
  const visitor = visitorForLink(endpoint);
  let session;
  let opening = false;
  let active = 0;
  let furthest = 0;
  let depth = 0;
  let last = performance.now();
  let paused = document.hidden;
  let pendingFrame;

  function sample() {
    const now = performance.now();
    if (!paused && active) times[active - 1] += Math.min(5000, now - last);
    last = now;
    if (document.hidden) return;
    const position = measure();
    active = position.active;
    furthest = Math.max(furthest, position.visibleThrough);
    depth = Math.max(depth, position.depth);
  }

  async function flush() {
    sample();
    if (!session) {
      if (opening || document.hidden) return;
      opening = true;
      try {
        const result = await api(sessionEndpoint, postJson({ visitor }));
        session = sessionEndpoint + '/' + result.id;
      } catch {
        return;
      } finally {
        opening = false;
      }
    }

    if (!furthest) return;
    const payload = JSON.stringify({
      furthest,
      depth,
      times: times.slice(0, furthest).map(Math.round),
    });
    if (document.hidden && navigator.sendBeacon?.('/api' + session, new Blob([payload], { type: 'application/json' }))) {
      return;
    }
    try {
      await fetch('/api' + session, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: payload,
        keepalive: true,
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
