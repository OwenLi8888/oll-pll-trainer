"""Where each solve is in the video, and pictures to check it by."""

from __future__ import annotations

from dataclasses import asdict, dataclass, field
from pathlib import Path

import av
import cv2
import numpy as np

from .sync import Clock
from .video import Video

MAX_MISSING = 0.05
SHEET_STEPS = (-0.2, -0.1, 0.0, 0.1, 0.2)
TILE = 320


@dataclass
class Segment:
    solveId: str
    scramble: str
    start: float  # s of video
    end: float
    startFrame: int
    endFrame: int
    frames: int
    missing: float  # share of frames the camera dropped
    flags: list[str] = field(default_factory=list)

    def json(self) -> dict:
        return asdict(self)


def segment(video: Video, clock: Clock, solves: list[dict]) -> list[Segment]:
    out: list[Segment] = []
    for s in sorted(solves, key=lambda s: s["startedAt"]):
        start, end = clock.time(s["startedAt"]), clock.time(s["stoppedAt"])
        i, j = video.nearest(start), video.nearest(end)
        expected = (end - start) * video.fps
        missing = max(0.0, 1 - (j - i) / expected) if expected > 0 else 0.0
        flags = []
        if start < video.start or end > video.end:
            flags.append("outside-video")
        if end <= start:
            flags.append("bad-times")
        if out and start < out[-1].end:
            flags.append("overlap")
        if missing > MAX_MISSING:
            flags.append("missing-frames")
        out.append(Segment(s["solveId"], s["scramble"], start, end, i, j, j - i + 1, missing, flags))
    return out


def _label(image: np.ndarray, text: str) -> np.ndarray:
    h, w = image.shape[:2]
    image = cv2.resize(image, (TILE, round(h * TILE / w)))
    cv2.rectangle(image, (0, 0), (TILE, 24), (0, 0, 0), -1)
    cv2.putText(image, text, (6, 17), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (255, 255, 255), 1, cv2.LINE_AA)
    return image


def contact_sheet(video: Video, seg: Segment, stretch: float, path: Path) -> None:
    """Frames around the start on top and around the stop below."""
    rows = []
    for name, at in (("start", seg.start), ("stop", seg.end)):
        wanted = {video.nearest(at + d * stretch): None for d in SHEET_STEPS}
        times = video.times[sorted(wanted)]
        got = {}
        for t, image in video.frames(times[0], times[-1], max_side=TILE * 2):
            k = video.nearest(t)
            if k in wanted:
                got[k] = image
        tiles = []
        for d in SHEET_STEPS:
            image = got.get(video.nearest(at + d * stretch))
            if image is None:
                continue
            tiles.append(_label(image, f"{name} {d * 1000:+.0f} ms"))
        if tiles:
            while len(tiles) < len(SHEET_STEPS):
                tiles.append(np.zeros_like(tiles[0]))
            rows.append(np.hstack(tiles))
    if not rows:
        return
    ok, data = cv2.imencode(".jpg", np.vstack(rows))
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data.tobytes())  # imwrite cannot handle every Windows path


def clip(video: Video, seg: Segment, stretch: float, path: Path, side: int = 720, fps: int = 60) -> None:
    """The solve alone, every frame of it, with the solve's own time written in."""
    pad = 0.3 * stretch
    path.parent.mkdir(parents=True, exist_ok=True)
    with av.open(str(path), "w") as out:
        stream = None
        for n, (t, image) in enumerate(video.frames(seg.start - pad, seg.end + pad, max_side=side)):
            h, w = image.shape[0] // 2 * 2, image.shape[1] // 2 * 2
            image = np.ascontiguousarray(image[:h, :w])
            if stream is None:
                stream = out.add_stream("libx264", rate=fps)
                stream.width, stream.height, stream.pix_fmt = w, h, "yuv420p"
                stream.options = {"preset": "veryfast", "crf": "23"}
            solving = seg.start <= t <= seg.end
            text = f"{(t - seg.start) / stretch:+.3f} s"
            cv2.putText(image, text, (16, 40), cv2.FONT_HERSHEY_SIMPLEX, 1, (0, 0, 0), 5, cv2.LINE_AA)
            color = (120, 255, 120) if solving else (255, 255, 255)
            cv2.putText(image, text, (16, 40), cv2.FONT_HERSHEY_SIMPLEX, 1, color, 2, cv2.LINE_AA)
            frame = av.VideoFrame.from_ndarray(image, format="bgr24")
            frame.pts = n
            out.mux(stream.encode(frame))
        if stream is not None:
            out.mux(stream.encode())
