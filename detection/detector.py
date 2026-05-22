"""
ObjectScope — Detection Pipeline

High-level API that ties together a model, the visualiser, and
running statistics.  Provides ``process_image`` / ``process_video_frame``
for single-shot and streaming use-cases.
"""

from __future__ import annotations

import logging
import time
from collections import defaultdict
from pathlib import Path
from typing import Any

import cv2
import numpy as np

from config import DEFAULT_CONFIDENCE_THRESHOLD, DEFAULT_MODEL_NAME
from models.model_manager import manager as model_manager
from utils.visualization import draw_detections
from detection.tracker import ObjectTracker
from utils.privacy import blur_faces as blur_faces_fn

logger = logging.getLogger(__name__)


class DetectionPipeline:
    """Stateful detection pipeline that accumulates per-class statistics.

    Typical usage::

        pipeline = DetectionPipeline()
        annotated, dets = pipeline.process_image("photo.jpg", "yolov8", 0.5)
        stats = pipeline.get_stats()
    """

    def __init__(self) -> None:
        self._class_counts: dict[str, int] = defaultdict(int)
        self._class_positions: dict[str, list[list[int]]] = defaultdict(list)
        self._timestamps: list[float] = []
        self._total_frames: int = 0
        self._total_detections: int = 0
        self._tracker = ObjectTracker()
        self._frame_width = 0
        self._frame_height = 0
        self._mode: str = "realtime"

    # ------------------------------------------------------------------
    # Public helpers
    # ------------------------------------------------------------------

    def process_image(
        self,
        image_path_or_array: str | Path | np.ndarray,
        model_name: str = DEFAULT_MODEL_NAME,
        conf_threshold: float = DEFAULT_CONFIDENCE_THRESHOLD,
        show_labels: bool = True,
        show_conf: bool = True,
        show_boxes: bool = True,
        blur_faces: bool = False,
        use_tracking: bool = False,
        video_timestamp: float | None = None,
    ) -> tuple[np.ndarray, list[dict[str, Any]]]:
        """Run detection on an image (file path or numpy array).

        Returns
        -------
        tuple[np.ndarray, list[dict]]
            The annotated BGR frame and a list of detection dicts.
        """
        if isinstance(image_path_or_array, (str, Path)):
            frame = cv2.imread(str(image_path_or_array))
            if frame is None:
                raise FileNotFoundError(
                    f"Could not read image: {image_path_or_array}"
                )
        else:
            frame = image_path_or_array

        return self._run_detection(
            frame, model_name, conf_threshold,
            show_labels, show_conf, show_boxes,
            blur_faces=blur_faces,
            use_tracking=use_tracking,
            video_timestamp=video_timestamp,
        )

    def process_video_frame(
        self,
        frame: np.ndarray,
        model_name: str = DEFAULT_MODEL_NAME,
        conf_threshold: float = DEFAULT_CONFIDENCE_THRESHOLD,
        show_labels: bool = True,
        show_conf: bool = True,
        show_boxes: bool = True,
        blur_faces: bool = False,
        use_tracking: bool = False,
        video_timestamp: float | None = None,
    ) -> tuple[np.ndarray, list[dict[str, Any]]]:
        """Run detection on a single video frame (numpy array).

        Returns the same tuple as :meth:`process_image`.
        """
        return self._run_detection(
            frame, model_name, conf_threshold,
            show_labels, show_conf, show_boxes,
            blur_faces=blur_faces,
            use_tracking=use_tracking,
            video_timestamp=video_timestamp,
        )

    # ------------------------------------------------------------------
    # Statistics
    # ------------------------------------------------------------------

    def get_stats(self) -> dict[str, Any]:
        """Return accumulated detection statistics."""
        # Flatten all positions into a single list of [x, y] coordinates
        positions = []
        for class_name, pts in self._class_positions.items():
            positions.extend(pts)
        return {
            "total_frames": self._total_frames,
            "total_detections": self._total_detections,
            "class_counts": dict(self._class_counts),
            "recent_timestamps": self._timestamps if self._mode == "video" else self._timestamps[-100:],
            "positions": positions,
            "frame_width": self._frame_width,
            "frame_height": self._frame_height,
            "mode": self._mode,
        }

    def reset_stats(self) -> None:
        """Clear all accumulated statistics."""
        self._class_counts.clear()
        self._class_positions.clear()
        self._timestamps.clear()
        self._total_frames = 0
        self._total_detections = 0
        self._tracker.reset()
        self._mode = "realtime"
        logger.info("Detection statistics reset.")

    # ------------------------------------------------------------------
    # Internal
    # ------------------------------------------------------------------

    def _run_detection(
        self,
        frame: np.ndarray,
        model_name: str,
        conf_threshold: float,
        show_labels: bool,
        show_conf: bool,
        show_boxes: bool,
        blur_faces: bool = False,
        use_tracking: bool = False,
        video_timestamp: float | None = None,
    ) -> tuple[np.ndarray, list[dict[str, Any]]]:
        """Core detection + annotation + stats accumulation."""
        self._frame_width = frame.shape[1]
        self._frame_height = frame.shape[0]

        # Anonymize faces if toggled
        if blur_faces:
            frame = blur_faces_fn(frame)

        detector = model_manager.get_model(model_name)
        detections = detector.detect(frame, conf_threshold)

        # Apply object tracking if toggled
        if use_tracking:
            detections = self._tracker.update(detections, frame)

        # Update stats
        self._total_frames += 1
        self._total_detections += len(detections)
        if video_timestamp is not None:
            self._timestamps.append(video_timestamp)
            self._mode = "video"
        else:
            self._timestamps.append(time.time())
            self._mode = "realtime"
        for det in detections:
            self._class_counts[det["label"]] += 1
            cx = (det["bbox"][0] + det["bbox"][2]) // 2
            cy = (det["bbox"][1] + det["bbox"][3]) // 2
            self._class_positions[det["label"]].append([cx, cy])

        # Annotate
        annotated = draw_detections(
            frame, detections,
            show_labels=show_labels,
            show_confidence=show_conf,
            show_boxes=show_boxes,
        )

        return annotated, detections
