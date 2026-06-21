"""Split players into two teams by jersey colour.

For each tracked player we sample the dominant colour of the upper-body region
(the shirt) and accumulate it per track id. Once enough colour evidence is
collected we cluster all tracks into two groups with KMeans. Each track then
gets a stable team label (A/B) for the rest of the match.

Goalkeepers and referees often wear distinct colours and may land in either
cluster; that is fine for v1 statistics. Supply a football-specific model with
explicit goalkeeper/referee classes to exclude them cleanly.
"""

from __future__ import annotations

from collections import defaultdict
from typing import Dict, List

import numpy as np

from .config import Config
from .types import Detection, TEAM_A, TEAM_B, TEAM_NONE, BALL


class TeamClassifier:
    def __init__(self, cfg: Config):
        self.cfg = cfg
        self._samples: Dict[int, List[np.ndarray]] = defaultdict(list)
        self._team_of: Dict[int, str] = {}
        self._fitted = False

    def observe(self, frame_bgr: np.ndarray, players: List[Detection]) -> None:
        """Collect a jersey-colour sample from each tracked player."""
        h, w = frame_bgr.shape[:2]
        for p in players:
            if p.role == BALL or p.track_id is None:
                continue
            colour = self._jersey_colour(frame_bgr, p, w, h)
            if colour is not None:
                self._samples[p.track_id].append(colour)

    def fit(self) -> None:
        """Cluster accumulated colours into two teams."""
        track_ids, vectors = [], []
        for tid, samples in self._samples.items():
            if not samples:
                continue
            track_ids.append(tid)
            vectors.append(np.mean(samples, axis=0))

        if len(vectors) < self.cfg.n_teams:
            self._fitted = True
            return

        from sklearn.cluster import KMeans

        X = np.array(vectors, dtype=float)
        km = KMeans(n_clusters=self.cfg.n_teams, n_init=10, random_state=0)
        labels = km.fit_predict(X)

        # Map cluster 0/1 to A/B deterministically (darker mean -> A).
        order = np.argsort([np.mean(c) for c in km.cluster_centers_])
        label_map = {int(order[0]): TEAM_A, int(order[1]): TEAM_B}
        for tid, lbl in zip(track_ids, labels):
            self._team_of[tid] = label_map.get(int(lbl), TEAM_NONE)
        self._fitted = True

    def team_of(self, track_id: int) -> str:
        return self._team_of.get(track_id, TEAM_NONE)

    def assign(self, players: List[Detection]) -> None:
        """Stamp the team label onto each player detection (in place)."""
        for p in players:
            if p.track_id is not None:
                p.team = self.team_of(p.track_id)

    # ------------------------------------------------------------------
    def _jersey_colour(self, frame_bgr, det: Detection, w: int, h: int):
        x1, y1, x2, y2 = det.xyxy
        bh = y2 - y1
        ty = int(max(0, y1 + self.cfg.jersey_top * bh))
        by = int(min(h, y1 + self.cfg.jersey_bottom * bh))
        lx = int(max(0, x1))
        rx = int(min(w, x2))
        if by <= ty or rx <= lx:
            return None
        crop = frame_bgr[ty:by, lx:rx]
        if crop.size == 0:
            return None
        # Median colour is robust to grass/limbs leaking into the crop.
        return np.median(crop.reshape(-1, 3), axis=0)
