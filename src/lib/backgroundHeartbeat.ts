/**
 * A tiny hidden Worker that ticks inside the page.
 *
 * Chrome/Edge throttle main-thread `setInterval` to ~1/minute in hidden tabs,
 * which delays the dashboard's order poll. A dedicated-worker timer keeps a
 * roughly 15s cadence while the tab is backgrounded (it still cannot run once
 * the browser fully discards the page — that case needs Web Push, see
 * `src/lib/push/webPush.ts`).
 *
 * Falls back to a plain interval where workers are unavailable.
 */

const WORKER_SOURCE = `
  let interval = null;
  let period = 15000;
  self.onmessage = (event) => {
    const data = event.data || {};
    if (data.type === 'start') {
      period = Number(data.ms) > 0 ? Number(data.ms) : 15000;
      if (interval) clearInterval(interval);
      interval = setInterval(() => self.postMessage({ type: 'tick' }), period);
    } else if (data.type === 'stop' && interval) {
      clearInterval(interval);
      interval = null;
    }
  };
`;

export interface BackgroundTicker {
  stop: () => void;
}

/**
 * Calls `onTick` while the page is alive. The first tick happens immediately
 * so callers can replace their own `setInterval` entirely.
 */
export function startBackgroundTicker(onTick: () => void, intervalMs = 15_000): BackgroundTicker {
  let worker: Worker | null = null;
  let fallback: number | null = null;
  let stopped = false;

  const tick = () => {
    if (!stopped) onTick();
  };

  try {
    const blob = new Blob([WORKER_SOURCE], { type: 'application/javascript' });
    const url = URL.createObjectURL(blob);
    worker = new Worker(url);
    URL.revokeObjectURL(url);
    worker.onmessage = (event: MessageEvent) => {
      if (event.data?.type === 'tick') tick();
    };
    worker.postMessage({ type: 'start', ms: intervalMs });
  } catch {
    worker = null;
    fallback = globalThis.setInterval(tick, intervalMs) as unknown as number;
  }

  return {
    stop: () => {
      stopped = true;
      if (worker) {
        worker.postMessage({ type: 'stop' });
        worker.terminate();
        worker = null;
      }
      if (fallback !== null) {
        globalThis.clearInterval(fallback);
        fallback = null;
      }
    },
  };
}
