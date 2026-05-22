"""
ObjectScope — Privacy Utilities

Face detection and anonymization using OpenCV Haar cascades.
Local-only processing with optional auto-cleanup of temporary files.
"""

from __future__ import annotations

import logging
import time
from pathlib import Path

import cv2
import numpy as np

logger = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# Load Haar cascades once at module level
# ---------------------------------------------------------------------------
_FACE_CASCADE_PATH = cv2.data.haarcascades + "haarcascade_frontalface_default.xml"
_face_cascade = cv2.CascadeClassifier(_FACE_CASCADE_PATH)

if _face_cascade.empty():
    logger.warning("Failed to load face cascade from %s", _FACE_CASCADE_PATH)


# ---------------------------------------------------------------------------
# Public API
# ---------------------------------------------------------------------------

def blur_faces(
    frame: np.ndarray,
    scale_factor: float = 1.3,
    min_neighbors: int = 5,
    blur_strength: int = 99,
) -> np.ndarray:
    """Detect faces in *frame* and apply Gaussian blur to each.

    Parameters
    ----------
    frame : np.ndarray
        BGR image (H × W × 3, uint8).
    scale_factor : float
        Scale factor for the Haar cascade multi-scale detection.
    min_neighbors : int
        Minimum number of neighbours to accept a detection.
    blur_strength : int
        Gaussian blur kernel size (must be odd).

    Returns
    -------
    np.ndarray
        Copy of *frame* with detected faces blurred.
    """
    result = frame.copy()
    gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)

    faces = _face_cascade.detectMultiScale(
        gray,
        scaleFactor=scale_factor,
        minNeighbors=min_neighbors,
        minSize=(30, 30),
    )

    # Ensure blur_strength is odd
    if blur_strength % 2 == 0:
        blur_strength += 1

    for (x, y, w, h) in faces:
        roi = result[y : y + h, x : x + w]
        blurred = cv2.GaussianBlur(roi, (blur_strength, blur_strength), 30)
        result[y : y + h, x : x + w] = blurred

    if len(faces) > 0:
        logger.debug("Blurred %d face(s).", len(faces))

    return result


def pixelate_region(
    frame: np.ndarray,
    bbox: tuple[int, int, int, int],
    pixel_size: int = 10,
) -> np.ndarray:
    """Pixelate a rectangular region defined by *(x1, y1, x2, y2)*.

    Parameters
    ----------
    frame : np.ndarray
        BGR image.
    bbox : tuple[int, int, int, int]
        Bounding box as ``(x1, y1, x2, y2)``.
    pixel_size : int
        Block size for the pixelation effect.

    Returns
    -------
    np.ndarray
        Copy of *frame* with the specified region pixelated.
    """
    result = frame.copy()
    x1, y1, x2, y2 = bbox
    roi = result[y1:y2, x1:x2]

    if roi.size == 0:
        return result

    h, w = roi.shape[:2]
    small = cv2.resize(
        roi,
        (max(1, w // pixel_size), max(1, h // pixel_size)),
        interpolation=cv2.INTER_LINEAR,
    )
    pixelated = cv2.resize(small, (w, h), interpolation=cv2.INTER_NEAREST)
    result[y1:y2, x1:x2] = pixelated
    return result


def auto_cleanup(
    folder: str | Path,
    max_age_seconds: float = 3600.0,
) -> int:
    """Delete files in *folder* that are older than *max_age_seconds*.

    Parameters
    ----------
    folder : str | Path
        Directory to scan.
    max_age_seconds : float
        Maximum file age in seconds before deletion.

    Returns
    -------
    int
        Number of files deleted.
    """
    folder = Path(folder)
    if not folder.is_dir():
        return 0

    now = time.time()
    deleted = 0

    for f in folder.iterdir():
        if f.is_file() and (now - f.stat().st_mtime) > max_age_seconds:
            try:
                f.unlink()
                deleted += 1
                logger.debug("Cleaned up: %s", f.name)
            except OSError as exc:
                logger.warning("Failed to delete %s: %s", f.name, exc)

    if deleted:
        logger.info(
            "Auto-cleanup: removed %d file(s) from %s", deleted, folder
        )
    return deleted
