<p align="center">
  <h1 align="center">🔬 ObjectScope</h1>
  <p align="center">
    <strong>Real-Time Object Detection & Analytics Dashboard</strong>
  </p>
  <p align="center">
    Detect, visualize, and analyze objects in images, videos, and live webcam streams
    <br />using YOLO, SSD-MobileNet, and Faster R-CNN models.
  </p>
</p>

---

## ✨ Features

| Feature | Description |
|---------|-------------|
| **Real-Time Detection** | Upload images/videos or stream from webcam with live bounding boxes, labels, and confidence scores |
| **Multiple Models** | Switch between YOLOv8, SSD-MobileNet, and Faster R-CNN on the fly |
| **Custom Models** | Upload your own `.pt` YOLO model files for domain-specific detection |
| **Batch Processing** | Process multiple images at once with progress tracking |
| **Detection Zones** | Draw polygonal zones on the canvas and get alerts when objects enter them |
| **Analytics Dashboard** | Interactive Plotly charts — object counts, class distribution, detection timeline, position heatmap |
| **Privacy Mode** | Face blurring with OpenCV Haar cascades for anonymization |
| **Object Tracking** | Persistent object IDs across frames (Deep SORT or centroid fallback) |
| **Data Export** | Download detection logs as CSV or JSON |
| **WebSocket Streaming** | Real-time detection results via Socket.IO for low-latency webcam processing |

## 🏗️ Architecture

```
ObjectScope/
├── app.py                    # Flask + SocketIO entry point
├── config.py                 # Configuration constants
├── requirements.txt          # Python dependencies
│
├── detection/
│   ├── detector.py           # DetectionPipeline — core detection logic
│   ├── batch_processor.py    # Batch folder processing
│   ├── zone_manager.py       # Polygonal zone management
│   └── tracker.py            # Object tracking (Deep SORT / centroid)
│
├── models/
│   ├── model_manager.py      # Thread-safe model registry
│   ├── yolo_detector.py      # YOLOv8 (ultralytics) + BaseDetector ABC
│   ├── ssd_detector.py       # SSD-MobileNetV3 (torchvision)
│   └── frcnn_detector.py     # Faster R-CNN ResNet50 (torchvision)
│
├── utils/
│   ├── export.py             # CSV/JSON export utilities
│   ├── visualization.py      # Bounding box drawing with OpenCV
│   └── privacy.py            # Face blur and auto-cleanup
│
├── templates/
│   └── index.html            # Main SPA template
│
├── static/
│   ├── css/
│   │   └── style.css         # Premium dark-mode dashboard styles
│   └── js/
│       ├── app.js            # Main application controller
│       ├── charts.js         # Plotly/Canvas analytics charts
│       ├── controls.js       # UI controls, model switching, exports
│       ├── stream.js         # WebSocket webcam streaming
│       └── zones.js          # Detection zone drawing & alerts
│
├── Dockerfile                # Docker container setup
├── docker-compose.yml        # Docker Compose orchestration
└── .gitignore
```

## 🚀 Quick Start

### Prerequisites

- **Python 3.10+**
- **pip** package manager
- A webcam (optional — for live streaming)

### Installation

```bash
# 1. Clone the repository
git clone https://github.com/your-username/ObjectScope.git
cd ObjectScope

# 2. Create a virtual environment (recommended)
python -m venv venv
# Windows:
venv\Scripts\activate
# macOS/Linux:
source venv/bin/activate

# 3. Install dependencies
pip install -r requirements.txt

# 4. Run the application
python app.py
```

The dashboard will be available at **http://localhost:5000**.

> **Note:** On first run, YOLO and torchvision models will be downloaded automatically. This may take a few minutes depending on your internet connection.

### Docker Deployment

```bash
# Build and run with Docker Compose
docker compose up --build

# Or build manually
docker build -t objectscope .
docker run -p 5000:5000 objectscope
```

## 📖 Usage Guide

### Image Detection
1. Open the dashboard at `http://localhost:5000`
2. Select a model from the sidebar (YOLOv8 recommended for speed)
3. Drag & drop an image onto the upload zone, or click "Browse Files"
4. Detected objects appear with bounding boxes, labels, and confidence scores
5. View analytics in the charts panel below

### Video Processing
1. Switch to the "Upload Video" tab
2. Drop a video file (MP4, AVI, MOV)
3. Click "Process Video" to analyze frame-by-frame
4. Results are logged and visible in analytics

### Live Webcam
1. Switch to the "Webcam" tab
2. Click "Start Camera" to begin streaming
3. Frames are sent via WebSocket for real-time detection
4. FPS counter shows processing speed in the header

### Detection Zones
1. Click "Draw Zone" in the sidebar
2. Click on the canvas to add polygon vertices
3. Double-click to complete the zone
4. Alerts fire when objects enter defined zones

### Custom Models
1. Train a YOLO model on your custom dataset
2. Click "Upload .pt File" in the sidebar
3. The model appears in the model selector dropdown

### Data Export
- Click "CSV" or "JSON" in the Export section to download detection logs

## 🔌 API Reference

| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/` | Serve the dashboard |
| `POST` | `/api/detect/image` | Detect objects in an uploaded image |
| `POST` | `/api/detect/video` | Process a video file frame-by-frame |
| `GET` | `/api/models` | List available detection models |
| `POST` | `/api/models/switch` | Switch the active model |
| `POST` | `/api/models/upload` | Upload a custom `.pt` model |
| `GET` | `/api/stats` | Get detection statistics |
| `POST` | `/api/stats/reset` | Reset all statistics |
| `GET` | `/api/zones` | Get defined detection zones |
| `POST` | `/api/zones` | Save detection zones |
| `GET` | `/api/export/csv` | Export detections as CSV |
| `GET` | `/api/export/json` | Export detections as JSON |
| `GET` | `/api/analytics` | Get analytics data for charts |
| `POST` | `/api/batch` | Start batch processing (folder path) |
| `POST` | `/api/batch/upload` | Batch process uploaded images |

### WebSocket Events

| Event | Direction | Description |
|-------|-----------|-------------|
| `connect` | Client → Server | Establish connection |
| `start_webcam` | Client → Server | Start webcam streaming session |
| `stop_webcam` | Client → Server | Stop webcam streaming |
| `process_frame` | Client → Server | Send a base64 frame for detection |
| `detection_result` | Server → Client | Return annotated frame + detections |
| `batch_progress` | Server → Client | Batch processing progress updates |

## ⚙️ Configuration

Key settings in `config.py`:

| Setting | Default | Description |
|---------|---------|-------------|
| `DEFAULT_MODEL_NAME` | `yolov8` | Default detection model |
| `DEFAULT_CONFIDENCE_THRESHOLD` | `0.5` | Minimum confidence for detections |
| `MAX_CONTENT_LENGTH` | `50 MB` | Maximum upload file size |
| `UPLOAD_FOLDER` | `./uploads` | Uploaded file storage |
| `OUTPUT_FOLDER` | `./output` | Processed output storage |

## 🎯 Supported Object Classes

ObjectScope supports **80 COCO object classes** including:
person, bicycle, car, motorcycle, airplane, bus, train, truck, boat, traffic light, fire hydrant, stop sign, bench, bird, cat, dog, horse, sheep, cow, elephant, bear, zebra, giraffe, backpack, umbrella, handbag, tie, suitcase, sports ball, skateboard, surfboard, bottle, wine glass, cup, fork, knife, spoon, bowl, banana, apple, sandwich, pizza, donut, cake, chair, couch, potted plant, bed, dining table, toilet, tv, laptop, mouse, remote, keyboard, cell phone, microwave, oven, toaster, sink, refrigerator, book, clock, vase, scissors, teddy bear, and more.

## 🛡️ Privacy & Security

- **Face Blurring**: Automatically detect and blur faces using OpenCV Haar cascades
- **Local Processing**: All detection runs locally — no data sent to external servers
- **Auto-Cleanup**: Temporary files are automatically deleted after processing
- **No Authentication Required**: Runs as a local tool (add auth for production deployments)

## 📋 Requirements

- Python 3.10+
- Flask 3.0+
- PyTorch 2.0+
- torchvision 0.15+
- OpenCV (headless) 4.8+
- Ultralytics 8.0+
- Flask-SocketIO 5.3+
- NumPy, Pillow, eventlet

Optional:
- `deep-sort-realtime` for advanced object tracking

## 🤝 Contributing

1. Fork the repository
2. Create a feature branch: `git checkout -b feature/my-feature`
3. Commit your changes: `git commit -am 'Add my feature'`
4. Push to the branch: `git push origin feature/my-feature`
5. Open a Pull Request

## 📄 License

This project is developed as part of the Coding Blocks curriculum.

---

<p align="center">
  Built with ❤️ using Flask, PyTorch, OpenCV, and Plotly
</p>
