"""Indirect cues that tell us an event happened even when we did not see it.

A single camera often misses the decisive moment — the ball crossing the line,
the contact of a tackle. But the game reacts around it, and that reaction is
very detectable:

  * celebration  — a bunch of same-team players suddenly cluster together
  * stoppage     — everyone on the pitch stops moving at once
  * restart      — the ball sits on the centre circle (a kickoff after a goal)
  * whistle      — the referee's whistle (audio, see audio.py)
  * roar         — a sustained spike in loudness (audio)

This module derives the motion-based cues from the tracked frames. The audio
cues come from :mod:`ai_camera.audio`. Both are merged into a
:class:`SignalTimeline`, which the event layer queries to confirm or infer
goals and fouls.
"""

from __future__ import annotations

import math
import statistics
from collections import defaultdict, deque
from dataclasses import dataclass, field as dc_field
from typing import Dict, List, Optional, Tuple

from .config import Config
from .field import Field
from .types import Frame, BALL, TEAM_A, TEAM_B, TEAM_NONE


@dataclass
class SignalTimeline:
    whistles: List[float] = dc_field(default_factory=list)            # times (s)
    roars: List[Tuple[float, float]] = dc_field(default_factory=list)  # (start,end)
    stoppages: List[Tuple[float, float]] = dc_field(default_factory=list)
    celebrations: List[Tuple[str, float]] = dc_field(default_factory=list)  # (team,t)
    restarts: List[float] = dc_field(default_factory=list)            # times (s)

    # ---- queries -----------------------------------------------------------
    def whistle_near(self, t: float, window: float) -> bool:
        return any(abs(w - t) <= window for w in self.whistles)

    def roar_near(self, t: float, window: float) -> bool:
        return any(s - window <= t <= e + window for s, e in self.roars)

    def stoppage_near(self, t: float, window: float) -> bool:
        return any(s - window <= t <= e + window for s, e in self.stoppages)

    def celebration_near(self, t: float, window: float) -> Optional[str]:
        best, best_dt = None, window
        for team, ct in self.celebrations:
            dt = abs(ct - t)
            if dt <= best_dt:
                best, best_dt = team, dt
        return best

    def restart_after(self, t: float, window: float) -> bool:
        # a kickoff comes shortly *after* the goal
        return any(t - 1.0 <= r <= t + window for r in self.restarts)

    def is_dead_ball(self, t: float, celebration_window: float) -> bool:
        """The ball is effectively dead: play stopped, or a celebration is on.

        Possession/pass/touch counting is paused during these windows so a
        goalmouth scramble or a goal celebration does not inflate the stats.
        Celebrations only suppress *after* they start (the goal that triggered
        them happened just before, and must still be detectable).
        """
        if any(s <= t <= e for s, e in self.stoppages):
            return True
        return any(ct <= t <= ct + celebration_window for _, ct in self.celebrations)


class MotionAnalyzer:
    """Derive celebration / stoppage / restart cues from tracked frames."""

    def __init__(self, cfg: Config, field: Field):
        self.cfg = cfg
        self.field = field
        self._prev_pos: Dict[int, Tuple[float, float]] = {}
        self._speed_hist: deque = deque(maxlen=40)
        self._stoppage_run: int = 0
        self._stoppage_start: Optional[float] = None
        self._last_celebration: float = -10.0
        self._last_restart: float = -10.0
        self._spread_hist: Dict[str, deque] = {
            TEAM_A: deque(maxlen=40), TEAM_B: deque(maxlen=40)
        }
        self.timeline = SignalTimeline()

    def build(self, frames: List[Frame]) -> SignalTimeline:
        prev_t: Optional[float] = None
        for frame in frames:
            dt = (frame.time_s - prev_t) if prev_t is not None else 0.0
            prev_t = frame.time_s
            self._update_motion(frame, dt)
            self._update_celebration(frame)
            self._update_restart(frame)
        # close a dangling stoppage
        if self._stoppage_start is not None:
            self.timeline.stoppages.append((self._stoppage_start, prev_t or self._stoppage_start))
        return self.timeline

    # ------------------------------------------------------------------
    def _update_motion(self, frame: Frame, dt: float) -> None:
        speeds = []
        cur_pos: Dict[int, Tuple[float, float]] = {}
        for p in frame.players:
            if p.track_id is None:
                continue
            c = p.center
            cur_pos[p.track_id] = c
            prev = self._prev_pos.get(p.track_id)
            if prev is not None and dt > 0:
                speeds.append(math.hypot(c[0] - prev[0], c[1] - prev[1]) / dt)
        self._prev_pos = cur_pos

        if not speeds:
            return
        mean_speed = statistics.fmean(speeds)
        baseline = statistics.median(self._speed_hist) if len(self._speed_hist) >= 8 else None
        self._speed_hist.append(mean_speed)

        if baseline and baseline > 1e-6:
            if mean_speed < self.cfg.stoppage_drop_frac * baseline:
                self._stoppage_run += 1
                if self._stoppage_run == self.cfg.stoppage_min_frames:
                    self._stoppage_start = frame.time_s
            else:
                if self._stoppage_start is not None:
                    self.timeline.stoppages.append((self._stoppage_start, frame.time_s))
                    self._stoppage_start = None
                self._stoppage_run = 0

    def _update_celebration(self, frame: Frame) -> None:
        by_team: Dict[str, List[Tuple[float, float]]] = defaultdict(list)
        for p in frame.players:
            if p.team in (TEAM_A, TEAM_B):
                by_team[p.team].append(p.center)

        cooldown = frame.time_s - self._last_celebration < self.cfg.context_window_s
        for team, pts in by_team.items():
            if len(pts) < self.cfg.celebration_min_players:
                continue
            cx = statistics.fmean(x for x, _ in pts)
            cy = statistics.fmean(y for _, y in pts)
            spread = statistics.fmean(math.hypot(x - cx, y - cy) for x, y in pts)

            hist = self._spread_hist[team]
            baseline = statistics.median(hist) if len(hist) >= 8 else None
            hist.append(spread)

            # a celebration is an abnormal collapse of the team's formation
            if (not cooldown and baseline
                    and spread < self.cfg.celebration_tightness_ratio * baseline):
                self.timeline.celebrations.append((team, frame.time_s))
                self._last_celebration = frame.time_s

    def _update_restart(self, frame: Frame) -> None:
        if frame.ball is None:
            return
        if frame.time_s - self._last_restart < self.cfg.context_window_s:
            return
        x, y = frame.ball.center
        midx, midy = frame.width / 2.0, frame.height / 2.0
        if (abs(x - midx) <= self.cfg.center_x_frac * frame.width and
                abs(y - midy) <= self.cfg.center_y_frac * frame.height):
            self.timeline.restarts.append(frame.time_s)
            self._last_restart = frame.time_s
