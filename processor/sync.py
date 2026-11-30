"""Finding the sync flash in a video and turning the app's clock into video time.

The app shows a series of QR codes, each saying when it went up (src/lib/sync.ts). Every change
from one code to the next pins one moment of the app's clock to within a frame or two of video.
"""

from __future__ import annotations

import re
from collections.abc import Iterator
from dataclasses import dataclass

import cv2
import numpy as np

from .video import Video

SLOT_MS = 200.0
SLOTS = 24
# A browser hands over a picture about this long before the screen shows it.
DISPLAY_MS = 20.0
SIDE = 1280
# Slow motion that was saved at normal speed plays this many times longer.
STRETCHES = (1, 2, 4, 5, 8, 10)
MAX_SPEED_ERROR = 0.02  # within one flash
MAX_DRIFT = 0.001  # clocks are never this far apart; a speed ramp is
WINDOW = 0.5

CODE = re.compile(r"^CUBESYNC ([a-z0-9]{1,24}) (start|end) (\d{1,3}) (\d{1,14}\.\d)$")


class SyncError(Exception):
    """Says what is wrong and what to do about it."""


@dataclass(frozen=True)
class Code:
    session: str
    kind: str
    slot: int
    clock: float  # ms since 1970


@dataclass(frozen=True)
class Edge:
    """The moment one code replaced another."""

    kind: str
    clock: float  # ms, when the new code went up
    time: float  # s of video, the middle of when it could have happened
    slack: float  # s either way


@dataclass(frozen=True)
class Clock:
    """App clock to video time."""

    origin: float  # ms since 1970
    offset: float  # s of video at the origin
    stretch: float  # s of video for each s of the app's clock
    edges: int
    residual_ms: float  # typical error of one edge
    drift_ppm: float | None  # None when there was no flash at the end

    def time(self, clock: float) -> float:
        return self.offset + (clock - self.origin) / 1000 * self.stretch

    @property
    def error_ms(self) -> float:
        """Standard error of the offset."""
        return self.residual_ms / max(1, self.edges) ** 0.5


def parse(text: str) -> Code | None:
    m = CODE.match(text)
    return Code(m[1], m[2], int(m[3]), float(m[4])) if m else None


class Reader:
    """Reads codes, looking first where the last one was."""

    def __init__(self) -> None:
        self.detector = cv2.QRCodeDetector()
        self.box: tuple[int, int, int, int] | None = None

    def read(self, image: np.ndarray, only_box: bool = False) -> Code | None:
        if self.box:
            x0, y0, x1, y1 = self.box
            code = self._decode(image[y0:y1, x0:x1], x0, y0)
            if code or only_box:
                return code
        return self._decode(image, 0, 0)

    def _decode(self, image: np.ndarray, dx: int, dy: int) -> Code | None:
        if min(image.shape[:2]) < 30:
            return None
        try:
            text, corners, _ = self.detector.detectAndDecode(image)
        except cv2.error:  # the detector throws on some shapes it half finds
            return None
        code = parse(text) if text else None
        if code and corners is not None:
            p = corners.reshape(-1, 2) + (dx, dy)
            margin = 0.25 * float(np.ptp(p, axis=0).max())
            x0, y0 = np.maximum(p.min(0) - margin, 0).astype(int)
            x1, y1 = (p.max(0) + margin).astype(int)
            self.box = (int(x0), int(y0), int(x1), int(y1))
        return code


def _coarse(video: Video, session: str) -> list[float]:
    """Some times at which a code of this session is readable, at least one per flash."""
    reader = Reader()

    def hits(images: Iterator[tuple[float, np.ndarray]]) -> list[tuple[float, Code]]:
        found = []
        for t, image in images:
            code = reader.read(image)
            if code:
                found.append((t, code))
        return found

    found = hits(video.keyframes(max_side=SIDE))
    if not any(c.kind == "start" and c.session == session for _, c in found):
        # Keyframes can be far apart, or all blurred. Look at ten frames a second instead.
        step, last = 0.1, -1.0

        def some() -> Iterator[tuple[float, np.ndarray]]:
            nonlocal last
            for t, image in video.frames(video.start, video.end, gray=True, max_side=SIDE):
                if t >= last + step:
                    last = t
                    yield t, image

        found = hits(some())
    others = {c.session for _, c in found} - {session}
    mine = [t for t, c in found if c.session == session]
    if not mine:
        raise SyncError(
            f"This video shows session {', '.join(sorted(others))}, not {session}."
            if others
            else "No sync code could be read. Film the screen at full brightness, close enough to fill most of the picture."
        )
    return mine


def _dense(video: Video, around: list[float], session: str) -> list[tuple[float, Code]]:
    """Every frame with a readable code, following each flash out from where it was found."""
    out: dict[float, Code] = {}
    for hit in sorted(around):
        if any(abs(hit - t) < 1e-6 for t in out):
            continue
        for way in (-1, 1):
            reader = Reader()
            for t, image in video.frames(hit, hit, gray=True, max_side=SIDE):
                reader.read(image)
            edge, quiet = hit, 0.0
            # Give up once nothing has been readable for a while. Codes go by slower in stretched video.
            while quiet < 3.0 and video.start - WINDOW < edge < video.end + WINDOW:
                a, b = sorted((edge, edge + way * WINDOW))
                seen = False
                for t, image in video.frames(a, b, gray=True, max_side=SIDE):
                    if t in out:
                        seen = True
                        continue
                    code = reader.read(image, only_box=False if not seen else True)
                    if code and code.session == session:
                        out[t] = code
                        seen = True
                quiet = 0.0 if seen else quiet + WINDOW
                edge += way * WINDOW
    return sorted(out.items())


def edges(readings: list[tuple[float, Code]]) -> list[Edge]:
    """Where one code gave way to the next. Codes with any missing between them say nothing."""
    out = []
    for (t0, a), (t1, b) in zip(readings, readings[1:]):
        gap = b.clock - a.clock
        if a.kind == b.kind and b.slot == a.slot + 1 and 0 < gap < 2 * SLOT_MS:
            out.append(Edge(b.kind, b.clock, (t0 + t1) / 2, (t1 - t0) / 2))
    return out


def _median_line(x: np.ndarray, y: np.ndarray) -> float:
    """Slope that a few bad points cannot move."""
    i, j = np.triu_indices(len(x), 1)
    far = np.abs(x[j] - x[i]) > 1e-9
    return float(np.median((y[j] - y[i])[far] / (x[j] - x[i])[far]))


def fit(found: list[Edge]) -> Clock:
    start = [e for e in found if e.kind == "start"]
    end = [e for e in found if e.kind == "end"]
    if len(start) < 4:
        raise SyncError(
            f"Only {len(start)} code changes could be read in the first sync flash. "
            "Keep the screen in view until the codes stop."
        )
    origin = start[0].clock

    def xy(es: list[Edge]) -> tuple[np.ndarray, np.ndarray]:
        x = np.array([(e.clock - origin + DISPLAY_MS) / 1000 for e in es])
        return x, np.array([e.time for e in es])

    x, y = xy(start)
    speed = _median_line(x, y)
    stretch = float(min(STRETCHES, key=lambda s: abs(speed / s - 1)))
    if abs(speed / stretch - 1) > MAX_SPEED_ERROR:
        raise SyncError(
            f"The video plays {speed:.2f} times slower than real time, which no camera does. "
            "Copy the original from the phone: an edited or shared slow motion video changes speed."
        )
    offset = float(np.median(y - stretch * x))
    drift = None
    if len(end) >= 4:
        xe, ye = xy(end)
        # Without drift the end flash would be exactly where the first one says.
        off = float(np.median(ye - stretch * xe)) - offset
        apart = float(np.median(xe) - np.median(x))
        drift = off / (stretch * apart)
        # Edges are only known to a frame or so, which looks like drift when the flashes are close.
        frames = 2 * float(np.median([e.slack for e in start + end]))
        if abs(off) > MAX_DRIFT * stretch * apart + 2 * frames:
            raise SyncError(
                f"The two sync flashes disagree by {off / stretch * 1000:.0f} ms, too much for clock drift. "
                "Copy the original from the phone, and keep the page open from start to end."
            )
        stretch *= 1 + drift
        x, y = np.concatenate([x, xe]), np.concatenate([y, ye])
        offset = float(np.median(y - stretch * x))
    # Keep edges that fit; a misread time cannot pull the answer.
    r = y - stretch * x - offset
    keep = np.abs(r) < max(3 * 1.4826 * float(np.median(np.abs(r))), 0.004 * stretch)
    offset += float(np.mean(r[keep]))
    residual = float(np.std(r[keep])) / stretch * 1000
    return Clock(
        origin,
        # DISPLAY_MS belongs to the screen, not to the solves.
        offset,
        stretch,
        int(keep.sum()),
        residual,
        None if drift is None else drift * 1e6,
    )


def find(video: Video, session: str) -> tuple[Clock, list[tuple[float, Code]]]:
    readings = _dense(video, _coarse(video, session), session)
    return fit(edges(readings)), readings
