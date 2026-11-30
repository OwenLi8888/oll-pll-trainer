"""Reading frames and sound with the times they were recorded at.

Frame times come from the file, never from counting frames: phones drop frames and vary their rate.
"""

from __future__ import annotations

from collections.abc import Iterator
from pathlib import Path

import av
import cv2
import numpy as np

AUDIO_RATE = 48000


class Video:
    def __init__(self, path: str | Path):
        self.path = Path(path)
        if not self.path.is_file():
            raise FileNotFoundError(f"No video at {self.path}")
        times: list[float] = []
        with av.open(str(self.path)) as f:
            if not f.streams.video:
                raise ValueError(f"{self.path.name} has no video in it")
            s = f.streams.video[0]
            self.width, self.height = s.codec_context.width, s.codec_context.height
            self.codec = s.codec_context.name
            self.has_audio = bool(f.streams.audio)
            for p in f.demux(s):
                # Packets an edit list cuts away are never shown.
                if p.pts is not None and not p.is_discard:
                    times.append(float(p.pts * s.time_base))
        self.times = np.sort(np.array(times))
        if len(self.times) < 2:
            raise ValueError(f"{self.path.name} has no frames")

    @property
    def start(self) -> float:
        return float(self.times[0])

    @property
    def end(self) -> float:
        return float(self.times[-1])

    @property
    def fps(self) -> float:
        """The rate the camera aimed for. Dropped frames do not lower it."""
        return float(1 / np.median(np.diff(self.times)))

    def frames(
        self, start: float, end: float, gray: bool = False, max_side: int | None = None
    ) -> Iterator[tuple[float, np.ndarray]]:
        """Every frame shown from `start` to `end`, in order, upright."""
        with av.open(str(self.path)) as f:
            s = f.streams.video[0]
            s.thread_type = "AUTO"
            f.seek(int(max(start, 0) / s.time_base), stream=s, backward=True)
            for frame in f.decode(s):
                if frame.time is None or frame.time < start - 1e-6:
                    continue
                if frame.time > end + 1e-6:
                    return
                yield frame.time, _image(frame, gray, max_side)

    def keyframes(self, gray: bool = True, max_side: int | None = None) -> Iterator[tuple[float, np.ndarray]]:
        """Only the frames that decode by themselves. Fast over a long video."""
        with av.open(str(self.path)) as f:
            s = f.streams.video[0]
            s.codec_context.skip_frame = "NONKEY"
            for frame in f.decode(s):
                if frame.time is not None:
                    yield frame.time, _image(frame, gray, max_side)

    def nearest(self, t: float) -> int:
        """Index of the frame shown closest to a time."""
        i = int(np.searchsorted(self.times, t))
        if i == 0:
            return 0
        if i == len(self.times):
            return i - 1
        return i if self.times[i] - t < t - self.times[i - 1] else i - 1

    def audio(self) -> tuple[float, np.ndarray] | None:
        """When the sound starts, and all of it as one channel."""
        if not self.has_audio:
            return None
        resampler = av.AudioResampler(format="flt", layout="mono", rate=AUDIO_RATE)
        begins: float | None = None
        parts: list[np.ndarray] = []
        with av.open(str(self.path)) as f:
            for frame in f.decode(f.streams.audio[0]):
                if begins is None:
                    if frame.time is None:
                        continue
                    begins = frame.time
                parts += [r.to_ndarray()[0] for r in resampler.resample(frame)]
            if begins is None:
                return None
            parts += [r.to_ndarray()[0] for r in resampler.resample(None)]
        return (begins, np.concatenate(parts)) if parts else None


def _image(frame: av.VideoFrame, gray: bool, max_side: int | None) -> np.ndarray:
    # ponytail: the phone's rotation tag is applied in quarter turns only, which is all phones write
    image = frame.to_ndarray(format="gray" if gray else "bgr24")
    turns = round(getattr(frame, "rotation", 0) / 90) % 4
    if turns:
        image = np.ascontiguousarray(np.rot90(image, turns))
    if max_side and max(image.shape[:2]) > max_side:
        k = max_side / max(image.shape[:2])
        image = cv2.resize(image, None, fx=k, fy=k, interpolation=cv2.INTER_AREA)
    return image
