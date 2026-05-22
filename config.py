"""
ObjectScope — Application Configuration

Central configuration for upload paths, model defaults, COCO class
names (80-class and 91-class variants), and a deterministic HSV-based
colour palette for bounding-box visualisation.
"""

from __future__ import annotations

import colorsys
import os
from pathlib import Path
from typing import Final

# ---------------------------------------------------------------------------
# Directory layout (relative to project root)
# ---------------------------------------------------------------------------
PROJECT_ROOT: Final[Path] = Path(__file__).resolve().parent

UPLOAD_FOLDER: Final[Path] = PROJECT_ROOT / "uploads"
OUTPUT_FOLDER: Final[Path] = PROJECT_ROOT / "output"
LOG_FOLDER: Final[Path] = PROJECT_ROOT / "logs"
MODELS_FOLDER: Final[Path] = PROJECT_ROOT / "custom_models"

# ---------------------------------------------------------------------------
# File-upload constraints
# ---------------------------------------------------------------------------
MAX_CONTENT_LENGTH: Final[int] = 5000 * 1024 * 1024  # 5 GB

ALLOWED_IMAGE_EXTENSIONS: Final[frozenset[str]] = frozenset(
    {"jpg", "jpeg", "png", "bmp", "gif"}
)
ALLOWED_VIDEO_EXTENSIONS: Final[frozenset[str]] = frozenset(
    {"mp4", "avi", "mov", "mkv"}
)
ALLOWED_EXTENSIONS: Final[frozenset[str]] = (
    ALLOWED_IMAGE_EXTENSIONS | ALLOWED_VIDEO_EXTENSIONS
)

# ---------------------------------------------------------------------------
# Model defaults
# ---------------------------------------------------------------------------
DEFAULT_MODEL_NAME: Final[str] = "yolov8"
DEFAULT_CONFIDENCE_THRESHOLD: Final[float] = 0.5

# ---------------------------------------------------------------------------
# COCO 80 class names  (used by YOLO / ultralytics)
# ---------------------------------------------------------------------------
COCO_CLASS_NAMES: Final[list[str]] = [
    "person", "bicycle", "car", "motorcycle", "airplane",
    "bus", "train", "truck", "boat", "traffic light",
    "fire hydrant", "stop sign", "parking meter", "bench", "bird",
    "cat", "dog", "horse", "sheep", "cow",
    "elephant", "bear", "zebra", "giraffe", "backpack",
    "umbrella", "handbag", "tie", "suitcase", "frisbee",
    "skis", "snowboard", "sports ball", "kite", "baseball bat",
    "baseball glove", "skateboard", "surfboard", "tennis racket", "bottle",
    "wine glass", "cup", "fork", "knife", "spoon",
    "bowl", "banana", "apple", "sandwich", "orange",
    "broccoli", "carrot", "hot dog", "pizza", "donut",
    "cake", "chair", "couch", "potted plant", "bed",
    "dining table", "toilet", "tv", "laptop", "mouse",
    "remote", "keyboard", "cell phone", "microwave", "oven",
    "toaster", "sink", "refrigerator", "book", "clock",
    "vase", "scissors", "teddy bear", "hair drier", "toothbrush",
]

# ---------------------------------------------------------------------------
# COCO 91 category names  (torchvision models — index 0 is __background__)
# ---------------------------------------------------------------------------
COCO_91_CATEGORIES: Final[list[str]] = [
    "__background__",
    "person", "bicycle", "car", "motorcycle", "airplane",
    "bus", "train", "truck", "boat", "traffic light",
    "fire hydrant", "N/A", "stop sign", "parking meter", "bench",
    "bird", "cat", "dog", "horse", "sheep",
    "cow", "elephant", "bear", "zebra", "giraffe",
    "N/A", "backpack", "umbrella", "N/A", "N/A",
    "handbag", "tie", "suitcase", "frisbee", "skis",
    "snowboard", "sports ball", "kite", "baseball bat", "baseball glove",
    "skateboard", "surfboard", "tennis racket", "bottle", "N/A",
    "wine glass", "cup", "fork", "knife", "spoon",
    "bowl", "banana", "apple", "sandwich", "orange",
    "broccoli", "carrot", "hot dog", "pizza", "donut",
    "cake", "chair", "couch", "potted plant", "bed",
    "N/A", "dining table", "N/A", "N/A", "toilet",
    "N/A", "tv", "laptop", "mouse", "remote",
    "keyboard", "cell phone", "microwave", "oven", "toaster",
    "sink", "refrigerator", "N/A", "book", "clock",
    "vase", "scissors", "teddy bear", "hair drier", "toothbrush",
]


# ---------------------------------------------------------------------------
# Colour palette — 80 distinct colours generated from HSV
# ---------------------------------------------------------------------------
def _generate_color_palette(n: int = 80) -> list[tuple[int, int, int]]:
    """Return *n* visually distinct BGR colours by stepping through the hue
    wheel at fixed saturation and value."""
    palette: list[tuple[int, int, int]] = []
    for i in range(n):
        hue = i / n
        saturation = 0.75 + 0.25 * ((i % 3) / 2)  # vary slightly
        value = 0.85 + 0.15 * ((i % 5) / 4)
        r, g, b = colorsys.hsv_to_rgb(hue, saturation, value)
        # OpenCV uses BGR order
        palette.append((int(b * 255), int(g * 255), int(r * 255)))
    return palette


CLASS_COLORS: Final[list[tuple[int, int, int]]] = _generate_color_palette(80)
