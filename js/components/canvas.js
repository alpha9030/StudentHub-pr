// Pravio Notes Sketchpad & Miro-Style Infinite Whiteboard

class CanvasBoard {
    constructor(app) {
        this.app = app;

        // Shared / Overlay state
        this.isDrawing = false;
        this.lineWidth = 4;
        this.tool = 'brush';
        this.shapeTools = new Set(['line', 'arrow', 'rect', 'circle', 'triangle', 'rhombus']);
        this.canvas = null;
        this.ctx = null;
        this.sharedBoardPayload = null;
        this.sharedAccessMode = null;
        this.sharedDrawingData = null;
        this.standaloneDrawingData = null;
        this._themeObserver = null;

        // Miro Whiteboard state
        this.storageKey = 'studenthub_miro_whiteboard_v1';
        this.boardsStorageKey = 'studenthub_miro_boards_v1';
        this.activeBoardStorageKey = 'studenthub_miro_active_board_v1';
        this.currentBoardId = null;
        this.boardTitle = 'Untitled Board';
        this.items = [];
        this.history = [];
        this.historyIndex = -1;
        this.selectedId = null;
        this.activeTool = 'select'; // select, pan, pen, highlighter, eraser, sticky, text, shape, connector, frame
        this.activeShape = 'rect'; // rect, roundRect, circle, triangle, rhombus
        this.stickyColor = '#fef08a';
        this.strokeColor = this.getThemeStrokeColors()[0];
        this.color = this.strokeColor;
        this.fillColor = '#e0e7ff';
        this.strokeWidth = 3;
        this.panX = 0;
        this.panY = 0;
        this.zoom = 1;
        this.spacePressed = false;
        this.clipboardItem = null;
        this._pasteOffset = 0;
        this._imageCache = new Map();
        this._cleanupFns = [];
        this.exportPrefs = {
            format: 'png', // 'png' | 'svg' | 'json'
            scope: 'fit', // 'fit' | 'view'
            background: 'solid', // 'solid' | 'grid' | 'transparent'
            scale: 2 // 1 | 2 | 3
        };
    }

    isDarkTheme() {
        return document.body.classList.contains('theme-dark') ||
            document.body.classList.contains('dark-mode') ||
            document.documentElement.getAttribute('data-theme') === 'dark';
    }

    getThemeStrokeColors() {
        if (this.isDarkTheme()) {
            return ['#f8fafc', '#818cf8', '#38bdf8', '#34d399', '#fbbf24', '#f87171'];
        }
        return ['#1e293b', '#4f46e5', '#0284c7', '#059669', '#d97706', '#dc2626'];
    }

    isShapeTool(tool = this.tool) {
        return this.shapeTools.has(tool);
    }

    render(container, isOverlay = false, note = null) {
        this.cleanupWhiteboardEvents();
        this.note = note;
        this.isOverlay = isOverlay;

        if (isOverlay) {
            this.renderOverlay(container, note);
        } else {
            this.renderWhiteboard(container);
        }
    }

    cleanupWhiteboardEvents() {
        while (this._cleanupFns.length) {
            const fn = this._cleanupFns.pop();
            try { fn(); } catch (_) { /* ignore */ }
        }
    }

    // =========================================================================
    // 1. MIRO-STYLE INFINITE WHITEBOARD (Standalone Drawing Canvas Tab)
    // =========================================================================

    renderWhiteboard(container) {
        this.loadBoardState();
        if (this.sharedAccessMode === 'view') {
            this.activeTool = 'pan';
        }

        const stickyPalette = ['#fef08a', '#fed7aa', '#fbcfe8', '#ddd6fe', '#bfdbfe', '#bbf7d0'];
        const strokePalette = this.getThemeStrokeColors();
        if (!strokePalette.some(c => c.toLowerCase() === (this.strokeColor || '').toLowerCase())) {
            this.strokeColor = strokePalette[0];
        }

        container.innerHTML = `
            <div class="miro-workspace-layout" id="miro-workspace-layout">
                <!-- Left Saved Canvases Sidebar (like Notes in My Notebooks) -->
                <aside class="miro-saved-sidebar" id="miro-saved-sidebar">
                    <div class="miro-sidebar-header">
                        <span style="font-weight:700;font-size:0.88rem;display:flex;align-items:center;gap:6px;">
                            <i data-lucide="layers" style="width:15px;height:15px;color:#4f46e5;"></i>
                            Saved Canvases
                        </span>
                        <button class="miro-primary-btn" id="miro-sidebar-new" style="padding:5px 9px;font-size:0.75rem;" title="Create a new blank canvas">
                            <i data-lucide="plus" style="width:13px;height:13px;"></i>
                            <span>New</span>
                        </button>
                    </div>
                    <div class="miro-sidebar-search">
                        <input type="text" id="miro-sidebar-search-input" placeholder="Search saved canvases..." />
                    </div>
                    <div class="miro-sidebar-list" id="miro-sidebar-list"></div>
                </aside>

                <div class="miro-board-shell" id="miro-board-shell">
                <canvas id="miro-canvas" class="miro-canvas"></canvas>

                <!-- Top-Left Board Header -->
                <div class="miro-floating-pill miro-top-left">
                    <button class="miro-icon-btn" id="miro-btn-toggle-sidebar" title="Toggle Saved Canvases sidebar">
                        <i data-lucide="panel-left" style="width:15px;height:15px;"></i>
                    </button>
                    <button class="miro-icon-btn" id="miro-btn-boards" title="All Saved Boards & Import">
                        <i data-lucide="folder-open" style="width:15px;height:15px;color:#4f46e5;"></i>
                    </button>
                    <input type="text" id="miro-board-title" class="miro-board-title" value="${this.escapeAttr(this.boardTitle)}" title="Rename canvas" />
                    <button class="miro-icon-btn" id="miro-btn-save" title="Save canvas (Ctrl+S)">
                        <i data-lucide="save" style="width:14px;height:14px;"></i>
                        <span>Save</span>
                    </button>
                    <button class="miro-icon-btn" id="miro-btn-save-copy" title="Save as a new editable copy">
                        <i data-lucide="copy-plus" style="width:14px;height:14px;"></i>
                    </button>
                    <span class="miro-status-badge" id="miro-save-status">Saved</span>
                </div>

                <!-- Top-Center Contextual Selection Bar -->
                <div class="miro-floating-pill miro-context-bar" id="miro-context-bar">
                    <div style="display:flex;align-items:center;gap:4px;" id="miro-context-colors">
                        ${[...stickyPalette, '#4f46e5', '#1e293b'].map(c => `
                            <button class="miro-swatch" data-ctx-color="${c}" style="background:${c};width:20px;height:20px;" title="Apply color"></button>
                        `).join('')}
                    </div>
                    <div style="width:1px;height:18px;background:rgba(148,163,184,0.3);"></div>
                    <button class="miro-icon-btn" id="miro-btn-duplicate" title="Duplicate (Ctrl+D)"><i data-lucide="copy" style="width:14px;height:14px;"></i></button>
                    <button class="miro-icon-btn" id="miro-btn-front" title="Bring to front"><i data-lucide="layers" style="width:14px;height:14px;"></i></button>
                    <button class="miro-icon-btn" id="miro-btn-delete" title="Delete (Del)" style="color:#ef4444;"><i data-lucide="trash-2" style="width:14px;height:14px;"></i></button>
                </div>

                <!-- Top-Right Board Actions -->
                <div class="miro-floating-pill miro-top-right">
                    <button class="miro-icon-btn" id="miro-btn-share" title="Copy shareable link to this canvas">
                        <i data-lucide="share-2" style="width:14px;height:14px;color:#4f46e5;"></i>
                        <span>Share</span>
                    </button>
                    <button class="miro-icon-btn" id="miro-btn-save-note" title="Save drawing as a Note in StudentHub">
                        <i data-lucide="file-plus" style="width:14px;height:14px;color:#4f46e5;"></i>
                        <span>Save to Notes</span>
                    </button>
                    <button class="miro-icon-btn" id="miro-btn-export" title="Export board (PNG, SVG, JSON)">
                        <i data-lucide="download" style="width:14px;height:14px;"></i>
                        <span>Export</span>
                    </button>
                    <button class="miro-icon-btn" id="miro-btn-clear" title="Clear board" style="color:#ef4444;">
                        <i data-lucide="trash-2" style="width:14px;height:14px;"></i>
                        <span>Clear</span>
                    </button>
                </div>

                <!-- Left Vertical Miro Dock -->
                <div class="miro-floating-pill miro-left-dock" id="miro-left-dock">
                    <button class="miro-tool-btn ${this.activeTool === 'select' ? 'active' : ''}" data-miro-tool="select" title="Select & Move (V)">
                        <i data-lucide="mouse-pointer-2" style="width:18px;height:18px;"></i>
                    </button>
                    <button class="miro-tool-btn ${this.activeTool === 'pan' ? 'active' : ''}" data-miro-tool="pan" title="Hand / Pan (H or Space+Drag)">
                        <i data-lucide="hand" style="width:18px;height:18px;"></i>
                    </button>
                    <div class="miro-dock-divider"></div>
                    <button class="miro-tool-btn ${this.activeTool === 'sticky' ? 'active' : ''}" data-miro-tool="sticky" title="Sticky Note (N)">
                        <i data-lucide="sticky-note" style="width:18px;height:18px;"></i>
                    </button>
                    <button class="miro-tool-btn ${this.activeTool === 'text' ? 'active' : ''}" data-miro-tool="text" title="Text (T)">
                        <i data-lucide="type" style="width:18px;height:18px;"></i>
                    </button>
                    <button class="miro-tool-btn ${this.activeTool === 'shape' ? 'active' : ''}" data-miro-tool="shape" title="Shapes (S)">
                        <i data-lucide="shapes" style="width:18px;height:18px;"></i>
                    </button>
                    <button class="miro-tool-btn ${this.activeTool === 'connector' ? 'active' : ''}" data-miro-tool="connector" title="Connection Arrow (L)">
                        <i data-lucide="arrow-up-right" style="width:18px;height:18px;"></i>
                    </button>
                    <button class="miro-tool-btn ${this.activeTool === 'frame' ? 'active' : ''}" data-miro-tool="frame" title="Frame (F)">
                        <i data-lucide="frame" style="width:18px;height:18px;"></i>
                    </button>
                    <div class="miro-dock-divider"></div>
                    <button class="miro-tool-btn ${this.activeTool === 'pen' ? 'active' : ''}" data-miro-tool="pen" title="Pen (P)">
                        <i data-lucide="pen-tool" style="width:18px;height:18px;"></i>
                    </button>
                    <button class="miro-tool-btn ${this.activeTool === 'highlighter' ? 'active' : ''}" data-miro-tool="highlighter" title="Highlighter">
                        <i data-lucide="highlighter" style="width:18px;height:18px;"></i>
                    </button>
                    <button class="miro-tool-btn ${this.activeTool === 'eraser' ? 'active' : ''}" data-miro-tool="eraser" title="Eraser (E)">
                        <i data-lucide="eraser" style="width:18px;height:18px;"></i>
                    </button>
                </div>

                <!-- Tool Sub-Flyout (Colors / Shapes / Pen Width) -->
                <div class="miro-floating-pill miro-flyout" id="miro-flyout">
                    <div id="miro-flyout-sticky" style="display:none;flex-direction:column;gap:8px;">
                        <div class="miro-flyout-title">Sticky Note Color</div>
                        <div class="miro-swatch-grid">
                            ${stickyPalette.map(c => `
                                <button class="miro-swatch ${this.stickyColor === c ? 'active' : ''}" data-sticky-color="${c}" style="background:${c};"></button>
                            `).join('')}
                        </div>
                        <div style="font-size:0.72rem;opacity:0.7;">Click anywhere on board to place. Double-click to edit.</div>
                    </div>

                    <div id="miro-flyout-shape" style="display:none;flex-direction:column;gap:8px;">
                        <div class="miro-flyout-title">Shape Type</div>
                        <div class="miro-shape-grid">
                            <button class="miro-tool-btn ${this.activeShape === 'rect' ? 'active' : ''}" data-miro-shape="rect" title="Rectangle"><i data-lucide="square" style="width:16px;height:16px;"></i></button>
                            <button class="miro-tool-btn ${this.activeShape === 'roundRect' ? 'active' : ''}" data-miro-shape="roundRect" title="Rounded Rectangle"><i data-lucide="rectangle-horizontal" style="width:16px;height:16px;"></i></button>
                            <button class="miro-tool-btn ${this.activeShape === 'circle' ? 'active' : ''}" data-miro-shape="circle" title="Circle / Ellipse"><i data-lucide="circle" style="width:16px;height:16px;"></i></button>
                            <button class="miro-tool-btn ${this.activeShape === 'triangle' ? 'active' : ''}" data-miro-shape="triangle" title="Triangle"><i data-lucide="triangle" style="width:16px;height:16px;"></i></button>
                            <button class="miro-tool-btn ${this.activeShape === 'rhombus' ? 'active' : ''}" data-miro-shape="rhombus" title="Diamond"><i data-lucide="diamond" style="width:16px;height:16px;"></i></button>
                        </div>
                        <div class="miro-flyout-title" style="margin-top:4px;">Fill Color</div>
                        <div class="miro-swatch-grid">
                            ${['#e0e7ff', '#fef08a', '#bbf7d0', '#fbcfe8', '#fed7aa', 'transparent'].map(c => `
                                <button class="miro-swatch ${this.fillColor === c ? 'active' : ''}" data-fill-color="${c}" style="background:${c === 'transparent' ? 'linear-gradient(135deg,#fff 45%,#ef4444 48%,#ef4444 52%,#fff 55%)' : c};"></button>
                            `).join('')}
                        </div>
                    </div>

                    <div id="miro-flyout-stroke" style="display:none;flex-direction:column;gap:8px;">
                        <div class="miro-flyout-title">Stroke Color</div>
                        <div class="miro-swatch-grid" id="miro-stroke-swatches">
                            ${strokePalette.map(c => `
                                <button class="miro-swatch ${this.strokeColor === c ? 'active' : ''}" data-stroke-color="${c}" style="background:${c};"></button>
                            `).join('')}
                        </div>
                        <div class="miro-flyout-title" style="margin-top:4px;">Thickness: <span id="miro-stroke-lbl">${this.strokeWidth}px</span></div>
                        <input type="range" id="miro-stroke-width" min="1" max="16" value="${this.strokeWidth}" style="width:100%;" />
                    </div>
                </div>

                <!-- Bottom-Left Undo / Redo -->
                <div class="miro-floating-pill miro-bottom-left">
                    <button class="miro-icon-btn" id="miro-btn-undo" title="Undo (Ctrl+Z)"><i data-lucide="undo-2" style="width:15px;height:15px;"></i></button>
                    <button class="miro-icon-btn" id="miro-btn-redo" title="Redo (Ctrl+Y)"><i data-lucide="redo-2" style="width:15px;height:15px;"></i></button>
                </div>

                <!-- Bottom-Right Zoom & Navigation -->
                <div class="miro-floating-pill miro-bottom-right">
                    <button class="miro-icon-btn" id="miro-btn-fit" title="Fit board to screen"><i data-lucide="maximize-2" style="width:14px;height:14px;"></i></button>
                    <button class="miro-icon-btn" id="miro-btn-zoom-out" title="Zoom out"><i data-lucide="minus" style="width:14px;height:14px;"></i></button>
                    <button class="miro-icon-btn miro-zoom-label" id="miro-btn-zoom-reset" title="Reset zoom to 100%">100%</button>
                    <button class="miro-icon-btn" id="miro-btn-zoom-in" title="Zoom in"><i data-lucide="plus" style="width:14px;height:14px;"></i></button>
                </div>

                <!-- Saved Boards Modal -->
                <div class="miro-modal-backdrop" id="miro-boards-modal">
                    <div class="miro-modal">
                        <div class="miro-modal-header">
                            <span>Saved Boards</span>
                            <div style="display:flex;gap:6px;align-items:center;">
                                <button class="miro-icon-btn" id="miro-btn-import-json" title="Import .json board file"><i data-lucide="upload" style="width:14px;height:14px;"></i><span>Import JSON</span></button>
                                <input type="file" id="miro-import-file" accept=".json,application/json" style="display:none;" />
                                <button class="miro-primary-btn" id="miro-btn-new-board" style="padding:6px 10px;font-size:0.78rem;"><i data-lucide="plus" style="width:14px;height:14px;"></i><span>New Board</span></button>
                                <button class="miro-icon-btn" id="miro-close-boards"><i data-lucide="x" style="width:16px;height:16px;"></i></button>
                            </div>
                        </div>
                        <div class="miro-boards-grid" id="miro-boards-list"></div>
                    </div>
                </div>

                <!-- Export Options Modal -->
                <div class="miro-modal-backdrop" id="miro-export-modal">
                    <div class="miro-modal" style="max-width:420px;">
                        <div class="miro-modal-header">
                            <span>Export Drawing Canvas</span>
                            <button class="miro-icon-btn" id="miro-close-export"><i data-lucide="x" style="width:16px;height:16px;"></i></button>
                        </div>

                        <div class="miro-form-row">
                            <span class="miro-form-label">Format</span>
                            <div class="miro-seg-group" data-exp-group="format">
                                <button class="miro-seg-btn active" data-exp-val="png">PNG Image</button>
                                <button class="miro-seg-btn" data-exp-val="svg">SVG Vector</button>
                                <button class="miro-seg-btn" data-exp-val="json">JSON Board</button>
                            </div>
                        </div>

                        <div class="miro-form-row" id="miro-exp-scope-row">
                            <span class="miro-form-label">Export Area</span>
                            <div class="miro-seg-group" data-exp-group="scope">
                                <button class="miro-seg-btn active" data-exp-val="fit">Fit All Content</button>
                                <button class="miro-seg-btn" data-exp-val="view">Current View</button>
                            </div>
                        </div>

                        <div class="miro-form-row" id="miro-exp-bg-row">
                            <span class="miro-form-label">Background</span>
                            <div class="miro-seg-group" data-exp-group="background">
                                <button class="miro-seg-btn active" data-exp-val="solid">Solid</button>
                                <button class="miro-seg-btn" data-exp-val="grid">Dotted Grid</button>
                                <button class="miro-seg-btn" data-exp-val="transparent">Transparent</button>
                            </div>
                        </div>

                        <div class="miro-form-row" id="miro-exp-scale-row">
                            <span class="miro-form-label">Resolution (PNG)</span>
                            <div class="miro-seg-group" data-exp-group="scale">
                                <button class="miro-seg-btn" data-exp-val="1">1x</button>
                                <button class="miro-seg-btn active" data-exp-val="2">2x (HD)</button>
                                <button class="miro-seg-btn" data-exp-val="3">3x (Print)</button>
                            </div>
                        </div>

                        <button class="miro-primary-btn" id="miro-btn-run-export">
                            <i data-lucide="download" style="width:15px;height:15px;"></i>
                            <span>Download Export</span>
                        </button>
                    </div>
                </div>
                </div>
            </div>
        `;

        if (typeof lucide !== 'undefined') lucide.createIcons();

        this.layout = container.querySelector('#miro-workspace-layout');
        this.shell = container.querySelector('#miro-board-shell');
        this.canvas = container.querySelector('#miro-canvas');
        this.ctx = this.canvas.getContext('2d');

        this.resizeWhiteboardCanvas();
        this.pushHistory(true);
        this.setupWhiteboardEvents();
        this.updateToolUI();
        this.renderBoard();
        this.saveBoardState();
    }

    resizeWhiteboardCanvas() {
        if (!this.canvas || !this.shell) return;
        const dpr = window.devicePixelRatio || 1;
        const rect = this.shell.getBoundingClientRect();
        this.canvas.width = Math.max(1, Math.floor(rect.width * dpr));
        this.canvas.height = Math.max(1, Math.floor(rect.height * dpr));
        this.dpr = dpr;
    }

    screenToWorld(sx, sy) {
        return {
            x: (sx - this.panX) / this.zoom,
            y: (sy - this.panY) / this.zoom
        };
    }

    worldToScreen(wx, wy) {
        return {
            x: wx * this.zoom + this.panX,
            y: wy * this.zoom + this.panY
        };
    }

    genId() {
        return 'item_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
    }

    pushHistory(initial = false) {
        const snapshot = JSON.stringify(this.items);
        if (!initial && this.history[this.historyIndex] === snapshot) return;
        this.history = this.history.slice(0, this.historyIndex + 1);
        this.history.push(snapshot);
        if (this.history.length > 60) this.history.shift();
        this.historyIndex = this.history.length - 1;
        this.updateUndoRedoButtons();
        if (!initial) this.saveBoardState();
    }

    undo() {
        if (this.historyIndex <= 0) return;
        this.historyIndex--;
        this.items = JSON.parse(this.history[this.historyIndex]);
        this.selectedId = null;
        this.updateUndoRedoButtons();
        this.updateContextBar();
        this.saveBoardState();
        this.renderBoard();
    }

    redo() {
        if (this.historyIndex >= this.history.length - 1) return;
        this.historyIndex++;
        this.items = JSON.parse(this.history[this.historyIndex]);
        this.selectedId = null;
        this.updateUndoRedoButtons();
        this.updateContextBar();
        this.saveBoardState();
        this.renderBoard();
    }

    updateUndoRedoButtons() {
        if (!this.shell) return;
        const undoBtn = this.shell.querySelector('#miro-btn-undo');
        const redoBtn = this.shell.querySelector('#miro-btn-redo');
        if (undoBtn) undoBtn.disabled = this.historyIndex <= 0;
        if (redoBtn) redoBtn.disabled = this.historyIndex >= this.history.length - 1;
    }

    getSavedBoards() {
        try {
            const raw = localStorage.getItem(this.boardsStorageKey);
            const parsed = raw ? JSON.parse(raw) : [];
            return Array.isArray(parsed) ? parsed : [];
        } catch (_) {
            return [];
        }
    }

    setSavedBoards(boards) {
        try {
            localStorage.setItem(this.boardsStorageKey, JSON.stringify(boards));
        } catch (_) { /* ignore quota errors */ }
    }

    saveBoardState(explicit = false) {
        try {
            if (!this.currentBoardId) {
                this.currentBoardId = 'board_' + Date.now().toString(36);
            }
            const payload = {
                id: this.currentBoardId,
                title: this.boardTitle || 'Untitled Board',
                panX: this.panX,
                panY: this.panY,
                zoom: this.zoom,
                items: this.items,
                updatedAt: new Date().toISOString()
            };

            if (this.app && this.app.activeShareSession && this.app.activeShareSession.docType === 'canvas') {
                this.app.syncActiveShareContent();
                const badge = this.shell?.querySelector('#miro-save-status');
                if (badge) badge.textContent = 'Live Sync';
                return;
            }

            localStorage.setItem(this.storageKey, JSON.stringify(payload));
            localStorage.setItem(this.activeBoardStorageKey, this.currentBoardId);

            // Persist into multi-board library
            const boards = this.getSavedBoards();
            const thumb = this.generateBoardThumbnail();
            const entry = { ...payload, thumbnail: thumb };
            const idx = boards.findIndex(b => b.id === this.currentBoardId);
            if (idx >= 0) boards[idx] = entry;
            else boards.unshift(entry);
            this.setSavedBoards(boards.slice(0, 30));

            if (this.app && typeof this.app.getShareOwnership === 'function') {
                const ownedShare = this.app.getShareOwnership('canvas:' + this.currentBoardId);
                if (ownedShare && ownedShare.shareId) {
                    this.app.scheduleSharePush(ownedShare.shareId, payload.title, payload, ownedShare.ownerToken, false);
                }
            }

            const badge = this.shell?.querySelector('#miro-save-status');
            if (badge) {
                const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
                badge.textContent = explicit ? `Saved • ${timeStr}` : 'Saved';
            }
            this.renderSavedSidebar();
        } catch (_) { /* ignore quota errors */ }
    }

    applyRemoteBoardState(payload, effectiveAccess) {
        const accessChanged = this.sharedAccessMode !== effectiveAccess;
        this.sharedAccessMode = effectiveAccess;
        if (accessChanged && this.shell && this.shell.parentElement) {
            this.sharedBoardPayload = {
                title: payload.title || this.boardTitle || 'Shared Canvas',
                items: Array.isArray(payload.items) ? payload.items : [],
                panX: payload.panX ?? this.panX,
                panY: payload.panY ?? this.panY,
                zoom: payload.zoom ?? this.zoom
            };
            this.render(this.shell.parentElement);
            return;
        }
        if (payload.title) {
            this.boardTitle = payload.title;
            const titleInp = this.shell?.querySelector('#miro-board-title');
            if (titleInp && document.activeElement !== titleInp) {
                titleInp.value = payload.title;
            }
        }
        if (Array.isArray(payload.items)) {
            this.items = JSON.parse(JSON.stringify(payload.items));
            if (typeof this.renderBoard === 'function') {
                this.renderBoard();
            }
        }
    }

    renderSavedSidebar() {
        const listEl = this.layout?.querySelector('#miro-sidebar-list');
        if (!listEl) return;
        const query = (this.layout?.querySelector('#miro-sidebar-search-input')?.value || '').trim().toLowerCase();
        const boards = this.getSavedBoards().filter(b => !query || (b.title || 'Untitled Board').toLowerCase().includes(query));

        if (boards.length === 0) {
            listEl.innerHTML = `<div style="padding:16px;text-align:center;font-size:0.8rem;opacity:0.65;">No saved canvases found.</div>`;
            return;
        }

        listEl.innerHTML = boards.map(b => `
            <div class="miro-sidebar-item ${b.id === this.currentBoardId ? 'active' : ''}" data-sidebar-board="${this.escapeAttr(b.id)}">
                ${b.thumbnail
                    ? `<img class="miro-sidebar-thumb" src="${b.thumbnail}" alt="${this.escapeAttr(b.title)}" />`
                    : `<div class="miro-sidebar-thumb" style="display:flex;align-items:center;justify-content:center;font-size:0.72rem;color:#64748b;">Blank Canvas</div>`}
                <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
                    <div style="min-width:0;flex:1;">
                        <div style="font-weight:700;font-size:0.82rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${this.escapeAttr(b.title || 'Untitled Board')}</div>
                        <div style="font-size:0.7rem;opacity:0.65;">${(b.items || []).length} items • ${b.updatedAt ? new Date(b.updatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'Saved'}</div>
                    </div>
                    <button class="miro-icon-btn" data-sidebar-del="${this.escapeAttr(b.id)}" title="Delete canvas" style="color:#ef4444;padding:0 5px;height:24px;">
                        <i data-lucide="trash-2" style="width:12px;height:12px;"></i>
                    </button>
                </div>
            </div>
        `).join('');

        if (typeof lucide !== 'undefined') lucide.createIcons();

        listEl.querySelectorAll('[data-sidebar-board]').forEach(card => {
            card.addEventListener('click', (e) => {
                if (e.target.closest('[data-sidebar-del]')) return;
                const id = card.getAttribute('data-sidebar-board');
                if (id && id !== this.currentBoardId) {
                    this.saveBoardState();
                    this.switchToBoard(id);
                }
            });
        });

        listEl.querySelectorAll('[data-sidebar-del]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const id = btn.getAttribute('data-sidebar-del');
                const remaining = this.getSavedBoards().filter(b => b.id !== id);
                this.setSavedBoards(remaining);
                if (id === this.currentBoardId) {
                    if (remaining.length > 0) this.switchToBoard(remaining[0].id);
                    else this.createNewBoard();
                } else {
                    this.renderSavedSidebar();
                }
            });
        });
    }

    saveAsCopy() {
        const base = (this.boardTitle || 'Untitled Board').replace(/\s*\(Copy\)$/i, '');
        this.currentBoardId = 'board_' + Date.now().toString(36);
        this.boardTitle = `${base} (Copy)`;
        const titleInput = this.shell?.querySelector('#miro-board-title');
        if (titleInput) titleInput.value = this.boardTitle;
        this.saveBoardState(true);
    }

    loadBoardState() {
        try {
            if (this.sharedBoardPayload && Array.isArray(this.sharedBoardPayload.items)) {
                const payload = this.sharedBoardPayload;
                this.sharedBoardPayload = null;
                this.currentBoardId = 'board_shared_' + Date.now().toString(36);
                this.items = payload.items;
                this.boardTitle = payload.title || 'Shared Canvas';
                this.panX = typeof payload.panX === 'number' ? payload.panX : 0;
                this.panY = typeof payload.panY === 'number' ? payload.panY : 0;
                this.zoom = typeof payload.zoom === 'number' ? payload.zoom : 1;
                this.history = [JSON.stringify(this.items)];
                this.historyIndex = 0;
                this.saveBoardState();
                return;
            }
            const boards = this.getSavedBoards();
            const activeId = localStorage.getItem(this.activeBoardStorageKey);
            let board = boards.find(b => b.id === activeId) || boards[0];

            if (!board) {
                const legacyRaw = localStorage.getItem(this.storageKey);
                if (legacyRaw) board = JSON.parse(legacyRaw);
            }

            if (board && Array.isArray(board.items)) {
                this.currentBoardId = board.id || ('board_' + Date.now().toString(36));
                this.items = board.items;
                this.boardTitle = board.title || 'Untitled Board';
                this.panX = typeof board.panX === 'number' ? board.panX : 0;
                this.panY = typeof board.panY === 'number' ? board.panY : 0;
                this.zoom = typeof board.zoom === 'number' ? board.zoom : 1;
            } else {
                this.currentBoardId = 'board_' + Date.now().toString(36);
            }
        } catch (_) { /* ignore corrupt storage */ }
    }

    generateBoardThumbnail() {
        if (!this.canvas || this.items.length === 0) return '';
        try {
            const off = document.createElement('canvas');
            off.width = 320;
            off.height = 180;
            const octx = off.getContext('2d');
            this.renderSceneToContext(octx, 320, 180, 'fit', 'solid', 1);
            return off.toDataURL('image/png');
        } catch (_) {
            return '';
        }
    }

    updateToolUI() {
        if (!this.shell) return;
        this.shell.querySelectorAll('[data-miro-tool]').forEach(btn => {
            btn.classList.toggle('active', btn.getAttribute('data-miro-tool') === this.activeTool);
        });

        const flyout = this.shell.querySelector('#miro-flyout');
        const fSticky = this.shell.querySelector('#miro-flyout-sticky');
        const fShape = this.shell.querySelector('#miro-flyout-shape');
        const fStroke = this.shell.querySelector('#miro-flyout-stroke');

        fSticky.style.display = this.activeTool === 'sticky' ? 'flex' : 'none';
        fShape.style.display = this.activeTool === 'shape' ? 'flex' : 'none';
        fStroke.style.display = ['pen', 'highlighter', 'connector', 'text', 'frame'].includes(this.activeTool) ? 'flex' : 'none';

        const open = this.activeTool === 'sticky' || this.activeTool === 'shape' || ['pen', 'highlighter', 'connector'].includes(this.activeTool);
        flyout.classList.toggle('open', open);

        const zoomLbl = this.shell.querySelector('#miro-btn-zoom-reset');
        if (zoomLbl) zoomLbl.textContent = `${Math.round(this.zoom * 100)}%`;

        this.updateCursor();
        this.updateContextBar();
    }

    updateCursor() {
        if (!this.canvas) return;
        if (this.spacePressed || this.activeTool === 'pan') {
            this.canvas.style.cursor = 'grab';
        } else if (this.activeTool === 'select') {
            this.canvas.style.cursor = 'default';
        } else if (this.activeTool === 'text') {
            this.canvas.style.cursor = 'text';
        } else {
            this.canvas.style.cursor = 'crosshair';
        }
    }

    updateContextBar() {
        if (!this.shell) return;
        const bar = this.shell.querySelector('#miro-context-bar');
        const hasSel = Boolean(this.selectedId && this.items.some(i => i.id === this.selectedId));
        bar.classList.toggle('open', hasSel);
    }

    setupWhiteboardEvents() {
        const shell = this.shell;
        const canvas = this.canvas;

        // Resize observer
        const onResize = () => {
            this.resizeWhiteboardCanvas();
            this.renderBoard();
        };
        window.addEventListener('resize', onResize);
        this._cleanupFns.push(() => window.removeEventListener('resize', onResize));

        // Sidebar toggle, search, new canvas, and save-as-copy
        shell.querySelector('#miro-btn-toggle-sidebar')?.addEventListener('click', () => {
            this.layout?.classList.toggle('sidebar-hidden');
            setTimeout(() => { this.resizeWhiteboardCanvas(); this.renderBoard(); }, 50);
        });
        this.layout?.querySelector('#miro-sidebar-new')?.addEventListener('click', () => this.createNewBoard());
        this.layout?.querySelector('#miro-sidebar-search-input')?.addEventListener('input', () => this.renderSavedSidebar());
        shell.querySelector('#miro-btn-save-copy')?.addEventListener('click', () => this.saveAsCopy());

        // Board title
        const titleInput = shell.querySelector('#miro-board-title');
        titleInput.addEventListener('input', (e) => {
            this.boardTitle = e.target.value || 'Untitled Board';
            this.saveBoardState();
        });

        // Left dock tools
        shell.querySelectorAll('[data-miro-tool]').forEach(btn => {
            btn.addEventListener('click', () => {
                this.activeTool = btn.getAttribute('data-miro-tool');
                if (this.activeTool !== 'select') this.selectedId = null;
                this.updateToolUI();
                this.renderBoard();
            });
        });

        // Flyout swatches & shapes
        shell.querySelectorAll('[data-sticky-color]').forEach(btn => {
            btn.addEventListener('click', () => {
                this.stickyColor = btn.getAttribute('data-sticky-color');
                shell.querySelectorAll('[data-sticky-color]').forEach(b => b.classList.toggle('active', b === btn));
            });
        });

        shell.querySelectorAll('[data-miro-shape]').forEach(btn => {
            btn.addEventListener('click', () => {
                this.activeShape = btn.getAttribute('data-miro-shape');
                shell.querySelectorAll('[data-miro-shape]').forEach(b => b.classList.toggle('active', b === btn));
            });
        });

        shell.querySelectorAll('[data-fill-color]').forEach(btn => {
            btn.addEventListener('click', () => {
                this.fillColor = btn.getAttribute('data-fill-color');
                shell.querySelectorAll('[data-fill-color]').forEach(b => b.classList.toggle('active', b === btn));
            });
        });

        shell.querySelectorAll('[data-stroke-color]').forEach(btn => {
            btn.addEventListener('click', () => {
                this.strokeColor = btn.getAttribute('data-stroke-color');
                shell.querySelectorAll('[data-stroke-color]').forEach(b => b.classList.toggle('active', b === btn));
            });
        });

        const strokeSlider = shell.querySelector('#miro-stroke-width');
        const strokeLbl = shell.querySelector('#miro-stroke-lbl');
        strokeSlider.addEventListener('input', (e) => {
            this.strokeWidth = parseInt(e.target.value, 10);
            strokeLbl.textContent = `${this.strokeWidth}px`;
        });

        // Context bar actions
        shell.querySelectorAll('[data-ctx-color]').forEach(btn => {
            btn.addEventListener('click', () => {
                const item = this.items.find(i => i.id === this.selectedId);
                if (!item) return;
                const c = btn.getAttribute('data-ctx-color');
                if (item.type === 'sticky' || item.type === 'shape') {
                    item.fill = c;
                } else {
                    item.color = c;
                }
                this.pushHistory();
                this.renderBoard();
            });
        });

        shell.querySelector('#miro-btn-delete').addEventListener('click', () => this.deleteSelected());
        shell.querySelector('#miro-btn-duplicate').addEventListener('click', () => this.duplicateSelected());
        shell.querySelector('#miro-btn-front').addEventListener('click', () => this.bringSelectedToFront());

        // Undo / Redo / Zoom / Export / Clear
        shell.querySelector('#miro-btn-undo').addEventListener('click', () => this.undo());
        shell.querySelector('#miro-btn-redo').addEventListener('click', () => this.redo());
        shell.querySelector('#miro-btn-zoom-in').addEventListener('click', () => this.zoomBy(1.2));
        shell.querySelector('#miro-btn-zoom-out').addEventListener('click', () => this.zoomBy(1 / 1.2));
        shell.querySelector('#miro-btn-zoom-reset').addEventListener('click', () => {
            this.zoom = 1;
            this.panX = 0;
            this.panY = 0;
            this.updateToolUI();
            this.saveBoardState();
            this.renderBoard();
        });
        shell.querySelector('#miro-btn-fit').addEventListener('click', () => this.fitToScreen());
        shell.querySelector('#miro-btn-save').addEventListener('click', () => this.saveBoardState(true));
        shell.querySelector('#miro-btn-share').addEventListener('click', () => this.copyShareableBoardLink(shell));
        shell.querySelector('#miro-btn-boards').addEventListener('click', () => this.openBoardsModal());
        shell.querySelector('#miro-btn-save-note').addEventListener('click', () => this.saveBoardToNotes());
        shell.querySelector('#miro-btn-export').addEventListener('click', () => this.openExportModal());

        this.setupWhiteboardThemeSync(shell);

        const isShared = Boolean(this.sharedAccessMode);
        const isViewOnly = this.sharedAccessMode === 'view';
        if (isShared) {
            const sidebar = shell.querySelector('#miro-saved-sidebar');
            if (sidebar) sidebar.style.display = 'none';
            const toggleSb = shell.querySelector('#miro-btn-toggle-sidebar');
            if (toggleSb) toggleSb.style.display = 'none';
            const boardsBtn = shell.querySelector('#miro-btn-boards');
            if (boardsBtn) boardsBtn.style.display = 'none';
        }
        if (isViewOnly) {
            ['#miro-left-dock', '#miro-context-bar', '#miro-flyout', '#miro-btn-clear', '#miro-btn-save', '#miro-btn-save-copy', '#miro-btn-save-note', '.miro-bottom-left'].forEach(sel => {
                const el = shell.querySelector(sel);
                if (el) el.style.display = 'none';
            });
            const titleEl = shell.querySelector('#miro-board-title');
            if (titleEl) titleEl.setAttribute('readonly', 'true');
        }

        // Saved Boards modal controls
        shell.querySelector('#miro-close-boards').addEventListener('click', () => {
            shell.querySelector('#miro-boards-modal').classList.remove('open');
        });
        shell.querySelector('#miro-boards-modal').addEventListener('click', (e) => {
            if (e.target.id === 'miro-boards-modal') e.target.classList.remove('open');
        });
        shell.querySelector('#miro-btn-new-board').addEventListener('click', () => this.createNewBoard());
        const importInput = shell.querySelector('#miro-import-file');
        shell.querySelector('#miro-btn-import-json').addEventListener('click', () => importInput.click());
        importInput.addEventListener('change', (e) => {
            const file = e.target.files?.[0];
            if (file) this.importBoardJSON(file);
            importInput.value = '';
        });

        // Export modal controls
        shell.querySelector('#miro-close-export').addEventListener('click', () => {
            shell.querySelector('#miro-export-modal').classList.remove('open');
        });
        shell.querySelector('#miro-export-modal').addEventListener('click', (e) => {
            if (e.target.id === 'miro-export-modal') e.target.classList.remove('open');
        });
        shell.querySelectorAll('[data-exp-group] .miro-seg-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                const group = btn.parentElement.getAttribute('data-exp-group');
                const val = btn.getAttribute('data-exp-val');
                this.exportPrefs[group] = group === 'scale' ? parseInt(val, 10) : val;
                btn.parentElement.querySelectorAll('.miro-seg-btn').forEach(b => b.classList.toggle('active', b === btn));
                this.syncExportModalRows();
            });
        });
        shell.querySelector('#miro-btn-run-export').addEventListener('click', () => this.runConfiguredExport());
        shell.querySelector('#miro-btn-clear').addEventListener('click', () => {
            if (this.items.length === 0) return;
            this.items = [];
            this.selectedId = null;
            this.pushHistory();
            this.updateContextBar();
            this.renderBoard();
        });

        // Pointer interaction state
        let mode = null; // 'pan' | 'drag' | 'resize' | 'draw' | 'shape' | 'connector' | 'frame' | 'erase'
        let startScreen = { x: 0, y: 0 };
        let startWorld = { x: 0, y: 0 };
        let dragOrigItem = null;
        let resizeHandle = null;
        let draftItem = null;

        const getScreenPos = (e) => {
            const rect = canvas.getBoundingClientRect();
            const clientX = e.touches ? e.touches[0].clientX : e.clientX;
            const clientY = e.touches ? e.touches[0].clientY : e.clientY;
            return { x: clientX - rect.left, y: clientY - rect.top };
        };

        const onPointerDown = (e) => {
            if (e.target !== canvas) return;
            this.closeInlineEditor();
            const sp = getScreenPos(e);
            const wp = this.screenToWorld(sp.x, sp.y);
            startScreen = sp;
            startWorld = wp;

            // Middle mouse or Space+click or Pan tool or View-Only shared mode
            if (e.button === 1 || this.spacePressed || this.activeTool === 'pan' || this.sharedAccessMode === 'view') {
                mode = 'pan';
                canvas.style.cursor = 'grabbing';
                return;
            }

            if (this.activeTool === 'select') {
                // Check resize handles of currently selected item first
                if (this.selectedId) {
                    const sel = this.items.find(i => i.id === this.selectedId);
                    if (sel) {
                        const h = this.hitTestHandle(sel, wp.x, wp.y);
                        if (h) {
                            mode = 'resize';
                            resizeHandle = h;
                            dragOrigItem = JSON.parse(JSON.stringify(sel));
                            return;
                        }
                    }
                }

                const hit = this.hitTestItems(wp.x, wp.y);
                this.selectedId = hit ? hit.id : null;
                this.updateContextBar();
                if (hit) {
                    mode = 'drag';
                    dragOrigItem = JSON.parse(JSON.stringify(hit));
                }
                this.renderBoard();
                return;
            }

            if (this.activeTool === 'sticky') {
                e.preventDefault();
                const w = 180;
                const h = 180;
                const sticky = {
                    id: this.genId(),
                    type: 'sticky',
                    x: wp.x - w / 2,
                    y: wp.y - h / 2,
                    w,
                    h,
                    fill: this.stickyColor,
                    text: ''
                };
                this.items.push(sticky);
                this.selectedId = sticky.id;
                this.activeTool = 'select';
                this.pushHistory();
                this.updateToolUI();
                this.renderBoard();
                this.openInlineEditor(sticky);
                return;
            }

            if (this.activeTool === 'text') {
                e.preventDefault();
                const textItem = {
                    id: this.genId(),
                    type: 'text',
                    x: wp.x,
                    y: wp.y - 14,
                    w: 220,
                    h: 40,
                    color: this.strokeColor,
                    fontSize: 18,
                    text: ''
                };
                this.items.push(textItem);
                this.selectedId = textItem.id;
                this.activeTool = 'select';
                this.pushHistory();
                this.updateToolUI();
                this.renderBoard();
                this.openInlineEditor(textItem);
                return;
            }

            if (this.activeTool === 'pen' || this.activeTool === 'highlighter') {
                mode = 'draw';
                draftItem = {
                    id: this.genId(),
                    type: 'stroke',
                    color: this.strokeColor,
                    width: this.activeTool === 'highlighter' ? this.strokeWidth * 4 : this.strokeWidth,
                    alpha: this.activeTool === 'highlighter' ? 0.28 : 1,
                    points: [{ x: wp.x, y: wp.y }]
                };
                this.items.push(draftItem);
                this.renderBoard();
                return;
            }

            if (this.activeTool === 'eraser') {
                mode = 'erase';
                this.eraseAt(wp.x, wp.y);
                return;
            }

            if (this.activeTool === 'shape') {
                mode = 'shape';
                draftItem = {
                    id: this.genId(),
                    type: 'shape',
                    shape: this.activeShape,
                    x: wp.x,
                    y: wp.y,
                    w: 2,
                    h: 2,
                    fill: this.fillColor,
                    stroke: this.strokeColor,
                    strokeWidth: 2,
                    text: ''
                };
                this.items.push(draftItem);
                this.renderBoard();
                return;
            }

            if (this.activeTool === 'connector') {
                mode = 'connector';
                draftItem = {
                    id: this.genId(),
                    type: 'connector',
                    x1: wp.x,
                    y1: wp.y,
                    x2: wp.x,
                    y2: wp.y,
                    color: this.strokeColor,
                    width: Math.max(2, this.strokeWidth)
                };
                this.items.push(draftItem);
                this.renderBoard();
                return;
            }

            if (this.activeTool === 'frame') {
                mode = 'frame';
                draftItem = {
                    id: this.genId(),
                    type: 'frame',
                    x: wp.x,
                    y: wp.y,
                    w: 2,
                    h: 2,
                    title: 'Frame ' + (this.items.filter(i => i.type === 'frame').length + 1)
                };
                this.items.unshift(draftItem);
                this.renderBoard();
            }
        };

        const onPointerMove = (e) => {
            if (!mode) return;
            const sp = getScreenPos(e);
            const wp = this.screenToWorld(sp.x, sp.y);

            if (mode === 'pan') {
                this.panX += sp.x - startScreen.x;
                this.panY += sp.y - startScreen.y;
                startScreen = sp;
                this.renderBoard();
                return;
            }

            if (mode === 'drag' && this.selectedId && dragOrigItem) {
                const item = this.items.find(i => i.id === this.selectedId);
                if (!item) return;
                const dx = wp.x - startWorld.x;
                const dy = wp.y - startWorld.y;

                if (item.type === 'connector') {
                    item.x1 = dragOrigItem.x1 + dx;
                    item.y1 = dragOrigItem.y1 + dy;
                    item.x2 = dragOrigItem.x2 + dx;
                    item.y2 = dragOrigItem.y2 + dy;
                } else if (item.type === 'stroke') {
                    item.points = dragOrigItem.points.map(p => ({ x: p.x + dx, y: p.y + dy }));
                } else {
                    item.x = dragOrigItem.x + dx;
                    item.y = dragOrigItem.y + dy;
                }
                this.renderBoard();
                return;
            }

            if (mode === 'resize' && this.selectedId && dragOrigItem && resizeHandle) {
                const item = this.items.find(i => i.id === this.selectedId);
                if (!item) return;
                this.applyResize(item, dragOrigItem, resizeHandle, wp.x - startWorld.x, wp.y - startWorld.y);
                this.renderBoard();
                return;
            }

            if (mode === 'draw' && draftItem) {
                draftItem.points.push({ x: wp.x, y: wp.y });
                this.renderBoard();
                return;
            }

            if (mode === 'erase') {
                this.eraseAt(wp.x, wp.y);
                return;
            }

            if ((mode === 'shape' || mode === 'frame') && draftItem) {
                let endX = wp.x;
                let endY = wp.y;
                if (e.shiftKey) {
                    const size = Math.max(Math.abs(endX - startWorld.x), Math.abs(endY - startWorld.y));
                    endX = startWorld.x + (endX >= startWorld.x ? size : -size);
                    endY = startWorld.y + (endY >= startWorld.y ? size : -size);
                }
                draftItem.x = Math.min(startWorld.x, endX);
                draftItem.y = Math.min(startWorld.y, endY);
                draftItem.w = Math.max(10, Math.abs(endX - startWorld.x));
                draftItem.h = Math.max(10, Math.abs(endY - startWorld.y));
                this.renderBoard();
                return;
            }

            if (mode === 'connector' && draftItem) {
                let endX = wp.x;
                let endY = wp.y;
                if (e.shiftKey) {
                    const dx = endX - startWorld.x;
                    const dy = endY - startWorld.y;
                    const len = Math.hypot(dx, dy);
                    const angle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
                    endX = startWorld.x + len * Math.cos(angle);
                    endY = startWorld.y + len * Math.sin(angle);
                }
                draftItem.x2 = endX;
                draftItem.y2 = endY;
                this.renderBoard();
            }
        };

        const onPointerUp = () => {
            if (!mode) return;
            if (mode === 'pan') {
                this.saveBoardState();
                this.updateCursor();
            } else if (mode === 'drag' || mode === 'resize') {
                this.pushHistory();
            } else if (mode === 'draw' && draftItem) {
                if (draftItem.points.length < 2) {
                    this.items = this.items.filter(i => i.id !== draftItem.id);
                } else {
                    this.pushHistory();
                }
            } else if ((mode === 'shape' || mode === 'frame') && draftItem) {
                if (draftItem.w < 16 && draftItem.h < 16) {
                    draftItem.w = mode === 'frame' ? 420 : 140;
                    draftItem.h = mode === 'frame' ? 300 : 100;
                }
                this.selectedId = draftItem.id;
                this.activeTool = 'select';
                this.pushHistory();
                this.updateToolUI();
            } else if (mode === 'connector' && draftItem) {
                if (Math.hypot(draftItem.x2 - draftItem.x1, draftItem.y2 - draftItem.y1) < 10) {
                    this.items = this.items.filter(i => i.id !== draftItem.id);
                } else {
                    this.selectedId = draftItem.id;
                    this.activeTool = 'select';
                    this.pushHistory();
                    this.updateToolUI();
                }
            }
            mode = null;
            dragOrigItem = null;
            resizeHandle = null;
            draftItem = null;
            this.renderBoard();
        };

        const onDblClick = (e) => {
            const sp = getScreenPos(e);
            const wp = this.screenToWorld(sp.x, sp.y);
            const hit = this.hitTestItems(wp.x, wp.y);
            if (hit && ['sticky', 'text', 'shape', 'frame'].includes(hit.type)) {
                this.selectedId = hit.id;
                this.openInlineEditor(hit);
            }
        };

        const onWheel = (e) => {
            e.preventDefault();
            const sp = getScreenPos(e);
            if (e.ctrlKey || e.metaKey || Math.abs(e.deltaY) > 0) {
                const factor = e.deltaY < 0 ? 1.09 : 1 / 1.09;
                this.zoomAt(sp.x, sp.y, factor);
            }
        };

        canvas.addEventListener('mousedown', onPointerDown);
        window.addEventListener('mousemove', onPointerMove);
        window.addEventListener('mouseup', onPointerUp);
        canvas.addEventListener('dblclick', onDblClick);
        canvas.addEventListener('wheel', onWheel, { passive: false });

        canvas.addEventListener('touchstart', (e) => { e.preventDefault(); onPointerDown(e); }, { passive: false });
        window.addEventListener('touchmove', (e) => { if (mode) { e.preventDefault(); onPointerMove(e); } }, { passive: false });
        window.addEventListener('touchend', onPointerUp);

        this._cleanupFns.push(() => {
            window.removeEventListener('mousemove', onPointerMove);
            window.removeEventListener('mouseup', onPointerUp);
            window.removeEventListener('touchend', onPointerUp);
        });

        // Keyboard shortcuts
        const onKeyDown = (e) => {
            if (!document.body.contains(this.shell)) return;
            const tag = (document.activeElement?.tagName || '').toLowerCase();
            if (tag === 'input' || tag === 'textarea') return;

            if (e.code === 'Space') {
                this.spacePressed = true;
                this.updateCursor();
                e.preventDefault();
                return;
            }

            if (this.sharedAccessMode === 'view') return;

            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
                e.preventDefault();
                this.saveBoardState(true);
                return;
            }
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
                e.preventDefault();
                if (e.shiftKey) this.redo(); else this.undo();
                return;
            }
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
                e.preventDefault();
                this.redo();
                return;
            }
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') {
                if (this.selectedId) {
                    e.preventDefault();
                    this.copySelected();
                }
                return;
            }
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'x') {
                if (this.selectedId) {
                    e.preventDefault();
                    this.copySelected();
                    this.deleteSelected();
                }
                return;
            }
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') {
                e.preventDefault();
                this.duplicateSelected();
                return;
            }
            if (e.key === 'Enter' && this.selectedId) {
                const sel = this.items.find(i => i.id === this.selectedId);
                if (sel && ['sticky', 'text', 'shape', 'frame'].includes(sel.type)) {
                    e.preventDefault();
                    this.openInlineEditor(sel);
                }
                return;
            }
            if (e.key === 'Delete' || e.key === 'Backspace') {
                if (this.selectedId) {
                    e.preventDefault();
                    this.deleteSelected();
                }
                return;
            }
            if (e.key === 'Escape') {
                this.selectedId = null;
                this.closeInlineEditor();
                this.updateContextBar();
                this.renderBoard();
                return;
            }

            const keyMap = { v: 'select', h: 'pan', p: 'pen', e: 'eraser', n: 'sticky', t: 'text', s: 'shape', l: 'connector', f: 'frame' };
            const mapped = keyMap[e.key.toLowerCase()];
            if (mapped && !e.ctrlKey && !e.metaKey) {
                this.activeTool = mapped;
                if (mapped !== 'select') this.selectedId = null;
                this.updateToolUI();
                this.renderBoard();
            }
        };

        const onKeyUp = (e) => {
            if (e.code === 'Space') {
                this.spacePressed = false;
                this.updateCursor();
            }
        };

        window.addEventListener('keydown', onKeyDown);
        window.addEventListener('keyup', onKeyUp);

        const onPaste = (e) => {
            if (!document.body.contains(this.shell)) return;
            const tag = (document.activeElement?.tagName || '').toLowerCase();
            if (tag === 'input' || tag === 'textarea') return;
            this.handlePasteEvent(e);
        };
        window.addEventListener('paste', onPaste);

        this._cleanupFns.push(() => {
            window.removeEventListener('keydown', onKeyDown);
            window.removeEventListener('keyup', onKeyUp);
            window.removeEventListener('paste', onPaste);
        });
    }

    zoomAt(sx, sy, factor) {
        const nextZoom = Math.min(4, Math.max(0.15, this.zoom * factor));
        const wx = (sx - this.panX) / this.zoom;
        const wy = (sy - this.panY) / this.zoom;
        this.zoom = nextZoom;
        this.panX = sx - wx * this.zoom;
        this.panY = sy - wy * this.zoom;
        this.updateToolUI();
        this.saveBoardState();
        this.renderBoard();
    }

    zoomBy(factor) {
        if (!this.shell) return;
        const rect = this.shell.getBoundingClientRect();
        this.zoomAt(rect.width / 2, rect.height / 2, factor);
    }

    fitToScreen() {
        if (!this.shell || this.items.length === 0) {
            this.zoom = 1;
            this.panX = 0;
            this.panY = 0;
            this.updateToolUI();
            this.renderBoard();
            return;
        }
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (const item of this.items) {
            const b = this.getItemBounds(item);
            minX = Math.min(minX, b.x);
            minY = Math.min(minY, b.y);
            maxX = Math.max(maxX, b.x + b.w);
            maxY = Math.max(maxY, b.y + b.h);
        }
        const rect = this.shell.getBoundingClientRect();
        const pad = 80;
        const bw = Math.max(100, maxX - minX);
        const bh = Math.max(100, maxY - minY);
        const nextZoom = Math.min(1.5, Math.max(0.2, Math.min((rect.width - pad * 2) / bw, (rect.height - pad * 2) / bh)));
        this.zoom = nextZoom;
        this.panX = rect.width / 2 - ((minX + maxX) / 2) * nextZoom;
        this.panY = rect.height / 2 - ((minY + maxY) / 2) * nextZoom;
        this.updateToolUI();
        this.saveBoardState();
        this.renderBoard();
    }

    eraseAt(wx, wy) {
        const before = this.items.length;
        this.items = this.items.filter(item => {
            if (item.type !== 'stroke' && item.type !== 'connector') return true;
            return !this.hitTestSingle(item, wx, wy, 14 / this.zoom);
        });
        if (this.items.length !== before) {
            this.pushHistory();
            this.renderBoard();
        }
    }

    deleteSelected() {
        if (!this.selectedId) return;
        this.items = this.items.filter(i => i.id !== this.selectedId);
        this.selectedId = null;
        this.pushHistory();
        this.updateContextBar();
        this.renderBoard();
    }

    duplicateSelected() {
        if (!this.selectedId) return;
        const orig = this.items.find(i => i.id === this.selectedId);
        if (!orig) return;
        const copy = JSON.parse(JSON.stringify(orig));
        copy.id = this.genId();
        if (copy.type === 'connector') {
            copy.x1 += 24; copy.y1 += 24; copy.x2 += 24; copy.y2 += 24;
        } else if (copy.type === 'stroke') {
            copy.points = copy.points.map(p => ({ x: p.x + 24, y: p.y + 24 }));
        } else {
            copy.x += 24; copy.y += 24;
        }
        this.items.push(copy);
        this.selectedId = copy.id;
        this.pushHistory();
        this.updateContextBar();
        this.renderBoard();
    }

    bringSelectedToFront() {
        if (!this.selectedId) return;
        const idx = this.items.findIndex(i => i.id === this.selectedId);
        if (idx === -1 || idx === this.items.length - 1) return;
        const [item] = this.items.splice(idx, 1);
        this.items.push(item);
        this.pushHistory();
        this.renderBoard();
    }

    getItemBounds(item) {
        if (item.type === 'connector') {
            const x = Math.min(item.x1, item.x2);
            const y = Math.min(item.y1, item.y2);
            return { x, y, w: Math.max(10, Math.abs(item.x2 - item.x1)), h: Math.max(10, Math.abs(item.y2 - item.y1)) };
        }
        if (item.type === 'stroke') {
            const xs = item.points.map(p => p.x);
            const ys = item.points.map(p => p.y);
            const minX = Math.min(...xs), maxX = Math.max(...xs);
            const minY = Math.min(...ys), maxY = Math.max(...ys);
            return { x: minX, y: minY, w: Math.max(8, maxX - minX), h: Math.max(8, maxY - minY) };
        }
        return { x: item.x, y: item.y, w: item.w, h: item.h };
    }

    hitTestHandle(item, wx, wy) {
        if (item.type === 'stroke' || item.type === 'connector') return null;
        const b = this.getItemBounds(item);
        const r = 8 / this.zoom;
        const handles = [
            { name: 'nw', x: b.x, y: b.y },
            { name: 'ne', x: b.x + b.w, y: b.y },
            { name: 'sw', x: b.x, y: b.y + b.h },
            { name: 'se', x: b.x + b.w, y: b.y + b.h }
        ];
        return handles.find(h => Math.hypot(wx - h.x, wy - h.y) <= r)?.name || null;
    }

    applyResize(item, orig, handle, dx, dy) {
        const minSize = 36;
        let x = orig.x, y = orig.y, w = orig.w, h = orig.h;
        if (handle.includes('e')) w = Math.max(minSize, orig.w + dx);
        if (handle.includes('s')) h = Math.max(minSize, orig.h + dy);
        if (handle.includes('w')) {
            const nw = Math.max(minSize, orig.w - dx);
            x = orig.x + (orig.w - nw);
            w = nw;
        }
        if (handle.includes('n')) {
            const nh = Math.max(minSize, orig.h - dy);
            y = orig.y + (orig.h - nh);
            h = nh;
        }
        item.x = x; item.y = y; item.w = w; item.h = h;
    }

    hitTestItems(wx, wy) {
        for (let i = this.items.length - 1; i >= 0; i--) {
            if (this.hitTestSingle(this.items[i], wx, wy)) return this.items[i];
        }
        return null;
    }

    hitTestSingle(item, wx, wy, tol = 8 / this.zoom) {
        if (item.type === 'connector') {
            return this.distToSegment(wx, wy, item.x1, item.y1, item.x2, item.y2) <= tol + item.width;
        }
        if (item.type === 'stroke') {
            for (let i = 1; i < item.points.length; i++) {
                const a = item.points[i - 1], b = item.points[i];
                if (this.distToSegment(wx, wy, a.x, a.y, b.x, b.y) <= tol + item.width / 2) return true;
            }
            return false;
        }
        return wx >= item.x && wx <= item.x + item.w && wy >= item.y && wy <= item.y + item.h;
    }

    distToSegment(px, py, x1, y1, x2, y2) {
        const dx = x2 - x1, dy = y2 - y1;
        const l2 = dx * dx + dy * dy;
        if (l2 === 0) return Math.hypot(px - x1, py - y1);
        const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / l2));
        return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
    }

    copySelected() {
        if (!this.selectedId) return;
        const orig = this.items.find(i => i.id === this.selectedId);
        if (!orig) return;
        this.clipboardItem = JSON.parse(JSON.stringify(orig));
        this._pasteOffset = 24;
        if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
            const payload = orig.text ? orig.text : (orig.title || '');
            if (payload) navigator.clipboard.writeText(payload).catch(() => {});
        }
    }

    handlePasteEvent(e) {
        const cd = e.clipboardData;
        if (cd && cd.items) {
            for (const clipItem of cd.items) {
                if (clipItem.type && clipItem.type.startsWith('image/')) {
                    const file = clipItem.getAsFile();
                    if (!file) continue;
                    e.preventDefault();
                    const reader = new FileReader();
                    reader.onload = () => {
                        const img = new Image();
                        img.onload = () => {
                            const rect = this.shell ? this.shell.getBoundingClientRect() : { width: 800, height: 500 };
                            const center = this.screenToWorld(rect.width / 2, rect.height / 2);
                            const maxW = 360;
                            const scale = img.width > maxW ? maxW / img.width : 1;
                            const w = Math.round(img.width * scale);
                            const h = Math.round(img.height * scale);
                            const imageItem = {
                                id: this.genId(),
                                type: 'image',
                                x: center.x - w / 2,
                                y: center.y - h / 2,
                                w,
                                h,
                                src: reader.result
                            };
                            this.items.push(imageItem);
                            this.selectedId = imageItem.id;
                            this.activeTool = 'select';
                            this.pushHistory();
                            this.updateToolUI();
                            this.renderBoard();
                        };
                        img.src = reader.result;
                    };
                    reader.readAsDataURL(file);
                    return;
                }
            }
        }

        // If we have an internal copied item, paste that first
        if (this.clipboardItem) {
            e.preventDefault();
            this.pasteClipboardItem();
            return;
        }

        // Otherwise paste external plain text as a new editable Text item
        const text = cd?.getData('text/plain');
        if (text && text.trim()) {
            e.preventDefault();
            const rect = this.shell ? this.shell.getBoundingClientRect() : { width: 800, height: 500 };
            const center = this.screenToWorld(rect.width / 2, rect.height / 2);
            const textItem = {
                id: this.genId(),
                type: 'text',
                x: center.x - 110,
                y: center.y - 20,
                w: 240,
                h: 60,
                color: this.strokeColor,
                fontSize: 18,
                text: text.trim()
            };
            this.items.push(textItem);
            this.selectedId = textItem.id;
            this.activeTool = 'select';
            this.pushHistory();
            this.updateToolUI();
            this.renderBoard();
        }
    }

    pasteClipboardItem() {
        if (!this.clipboardItem) return;
        const copy = JSON.parse(JSON.stringify(this.clipboardItem));
        copy.id = this.genId();
        const off = this._pasteOffset || 24;
        if (copy.type === 'connector') {
            copy.x1 += off; copy.y1 += off; copy.x2 += off; copy.y2 += off;
        } else if (copy.type === 'stroke') {
            copy.points = copy.points.map(p => ({ x: p.x + off, y: p.y + off }));
        } else {
            copy.x += off; copy.y += off;
        }
        this._pasteOffset = off + 24;
        this.items.push(copy);
        this.selectedId = copy.id;
        this.activeTool = 'select';
        this.pushHistory();
        this.updateToolUI();
        this.renderBoard();
    }

    closeInlineEditor() {
        const existing = this.shell?.querySelector('.miro-inline-editor');
        if (existing) {
            if (typeof existing._commit === 'function') existing._commit();
            else existing.remove();
        }
    }

    openInlineEditor(item) {
        this.closeInlineEditor();
        if (!this.shell) return;

        const isFrame = item.type === 'frame';
        const sp = this.worldToScreen(item.x, isFrame ? item.y - 26 : item.y);
        const editor = document.createElement('textarea');
        editor.className = 'miro-inline-editor';
        editor.value = isFrame ? (item.title || '') : (item.text || '');
        editor.style.left = `${sp.x}px`;
        editor.style.top = `${sp.y}px`;
        editor.style.width = `${Math.max(140, item.w * this.zoom)}px`;
        editor.style.height = `${isFrame ? 34 : Math.max(60, item.h * this.zoom)}px`;
        editor.style.fontSize = `${Math.max(12, (item.fontSize || 15) * this.zoom)}px`;
        if (item.type === 'sticky') {
            editor.style.background = item.fill;
            editor.style.color = '#0f172a';
            editor.style.textAlign = 'center';
        }

        let committed = false;
        const commit = () => {
            if (committed) return;
            committed = true;
            if (isFrame) {
                item.title = editor.value.trim() || 'Frame';
            } else {
                item.text = editor.value;
            }
            editor.remove();
            this.pushHistory();
            this.renderBoard();
        };
        editor._commit = commit;

        editor.addEventListener('mousedown', (e) => e.stopPropagation());
        editor.addEventListener('blur', commit);
        editor.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey || isFrame))) {
                e.preventDefault();
                commit();
            }
        });

        this.shell.appendChild(editor);
        requestAnimationFrame(() => {
            editor.focus();
            editor.select();
        });
    }

    renderBoard() {
        if (!this.ctx || !this.canvas) return;
        const ctx = this.ctx;
        const dpr = this.dpr || 1;
        const w = this.canvas.width / dpr;
        const h = this.canvas.height / dpr;

        ctx.save();
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, w, h);

        // 1. Miro dotted background grid
        this.drawDottedGrid(ctx, w, h);

        // 2. World transform
        ctx.translate(this.panX, this.panY);
        ctx.scale(this.zoom, this.zoom);

        for (const item of this.items) {
            this.drawBoardItem(ctx, item);
        }

        // 3. Selection box & resize handles
        if (this.selectedId) {
            const sel = this.items.find(i => i.id === this.selectedId);
            if (sel) this.drawSelectionOverlay(ctx, sel);
        }

        ctx.restore();
    }

    drawDottedGrid(ctx, w, h) {
        const spacing = 28 * this.zoom;
        if (spacing < 8) return;
        const isDark = document.body.classList.contains('dark-mode') || document.documentElement.getAttribute('data-theme') === 'dark';
        ctx.fillStyle = isDark ? 'rgba(255, 255, 255, 0.14)' : 'rgba(15, 23, 42, 0.14)';

        const offsetX = ((this.panX % spacing) + spacing) % spacing;
        const offsetY = ((this.panY % spacing) + spacing) % spacing;

        for (let x = offsetX; x < w; x += spacing) {
            for (let y = offsetY; y < h; y += spacing) {
                ctx.beginPath();
                ctx.arc(x, y, Math.max(1, 1.2 * Math.min(1.2, this.zoom)), 0, Math.PI * 2);
                ctx.fill();
            }
        }
    }

    drawBoardItem(ctx, item) {
        ctx.save();
        if (item.type === 'frame') {
            ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
            ctx.strokeStyle = '#94a3b8';
            ctx.lineWidth = 1.5;
            ctx.setLineDash([6, 4]);
            ctx.fillRect(item.x, item.y, item.w, item.h);
            ctx.strokeRect(item.x, item.y, item.w, item.h);
            ctx.setLineDash([]);
            ctx.fillStyle = '#475569';
            ctx.font = '700 13px sans-serif';
            ctx.fillText(item.title || 'Frame', item.x + 4, item.y - 8);
        } else if (item.type === 'sticky') {
            ctx.shadowColor = 'rgba(15, 23, 42, 0.16)';
            ctx.shadowBlur = 14;
            ctx.shadowOffsetY = 6;
            ctx.fillStyle = item.fill || '#fef08a';
            ctx.fillRect(item.x, item.y, item.w, item.h);
            ctx.shadowColor = 'transparent';
            ctx.strokeStyle = 'rgba(15, 23, 42, 0.08)';
            ctx.lineWidth = 1;
            ctx.strokeRect(item.x, item.y, item.w, item.h);
            this.drawWrappedText(ctx, item.text || '', item.x + 12, item.y + 14, item.w - 24, item.h - 24, '#0f172a', 15, true);
        } else if (item.type === 'text') {
            this.drawWrappedText(ctx, item.text || 'Text', item.x + 4, item.y + 4, item.w - 8, item.h, item.color || '#1e293b', item.fontSize || 18, false);
        } else if (item.type === 'shape') {
            ctx.fillStyle = item.fill || 'transparent';
            ctx.strokeStyle = item.stroke || '#1e293b';
            ctx.lineWidth = item.strokeWidth || 2;
            ctx.beginPath();
            const { x, y, w, h } = item;
            if (item.shape === 'roundRect') {
                const r = Math.min(18, w / 4, h / 4);
                ctx.roundRect(x, y, w, h, r);
            } else if (item.shape === 'circle') {
                ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
            } else if (item.shape === 'triangle') {
                ctx.moveTo(x + w / 2, y);
                ctx.lineTo(x, y + h);
                ctx.lineTo(x + w, y + h);
                ctx.closePath();
            } else if (item.shape === 'rhombus') {
                ctx.moveTo(x + w / 2, y);
                ctx.lineTo(x + w, y + h / 2);
                ctx.lineTo(x + w / 2, y + h);
                ctx.lineTo(x, y + h / 2);
                ctx.closePath();
            } else {
                ctx.rect(x, y, w, h);
            }
            if (item.fill && item.fill !== 'transparent') ctx.fill();
            ctx.stroke();
            if (item.text) {
                this.drawWrappedText(ctx, item.text, x + 10, y + 10, w - 20, h - 20, '#0f172a', 14, true);
            }
        } else if (item.type === 'connector') {
            ctx.strokeStyle = item.color || '#1e293b';
            ctx.lineWidth = item.width || 2.5;
            ctx.lineCap = 'round';
            const angle = Math.atan2(item.y2 - item.y1, item.x2 - item.x1);
            const headLen = Math.max(11, ctx.lineWidth * 3.2);
            ctx.beginPath();
            ctx.moveTo(item.x1, item.y1);
            ctx.lineTo(item.x2, item.y2);
            ctx.lineTo(item.x2 - headLen * Math.cos(angle - Math.PI / 6), item.y2 - headLen * Math.sin(angle - Math.PI / 6));
            ctx.moveTo(item.x2, item.y2);
            ctx.lineTo(item.x2 - headLen * Math.cos(angle + Math.PI / 6), item.y2 - headLen * Math.sin(angle + Math.PI / 6));
            ctx.stroke();
        } else if (item.type === 'image' && item.src) {
            let img = this._imageCache.get(item.src);
            if (!img) {
                img = new Image();
                img.onload = () => this.renderBoard();
                img.src = item.src;
                this._imageCache.set(item.src, img);
            }
            if (img.complete && img.naturalWidth > 0) {
                ctx.drawImage(img, item.x, item.y, item.w, item.h);
            }
        } else if (item.type === 'stroke' && item.points.length > 0) {
            ctx.globalAlpha = item.alpha ?? 1;
            ctx.strokeStyle = item.color || '#1e293b';
            ctx.lineWidth = item.width || 3;
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';
            ctx.beginPath();
            ctx.moveTo(item.points[0].x, item.points[0].y);
            for (let i = 1; i < item.points.length; i++) {
                ctx.lineTo(item.points[i].x, item.points[i].y);
            }
            ctx.stroke();
        }
        ctx.restore();
    }

    drawWrappedText(ctx, text, x, y, maxW, maxH, color, fontSize, centered) {
        if (!text) return;
        ctx.fillStyle = color;
        ctx.font = `500 ${fontSize}px sans-serif`;
        ctx.textBaseline = 'top';
        ctx.textAlign = centered ? 'center' : 'left';
        const lineHeight = fontSize * 1.35;
        const paragraphs = text.split('\n');
        const lines = [];

        for (const p of paragraphs) {
            const words = p.split(' ');
            let line = '';
            for (const word of words) {
                const test = line ? `${line} ${word}` : word;
                if (ctx.measureText(test).width > maxW && line) {
                    lines.push(line);
                    line = word;
                } else {
                    line = test;
                }
            }
            lines.push(line);
        }

        const totalH = lines.length * lineHeight;
        let curY = centered ? y + Math.max(0, (maxH - totalH) / 2) : y;
        const drawX = centered ? x + maxW / 2 : x;

        for (const l of lines) {
            if (curY + lineHeight > y + maxH + 10) break;
            ctx.fillText(l, drawX, curY);
            curY += lineHeight;
        }
    }

    drawSelectionOverlay(ctx, item) {
        const b = this.getItemBounds(item);
        ctx.save();
        ctx.strokeStyle = '#4f46e5';
        ctx.lineWidth = 1.5 / this.zoom;
        ctx.strokeRect(b.x, b.y, b.w, b.h);

        if (item.type !== 'stroke' && item.type !== 'connector') {
            const hs = 8 / this.zoom;
            const corners = [
                [b.x, b.y], [b.x + b.w, b.y],
                [b.x, b.y + b.h], [b.x + b.w, b.y + b.h]
            ];
            for (const [cx, cy] of corners) {
                ctx.fillStyle = '#ffffff';
                ctx.fillRect(cx - hs / 2, cy - hs / 2, hs, hs);
                ctx.strokeRect(cx - hs / 2, cy - hs / 2, hs, hs);
            }
        }
        ctx.restore();
    }

    openBoardsModal() {
        if (!this.shell) return;
        this.saveBoardState();
        const modal = this.shell.querySelector('#miro-boards-modal');
        const list = this.shell.querySelector('#miro-boards-list');
        const boards = this.getSavedBoards();

        if (boards.length === 0) {
            list.innerHTML = `<div style="opacity:0.7;font-size:0.85rem;">No saved boards yet. Draw something and click Save!</div>`;
        } else {
            list.innerHTML = boards.map(b => `
                <div class="miro-board-card ${b.id === this.currentBoardId ? 'active' : ''}" data-board-id="${this.escapeAttr(b.id)}">
                    ${b.thumbnail ? `<img class="miro-board-thumb" src="${b.thumbnail}" alt="${this.escapeAttr(b.title)}" />` : `<div class="miro-board-thumb" style="display:flex;align-items:center;justify-content:center;font-size:0.78rem;opacity:0.5;">Empty Board</div>`}
                    <div style="padding:10px;display:flex;flex-direction:column;gap:6px;">
                        <div style="font-weight:700;font-size:0.85rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${this.escapeAttr(b.title || 'Untitled Board')}</div>
                        <div style="font-size:0.72rem;opacity:0.65;">${(b.items || []).length} items • ${b.updatedAt ? new Date(b.updatedAt).toLocaleDateString() : 'Saved'}</div>
                        <div style="display:flex;gap:6px;margin-top:2px;">
                            <button class="miro-primary-btn" data-open-board="${this.escapeAttr(b.id)}" style="flex:1;padding:5px 8px;font-size:0.75rem;">Open</button>
                            <button class="miro-icon-btn" data-del-board="${this.escapeAttr(b.id)}" title="Delete board" style="color:#ef4444;"><i data-lucide="trash-2" style="width:13px;height:13px;"></i></button>
                        </div>
                    </div>
                </div>
            `).join('');
            if (typeof lucide !== 'undefined') lucide.createIcons();

            list.querySelectorAll('[data-open-board]').forEach(btn => {
                btn.addEventListener('click', () => {
                    const id = btn.getAttribute('data-open-board');
                    this.switchToBoard(id);
                    modal.classList.remove('open');
                });
            });
            list.querySelectorAll('[data-del-board]').forEach(btn => {
                btn.addEventListener('click', () => {
                    const id = btn.getAttribute('data-del-board');
                    const remaining = this.getSavedBoards().filter(b => b.id !== id);
                    this.setSavedBoards(remaining);
                    if (id === this.currentBoardId) {
                        if (remaining.length > 0) this.switchToBoard(remaining[0].id);
                        else this.createNewBoard();
                    }
                    this.openBoardsModal();
                });
            });
        }
        modal.classList.add('open');
    }

    createNewBoard() {
        this.saveBoardState();
        this.currentBoardId = 'board_' + Date.now().toString(36);
        this.boardTitle = 'Untitled Board';
        this.items = [];
        this.selectedId = null;
        this.panX = 0;
        this.panY = 0;
        this.zoom = 1;
        this.history = [];
        this.historyIndex = -1;
        this.pushHistory(true);
        const titleInput = this.shell?.querySelector('#miro-board-title');
        if (titleInput) titleInput.value = this.boardTitle;
        this.saveBoardState();
        this.updateToolUI();
        this.renderBoard();
        this.shell?.querySelector('#miro-boards-modal')?.classList.remove('open');
    }

    switchToBoard(boardId) {
        const board = this.getSavedBoards().find(b => b.id === boardId);
        if (!board) return;
        this.currentBoardId = board.id;
        this.boardTitle = board.title || 'Untitled Board';
        this.items = Array.isArray(board.items) ? JSON.parse(JSON.stringify(board.items)) : [];
        this.panX = typeof board.panX === 'number' ? board.panX : 0;
        this.panY = typeof board.panY === 'number' ? board.panY : 0;
        this.zoom = typeof board.zoom === 'number' ? board.zoom : 1;
        this.selectedId = null;
        this.history = [];
        this.historyIndex = -1;
        this.pushHistory(true);
        localStorage.setItem(this.activeBoardStorageKey, this.currentBoardId);
        const titleInput = this.shell?.querySelector('#miro-board-title');
        if (titleInput) titleInput.value = this.boardTitle;
        this.updateToolUI();
        this.renderBoard();
    }

    importBoardJSON(file) {
        const reader = new FileReader();
        reader.onload = () => {
            try {
                const data = JSON.parse(reader.result);
                if (!data || !Array.isArray(data.items)) {
                    alert('Invalid whiteboard JSON file.');
                    return;
                }
                this.currentBoardId = 'board_' + Date.now().toString(36);
                this.boardTitle = data.title || file.name.replace(/\.json$/i, '') || 'Imported Board';
                this.items = data.items;
                this.panX = typeof data.panX === 'number' ? data.panX : 0;
                this.panY = typeof data.panY === 'number' ? data.panY : 0;
                this.zoom = typeof data.zoom === 'number' ? data.zoom : 1;
                this.selectedId = null;
                this.history = [];
                this.historyIndex = -1;
                this.pushHistory(true);
                const titleInput = this.shell?.querySelector('#miro-board-title');
                if (titleInput) titleInput.value = this.boardTitle;
                this.saveBoardState(true);
                this.updateToolUI();
                this.renderBoard();
                this.shell?.querySelector('#miro-boards-modal')?.classList.remove('open');
            } catch (_) {
                alert('Could not parse JSON file.');
            }
        };
        reader.readAsText(file);
    }

    saveBoardToNotes() {
        if (!this.app || !Array.isArray(this.app.notes)) return;
        const dataUrl = this.renderExportDataURL('fit', 'solid', 2);
        const title = `${this.boardTitle || 'Whiteboard'} (Drawing)`;
        const note = {
            id: 'note_' + Date.now(),
            title,
            folderId: this.app.activeFolderId || (this.app.folders?.[0]?.id ?? 'general'),
            category: 'Whiteboard',
            tags: ['whiteboard', 'drawing'],
            content: `<h3>${this.escapeAttr(this.boardTitle || 'Whiteboard')}</h3><p>Saved from Drawing Canvas on ${new Date().toLocaleString()}.</p><p><img src="${dataUrl}" alt="${this.escapeAttr(title)}" style="max-width:100%;border-radius:10px;border:1px solid var(--border-color);" /></p>`,
            drawingData: dataUrl,
            updatedAt: new Date().toISOString()
        };
        this.app.notes.unshift(note);
        this.app.activeNote = note;
        if (typeof this.app.saveToLocalStorage === 'function') {
            this.app.saveToLocalStorage();
        }
        const badge = this.shell?.querySelector('#miro-save-status');
        if (badge) badge.textContent = 'Saved to Notes';
    }

    openExportModal() {
        if (!this.shell) return;
        this.syncExportModalRows();
        this.shell.querySelector('#miro-export-modal').classList.add('open');
    }

    syncExportModalRows() {
        if (!this.shell) return;
        const fmt = this.exportPrefs.format;
        this.shell.querySelector('#miro-exp-scope-row').style.display = fmt === 'json' ? 'none' : 'flex';
        this.shell.querySelector('#miro-exp-bg-row').style.display = fmt === 'json' ? 'none' : 'flex';
        this.shell.querySelector('#miro-exp-scale-row').style.display = fmt === 'png' ? 'flex' : 'none';
    }

    runConfiguredExport() {
        const { format, scope, background, scale } = this.exportPrefs;
        if (format === 'json') {
            this.exportJSON();
        } else if (format === 'svg') {
            this.exportSVG(scope, background);
        } else {
            this.exportPNG(scope, background, scale);
        }
        this.shell?.querySelector('#miro-export-modal')?.classList.remove('open');
    }

    getContentBounds() {
        if (this.items.length === 0) return { x: 0, y: 0, w: 800, h: 500 };
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (const item of this.items) {
            const b = this.getItemBounds(item);
            minX = Math.min(minX, b.x);
            minY = Math.min(minY, b.y);
            maxX = Math.max(maxX, b.x + b.w);
            maxY = Math.max(maxY, b.y + b.h);
        }
        const pad = 48;
        return {
            x: minX - pad,
            y: minY - pad,
            w: Math.max(200, maxX - minX + pad * 2),
            h: Math.max(150, maxY - minY + pad * 2)
        };
    }

    renderSceneToContext(ctx, width, height, scope, background, scale) {
        const isDark = document.body.classList.contains('dark-mode') || document.documentElement.getAttribute('data-theme') === 'dark';
        ctx.save();
        ctx.setTransform(scale, 0, 0, scale, 0, 0);

        if (background !== 'transparent') {
            ctx.fillStyle = isDark ? '#131622' : '#f8fafc';
            ctx.fillRect(0, 0, width, height);
        }

        if (scope === 'fit') {
            const b = this.getContentBounds();
            const fitScale = Math.min(width / b.w, height / b.h);
            const ox = (width - b.w * fitScale) / 2 - b.x * fitScale;
            const oy = (height - b.h * fitScale) / 2 - b.y * fitScale;
            if (background === 'grid') {
                const prevPanX = this.panX, prevPanY = this.panY, prevZoom = this.zoom;
                this.panX = ox; this.panY = oy; this.zoom = fitScale;
                this.drawDottedGrid(ctx, width, height);
                this.panX = prevPanX; this.panY = prevPanY; this.zoom = prevZoom;
            }
            ctx.translate(ox, oy);
            ctx.scale(fitScale, fitScale);
        } else {
            if (background === 'grid') this.drawDottedGrid(ctx, width, height);
            ctx.translate(this.panX, this.panY);
            ctx.scale(this.zoom, this.zoom);
        }

        for (const item of this.items) {
            this.drawBoardItem(ctx, item);
        }
        ctx.restore();
    }

    renderExportDataURL(scope = 'fit', background = 'solid', scale = 2) {
        const rect = this.shell ? this.shell.getBoundingClientRect() : { width: 1200, height: 700 };
        const b = scope === 'fit' ? this.getContentBounds() : { w: rect.width, h: rect.height };
        const w = Math.min(4096, Math.max(320, Math.round(b.w)));
        const h = Math.min(4096, Math.max(240, Math.round(b.h)));
        const off = document.createElement('canvas');
        off.width = Math.round(w * scale);
        off.height = Math.round(h * scale);
        const octx = off.getContext('2d');
        this.renderSceneToContext(octx, w, h, scope, background, scale);
        return off.toDataURL('image/png');
    }

    exportPNG(scope = 'fit', background = 'solid', scale = 2) {
        const href = this.renderExportDataURL(scope, background, scale);
        this.triggerDownload(`${this.safeFileName()}.png`, href);
    }

    exportSVG(scope = 'fit', background = 'solid') {
        const rect = this.shell ? this.shell.getBoundingClientRect() : { width: 1200, height: 700 };
        const b = scope === 'fit' ? this.getContentBounds() : {
            x: -this.panX / this.zoom,
            y: -this.panY / this.zoom,
            w: rect.width / this.zoom,
            h: rect.height / this.zoom
        };
        const isDark = document.body.classList.contains('dark-mode') || document.documentElement.getAttribute('data-theme') === 'dark';
        const bgColor = isDark ? '#131622' : '#f8fafc';
        const esc = (s) => this.escapeAttr(s || '');

        const parts = [];
        if (background !== 'transparent') {
            parts.push(`<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" fill="${bgColor}" />`);
        }

        for (const item of this.items) {
            if (item.type === 'frame') {
                parts.push(`<rect x="${item.x}" y="${item.y}" width="${item.w}" height="${item.h}" fill="rgba(255,255,255,0.45)" stroke="#94a3b8" stroke-width="1.5" stroke-dasharray="6 4" />`);
                parts.push(`<text x="${item.x + 4}" y="${item.y - 8}" font-family="sans-serif" font-size="13" font-weight="700" fill="#475569">${esc(item.title || 'Frame')}</text>`);
            } else if (item.type === 'sticky') {
                parts.push(`<rect x="${item.x}" y="${item.y}" width="${item.w}" height="${item.h}" fill="${esc(item.fill || '#fef08a')}" stroke="rgba(15,23,42,0.12)" />`);
                if (item.text) {
                    parts.push(`<text x="${item.x + item.w / 2}" y="${item.y + item.h / 2}" text-anchor="middle" dominant-baseline="middle" font-family="sans-serif" font-size="15" fill="#0f172a">${esc(item.text)}</text>`);
                }
            } else if (item.type === 'text') {
                parts.push(`<text x="${item.x + 4}" y="${item.y + (item.fontSize || 18)}" font-family="sans-serif" font-size="${item.fontSize || 18}" fill="${esc(item.color || '#1e293b')}">${esc(item.text || '')}</text>`);
            } else if (item.type === 'shape') {
                const fill = item.fill && item.fill !== 'transparent' ? item.fill : 'none';
                const stroke = item.stroke || '#1e293b';
                const sw = item.strokeWidth || 2;
                if (item.shape === 'circle') {
                    parts.push(`<ellipse cx="${item.x + item.w / 2}" cy="${item.y + item.h / 2}" rx="${item.w / 2}" ry="${item.h / 2}" fill="${esc(fill)}" stroke="${esc(stroke)}" stroke-width="${sw}" />`);
                } else if (item.shape === 'triangle') {
                    parts.push(`<polygon points="${item.x + item.w / 2},${item.y} ${item.x},${item.y + item.h} ${item.x + item.w},${item.y + item.h}" fill="${esc(fill)}" stroke="${esc(stroke)}" stroke-width="${sw}" />`);
                } else if (item.shape === 'rhombus') {
                    parts.push(`<polygon points="${item.x + item.w / 2},${item.y} ${item.x + item.w},${item.y + item.h / 2} ${item.x + item.w / 2},${item.y + item.h} ${item.x},${item.y + item.h / 2}" fill="${esc(fill)}" stroke="${esc(stroke)}" stroke-width="${sw}" />`);
                } else {
                    const rx = item.shape === 'roundRect' ? Math.min(18, item.w / 4, item.h / 4) : 0;
                    parts.push(`<rect x="${item.x}" y="${item.y}" width="${item.w}" height="${item.h}" rx="${rx}" fill="${esc(fill)}" stroke="${esc(stroke)}" stroke-width="${sw}" />`);
                }
                if (item.text) {
                    parts.push(`<text x="${item.x + item.w / 2}" y="${item.y + item.h / 2}" text-anchor="middle" dominant-baseline="middle" font-family="sans-serif" font-size="14" fill="#0f172a">${esc(item.text)}</text>`);
                }
            } else if (item.type === 'connector') {
                const angle = Math.atan2(item.y2 - item.y1, item.x2 - item.x1);
                const headLen = Math.max(11, (item.width || 2.5) * 3.2);
                const h1x = item.x2 - headLen * Math.cos(angle - Math.PI / 6);
                const h1y = item.y2 - headLen * Math.sin(angle - Math.PI / 6);
                const h2x = item.x2 - headLen * Math.cos(angle + Math.PI / 6);
                const h2y = item.y2 - headLen * Math.sin(angle + Math.PI / 6);
                parts.push(`<path d="M ${item.x1} ${item.y1} L ${item.x2} ${item.y2} M ${item.x2} ${item.y2} L ${h1x} ${h1y} M ${item.x2} ${item.y2} L ${h2x} ${h2y}" fill="none" stroke="${esc(item.color || '#1e293b')}" stroke-width="${item.width || 2.5}" stroke-linecap="round" />`);
            } else if (item.type === 'image' && item.src) {
            let img = this._imageCache.get(item.src);
            if (!img) {
                img = new Image();
                img.onload = () => this.renderBoard();
                img.src = item.src;
                this._imageCache.set(item.src, img);
            }
            if (img.complete && img.naturalWidth > 0) {
                ctx.drawImage(img, item.x, item.y, item.w, item.h);
            }
        } else if (item.type === 'stroke' && item.points.length > 0) {
                const d = item.points.map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ');
                parts.push(`<path d="${d}" fill="none" stroke="${esc(item.color || '#1e293b')}" stroke-width="${item.width || 3}" stroke-opacity="${item.alpha ?? 1}" stroke-linecap="round" stroke-linejoin="round" />`);
            }
        }

        const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${b.x} ${b.y} ${b.w} ${b.h}" width="${Math.round(b.w)}" height="${Math.round(b.h)}">${parts.join('')}</svg>`;
        const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        this.triggerDownload(`${this.safeFileName()}.svg`, url, true);
    }

    exportJSON() {
        const payload = {
            version: 1,
            title: this.boardTitle,
            panX: this.panX,
            panY: this.panY,
            zoom: this.zoom,
            items: this.items,
            exportedAt: new Date().toISOString()
        };
        const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        this.triggerDownload(`${this.safeFileName()}.json`, url, true);
    }

    safeFileName() {
        return (this.boardTitle || 'whiteboard').replace(/[^a-z0-9_-]/gi, '_');
    }

    triggerDownload(filename, href, revoke = false) {
        const link = document.createElement('a');
        link.download = filename;
        link.href = href;
        link.click();
        if (revoke) setTimeout(() => URL.revokeObjectURL(href), 1500);
    }

    escapeAttr(str) {
        return String(str).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    }

    // =========================================================================
    // 2. NOTE INSIGHT SKETCH OVERLAY (Notes Editor Overlay Mode)
    // =========================================================================

    async copyShareableText(text) {
        let copied = false;
        try {
            if (navigator.clipboard && navigator.clipboard.writeText) {
                await navigator.clipboard.writeText(text);
                copied = true;
            }
        } catch (_) {
            copied = false;
        }
        if (!copied) {
            const ta = document.createElement('textarea');
            ta.value = text;
            ta.style.position = 'fixed';
            ta.style.opacity = '0';
            document.body.appendChild(ta);
            ta.select();
            try {
                copied = document.execCommand('copy');
            } catch (_) {
                copied = false;
            }
            ta.remove();
        }
        return copied;
    }

    copyShareableBoardLink(shell) {
        if (!this.currentBoardId) {
            this.currentBoardId = 'board_' + Date.now().toString(36);
        }
        const getPayload = () => ({
            title: this.boardTitle || 'Shared Canvas',
            items: this.items || [],
            panX: this.panX || 0,
            panY: this.panY || 0,
            zoom: this.zoom || 1
        });
        if (this.app && typeof this.app.openShareModal === 'function') {
            this.app.openShareModal({
                localKey: 'canvas:' + this.currentBoardId,
                docType: 'canvas',
                title: this.boardTitle || 'Drawing Canvas',
                typeLabel: 'drawing canvas',
                getPayload
            });
        } else {
            const encoded = btoa(unescape(encodeURIComponent(JSON.stringify(getPayload()))));
            const shareUrl = `${window.location.origin}${window.location.pathname}#canvas?access=view&board=${encodeURIComponent(encoded)}`;
            this.copyShareableText(shareUrl);
        }
    }

    setupWhiteboardThemeSync(shell) {
        const syncStrokePalette = () => {
            const swatchGrid = shell.querySelector('#miro-stroke-swatches');
            if (!swatchGrid || !document.body.contains(swatchGrid)) return;
            const prevDefault = this.isDarkTheme() ? '#1e293b' : '#f8fafc';
            const palette = this.getThemeStrokeColors();
            if (this.strokeColor.toLowerCase() === prevDefault || !palette.some(c => c.toLowerCase() === this.strokeColor.toLowerCase())) {
                this.strokeColor = palette[0];
            }
            swatchGrid.innerHTML = palette.map(c => `
                <button class="miro-swatch ${this.strokeColor.toLowerCase() === c.toLowerCase() ? 'active' : ''}" data-stroke-color="${c}" style="background:${c};"></button>
            `).join('');
            swatchGrid.querySelectorAll('[data-stroke-color]').forEach(btn => {
                btn.addEventListener('click', () => {
                    this.strokeColor = btn.dataset.strokeColor;
                    swatchGrid.querySelectorAll('[data-stroke-color]').forEach(b => b.classList.toggle('active', b === btn));
                });
            });
        };

        const observer = new MutationObserver((mutations) => {
            if (mutations.some(m => m.attributeName === 'class' || m.attributeName === 'data-theme')) {
                syncStrokePalette();
            }
        });
        observer.observe(document.body, { attributes: true, attributeFilter: ['class'] });
        observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
        this._cleanupFns.push(() => observer.disconnect());
    }

    renderOverlay(container, note = null) {
        const themeColors = this.getThemeStrokeColors();
        if (!themeColors.some(c => c.toLowerCase() === (this.color || '').toLowerCase())) {
            this.color = themeColors[0];
        }
        container.innerHTML = `
            <div>
                <div class="canvas-toolbar">
                    <span class="canvas-toolbar-title">
                        NOTE INSIGHT SKETCH
                    </span>
                    
                    <div class="tool-group">
                        <button class="btn btn-secondary btn-sm tool-btn ${this.tool === 'brush' ? 'active' : ''}" id="btn-draw-brush" data-tool="brush" title="Pen"><i data-lucide="pen-tool"></i><span>Pen</span></button>
                        <button class="btn btn-secondary btn-sm tool-btn ${this.tool === 'highlighter' ? 'active' : ''}" id="btn-draw-highlighter" data-tool="highlighter" title="Highlighter"><i data-lucide="highlighter"></i><span>Highlighter</span></button>
                        <button class="btn btn-secondary btn-sm tool-btn ${this.tool === 'eraser' ? 'active' : ''}" id="btn-draw-eraser" data-tool="eraser" title="Eraser"><i data-lucide="eraser"></i><span>Eraser</span></button>
                    </div>

                    <div class="tool-group" aria-label="Shapes">
                        <button class="btn btn-secondary btn-sm tool-btn ${this.tool === 'line' ? 'active' : ''}" id="btn-shape-line" data-tool="line" title="Line (hold Shift to snap 45°)"><i data-lucide="minus"></i></button>
                        <button class="btn btn-secondary btn-sm tool-btn ${this.tool === 'arrow' ? 'active' : ''}" id="btn-shape-arrow" data-tool="arrow" title="Arrow (hold Shift to snap 45°)"><i data-lucide="arrow-up-right"></i></button>
                        <button class="btn btn-secondary btn-sm tool-btn ${this.tool === 'rect' ? 'active' : ''}" id="btn-shape-rect" data-tool="rect" title="Rectangle (hold Shift for Square)"><i data-lucide="square"></i></button>
                        <button class="btn btn-secondary btn-sm tool-btn ${this.tool === 'circle' ? 'active' : ''}" id="btn-shape-circle" data-tool="circle" title="Ellipse / Circle (hold Shift for Circle)"><i data-lucide="circle"></i></button>
                        <button class="btn btn-secondary btn-sm tool-btn ${this.tool === 'triangle' ? 'active' : ''}" id="btn-shape-triangle" data-tool="triangle" title="Triangle"><i data-lucide="triangle"></i></button>
                        <button class="btn btn-secondary btn-sm tool-btn ${this.tool === 'rhombus' ? 'active' : ''}" id="btn-shape-rhombus" data-tool="rhombus" title="Diamond / Rhombus"><i data-lucide="diamond"></i></button>
                    </div>

                    <div class="tool-group" id="canvas-color-group">
                        ${themeColors.map(c => `
                            <div class="color-dot ${this.color.toLowerCase() === c.toLowerCase() ? 'active' : ''}" style="background-color: ${c};" data-color="${c}"></div>
                        `).join('')}
                    </div>

                    <div class="tool-group">
                        <input type="range" id="brush-width" min="1" max="20" value="${this.lineWidth}" style="width: 60px;">
                        <span id="brush-width-lbl" style="font-size: 0.75rem; font-family: var(--font-mono);">${this.lineWidth}px</span>
                    </div>

                    <div style="margin-left: auto; display: inline-flex; align-items: center; gap: 6px;">
                        <button class="btn btn-secondary btn-sm" id="btn-draw-share" title="Copy shareable link"><i data-lucide="share-2"></i><span>Share</span></button>
                        <button class="btn btn-secondary btn-sm" id="btn-draw-clear" title="Clear sketch"><i data-lucide="rotate-ccw"></i><span>Clear</span></button>
                    </div>
                </div>

                <div class="canvas-element-wrapper" style="height: 100%; border: none; background-color: transparent;">
                    <canvas id="sketch-canvas" class="canvas-sketch" style="background: transparent;"></canvas>
                </div>
            </div>
        `;

        if (typeof lucide !== 'undefined') lucide.createIcons();
        this.setupCanvas();
        this.setupOverlayEvents(container);
    }

    setupCanvas() {
        this.canvas = document.getElementById('sketch-canvas');
        if (!this.canvas) return;

        this.ctx = this.canvas.getContext('2d');
        const dpr = window.devicePixelRatio || 1;
        const rect = this.canvas.parentElement.getBoundingClientRect();
        this.canvas.width = rect.width * dpr;
        this.canvas.height = rect.height * dpr;
        this.canvas.style.width = '100%';
        this.canvas.style.height = '100%';

        this.ctx.scale(dpr, dpr);
        this.ctx.lineCap = 'round';
        this.ctx.lineJoin = 'round';

        const initialSrc = (this.note && this.note.drawingData) || this.sharedDrawingData;
        if (initialSrc) {
            const img = new Image();
            img.onload = () => {
                this.ctx.drawImage(img, 0, 0, rect.width, rect.height);
            };
            img.src = initialSrc;
        }
    }

    setupOverlayEvents(container) {
        if (!this.canvas) return;

        const getPos = (e) => {
            const rect = this.canvas.getBoundingClientRect();
            if (e.touches && e.touches.length > 0) {
                return { x: e.touches[0].clientX - rect.left, y: e.touches[0].clientY - rect.top };
            }
            return { x: e.clientX - rect.left, y: e.clientY - rect.top };
        };

        const hexToRgba = (hex, alpha) => {
            let c = hex.substring(1);
            if (c.length === 3) c = c[0] + c[0] + c[1] + c[1] + c[2] + c[2];
            const r = parseInt(c.substring(0, 2), 16);
            const g = parseInt(c.substring(2, 4), 16);
            const b = parseInt(c.substring(4, 6), 16);
            return `rgba(${r}, ${g}, ${b}, ${alpha})`;
        };

        const startDraw = (e) => {
            this.isDrawing = true;
            const pos = getPos(e);
            this.startX = pos.x;
            this.startY = pos.y;
            this.lastX = pos.x;
            this.lastY = pos.y;
            this.strokePoints = [pos];
            this.canvasDataBeforeStroke = this.ctx.getImageData(0, 0, this.canvas.width, this.canvas.height);
            e.preventDefault();
        };

        const draw = (e) => {
            if (!this.isDrawing) return;
            const pos = getPos(e);
            this.strokePoints.push(pos);

            if (this.isShapeTool()) {
                this.ctx.putImageData(this.canvasDataBeforeStroke, 0, 0);
                this.ctx.globalCompositeOperation = 'source-over';
                this.ctx.lineWidth = this.lineWidth;
                this.ctx.strokeStyle = this.color;
                this.drawShape(this.tool, this.startX, this.startY, pos.x, pos.y, Boolean(e.shiftKey));
                this.lastX = pos.x;
                this.lastY = pos.y;
                e.preventDefault();
                return;
            }

            if (this.tool === 'eraser') {
                this.ctx.globalCompositeOperation = 'destination-out';
                this.ctx.lineWidth = this.lineWidth * 3.5;
                this.ctx.strokeStyle = 'rgba(0,0,0,1)';
            } else if (this.tool === 'highlighter') {
                this.ctx.globalCompositeOperation = 'source-over';
                this.ctx.lineWidth = this.lineWidth * 4.5;
                this.ctx.strokeStyle = hexToRgba(this.color, 0.22);
            } else {
                this.ctx.globalCompositeOperation = 'source-over';
                this.ctx.lineWidth = this.lineWidth;
                this.ctx.strokeStyle = this.color;
            }

            this.ctx.beginPath();
            this.ctx.moveTo(this.lastX, this.lastY);
            this.ctx.lineTo(pos.x, pos.y);
            this.ctx.stroke();

            this.lastX = pos.x;
            this.lastY = pos.y;
            e.preventDefault();
        };

        const stopDraw = () => {
            if (!this.isDrawing) return;
            this.isDrawing = false;

            if (this.isShapeTool()) {
                const dragDist = Math.hypot(this.lastX - this.startX, this.lastY - this.startY);
                if (dragDist < 3 && this.canvasDataBeforeStroke) {
                    this.ctx.putImageData(this.canvasDataBeforeStroke, 0, 0);
                }
            } else if (this.tool !== 'eraser') {
                const shape = this.recognizeShape(this.strokePoints);
                if (shape) {
                    this.ctx.putImageData(this.canvasDataBeforeStroke, 0, 0);
                    this.ctx.beginPath();
                    if (shape.type === 'line') {
                        this.ctx.moveTo(shape.start.x, shape.start.y);
                        this.ctx.lineTo(shape.end.x, shape.end.y);
                    } else if (shape.type === 'circle') {
                        this.ctx.ellipse(shape.x, shape.y, shape.rx, shape.ry, 0, 0, 2 * Math.PI);
                    } else if (shape.type === 'rect') {
                        this.ctx.rect(shape.x, shape.y, shape.w, shape.h);
                    } else if (shape.type === 'triangle') {
                        this.ctx.moveTo(shape.x1, shape.y1);
                        this.ctx.lineTo(shape.x2, shape.y2);
                        this.ctx.lineTo(shape.x3, shape.y3);
                        this.ctx.closePath();
                    } else if (shape.type === 'rhombus') {
                        this.ctx.moveTo(shape.x1, shape.y1);
                        this.ctx.lineTo(shape.x2, shape.y2);
                        this.ctx.lineTo(shape.x3, shape.y3);
                        this.ctx.lineTo(shape.x4, shape.y4);
                        this.ctx.closePath();
                    }
                    this.ctx.stroke();
                }
            }

            if (this.note) {
                this.note.drawingData = this.canvas.toDataURL();
                this.app.saveToLocalStorage();
            }
        };

        this.canvas.addEventListener('mousedown', startDraw);
        this.canvas.addEventListener('mousemove', draw);
        this.canvas.addEventListener('mouseup', stopDraw);
        this.canvas.addEventListener('mouseleave', stopDraw);
        this.canvas.addEventListener('touchstart', startDraw);
        this.canvas.addEventListener('touchmove', draw);
        this.canvas.addEventListener('touchend', stopDraw);

        const widthSlider = container.querySelector('#brush-width');
        const widthLbl = container.querySelector('#brush-width-lbl');
        widthSlider.addEventListener('input', (e) => {
            this.lineWidth = parseInt(e.target.value, 10);
            widthLbl.innerText = `${this.lineWidth}px`;
        });

        const brushBtn = container.querySelector('#btn-draw-brush');
        const toolBtns = container.querySelectorAll('.tool-btn');
        toolBtns.forEach(btn => {
            btn.addEventListener('click', () => {
                const selectedTool = btn.getAttribute('data-tool');
                if (!selectedTool) return;
                toolBtns.forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
                this.tool = selectedTool;
            });
        });

        const shareBtn = container.querySelector('#btn-draw-share');
        if (shareBtn) {
            shareBtn.addEventListener('click', () => {
                let dataUrl = this.canvas.toDataURL('image/webp', 0.82);
                if (!dataUrl || !dataUrl.startsWith('data:image/webp')) {
                    dataUrl = this.canvas.toDataURL('image/png');
                }
                const title = (this.note && this.note.title) ? `${this.note.title} (Sketch)` : 'Shared Sketch';
                if (this.app && typeof this.app.openShareModal === 'function') {
                    this.app.openShareModal({
                        localKey: 'sketch:' + ((this.note && this.note.id) || 'inline'),
                        docType: 'canvas',
                        title,
                        typeLabel: 'drawing canvas',
                        getPayload: () => ({
                            title,
                            items: [{
                                id: 'it_sketch_' + Date.now().toString(36),
                                type: 'image',
                                x: 80,
                                y: 80,
                                w: 720,
                                h: 440,
                                src: dataUrl
                            }],
                            panX: 0,
                            panY: 0,
                            zoom: 1
                        })
                    });
                } else {
                    const shareUrl = `${window.location.origin}${window.location.pathname}#canvas?access=view&drawing=${encodeURIComponent(dataUrl)}`;
                    this.copyShareableText(shareUrl);
                }
            });
        }

        container.querySelector('#btn-draw-clear').addEventListener('click', () => {
            this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
            this.sharedDrawingData = null;
            if (this.note) {
                delete this.note.drawingData;
                this.app.saveToLocalStorage();
            }
        });

        const bindOverlayDots = () => {
            const dots = container.querySelectorAll('.color-dot');
            dots.forEach(dot => {
                dot.addEventListener('click', () => {
                    dots.forEach(d => d.classList.remove('active'));
                    dot.classList.add('active');
                    this.color = dot.getAttribute('data-color');
                    if (this.tool === 'eraser') {
                        this.tool = 'brush';
                        brushBtn.click();
                    }
                });
            });
        };
        bindOverlayDots();

        const overlayColorGroup = container.querySelector('#canvas-color-group');
        if (overlayColorGroup) {
            const observer = new MutationObserver((mutations) => {
                if (!document.body.contains(overlayColorGroup)) {
                    observer.disconnect();
                    return;
                }
                if (mutations.some(m => m.attributeName === 'class' || m.attributeName === 'data-theme')) {
                    const prevDefault = this.isDarkTheme() ? '#1e293b' : '#f8fafc';
                    const palette = this.getThemeStrokeColors();
                    if (this.color.toLowerCase() === prevDefault || !palette.some(c => c.toLowerCase() === this.color.toLowerCase())) {
                        this.color = palette[0];
                    }
                    overlayColorGroup.innerHTML = palette.map(c => `
                        <div class="color-dot ${this.color.toLowerCase() === c.toLowerCase() ? 'active' : ''}" style="background-color: ${c};" data-color="${c}"></div>
                    `).join('');
                    bindOverlayDots();
                }
            });
            observer.observe(document.body, { attributes: true, attributeFilter: ['class'] });
            observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
            this._cleanupFns.push(() => observer.disconnect());
        }

        const toolbar = container.querySelector('.canvas-toolbar');
        if (toolbar && this.isOverlay) {
            let isDraggingToolbar = false;
            let startX = 0, startY = 0;
            toolbar.style.cursor = 'grab';

            const dragHandle = document.createElement('div');
            dragHandle.style.display = 'flex';
            dragHandle.style.alignItems = 'center';
            dragHandle.style.marginRight = '8px';
            dragHandle.innerHTML = '<i data-lucide="grip-vertical" style="width: 14px; height: 14px; color: var(--text-muted); cursor: grab;"></i>';
            toolbar.insertBefore(dragHandle, toolbar.firstChild);
            if (typeof lucide !== 'undefined') lucide.createIcons();

            toolbar.addEventListener('mousedown', (e) => {
                if (e.target.closest('button') || e.target.closest('input') || e.target.closest('.color-dot')) return;
                isDraggingToolbar = true;
                toolbar.style.cursor = 'grabbing';
                const tbRect = toolbar.getBoundingClientRect();
                startX = e.clientX - tbRect.left;
                startY = e.clientY - tbRect.top;

                const onMouseMove = (ev) => {
                    if (!isDraggingToolbar) return;
                    const x = Math.max(10, Math.min(ev.clientX - startX, window.innerWidth - tbRect.width - 10));
                    const y = Math.max(10, Math.min(ev.clientY - startY, window.innerHeight - tbRect.height - 10));
                    toolbar.style.left = `${x}px`;
                    toolbar.style.top = `${y}px`;
                    toolbar.style.transform = 'none';
                };
                const onMouseUp = () => {
                    isDraggingToolbar = false;
                    toolbar.style.cursor = 'grab';
                    document.removeEventListener('mousemove', onMouseMove);
                    document.removeEventListener('mouseup', onMouseUp);
                };
                document.addEventListener('mousemove', onMouseMove);
                document.addEventListener('mouseup', onMouseUp);
                e.preventDefault();
            });
        }
    }

    drawShape(type, x1, y1, x2, y2, constrain = false) {
        let endX = x2;
        let endY = y2;
        if (constrain) {
            const dx = x2 - x1;
            const dy = y2 - y1;
            if (type === 'line' || type === 'arrow') {
                const len = Math.hypot(dx, dy);
                const angle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
                endX = x1 + len * Math.cos(angle);
                endY = y1 + len * Math.sin(angle);
            } else {
                const size = Math.max(Math.abs(dx), Math.abs(dy));
                endX = x1 + (dx >= 0 ? size : -size);
                endY = y1 + (dy >= 0 ? size : -size);
            }
        }

        const minX = Math.min(x1, endX), maxX = Math.max(x1, endX);
        const minY = Math.min(y1, endY), maxY = Math.max(y1, endY);
        const w = maxX - minX, h = maxY - minY;
        const cx = minX + w / 2, cy = minY + h / 2;

        this.ctx.beginPath();
        if (type === 'line') {
            this.ctx.moveTo(x1, y1);
            this.ctx.lineTo(endX, endY);
        } else if (type === 'arrow') {
            const angle = Math.atan2(endY - y1, endX - x1);
            const headLen = Math.max(10, this.lineWidth * 3);
            this.ctx.moveTo(x1, y1);
            this.ctx.lineTo(endX, endY);
            this.ctx.lineTo(endX - headLen * Math.cos(angle - Math.PI / 6), endY - headLen * Math.sin(angle - Math.PI / 6));
            this.ctx.moveTo(endX, endY);
            this.ctx.lineTo(endX - headLen * Math.cos(angle + Math.PI / 6), endY - headLen * Math.sin(angle + Math.PI / 6));
        } else if (type === 'rect') {
            this.ctx.rect(minX, minY, w, h);
        } else if (type === 'circle') {
            this.ctx.ellipse(cx, cy, w / 2, h / 2, 0, 0, 2 * Math.PI);
        } else if (type === 'triangle') {
            this.ctx.moveTo(cx, minY);
            this.ctx.lineTo(minX, maxY);
            this.ctx.lineTo(maxX, maxY);
            this.ctx.closePath();
        } else if (type === 'rhombus') {
            this.ctx.moveTo(cx, minY);
            this.ctx.lineTo(maxX, cy);
            this.ctx.lineTo(cx, maxY);
            this.ctx.lineTo(minX, cy);
            this.ctx.closePath();
        }
        this.ctx.stroke();
    }

    recognizeShape(points) {
        if (points.length < 15) return null;
        const A = points[0];
        const B = points[points.length - 1];
        const L = Math.hypot(B.x - A.x, B.y - A.y);

        let actualPathLength = 0;
        for (let i = 1; i < points.length; i++) {
            actualPathLength += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
        }

        if (L > 65 && actualPathLength < L * 1.12) {
            let maxDist = 0;
            for (let i = 0; i < points.length; i++) {
                const P = points[i];
                const dist = Math.abs((B.y - A.y) * P.x - (B.x - A.x) * P.y + B.x * A.y - B.y * A.x) / L;
                if (dist > maxDist) maxDist = dist;
            }
            if (maxDist < Math.max(12, L * 0.1)) return { type: 'line', start: A, end: B };
        }

        const xs = points.map(p => p.x), ys = points.map(p => p.y);
        const minX = Math.min(...xs), maxX = Math.max(...xs);
        const minY = Math.min(...ys), maxY = Math.max(...ys);
        const w = maxX - minX, h = maxY - minY;
        const centerX = minX + w / 2, centerY = minY + h / 2;

        if (w < 85 || h < 85) return null;

        const startEndDist = Math.hypot(B.x - A.x, B.y - A.y);
        const perimeter = 2 * (w + h);

        if (startEndDist < Math.max(45, perimeter * 0.12)) {
            const distToSegment = (P, C, D) => {
                const dx = D.x - C.x, dy = D.y - C.y, l2 = dx * dx + dy * dy;
                if (l2 === 0) return Math.hypot(P.x - C.x, P.y - C.y);
                const t = Math.max(0, Math.min(1, ((P.x - C.x) * dx + (P.y - C.y) * dy) / l2));
                return Math.hypot(P.x - (C.x + t * dx), P.y - (C.y + t * dy));
            };

            let sumTriangleDist = 0;
            const t1 = { x: centerX, y: minY }, t2 = { x: minX, y: maxY }, t3 = { x: maxX, y: maxY };
            for (const P of points) {
                sumTriangleDist += Math.min(distToSegment(P, t1, t2), distToSegment(P, t2, t3), distToSegment(P, t3, t1));
            }
            const avgTriangleDist = sumTriangleDist / points.length;

            let sumRhombusDist = 0;
            const r1 = { x: centerX, y: minY }, r2 = { x: maxX, y: centerY }, r3 = { x: centerX, y: maxY }, r4 = { x: minX, y: centerY };
            for (const P of points) {
                sumRhombusDist += Math.min(distToSegment(P, r1, r2), distToSegment(P, r2, r3), distToSegment(P, r3, r4), distToSegment(P, r4, r1));
            }
            const avgRhombusDist = sumRhombusDist / points.length;

            let sumDev = 0;
            const rx = w / 2, ry = h / 2;
            for (const P of points) {
                if (rx > 0 && ry > 0) {
                    sumDev += Math.abs(Math.pow((P.x - centerX) / rx, 2) + Math.pow((P.y - centerY) / ry, 2) - 1);
                }
            }
            const avgDev = sumDev / points.length;

            if (avgDev < 0.22) return { type: 'circle', x: centerX, y: centerY, rx, ry };
            if (avgTriangleDist < Math.max(14, w * 0.14)) return { type: 'triangle', x1: centerX, y1: minY, x2: minX, y2: maxY, x3: maxX, y3: maxY };
            if (avgRhombusDist < Math.max(14, w * 0.14)) return { type: 'rhombus', x1: centerX, y1: minY, x2: maxX, y2: centerY, x3: centerX, y3: maxY, x4: minX, y4: centerY };
            if (avgDev < 0.42 && w > 100 && h > 100) return { type: 'rect', x: minX, y: minY, w, h };
        }
        return null;
    }
}
