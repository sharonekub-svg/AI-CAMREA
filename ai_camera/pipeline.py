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

import math
import os
import random
from typing import Dict, List, Optional

from .config import Config
from .events import EventDetector
from .field import Field
from .report import build_report, hebrew_summary, write_json
from .signals import MotionAnalyzer, SignalTimeline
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

    # Indirect cues: whistle / roar from the soundtrack (best-effort).
    from .audio import analyze_audio
    whistles, roars = analyze_audio(video_path, cfg)

    report = _run_events(cfg, frames, width, height, teams=teams,
                         video_path=video_path, duration=duration,
                         processed=processed, fps=fps, audio=(whistles, roars))

    _emit_outputs(cfg, report, video_path)
    return report


def analyze_demo(cfg: Optional[Config] = None, seconds: int = 60) -> Dict:
    """Run the event + report layers on synthetic match data (no model needed)."""
    cfg = cfg or Config()
    width, height, fps = 1280, 720, 25.0
    frames = _synthetic_match(width, height, fps, seconds)
    # In the demo, teams are already labelled, so no classifier is needed.
    # We have no real audio, so we inject a whistle to exercise foul inference.
    synthetic_audio = ([42.0], [(24.5, 27.0)])  # whistle @42s ; crowd roar @goal
    report = _run_events(cfg, frames, width, height, teams=None,
                         video_path="<demo>", duration=seconds,
                         processed=len(frames), fps=fps, audio=synthetic_audio)
    _emit_outputs(cfg, report, "demo")
    return report


# ----------------------------------------------------------------------
def _run_events(cfg, frames, width, height, *, teams, video_path,
                duration, processed, fps, audio=None) -> Dict:
    field = Field(width=width, height=height, cfg=cfg)

    # First settle team labels, then derive motion-based context cues.
    for frame in frames:
        if teams is not None:
            teams.assign(frame.players)
    timeline = MotionAnalyzer(cfg, field).build(frames)
    if audio is not None:
        timeline.whistles.extend(audio[0])
        timeline.roars.extend(audio[1])

    detector = EventDetector(cfg, field)
    detector.set_context(timeline)
    for frame in frames:
        detector.update(frame)
    detector.apply_context(timeline)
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
    """A scripted 2-team match that exercises both direct and inferred events:

      ~24s  team A scores  — ball seen in the goal mouth  (direct sighting)
      25-29 team A celebrates (players bunch) + crowd roar + restart from centre
            -> the direct goal is corroborated to high confidence
      ~42s  whistle + everyone stops (no contact visible) -> foul INFERRED
      ~51s  team A celebrates + restart, but the ball-cross was NOT visible
            -> a second goal is INFERRED purely from context
    """
    frames: List[Frame] = []
    n = 5
    spread_a = [(width * 0.30, height * (0.2 + 0.15 * i)) for i in range(n)]
    spread_b = [(width * 0.70, height * (0.2 + 0.15 * i)) for i in range(n)]
    n_frames = int(seconds * fps)

    def moving(base, i, t):
        # smooth, realistic drift — not per-frame noise
        bx, by = base
        return bx + 18 * math.sin(0.6 * t + i), by + 14 * math.cos(0.5 * t + i)

    for f in range(n_frames):
        t = f / fps
        celebrating = (25.0 <= t < 29.0) or (50.0 <= t < 53.0)  # team A bunches up
        frozen = 40.0 <= t < 44.0                                # play stopped

        players: List[Detection] = []
        if celebrating:
            # team A clusters tightly near the right side (a goal celebration)
            cx, cy = width * 0.80, height * 0.50
            for i in range(n):
                players.append(_player(*moving((cx, cy), i, t), TEAM_A, 100 + i))
        elif frozen:
            for i, base in enumerate(spread_a):           # held still: a stoppage
                players.append(_player(*base, TEAM_A, 100 + i))
        else:
            for i, base in enumerate(spread_a):
                players.append(_player(*moving(base, i, t), TEAM_A, 100 + i))
        for i, base in enumerate(spread_b):
            pos = base if frozen else moving(base, i, t)
            players.append(_player(*pos, TEAM_B, 200 + i))

        # --- ball script ---
        if t < 24:                                   # team A builds up
            carrier = players[min(int(t / 5), n - 1)]
            bx, by = carrier.feet
        elif t < 25:                                 # ball in the right goal mouth
            bx, by = width * 0.99, height * 0.5
        elif t < 29:                                 # near the celebration
            bx, by = width * 0.82, height * 0.5
        elif t < 30:                                 # kickoff from the centre
            bx, by = width * 0.5, height * 0.5
        elif t < 50:                                 # team B has it, then a stoppage
            carrier = players[n + min(int((t - 30) / 5), n - 1)]
            bx, by = carrier.feet
        elif t < 53:                                 # 2nd goal: only the aftermath is seen
            bx, by = width * 0.82, height * 0.5
        else:                                        # kickoff from the centre again
            bx, by = width * 0.5, height * 0.5
        ball = Detection(xyxy=(bx - 5, by - 5, bx + 5, by + 5), confidence=0.9, role=BALL)

        frames.append(Frame(index=f, time_s=t, width=width, height=height,
                            players=players, ball=ball))
    return frames


def _player(x, y, team, track_id) -> Detection:
    return Detection(
        xyxy=(x - 15, y - 40, x + 15, y + 40),
        confidence=0.9, role=PLAYER, track_id=track_id, team=team,
    )
