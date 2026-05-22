"""
ObjectScope — Export Utilities

Functions to serialise detection results to CSV and JSON files.
"""

from __future__ import annotations

import csv
import json
import logging
from pathlib import Path
from typing import Any

logger = logging.getLogger(__name__)


def export_to_csv(
    detections_list: list[dict[str, Any]],
    filepath: str | Path,
) -> Path:
    """Write *detections_list* to a CSV file at *filepath*.

    Each item in *detections_list* should be a flat dict with keys like
    ``frame_number``, ``timestamp``, ``class``, ``confidence``,
    ``x1``, ``y1``, ``x2``, ``y2``, and optionally ``zone``.

    Parameters
    ----------
    detections_list : list[dict]
        Flat detection records.
    filepath : str | Path
        Destination CSV file path.

    Returns
    -------
    Path
        The resolved path of the written file.
    """
    filepath = Path(filepath)
    filepath.parent.mkdir(parents=True, exist_ok=True)

    fieldnames = [
        "frame_number",
        "timestamp",
        "class",
        "confidence",
        "x1",
        "y1",
        "x2",
        "y2",
        "zone",
    ]

    with filepath.open("w", newline="", encoding="utf-8") as fh:
        writer = csv.DictWriter(
            fh, fieldnames=fieldnames, extrasaction="ignore"
        )
        writer.writeheader()
        for row in detections_list:
            writer.writerow(row)

    logger.info("Exported %d detection(s) → %s", len(detections_list), filepath)
    return filepath


def export_to_json(
    detections_list: list[dict[str, Any]],
    filepath: str | Path,
) -> Path:
    """Write *detections_list* to a pretty-printed JSON file.

    Parameters
    ----------
    detections_list : list[dict]
        Detection records (may contain nested structures).
    filepath : str | Path
        Destination JSON file path.

    Returns
    -------
    Path
        The resolved path of the written file.
    """
    filepath = Path(filepath)
    filepath.parent.mkdir(parents=True, exist_ok=True)

    with filepath.open("w", encoding="utf-8") as fh:
        json.dump(detections_list, fh, indent=2, default=str)

    logger.info("Exported %d detection(s) → %s", len(detections_list), filepath)
    return filepath


def detections_to_flat_records(
    detections: list[dict[str, Any]],
    frame_number: int = 0,
    timestamp: float = 0.0,
    zone: str = "",
) -> list[dict[str, Any]]:
    """Convert the internal detection format to flat export records.

    Parameters
    ----------
    detections : list[dict]
        Raw detection dicts (with ``bbox``, ``label``, ``confidence``, …).
    frame_number : int
        Frame index for video context.
    timestamp : float
        Elapsed time in seconds.
    zone : str
        Name of the zone the detections were collected in (or empty).

    Returns
    -------
    list[dict]
        Flat records suitable for :func:`export_to_csv` / :func:`export_to_json`.
    """
    records: list[dict[str, Any]] = []
    for det in detections:
        bbox = det["bbox"]
        records.append(
            {
                "frame_number": frame_number,
                "timestamp": round(timestamp, 3),
                "class": det["label"],
                "confidence": round(det["confidence"], 4),
                "x1": bbox[0],
                "y1": bbox[1],
                "x2": bbox[2],
                "y2": bbox[3],
                "zone": zone,
            }
        )
    return records
