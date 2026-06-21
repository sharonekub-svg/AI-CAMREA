"""Object detection: find players and the ball in each frame.

Uses Ultralytics YOLO when available. Two model styles are supported:

  * a football-specific model whose class names include "player",
    "goalkeeper", "referee", "ball" — used directly; or
  * a generic COCO model — we keep "person" (-> player) and "sports ball"
    (-> ball).

If ultralytics is not installed the detector raises a clear error pointing at
``requirements.txt`` / ``--demo`` mode, so the rest of the pipeline never has
to guess about its dependencies.
"""

from __future__ import annotations

from typing import List, Optional

import numpy as np

from .config import Config
from .types import Detection, PLAYER, GOALKEEPER, REFEREE, BALL

# Map football-specific class names onto our roles.
_ROLE_ALIASES = {
    "player": PLAYER,
    "players": PLAYER,
    "outfield": PLAYER,
    "goalkeeper": GOALKEEPER,
    "keeper": GOALKEEPER,
    "gk": GOALKEEPER,
    "referee": REFEREE,
    "ref": REFEREE,
    "ball": BALL,
    "football": BALL,
    "soccer ball": BALL,
    "sports ball": BALL,
}


class Detector:
    """Thin wrapper around an Ultralytics YOLO model."""

    def __init__(self, cfg: Config):
        self.cfg = cfg
        try:
            from ultralytics import YOLO
        except ImportError as exc:  # pragma: no cover - environment dependent
            raise RuntimeError(
                "ultralytics is not installed. Run `pip install -r requirements.txt`, "
                "or use --demo to exercise the pipeline on synthetic data."
            ) from exc

        self.model = YOLO(cfg.model_path)
        # Names reported by the loaded model, lower-cased for matching.
        self.names = {i: str(n).lower() for i, n in self.model.names.items()}
        self._is_coco = "sports ball" in self.names.values()

    def _role_for_class(self, class_id: int) -> Optional[str]:
        name = self.names.get(class_id, "")
        if name in _ROLE_ALIASES:
            return _ROLE_ALIASES[name]
        # Fall back to COCO ids when the names are unhelpful.
        if class_id == self.cfg.coco_person_id:
            return PLAYER
        if class_id == self.cfg.coco_ball_id:
            return BALL
        return None

    def detect(self, frame_bgr: np.ndarray) -> List[Detection]:
        results = self.model.predict(
            frame_bgr,
            conf=self.cfg.conf_threshold,
            iou=self.cfg.iou_threshold,
            device=self.cfg.device or None,
            verbose=False,
        )[0]

        detections: List[Detection] = []
        if results.boxes is None:
            return detections

        xyxy = results.boxes.xyxy.cpu().numpy()
        conf = results.boxes.conf.cpu().numpy()
        cls = results.boxes.cls.cpu().numpy().astype(int)

        for box, c, k in zip(xyxy, conf, cls):
            role = self._role_for_class(int(k))
            if role is None:
                continue
            detections.append(
                Detection(
                    xyxy=(float(box[0]), float(box[1]), float(box[2]), float(box[3])),
                    confidence=float(c),
                    role=role,
                )
            )
        return detections
