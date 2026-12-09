/**
 * Loud new-order alert sound, synthesized with WebAudio (no audio assets).
 * Browsers only allow audio after a user gesture, so the context is
 * unlocked on the first pointer/key interaction and resumed on every play.
 */

let sharedContext: AudioContext | null = null;
let unlocked = false;
/** Silence-only graph kept running so mobile browsers never kill the context. */
let keepAliveStarted = false;

function getContext(): AudioContext | null {
  try {
    if (!sharedContext) {
      const Ctor =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return null;
      sharedContext = new Ctor();
    }
    return sharedContext;
  } catch {
    return null;
  }
}

/** Call from any user gesture so later programmatic alerts can play. */
export function unlockAlertAudio(): void {
  const context = getContext();
  if (!context) return;
  if (context.state === 'suspended') {
    void context.resume().catch(() => undefined);
  }
  unlocked = true;
}

export function isAlertAudioUnlocked(): boolean {
  return unlocked;
}

/**
 * Background-tab hardening.
 *
 * Chrome does not suspend a tab that is producing audio, and Safari/iOS stops
 * an `AudioContext` that has been silent for a while. Both are handled by
 * running a permanently connected zero-gain source once the Owner enables the
 * alert sound, so a new order still rings while the dashboard sits in a
 * background tab.
 *
 * Returns false when WebAudio is unavailable.
 */
export function keepAlertAudioAlive(): boolean {
  const context = getContext();
  if (!context) return false;
  unlockAlertAudio();
  if (keepAliveStarted) return true;

  try {
    const buffer = context.createBuffer(1, context.sampleRate, context.sampleRate);
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    const gain = context.createGain();
    // Audible gain of zero: inaudible, but the tab still counts as playing
    // audio, which keeps timers and the AudioContext from being frozen.
    gain.gain.value = 0;
    source.connect(gain);
    gain.connect(context.destination);
    source.start();
    keepAliveStarted = true;
    return true;
  } catch {
    return false;
  }
}

/**
 * Resumes playback if the browser suspended the context (e.g. after the tab
 * was in the background) and reports whether audio can play right now.
 */
export function ensureAlertAudioRunning(): boolean {
  const context = getContext();
  if (!context) return false;
  const state: string = context.state;
  if (state === 'running') return true;
  // resume() resolves asynchronously; the current alert may not be heard if
  // the browser blocks it, but the next tick is.
  void context.resume().catch(() => undefined);
  return false;
}

/** New order = long siren; ready order = short chirp (falls back silently). */
export function playAttentionSound(kind: 'new-order' | 'ready-order'): boolean {
  return kind === 'new-order' ? playNewOrderSound() : playReadySound();
}

function beep(context: AudioContext, startAt: number, frequency: number, duration = 0.22): void {
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  oscillator.type = 'square';
  oscillator.frequency.setValueAtTime(frequency, startAt);
  // Strong, attention-grabbing volume with a fast attack and clean release.
  gain.gain.setValueAtTime(0.0001, startAt);
  gain.gain.exponentialRampToValueAtTime(0.5, startAt + 0.02);
  gain.gain.setValueAtTime(0.5, startAt + duration - 0.05);
  gain.gain.exponentialRampToValueAtTime(0.0001, startAt + duration);
  oscillator.connect(gain);
  gain.connect(context.destination);
  oscillator.start(startAt);
  oscillator.stop(startAt + duration + 0.05);
}

/**
 * Plays the new-order siren: two rounds of alternating high beeps.
 * Returns false when audio is unavailable/locked so callers can fall back
 * to visual alerts only.
 */
export function playNewOrderSound(): boolean {
  const context = getContext();
  if (!context) return false;
  try {
    if (context.state === 'suspended') {
      void context.resume().catch(() => undefined);
      if (!unlocked) return false;
    }
    // Keep the context from being frozen between alerts while the sound is on.
    keepAlertAudioAlive();
    const start = context.currentTime + 0.05;
    const pattern: [number, number][] = [
      [0, 988],
      [0.28, 1319],
      [0.56, 988],
      [0.84, 1319],
      [1.3, 988],
      [1.58, 1319],
      [1.86, 988],
      [2.14, 1568],
    ];
    for (const [offset, frequency] of pattern) {
      beep(context, start + offset, frequency);
    }
    return true;
  } catch {
    return false;
  }
}

/** Shorter, softer chirp for secondary alerts (e.g. order became Ready). */
export function playReadySound(): boolean {
  const context = getContext();
  if (!context) return false;
  try {
    if (context.state === 'suspended') {
      void context.resume().catch(() => undefined);
      if (!unlocked) return false;
    }
    keepAlertAudioAlive();
    const start = context.currentTime + 0.05;
    beep(context, start, 880, 0.16);
    beep(context, start + 0.2, 1175, 0.2);
    return true;
  } catch {
    return false;
  }
}
