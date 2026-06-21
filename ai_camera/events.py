"""Turn tracked frames into football events and statistics.

This is where raw boxes become a reading of the game. Fed one processed frame
at a time it maintains who has the ball and derives:

  * possession  — share of time each team controls the ball
  * touches     — a new control spell for a player counts as a touch
  * passes      — control moving between two players of the same team
  * turnovers   — control lost to the opponent ("נגיעות שהן בעיה לקבוצה השנייה")
  * box entries — the ball reaching a penalty area (the "16")
  * goals       — ball reaching a goal mouth (candidate, needs review)
  * fouls       — a player going to ground next to an opponent (candidate)
  * key plays   — a possession that reaches the box with several passes, or a goal

Goal and foul detection from a single uncalibrated camera is inherently
heuristic; these are emitted as *candidates* with a confidence, not verdicts.
"""

from __future__ import annotations

import math
from collections import defaultdict
from dataclasses import dataclass, field as dc_field
from typing import Dict, List, Optional

from .config import Config
from .field import Field, LEFT, RIGHT
from .types import (
    Detection,
    Event,
    Frame,
    TEAM_A,
    TEAM_B,
    TEAM_NONE,
)


@dataclass
class KeyPlay:
    team: str
    start_s: float
    end_s: float
    passes: int
    ended_in_goal: bool
    reached_box: bool

    def clock(self) -> str:
        m, s = divmod(int(self.start_s), 60)
        return f"{m:02d}:{s:02d}"


def _empty_team_stats() -> Dict[str, float]:
    return {
        "possession_frames": 0,
        "touches": 0,
        "passes": 0,
        "turnovers": 0,
        "box_entries": 0,
        "goal_candidates": 0,
        "foul_candidates": 0,
    }


class EventDetector:
    def __init__(self, cfg: Config, field: Field):
        self.cfg = cfg
        self.field = field
        self.events: List[Event] = []
        self.key_plays: List[KeyPlay] = []
        self.team_stats: Dict[str, Dict[str, float]] = {
            TEAM_A: _empty_team_stats(),
            TEAM_B: _empty_team_stats(),
        }
        self.player_touches: Dict[int, int] = defaultdict(int)
        self.player_team: Dict[int, str] = {}

        # possession state
        self._holder: Optional[int] = None
        self._holder_team: str = TEAM_NONE
        self._holder_frames: int = 0

        # current key-play sequence
        self._seq_team: str = TEAM_NONE
        self._seq_start_s: float = 0.0
        self._seq_passes: int = 0
        self._seq_reached_box: bool = False

        # debouncing
        self._last_goal_s: float = -10.0
        self._last_box_entry: Dict[str, float] = {}
        self._last_foul_s: float = -10.0
        self._ball_in_box: str = ""

    # ------------------------------------------------------------------
    def update(self, frame: Frame) -> None:
        holder = self._nearest_player_to_ball(frame)
        self._update_possession(frame, holder)
        self._update_box_and_goal(frame)
        self._update_fouls(frame)

    def finalize(self) -> None:
        self._close_sequence(end_s=self._seq_start_s, ended_in_goal=False)

    # ------------------------------------------------------------------
    def _nearest_player_to_ball(self, frame: Frame) -> Optional[Detection]:
        if frame.ball is None or not frame.players:
            return None
        bx, by = frame.ball.center
        radius = self.cfg.possession_radius_frac * self.field.diagonal
        best, best_d = None, radius
        for p in frame.players:
            fx, fy = p.feet
            d = math.hypot(fx - bx, fy - by)
            if d <= best_d:
                best, best_d = p, d
        return best

    def _update_possession(self, frame: Frame, holder: Optional[Detection]) -> None:
        if holder is None or holder.track_id is None or holder.team == TEAM_NONE:
            return

        self.player_team[holder.track_id] = holder.team
        self.team_stats[holder.team]["possession_frames"] += 1

        if holder.track_id == self._holder:
            self._holder_frames += 1
            return

        # A new player is now in control.
        prev_holder, prev_team = self._holder, self._holder_team

        # Count a touch once control is established (debounced).
        if self._holder_frames >= self.cfg.touch_min_frames or self._holder is None:
            self.player_touches[holder.track_id] += 1
            self.team_stats[holder.team]["touches"] += 1

        if prev_holder is not None and prev_team != TEAM_NONE:
            if prev_team == holder.team:
                # same-team control change = a pass
                self.team_stats[holder.team]["passes"] += 1
                self._seq_passes += 1
                self.events.append(
                    Event("pass", frame.time_s, frame.index, team=holder.team,
                          track_id=holder.track_id)
                )
            else:
                # control lost to the opponent = a turnover for the previous team
                self.team_stats[prev_team]["turnovers"] += 1
                self.events.append(
                    Event("turnover", frame.time_s, frame.index, team=prev_team,
                          detail=f"ball won by team {holder.team}")
                )
                self._close_sequence(end_s=frame.time_s, ended_in_goal=False)
                self._start_sequence(holder.team, frame.time_s)

        if self._seq_team == TEAM_NONE:
            self._start_sequence(holder.team, frame.time_s)

        self._holder = holder.track_id
        self._holder_team = holder.team
        self._holder_frames = 1

    def _update_box_and_goal(self, frame: Frame) -> None:
        if frame.ball is None:
            return
        point = frame.ball.center

        # --- penalty-area ("16") entry ---
        box = self.field.which_box(point)
        if box and box != self._ball_in_box and self._holder_team != TEAM_NONE:
            last = self._last_box_entry.get(self._holder_team, -10.0)
            if frame.time_s - last > 1.0:
                self.team_stats[self._holder_team]["box_entries"] += 1
                self._last_box_entry[self._holder_team] = frame.time_s
                self._seq_reached_box = True
                self.events.append(
                    Event("box_entry", frame.time_s, frame.index,
                          team=self._holder_team, detail=f"into {box} 16")
                )
        self._ball_in_box = box

        # --- goal candidate ---
        end = self.field.in_goal(point)
        if end and frame.time_s - self._last_goal_s > 3.0:
            scorer = self._holder_team if self._holder_team != TEAM_NONE else TEAM_NONE
            self._last_goal_s = frame.time_s
            if scorer != TEAM_NONE:
                self.team_stats[scorer]["goal_candidates"] += 1
            self.events.append(
                Event("goal", frame.time_s, frame.index, team=scorer,
                      confidence=self.cfg.goal_min_confidence,
                      detail=f"ball reached {end} goal mouth")
            )
            self._close_sequence(end_s=frame.time_s, ended_in_goal=True)
            self._start_sequence(TEAM_NONE, frame.time_s)

    def _update_fouls(self, frame: Frame) -> None:
        if frame.time_s - self._last_foul_s < 2.0:
            return
        prox = self.cfg.foul_proximity_frac * self.field.diagonal
        for p in frame.players:
            if p.team == TEAM_NONE:
                continue
            if p.aspect_ratio >= self.cfg.down_aspect_ratio:
                continue  # still standing
            # p looks like it went down — is an opponent right there?
            px, py = p.center
            for q in frame.players:
                if q.team == TEAM_NONE or q.team == p.team:
                    continue
                qx, qy = q.center
                if math.hypot(px - qx, py - qy) <= prox:
                    self.team_stats[q.team]["foul_candidates"] += 1
                    self.events.append(
                        Event("foul", frame.time_s, frame.index, team=q.team,
                              confidence=0.4,
                              detail=f"team {p.team} player down near team {q.team}")
                    )
                    self._last_foul_s = frame.time_s
                    return

    # ------------------------------------------------------------------
    def _start_sequence(self, team: str, start_s: float) -> None:
        self._seq_team = team
        self._seq_start_s = start_s
        self._seq_passes = 0
        self._seq_reached_box = False

    def _close_sequence(self, end_s: float, ended_in_goal: bool) -> None:
        if self._seq_team == TEAM_NONE:
            return
        is_key = ended_in_goal or (
            self._seq_reached_box and self._seq_passes >= self.cfg.key_play_min_passes
        )
        if is_key:
            self.key_plays.append(
                KeyPlay(
                    team=self._seq_team,
                    start_s=self._seq_start_s,
                    end_s=end_s,
                    passes=self._seq_passes,
                    ended_in_goal=ended_in_goal,
                    reached_box=self._seq_reached_box,
                )
            )
        self._seq_team = TEAM_NONE
