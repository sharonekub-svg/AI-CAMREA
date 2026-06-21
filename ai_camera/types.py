"""Shared lightweight data structures passed between pipeline stages."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import List, Optional, Tuple

# Roles a detection can take.
PLAYER = "player"
GOALKEEPER = "goalkeeper"
REFEREE = "referee"
BALL = "ball"

# Team labels.
TEAM_A = "A"
TEAM_B = "B"
TEAM_NONE = "?"


@dataclass
class Detection:
    """One detected object in one frame, in image pixel coordinates."""

    xyxy: Tuple[float, float, float, float]  # x1, y1, x2, y2
    confidence: float
    role: str                                # PLAYER / GOALKEEPER / REFEREE / BALL
    track_id: Optional[int] = None
    team: str = TEAM_NONE

    @property
    def center(self) -> Tuple[float, float]:
        x1, y1, x2, y2 = self.xyxy
        return ((x1 + x2) / 2.0, (y1 + y2) / 2.0)

    @property
    def feet(self) -> Tuple[float, float]:
        """Bottom-centre of the bbox — where a player stands / controls the ball."""
        x1, _, x2, y2 = self.xyxy
        return ((x1 + x2) / 2.0, y2)

    @property
    def aspect_ratio(self) -> float:
        x1, y1, x2, y2 = self.xyxy
        w = max(x2 - x1, 1e-6)
        h = max(y2 - y1, 1e-6)
        return h / w


@dataclass
class Frame:
    """Everything detected in a single processed frame."""

    index: int                     # frame number in the source video
    time_s: float                  # timestamp in seconds
    width: int
    height: int
    players: List[Detection] = field(default_factory=list)
    ball: Optional[Detection] = None


@dataclass
class Event:
    """A noteworthy thing that happened, with a timestamp and a confidence."""

    kind: str                      # "goal" | "foul" | "pass" | "turnover" | "box_entry"
    time_s: float
    frame_index: int
    team: str = TEAM_NONE
    track_id: Optional[int] = None
    confidence: float = 1.0
    detail: str = ""
    inferred: bool = False         # True if derived from context, not seen directly
    cues: List[str] = field(default_factory=list)  # corroborating cues, e.g. ["whistle"]

    def clock(self) -> str:
        m, s = divmod(int(self.time_s), 60)
        return f"{m:02d}:{s:02d}"
