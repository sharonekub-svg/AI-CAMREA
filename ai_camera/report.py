"""Build the analysis output: a machine-readable JSON and a human summary.

The summary is written in Hebrew because that is the working language of this
project; the JSON keys stay in English so the data is easy to consume from
other tools.
"""

from __future__ import annotations

import json
from typing import Dict, List

from .events import EventDetector, KeyPlay
from .types import Event, TEAM_A, TEAM_B


def build_report(
    detector: EventDetector,
    *,
    video_path: str,
    duration_s: float,
    frames_processed: int,
    fps: float,
) -> Dict:
    a = detector.team_stats[TEAM_A]
    b = detector.team_stats[TEAM_B]
    total_poss = a["possession_frames"] + b["possession_frames"] or 1

    def poss_pct(team_stats):
        return round(100.0 * team_stats["possession_frames"] / total_poss, 1)

    teams = {}
    for label, st in ((TEAM_A, a), (TEAM_B, b)):
        teams[label] = {
            "possession_pct": poss_pct(st),
            "touches": int(st["touches"]),
            "passes": int(st["passes"]),
            "turnovers": int(st["turnovers"]),
            "box_entries": int(st["box_entries"]),
            "goal_candidates": int(st["goal_candidates"]),
            "foul_candidates": int(st["foul_candidates"]),
        }

    top_players = sorted(
        detector.player_touches.items(), key=lambda kv: kv[1], reverse=True
    )[:10]

    return {
        "video": video_path,
        "duration_s": round(duration_s, 1),
        "frames_processed": frames_processed,
        "fps": round(fps, 2),
        "teams": teams,
        "key_plays": [_key_play_dict(k) for k in detector.key_plays],
        "events": [_event_dict(e) for e in detector.events],
        "top_players_by_touches": [
            {"track_id": tid, "team": detector.player_team.get(tid, "?"), "touches": n}
            for tid, n in top_players
        ],
    }


def _event_dict(e: Event) -> Dict:
    return {
        "kind": e.kind,
        "time": e.clock(),
        "time_s": round(e.time_s, 2),
        "team": e.team,
        "track_id": e.track_id,
        "confidence": round(e.confidence, 2),
        "inferred": e.inferred,
        "cues": e.cues,
        "detail": e.detail,
    }


_CUE_HE = {
    "celebration": "חגיגה",
    "restart": "חידוש מהמרכז",
    "roar": "שאגה",
    "whistle": "שריקה",
    "stoppage": "עצירת משחק",
}


def _cue_tag(e: Dict) -> str:
    parts = []
    if e.get("inferred"):
        parts.append("הוסק")
    parts += [_CUE_HE.get(c, c) for c in e.get("cues", [])]
    return f"  [{', '.join(parts)}]" if parts else ""


def _key_play_dict(k: KeyPlay) -> Dict:
    return {
        "team": k.team,
        "start": k.clock(),
        "start_s": round(k.start_s, 2),
        "end_s": round(k.end_s, 2),
        "passes": k.passes,
        "reached_box": k.reached_box,
        "ended_in_goal": k.ended_in_goal,
    }


def write_json(report: Dict, path: str) -> None:
    with open(path, "w", encoding="utf-8") as fh:
        json.dump(report, fh, ensure_ascii=False, indent=2)


def hebrew_summary(report: Dict) -> str:
    t = report["teams"]
    a, b = t[TEAM_A], t[TEAM_B]
    lines: List[str] = []
    lines.append("=" * 56)
    lines.append("  סיכום ניתוח משחק  —  AI-CAMERA")
    lines.append("=" * 56)
    lines.append(f"וידאו:  {report['video']}")
    lines.append(
        f"אורך:  {report['duration_s']} שניות  |  פריימים שנותחו: {report['frames_processed']}"
    )
    lines.append("")
    lines.append(f"{'':14}{'קבוצה A':>12}{'קבוצה B':>12}")
    rows = [
        ("שליטה %", "possession_pct"),
        ("נגיעות", "touches"),
        ("מסירות", "passes"),
        ("איבודי כדור", "turnovers"),
        ("כניסות ל-16", "box_entries"),
        ("גולים (מועמדים)", "goal_candidates"),
        ("פאולים (מועמדים)", "foul_candidates"),
    ]
    for label, key in rows:
        lines.append(f"{label:14}{a[key]:>12}{b[key]:>12}")
    lines.append("")

    lines.append(f"משחקות מפתח שזוהו: {len(report['key_plays'])}")
    for k in report["key_plays"]:
        tag = "→ גול!" if k["ended_in_goal"] else ("→ הגיע ל-16" if k["reached_box"] else "")
        lines.append(f"  • {k['start']}  קבוצה {k['team']}  ({k['passes']} מסירות) {tag}")
    lines.append("")

    goals = [e for e in report["events"] if e["kind"] == "goal"]
    fouls = [e for e in report["events"] if e["kind"] == "foul"]
    lines.append(f"מועמדים לגול: {len(goals)}")
    for e in goals:
        lines.append(f"  • {e['time']}  קבוצה {e['team']}  ({int(e['confidence']*100)}% ביטחון){_cue_tag(e)}")
    lines.append(f"מועמדים לפאול: {len(fouls)}")
    for e in fouls[:15]:
        lines.append(f"  • {e['time']}  לזכות קבוצה {e['team']}  ({int(e['confidence']*100)}% ביטחון){_cue_tag(e)}")
    lines.append("")
    lines.append(
        "הערה: גולים ופאולים מסומנים כ\"מועמדים\" עם רמת ביטחון. חלקם מזוהים ישירות "
        "וחלקם מוסקים מההקשר (חגיגה, חידוש מהמרכז, שריקת שופט, עצירת משחק) — "
        "מסומן ב-[הוסק]. ככל שמצטברים יותר רמזים, הביטחון עולה."
    )
    lines.append("=" * 56)
    return "\n".join(lines)
