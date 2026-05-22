/* ═══════════════════════════════════════════════════════════
   ObjectScope — Charts Module
   Analytics visualization with Plotly & Canvas heatmap
   ═══════════════════════════════════════════════════════════ */

class ChartManager {
    constructor() {
        this.objectCountEl = document.getElementById('chart-object-count');
        this.classDistEl   = document.getElementById('chart-class-distribution');
        this.timelineEl    = document.getElementById('chart-timeline');
        this.heatmapCanvas = document.getElementById('heatmap-canvas');
        this.heatmapCtx    = this.heatmapCanvas ? this.heatmapCanvas.getContext('2d') : null;

        // Accumulated heatmap data
        this.heatmapPoints  = [];
        this.heatmapMaxAge  = 500;       // keep last N points

        // Color palette for chart elements
        this.palette = [
            '#00d4ff', '#7c3aed', '#10b981', '#f59e0b', '#ef4444',
            '#ec4899', '#06b6d4', '#8b5cf6', '#14b8a6', '#f97316',
            '#6366f1', '#22d3ee', '#a78bfa', '#34d399', '#fbbf24'
        ];

        // Shared Plotly layout defaults
        this.basePlotlyLayout = {
            paper_bgcolor: 'rgba(0,0,0,0)',
            plot_bgcolor:  'rgba(0,0,0,0)',
            font: {
                family: 'Inter, sans-serif',
                color:  '#94a3b8',
                size:   11
            },
            margin: { t: 10, r: 16, b: 36, l: 50 },
            autosize: true
        };

        this.basePlotlyConfig = {
            responsive: true,
            displayModeBar: false,
            staticPlot: false
        };

        this._initEmptyCharts();
        this._initHeatmap();
    }

    /* ─── Initialization ────────────────────────────────── */

    _initEmptyCharts() {
        // Object count — empty bar
        if (this.objectCountEl) {
            Plotly.newPlot(this.objectCountEl, [{
                type: 'bar',
                orientation: 'h',
                x: [],
                y: [],
                marker: { color: [], cornerradius: 4 },
                hovertemplate: '%{y}: <b>%{x}</b><extra></extra>'
            }], {
                ...this.basePlotlyLayout,
                xaxis: {
                    gridcolor: 'rgba(255,255,255,0.04)',
                    zeroline: false
                },
                yaxis: {
                    automargin: true,
                    gridcolor: 'rgba(255,255,255,0.04)'
                }
            }, this.basePlotlyConfig);
        }

        // Class distribution — empty donut
        if (this.classDistEl) {
            Plotly.newPlot(this.classDistEl, [{
                type: 'pie',
                hole: 0.55,
                labels: [],
                values: [],
                marker: { colors: [] },
                textinfo: 'percent',
                textfont: { color: '#f0f4ff', size: 11 },
                hovertemplate: '%{label}: <b>%{value}</b> (%{percent})<extra></extra>',
                sort: false
            }], {
                ...this.basePlotlyLayout,
                margin: { t: 10, r: 10, b: 10, l: 10 },
                showlegend: true,
                legend: {
                    font: { color: '#94a3b8', size: 10 },
                    orientation: 'v',
                    x: 1.02,
                    y: 0.5
                }
            }, this.basePlotlyConfig);
        }

        // Timeline — empty line
        if (this.timelineEl) {
            Plotly.newPlot(this.timelineEl, [{
                type: 'scatter',
                mode: 'lines+markers',
                x: [],
                y: [],
                line: { color: '#00d4ff', width: 2, shape: 'spline' },
                marker: { size: 6, color: '#7c3aed' },
                fill: 'tozeroy',
                fillcolor: 'rgba(0,212,255,0.08)',
                hovertemplate: '%{x|%H:%M:%S}<br><b>%{y}</b> detections<extra></extra>'
            }], {
                ...this.basePlotlyLayout,
                xaxis: {
                    type: 'date',
                    gridcolor: 'rgba(255,255,255,0.04)',
                    zeroline: false
                },
                yaxis: {
                    gridcolor: 'rgba(255,255,255,0.04)',
                    zeroline: false,
                    rangemode: 'tozero'
                }
            }, this.basePlotlyConfig);
        }
    }

    _initHeatmap() {
        if (!this.heatmapCanvas) return;
        this._resizeHeatmap();
        window.addEventListener('resize', () => this._resizeHeatmap());
    }

    _resizeHeatmap() {
        const container = this.heatmapCanvas.parentElement;
        if (!container) return;
        const rect = container.getBoundingClientRect();
        this.heatmapCanvas.width  = rect.width  * (window.devicePixelRatio || 1);
        this.heatmapCanvas.height = rect.height * (window.devicePixelRatio || 1);
        this.heatmapCanvas.style.width  = rect.width  + 'px';
        this.heatmapCanvas.style.height = rect.height + 'px';
        this._drawHeatmap();
    }

    /* ─── Public Update Methods ─────────────────────────── */

    /**
     * Update the horizontal bar chart with class counts.
     * @param {Object} classCounts  e.g. { person: 12, car: 8, dog: 3 }
     */
    updateObjectCount(classCounts) {
        if (!this.objectCountEl || !classCounts) return;

        const sorted = Object.entries(classCounts)
            .sort((a, b) => a[1] - b[1]); // ascending for horizontal bars

        const labels = sorted.map(e => e[0]);
        const values = sorted.map(e => e[1]);
        const colors = labels.map((_, i) => this.palette[i % this.palette.length]);

        Plotly.react(this.objectCountEl, [{
            type: 'bar',
            orientation: 'h',
            x: values,
            y: labels,
            marker: {
                color: colors,
                cornerradius: 4
            },
            hovertemplate: '%{y}: <b>%{x}</b><extra></extra>'
        }], {
            ...this.basePlotlyLayout,
            xaxis: {
                gridcolor: 'rgba(255,255,255,0.04)',
                zeroline: false
            },
            yaxis: {
                automargin: true,
                gridcolor: 'rgba(255,255,255,0.04)'
            }
        }, this.basePlotlyConfig);
    }

    /**
     * Update the donut / pie chart with class distribution.
     * @param {Object} classCounts  e.g. { person: 12, car: 8, dog: 3 }
     */
    updateClassDistribution(classCounts) {
        if (!this.classDistEl || !classCounts) return;

        const entries = Object.entries(classCounts).sort((a, b) => b[1] - a[1]);
        const labels  = entries.map(e => e[0]);
        const values  = entries.map(e => e[1]);
        const colors  = labels.map((_, i) => this.palette[i % this.palette.length]);

        Plotly.react(this.classDistEl, [{
            type: 'pie',
            hole: 0.55,
            labels: labels,
            values: values,
            marker: { colors: colors },
            textinfo: 'percent',
            textfont: { color: '#f0f4ff', size: 11 },
            hovertemplate: '%{label}: <b>%{value}</b> (%{percent})<extra></extra>',
            sort: false
        }], {
            ...this.basePlotlyLayout,
            margin: { t: 10, r: 10, b: 10, l: 10 },
            showlegend: true,
            legend: {
                font: { color: '#94a3b8', size: 10 },
                orientation: 'v',
                x: 1.02,
                y: 0.5
            }
        }, this.basePlotlyConfig);
    }

    /**
     * Update the detection timeline line chart.
     * @param {Array} timelineData  e.g. [{ timestamp: "...", count: 5 }, ...]
     */
    updateTimeline(timelineData, mode) {
        if (!this.timelineEl || !timelineData || !timelineData.length) return;

        let x, hovertemplate, xaxis;
        if (mode === "video") {
            // Parse relative seconds to floats for a linear axis
            x = timelineData.map(d => parseFloat(d.timestamp));
            hovertemplate = 'Time: <b>%{x}s</b><br><b>%{y}</b> detections<extra></extra>';
            xaxis = {
                type: 'linear',
                title: { text: 'Video Duration (seconds)', font: { size: 10, color: '#64748b' } },
                gridcolor: 'rgba(255,255,255,0.04)',
                zeroline: false
            };
        } else {
            // Realtime datetime mode
            x = timelineData.map(d => new Date(d.timestamp));
            hovertemplate = '%{x|%H:%M:%S}<br><b>%{y}</b> detections<extra></extra>';
            xaxis = {
                type: 'date',
                gridcolor: 'rgba(255,255,255,0.04)',
                zeroline: false
            };
        }
        const y = timelineData.map(d => d.count);

        Plotly.react(this.timelineEl, [{
            type: 'scatter',
            mode: 'lines+markers',
            x: x,
            y: y,
            line: { color: '#00d4ff', width: 2, shape: 'spline' },
            marker: { size: 6, color: '#7c3aed' },
            fill: 'tozeroy',
            fillcolor: 'rgba(0,212,255,0.08)',
            hovertemplate: hovertemplate
        }], {
            ...this.basePlotlyLayout,
            xaxis: xaxis,
            yaxis: {
                gridcolor: 'rgba(255,255,255,0.04)',
                zeroline: false,
                rangemode: 'tozero'
            }
        }, this.basePlotlyConfig);
    }

    /**
     * Update the position heatmap with new detection points.
     * @param {Array}  positions     Array of [x, y] center positions
     * @param {number} frameWidth    Width of the source frame
     * @param {number} frameHeight   Height of the source frame
     */
    updateHeatmap(positions, frameWidth, frameHeight) {
        if (!this.heatmapCanvas || !this.heatmapCtx) return;
        if (!positions || !positions.length) return;

        const cw = this.heatmapCanvas.width;
        const ch = this.heatmapCanvas.height;
        const fw = frameWidth  || 1;
        const fh = frameHeight || 1;

        // Normalize positions to canvas coordinates
        for (const pos of positions) {
            this.heatmapPoints.push({
                x: (pos[0] / fw) * cw,
                y: (pos[1] / fh) * ch
            });
        }

        // Trim old points
        if (this.heatmapPoints.length > this.heatmapMaxAge) {
            this.heatmapPoints = this.heatmapPoints.slice(-this.heatmapMaxAge);
        }

        this._drawHeatmap();
    }

    /* ─── Heatmap Rendering ─────────────────────────────── */

    _drawHUD(ctx, cw, ch) {
        ctx.save();

        // 1. Dashed Grid Axes (Crosshair lines passing through center)
        ctx.strokeStyle = 'rgba(0, 212, 255, 0.12)';
        ctx.lineWidth = 1;
        ctx.setLineDash([6, 6]);
        
        ctx.beginPath();
        ctx.moveTo(0, ch / 2);
        ctx.lineTo(cw, ch / 2);
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(cw / 2, 0);
        ctx.lineTo(cw / 2, ch);
        ctx.stroke();

        // 2. Concentric Targeting Rings
        ctx.setLineDash([]);
        const centerRadius1 = Math.min(cw, ch) * 0.15;
        const centerRadius2 = Math.min(cw, ch) * 0.3;

        // Outer dashed ring
        ctx.strokeStyle = 'rgba(124, 58, 237, 0.15)';
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 8]);
        ctx.beginPath();
        ctx.arc(cw / 2, ch / 2, centerRadius2, 0, Math.PI * 2);
        ctx.stroke();

        // Inner solid ring
        ctx.strokeStyle = 'rgba(0, 212, 255, 0.2)';
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.arc(cw / 2, ch / 2, centerRadius1, 0, Math.PI * 2);
        ctx.stroke();

        // Ring ticks
        ctx.strokeStyle = 'rgba(0, 212, 255, 0.35)';
        for (let angle = 0; angle < Math.PI * 2; angle += Math.PI / 4) {
            const xStart = cw / 2 + Math.cos(angle) * (centerRadius1 - 5);
            const yStart = ch / 2 + Math.sin(angle) * (centerRadius1 - 5);
            const xEnd = cw / 2 + Math.cos(angle) * (centerRadius1 + 5);
            const yEnd = ch / 2 + Math.sin(angle) * (centerRadius1 + 5);
            ctx.beginPath();
            ctx.moveTo(xStart, yStart);
            ctx.lineTo(xEnd, yEnd);
            ctx.stroke();
        }

        // 3. Corner Reticle Brackets
        const margin = 16;
        const bracketSize = 20;
        ctx.strokeStyle = 'rgba(0, 212, 255, 0.35)';
        ctx.lineWidth = 2;

        // Top Left Bracket
        ctx.beginPath();
        ctx.moveTo(margin + bracketSize, margin);
        ctx.lineTo(margin, margin);
        ctx.lineTo(margin, bracketSize + margin);
        ctx.stroke();

        // Top Right Bracket
        ctx.beginPath();
        ctx.moveTo(cw - margin - bracketSize, margin);
        ctx.lineTo(cw - margin, margin);
        ctx.lineTo(cw - margin, bracketSize + margin);
        ctx.stroke();

        // Bottom Left Bracket
        ctx.beginPath();
        ctx.moveTo(margin + bracketSize, ch - margin);
        ctx.lineTo(margin, ch - margin);
        ctx.lineTo(margin, ch - margin - bracketSize);
        ctx.stroke();

        // Bottom Right Bracket
        ctx.beginPath();
        ctx.moveTo(cw - margin - bracketSize, ch - margin);
        ctx.lineTo(cw - margin, ch - margin);
        ctx.lineTo(cw - margin, ch - margin - bracketSize);
        ctx.stroke();

        // 4. Sector Quadrant Text Labels
        ctx.fillStyle = 'rgba(148, 163, 184, 0.45)';
        ctx.font = '9px monospace';
        ctx.textBaseline = 'top';

        // Top Left
        ctx.textAlign = 'left';
        ctx.fillText('SYS.LOC // SEC.A-NW', margin + 6, margin + 6);

        // Top Right
        ctx.textAlign = 'right';
        ctx.fillText('SYS.LOC // SEC.B-NE', cw - margin - 6, margin + 6);

        // Bottom Left
        ctx.textAlign = 'left';
        ctx.fillText('SYS.LOC // SEC.C-SW', margin + 6, ch - margin - 14);

        // Bottom Right
        ctx.textAlign = 'right';
        ctx.fillText('SYS.LOC // SEC.D-SE', cw - margin - 6, ch - margin - 14);

        ctx.restore();
    }

    _drawHeatmap() {
        if (!this.heatmapCtx) return;
        const ctx = this.heatmapCtx;
        const cw  = this.heatmapCanvas.width;
        const ch  = this.heatmapCanvas.height;

        // Clear
        ctx.clearRect(0, 0, cw, ch);

        // Background
        ctx.fillStyle = 'rgba(10, 14, 39, 0.9)';
        ctx.fillRect(0, 0, cw, ch);

        if (!this.heatmapPoints.length) {
            // Placeholder text
            ctx.fillStyle = '#64748b';
            ctx.font = '12px Inter, sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText('Waiting for detections…', cw / 2, ch / 2);
            
            // Draw HUD overlay even if empty
            this._drawHUD(ctx, cw, ch);
            return;
        }

        // Draw heat points onto an offscreen canvas for blending
        const offscreen = document.createElement('canvas');
        offscreen.width  = cw;
        offscreen.height = ch;
        const offCtx = offscreen.getContext('2d');

        const radius = Math.max(20, Math.min(cw, ch) * 0.06);

        for (const pt of this.heatmapPoints) {
            const grad = offCtx.createRadialGradient(pt.x, pt.y, 0, pt.x, pt.y, radius);
            grad.addColorStop(0,   'rgba(255, 255, 255, 0.12)');
            grad.addColorStop(0.4, 'rgba(255, 255, 255, 0.04)');
            grad.addColorStop(1,   'rgba(255, 255, 255, 0)');
            offCtx.fillStyle = grad;
            offCtx.fillRect(pt.x - radius, pt.y - radius, radius * 2, radius * 2);
        }

        // Read pixel data and apply color mapping
        const imageData = offCtx.getImageData(0, 0, cw, ch);
        const data = imageData.data;

        for (let i = 0; i < data.length; i += 4) {
            const intensity = data[i + 3] / 255;  // use alpha as intensity
            if (intensity < 0.01) {
                data[i]     = 10;  // bg
                data[i + 1] = 14;
                data[i + 2] = 39;
                data[i + 3] = 230;
                continue;
            }

            // Color gradient: green → yellow → red
            let r, g, b;
            if (intensity < 0.33) {
                const t = intensity / 0.33;
                r = Math.floor(16 * (1 - t) + 16 * t);
                g = Math.floor(185 * (1 - t) + 185 * t);
                b = Math.floor(129 * (1 - t) + 0 * t);
            } else if (intensity < 0.66) {
                const t = (intensity - 0.33) / 0.33;
                r = Math.floor(16 + (245 - 16) * t);
                g = Math.floor(185 + (158 - 185) * t);
                b = Math.floor(0);
            } else {
                const t = (intensity - 0.66) / 0.34;
                r = Math.floor(245 + (239 - 245) * t);
                g = Math.floor(158 * (1 - t) + 68 * t);
                b = Math.floor(68 * t);
            }

            data[i]     = r;
            data[i + 1] = g;
            data[i + 2] = b;
            data[i + 3] = Math.floor(50 + intensity * 200);
        }

        ctx.putImageData(imageData, 0, 0);

        // Draw HUD overlay on top
        this._drawHUD(ctx, cw, ch);
    }

    /* ─── Reset ─────────────────────────────────────────── */

    resetCharts() {
        this.heatmapPoints = [];

        if (this.objectCountEl) {
            Plotly.react(this.objectCountEl, [{ type: 'bar', orientation: 'h', x: [], y: [], marker: { color: [] } }],
                { ...this.basePlotlyLayout, xaxis: { gridcolor: 'rgba(255,255,255,0.04)', zeroline: false }, yaxis: { automargin: true, gridcolor: 'rgba(255,255,255,0.04)' } },
                this.basePlotlyConfig);
        }

        if (this.classDistEl) {
            Plotly.react(this.classDistEl, [{ type: 'pie', hole: 0.55, labels: [], values: [], marker: { colors: [] }, textinfo: 'percent' }],
                { ...this.basePlotlyLayout, margin: { t: 10, r: 10, b: 10, l: 10 }, showlegend: false },
                this.basePlotlyConfig);
        }

        if (this.timelineEl) {
            Plotly.react(this.timelineEl, [{ type: 'scatter', mode: 'lines+markers', x: [], y: [], line: { color: '#00d4ff', width: 2 } }],
                { ...this.basePlotlyLayout, xaxis: { type: 'date', gridcolor: 'rgba(255,255,255,0.04)' }, yaxis: { gridcolor: 'rgba(255,255,255,0.04)', rangemode: 'tozero' } },
                this.basePlotlyConfig);
        }

        this._drawHeatmap();
    }

    /**
     * Convenience: refresh all charts from a stats response.
     * @param {Object} stats  { class_counts, timeline, positions, mode }
     */
    updateAll(stats) {
        if (!stats) return;
        if (stats.class_counts) {
            this.updateObjectCount(stats.class_counts);
            this.updateClassDistribution(stats.class_counts);
        }
        if (stats.timeline) {
            this.updateTimeline(stats.timeline, stats.mode);
        }
        if (stats.positions) {
            this.updateHeatmap(stats.positions, stats.frame_width || 640, stats.frame_height || 480);
        }
    }
}

// Expose globally
window.ChartManager = ChartManager;
