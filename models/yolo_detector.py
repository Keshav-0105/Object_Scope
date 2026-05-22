"""
ObjectScope — YOLO Detector & Base Detector ABC

Defines the ``BaseDetector`` abstract class that every detection backend
must implement, and provides the default ``YOLODetector`` implementation
backed by the *ultralytics* library.
"""

from __future__ import annotations

import abc
import logging
from pathlib import Path
from typing import Any

import numpy as np

logger = logging.getLogger(__name__)


# ======================================================================
# Abstract base class
# ======================================================================

class BaseDetector(abc.ABC):
    """Common interface for all object-detection models.

    Every concrete detector must implement :meth:`detect`, which receives a
    single BGR frame (numpy array) and a confidence threshold and returns a
    list of detection dictionaries.
    """

    @abc.abstractmethod
    def detect(
        self,
        frame: np.ndarray,
        conf_threshold: float = 0.5,
    ) -> list[dict[str, Any]]:
        """Run inference on *frame* and return detections.

        Each detection is a dict with keys:
        - ``bbox``: ``[x1, y1, x2, y2]`` (pixel coordinates, ints)
        - ``label``: human-readable class name (str)
        - ``confidence``: detection confidence (float, 0–1)
        - ``class_id``: integer class index
        """

    @property
    @abc.abstractmethod
    def display_name(self) -> str:
        """Human-readable name shown in the UI."""

    @property
    @abc.abstractmethod
    def description(self) -> str:
        """Short description of the model (architecture, speed, etc.)."""


# ======================================================================
# YOLO detector (ultralytics)
# ======================================================================

class YOLODetector(BaseDetector):
    """Object detector backed by the ultralytics YOLOv8 family.

    Parameters
    ----------
    model_path : str | Path
        Path to a ``.pt`` weights file **or** a model name such as
        ``"yolov8n.pt"`` that ultralytics will auto-download.
    model_display_name : str | None
        Optional human-friendly name; defaults to the stem of *model_path*.
    model_description : str | None
        Optional description; a sensible default is generated when omitted.
    """

    def __init__(
        self,
        model_path: str | Path = "yolov8n.pt",
        model_display_name: str | None = None,
        model_description: str | None = None,
    ) -> None:
        self._model_path = str(model_path)
        self._model: Any | None = None  # lazy-loaded
        self._display_name = model_display_name or Path(self._model_path).stem
        self._description = (
            model_description
            or f"YOLOv8 model ({Path(self._model_path).stem}) — fast & accurate single-stage detector."
        )

    # ------------------------------------------------------------------
    # Lazy model loading
    # ------------------------------------------------------------------

    def _load_model(self) -> Any:
        """Load the YOLO model on first use."""
        from ultralytics import YOLO  # heavy import — deferred

        logger.info("Loading YOLO model from '%s' …", self._model_path)
        model = YOLO(self._model_path)
        logger.info("YOLO model loaded successfully.")
        return model

    def _ensure_model(self) -> Any:
        if self._model is None:
            self._model = self._load_model()
        return self._model

    # ------------------------------------------------------------------
    # BaseDetector interface
    # ------------------------------------------------------------------

    @property
    def display_name(self) -> str:
        return self._display_name

    @property
    def description(self) -> str:
        return self._description

    def detect(
        self,
        frame: np.ndarray,
        conf_threshold: float = 0.5,
    ) -> list[dict[str, Any]]:
        """Run YOLOv8 inference on a BGR numpy frame."""
        model = self._ensure_model()

        results = model(frame, conf=conf_threshold, verbose=False)

        detections: list[dict[str, Any]] = []
        for result in results:
            boxes = result.boxes
            if boxes is None:
                continue
            for i in range(len(boxes)):
                xyxy = boxes.xyxy[i].cpu().numpy()
                conf = float(boxes.conf[i].cpu().numpy())
                cls_id = int(boxes.cls[i].cpu().numpy())
                label = result.names.get(cls_id, f"class_{cls_id}")

                detections.append(
                    {
                        "bbox": [int(xyxy[0]), int(xyxy[1]), int(xyxy[2]), int(xyxy[3])],
                        "label": label,
                        "confidence": round(conf, 4),
                        "class_id": cls_id,
                    }
                )

        return detections
