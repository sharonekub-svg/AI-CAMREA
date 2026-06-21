"""End-to-end pipeline: a video file in, an analysis report out.

    from ai_camera import analyze_video, Config
    report = analyze_video("game.mp4", Config())

The flow is:
    1. read frames (every ``frame_stride``-th frame)
    2. detect players + ball               (detection.Detector / YOLO)
    3. track players across frames         (tracking.PlayerTracker / ByteTrack)
    4. cluster players into two teams      (teams.TeamClassifier)
    5. derive events & stats               (events.EventDetector)
    6. build the report                    (report.build_report)

``analyze_demo`` runs steps 4-6 on synthetic data so the whole reporting path
can be verified without model weights or footage.
"""

from __future__ import annotations

import os
import random
from typing import Dict, List, Optional

from .config import Config
from .events import EventDetector
from .field import Field
from .report import build_report, hebrew_summary, write_json
from .types import Detection, Frame, PLAYER, BALL, TEAM_A, TEAM_B


def analyze_video(video_path: str, cfg: Optional[Config] = None) -> Dict:
    cfg = cfg or Config()
    try:
        import cv2
    except ImportError as exc:  # pragma: no cover - environment dependent
        raise RuntimeError(
            "opencv-python is not installed. Run `pip install -r requirements.txt`, "
            "or use analyze_demo()/--demo to exercise the pipeline."
        ) from exc

    if not os.path.exists(video_path):
        raise FileNotFoundError(video_path)

    from .detection import Detector
    from .tracking import PlayerTracker
    from .teams import TeamClassifier

    cap = cv2.VideoCapture(video_path)
    if not cap.isOpened():
        raise RuntimeError(f"could not open video: {video_path}")
    fps = cap.get(cv2.CAP_PROP_FPS) or 25.0
    width = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
    height = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))

    detector = Detector(cfg)
    tracker = PlayerTracker(cfg, fps)
    teams = TeamClassifier(cfg)

    frames: List[Frame] = []
    idx = -1
    processed = 0
    while True:
        ok, image = cap.read()
        if not ok:
            break
        idx += 1
        if idx % cfg.frame_stride != 0:
            continue
        if cfg.max_frames and processed >= cfg.max_frames:
            break

        raw = detector.detect(image)
        players, balls = tracker.update(raw)
        ball = max(balls, key=lambda d: d.confidence) if balls else None

        teams.observe(image, players)
        frames.append(
            Frame(index=idx, time_s=idx / fps, width=width, height=height,
                  players=players, ball=ball)
        )
        processed += 1
    cap.release()

    teams.fit()
    duration = (idx + 1) / fps if idx >= 0 else 0.0
    report = _run_events(cfg, frames, width, height, teams=teams,
                         video_path=video_path, duration=duration,
                         processed=processed, fps=fps)

    _emit_outputs(cfg, report, video_path)
    return report


def analyze_demo(cfg: Optional[Config] = None, seconds: int = 60) -> Dict:
    """Run the event + report layers on synthetic match data (no model needed)."""
    cfg = cfg or Config()
    width, height, fps = 1280, 720, 25.0
    frames = _synthetic_match(width, height, fps, seconds)
    # In the demo, teams are already labelled, so no classifier is needed.
    report = _run_events(cfg, frames, width, height, teams=None,
                         video_path="<demo>", duration=seconds,
                         processed=len(frames), fps=fps)
    _emit_outputs(cfg, report, "demo")
    return report


# ----------------------------------------------------------------------
def _run_events(cfg, frames, width, height, *, teams, video_path,
                duration, processed, fps) -> Dict:
    field = Field(width=width, height=height, cfg=cfg)
    detector = EventDetector(cfg, field)
    for frame in frames:
        if teams is not None:
            teams.assign(frame.players)
        detector.update(frame)
    detector.finalize()
    return build_report(
        detector, video_path=video_path, duration_s=duration,
        frames_processed=processed, fps=fps,
    )


def _emit_outputs(cfg: Config, report: Dict, name_hint: str) -> None:
    os.makedirs(cfg.output_dir, exist_ok=True)
    base = os.path.splitext(os.path.basename(name_hint))[0] or "analysis"
    json_path = os.path.join(cfg.output_dir, f"{base}.analysis.json")
    write_json(report, json_path)
    report["_json_path"] = json_path


# ----------------------------------------------------------------------
def _synthetic_match(width, height, fps, seconds) -> List[Frame]:
    """A toy 2-team match: passes, a box entry sequence, and a goal."""
    rng = random.Random(7)
    frames: List[Frame] = []
    n_per_team = 5
    # Static-ish player positions, jittered each frame.
    base_a = [(width * 0.3, height * (0.2 + 0.15 * i)) for i in range(n_per_team)]
    base_b = [(width * 0.7, height * (0.2 + 0.15 * i)) for i in range(n_per_team)]

    n_frames = int(seconds * fps)
    # Scripted ball carrier sequence: team A passes up the pitch into the right 16,
    # then scores; later team B turns it over.
    for f in range(n_frames):
        t = f / fps
        players: List[Detection] = []
        for i, (x, y) in enumerate(base_a):
            jx, jy = rng.uniform(-8, 8), rng.uniform(-8, 8)
            players.append(_player(x + jx, y + jy, TEAM_A, track_id=100 + i))
        for i, (x, y) in enumerate(base_b):
            jx, jy = rng.uniform(-8, 8), rng.uniform(-8, 8)
            players.append(_player(x + jx, y + jy, TEAM_B, track_id=200 + i))

        # Ball: first 30s team A works it right and scores ~25s; then team B.
        if t < 25:
            carrier = players[min(int(t / 5), n_per_team - 1)]  # step through A
            bx, by = carrier.feet
        elif t < 26:
            bx, by = width * 0.99, height * 0.5         # into right goal mouth
        else:
            carrier = players[n_per_team + min(int((t - 26) / 6), n_per_team - 1)]
            bx, by = carrier.feet
        ball = Detection(xyxy=(bx - 5, by - 5, bx + 5, by + 5), confidence=0.9, role=BALL)

        frames.append(Frame(index=f, time_s=t, width=width, height=height,
                            players=players, ball=ball))
    return frames


def _player(x, y, team, track_id) -> Detection:
    return Detection(
        xyxy=(x - 15, y - 40, x + 15, y + 40),
        confidence=0.9, role=PLAYER, track_id=track_id, team=team,
    )
