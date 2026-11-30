/* What ties a video to the app's clock. processor/processor/sync.py reads what this writes. */

export type SyncKind = "start" | "end";

/** How long one code stays up, and how many there are. Under 3 flashes a second, to be safe to look at. */
export const SLOT_MS = 200;
export const SLOTS = 24;

/** The app's clock: ms since 1970, steady while the page is open and finer than Date.now. */
export const clockNow = () => performance.timeOrigin + performance.now();
export const toClock = (performanceTime: number) =>
  Math.round((performance.timeOrigin + performanceTime) * 10) / 10;

/** One code: session, which flash, which code of it, and when it went up. */
export const syncText = (session: string, kind: SyncKind, slot: number, clock: number) =>
  `CUBESYNC ${session} ${kind} ${slot} ${clock.toFixed(1)}`;

export const BEEP = { start: 2000, stop: 2600, sync: 3200 } as const; // Hz
export const BEEP_MS = 80;

let audio: AudioContext | null = null;
/** Has to be called from a click or key press, or browsers keep it silent. */
export function prepareBeep() {
  try {
    audio ??= new AudioContext({ latencyHint: "interactive" });
    void audio.resume();
  } catch {
    // no sound on this device; the beeps are only a check
  }
}
export function beep(kind: keyof typeof BEEP) {
  if (audio?.state !== "running") return;
  const tone = audio.createOscillator();
  const volume = audio.createGain();
  const now = audio.currentTime;
  tone.frequency.value = BEEP[kind];
  volume.gain.setValueAtTime(0.5, now);
  volume.gain.setValueAtTime(0.5, now + BEEP_MS / 1000 - 0.01);
  volume.gain.linearRampToValueAtTime(0, now + BEEP_MS / 1000);
  tone.connect(volume).connect(audio.destination);
  tone.start(now);
  tone.stop(now + BEEP_MS / 1000);
}
