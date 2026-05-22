"""
ObjectScope — Zone Manager

Manages user-defined polygonal zones on the video frame and checks
whether detections fall inside them (using a ray-casting point-in-polygon
algorithm).
"""

from __future__ import annotations

import logging
import time
from typing import Any

logger = logging.getLogger(__name__)


class ZoneManager:
    """Create, remove, and query polygonal detection zones.

    Each zone is a named polygon with a display colour.  At runtime the
    manager checks detection centre-points against all active zones and
    returns alerts for matches.
    """

    def __init__(self) -> None:
        # {name: {"points": [[x,y], ...], "color": "#rrggbb"}}
        self._zones: dict[str, dict[str, Any]] = {}

    # ------------------------------------------------------------------
    # CRUD
    # ------------------------------------------------------------------

    def add_zone(
        self,
        name: str,
        points: list[list[float]],
        color: str = "#ff0000",
    ) -> None:
        """Add (or overwrite) a named polygonal zone.

        Parameters
        ----------
        name : str
            Unique zone identifier.
        points : list[list[float]]
            Polygon vertices as ``[[x1, y1], [x2, y2], …]``.  Coordinates
            are in **normalised** form (0–1) so they are resolution-
            independent.
        color : str
            CSS hex colour for UI display.
        """
        if len(points) < 3:
            raise ValueError("A zone polygon needs at least 3 vertices.")
        self._zones[name] = {"points": points, "color": color}
        logger.info("Zone '%s' added/updated (%d vertices).", name, len(points))

    def remove_zone(self, name: str) -> None:
        """Remove the zone *name*.  No-op if it does not exist."""
        removed = self._zones.pop(name, None)
        if removed:
            logger.info("Zone '%s' removed.", name)

    def get_zones(self) -> dict[str, dict[str, Any]]:
        """Return a copy of all active zones."""
        return dict(self._zones)

    def save_zones(self, file_path: str | Path) -> None:
        """Save zones to a JSON file."""
        import json
        try:
            with open(file_path, "w", encoding="utf-8") as f:
                json.dump(self._zones, f, indent=4)
            logger.info("Saved %d zone(s) to %s", len(self._zones), file_path)
        except Exception as exc:
            logger.error("Failed to save zones to %s: %s", file_path, exc)

    def load_zones(self, file_path: str | Path) -> None:
        """Load zones from a JSON file."""
        import json
        from pathlib import Path
        path = Path(file_path)
        if not path.is_file():
            logger.info("No zones file found at %s. Starting fresh.", file_path)
            return
        try:
            with open(path, "r", encoding="utf-8") as f:
                data = json.load(f)
            if isinstance(data, dict):
                self._zones = data
                logger.info("Loaded %d zone(s) from %s", len(self._zones), file_path)
            else:
                logger.warning("Invalid zones data format in %s", file_path)
        except Exception as exc:
            logger.error("Failed to load zones from %s: %s", file_path, exc)

    # ------------------------------------------------------------------
    # Detection check
    # ------------------------------------------------------------------

    def check_zones(
        self,
        detections: list[dict[str, Any]],
        frame_width: int,
        frame_height: int,
    ) -> list[dict[str, Any]]:
        """Check which detections fall inside defined zones.

        Parameters
        ----------
        detections : list[dict]
            Detection dicts (must have ``bbox``, ``label``, ``confidence``).
        frame_width, frame_height : int
            Actual pixel dimensions of the frame so that normalised zone
            coordinates can be scaled.

        Returns
        -------
        list[dict]
            Zone alerts — each dict contains ``zone_name``,
            ``object_label``, ``confidence``, and ``timestamp``.
        """
        if not self._zones or not detections:
            return []

        alerts: list[dict[str, Any]] = []
        now = time.time()

        for det in detections:
            x1, y1, x2, y2 = det["bbox"]
            cx = (x1 + x2) / 2.0
            cy = (y1 + y2) / 2.0

            for zone_name, zone_info in self._zones.items():
                # Scale normalised polygon points to pixel coords
                poly = [
                    (p[0] * frame_width, p[1] * frame_height)
                    for p in zone_info["points"]
                ]
                if self._point_in_polygon(cx, cy, poly):
                    alerts.append(
                        {
                            "zone_name": zone_name,
                            "object_label": det["label"],
                            "confidence": det["confidence"],
                            "timestamp": now,
                        }
                    )

        return alerts

    # ------------------------------------------------------------------
    # Ray-casting algorithm
    # ------------------------------------------------------------------

    @staticmethod
    def _point_in_polygon(
        px: float,
        py: float,
        polygon: list[tuple[float, float]],
    ) -> bool:
        """Return ``True`` if point (*px*, *py*) is inside *polygon*.

        Uses the classic ray-casting (even-odd rule) algorithm: cast a
        horizontal ray to the right and count edge crossings.
        """
        n = len(polygon)
        inside = False
        j = n - 1
        for i in range(n):
            xi, yi = polygon[i]
            xj, yj = polygon[j]
            if (yi > py) != (yj > py):
                x_intersect = (xj - xi) * (py - yi) / (yj - yi) + xi
                if px < x_intersect:
                    inside = not inside
            j = i
        return inside
