"""Makes a video of a pretend session where the truth is known.

The scene has a screen showing the app's codes, and a lamp that is lit exactly during each solve.
The lamp is how a test can tell whether the solves were found; the processor never looks at it.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from fractions import Fraction
from pathlib import Path

import av
import cv2
import numpy as np

from processor.sync import SLOT_MS, SLOTS

ORIGIN = 1767225600000.0  # ms since 1970, when the first flash starts
RATE = 48000
TB = 90000
LAMP = (slice(300, 340), slice(20, 60))


@dataclass
class Scene:
    fps: float = 120
    solves: int = 12
    solve_s: float = 1.4
    gap_s: float = 0.8
    lead: float = 1.3  # s of video before the first flash
    drift: float = 0.0  # how much faster the phone's clock runs
    end_flash: bool = True
    stretch: int = 1  # slow motion saved at normal speed
    beeps: bool = True
    sound_late: float = 0.035
    display_ms: float = 20.0
    drop: float = 0.01  # share of frames the camera loses
    ramp: bool = False  # speed changes after the first second of each flash
    session: str = "abc123"
    size: tuple[int, int] = (640, 360)
    times: list[dict] = field(default_factory=list)

    def plan(self) -> tuple[list[dict], float]:
        t = ORIGIN + SLOTS * SLOT_MS + 1000
        solves = []
        for i in range(self.solves):
            start = t + 137.3 * (i % 3)
            stop = start + self.solve_s * 1000 + 61.7 * i
            solves.append(
                {"solveId": f"s{i}", "scramble": "R U", "startedAt": start, "stoppedAt": stop, "mode": "333", "penalty": None}
            )
            t = stop + self.gap_s * 1000
        return solves, t


def _code(text: str, side: int) -> np.ndarray:
    qr = cv2.QRCodeEncoder.create().encode(text)
    qr = cv2.copyMakeBorder(qr, 4, 4, 4, 4, cv2.BORDER_CONSTANT, value=255)
    k = side // qr.shape[0]
    qr = cv2.resize(qr, None, fx=k, fy=k, interpolation=cv2.INTER_NEAREST)
    pad = side - qr.shape[0]
    return cv2.copyMakeBorder(qr, pad // 2, pad - pad // 2, pad // 2, pad - pad // 2, cv2.BORDER_CONSTANT, value=255)


def make(scene: Scene, path: Path) -> dict:
    """Writes the video and returns the session as the app would give it."""
    rng = np.random.default_rng(7)
    solves, after = scene.plan()
    flashes = [("start", ORIGIN)] + ([("end", after + 500)] if scene.end_flash else [])
    last = flashes[-1][1] + (SLOTS * SLOT_MS if scene.end_flash else 0)
    end = max(last, solves[-1]["stoppedAt"] if solves else 0) + 1000
    w, h = scene.size
    # A screen seen a little from the side.
    corners = np.array([[190, 25], [505, 40], [490, 335], [205, 340]], np.float32)
    side = 333
    square = np.array([[0, 0], [side, 0], [side, side], [0, side]], np.float32)
    tilt = cv2.getPerspectiveTransform(square, corners)
    codes: dict[tuple[str, int], np.ndarray] = {}

    def screen(clock: float) -> np.ndarray:
        image = np.full((h, w), 70, np.uint8)
        for kind, begins in flashes:
            slot = int((clock - scene.display_ms - begins) // SLOT_MS)
            if 0 <= slot < SLOTS:
                if (kind, slot) not in codes:
                    text = f"CUBESYNC {scene.session} {kind} {slot} {begins + slot * SLOT_MS:.1f}"
                    codes[kind, slot] = cv2.warpPerspective(_code(text, side), tilt, (w, h), borderValue=70)
                image = codes[kind, slot].copy()
        return image

    speed = 1 + scene.drift

    def video_time(clock: float) -> float:
        return (scene.lead + (clock - ORIGIN) / 1000 * speed) * scene.stretch

    n = int(((end - ORIGIN) / 1000 * speed + scene.lead) * scene.fps)
    with av.open(str(path), "w") as out:
        v = out.add_stream("libx264", rate=Fraction(int(scene.fps)))
        v.width, v.height, v.pix_fmt = w, h, "yuv420p"
        v.time_base = v.codec_context.time_base = Fraction(1, TB)
        v.options = {"preset": "ultrafast", "crf": "26", "g": str(int(scene.fps))}
        a = out.add_stream("aac", rate=RATE, layout="mono") if scene.beeps else None
        before = None
        for i in range(n):
            t = i / scene.fps  # phone seconds
            if rng.random() < scene.drop:
                continue
            clock = ORIGIN + (t - scene.lead) / speed * 1000
            image = screen(clock)
            lit = any(s["startedAt"] <= clock < s["stoppedAt"] for s in solves)
            image[LAMP] = 230 if lit else 20
            # A screen changes over a few ms and a camera blends what it saw.
            blended = image if before is None else cv2.addWeighted(image, 0.8, before, 0.2, 0)
            before = image
            noisy = cv2.GaussianBlur(blended, (3, 3), 0).astype(np.int16) + rng.integers(-6, 7, (h, w), np.int16)
            frame = av.VideoFrame.from_ndarray(np.clip(noisy, 0, 255).astype(np.uint8), format="gray").reformat(format="yuv420p")
            shown = t * scene.stretch
            if scene.ramp and t > scene.lead + 1.5:
                shown = scene.lead + 1.5 + (t - scene.lead - 1.5) * 4
            frame.pts = round((shown + rng.uniform(-0.0004, 0.0004)) * TB) if i else 0
            frame.time_base = Fraction(1, TB)
            out.mux(v.encode(frame))
        out.mux(v.encode())
        if a is not None:
            total = int((n / scene.fps + 1) * RATE)
            sound = rng.normal(0, 0.01, total)
            marks = [(3200, b) for _, b in flashes]
            marks += [(2000, s["startedAt"]) for s in solves] + [(2600, s["stoppedAt"]) for s in solves]
            for tone, clock in marks:
                # Hands and the space bar make noise at the same moment.
                k = int(video_time(clock) * RATE)
                sound[k : k + 400] += rng.normal(0, 0.2, 400)
                k = int((video_time(clock) + scene.sound_late) * RATE)
                m = int(0.08 * RATE)
                sound[k : k + m] += 0.15 * np.sin(2 * np.pi * tone * np.arange(m) / RATE)
            samples = np.clip(sound, -1, 1).astype(np.float32)
            for k in range(0, total - 1024, 1024):
                f = av.AudioFrame.from_ndarray(samples[None, k : k + 1024], format="fltp", layout="mono")
                f.sample_rate, f.pts, f.time_base = RATE, k, Fraction(1, RATE)
                out.mux(a.encode(f))
            out.mux(a.encode())
    return {
        "session": {"id": scene.session, "startedAt": ORIGIN, "view": "UF", "beeps": scene.beeps},
        "solves": solves,
        "algs": [],
        "truth": [(video_time(s["startedAt"]), video_time(s["stoppedAt"])) for s in solves],
    }
