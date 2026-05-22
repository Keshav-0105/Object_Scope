/* ═══════════════════════════════════════════════════════════
   ObjectScope — Zones Module
   Detection zone drawing, management & alerts
   ═══════════════════════════════════════════════════════════ */

class ZoneManager {
    constructor() {
        this.overlayCanvas = document.getElementById('overlay-canvas');
        this.ctx           = this.overlayCanvas ? this.overlayCanvas.getContext('2d') : null;

        this.zones        = [];          // Array of { id, name, points, color }
        this.currentPoints = [];         // Points being drawn for a new zone
        this.isDrawing    = false;
        this.nextZoneId   = 1;

        // Zone colors (rotating palette)
        this.zoneColors = [
            { fill: 'rgba(0, 212, 255, 0.15)',   stroke: '#00d4ff'  },
            { fill: 'rgba(124, 58, 237, 0.15)',   stroke: '#7c3aed'  },
            { fill: 'rgba(16, 185, 129, 0.15)',   stroke: '#10b981'  },
            { fill: 'rgba(245, 158, 11, 0.15)',   stroke: '#f59e0b'  },
            { fill: 'rgba(239, 68, 68, 0.15)',    stroke: '#ef4444'  },
            { fill: 'rgba(236, 72, 153, 0.15)',   stroke: '#ec4899'  },
            { fill: 'rgba(99, 102, 241, 0.15)',   stroke: '#6366f1'  }
        ];

        // Alerts
        this.alerts      = [];
        this.alertCount   = 0;

        // DOM references
        this.btnDraw     = document.getElementById('btn-draw-zone');
        this.btnClear    = document.getElementById('btn-clear-zones');
        this.zoneListEl  = document.getElementById('zone-list');
        this.alertsBody  = document.getElementById('alerts-body');
        this.alertsList  = document.getElementById('alerts-list');
        this.alertsEmpty = document.getElementById('alerts-empty');
        this.alertBadge  = document.getElementById('alert-count-badge');
        this.alertsToggle = document.getElementById('alerts-toggle');

        this._bindEvents();
    }

    /* ─── Event Binding ─────────────────────────────────── */

    _bindEvents() {
        // Draw zone button
        if (this.btnDraw) {
            this.btnDraw.addEventListener('click', () => this.toggleDrawMode());
        }

        // Clear zones button
        if (this.btnClear) {
            this.btnClear.addEventListener('click', () => this.clearAllZones());
        }

        // Alerts toggle
        if (this.alertsToggle) {
            this.alertsToggle.addEventListener('click', () => this._toggleAlertsPanel());
        }

        // Canvas events for drawing
        if (this.overlayCanvas) {
            this.overlayCanvas.addEventListener('click', (e) => this._onCanvasClick(e));
            this.overlayCanvas.addEventListener('dblclick', (e) => this._onCanvasDoubleClick(e));
            this.overlayCanvas.addEventListener('mousemove', (e) => this._onCanvasMouseMove(e));
        }
    }

    /* ─── Draw Mode ─────────────────────────────────────── */

    toggleDrawMode() {
        if (this.isDrawing) {
            this.exitDrawMode();
        } else {
            this.enterDrawMode();
        }
    }

    enterDrawMode() {
        this.isDrawing = true;
        this.currentPoints = [];
        if (this.overlayCanvas) {
            this.overlayCanvas.classList.add('drawing-mode');
        }
        if (this.btnDraw) {
            this.btnDraw.textContent = 'Cancel Drawing';
            this.btnDraw.classList.remove('btn-primary');
            this.btnDraw.classList.add('btn-danger');
        }
        this.redraw();

        if (window.app && window.app.controls) {
            window.app.controls.showToast('Click on the canvas to add points. Double-click to finish.', 'info');
        }
    }

    exitDrawMode() {
        this.isDrawing = false;
        this.currentPoints = [];
        if (this.overlayCanvas) {
            this.overlayCanvas.classList.remove('drawing-mode');
        }
        if (this.btnDraw) {
            this.btnDraw.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 19l7-7 3 3-7 7-3-3z"/><path d="M18 13l-1.5-7.5L2 2l3.5 14.5L13 18l5-5z"/></svg> Draw Zone`;
            this.btnDraw.classList.remove('btn-danger');
            this.btnDraw.classList.add('btn-primary');
        }
        this.redraw();
    }

    /* ─── Canvas Interactions ───────────────────────────── */

    _getCanvasCoords(e) {
        const rect = this.overlayCanvas.getBoundingClientRect();
        const scaleX = this.overlayCanvas.width  / rect.width;
        const scaleY = this.overlayCanvas.height / rect.height;
        return {
            x: (e.clientX - rect.left) * scaleX,
            y: (e.clientY - rect.top)  * scaleY
        };
    }

    _onCanvasClick(e) {
        if (!this.isDrawing) return;
        e.preventDefault();
        e.stopPropagation();

        const pos = this._getCanvasCoords(e);
        this.currentPoints.push(pos);
        this.redraw();
    }

    _onCanvasDoubleClick(e) {
        if (!this.isDrawing) return;
        e.preventDefault();
        e.stopPropagation();

        // Need at least 3 points
        if (this.currentPoints.length < 3) {
            if (window.app && window.app.controls) {
                window.app.controls.showToast('Need at least 3 points for a zone.', 'warning');
            }
            return;
        }

        // Remove the last point added by the preceding click
        // (double-click fires two click events before dblclick)
        if (this.currentPoints.length > 3) {
            this.currentPoints.pop();
        }

        // Prompt for name
        const name = prompt('Enter zone name:', `Zone ${this.nextZoneId}`);
        if (!name) {
            // user cancelled — keep drawing mode
            return;
        }

        const colorIdx = (this.zones.length) % this.zoneColors.length;
        const zone = {
            id:     this.nextZoneId++,
            name:   name.trim(),
            points: [...this.currentPoints],
            color:  this.zoneColors[colorIdx]
        };

        this.zones.push(zone);
        this.exitDrawMode();
        this._renderZoneList();
        this._saveZonesToBackend();
        this.redraw();
    }

    _onCanvasMouseMove(e) {
        if (!this.isDrawing || !this.currentPoints.length) return;
        // redraw with a preview line to cursor
        this.redraw();
        const pos = this._getCanvasCoords(e);
        const last = this.currentPoints[this.currentPoints.length - 1];
        this.ctx.beginPath();
        this.ctx.setLineDash([6, 4]);
        this.ctx.strokeStyle = 'rgba(0, 212, 255, 0.6)';
        this.ctx.lineWidth = 1.5;
        this.ctx.moveTo(last.x, last.y);
        this.ctx.lineTo(pos.x, pos.y);
        this.ctx.stroke();
        this.ctx.setLineDash([]);
    }

    /* ─── Rendering ─────────────────────────────────────── */

    /**
     * Call this method to redraw zone overlays.
     * Does NOT clear the overlay entirely — only draws zones.
     * The caller should clear first if combining with other overlays.
     */
    redraw() {
        if (!this.ctx || !this.overlayCanvas) return;

        // We don't fully clear because app.js may also draw bounding boxes.
        // Zones are drawn first, then boxes are drawn on top.
        // So this is intended to be called before drawing bounding boxes.

        // Draw completed zones
        for (const zone of this.zones) {
            this._drawPolygon(zone.points, zone.color.fill, zone.color.stroke, zone.name);
        }

        // Draw current partial zone
        if (this.isDrawing && this.currentPoints.length > 0) {
            this._drawPartialPolygon(this.currentPoints);
        }
    }

    _drawPolygon(points, fillColor, strokeColor, label) {
        if (!points || points.length < 3) return;
        const ctx = this.ctx;

        ctx.beginPath();
        ctx.moveTo(points[0].x, points[0].y);
        for (let i = 1; i < points.length; i++) {
            ctx.lineTo(points[i].x, points[i].y);
        }
        ctx.closePath();
        ctx.fillStyle   = fillColor;
        ctx.strokeStyle = strokeColor;
        ctx.lineWidth   = 2;
        ctx.fill();
        ctx.stroke();

        // Draw vertex dots
        for (const pt of points) {
            ctx.beginPath();
            ctx.arc(pt.x, pt.y, 4, 0, Math.PI * 2);
            ctx.fillStyle = strokeColor;
            ctx.fill();
        }

        // Label
        if (label) {
            const cx = points.reduce((s, p) => s + p.x, 0) / points.length;
            const cy = points.reduce((s, p) => s + p.y, 0) / points.length;
            ctx.font = 'bold 12px Inter, sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';

            // Background
            const metrics = ctx.measureText(label);
            const pad = 6;
            ctx.fillStyle = 'rgba(0,0,0,0.55)';
            ctx.fillRect(cx - metrics.width / 2 - pad, cy - 8 - pad / 2, metrics.width + pad * 2, 16 + pad);
            ctx.fillStyle = strokeColor;
            ctx.fillText(label, cx, cy);
        }
    }

    _drawPartialPolygon(points) {
        if (!points.length) return;
        const ctx = this.ctx;

        ctx.beginPath();
        ctx.moveTo(points[0].x, points[0].y);
        for (let i = 1; i < points.length; i++) {
            ctx.lineTo(points[i].x, points[i].y);
        }
        ctx.strokeStyle = 'rgba(0, 212, 255, 0.8)';
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 4]);
        ctx.stroke();
        ctx.setLineDash([]);

        // Vertex dots
        for (const pt of points) {
            ctx.beginPath();
            ctx.arc(pt.x, pt.y, 5, 0, Math.PI * 2);
            ctx.fillStyle = '#00d4ff';
            ctx.fill();
            ctx.strokeStyle = 'rgba(0,0,0,0.4)';
            ctx.lineWidth = 1;
            ctx.stroke();
        }
    }

    /* ─── Zone Management ───────────────────────────────── */

    deleteZone(zoneId) {
        this.zones = this.zones.filter(z => z.id !== zoneId);
        this._renderZoneList();
        this._saveZonesToBackend();
        // Trigger a full redraw from the main app
        if (window.app) {
            window.app.redrawOverlay();
        }
    }

    clearAllZones() {
        this.zones = [];
        this.exitDrawMode();
        this._renderZoneList();
        this._saveZonesToBackend();
        if (window.app) {
            window.app.redrawOverlay();
        }
    }

    _renderZoneList() {
        if (!this.zoneListEl) return;

        if (this.zones.length === 0) {
            this.zoneListEl.innerHTML = '';
            return;
        }

        this.zoneListEl.innerHTML = this.zones.map(z => `
            <li class="zone-list-item" data-zone-id="${z.id}">
                <div class="zone-item-info">
                    <span class="zone-color-dot" style="background:${z.color.stroke}"></span>
                    <span class="zone-item-name">${this._escapeHtml(z.name)}</span>
                </div>
                <button class="zone-delete-btn" data-zone-id="${z.id}" title="Delete zone">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                </button>
            </li>
        `).join('');

        // Bind delete buttons
        this.zoneListEl.querySelectorAll('.zone-delete-btn').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const id = parseInt(btn.dataset.zoneId, 10);
                this.deleteZone(id);
            });
        });
    }

    /* ─── Zone Detection Check ──────────────────────────── */

    /**
     * Check if any detections fall within zones and trigger alerts.
     * @param {Array} detections  Array of { class, confidence, bbox: [x1,y1,x2,y2] }
     */
    checkDetections(detections) {
        if (!this.zones.length || !detections || !detections.length) return;

        for (const det of detections) {
            const cx = (det.bbox[0] + det.bbox[2]) / 2;
            const cy = (det.bbox[1] + det.bbox[3]) / 2;

            for (const zone of this.zones) {
                if (this._pointInPolygon(cx, cy, zone.points)) {
                    this._triggerAlert(zone, det);
                }
            }
        }
    }

    _pointInPolygon(x, y, polygon) {
        let inside = false;
        for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
            const xi = polygon[i].x, yi = polygon[i].y;
            const xj = polygon[j].x, yj = polygon[j].y;

            const intersect = ((yi > y) !== (yj > y)) &&
                (x < (xj - xi) * (y - yi) / (yj - yi) + xi);
            if (intersect) inside = !inside;
        }
        return inside;
    }

    /* ─── Alerts ────────────────────────────────────────── */

    _triggerAlert(zone, detection) {
        // Debounce: don't fire for same zone+class within 2 seconds
        const key = `${zone.id}_${detection.class}`;
        const now = Date.now();
        if (this._lastAlertTimes && this._lastAlertTimes[key] && now - this._lastAlertTimes[key] < 2000) {
            return;
        }
        if (!this._lastAlertTimes) this._lastAlertTimes = {};
        this._lastAlertTimes[key] = now;

        const alert = {
            id: ++this.alertCount,
            zoneName: zone.name,
            zoneColor: zone.color.stroke,
            objectClass: detection.class,
            confidence: detection.confidence,
            timestamp: new Date()
        };

        this.alerts.unshift(alert);
        if (this.alerts.length > 100) this.alerts.pop();

        this._renderAlert(alert);
        this._updateAlertBadge();

        // Flash the zone briefly
        this._flashZone(zone);
    }

    _renderAlert(alert) {
        if (!this.alertsList) return;

        // Hide empty message
        if (this.alertsEmpty) this.alertsEmpty.classList.add('hidden');

        const li = document.createElement('li');
        li.className = 'alert-item';
        li.style.borderLeftColor = alert.zoneColor;
        li.innerHTML = `
            <span class="alert-icon">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
            </span>
            <div class="alert-content">
                <p class="alert-text"><strong>${this._escapeHtml(alert.objectClass)}</strong> entered <strong>${this._escapeHtml(alert.zoneName)}</strong></p>
                <p class="alert-time">${alert.timestamp.toLocaleTimeString()}</p>
            </div>
        `;

        this.alertsList.prepend(li);

        // Auto-scroll to latest
        this.alertsList.scrollTop = 0;

        // Trim visible alerts
        while (this.alertsList.children.length > 50) {
            this.alertsList.lastChild.remove();
        }
    }

    _updateAlertBadge() {
        if (this.alertBadge) {
            this.alertBadge.textContent = this.alerts.length;
        }
    }

    _flashZone(zone) {
        // Brief flash effect by temporarily changing fill
        const origFill = zone.color.fill;
        zone.color.fill = zone.color.stroke.replace(')', ', 0.45)').replace('rgb', 'rgba');
        if (window.app) window.app.redrawOverlay();

        setTimeout(() => {
            zone.color.fill = origFill;
            if (window.app) window.app.redrawOverlay();
        }, 400);
    }

    _toggleAlertsPanel() {
        if (!this.alertsBody || !this.alertsToggle) return;
        const isCollapsed = this.alertsBody.classList.contains('collapsed');
        this.alertsBody.classList.toggle('collapsed');
        this.alertsToggle.setAttribute('aria-expanded', isCollapsed ? 'true' : 'false');
    }

    /* ─── Backend Sync ──────────────────────────────────── */

    async _saveZonesToBackend() {
        try {
            const width = this.overlayCanvas.width || 640;
            const height = this.overlayCanvas.height || 480;
            const payload = this.zones.map(z => ({
                name:   z.name,
                points: z.points.map(p => [p.x / width, p.y / height]),
                color:  z.color.stroke
            }));
            await fetch('/api/zones', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ zones: payload })
            });
        } catch (err) {
            console.warn('Failed to save zones:', err);
        }
    }

    async loadZonesFromBackend() {
        try {
            const res = await fetch('/api/zones');
            if (!res.ok) return;
            const data = await res.json();
            
            const width = this.overlayCanvas.width || 640;
            const height = this.overlayCanvas.height || 480;

            let zonesArray = [];
            if (Array.isArray(data)) {
                zonesArray = data;
            } else if (data.zones && Array.isArray(data.zones)) {
                zonesArray = data.zones;
            } else if (typeof data === 'object') {
                zonesArray = Object.entries(data).map(([name, info]) => ({
                    name: name,
                    points: info.points,
                    color: info.color
                }));
            }

            if (zonesArray.length > 0) {
                this.zones = zonesArray.map((z, i) => {
                    const pts = z.points.map(p => {
                        if (Array.isArray(p)) {
                            return { x: p[0] * width, y: p[1] * height };
                        } else {
                            return { x: (p.x !== undefined ? p.x : 0) * width, y: (p.y !== undefined ? p.y : 0) * height };
                        }
                    });

                    return {
                        id:     this.nextZoneId++,
                        name:   z.name,
                        points: pts,
                        color:  this.zoneColors[i % this.zoneColors.length]
                    };
                });
                this._renderZoneList();
                this.redraw();
            }
        } catch (err) {
            console.warn('Failed to load zones:', err);
        }
    }

    /* ─── Helpers ───────────────────────────────────────── */

    _escapeHtml(str) {
        const div = document.createElement('div');
        div.textContent = str;
        return div.innerHTML;
    }

    /**
     * Resize the overlay canvas to match the display canvas dimensions.
     */
    syncCanvasSize(width, height) {
        if (!this.overlayCanvas) return;
        const oldW = this.overlayCanvas.width || 640;
        const oldH = this.overlayCanvas.height || 480;
        
        if (width && height && (width !== oldW || height !== oldH)) {
            for (const zone of this.zones) {
                zone.points = zone.points.map(p => ({
                    x: (p.x / oldW) * width,
                    y: (p.y / oldH) * height
                }));
            }
        }
        
        this.overlayCanvas.width  = width;
        this.overlayCanvas.height = height;
        this.redraw();
    }
}

// Expose globally
window.ZoneManager = ZoneManager;
