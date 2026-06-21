"""A pragmatic model of the pitch in image space.

We do not assume the camera is calibrated. The pitch is taken to run
left <-> right across the frame. Each end has:

  * a penalty area  — the "16" (רחבת ה-16): the outer band of the frame width,
    vertically centred.
  * a goal mouth    — the narrow central slot on the end line where a goal is
    scored.

If you have four pitch-corner points you can pass a homography for metric
accuracy; the heuristics below stay the same, they just operate on better
coordinates. For a first pass on broadcast / sideline footage the image-space
model is good enough to count box entries and flag goal candidates.

Convention: end "left" is the goal on the left of the frame (defended, by
convention, by team A); end "right" by team B. Which team attacks which goal is
resolved later from where each team spends its time.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Tuple

from .config import Config

LEFT = "left"
RIGHT = "right"


@dataclass
class Field:
    width: int
    height: int
    cfg: Config

    # ---- penalty areas (the "16") -----------------------------------------
    def penalty_box(self, end: str) -> Tuple[float, float, float, float]:
        """Return the (x1, y1, x2, y2) rectangle of the 16 at the given end."""
        bw = self.cfg.penalty_box_width_frac * self.width
        bh = self.cfg.penalty_box_height_frac * self.height
        y1 = (self.height - bh) / 2.0
        y2 = y1 + bh
        if end == LEFT:
            return (0.0, y1, bw, y2)
        return (self.width - bw, y1, float(self.width), y2)

    def in_penalty_box(self, point: Tuple[float, float], end: str) -> bool:
        x, y = point
        x1, y1, x2, y2 = self.penalty_box(end)
        return x1 <= x <= x2 and y1 <= y <= y2

    def which_box(self, point: Tuple[float, float]) -> str:
        """Return LEFT/RIGHT if the point is inside a 16, else ''."""
        if self.in_penalty_box(point, LEFT):
            return LEFT
        if self.in_penalty_box(point, RIGHT):
            return RIGHT
        return ""

    # ---- goal mouths -------------------------------------------------------
    def goal_mouth(self, end: str) -> Tuple[float, float, float, float]:
        gh = self.cfg.goal_mouth_height_frac * self.height
        gw = self.cfg.goal_line_frac * self.width
        y1 = (self.height - gh) / 2.0
        y2 = y1 + gh
        if end == LEFT:
            return (0.0, y1, gw, y2)
        return (self.width - gw, y1, float(self.width), y2)

    def in_goal(self, point: Tuple[float, float]) -> str:
        """Return LEFT/RIGHT if the point is inside a goal mouth, else ''."""
        for end in (LEFT, RIGHT):
            x1, y1, x2, y2 = self.goal_mouth(end)
            x, y = point
            if x1 <= x <= x2 and y1 <= y <= y2:
                return end
        return ""

    # ---- helpers -----------------------------------------------------------
    @property
    def diagonal(self) -> float:
        return (self.width ** 2 + self.height ** 2) ** 0.5

    def half(self, point: Tuple[float, float]) -> str:
        """Which half of the pitch the point is in (LEFT/RIGHT)."""
        return LEFT if point[0] < self.width / 2.0 else RIGHT
