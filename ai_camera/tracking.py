"""Assign stable IDs to players across frames using ByteTrack (supervision).

Players are tracked so we can count per-player touches and follow movement.
The ball is small and fast; rather than give it a flaky track id we simply take
the most confident ball detection per frame and smooth it in the event layer.
"""

from __future__ import annotations

from typing import List, Tuple

import numpy as np

from .config import Config
from .types import Detection, BALL


class PlayerTracker:
    def __init__(self, cfg: Config, fps: float):
        self.cfg = cfg
        try:
            import supervision as sv
        except ImportError as exc:  # pragma: no cover - environment dependent
            raise RuntimeError(
                "supervision is not installed. Run `pip install -r requirements.txt`, "
                "or use --demo to exercise the pipeline on synthetic data."
            ) from exc

        self._sv = sv
        self.tracker = sv.ByteTrack(
            track_activation_threshold=cfg.track_activation_threshold,
            lost_track_buffer=cfg.lost_track_buffer,
            minimum_matching_threshold=cfg.min_matching_threshold,
            frame_rate=int(round(fps)) or 25,
        )

    def update(self, detections: List[Detection]) -> Tuple[List[Detection], List[Detection]]:
        """Return (tracked_players, balls). Players carry stable track_ids."""
        sv = self._sv
        players = [d for d in detections if d.role != BALL]
        balls = [d for d in detections if d.role == BALL]

        if not players:
            return [], balls

        xyxy = np.array([d.xyxy for d in players], dtype=float)
        conf = np.array([d.confidence for d in players], dtype=float)
        class_id = np.zeros(len(players), dtype=int)

        sv_det = sv.Detections(xyxy=xyxy, confidence=conf, class_id=class_id)
        tracked = self.tracker.update_with_detections(sv_det)

        out: List[Detection] = []
        for i in range(len(tracked)):
            box = tracked.xyxy[i]
            tid = int(tracked.tracker_id[i]) if tracked.tracker_id is not None else None
            # Recover the original role/confidence by nearest-centre match.
            src = _nearest(players, box)
            out.append(
                Detection(
                    xyxy=(float(box[0]), float(box[1]), float(box[2]), float(box[3])),
                    confidence=src.confidence if src else 0.0,
                    role=src.role if src else players[0].role,
                    track_id=tid,
                )
            )
        return out, balls


def _nearest(players: List[Detection], box) -> Detection | None:
    cx = (box[0] + box[2]) / 2.0
    cy = (box[1] + box[3]) / 2.0
    best, best_d = None, float("inf")
    for p in players:
        pcx, pcy = p.center
        d = (pcx - cx) ** 2 + (pcy - cy) ** 2
        if d < best_d:
            best, best_d = p, d
    return best
