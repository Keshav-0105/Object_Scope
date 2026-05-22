"""
ObjectScope — Batch Processor

Processes entire folders of images and videos, writing annotated
outputs and structured detection logs (CSV + JSON) to the output
directory.
"""

from __future__ import annotations

import csv
import json
import logging
import time
from pathlib import Path
from typing import Any, Callable

import cv2

from config import (
    ALLOWED_IMAGE_EXTENSIONS,
    ALLOWED_VIDEO_EXTENSIONS,
    DEFAULT_CONFIDENCE_THRESHOLD,
    DEFAULT_MODEL_NAME,
)
from detection.detector import DetectionPipeline
from utils.export import detections_to_flat_records

logger = logging.getLogger(__name__)

# Type alias for the optional progress callback
ProgressCallback = Callable[[dict[str, Any]], None] | None


class BatchProcessor:
    """Process every image and video in *input_path* and write results
    to *output_path*.

    Usage::

        bp = BatchProcessor()
        bp.process_folder(
            "uploads/batch",
            "output/batch",
            "yolov8",
            0.5,
            progress_cb=lambda info: print(info),
        )
    """

    def __init__(self) -> None:
        self._pipeline = DetectionPipeline()

    # ------------------------------------------------------------------
    # Public API
    # ------------------------------------------------------------------

    def process_folder(
        self,
        input_path: str | Path,
        output_path: str | Path,
        model_name: str = DEFAULT_MODEL_NAME,
        conf_threshold: float = DEFAULT_CONFIDENCE_THRESHOLD,
        progress_cb: ProgressCallback = None,
    ) -> dict[str, Any]:
        """Process all media files in *input_path*.

        Parameters
        ----------
        input_path : str | Path
            Directory containing images and/or videos.
        output_path : str | Path
            Directory where annotated files and logs are written.
        model_name : str
            Model key (see :class:`ModelManager`).
        conf_threshold : float
            Confidence threshold for the detector.
        progress_cb : callable | None
            Called with ``{"file": str, "index": int, "total": int,
            "status": str}`` after each file.

        Returns
        -------
        dict
            Summary with ``total_files``, ``processed``, ``errors``,
            ``output_path``, and ``log_files``.
        """
        input_path = Path(input_path)
        output_path = Path(output_path)
        output_path.mkdir(parents=True, exist_ok=True)

        all_extensions = ALLOWED_IMAGE_EXTENSIONS | ALLOWED_VIDEO_EXTENSIONS
        files = sorted(
            f
            for f in input_path.iterdir()
            if f.is_file() and f.suffix.lstrip(".").lower() in all_extensions
        )

        total = len(files)
        all_records: list[dict[str, Any]] = []
        processed = 0
        errors: list[str] = []

        for idx, filepath in enumerate(files, start=1):
            ext = filepath.suffix.lstrip(".").lower()
            try:
                if ext in ALLOWED_IMAGE_EXTENSIONS:
                    records = self._process_image_file(
                        filepath, output_path, model_name, conf_threshold,
                    )
                else:
                    records = self._process_video_file(
                        filepath, output_path, model_name, conf_threshold,
                        progress_cb=progress_cb,
                        file_index=idx,
                        total_files=total,
                    )
                all_records.extend(records)
                processed += 1
                status = "done"
            except Exception as exc:
                logger.exception("Error processing %s", filepath.name)
                errors.append(f"{filepath.name}: {exc}")
                status = "error"

            if progress_cb:
                progress_cb(
                    {
                        "file": filepath.name,
                        "index": idx,
                        "total": total,
                        "status": status,
                    }
                )

        # Write logs
        csv_path = output_path / "detection_log.csv"
        json_path = output_path / "detection_log.json"
        self._write_csv(all_records, csv_path)
        self._write_json(all_records, json_path)

        return {
            "total_files": total,
            "processed": processed,
            "errors": errors,
            "output_path": str(output_path),
            "log_files": {
                "csv": str(csv_path),
                "json": str(json_path),
            },
        }

    # ------------------------------------------------------------------
    # Internals
    # ------------------------------------------------------------------

    def _process_image_file(
        self,
        filepath: Path,
        output_path: Path,
        model_name: str,
        conf_threshold: float,
    ) -> list[dict[str, Any]]:
        """Process a single image file and save annotated output."""
        annotated, detections = self._pipeline.process_image(
            filepath, model_name, conf_threshold,
        )
        out_file = output_path / filepath.name
        cv2.imwrite(str(out_file), annotated)

        return detections_to_flat_records(
            detections, frame_number=0, timestamp=0.0,
        )

    def _process_video_file(
        self,
        filepath: Path,
        output_path: Path,
        model_name: str,
        conf_threshold: float,
        progress_cb: ProgressCallback = None,
        file_index: int = 0,
        total_files: int = 0,
    ) -> list[dict[str, Any]]:
        """Process a video file frame-by-frame and save annotated output."""
        cap = cv2.VideoCapture(str(filepath))
        if not cap.isOpened():
            raise RuntimeError(f"Cannot open video: {filepath}")

        fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
        width = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
        height = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
        total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))

        out_file = output_path / filepath.name
        fourcc = cv2.VideoWriter_fourcc(*"mp4v")
        writer = cv2.VideoWriter(str(out_file), fourcc, fps, (width, height))

        all_records: list[dict[str, Any]] = []
        frame_num = 0

        try:
            while True:
                ret, frame = cap.read()
                if not ret:
                    break

                timestamp = frame_num / fps
                annotated, detections = self._pipeline.process_video_frame(
                    frame, model_name, conf_threshold,
                )
                writer.write(annotated)

                records = detections_to_flat_records(
                    detections, frame_number=frame_num, timestamp=timestamp,
                )
                all_records.extend(records)
                frame_num += 1

                # Emit per-frame progress every 30 frames
                if progress_cb and frame_num % 30 == 0:
                    progress_cb(
                        {
                            "file": filepath.name,
                            "index": file_index,
                            "total": total_files,
                            "status": "processing",
                            "frame": frame_num,
                            "total_frames": total_frames,
                        }
                    )
        finally:
            cap.release()
            writer.release()

        return all_records

    # ------------------------------------------------------------------
    # Log writers
    # ------------------------------------------------------------------

    @staticmethod
    def _write_csv(records: list[dict[str, Any]], path: Path) -> None:
        fieldnames = [
            "frame_number", "timestamp", "class", "confidence",
            "x1", "y1", "x2", "y2", "zone",
        ]
        with path.open("w", newline="", encoding="utf-8") as fh:
            writer = csv.DictWriter(fh, fieldnames=fieldnames, extrasaction="ignore")
            writer.writeheader()
            writer.writerows(records)
        logger.info("CSV log written → %s (%d rows)", path, len(records))

    @staticmethod
    def _write_json(records: list[dict[str, Any]], path: Path) -> None:
        with path.open("w", encoding="utf-8") as fh:
            json.dump(records, fh, indent=2, default=str)
        logger.info("JSON log written → %s (%d entries)", path, len(records))
