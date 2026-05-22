"""
ObjectScope — Object Tracker

Provides persistent object tracking across video frames.
Uses Deep SORT when available, otherwise falls back to a simple
centroid-based tracker that assigns consistent IDs to objects.
"""

from __future__ import annotations

import logging
import math
from typing import Any

import numpy as np

logger = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# Try to import Deep SORT (optional dependency)
# ---------------------------------------------------------------------------
try:
    from deep_sort_realtime.deepsort_tracker import DeepSort

    _HAS_DEEPSORT = True
    logger.info("Deep SORT available — using DeepSort tracker.")
except ImportError:
    _HAS_DEEPSORT = False
    logger.info(
        "Deep SORT not installed — using centroid fallback tracker. "
        "Install with: pip install deep-sort-realtime"
    )


class ObjectTracker:
    """Assign persistent IDs to detected objects across frames.

    Uses Deep SORT if the ``deep-sort-realtime`` package is installed,
    otherwise falls back to a simple centroid-distance tracker.

    Parameters
    ----------
    max_age : int
        Maximum number of frames a track can remain unmatched before
        being deleted.
    max_distance : float
        Maximum pixel distance between centroids for centroid-based
        matching (ignored when Deep SORT is used).
    """

    def __init__(
        self,
        max_age: int = 30,
        max_distance: float = 80.0,
    ) -> None:
        self._max_age = max_age
        self._max_distance = max_distance
        self._next_id = 1

        # Active tracks: {track_id: {cx, cy, age, label}}
        self._tracks: dict[int, dict[str, Any]] = {}

        if _HAS_DEEPSORT:
            self._deepsort: DeepSort | None = DeepSort(max_age=max_age)
        else:
            self._deepsort = None

    # ------------------------------------------------------------------
    # Public API
    # ------------------------------------------------------------------

    def update(
        self,
        detections: list[dict[str, Any]],
        frame: np.ndarray | None = None,
    ) -> list[dict[str, Any]]:
        """Update tracks with new detections and return tracked results.

        Parameters
        ----------
        detections : list[dict]
            Detection dicts (``bbox``, ``label``, ``confidence``, ``class_id``).
        frame : np.ndarray | None
            The current video frame (required for Deep SORT appearance
            features; ignored by the centroid tracker).

        Returns
        -------
        list[dict]
            Detection dicts augmented with a ``track_id`` key.
        """
        if not detections:
            self._age_tracks()
            return []

        if self._deepsort is not None and frame is not None:
            return self._update_deepsort(detections, frame)

        return self._update_centroid(detections)

    def get_active_tracks(self) -> dict[int, dict[str, Any]]:
        """Return a shallow copy of currently active track metadata."""
        return dict(self._tracks)

    def reset(self) -> None:
        """Clear all tracks and reset the ID counter."""
        self._tracks.clear()
        self._next_id = 1
        if _HAS_DEEPSORT:
            self._deepsort = DeepSort(max_age=self._max_age)
        logger.info("Object tracker reset.")

    @staticmethod
    def is_deepsort_available() -> bool:
        """Return whether Deep SORT is installed."""
        return _HAS_DEEPSORT

    # ------------------------------------------------------------------
    # Deep SORT backend
    # ------------------------------------------------------------------

    def _update_deepsort(
        self,
        detections: list[dict[str, Any]],
        frame: np.ndarray,
    ) -> list[dict[str, Any]]:
        """Update using the Deep SORT tracker."""
        assert self._deepsort is not None

        # Convert to Deep SORT input format: ([x, y, w, h], conf, class)
        bbs: list[tuple[list[int], float, str]] = []
        for det in detections:
            x1, y1, x2, y2 = det["bbox"]
            w, h = x2 - x1, y2 - y1
            bbs.append(([x1, y1, w, h], det["confidence"], det["label"]))

        tracks = self._deepsort.update_tracks(bbs, frame=frame)

        tracked: list[dict[str, Any]] = []
        for track in tracks:
            if not track.is_confirmed():
                continue

            tid = track.track_id
            ltrb = track.to_ltrb()
            det_class = (
                track.det_class
                if hasattr(track, "det_class")
                else track.get_det_class()
            )

            tracked.append(
                {
                    "bbox": [
                        int(ltrb[0]),
                        int(ltrb[1]),
                        int(ltrb[2]),
                        int(ltrb[3]),
                    ],
                    "label": det_class or "object",
                    "confidence": (
                        track.det_conf
                        if getattr(track, "det_conf", None) is not None
                        else 0.5
                    ),
                    "track_id": tid,
                    "class_id": 0,
                }
            )

        return tracked

    # ------------------------------------------------------------------
    # Centroid-based fallback
    # ------------------------------------------------------------------

    def _update_centroid(
        self,
        detections: list[dict[str, Any]],
    ) -> list[dict[str, Any]]:
        """Simple centroid-distance matching tracker."""
        # Compute centroids
        new_centroids: list[tuple[float, float]] = []
        for det in detections:
            x1, y1, x2, y2 = det["bbox"]
            new_centroids.append(((x1 + x2) / 2.0, (y1 + y2) / 2.0))

        # Greedy nearest-neighbour matching
        used_tracks: set[int] = set()
        assignments: list[int | None] = [None] * len(detections)

        for i, (cx, cy) in enumerate(new_centroids):
            best_id: int | None = None
            best_dist = self._max_distance

            for tid, track in self._tracks.items():
                if tid in used_tracks:
                    continue
                dist = math.sqrt(
                    (cx - track["cx"]) ** 2 + (cy - track["cy"]) ** 2
                )
                if dist < best_dist:
                    best_dist = dist
                    best_id = tid

            if best_id is not None:
                assignments[i] = best_id
                used_tracks.add(best_id)

        # Build result and update tracks
        result: list[dict[str, Any]] = []
        new_tracks: dict[int, dict[str, Any]] = {}

        for i, det in enumerate(detections):
            cx, cy = new_centroids[i]

            if assignments[i] is not None:
                tid = assignments[i]
            else:
                tid = self._next_id
                self._next_id += 1

            new_tracks[tid] = {
                "cx": cx,
                "cy": cy,
                "age": 0,
                "label": det["label"],
            }
            result.append({**det, "track_id": tid})

        # Keep unmatched tracks alive up to max_age
        for tid, track in self._tracks.items():
            if tid not in used_tracks:
                track["age"] += 1
                if track["age"] < self._max_age:
                    new_tracks[tid] = track

        self._tracks = new_tracks
        return result

    # ------------------------------------------------------------------
    # Helpers
    # ------------------------------------------------------------------

    def _age_tracks(self) -> None:
        """Increment age on all tracks and prune expired ones."""
        expired = [
            tid
            for tid, track in self._tracks.items()
            if track.setdefault("age", 0) + 1 >= self._max_age
        ]
        for tid, track in self._tracks.items():
            track["age"] = track.get("age", 0) + 1
        for tid in expired:
            del self._tracks[tid]
