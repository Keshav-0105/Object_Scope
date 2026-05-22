/* ═══════════════════════════════════════════════════════════
   ObjectScope — Stream Module
   WebSocket video streaming & webcam management
   ═══════════════════════════════════════════════════════════ */

class StreamManager {
    constructor() {
        /* ─── DOM References ────────────────────────────── */
        this.webcamVideo     = document.getElementById('webcam-video');
        this.webcamPlaceholder = document.getElementById('webcam-placeholder');
        this.sendCanvas      = document.getElementById('webcam-send-canvas');
        this.sendCtx         = this.sendCanvas ? this.sendCanvas.getContext('2d') : null;
        this.displayCanvas   = document.getElementById('display-canvas');
        this.displayCtx      = this.displayCanvas ? this.displayCanvas.getContext('2d') : null;
        this.overlayCanvas   = document.getElementById('overlay-canvas');
        this.overlayCtx      = this.overlayCanvas ? this.overlayCanvas.getContext('2d') : null;
        this.displayViewport = document.getElementById('display-viewport');

        this.btnStart        = document.getElementById('btn-start-webcam');
        this.btnStop         = document.getElementById('btn-stop-webcam');
        this.statusBadge     = document.getElementById('status-badge');
        this.statusDot       = document.getElementById('status-dot');
        this.statusText      = document.getElementById('status-text');
        this.fpsValue        = document.getElementById('fps-value');
        this.detCountValue   = document.getElementById('detection-count-value');

        /* ─── State ─────────────────────────────────────── */
        this.socket           = null;
        this.webcamStream     = null;
        this.isStreaming      = false;
        this.isConnected      = false;
        this.isProcessing     = false;   // waiting for detection_result
        this.frameInterval    = 100;     // ms between frame sends (~10fps target)
        this.minFrameInterval = 50;      // fastest allowed
        this.maxFrameInterval = 500;     // slowest allowed
        this._sendTimerId     = null;

        // FPS tracking
        this._frameTimestamps = [];
        this._fps             = 0;
        this._fpsUpdateTimer  = null;

        // Last detections for redraw
        this.lastDetections   = [];
        this.lastFrameWidth   = 640;
        this.lastFrameHeight  = 480;

        this._bindEvents();
    }

    /* ─── Event Binding ─────────────────────────────────── */

    _bindEvents() {
        if (this.btnStart) {
            this.btnStart.addEventListener('click', () => this.startWebcam());
        }
        if (this.btnStop) {
            this.btnStop.addEventListener('click', () => this.stopWebcam());
        }
    }

    /* ─── Socket.IO Connection ──────────────────────────── */

    connect() {
        if (this.socket) return;

        try {
            this.socket = io({
                transports: ['websocket', 'polling'],
                reconnectionAttempts: 10,
                reconnectionDelay: 2000
            });

            this.socket.on('connect', () => {
                this.isConnected = true;
                this._updateStatus(true);
                console.log('[Stream] Connected to server');
                if (window.app && window.app.controls) {
                    window.app.controls.showToast('Connected to server', 'success');
                }
            });

            this.socket.on('disconnect', () => {
                this.isConnected = false;
                this._updateStatus(false);
                console.log('[Stream] Disconnected');
            });

            this.socket.on('connect_error', (err) => {
                this.isConnected = false;
                this._updateStatus(false);
                console.warn('[Stream] Connection error:', err.message);
            });

            // Receive detection results
            this.socket.on('detection_result', (data) => {
                this._onDetectionResult(data);
            });

            // Batch progress
            this.socket.on('batch_progress', (data) => {
                if (window.app && window.app.controls) {
                    window.app.controls.updateBatchProgress(data);
                }
            });
        } catch (err) {
            console.error('[Stream] Failed to initialize socket:', err);
        }
    }

    disconnect() {
        if (this.socket) {
            this.socket.disconnect();
            this.socket = null;
        }
        this.isConnected = false;
        this._updateStatus(false);
    }

    /* ─── Status Indicator ──────────────────────────────── */

    _updateStatus(connected) {
        if (this.statusBadge) {
            this.statusBadge.classList.toggle('connected', connected);
        }
        if (this.statusText) {
            this.statusText.textContent = connected ? 'Connected' : 'Disconnected';
        }
    }

    /* ─── Webcam ────────────────────────────────────────── */

    async startWebcam() {
        try {
            this.webcamStream = await navigator.mediaDevices.getUserMedia({
                video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'environment' },
                audio: false
            });

            if (this.webcamVideo) {
                this.webcamVideo.srcObject = this.webcamStream;
                this.webcamVideo.classList.remove('hidden');
            }
            if (this.webcamPlaceholder) {
                this.webcamPlaceholder.classList.add('hidden');
            }

            // Show/hide buttons
            if (this.btnStart) this.btnStart.classList.add('hidden');
            if (this.btnStop)  this.btnStop.classList.remove('hidden');

            // Wait for video to be ready
            await new Promise((resolve) => {
                this.webcamVideo.onloadedmetadata = resolve;
            });

            // Set send canvas dimensions
            if (this.sendCanvas) {
                this.sendCanvas.width  = this.webcamVideo.videoWidth;
                this.sendCanvas.height = this.webcamVideo.videoHeight;
            }

            // Show display viewport
            this._showDisplayViewport(this.webcamVideo.videoWidth, this.webcamVideo.videoHeight);

            // Start streaming
            this.isStreaming = true;
            if (this.socket) {
                this.socket.emit('start_webcam');
            }
            this._startFPSTracking();
            this._sendFrame();

            if (window.app && window.app.controls) {
                window.app.controls.showToast('Webcam started', 'success');
            }
        } catch (err) {
            console.error('[Stream] Webcam error:', err);
            if (window.app && window.app.controls) {
                window.app.controls.showToast(`Camera access failed: ${err.message}`, 'error');
            }
        }
    }

    stopWebcam() {
        this.isStreaming = false;

        if (this.socket) {
            this.socket.emit('stop_webcam');
        }

        if (this._sendTimerId) {
            clearTimeout(this._sendTimerId);
            this._sendTimerId = null;
        }

        if (this.webcamStream) {
            this.webcamStream.getTracks().forEach(t => t.stop());
            this.webcamStream = null;
        }

        if (this.webcamVideo) {
            this.webcamVideo.srcObject = null;
            this.webcamVideo.classList.add('hidden');
        }
        if (this.webcamPlaceholder) {
            this.webcamPlaceholder.classList.remove('hidden');
        }

        if (this.btnStart) this.btnStart.classList.remove('hidden');
        if (this.btnStop)  this.btnStop.classList.add('hidden');

        this._stopFPSTracking();

        if (window.app && window.app.controls) {
            window.app.controls.showToast('Webcam stopped', 'info');
        }
    }

    /* ─── Frame Capture & Send ──────────────────────────── */

    _sendFrame() {
        if (!this.isStreaming || !this.isConnected) {
            // Retry after a delay
            this._sendTimerId = setTimeout(() => this._sendFrame(), this.frameInterval);
            return;
        }

        // Skip if still waiting for previous result (adaptive rate)
        if (this.isProcessing) {
            // Slow down
            this.frameInterval = Math.min(this.frameInterval + 20, this.maxFrameInterval);
            this._sendTimerId = setTimeout(() => this._sendFrame(), this.frameInterval);
            return;
        }

        // Capture frame
        if (this.sendCtx && this.webcamVideo && this.webcamVideo.readyState >= 2) {
            this.sendCtx.drawImage(this.webcamVideo, 0, 0, this.sendCanvas.width, this.sendCanvas.height);
            const dataUrl = this.sendCanvas.toDataURL('image/jpeg', 0.7);
            const base64  = dataUrl.split(',')[1];

            const confidence = (window.app && window.app.controls)
                ? window.app.controls.state.confidence
                : 0.5;
            const tracking = (window.app && window.app.controls)
                ? window.app.controls.state.useTracking
                : false;
            const blurFaces = (window.app && window.app.controls)
                ? window.app.controls.state.blurFaces
                : false;

            this.isProcessing = true;
            this.socket.emit('process_frame', {
                image: base64,
                confidence: confidence,
                tracking: tracking,
                blur_faces: blurFaces
            });
        }

        this._sendTimerId = setTimeout(() => this._sendFrame(), this.frameInterval);
    }

    /* ─── Detection Result Handler ──────────────────────── */

    _onDetectionResult(data) {
        this.isProcessing = false;

        // Speed up if we can
        this.frameInterval = Math.max(this.frameInterval - 10, this.minFrameInterval);

        // Track FPS
        this._frameTimestamps.push(performance.now());

        if (!data) return;

        // If server returns an annotated image
        if (data.image) {
            this._drawBase64Image(data.image);
        }

        // Store detections for overlay redraw
        if (data.detections) {
            this.lastDetections = data.detections;
            this.lastFrameWidth  = data.frame_width  || this.sendCanvas?.width  || 640;
            this.lastFrameHeight = data.frame_height || this.sendCanvas?.height || 480;

            // Update detection count badge
            if (this.detCountValue) {
                this.detCountValue.textContent = data.detections.length;
            }

            // Redraw overlay with bounding boxes + zones
            if (window.app) {
                window.app.redrawOverlay();
            }

            // Check zones
            if (window.app && window.app.zones) {
                window.app.zones.checkDetections(data.detections);
            }

            // Update charts periodically (every 5th frame to avoid performance hit)
            if (this._frameTimestamps.length % 5 === 0 && window.app) {
                window.app.refreshStats();
            }
        }
    }

    /* ─── Display ───────────────────────────────────────── */

    _showDisplayViewport(width, height) {
        if (this.displayViewport) {
            this.displayViewport.classList.remove('hidden');
        }
        if (this.displayCanvas) {
            this.displayCanvas.width  = width;
            this.displayCanvas.height = height;
        }
        if (this.overlayCanvas) {
            this.overlayCanvas.width  = width;
            this.overlayCanvas.height = height;
        }
        // Sync zone manager canvas size
        if (window.app && window.app.zones) {
            window.app.zones.syncCanvasSize(width, height);
        }
    }

    /**
     * Draw a base64-encoded image onto the display canvas.
     * @param {string} base64  The base64-encoded image (without data URI prefix)
     */
    _drawBase64Image(base64) {
        if (!this.displayCtx) return;

        const img = new Image();
        img.onload = () => {
            // Resize canvas if needed
            if (this.displayCanvas.width !== img.width || this.displayCanvas.height !== img.height) {
                this._showDisplayViewport(img.width, img.height);
            }
            this.displayCtx.clearRect(0, 0, this.displayCanvas.width, this.displayCanvas.height);
            this.displayCtx.drawImage(img, 0, 0);
        };
        img.src = 'data:image/jpeg;base64,' + base64;
    }

    /**
     * Draw a regular Image or HTMLVideoElement to the display canvas.
     */
    drawImageToDisplay(source, width, height) {
        if (!this.displayCtx) return;
        this._showDisplayViewport(width, height);
        this.displayCtx.clearRect(0, 0, width, height);
        this.displayCtx.drawImage(source, 0, 0, width, height);
    }

    /* ─── FPS Tracking ──────────────────────────────────── */

    _startFPSTracking() {
        this._frameTimestamps = [];
        this._fpsUpdateTimer = setInterval(() => {
            const now = performance.now();
            // Keep only timestamps from the last second
            this._frameTimestamps = this._frameTimestamps.filter(t => now - t < 1000);
            this._fps = this._frameTimestamps.length;
            if (this.fpsValue) {
                this.fpsValue.textContent = this._fps;
            }
        }, 500);
    }

    _stopFPSTracking() {
        if (this._fpsUpdateTimer) {
            clearInterval(this._fpsUpdateTimer);
            this._fpsUpdateTimer = null;
        }
        this._fps = 0;
        if (this.fpsValue) {
            this.fpsValue.textContent = '0';
        }
    }

    get fps() {
        return this._fps;
    }
}

// Expose globally
window.StreamManager = StreamManager;
