// Pravio Notes Learning Dashboard Render Helper

class Dashboard {
    constructor(app) {
        this.app = app;
    }

    escapeHtml(str) {
        return String(str || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    render(container) {
        // Pinned & Favorite Notes
        const pinned = this.app.notes.filter(n => n.pinned);
        const favorites = this.app.notes.filter(n => n.favorite);
        const allNotesSorted = [...this.app.notes]
            .sort((a, b) => new Date(b.lastEdited || 0) - new Date(a.lastEdited || 0));
        const recentlyEdited = allNotesSorted.slice(0, 3);

        const savedCanvases = (this.app.canvasBoard && typeof this.app.canvasBoard.getSavedBoards === 'function')
            ? [...this.app.canvasBoard.getSavedBoards()].sort((a, b) => new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0))
            : [];

        const folderNameById = {};
        (this.app.folders || []).forEach(f => { folderNameById[f.id] = f.name; });

        const renderNoteCard = (n, extraClass = '') => {
            const plainText = (n.content || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
            const preview = plainText ? (plainText.length > 85 ? plainText.substring(0, 85) + '...' : plainText) : 'Empty note';
            const folderLabel = folderNameById[n.folderId] || n.category || 'Notebook';
            const dateStr = n.lastEdited
                ? new Date(n.lastEdited).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: '2-digit' })
                : '';

            return `
                <div class="note-grid-card ${extraClass}" data-id="${this.escapeHtml(n.id)}" style="border-left-color: ${this.escapeHtml(n.color || '#6366f1')}">
                    <div style="display: flex; align-items: center; justify-content: space-between; gap: 8px;">
                        <h4 style="margin: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${this.escapeHtml(n.title || 'Untitled Note')}</h4>
                        <div style="display: flex; align-items: center; gap: 4px; flex-shrink: 0;">
                            ${n.pinned ? '<i data-lucide="pin" style="width: 12px; height: 12px; color: var(--color-accent);"></i>' : ''}
                            ${n.favorite ? '<i data-lucide="star" style="width: 12px; height: 12px; fill: var(--color-primary); color: var(--color-primary);"></i>' : ''}
                        </div>
                    </div>
                    <p>${this.escapeHtml(preview)}</p>
                    <div class="note-card-footer">
                        <span>${this.escapeHtml(folderLabel)}</span>
                        <span>${dateStr}</span>
                    </div>
                </div>
            `;
        };

        container.innerHTML = `
            <div class="dashboard-title-row">
                <h2>Welcome Back to Pravio Notebook</h2>
            </div>

            <!-- Stats Analytics row -->
            <div class="analytics-grid" style="margin-top: 20px;">
                <div class="analytic-card">
                    <div class="analytic-val">${this.app.notes.length}</div>
                    <div class="analytic-lbl">Notes Created</div>
                </div>
                <div class="analytic-card">
                    <div class="analytic-val">${savedCanvases.length}</div>
                    <div class="analytic-lbl">Canvases Created</div>
                </div>
            </div>

            <!-- Dashboard Columns -->
            <div class="dashboard-grid">
                <!-- Column 1: All Created Notes / Pinned / Recently Edited -->
                <div class="dashboard-col-left">

                    <!-- All Created Notes -->
                    <div class="dashboard-panel">
                        <div class="section-header">
                            <span>ALL CREATED NOTES (${allNotesSorted.length})</span>
                        </div>
                        <div class="recent-notes-list">
                            ${allNotesSorted.length > 0
                                ? allNotesSorted.map(n => renderNoteCard(n)).join('')
                                : '<p style="color: var(--text-muted); font-size: 0.85rem; margin: 4px 0;">No notes created yet. Click "+ New Note" to create one.</p>'
                            }
                        </div>
                    </div>

                    <!-- Pinned Notes -->
                    <div class="dashboard-panel">
                        <div class="section-header">
                            <span>PINNED STUDY NOTES</span>
                        </div>
                        <div class="recent-notes-list">
                            ${pinned.length > 0
                                ? pinned.map(n => renderNoteCard(n, 'pinned')).join('')
                                : '<p style="color: var(--text-muted); font-size: 0.85rem; margin: 4px 0;">No pinned notes yet.</p>'
                            }
                        </div>
                    </div>

                    <!-- Recently Edited -->
                    <div class="dashboard-panel">
                        <div class="section-header">
                            <span>RECENTLY EDITED</span>
                        </div>
                        <div class="recent-notes-list">
                            ${recentlyEdited.length > 0
                                ? recentlyEdited.map(n => renderNoteCard(n)).join('')
                                : '<p style="color: var(--text-muted); font-size: 0.85rem; margin: 4px 0;">No recent edits yet.</p>'
                            }
                        </div>
                    </div>
                </div>

                <!-- Column 2: Created Canvases & Favorites -->
                <div class="dashboard-col-right">
                    <!-- Created Canvases -->
                    <div class="dashboard-panel">
                        <div class="section-header">
                            <span>CREATED CANVASES (${savedCanvases.length})</span>
                        </div>
                        <div class="recent-notes-list" style="grid-template-columns: 1fr; gap: 12px;">
                            ${savedCanvases.length > 0 ? savedCanvases.map(b => {
                                const itemCount = Array.isArray(b.items) ? b.items.length : 0;
                                const dateStr = b.updatedAt
                                    ? new Date(b.updatedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: '2-digit' })
                                    : '';
                                return `
                                    <div class="canvas-grid-card" data-board-id="${this.escapeHtml(b.id)}">
                                        ${b.thumbnail ? `<img class="canvas-card-thumb" src="${b.thumbnail}" alt="${this.escapeHtml(b.title || 'Canvas')}" />` : ''}
                                        <div class="canvas-card-body">
                                            <h4>${this.escapeHtml(b.title || 'Untitled Board')}</h4>
                                            <div class="note-card-footer">
                                                <span>${itemCount} ${itemCount === 1 ? 'item' : 'items'}</span>
                                                <span>${dateStr}</span>
                                            </div>
                                        </div>
                                    </div>
                                `;
                            }).join('') : '<p style="color: var(--text-muted); font-size: 0.85rem; margin: 4px 0;">No canvases created yet. Open Drawing Canvas to create one.</p>'}
                        </div>
                    </div>

                    <!-- Favorite Notes -->
                    <div class="dashboard-panel">
                        <div class="section-header">
                            <span>FAVORITE TOPICS</span>
                        </div>
                        <div class="recent-notes-list" style="grid-template-columns: 1fr; gap: 12px;">
                            ${favorites.length > 0
                                ? favorites.map(n => renderNoteCard(n)).join('')
                                : '<p style="color: var(--text-muted); font-size: 0.85rem; margin: 4px 0;">No favorite topics yet.</p>'
                            }
                        </div>
                    </div>

                </div>
            </div>
        `;

        if (typeof lucide !== 'undefined') {
            lucide.createIcons({ nodes: [container] });
        }
        this.setupEvents(container);
    }

    setupEvents(container) {
        // Note cards click routing (opens that particular note)
        const noteCards = container.querySelectorAll('.note-grid-card');
        noteCards.forEach(card => {
            card.addEventListener('click', () => {
                const noteId = card.getAttribute('data-id');
                const note = this.app.notes.find(n => n.id === noteId);
                if (note) {
                    this.app.activeFolderId = note.folderId;
                    this.app.activeNote = note;

                    // Highlight selected folder in sidebar
                    this.app.setupSidebarData();
                    const sidebarFolder = document.querySelector(`.folder-item[data-id="${note.folderId}"]`);
                    if (sidebarFolder) sidebarFolder.classList.add('active');

                    this.app.switchTab('notes');
                    this.app.editor.loadNote(note);
                }
            });
        });

        // Canvas cards click routing (opens that particular canvas)
        const canvasCards = container.querySelectorAll('.canvas-grid-card');
        canvasCards.forEach(card => {
            card.addEventListener('click', () => {
                const boardId = card.getAttribute('data-board-id');
                if (boardId && this.app.canvasBoard) {
                    localStorage.setItem(this.app.canvasBoard.activeBoardStorageKey, boardId);
                    this.app.switchTab('canvas');
                }
            });
        });
    }
}
