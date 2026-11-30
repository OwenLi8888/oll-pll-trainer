"""An independent check of the sync: the app beeps at every start and stop.

The sync never uses the beeps, so how far each one is from where the sync puts it is a true
measure of the error. Sound reaches the video a little late, by the same amount each time; the
beep in the sync flash shows how much.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np

from .sync import SLOT_MS, Clock, Code
from .video import AUDIO_RATE

TONES = {"start": 2000.0, "stop": 2600.0, "sync": 3200.0}
SEARCH = 0.35  # s either side
SMOOTH = 0.012
MIN_PEAK = 4.0  # times the usual level


@dataclass(frozen=True)
class Beep:
    solveId: str
    kind: str
    error_ms: float | None  # None when it was not heard


def onset(samples: np.ndarray, tone: float) -> float | None:
    """When a tone starts, in seconds from the first sample."""
    n = max(1, int(SMOOTH * AUDIO_RATE))
    if len(samples) < 4 * n:
        return None
    t = np.arange(len(samples)) / AUDIO_RATE
    kernel = np.ones(n) / n

    def level(f: float) -> np.ndarray:
        turned = samples * np.exp(-2j * np.pi * f * t)
        return np.abs(np.convolve(turned, kernel, mode="same"))

    here = level(tone)
    # A knock or a timer click is loud at every pitch. Only what stands out at this one counts.
    own = np.maximum(here - np.maximum(level(tone - 300), level(tone + 300)), 0)
    peak = float(own.max())
    if peak < MIN_PEAK * (float(np.median(here)) + 1e-6):
        return None
    top = int(own.argmax())
    below = np.nonzero(own[:top] < peak / 2)[0]
    return float(below[-1] + 1) / AUDIO_RATE if len(below) else None


def check(
    audio: tuple[float, np.ndarray],
    clock: Clock,
    solves: list[dict],
    readings: list[tuple[float, Code]],
) -> tuple[list[Beep], float | None]:
    """Each beep's error in ms, and the delay of sound that was taken off."""
    begins, samples = audio

    def late(at: float, tone: float) -> float | None:
        t = clock.time(at)
        i = int((t - SEARCH - begins) * AUDIO_RATE)
        j = int((t + SEARCH - begins) * AUDIO_RATE)
        if i < 0 or j > len(samples):
            return None
        found = onset(samples[i:j], tone)
        return None if found is None else (begins + i / AUDIO_RATE + found - t) * 1000

    firsts = {round(c.clock - c.slot * SLOT_MS, -1): c.clock - c.slot * SLOT_MS for _, c in readings}
    heard = [d for d in (late(at, TONES["sync"]) for at in firsts.values()) if d is not None]
    delay = float(np.median(heard)) if heard else None
    out = []
    for s in solves:
        for kind, at in (("start", s["startedAt"]), ("stop", s["stoppedAt"])):
            d = late(at, TONES[kind])
            out.append(Beep(s["solveId"], kind, None if d is None else d - (delay or 0.0)))
    return out, delay
