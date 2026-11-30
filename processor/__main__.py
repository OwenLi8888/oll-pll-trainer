"""python -m processor run --video session.mov --session <id>"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

import numpy as np

from . import api, beeps, segment, sync
from .video import Video

DATA = Path(__file__).parent / "data"
TARGET_MS = 100.0


def run(args: argparse.Namespace) -> int:
    if not re.fullmatch(r"[a-z0-9]{1,24}", args.session):
        raise api.ApiError("That is not a session id. Copy the command from the app.")
    if args.session_file:
        info = json.loads(Path(args.session_file).read_text(encoding="utf-8"))
    else:
        info = api.fetch_session(args.session)
    out = Path(args.out) if args.out else DATA / args.session
    out.mkdir(parents=True, exist_ok=True)
    (out / "session.json").write_text(json.dumps(info, indent=1), encoding="utf-8")
    lines: list[str] = []

    def say(text: str = "") -> None:
        print(text, flush=True)
        lines.append(text)

    video = Video(args.video)
    say(f"Video   {video.width}x{video.height} {video.codec}, {video.fps:.1f} fps, {video.end - video.start:.1f} s")
    solves = info["solves"]
    say(f"Session {args.session}, {len(solves)} solves")
    clock, readings = sync.find(video, args.session)
    if video.fps * clock.stretch < 100:
        say(f"Warning: {video.fps * clock.stretch:.0f} real frames a second. Record at 120 or 240.")
    drift = "no end flash, so no drift assumed" if clock.drift_ppm is None else f"drift {clock.drift_ppm:+.0f} ppm"
    stretch = f", stretched {clock.stretch:.0f} times" if clock.stretch > 1.5 else ""
    say(f"Sync    {clock.edges} edges, each within {clock.residual_ms:.1f} ms, {drift}{stretch}")

    found = segment.segment(video, clock, solves)
    heard: list[beeps.Beep] = []
    delay = None
    audio = video.audio() if info["session"].get("beeps") and clock.stretch < 1.5 else None
    if audio:
        heard, delay = beeps.check(audio, clock, solves, readings)
    by = {(b.solveId, b.kind): b.error_ms for b in heard}

    def ms(v: float | None) -> str:
        return "      -" if v is None else f"{v:+7.1f}"

    say()
    say(" #   start s     stop s   frames   beep start ms  stop ms   flags")
    for n, s in enumerate(found, 1):
        say(
            f"{n:2}  {s.start:8.3f}   {s.end:8.3f}   {s.frames:6}        {ms(by.get((s.solveId, 'start')))}"
            f"  {ms(by.get((s.solveId, 'stop')))}   {' '.join(s.flags)}"
        )
    say()
    good = [s for s in found if not s.flags]
    say(f"Found {len(good)} of {len(solves)} solves without problems.")
    errors = np.array([b.error_ms for b in heard if b.error_ms is not None])
    if len(errors):
        say(
            f"Beeps heard: {len(errors)} of {2 * len(solves)}. Error against the sync: median "
            f"{np.median(np.abs(errors)):.1f} ms, worst {np.abs(errors).max():.1f} ms."
        )
        if delay is None:
            say("The sync beep was not heard, so these errors include the delay of sound.")
    elif info["session"].get("beeps"):
        say("No beeps were heard, so check the pictures by eye.")
    else:
        say("This session had no beeps, so check the pictures by eye.")

    for n, s in enumerate(found, 1):
        if "outside-video" in s.flags or "bad-times" in s.flags:
            continue
        segment.contact_sheet(video, s, clock.stretch, out / "sheets" / f"{n:02}-{s.solveId}.jpg")
        if args.clips:
            segment.clip(video, s, clock.stretch, out / "clips" / f"{n:02}-{s.solveId}.mp4")
    say(f"Pictures of every start and stop: {out / 'sheets'}")
    result = {
        "session": args.session,
        "video": str(video.path.resolve()),
        "clock": vars(clock),
        "soundDelayMs": delay,
        "segments": [s.json() for s in found],
        "beeps": [vars(b) for b in heard],
    }
    (out / "segments.json").write_text(json.dumps(result, indent=1), encoding="utf-8")
    (out / "report.txt").write_text("\n".join(lines) + "\n", encoding="utf-8")
    return 0 if len(good) == len(solves) and solves else 2


def upload(args: argparse.Namespace) -> int:
    body = json.loads(Path(args.results).read_text(encoding="utf-8"))
    print(f"Saved {api.upload(body['solves'])} solves.")
    return 0


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(prog="processor")
    sub = p.add_subparsers(dest="command", required=True)
    r = sub.add_parser("run", help="find every solve of a session in its video")
    r.add_argument("--video", required=True)
    r.add_argument("--session", required=True)
    r.add_argument("--session-file", help="use a saved session.json instead of asking the app")
    r.add_argument("--out", help="where to write (default processor/data/<session>)")
    r.add_argument("--clips", action="store_true", help="also write a video of each solve")
    r.set_defaults(go=run)
    u = sub.add_parser("upload", help="send a results file to the app")
    u.add_argument("results")
    u.set_defaults(go=upload)
    args = p.parse_args(argv)
    try:
        return args.go(args)
    except (api.ApiError, sync.SyncError, FileNotFoundError, ValueError) as e:
        print(f"Error: {e}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
