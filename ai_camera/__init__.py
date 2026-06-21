"""AI-CAMERA — analyze a football (soccer) match from a video file.

Give it a video of a game and it tracks the players and the ball and reports
on the things that matter in a match:

  * goals          (גולים)   — ball crossing into a goal mouth
  * fouls           (פאולים)  — player going down next to an opponent
  * passes / touches (מסירות/נגיעות) — per player and per team
  * position & movement (מיקום ותנועה) — players, ball, and the two penalty boxes (16)

The public entry point is :func:`ai_camera.pipeline.analyze_video`. The command
line entry point is ``python -m ai_camera <video.mp4>``.
"""

from .config import Config
from .pipeline import analyze_video

__all__ = ["Config", "analyze_video"]
__version__ = "0.1.0"
