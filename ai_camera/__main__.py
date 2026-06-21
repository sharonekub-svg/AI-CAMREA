"""Command-line entry point.

    python -m ai_camera game.mp4                 # analyze a video
    python -m ai_camera game.mp4 --stride 3      # process every 3rd frame
    python -m ai_camera --demo                   # synthetic self-test, no model
    python -m ai_camera game.mp4 --model best.pt # use a football-specific model
"""

from __future__ import annotations

import argparse
import sys

from .config import Config
from .pipeline import analyze_video, analyze_demo
from .report import hebrew_summary


def main(argv=None) -> int:
    p = argparse.ArgumentParser(
        prog="ai_camera",
        description="Analyze a football (soccer) match from a video file.",
    )
    p.add_argument("video", nargs="?", help="path to the match video (mp4/mov/...)")
    p.add_argument("--demo", action="store_true",
                   help="run on synthetic data (no model/video needed)")
    p.add_argument("--model", default=None, help="YOLO weights path (default: yolov8n.pt)")
    p.add_argument("--stride", type=int, default=None,
                   help="process every Nth frame (higher = faster)")
    p.add_argument("--max-frames", type=int, default=None,
                   help="stop after N processed frames (0 = all)")
    p.add_argument("--conf", type=float, default=None, help="detection confidence threshold")
    p.add_argument("--out", default=None, help="output directory (default: out)")
    args = p.parse_args(argv)

    cfg = Config()
    if args.model is not None:
        cfg.model_path = args.model
    if args.stride is not None:
        cfg.frame_stride = args.stride
    if args.max_frames is not None:
        cfg.max_frames = args.max_frames
    if args.conf is not None:
        cfg.conf_threshold = args.conf
    if args.out is not None:
        cfg.output_dir = args.out

    if args.demo:
        report = analyze_demo(cfg)
    elif args.video:
        report = analyze_video(args.video, cfg)
    else:
        p.error("provide a video path, or use --demo")
        return 2

    print(hebrew_summary(report))
    print(f"\nJSON: {report.get('_json_path')}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
