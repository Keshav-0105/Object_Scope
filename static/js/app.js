/* ═══════════════════════════════════════════════════════════
   ObjectScope — Main Application Controller
   Orchestrates all modules and handles core UI interactions
   ═══════════════════════════════════════════════════════════ */

(function () {
    'use strict';

    /* ─── Application State ─────────────────────────────── */
    const app = {
        charts:   null,      // ChartManager
        zones:    null,      // ZoneManager
        controls: null,      // ControlsManager
        stream:   null,      // StreamManager

        // Cached detection results (for overlay redraws)
        currentDetections: [],
        currentFrameW: 640,
        currentFrameH: 480
    };

    // Expose globally so modules can access each other
    window.app = app;

    /* ═══════════════════════════════════════════════════════
       INITIALIZATION
       ═══════════════════════════════════════════════════════ */

    document.addEventListener('DOMContentLoaded', () => {
        // Instantiate modules
        app.charts   = new ChartManager();
        app.zones    = new ZoneManager();
        app.controls = new ControlsManager();
        app.stream   = new StreamManager();

        // Initialize sub-systems
        _initTabs();
        _initDragDrop();
        _initImageUpload();
        _initVideoUpload();

        // Connect WebSocket
        app.stream.connect();

        // Load initial data from backend
        app.controls.loadModels();
        app.zones.loadZonesFromBackend();
        _loadStats();

        // Listen for control state changes (toggles, confidence, etc.)
        document.addEventListener('objectscope:statechange', () => {
            app.redrawOverlay();
        });

        // Update tab indicator position for the initially active tab
        _updateTabIndicator();

        console.log('[ObjectScope] Dashboard initialized');
    });

    /* ═══════════════════════════════════════════════════════
       TABS
       ═══════════════════════════════════════════════════════ */

    function _initTabs() {
        const tabBar = document.getElementById('tab-bar');
        if (!tabBar) return;

        const buttons = tabBar.querySelectorAll('.tab-btn');

        buttons.forEach(btn => {
            btn.addEventListener('click', () => {
                const target = btn.dataset.tab;

                // Deactivate all
                buttons.forEach(b => b.classList.remove('active'));
                document.querySelectorAll('.tab-pane').forEach(p => p.classList.remove('active'));

                // Activate selected
                btn.classList.add('active');
                const pane = document.getElementById('pane-' + target);
                if (pane) pane.classList.add('active');

                _updateTabIndicator();
            });
        });
    }

    function _updateTabIndicator() {
        const indicator = document.getElementById('tab-indicator');
        const activeBtn = document.querySelector('.tab-btn.active');
        if (!indicator || !activeBtn) return;

        const tabBar = document.getElementById('tab-bar');
        const barRect = tabBar.getBoundingClientRect();
        const btnRect = activeBtn.getBoundingClientRect();

        indicator.style.width = btnRect.width + 'px';
        indicator.style.left  = (btnRect.left - barRect.left + tabBar.scrollLeft) + 'px';
    }

    /* ═══════════════════════════════════════════════════════
       DRAG & DROP
       ═══════════════════════════════════════════════════════ */

    function _initDragDrop() {
        _setupDropZone('drop-zone-image', 'file-input-image', (files) => {
            if (files.length > 0) _processImageFile(files[0]);
        });

        _setupDropZone('drop-zone-video', 'file-input-video', (files) => {
            if (files.length > 0) _processVideoFile(files[0]);
        });

        _setupDropZone('drop-zone-batch', 'file-input-batch', (files) => {
            if (files.length > 0) {
                app.controls._batchFiles = Array.from(files);
                const area = document.getElementById('batch-progress-area');
                const count = document.getElementById('batch-file-count');
                if (area) area.classList.remove('hidden');
                if (count) count.textContent = `${files.length} file(s) selected`;
            }
        });
    }

    function _setupDropZone(zoneId, inputId, onFiles) {
        const zone  = document.getElementById(zoneId);
        const input = document.getElementById(inputId);
        if (!zone) return;

        // Drag events
        zone.addEventListener('dragenter', (e) => {
            e.preventDefault();
            zone.classList.add('drag-over');
        });
        zone.addEventListener('dragover', (e) => {
            e.preventDefault();
            zone.classList.add('drag-over');
        });
        zone.addEventListener('dragleave', (e) => {
            e.preventDefault();
            zone.classList.remove('drag-over');
        });
        zone.addEventListener('drop', (e) => {
            e.preventDefault();
            zone.classList.remove('drag-over');
            if (e.dataTransfer.files.length) {
                onFiles(e.dataTransfer.files);
            }
        });

        // Click to browse
        zone.addEventListener('click', (e) => {
            if (e.target.tagName === 'BUTTON' || e.target.closest('button')) return;
            if (input) input.click();
        });

        // Browse button
        const browseBtn = zone.querySelector('.btn-secondary');
        if (browseBtn && input) {
            browseBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                input.click();
            });
        }

        // File input change
        if (input) {
            input.addEventListener('change', () => {
                if (input.files.length) onFiles(input.files);
            });
        }
    }

    /* ═══════════════════════════════════════════════════════
       IMAGE UPLOAD & DETECTION
       ═══════════════════════════════════════════════════════ */

    function _initImageUpload() {
        // Already handled via drop zone callback
    }

    async function _processImageFile(file) {
        if (!file || !file.type.startsWith('image/')) {
            app.controls.showToast('Please select an image file.', 'warning');
            return;
        }

        // Show loading state
        _showShimmerLoader();

        const formData = new FormData();
        formData.append('image', file);
        formData.append('confidence', app.controls.state.confidence);
        formData.append('tracking', app.controls.state.useTracking);
        formData.append('blur_faces', app.controls.state.blurFaces);

        try {
            const res = await fetch('/api/detect/image', {
                method: 'POST',
                body: formData
            });

            if (!res.ok) throw new Error(`Detection failed (${res.status})`);

            const data = await res.json();

            // Display returned annotated image
            if (data.image) {
                _displayDetectedImage(data.image, data.detections || []);
            }

            // Update charts
            if (data.detections && data.detections.length > 0) {
                app.controls.showToast(`Detected ${data.detections.length} object(s)`, 'success');
            } else {
                app.controls.showToast('No objects detected.', 'info');
            }

            _loadStats();

        } catch (err) {
            app.controls.showToast(`Detection failed: ${err.message}`, 'error');
        }
    }

    function _displayDetectedImage(base64Image, detections) {
        const viewport  = document.getElementById('display-viewport');
        const displayCanvas = document.getElementById('display-canvas');
        const displayCtx    = displayCanvas ? displayCanvas.getContext('2d') : null;

        if (!viewport || !displayCtx) return;

        // Hide the drop zone, show the viewport
        const activePane = document.querySelector('.tab-pane.active');
        const dropZone = activePane ? activePane.querySelector('.drop-zone') : null;
        if (dropZone) dropZone.classList.add('hidden');
        viewport.classList.remove('hidden');

        const img = new Image();
        img.onload = () => {
            displayCanvas.width  = img.width;
            displayCanvas.height = img.height;

            // Sync overlay canvas
            const overlayCanvas = document.getElementById('overlay-canvas');
            if (overlayCanvas) {
                overlayCanvas.width  = img.width;
                overlayCanvas.height = img.height;
            }

            displayCtx.clearRect(0, 0, img.width, img.height);
            displayCtx.drawImage(img, 0, 0);

            // Store detections for overlay
            app.currentDetections = detections;
            app.currentFrameW = img.width;
            app.currentFrameH = img.height;

            // Sync zone manager
            if (app.zones) {
                app.zones.syncCanvasSize(img.width, img.height);
            }

            // Draw overlay
            app.redrawOverlay();

            // Update detection count badge
            const badge = document.getElementById('detection-count-value');
            if (badge) badge.textContent = detections.length;
        };
        img.src = 'data:image/jpeg;base64,' + base64Image;
    }

    function _showShimmerLoader() {
        // Quick visual feedback while processing
        const viewport = document.getElementById('display-viewport');
        if (viewport && viewport.classList.contains('hidden')) {
            // The viewport isn't visible yet, nothing to shimmer
        }
    }

    /* ═══════════════════════════════════════════════════════
       VIDEO UPLOAD
       ═══════════════════════════════════════════════════════ */

    function _initVideoUpload() {
        const btnProcess = document.getElementById('btn-process-video');
        if (btnProcess) {
            btnProcess.addEventListener('click', () => _processUploadedVideo());
        }
    }

    function _processVideoFile(file) {
        if (!file || !file.type.startsWith('video/')) {
            app.controls.showToast('Please select a video file.', 'warning');
            return;
        }

        const videoEl = document.getElementById('uploaded-video');
        const controls = document.getElementById('video-playback-controls');
        const dropZone = document.getElementById('drop-zone-video');

        if (videoEl && controls) {
            const url = URL.createObjectURL(file);
            videoEl.src = url;
            videoEl._file = file;  // stash for later upload
            controls.classList.remove('hidden');
            if (dropZone) dropZone.classList.add('hidden');
        }
    }

    async function _processUploadedVideo() {
        const videoEl = document.getElementById('uploaded-video');
        if (!videoEl || !videoEl._file) {
            app.controls.showToast('No video loaded.', 'warning');
            return;
        }

        const file = videoEl._file;
        const formData = new FormData();
        formData.append('video', file);
        formData.append('confidence', app.controls.state.confidence);
        formData.append('tracking', app.controls.state.useTracking);
        formData.append('blur_faces', app.controls.state.blurFaces);

        app.controls.showToast('Processing video… This may take a while.', 'info', 15000);

        try {
            const res = await fetch('/api/detect/video', {
                method: 'POST',
                body: formData
            });

            if (!res.ok) throw new Error(`Video processing failed (${res.status})`);
            const data = await res.json();

            app.controls.showToast(
                `Video processed: ${data.total_frames || 0} frames, ${data.total_detections || 0} detections`,
                'success'
            );
            _loadStats();
        } catch (err) {
            app.controls.showToast(`Video processing failed: ${err.message}`, 'error');
        }
    }

    /* ═══════════════════════════════════════════════════════
       OVERLAY RENDERING (Bounding Boxes + Zones)
       ═══════════════════════════════════════════════════════ */

    /**
     * Public method: Redraw the overlay canvas (zones + bounding boxes).
     * Called by zones, stream, and controls when state changes.
     */
    app.redrawOverlay = function () {
        const canvas = document.getElementById('overlay-canvas');
        const ctx = canvas ? canvas.getContext('2d') : null;
        if (!ctx) return;

        ctx.clearRect(0, 0, canvas.width, canvas.height);

        // 1) Draw zones
        if (app.zones) {
            app.zones.redraw();
        }

        // 2) Draw bounding boxes from current detections
        const detections = app.stream.lastDetections.length
            ? app.stream.lastDetections
            : app.currentDetections;

        if (!detections || !detections.length) return;

        const state = app.controls ? app.controls.state : { showBoxes: true, showLabels: true, showConfidence: true };

        // Color per class cache
        const classColors = {};
        const palette = [
            '#00d4ff', '#7c3aed', '#10b981', '#f59e0b', '#ef4444',
            '#ec4899', '#06b6d4', '#8b5cf6', '#14b8a6', '#f97316'
        ];
        let colorIdx = 0;

        for (const det of detections) {
            if (!det.bbox || det.bbox.length < 4) continue;

            // Filter by confidence
            if (det.confidence < (app.controls ? app.controls.state.confidence : 0.5)) continue;

            const [x1, y1, x2, y2] = det.bbox;
            const baseCls = det.class || det.label || 'object';
            let cls = baseCls;
            if (det.track_id !== undefined && det.track_id !== null) {
                cls = `#${det.track_id} ${baseCls}`;
            }

            // Assign consistent color per class
            if (!classColors[baseCls]) {
                classColors[baseCls] = palette[colorIdx % palette.length];
                colorIdx++;
            }
            const color = classColors[baseCls];

            // Bounding box
            if (state.showBoxes) {
                ctx.strokeStyle = color;
                ctx.lineWidth   = 2;
                ctx.strokeRect(x1, y1, x2 - x1, y2 - y1);

                // Semi-transparent fill
                ctx.fillStyle = color.replace(')', ', 0.08)').replace('#', 'rgba(');
                // Convert hex to rgba
                const r = parseInt(color.slice(1, 3), 16);
                const g = parseInt(color.slice(3, 5), 16);
                const b = parseInt(color.slice(5, 7), 16);
                ctx.fillStyle = `rgba(${r},${g},${b},0.08)`;
                ctx.fillRect(x1, y1, x2 - x1, y2 - y1);
            }

            // Label
            if (state.showLabels || state.showConfidence) {
                let labelText = '';
                if (state.showLabels) labelText += cls;
                if (state.showLabels && state.showConfidence) labelText += ' ';
                if (state.showConfidence) labelText += (det.confidence * 100).toFixed(0) + '%';

                ctx.font = 'bold 12px Inter, sans-serif';
                const metrics  = ctx.measureText(labelText);
                const padding  = 4;
                const labelW   = metrics.width + padding * 2;
                const labelH   = 18;
                const labelY   = Math.max(y1 - labelH, 0);

                // Label background
                const rr = parseInt(color.slice(1, 3), 16);
                const gg = parseInt(color.slice(3, 5), 16);
                const bb = parseInt(color.slice(5, 7), 16);
                ctx.fillStyle = `rgba(${rr},${gg},${bb},0.85)`;
                ctx.fillRect(x1, labelY, labelW, labelH);

                // Label text
                ctx.fillStyle   = '#ffffff';
                ctx.textAlign   = 'left';
                ctx.textBaseline = 'top';
                ctx.fillText(labelText, x1 + padding, labelY + 2);
            }
        }
    };

    /* ═══════════════════════════════════════════════════════
       STATS REFRESH
       ═══════════════════════════════════════════════════════ */

    async function _loadStats() {
        try {
            const res = await fetch('/api/stats');
            if (!res.ok) return;
            const stats = await res.json();

            // Populate HTML cards
            const totalFrames = stats.total_frames || 0;
            const totalDetections = stats.total_detections || 0;
            const avgDensity = totalFrames > 0 ? (totalDetections / totalFrames) : 0.0;
            const timelineMode = stats.mode === "video" ? "Video Stream" : "Real-Time";

            const elFrames = document.getElementById('stats-total-frames');
            const elDetections = document.getElementById('stats-total-detections');
            const elDensity = document.getElementById('stats-avg-density');
            const elMode = document.getElementById('stats-timeline-mode');

            if (elFrames) elFrames.textContent = totalFrames.toLocaleString();
            if (elDetections) elDetections.textContent = totalDetections.toLocaleString();
            if (elDensity) elDensity.textContent = avgDensity.toFixed(2);
            if (elMode) elMode.textContent = timelineMode;

            if (app.charts) {
                app.charts.updateAll(stats);
            }
        } catch (err) {
            console.warn('[App] Failed to load stats:', err);
        }
    }

    /**
     * Public method for other modules to trigger stats refresh.
     */
    app.refreshStats = _loadStats;

    /* ═══════════════════════════════════════════════════════
       WINDOW RESIZE — Update tab indicator
       ═══════════════════════════════════════════════════════ */

    window.addEventListener('resize', () => {
        _updateTabIndicator();
    });

})();
