"""
ObjectScope — Model Manager

Thread-safe, lazy-loading registry for object-detection models.
Provides a single :class:`ModelManager` instance (via module-level
``manager`` attribute) that the rest of the application should use.
"""

from __future__ import annotations

import logging
import threading
from pathlib import Path
from typing import Any

from config import MODELS_FOLDER
from models.yolo_detector import BaseDetector

logger = logging.getLogger(__name__)


class ModelManager:
    """Central registry that lazily instantiates detection models.

    Thread safety is achieved through a per-model lock so that loading
    one model does not block inference on an already-loaded model.
    """

    def __init__(self) -> None:
        # _factories maps model name → callable that returns a BaseDetector
        self._factories: dict[str, dict[str, Any]] = {}
        # _instances caches loaded detector objects
        self._instances: dict[str, BaseDetector] = {}
        # One lock per model name (created on demand) + a global guard
        self._global_lock = threading.Lock()
        self._model_locks: dict[str, threading.Lock] = {}

        # Register built-in models
        self._register_builtins()

    # ------------------------------------------------------------------
    # Built-in model registration
    # ------------------------------------------------------------------

    def _register_builtins(self) -> None:
        """Register the three built-in detection models."""

        self._factories["yolov8"] = {
            "factory": self._make_yolo,
            "display_name": "YOLOv8 Nano",
            "description": "YOLOv8n — ultrafast single-stage detector (fastest).",
            "type": "yolo",
        }
        self._factories["ssd"] = {
            "factory": self._make_ssd,
            "display_name": "SSD MobileNetV3",
            "description": "SSDLite-320 with MobileNetV3-Large — lightweight & fast on CPU.",
            "type": "torchvision",
        }
        self._factories["frcnn"] = {
            "factory": self._make_frcnn,
            "display_name": "Faster R-CNN ResNet50",
            "description": "Faster R-CNN with ResNet-50-FPN — high accuracy two-stage detector.",
            "type": "torchvision",
        }

    @staticmethod
    def _make_yolo() -> BaseDetector:
        from models.yolo_detector import YOLODetector
        return YOLODetector(model_path="yolov8n.pt")

    @staticmethod
    def _make_ssd() -> BaseDetector:
        from models.ssd_detector import SSDDetector
        return SSDDetector()

    @staticmethod
    def _make_frcnn() -> BaseDetector:
        from models.frcnn_detector import FRCNNDetector
        return FRCNNDetector()

    # ------------------------------------------------------------------
    # Lock helpers
    # ------------------------------------------------------------------

    def _get_lock(self, name: str) -> threading.Lock:
        """Return (or create) the lock for model *name*."""
        with self._global_lock:
            if name not in self._model_locks:
                self._model_locks[name] = threading.Lock()
            return self._model_locks[name]

    # ------------------------------------------------------------------
    # Public API
    # ------------------------------------------------------------------

    def get_model(self, name: str) -> BaseDetector:
        """Return the detector for *name*, loading it lazily if needed.

        Raises ``KeyError`` if the model name is unknown.
        """
        if name not in self._factories:
            raise KeyError(
                f"Unknown model '{name}'. "
                f"Available: {', '.join(self._factories)}"
            )

        # Fast path — already loaded
        if name in self._instances:
            return self._instances[name]

        # Slow path — load under per-model lock
        lock = self._get_lock(name)
        with lock:
            # Double-check after acquiring lock
            if name in self._instances:
                return self._instances[name]

            logger.info("Instantiating model '%s' …", name)
            factory_fn = self._factories[name]["factory"]
            instance = factory_fn()
            self._instances[name] = instance
            logger.info("Model '%s' ready.", name)
            return instance

    def available_models(self) -> list[dict[str, str]]:
        """Return a list of dicts describing each registered model."""
        models: list[dict[str, str]] = []
        for name, info in self._factories.items():
            models.append(
                {
                    "name": name,
                    "display_name": info["display_name"],
                    "description": info["description"],
                    "type": info["type"],
                    "loaded": name in self._instances,
                }
            )
        return models

    def register_custom_model(
        self,
        name: str,
        path: str | Path,
        display_name: str | None = None,
        description: str | None = None,
    ) -> None:
        """Register a custom YOLO ``.pt`` model.

        Parameters
        ----------
        name : str
            Unique key for the model.
        path : str | Path
            Absolute or relative path to the ``.pt`` weights file.
        display_name : str | None
            Optional human-friendly label.
        description : str | None
            Optional description string.
        """
        path = Path(path)
        if not path.is_absolute():
            path = MODELS_FOLDER / path

        if not path.exists():
            raise FileNotFoundError(f"Model weights not found: {path}")

        resolved_path = str(path)
        safe_display = display_name or path.stem
        safe_desc = description or f"Custom YOLO model ({path.stem})"

        def _factory(p: str = resolved_path) -> BaseDetector:
            from models.yolo_detector import YOLODetector
            return YOLODetector(
                model_path=p,
                model_display_name=safe_display,
                model_description=safe_desc,
            )

        with self._global_lock:
            self._factories[name] = {
                "factory": _factory,
                "display_name": safe_display,
                "description": safe_desc,
                "type": "custom_yolo",
            }
            # Evict any previously loaded instance
            self._instances.pop(name, None)

        logger.info(
            "Registered custom model '%s' → %s", name, resolved_path
        )


# Module-level singleton — import ``manager`` wherever needed.
manager = ModelManager()
