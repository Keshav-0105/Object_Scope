"""
ObjectScope — Visualisation Utilities

Drawing bounding boxes, labels, and confidence values onto frames using
OpenCV primitives.  Supports semi-transparent label backgrounds and
per-class colour coding.
"""

from __future__ import annotations

from typing import Any

import cv2
import numpy as np

from config import CLASS_COLORS


def draw_detections(
    frame: np.ndarray,
    detections: list[dict[str, Any]],
    show_labels: bool = True,
    show_confidence: bool = True,
    show_boxes: bool = True,
    class_colors: list[tuple[int, int, int]] | None = None,
) -> np.ndarray:
    """Draw detection results onto *frame* and return the annotated copy.

    Parameters
    ----------
    frame : np.ndarray
        BGR image (H × W × 3, uint8).
    detections : list[dict]
        Each dict must contain ``bbox``, ``label``, ``confidence``,
        and ``class_id``.
    show_labels : bool
        Whether to render class-name text.
    show_confidence : bool
        Whether to append the confidence percentage to the label.
    show_boxes : bool
        Whether to draw the bounding-box rectangle.
    class_colors : list[tuple[int, int, int]] | None
        BGR colour palette indexed by ``class_id``.  Falls back to the
        global palette from :mod:`config`.

    Returns
    -------
    np.ndarray
        Annotated BGR image (same shape as *frame*).
    """
    if class_colors is None:
        class_colors = CLASS_COLORS

    annotated = frame.copy()
    overlay = annotated.copy()  # for semi-transparent fills

    font = cv2.FONT_HERSHEY_SIMPLEX
    font_scale = 0.55
    font_thickness = 1
    box_thickness = 2

    for det in detections:
        x1, y1, x2, y2 = det["bbox"]
        label: str = det["label"]
        confidence = det.get("confidence", 0.0)
        if confidence is None:
            confidence = 0.0
        class_id: int = det["class_id"]

        color = class_colors[class_id % len(class_colors)]

        # -- Bounding box ------------------------------------------------
        if show_boxes:
            cv2.rectangle(annotated, (x1, y1), (x2, y2), color, box_thickness)

        # -- Label text ---------------------------------------------------
        if show_labels or show_confidence:
            parts: list[str] = []
            if "track_id" in det:
                parts.append(f"#{det['track_id']}")
            if show_labels:
                parts.append(label)
            if show_confidence:
                parts.append(f"{confidence:.0%}")
            text = " ".join(parts)

            (tw, th), baseline = cv2.getTextSize(
                text, font, font_scale, font_thickness
            )

            # Position the label above the box; fall inside if at the top
            label_y = y1 - 6 if y1 - th - 10 > 0 else y1 + th + 6
            label_x = x1

            # Semi-transparent background rectangle
            bg_pt1 = (label_x, label_y - th - 4)
            bg_pt2 = (label_x + tw + 4, label_y + baseline)
            cv2.rectangle(overlay, bg_pt1, bg_pt2, color, cv2.FILLED)

            # Blend the overlay at 60 % opacity
            cv2.addWeighted(overlay, 0.6, annotated, 0.4, 0, annotated)
            # Reset overlay to current annotated state for the next box
            overlay = annotated.copy()

            # White text on top
            cv2.putText(
                annotated,
                text,
                (label_x + 2, label_y),
                font,
                font_scale,
                (255, 255, 255),
                font_thickness,
                cv2.LINE_AA,
            )

    return annotated
