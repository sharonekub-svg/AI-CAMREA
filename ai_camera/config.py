"""Tunable parameters for the analysis pipeline.

Everything that is a threshold, a fraction, or a magic number lives here so the
detection logic stays readable and so a user can tune the system to their
footage without touching the algorithms.
"""

from __future__ import annotations

from dataclasses import dataclass, field, asdict
from typing import Dict, Any


@dataclass
class Config:
    # ---- model / detection -------------------------------------------------
    # Path to a YOLO weights file. A football-specific model (classes:
    # player, goalkeeper, referee, ball) gives the best results. If left as a
    # plain "yolov8" name, ultralytics downloads a generic COCO model and we
    # map COCO's "person"/"sports ball" onto our roles.
    model_path: str = "yolov8n.pt"
    conf_threshold: float = 0.30          # min detection confidence
    iou_threshold: float = 0.50           # NMS IoU
    device: str = ""                      # "" = auto, "cpu", "0" for first GPU

    # COCO class ids used when no football-specific model is supplied.
    coco_person_id: int = 0
    coco_ball_id: int = 32

    # ---- video sampling ----------------------------------------------------
    # Process every Nth frame. 1 = every frame (slow, accurate). Higher is
    # faster and usually fine for match-level statistics.
    frame_stride: int = 2
    max_frames: int = 0                   # 0 = whole video

    # ---- tracking ----------------------------------------------------------
    track_activation_threshold: float = 0.25
    lost_track_buffer: int = 30           # frames a track survives without detection
    min_matching_threshold: float = 0.80

    # ---- teams -------------------------------------------------------------
    n_teams: int = 2
    # Upper-body crop used for jersey-colour sampling (fractions of the bbox).
    jersey_top: float = 0.10
    jersey_bottom: float = 0.55

    # ---- field model -------------------------------------------------------
    # Without camera calibration we work in image space. The pitch is assumed
    # to run left<->right. The penalty area ("16") is approximated as the outer
    # fraction of the frame width at each end; the goal mouth is the central
    # band of that end line. Provide a homography for metric accuracy.
    penalty_box_width_frac: float = 0.18  # how far the 16 reaches from each end
    penalty_box_height_frac: float = 0.60 # vertical extent of the 16 (centred)
    goal_mouth_height_frac: float = 0.30  # vertical extent of the goal mouth
    goal_line_frac: float = 0.03          # how close to the edge counts as "in goal"

    # ---- possession / touches ---------------------------------------------
    # A player "has" the ball when the ball centre is within this fraction of
    # the frame diagonal from the player's feet.
    possession_radius_frac: float = 0.04
    # Frames the same player must hold possession before it counts as a touch.
    touch_min_frames: int = 2

    # ---- goal detection ----------------------------------------------------
    goal_min_confidence: float = 0.5

    # ---- foul detection ----------------------------------------------------
    # A standing player has bbox aspect ratio (h/w) above this; below it the
    # player is considered "down" (fallen).
    down_aspect_ratio: float = 1.2
    # Max distance (frac of diagonal) to an opponent for a fall to look like a foul.
    foul_proximity_frac: float = 0.06

    # ---- key plays ---------------------------------------------------------
    # A possession sequence is a "key play" if it reaches the opponent's 16
    # with at least this many consecutive same-team passes, or ends in a goal.
    key_play_min_passes: int = 3

    # ---- context inference (indirect cues) --------------------------------
    # Sometimes the camera does not clearly see the ball cross the line or the
    # contact of a foul. We infer the event from what happens around it:
    # players celebrating, play stopping, a restart from the centre, the
    # referee's whistle, a roar from crowd/players. These cues corroborate (or
    # stand in for) a direct sighting and raise/lower the event confidence.
    context_window_s: float = 6.0         # how far around a cue we look for a match
    enable_audio_cues: bool = True        # use whistle/roar if librosa is available

    # celebration = same-team players bunching together far tighter than their
    # normal formation spread (detected relative to a rolling baseline).
    celebration_tightness_ratio: float = 0.55  # spread below this * baseline
    celebration_min_players: int = 3

    # stoppage = the whole pitch's average motion suddenly collapses
    stoppage_drop_frac: float = 0.35      # speed below this * baseline = stopped
    stoppage_min_frames: int = 3

    # restart from the centre circle (a kickoff after a goal / at half start)
    center_x_frac: float = 0.12           # |x - mid| within this frac of width
    center_y_frac: float = 0.22           # |y - mid| within this frac of height

    # confidence thresholds for events that rely on inference
    inferred_goal_min_confidence: float = 0.55

    # ---- output ------------------------------------------------------------
    annotate_video: bool = False          # write an annotated .mp4 alongside the report
    output_dir: str = "out"

    def to_dict(self) -> Dict[str, Any]:
        return asdict(self)

    @classmethod
    def from_dict(cls, data: Dict[str, Any]) -> "Config":
        known = {f.name for f in cls.__dataclass_fields__.values()}  # type: ignore[attr-defined]
        return cls(**{k: v for k, v in data.items() if k in known})
