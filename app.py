"""
ObjectScope — Flask + SocketIO Application

Entry-point for the ObjectScope real-time object-detection server.

Run with::

    python app.py

The server will start on http://localhost:5000 by default.
"""

from __future__ import annotations

import base64
import logging
import os
import threading
import time
import uuid
from io import BytesIO
from pathlib import Path
from typing import Any

import cv2
import eventlet

eventlet.monkey_patch()  # must be called before other imports that use sockets

import numpy as np
from flask import (
    Flask,
    jsonify,
    render_template,
    request,
    send_from_directory,
)
from flask_cors import CORS
from flask_socketio import SocketIO, emit
from PIL import Image

from config import (
    ALLOWED_EXTENSIONS,
    ALLOWED_IMAGE_EXTENSIONS,
    ALLOWED_VIDEO_EXTENSIONS,
    DEFAULT_CONFIDENCE_THRESHOLD,
    DEFAULT_MODEL_NAME,
    LOG_FOLDER,
    MAX_CONTENT_LENGTH,
    MODELS_FOLDER,
    OUTPUT_FOLDER,
    PROJECT_ROOT,
    UPLOAD_FOLDER,
)
from detection.batch_processor import BatchProcessor
from detection.detector import DetectionPipeline
from detection.zone_manager import ZoneManager
from models.model_manager import manager as model_manager
from utils.export import (
    detections_to_flat_records,
    export_to_csv,
    export_to_json,
)

# ---------------------------------------------------------------------------
# Logging
# ---------------------------------------------------------------------------
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s  %(levelname)-8s  %(name)s — %(message)s",
)
logger = logging.getLogger("objectscope")

# ---------------------------------------------------------------------------
# Flask application
# ---------------------------------------------------------------------------
app = Flask(
    __name__,
    template_folder=str(PROJECT_ROOT / "templates"),
    static_folder=str(PROJECT_ROOT / "static"),
)
app.config["MAX_CONTENT_LENGTH"] = MAX_CONTENT_LENGTH
app.config["SECRET_KEY"] = os.environ.get("SECRET_KEY", "objectscope-dev-key")

CORS(app, resources={r"/api/*": {"origins": "*"}})
socketio = SocketIO(app, cors_allowed_origins="*", async_mode="eventlet")

# ---------------------------------------------------------------------------
# Shared state
# ---------------------------------------------------------------------------
pipeline = DetectionPipeline()
zone_manager = ZoneManager()
batch_processor = BatchProcessor()

# Active model & settings (per-session in a real app; global here for simplicity)
active_model: str = DEFAULT_MODEL_NAME
active_conf: float = DEFAULT_CONFIDENCE_THRESHOLD

# Detection log accumulator (reset-able)
detection_log: list[dict[str, Any]] = []
detection_log_lock = threading.Lock()

# Webcam streaming flag (keyed by SocketIO session id)
webcam_sessions: dict[str, bool] = {}


# ---------------------------------------------------------------------------
# Startup — ensure directories exist
# ---------------------------------------------------------------------------
def _ensure_dirs() -> None:
    for d in (UPLOAD_FOLDER, OUTPUT_FOLDER, LOG_FOLDER, MODELS_FOLDER):
        d.mkdir(parents=True, exist_ok=True)


_ensure_dirs()

try:
    zone_manager.load_zones(LOG_FOLDER / "zones.json")
except Exception as exc:
    logger.error("Failed to load zones at startup: %s", exc)


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _allowed_file(filename: str) -> bool:
    return (
        "." in filename
        and filename.rsplit(".", 1)[1].lower() in ALLOWED_EXTENSIONS
    )


def _is_image(filename: str) -> bool:
    return (
        "." in filename
        and filename.rsplit(".", 1)[1].lower() in ALLOWED_IMAGE_EXTENSIONS
    )


def _is_video(filename: str) -> bool:
    return (
        "." in filename
        and filename.rsplit(".", 1)[1].lower() in ALLOWED_VIDEO_EXTENSIONS
    )


def _frame_to_base64(frame: np.ndarray) -> str:
    """Encode a BGR numpy frame as a base64 JPEG string."""
    _, buf = cv2.imencode(".jpg", frame, [cv2.IMWRITE_JPEG_QUALITY, 85])
    return base64.b64encode(buf.tobytes()).decode("utf-8")


def _base64_to_frame(b64: str) -> np.ndarray:
    """Decode a base64-encoded image into a BGR numpy frame."""
    # Strip optional data-URI prefix
    if "," in b64:
        b64 = b64.split(",", 1)[1]
    raw = base64.b64decode(b64)
    arr = np.frombuffer(raw, dtype=np.uint8)
    frame = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    if frame is None:
        raise ValueError("Failed to decode base64 image data.")
    return frame


# ===================================================================
# REST API
# ===================================================================

# --- Frontend -------------------------------------------------------

@app.route("/")
def index():
    """Serve the main frontend page."""
    return render_template("index.html")


# --- Image detection ------------------------------------------------

@app.route("/api/detect/image", methods=["POST"])
def detect_image():
    """Accept an image upload, run detection, return annotated base64
    image and detection list."""
    global active_model, active_conf

    # Accept 'image' or 'file' field name for flexibility
    file = request.files.get("image") or request.files.get("file")
    if file is None:
        return jsonify({"error": "No file part in request."}), 400
    if file.filename == "" or file.filename is None:
        return jsonify({"error": "No file selected."}), 400

    if not _allowed_file(file.filename) or not _is_image(file.filename):
        return jsonify({"error": "Unsupported image format."}), 400

    model_name = request.form.get("model", active_model)
    conf = float(request.form.get("confidence", active_conf))
    show_labels = request.form.get("show_labels", "true").lower() == "true"
    show_conf = request.form.get("show_conf", "true").lower() == "true"
    show_boxes = request.form.get("show_boxes", "true").lower() == "true"
    blur_faces = request.form.get("blur_faces", "false").lower() == "true"
    use_tracking = request.form.get("tracking", "false").lower() == "true"

    try:
        # Save uploaded file
        filename = f"{uuid.uuid4().hex}_{file.filename}"
        save_path = UPLOAD_FOLDER / filename
        file.save(str(save_path))

        annotated, detections = pipeline.process_image(
            save_path, model_name, conf,
            show_labels=show_labels,
            show_conf=show_conf,
            show_boxes=show_boxes,
            blur_faces=blur_faces,
            use_tracking=use_tracking,
        )

        # Accumulate log
        records = detections_to_flat_records(detections)
        with detection_log_lock:
            detection_log.extend(records)

        b64 = _frame_to_base64(annotated)
        return jsonify(
            {
                "image": b64,
                "detections": detections,
                "count": len(detections),
            }
        )

    except Exception as exc:
        logger.exception("Image detection failed")
        return jsonify({"error": str(exc)}), 500


# --- Video detection ------------------------------------------------

@app.route("/api/detect/video", methods=["POST"])
def detect_video():
    """Accept a video upload, process it, and return per-frame results."""
    global active_model, active_conf

    # Accept 'video' or 'file' field name for flexibility
    file = request.files.get("video") or request.files.get("file")
    if file is None:
        return jsonify({"error": "No file part in request."}), 400

    
    if file.filename == "" or file.filename is None:
        return jsonify({"error": "No file selected."}), 400

    if not _allowed_file(file.filename) or not _is_video(file.filename):
        return jsonify({"error": "Unsupported video format."}), 400

    model_name = request.form.get("model", active_model)
    conf = float(request.form.get("confidence", active_conf))
    blur_faces = request.form.get("blur_faces", "false").lower() == "true"
    use_tracking = request.form.get("tracking", "false").lower() == "true"

    try:
        filename = f"{uuid.uuid4().hex}_{file.filename}"
        save_path = UPLOAD_FOLDER / filename
        file.save(str(save_path))

        cap = cv2.VideoCapture(str(save_path))
        if not cap.isOpened():
            return jsonify({"error": "Cannot open video file."}), 400

        # Reset tracking for new video
        pipeline._tracker.reset()

        fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
        total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))

        # Dynamic frame sampling to prevent browser HTTP timeouts
        # Aim to sample ~1 frame per second, and limit maximum processed frames to ~300.
        frame_step = int(request.form.get("frame_step", "0"))
        if frame_step <= 0:
            if total_frames > 300:
                frame_step = max(1, total_frames // 300)
            else:
                frame_step = 1

        logger.info(f"Processing video: total_frames={total_frames}, fps={fps}, chosen frame_step={frame_step} (will analyze {total_frames // frame_step} frames)")

        all_detections: list[dict[str, Any]] = []
        frame_num = 0

        while True:
            ret, frame = cap.read()
            if not ret:
                break

            if frame_num % frame_step == 0:
                timestamp = frame_num / fps
                _, detections = pipeline.process_video_frame(
                    frame, model_name, conf,
                    blur_faces=blur_faces,
                    use_tracking=use_tracking,
                    video_timestamp=timestamp,
                )
                records = detections_to_flat_records(
                    detections, frame_number=frame_num, timestamp=timestamp,
                )
                all_detections.extend(records)
            frame_num += 1

        cap.release()

        with detection_log_lock:
            detection_log.extend(all_detections)

        return jsonify(
            {
                "total_frames": frame_num,
                "total_detections": len(all_detections),
                "detections": all_detections,
            }
        )

    except Exception as exc:
        logger.exception("Video detection failed")
        return jsonify({"error": str(exc)}), 500


# --- Models ---------------------------------------------------------

@app.route("/api/models", methods=["GET"])
def list_models():
    """Return available detection models."""
    models = model_manager.available_models()
    return jsonify({"models": models, "active": active_model})


@app.route("/api/models/switch", methods=["POST"])
def switch_model():
    """Switch the active detection model."""
    global active_model
    data = request.get_json(silent=True) or {}
    name = data.get("model")
    if not name:
        return jsonify({"error": "Missing 'model' field."}), 400

    try:
        model_manager.get_model(name)  # ensure it can load
        active_model = name
        return jsonify({"active": active_model})
    except KeyError as exc:
        return jsonify({"error": str(exc)}), 404
    except Exception as exc:
        logger.exception("Model switch failed")
        return jsonify({"error": str(exc)}), 500


@app.route("/api/models/upload", methods=["POST"])
def upload_model():
    """Upload a custom YOLO .pt model file."""
    # Accept 'model' or 'file' field name for flexibility
    file = request.files.get("model") or request.files.get("file")
    if file is None:
        return jsonify({"error": "No file part."}), 400
    if file.filename == "" or file.filename is None:
        return jsonify({"error": "No file selected."}), 400

    if not file.filename.endswith(".pt"):
        return jsonify({"error": "Only .pt model files are accepted."}), 400

    name = request.form.get("name", Path(file.filename).stem)
    display_name = request.form.get("display_name", name)
    description = request.form.get("description", f"Custom model: {name}")

    try:
        save_path = MODELS_FOLDER / file.filename
        file.save(str(save_path))

        model_manager.register_custom_model(
            name=name,
            path=save_path,
            display_name=display_name,
            description=description,
        )

        return jsonify(
            {
                "message": f"Model '{name}' registered successfully.",
                "models": model_manager.available_models(),
            }
        )
    except Exception as exc:
        logger.exception("Model upload failed")
        return jsonify({"error": str(exc)}), 500


# --- Statistics -----------------------------------------------------

def _get_rich_stats() -> dict[str, Any]:
    import datetime
    from collections import Counter
    
    stats = pipeline.get_stats()
    mode = stats.get("mode", "realtime")
    recent_ts = stats.get("recent_timestamps", [])
    
    timeline: list[dict[str, Any]] = []
    if recent_ts:
        buckets: dict[Any, int] = Counter()
        for ts in recent_ts:
            if mode == "video":
                # Bucket relative seconds into 5-second bins
                bucket = int(ts // 5) * 5
                buckets[bucket] += 1
            else:
                try:
                    dt = datetime.datetime.fromtimestamp(ts)
                    key = dt.strftime("%Y-%m-%dT%H:%M:") + f"{(dt.second // 5) * 5:02d}"
                    buckets[key] += 1
                except (ValueError, OSError, OverflowError):
                    bucket = int(ts // 5) * 5
                    buckets[bucket] += 1
                    
        for k in sorted(buckets.keys()):
            label = f"{k}s" if mode == "video" else k
            timeline.append({"timestamp": label, "count": buckets[k]})
            
    return {
        "total_frames": stats.get("total_frames", 0),
        "total_detections": stats.get("total_detections", 0),
        "class_counts": stats.get("class_counts", {}),
        "positions": stats.get("positions", []),
        "frame_width": stats.get("frame_width", 0),
        "frame_height": stats.get("frame_height", 0),
        "mode": mode,
        "timeline": timeline,
    }


@app.route("/api/stats", methods=["GET"])
def get_stats():
    """Return current detection statistics."""
    return jsonify(_get_rich_stats())


@app.route("/api/stats/reset", methods=["POST"])
def reset_stats():
    """Reset detection statistics."""
    global detection_log
    pipeline.reset_stats()
    with detection_log_lock:
        detection_log.clear()
    return jsonify({"message": "Statistics reset."})


# --- Zones ----------------------------------------------------------

@app.route("/api/zones", methods=["GET"])
def get_zones():
    """Return all defined zones."""
    return jsonify(zone_manager.get_zones())


@app.route("/api/zones", methods=["POST"])
def save_zones():
    """Save (replace) the set of detection zones."""
    data = request.get_json(silent=True) or {}
    zones = data.get("zones", [])

    # Clear existing zones first
    for name in list(zone_manager.get_zones().keys()):
        zone_manager.remove_zone(name)

    errors: list[str] = []
    for z in zones:
        try:
            zone_manager.add_zone(
                name=z["name"],
                points=z["points"],
                color=z.get("color", "#ff0000"),
            )
        except Exception as exc:
            errors.append(f"{z.get('name', '?')}: {exc}")

    if errors:
        return jsonify({"message": "Some zones failed.", "errors": errors}), 207

    try:
        zone_manager.save_zones(LOG_FOLDER / "zones.json")
    except Exception as exc:
        logger.error("Failed to save zones: %s", exc)
        return jsonify({"error": f"Failed to persist zones: {exc}"}), 500

    return jsonify(
        {
            "message": f"{len(zones)} zone(s) saved.",
            "zones": zone_manager.get_zones(),
        }
    )


# --- Export ---------------------------------------------------------

@app.route("/api/export/<fmt>", methods=["GET"])
def export_logs(fmt: str):
    """Export accumulated detection log as CSV or JSON."""
    with detection_log_lock:
        data = list(detection_log)

    if fmt == "csv":
        path = LOG_FOLDER / "detection_export.csv"
        export_to_csv(data, path)
        return send_from_directory(
            str(LOG_FOLDER), "detection_export.csv", as_attachment=True,
        )
    elif fmt == "json":
        path = LOG_FOLDER / "detection_export.json"
        export_to_json(data, path)
        return send_from_directory(
            str(LOG_FOLDER), "detection_export.json", as_attachment=True,
        )
    else:
        return jsonify({"error": f"Unknown format '{fmt}'. Use 'csv' or 'json'."}), 400


# --- Analytics ------------------------------------------------------

@app.route("/api/analytics", methods=["GET"])
def get_analytics():
    """Return rich analytics data for the dashboard charts."""
    return jsonify(_get_rich_stats())


# --- Batch upload (multipart) ----------------------------------------

@app.route("/api/batch/upload", methods=["POST"])
def batch_upload():
    """Accept multiple images via multipart form and process them."""
    files = request.files.getlist("images")
    if not files:
        return jsonify({"error": "No files uploaded."}), 400

    model_name = request.form.get("model", active_model)
    conf = float(request.form.get("confidence", active_conf))

    results: list[dict[str, Any]] = []
    for file in files:
        if not file.filename or not _allowed_file(file.filename):
            continue
        try:
            filename = f"{uuid.uuid4().hex}_{file.filename}"
            save_path = UPLOAD_FOLDER / filename
            file.save(str(save_path))

            annotated, detections = pipeline.process_image(
                save_path, model_name, conf,
            )

            records = detections_to_flat_records(detections)
            with detection_log_lock:
                detection_log.extend(records)

            b64 = _frame_to_base64(annotated)
            results.append(
                {
                    "filename": file.filename,
                    "image": b64,
                    "detections": detections,
                    "count": len(detections),
                }
            )
        except Exception as exc:
            logger.warning("Batch item %s failed: %s", file.filename, exc)
            results.append({"filename": file.filename, "error": str(exc)})

    return jsonify(
        {
            "processed": len([r for r in results if "error" not in r]),
            "errors": len([r for r in results if "error" in r]),
            "results": results,
        }
    )


# --- Batch processing -----------------------------------------------

@app.route("/api/batch", methods=["POST"])
def start_batch():
    """Start batch processing of a folder (runs in background thread)."""
    data = request.get_json(silent=True) or {}
    input_path = data.get("input_path", str(UPLOAD_FOLDER / "batch"))
    output_path = data.get("output_path", str(OUTPUT_FOLDER / "batch"))
    model_name = data.get("model", active_model)
    conf = float(data.get("confidence", active_conf))

    input_dir = Path(input_path)
    if not input_dir.is_dir():
        return jsonify({"error": f"Input path does not exist: {input_path}"}), 400

    def _run_batch() -> None:
        def _progress(info: dict[str, Any]) -> None:
            socketio.emit("batch_progress", info)

        try:
            result = batch_processor.process_folder(
                input_dir, Path(output_path), model_name, conf,
                progress_cb=_progress,
            )
            socketio.emit("batch_progress", {"status": "complete", **result})
        except Exception as exc:
            logger.exception("Batch processing error")
            socketio.emit(
                "batch_progress", {"status": "error", "error": str(exc)}
            )

    eventlet.spawn(_run_batch)

    return jsonify({"message": "Batch processing started.", "output_path": output_path})


# ===================================================================
# WebSocket events
# ===================================================================

@socketio.on("connect")
def on_connect():
    logger.info("Client connected: %s", request.sid)
    emit("connected", {"sid": request.sid})


@socketio.on("disconnect")
def on_disconnect():
    sid = request.sid
    webcam_sessions.pop(sid, None)
    logger.info("Client disconnected: %s", sid)


@socketio.on("start_webcam")
def on_start_webcam(data: dict[str, Any] | None = None):
    """Signal the server that this client wants to stream webcam frames.

    In browser-push mode the client sends frames via ``process_frame``;
    here we simply mark the session as active so that frames are accepted.
    If the optional key ``"server_capture"`` is ``true``, the server will
    open a local camera and push frames to this client.
    """
    sid = request.sid
    webcam_sessions[sid] = True
    logger.info("Webcam streaming started for %s", sid)
    emit("webcam_status", {"status": "started"})

    # Reset tracking on stream start
    pipeline._tracker.reset()

    # Optional: server-side capture loop
    if data and data.get("server_capture"):
        model_name = data.get("model", active_model)
        conf = float(data.get("confidence", active_conf))
        blur_faces = data.get("blur_faces", False)
        use_tracking = data.get("tracking", False)

        def _capture_loop() -> None:
            cap = cv2.VideoCapture(0)
            if not cap.isOpened():
                socketio.emit(
                    "webcam_status",
                    {"status": "error", "error": "Cannot open camera."},
                    to=sid,
                )
                return

            try:
                while webcam_sessions.get(sid, False):
                    ret, frame = cap.read()
                    if not ret:
                        break

                    annotated, detections = pipeline.process_video_frame(
                        frame, model_name, conf,
                        blur_faces=blur_faces,
                        use_tracking=use_tracking,
                    )

                    # Zone checks
                    h, w = frame.shape[:2]
                    alerts = zone_manager.check_zones(detections, w, h)

                    b64 = _frame_to_base64(annotated)
                    socketio.emit(
                        "detection_result",
                        {
                            "image": b64,
                            "detections": detections,
                            "alerts": alerts,
                            "frame_width": w,
                            "frame_height": h,
                        },
                        to=sid,
                    )
                    eventlet.sleep(0.03)  # ~30 fps cap
            finally:
                cap.release()
                logger.info("Server capture loop ended for %s", sid)

        eventlet.spawn(_capture_loop)


@socketio.on("stop_webcam")
def on_stop_webcam():
    sid = request.sid
    webcam_sessions.pop(sid, None)
    logger.info("Webcam streaming stopped for %s", sid)
    emit("webcam_status", {"status": "stopped"})


@socketio.on("process_frame")
def on_process_frame(data: dict[str, Any]):
    """Receive a base64-encoded frame from the browser webcam, run
    detection, and emit the annotated result back."""
    sid = request.sid
    if not webcam_sessions.get(sid, False):
        emit("webcam_status", {"status": "not_started"})
        return

    try:
        b64_in = data.get("image", "")
        model_name = data.get("model", active_model)
        conf = float(data.get("confidence", active_conf))
        show_labels = data.get("show_labels", True)
        show_conf = data.get("show_conf", True)
        show_boxes = data.get("show_boxes", True)
        blur_faces = data.get("blur_faces", False)
        use_tracking = data.get("tracking", False)

        frame = _base64_to_frame(b64_in)

        annotated, detections = pipeline.process_video_frame(
            frame, model_name, conf,
            show_labels=show_labels,
            show_conf=show_conf,
            show_boxes=show_boxes,
            blur_faces=blur_faces,
            use_tracking=use_tracking,
        )

        # Zone checks
        h, w = frame.shape[:2]
        alerts = zone_manager.check_zones(detections, w, h)

        # Accumulate log
        records = detections_to_flat_records(detections)
        with detection_log_lock:
            detection_log.extend(records)

        b64_out = _frame_to_base64(annotated)
        emit(
            "detection_result",
            {
                "image": b64_out,
                "detections": detections,
                "alerts": alerts,
                "count": len(detections),
                "frame_width": w,
                "frame_height": h,
            },
        )

    except Exception as exc:
        logger.exception("Frame processing error")
        emit("detection_result", {"error": str(exc)})


# ===================================================================
# Entry point
# ===================================================================

if __name__ == "__main__":
    port = int(os.environ.get("PORT", 5000))
    debug = os.environ.get("FLASK_DEBUG", "0") == "1"

    logger.info("Starting ObjectScope on http://0.0.0.0:%d", port)
    socketio.run(
        app,
        host="0.0.0.0",
        port=port,
        debug=debug,
        use_reloader=False,
    )
