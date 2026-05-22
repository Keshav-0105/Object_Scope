"""
ObjectScope — Faster R-CNN Detector (torchvision)

ResNet-50 + FPN based Faster R-CNN using torchvision pretrained weights.
Follows the :class:`BaseDetector` interface defined in
:mod:`models.yolo_detector`.
"""

from __future__ import annotations

import logging
from typing import Any

import numpy as np
import torch
from torchvision.transforms import functional as F

from config import COCO_91_CATEGORIES
from models.yolo_detector import BaseDetector

logger = logging.getLogger(__name__)


class FRCNNDetector(BaseDetector):
    """Faster R-CNN with ResNet-50-FPN backbone (COCO pretrained).

    The model is lazily loaded on the first call to :meth:`detect`.
    Inference runs on CUDA when available, otherwise on CPU.
    """

    def __init__(self) -> None:
        self._model: torch.nn.Module | None = None
        self._device: torch.device | None = None

    # ------------------------------------------------------------------
    # Lazy model loading
    # ------------------------------------------------------------------

    def _load_model(self) -> tuple[torch.nn.Module, torch.device]:
        from torchvision.models.detection import (
            fasterrcnn_resnet50_fpn,
            FasterRCNN_ResNet50_FPN_Weights,
        )

        device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
        logger.info("Loading Faster R-CNN (ResNet50-FPN) on %s …", device)

        weights = FasterRCNN_ResNet50_FPN_Weights.COCO_V1
        model = fasterrcnn_resnet50_fpn(weights=weights)
        model.to(device)
        model.eval()

        logger.info("Faster R-CNN model loaded successfully.")
        return model, device

    def _ensure_model(self) -> tuple[torch.nn.Module, torch.device]:
        if self._model is None:
            self._model, self._device = self._load_model()
        assert self._device is not None
        return self._model, self._device

    # ------------------------------------------------------------------
    # BaseDetector interface
    # ------------------------------------------------------------------

    @property
    def display_name(self) -> str:
        return "Faster R-CNN ResNet50"

    @property
    def description(self) -> str:
        return "Faster R-CNN with ResNet-50-FPN — high accuracy two-stage detector."

    def detect(
        self,
        frame: np.ndarray,
        conf_threshold: float = 0.5,
    ) -> list[dict[str, Any]]:
        """Run Faster R-CNN inference on a BGR numpy frame."""
        model, device = self._ensure_model()

        # Convert BGR (OpenCV) → RGB → float32 tensor [0, 1]
        rgb = frame[:, :, ::-1].copy()
        tensor = F.to_tensor(rgb).to(device)

        with torch.no_grad():
            predictions = model([tensor])

        pred = predictions[0]
        boxes = pred["boxes"].cpu().numpy()
        labels = pred["labels"].cpu().numpy()
        scores = pred["scores"].cpu().numpy()

        detections: list[dict[str, Any]] = []
        for box, label_idx, score in zip(boxes, labels, scores):
            if score < conf_threshold:
                continue

            label_idx_int = int(label_idx)
            if 0 <= label_idx_int < len(COCO_91_CATEGORIES):
                label = COCO_91_CATEGORIES[label_idx_int]
            else:
                label = f"class_{label_idx_int}"

            if label in ("__background__", "N/A"):
                continue

            detections.append(
                {
                    "bbox": [int(box[0]), int(box[1]), int(box[2]), int(box[3])],
                    "label": label,
                    "confidence": round(float(score), 4),
                    "class_id": label_idx_int,
                }
            )

        return detections
