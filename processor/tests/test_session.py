import json

import numpy as np
import pytest

from processor import api, sync
from processor.__main__ import main
from processor.sync import Clock, Code, Edge, SyncError
from processor.video import Video

from .synthetic import LAMP, ORIGIN, Scene, make


def process(tmp_path, scene, *extra):
    video = tmp_path / "v.mp4"
    info = make(scene, video)
    (tmp_path / "s.json").write_text(json.dumps(info))
    code = main(
        ["run", "--video", str(video), "--session", scene.session]
        + ["--session-file", str(tmp_path / "s.json"), "--out", str(tmp_path / "out"), *extra]
    )
    result = tmp_path / "out" / "segments.json"
    return code, info, json.loads(result.read_text()) if result.exists() else None, video


def errors_ms(info, result):
    got = [(s["start"], s["end"]) for s in result["segments"]]
    stretch = round(result["clock"]["stretch"])
    return np.abs(np.array(got) - np.array(info["truth"])).max() * 1000 / stretch


def test_twelve_solves(tmp_path):
    """The session of milestone 1, with drift, dropped frames, noise and a tilted screen."""
    code, info, result, path = process(tmp_path, Scene(fps=240, drift=60e-6), "--clips")
    assert code == 0
    assert len(result["segments"]) == 12
    assert errors_ms(info, result) < 8
    # The picture itself agrees: the lamp is off just before and on just after each start.
    video = Video(path)
    for s in result["segments"][:3]:
        for at, want in ((s["start"] - 0.02, False), (s["start"] + 0.02, True), (s["end"] - 0.02, True), (s["end"] + 0.02, False)):
            t = video.times[video.nearest(at)]
            _, image = next(iter(video.frames(t, t, gray=True)))
            assert (image[LAMP].mean() > 125) == want
    # Beeps were never used to find anything, and they agree too.
    beeps = [b["error_ms"] for b in result["beeps"]]
    assert None not in beeps and len(beeps) == 24
    assert np.abs(beeps).max() < 12
    assert len(list((tmp_path / "out" / "sheets").glob("*.jpg"))) == 12
    clips = sorted((tmp_path / "out" / "clips").glob("*.mp4"))
    assert len(clips) == 12
    assert abs(len(Video(clips[0]).times) - (result["segments"][0]["frames"] + 0.6 * 240)) < 12


def test_without_end_flash(tmp_path):
    code, info, result, _ = process(tmp_path, Scene(solves=3, end_flash=False, beeps=False))
    assert code == 0
    assert result["clock"]["drift_ppm"] is None
    assert result["clock"]["stretch"] == 1
    assert errors_ms(info, result) < 8


def test_slow_motion_saved_at_normal_speed(tmp_path):
    code, info, result, _ = process(tmp_path, Scene(solves=2, stretch=4, beeps=False))
    assert code == 0
    assert round(result["clock"]["stretch"]) == 4
    assert errors_ms(info, result) < 8


def test_refuses_a_speed_ramp(tmp_path, capsys):
    code, *_ = process(tmp_path, Scene(solves=2, ramp=True, beeps=False))
    assert code == 1
    assert "original" in capsys.readouterr().err


def test_refuses_another_session(tmp_path, capsys):
    video = tmp_path / "v.mp4"
    info = make(Scene(solves=1, beeps=False, end_flash=False), video)
    (tmp_path / "s.json").write_text(json.dumps(info))
    run = ["run", "--video", str(video), "--session", "other", "--session-file", str(tmp_path / "s.json"), "--out", str(tmp_path / "o")]
    assert main(run) == 1
    assert "abc123" in capsys.readouterr().err


def test_flags_a_solve_the_video_does_not_hold(tmp_path):
    video = tmp_path / "v.mp4"
    info = make(Scene(solves=1, beeps=False, end_flash=False), video)
    info["solves"].append({**info["solves"][0], "solveId": "late", "startedAt": ORIGIN + 1e6, "stoppedAt": ORIGIN + 1.01e6})
    info["solves"].append({**info["solves"][0], "solveId": "same"})
    (tmp_path / "s.json").write_text(json.dumps(info))
    run = ["run", "--video", str(video), "--session", "abc123", "--session-file", str(tmp_path / "s.json"), "--out", str(tmp_path / "o")]
    assert main(run) == 2
    flags = {s["solveId"]: s["flags"] for s in json.loads((tmp_path / "o" / "segments.json").read_text())["segments"]}
    assert flags["s0"] == []
    assert "overlap" in flags["same"]
    assert "outside-video" in flags["late"]


def test_no_code_and_no_file(tmp_path, capsys):
    run = ["run", "--session", "abc123", "--session-file", str(tmp_path / "s.json"), "--out", str(tmp_path / "o")]
    (tmp_path / "s.json").write_text(json.dumps({"session": {}, "solves": []}))
    assert main([*run, "--video", str(tmp_path / "none.mp4")]) == 1
    scene = Scene(solves=1, beeps=False, end_flash=False, display_ms=1e9)  # the screen stays dark
    make(scene, tmp_path / "v.mp4")
    assert main([*run, "--video", str(tmp_path / "v.mp4")]) == 1
    assert "No sync code" in capsys.readouterr().err
    assert main(["run", "--session", "../x", "--video", "v.mp4"]) == 1


class TestFit:
    def edges(self, kind, at, n=20, noise=0.0, drift=0.0):
        rng = np.random.default_rng(1)
        return [
            Edge(kind, ORIGIN + at + i * 200, 5 + (at + i * 200 + sync.DISPLAY_MS) / 1000 * (1 + drift) + rng.normal(0, noise), 0.002)
            for i in range(n)
        ]

    def test_outliers_do_not_matter(self):
        es = self.edges("start", 0, noise=0.002)
        es[3] = Edge("start", es[3].clock, es[3].time + 0.15, 0.002)
        assert abs(sync.fit(es).time(ORIGIN + 10000) - 15) < 0.002

    def test_drift(self):
        c = sync.fit(self.edges("start", 0) + self.edges("end", 600000, drift=50e-6))
        assert c.drift_ppm == pytest.approx(50, abs=2)
        assert c.time(ORIGIN + 300000) == pytest.approx(305.015, abs=0.002)

    def test_one_slow_frame_is_not_drift(self):
        start = [Edge(e.kind, e.clock, e.time, 0.02) for e in self.edges("start", 0)]
        end = [Edge(e.kind, e.clock, e.time - 0.039, 0.02) for e in self.edges("end", 20000)]
        assert abs(sync.fit(start + end).time(ORIGIN + 10000) - 15) < 0.025

    def test_too_little(self):
        with pytest.raises(SyncError):
            sync.fit(self.edges("start", 0, n=3))
        with pytest.raises(SyncError):
            sync.fit(self.edges("start", 0) + self.edges("end", 600000, drift=0.01))

    def test_skipped_codes_make_no_edge(self):
        def code(slot):
            return Code("a", "start", slot, ORIGIN + slot * 200)

        got = sync.edges([(1.0, code(0)), (1.1, code(0)), (1.3, code(1)), (1.9, code(4))])
        assert [(e.clock, e.time) for e in got] == [(ORIGIN + 200, pytest.approx(1.2))]

    def test_clock(self):
        c = Clock(ORIGIN, 5, 2, 16, 4, None)
        assert c.time(ORIGIN + 1000) == 7
        assert c.error_ms == 1


class TestApi:
    def test_settings(self, tmp_path, monkeypatch):
        monkeypatch.delenv("APP_URL", raising=False)
        monkeypatch.delenv("PROCESSOR_TOKEN", raising=False)
        env = tmp_path / ".env"
        with pytest.raises(api.ApiError):
            api.settings(env)
        env.write_text("# app\nAPP_URL = https://example.test/ \nPROCESSOR_TOKEN='x'\n")
        assert api.settings(env) == ("https://example.test", "x")
        env.write_text("APP_URL=http://example.test\nPROCESSOR_TOKEN=x\n")
        with pytest.raises(api.ApiError, match="https"):
            api.settings(env)

    def test_sync_text_matches_the_app(self):
        assert sync.parse("CUBESYNC mabc1 start 7 1767225600000.5") == Code("mabc1", "start", 7, 1767225600000.5)
        for bad in ("CUBESYNC x start 7", "https://x", "CUBESYNC ../x start 1 1.0", ""):
            assert sync.parse(bad) is None
