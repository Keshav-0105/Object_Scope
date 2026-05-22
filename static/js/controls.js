/* ═══════════════════════════════════════════════════════════
   ObjectScope — Controls Module
   UI controls, toggles, model selection, toasts
   ═══════════════════════════════════════════════════════════ */

class ControlsManager {
    constructor() {
        /* ─── DOM References ────────────────────────────── */
        this.modelSelector   = document.getElementById('model-selector');
        this.modelDescription = document.getElementById('model-description');
        this.confSlider      = document.getElementById('confidence-slider');
        this.confValue       = document.getElementById('confidence-value');
        this.toggleBoxes     = document.getElementById('toggle-boxes');
        this.toggleLabels    = document.getElementById('toggle-labels');
        this.toggleConf      = document.getElementById('toggle-confidence');
        this.toggleTracking  = document.getElementById('toggle-tracking');
        this.toggleBlurFaces = document.getElementById('toggle-blur-faces');
        this.btnUploadModel  = document.getElementById('btn-upload-model');
        this.fileInputModel  = document.getElementById('file-input-model');
        this.btnExportCSV    = document.getElementById('btn-export-csv');
        this.btnExportJSON   = document.getElementById('btn-export-json');
        this.btnResetStats   = document.getElementById('btn-reset-stats');
        this.btnClearResults = document.getElementById('btn-clear-results');
        this.toastContainer  = document.getElementById('toast-container');
        this.modelBadgeName  = document.getElementById('current-model-name');

        // Batch controls
        this.fileInputBatch   = document.getElementById('file-input-batch');
        this.btnBrowseBatch   = document.getElementById('btn-browse-batch');
        this.batchProgressArea = document.getElementById('batch-progress-area');
        this.batchFileCount   = document.getElementById('batch-file-count');
        this.batchProgressText = document.getElementById('batch-progress-text');
        this.batchProgressBar = document.getElementById('batch-progress-bar');
        this.btnStartBatch    = document.getElementById('btn-start-batch');

        /* ─── State ─────────────────────────────────────── */
        this.state = {
            model:          'yolov8',
            confidence:     0.5,
            showBoxes:      true,
            showLabels:     true,
            showConfidence: true,
            useTracking:    false,
            blurFaces:      false
        };

        // Toast management
        this._toastId = 0;

        // Model descriptions
        this._modelDescriptions = {
            'yolov8':       'Fast & Balanced',
            'ssd_mobilenet': 'Lightweight',
            'faster_rcnn':  'High Accuracy'
        };

        // Batch files
        this._batchFiles = [];

        this._bindEvents();
    }

    /* ─── Event Binding ─────────────────────────────────── */

    _bindEvents() {
        // Model selector
        if (this.modelSelector) {
            this.modelSelector.addEventListener('change', (e) => this._onModelChange(e));
        }

        // Confidence slider
        if (this.confSlider) {
            this.confSlider.addEventListener('input', (e) => this._onConfidenceChange(e));
        }

        // Display toggles
        if (this.toggleBoxes) {
            this.toggleBoxes.addEventListener('change', () => {
                this.state.showBoxes = this.toggleBoxes.checked;
                this._dispatchStateChange();
            });
        }
        if (this.toggleLabels) {
            this.toggleLabels.addEventListener('change', () => {
                this.state.showLabels = this.toggleLabels.checked;
                this._dispatchStateChange();
            });
        }
        if (this.toggleConf) {
            this.toggleConf.addEventListener('change', () => {
                this.state.showConfidence = this.toggleConf.checked;
                this._dispatchStateChange();
            });
        }
        if (this.toggleTracking) {
            this.toggleTracking.addEventListener('change', () => {
                this.state.useTracking = this.toggleTracking.checked;
                this._dispatchStateChange();
            });
        }
        if (this.toggleBlurFaces) {
            this.toggleBlurFaces.addEventListener('change', () => {
                this.state.blurFaces = this.toggleBlurFaces.checked;
                this._dispatchStateChange();
            });
        }

        // Custom model upload
        if (this.btnUploadModel) {
            this.btnUploadModel.addEventListener('click', () => {
                if (this.fileInputModel) this.fileInputModel.click();
            });
        }
        if (this.fileInputModel) {
            this.fileInputModel.addEventListener('change', (e) => this._onModelFileSelected(e));
        }

        // Export buttons
        if (this.btnExportCSV) {
            this.btnExportCSV.addEventListener('click', () => this._exportData('csv'));
        }
        if (this.btnExportJSON) {
            this.btnExportJSON.addEventListener('click', () => this._exportData('json'));
        }

        // Reset stats
        if (this.btnResetStats) {
            this.btnResetStats.addEventListener('click', () => this._resetStats());
        }
        if (this.btnClearResults) {
            this.btnClearResults.addEventListener('click', () => this._resetStats());
        }

        // Batch controls
        if (this.btnBrowseBatch) {
            this.btnBrowseBatch.addEventListener('click', () => {
                if (this.fileInputBatch) this.fileInputBatch.click();
            });
        }
        if (this.fileInputBatch) {
            this.fileInputBatch.addEventListener('change', (e) => this._onBatchFilesSelected(e));
        }
        if (this.btnStartBatch) {
            this.btnStartBatch.addEventListener('click', () => this._startBatchProcessing());
        }
    }

    /* ─── Model ─────────────────────────────────────────── */

    _onModelChange(e) {
        const model = e.target.value;
        this.state.model = model;

        // Update description
        if (this.modelDescription) {
            this.modelDescription.textContent = this._modelDescriptions[model] || '';
        }

        // Switch on backend
        this._switchModel(model);
    }

    async _switchModel(modelName) {
        try {
            this.showToast(`Switching to ${modelName}…`, 'info');
            const res = await fetch('/api/models/switch', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ model: modelName })
            });

            if (!res.ok) {
                throw new Error(`Server returned ${res.status}`);
            }

            const data = await res.json();
            this.showToast(`Model switched to ${data.model || modelName}`, 'success');

            // Update header badge
            if (this.modelBadgeName) {
                this.modelBadgeName.textContent = data.display_name || modelName;
            }
        } catch (err) {
            this.showToast(`Failed to switch model: ${err.message}`, 'error');
        }
    }

    async loadModels() {
        try {
            const res = await fetch('/api/models');
            if (!res.ok) return;
            const data = await res.json();
            if (!data.models || !data.models.length) return;

            // Populate selector
            if (this.modelSelector) {
                this.modelSelector.innerHTML = '';
                for (const m of data.models) {
                    const opt = document.createElement('option');
                    opt.value = m.name;
                    opt.textContent = m.display_name || m.name;
                    opt.dataset.desc = m.description || '';
                    if (m.loaded) opt.selected = true;
                    this.modelSelector.appendChild(opt);
                }
            }

            // Set current model
            const active = data.models.find(m => m.loaded) || data.models[0];
            if (active) {
                this.state.model = active.name;
                if (this.modelDescription) {
                    this.modelDescription.textContent = active.description || '';
                }
                if (this.modelBadgeName) {
                    this.modelBadgeName.textContent = active.display_name || active.name;
                }
            }
        } catch (err) {
            console.warn('Failed to load models:', err);
        }
    }

    /* ─── Confidence ────────────────────────────────────── */

    _onConfidenceChange(e) {
        const val = parseFloat(e.target.value);
        this.state.confidence = val;
        if (this.confValue) {
            this.confValue.textContent = val.toFixed(2);
        }
        this._dispatchStateChange();
    }

    /* ─── Custom Model Upload ───────────────────────────── */

    async _onModelFileSelected(e) {
        const file = e.target.files[0];
        if (!file) return;

        if (!file.name.endsWith('.pt')) {
            this.showToast('Please select a .pt model file.', 'warning');
            return;
        }

        const formData = new FormData();
        formData.append('model', file);

        try {
            this.showToast(`Uploading ${file.name}…`, 'info');
            const res = await fetch('/api/models/upload', {
                method: 'POST',
                body: formData
            });

            if (!res.ok) throw new Error(`Upload failed (${res.status})`);

            const data = await res.json();
            this.showToast(`Model "${data.name || file.name}" uploaded successfully!`, 'success');

            // Reload models list
            await this.loadModels();
        } catch (err) {
            this.showToast(`Upload failed: ${err.message}`, 'error');
        }

        // Reset input
        e.target.value = '';
    }

    /* ─── Export ─────────────────────────────────────────── */

    _exportData(format) {
        const url = format === 'csv' ? '/api/export/csv' : '/api/export/json';
        const a = document.createElement('a');
        a.href = url;
        a.download = `objectscope_export.${format}`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        this.showToast(`Downloading ${format.toUpperCase()} export…`, 'success');
    }

    /* ─── Reset Stats ───────────────────────────────────── */

    async _resetStats() {
        try {
            await fetch('/api/stats/reset', { method: 'POST' });
            this.showToast('Statistics reset.', 'success');

            // Reset charts
            if (window.app && window.app.charts) {
                window.app.charts.resetCharts();
            }

            // Perform frontend cleanup to pristine state
            if (window.app) {
                window.app.currentDetections = [];
                if (window.app.stream) {
                    window.app.stream.lastDetections = [];
                }
                window.app.redrawOverlay();

                // Hide viewport and show drop zones
                const viewport = document.getElementById('display-viewport');
                if (viewport) {
                    viewport.classList.add('hidden');
                }

                // Show all drop zones
                document.querySelectorAll('.drop-zone').forEach(dz => {
                    dz.classList.remove('hidden');
                });

                // Clear uploaded video player
                const videoEl = document.getElementById('uploaded-video');
                if (videoEl) {
                    videoEl.removeAttribute('src');
                    videoEl.load();
                    videoEl._file = null;
                }
                const videoPlaybackControls = document.getElementById('video-playback-controls');
                if (videoPlaybackControls) {
                    videoPlaybackControls.classList.add('hidden');
                }

                // Clear batch progress area & files
                const batchProgressArea = document.getElementById('batch-progress-area');
                if (batchProgressArea) {
                    batchProgressArea.classList.add('hidden');
                }
                this._batchFiles = [];
                if (this.fileInputBatch) {
                    this.fileInputBatch.value = '';
                }

                // Also clean canvas context
                const displayCanvas = document.getElementById('display-canvas');
                const displayCtx = displayCanvas ? displayCanvas.getContext('2d') : null;
                if (displayCtx) {
                    displayCtx.clearRect(0, 0, displayCanvas.width, displayCanvas.height);
                }

                // Reset stats cards
                const elFrames = document.getElementById('stats-total-frames');
                const elDetections = document.getElementById('stats-total-detections');
                const elDensity = document.getElementById('stats-avg-density');
                const elMode = document.getElementById('stats-timeline-mode');

                if (elFrames) elFrames.textContent = '0';
                if (elDetections) elDetections.textContent = '0';
                if (elDensity) elDensity.textContent = '0.00';
                if (elMode) elMode.textContent = 'Real-Time';
            }
        } catch (err) {
            this.showToast(`Failed to reset stats: ${err.message}`, 'error');
        }
    }

    /* ─── Batch Processing ──────────────────────────────── */

    _onBatchFilesSelected(e) {
        this._batchFiles = Array.from(e.target.files);
        if (!this._batchFiles.length) return;

        if (this.batchProgressArea) this.batchProgressArea.classList.remove('hidden');
        if (this.batchFileCount) this.batchFileCount.textContent = `${this._batchFiles.length} file(s) selected`;
        if (this.batchProgressText) this.batchProgressText.textContent = '0%';
        if (this.batchProgressBar) this.batchProgressBar.style.width = '0%';
    }

    async _startBatchProcessing() {
        if (!this._batchFiles.length) {
            this.showToast('No files selected for batch processing.', 'warning');
            return;
        }

        const formData = new FormData();
        for (const file of this._batchFiles) {
            formData.append('images', file);
        }

        try {
            this.showToast('Starting batch processing…', 'info');
            if (this.btnStartBatch) this.btnStartBatch.disabled = true;

            const res = await fetch('/api/batch/upload', {
                method: 'POST',
                body: formData
            });

            if (!res.ok) throw new Error(`Batch failed (${res.status})`);

            const data = await res.json();
            this.showToast(`Batch complete! ${data.processed || this._batchFiles.length} images processed.`, 'success');

            // Update progress to 100%
            if (this.batchProgressBar) this.batchProgressBar.style.width = '100%';
            if (this.batchProgressText) this.batchProgressText.textContent = '100%';

            // Refresh stats
            if (window.app) window.app.refreshStats();
        } catch (err) {
            this.showToast(`Batch processing failed: ${err.message}`, 'error');
        } finally {
            if (this.btnStartBatch) this.btnStartBatch.disabled = false;
        }
    }

    /**
     * Update batch progress from a WebSocket event.
     * @param {Object} data  { current, total, percent }
     */
    updateBatchProgress(data) {
        if (!data) return;
        const pct = data.percent || Math.round((data.current / data.total) * 100);
        if (this.batchProgressBar) this.batchProgressBar.style.width = pct + '%';
        if (this.batchProgressText) this.batchProgressText.textContent = pct + '%';
        if (this.batchFileCount) this.batchFileCount.textContent = `${data.current} / ${data.total} processed`;
    }

    /* ─── State Dispatch ────────────────────────────────── */

    _dispatchStateChange() {
        document.dispatchEvent(new CustomEvent('objectscope:statechange', {
            detail: { ...this.state }
        }));
    }

    /* ═══════════════════════════════════════════════════════
       TOAST NOTIFICATION SYSTEM
       ═══════════════════════════════════════════════════════ */

    /**
     * Show a toast notification.
     * @param {string} message  The message text
     * @param {string} type     One of: success, error, warning, info
     * @param {number} duration Auto-dismiss after ms (default 5000)
     */
    showToast(message, type = 'info', duration = 5000) {
        if (!this.toastContainer) return;

        const id = ++this._toastId;
        const toast = document.createElement('div');
        toast.className = `toast ${type}`;
        toast.dataset.toastId = id;

        const iconSVGs = {
            success: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>',
            error:   '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>',
            warning: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>',
            info:    '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>'
        };

        toast.innerHTML = `
            <span class="toast-icon">${iconSVGs[type] || iconSVGs.info}</span>
            <span class="toast-message">${this._escapeHtml(message)}</span>
            <button class="toast-close" title="Dismiss">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
            </button>
        `;

        // Close button
        toast.querySelector('.toast-close').addEventListener('click', () => {
            this._dismissToast(toast);
        });

        this.toastContainer.appendChild(toast);

        // Auto-dismiss
        if (duration > 0) {
            setTimeout(() => this._dismissToast(toast), duration);
        }

        return id;
    }

    _dismissToast(el) {
        if (!el || el.classList.contains('removing')) return;
        el.classList.add('removing');
        el.addEventListener('animationend', () => el.remove());
    }

    _escapeHtml(str) {
        const div = document.createElement('div');
        div.textContent = str;
        return div.innerHTML;
    }
}

// Expose globally
window.ControlsManager = ControlsManager;
